"""
ml/train_rf.py — Train Random Forest on frozen EfficientNet-B0 embeddings.

Pipeline:
1. Load trained EfficientNet-B0 (ml/artifacts/best_model.pt) and split files (train.csv, val.csv, test.csv).
2. Extract 1280-d frozen feature vectors using val_transform (no augmentation, batch_size=64 on MPS/CUDA/CPU).
3. Cache extracted embeddings to ml/artifacts_rf/embeddings.npz.
4. Train RandomForestClassifier (300 trees, class_weight="balanced", n_jobs=-1, random_state=42) on train split.
5. Calibrate probabilities on val split (sigmoid calibration / Platt scaling).
6. Evaluate on test split: accuracy, balanced accuracy, melanoma recall, macro ROC-AUC.
7. Save model to ml/artifacts_rf/random_forest_calibrated.joblib and metrics to ml/artifacts_rf/metrics.json.
"""

import sys
import os
import json
import logging
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import torch
from torch.utils.data import DataLoader
from sklearn.ensemble import RandomForestClassifier
from sklearn.calibration import CalibratedClassifierCV
from sklearn.model_selection import PredefinedSplit
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    roc_auc_score,
    classification_report,
)

# ── Path setup ──────────────────────────────────────────────────────────────
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ml.model import SkinLesionClassifier, get_device
from ml.dataset import SkinLesionDataset, find_ham10000_images, get_transforms

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("train_rf")

DATA_DIR = PROJECT_ROOT / "ml" / "data"
ARTIFACTS_DIR = PROJECT_ROOT / "ml" / "artifacts"
OUT_DIR = PROJECT_ROOT / "ml" / "artifacts_rf"
OUT_DIR.mkdir(parents=True, exist_ok=True)

CHECKPOINT_PATH = ARTIFACTS_DIR / "best_model.pt"
CLASSES_JSON = ARTIFACTS_DIR / "classes.json"
TRAIN_CSV = ARTIFACTS_DIR / "train.csv"
VAL_CSV = ARTIFACTS_DIR / "val.csv"
TEST_CSV = ARTIFACTS_DIR / "test.csv"
EMBEDDINGS_NPZ = OUT_DIR / "embeddings.npz"


def extract_embeddings_for_split(
    df: pd.DataFrame,
    image_paths: dict,
    transform,
    model: SkinLesionClassifier,
    device: torch.device,
    batch_size: int = 64,
) -> tuple[np.ndarray, np.ndarray]:
    dataset = SkinLesionDataset(df=df, image_paths=image_paths, transform=transform)
    loader = DataLoader(dataset, batch_size=batch_size, shuffle=False, num_workers=0)

    embeddings_list = []
    labels_list = []

    model.eval()
    with torch.no_grad():
        for batch_idx, (images, targets, _) in enumerate(loader):
            images = images.to(device)
            # EfficientNet feature pooling to 1280-d pre-logits
            feats = model.backbone.forward_features(images)
            pooled = model.backbone.forward_head(feats, pre_logits=True)
            embeddings_list.append(pooled.detach().cpu().numpy())
            labels_list.append(targets.numpy())

            if (batch_idx + 1) % 15 == 0 or (batch_idx + 1) == len(loader):
                logger.info(
                    f"  Processed {min((batch_idx + 1) * batch_size, len(dataset))}/{len(dataset)} images..."
                )

    X = np.concatenate(embeddings_list, axis=0)
    y = np.concatenate(labels_list, axis=0)
    return X, y


def main():
    logger.info("=" * 60)
    logger.info("STEP 1: Training Random Forest on EfficientNet-B0 Embeddings")
    logger.info("=" * 60)

    # 1. Load classes
    with open(CLASSES_JSON) as f:
        classes_data = json.load(f)
    classes = classes_data["classes"]
    mel_idx = classes_data["class_to_idx"]["mel"]
    logger.info(f"Loaded {len(classes)} classes: {classes} (mel index: {mel_idx})")

    # 2. Check if cached embeddings exist
    if EMBEDDINGS_NPZ.exists():
        logger.info(f"Loading cached embeddings from {EMBEDDINGS_NPZ}...")
        data = np.load(EMBEDDINGS_NPZ)
        X_train, y_train = data["X_train"], data["y_train"]
        X_val, y_val = data["X_val"], data["y_val"]
        X_test, y_test = data["X_test"], data["y_test"]
    else:
        logger.info("Extracting embeddings using trained EfficientNet-B0...")
        device = get_device()
        model = SkinLesionClassifier(
            model_name="efficientnet_b0",
            num_classes=len(classes),
            pretrained=False,
        )
        model.load_state_dict(
            torch.load(str(CHECKPOINT_PATH), map_location=device, weights_only=False)
        )
        model.to(device)
        model.eval()

        image_paths = find_ham10000_images(str(DATA_DIR))
        _, val_transform = get_transforms(224)

        train_df = pd.read_csv(TRAIN_CSV)
        val_df = pd.read_csv(VAL_CSV)
        test_df = pd.read_csv(TEST_CSV)

        logger.info(f"Extracting train embeddings ({len(train_df)} samples)...")
        X_train, y_train = extract_embeddings_for_split(
            train_df, image_paths, val_transform, model, device, batch_size=64
        )

        logger.info(f"Extracting val embeddings ({len(val_df)} samples)...")
        X_val, y_val = extract_embeddings_for_split(
            val_df, image_paths, val_transform, model, device, batch_size=64
        )

        logger.info(f"Extracting test embeddings ({len(test_df)} samples)...")
        X_test, y_test = extract_embeddings_for_split(
            test_df, image_paths, val_transform, model, device, batch_size=64
        )

        np.savez_compressed(
            EMBEDDINGS_NPZ,
            X_train=X_train,
            y_train=y_train,
            X_val=X_val,
            y_val=y_val,
            X_test=X_test,
            y_test=y_test,
        )
        logger.info(f"Saved cached embeddings to {EMBEDDINGS_NPZ}")

    logger.info(
        f"Feature matrix shapes: train={X_train.shape}, val={X_val.shape}, test={X_test.shape}"
    )

    # 3. Fit Random Forest on Train and Calibrate on Val
    logger.info("Fitting RandomForestClassifier (300 trees, class_weight='balanced', n_jobs=-1)...")
    base_rf = RandomForestClassifier(
        n_estimators=300,
        class_weight="balanced",
        n_jobs=-1,
        random_state=42,
    )

    # PredefinedSplit ensures base_rf fits on train (-1) and calibrator fits on val (0)
    X_combined = np.vstack([X_train, X_val])
    y_combined = np.concatenate([y_train, y_val])
    test_fold = np.array([-1] * len(X_train) + [0] * len(X_val))
    ps = PredefinedSplit(test_fold)

    logger.info("Calibrating probabilities using sigmoid (Platt scaling) on val split...")
    calibrated_rf = CalibratedClassifierCV(estimator=base_rf, method="sigmoid", cv=ps)
    calibrated_rf.fit(X_combined, y_combined)

    # Save model
    model_save_path = OUT_DIR / "random_forest_calibrated.joblib"
    joblib.dump(calibrated_rf, model_save_path)
    logger.info(f"Saved calibrated Random Forest to {model_save_path}")

    # 4. Evaluate on Test Split
    logger.info("Evaluating on held-out test split...")
    test_probs = calibrated_rf.predict_proba(X_test)
    test_preds = np.argmax(test_probs, axis=1)

    acc = float(accuracy_score(y_test, test_preds))
    bal_acc = float(balanced_accuracy_score(y_test, test_preds))

    # Melanoma recall (class mel_idx)
    is_true_mel = y_test == mel_idx
    mel_recall = (
        float((test_preds[is_true_mel] == mel_idx).sum() / is_true_mel.sum())
        if is_true_mel.sum() > 0
        else 0.0
    )

    # Macro ROC-AUC
    try:
        macro_auc = float(
            roc_auc_score(y_test, test_probs, multi_class="ovr", average="macro")
        )
    except Exception as e:
        logger.warning(f"Failed to compute ROC-AUC: {e}")
        macro_auc = 0.0

    metrics = {
        "model_name": "Random Forest (300 trees on EfficientNet-B0 embeddings)",
        "num_trees": 300,
        "calibration": "sigmoid (Platt scaling on validation set)",
        "test_sample_count": int(len(y_test)),
        "test_accuracy": round(acc, 4),
        "test_balanced_accuracy": round(bal_acc, 4),
        "melanoma_recall": round(mel_recall, 4),
        "macro_roc_auc": round(macro_auc, 4),
        "classification_report": classification_report(
            y_test, test_preds, target_names=classes, output_dict=True
        ),
    }

    metrics_save_path = OUT_DIR / "metrics.json"
    with open(metrics_save_path, "w") as f:
        json.dump(metrics, f, indent=2)
    logger.info(f"Saved evaluation metrics to {metrics_save_path}")

    print("\n" + "=" * 60)
    print("  RANDOM FOREST TEST RESULTS")
    print("=" * 60)
    print(f"  Test Accuracy         : {acc * 100:.2f}%")
    print(f"  Test Balanced Accuracy: {bal_acc * 100:.2f}%")
    print(f"  Melanoma Recall       : {mel_recall * 100:.2f}%")
    print(f"  Macro ROC-AUC         : {macro_auc:.4f}")
    print("=" * 60 + "\n")


if __name__ == "__main__":
    main()
