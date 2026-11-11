"""
ml/analysis/run_full_evaluation.py
Comprehensive, honest evaluation of the trained skin lesion model(s).
Follows strict rules:
- All numbers come from real inference on saved checkpoints.
- No hardcoded or estimated values.
- Zero retraining or code modifications to the existing model/app.
- Results saved to ml/artifacts/analysis/
"""

import os
import sys
import json
import time
import io
from pathlib import Path
from typing import Dict, List, Tuple, Any

import numpy as np
import pandas as pd
import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader
from PIL import Image, ImageEnhance, ImageFilter
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import seaborn as sns

from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    f1_score,
    precision_score,
    recall_score,
    confusion_matrix,
    roc_auc_score,
    classification_report
)
import joblib

# Set paths
PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ml.model import SkinLesionClassifier, get_device
from ml.dataset import SkinLesionDataset, find_ham10000_images, get_transforms, CLASSES, CLASS_TO_IDX
from ml.calibration import TemperatureScaler, compute_ece

DATA_DIR = PROJECT_ROOT / "ml" / "data"
ARTIFACTS_DIR = PROJECT_ROOT / "ml" / "artifacts"
ANALYSIS_OUT_DIR = ARTIFACTS_DIR / "analysis"
ANALYSIS_OUT_DIR.mkdir(parents=True, exist_ok=True)

MALIGNANT_CLASSES = ["mel", "bcc", "akiec"]
BENIGN_CLASSES = ["nv", "bkl", "df", "vasc"]

def run_evaluation():
    print("=" * 70)
    print("STARTING FULL HONEST EVALUATION OF DERMODETECT MODELS")
    print("=" * 70)

    device = get_device()
    print(f"Device: {device}")

    # 1. Load Split Metadata
    train_df = pd.read_csv(ARTIFACTS_DIR / "train.csv")
    val_df = pd.read_csv(ARTIFACTS_DIR / "val.csv")
    test_df = pd.read_csv(ARTIFACTS_DIR / "test.csv")

    with open(ARTIFACTS_DIR / "classes.json") as f:
        classes_info = json.load(f)
    classes = classes_info["classes"]
    class_to_idx = classes_info["class_to_idx"]

    mal_indices = [class_to_idx[c] for c in MALIGNANT_CLASSES]
    benign_indices = [class_to_idx[c] for c in BENIGN_CLASSES]

    # Find images
    image_paths = find_ham10000_images(str(DATA_DIR))
    print(f"Loaded image paths: {len(image_paths)} images found.")

    # Load EfficientNet-B0 Model and Temperature
    with open(ARTIFACTS_DIR / "calibration.json") as f:
        calib_data = json.load(f)
    temperature = float(calib_data["temperature"])
    print(f"EfficientNet-B0 Calibration Temperature T = {temperature:.5f}")

    checkpoint = torch.load(ARTIFACTS_DIR / "best_model.pt", map_location=device, weights_only=False)
    state_dict = checkpoint["model_state_dict"] if isinstance(checkpoint, dict) and "model_state_dict" in checkpoint else checkpoint

    model = SkinLesionClassifier(model_name="efficientnet_b0", num_classes=len(classes), pretrained=False)
    model.load_state_dict(state_dict)
    model.to(device)
    model.eval()

    scaler = TemperatureScaler()
    scaler.temperature = torch.nn.Parameter(torch.tensor([temperature]))
    scaler.to(device)
    scaler.eval()

    # Create Test DataLoader
    _, val_transform = get_transforms()
    test_dataset = SkinLesionDataset(df=test_df, image_paths=image_paths, transform=val_transform)
    test_loader = DataLoader(test_dataset, batch_size=64, shuffle=False, num_workers=0)

    # ─── INFERENCE ON TEST SET ───────────────────────────────────────────
    print("\n[1/7] Running Inference on Full Test Split (1502 images)...")
    all_raw_logits = []
    all_calib_logits = []
    all_targets = []
    all_image_ids = []

    start_time = time.perf_counter()
    with torch.no_grad():
        for images, targets, img_ids in test_loader:
            images = images.to(device)
            raw_logits = model(images)
            calib_logits = scaler(raw_logits)

            all_raw_logits.append(raw_logits.cpu())
            all_calib_logits.append(calib_logits.cpu())
            all_targets.append(targets.cpu())
            all_image_ids.extend(img_ids)

    total_infer_time = time.perf_counter() - start_time
    sec_per_image = total_infer_time / len(test_df)
    print(f"Test inference completed in {total_infer_time:.2f}s ({sec_per_image*1000:.2f} ms/image, batch_size=64).")

    raw_logits_tensor = torch.cat(all_raw_logits, dim=0)
    calib_logits_tensor = torch.cat(all_calib_logits, dim=0)
    targets_tensor = torch.cat(all_targets, dim=0)

    uncalib_probs = F.softmax(raw_logits_tensor, dim=1).numpy()
    calib_probs = F.softmax(calib_logits_tensor, dim=1).numpy()
    y_true = targets_tensor.numpy()
    y_true_str = [classes[idx] for idx in y_true]

    # Preds & scores
    y_pred_idx = np.argmax(calib_probs, axis=1)
    y_pred_str = [classes[idx] for idx in y_pred_idx]
    confidences = np.max(calib_probs, axis=1)

    # Malignant score = P(mel) + P(bcc) + P(akiec)
    malignant_scores = calib_probs[:, mal_indices].sum(axis=1)
    y_true_binary = np.isin(y_true_str, MALIGNANT_CLASSES).astype(int)

    # ─── SECTION 1: CORE METRICS ─────────────────────────────────────────
    print("\n--- Computing 7-Class Metrics ---")
    acc_7 = float(accuracy_score(y_true, y_pred_idx))
    bal_acc_7 = float(balanced_accuracy_score(y_true, y_pred_idx))
    macro_f1_7 = float(f1_score(y_true, y_pred_idx, average='macro'))

    # One-hot true labels for AUC
    y_true_onehot = np.zeros((len(y_true), len(classes)))
    for i, idx in enumerate(y_true):
        y_true_onehot[i, idx] = 1.0

    macro_auc = float(roc_auc_score(y_true_onehot, calib_probs, average='macro', multi_class='ovr'))

    per_class_auc = {}
    for c_idx, c_name in enumerate(classes):
        per_class_auc[c_name] = float(roc_auc_score(y_true_onehot[:, c_idx], calib_probs[:, c_idx]))

    cls_rep = classification_report(y_true, y_pred_idx, target_names=classes, output_dict=True)

    print(f"7-Class Overall Accuracy:  {acc_7*100:.2f}%")
    print(f"7-Class Balanced Accuracy: {bal_acc_7*100:.2f}%")
    print(f"7-Class Macro F1:          {macro_f1_7*100:.2f}%")
    print(f"7-Class Macro ROC-AUC:     {macro_auc:.4f}")

    # Confusion Matrix
    cm_counts = confusion_matrix(y_true, y_pred_idx, labels=list(range(len(classes))))
    cm_norm = cm_counts.astype(float) / cm_counts.sum(axis=1, keepdims=True)

    # Save Confusion Matrix Figure
    fig, axes = plt.subplots(1, 2, figsize=(14, 6))
    sns.heatmap(cm_counts, annot=True, fmt='d', cmap='Blues', xticklabels=classes, yticklabels=classes, ax=axes[0])
    axes[0].set_title("Test Confusion Matrix (Raw Counts)", fontsize=12, fontweight='bold')
    axes[0].set_xlabel("Predicted Diagnosis")
    axes[0].set_ylabel("True Diagnosis")

    sns.heatmap(cm_norm * 100, annot=True, fmt='.1f', cmap='Blues', xticklabels=classes, yticklabels=classes, ax=axes[1])
    axes[1].set_title("Test Confusion Matrix (Row-Normalized %)", fontsize=12, fontweight='bold')
    axes[1].set_xlabel("Predicted Diagnosis")
    axes[1].set_ylabel("True Diagnosis")

    plt.tight_layout()
    cm_fig_path = ANALYSIS_OUT_DIR / "confusion_matrix.png"
    plt.savefig(cm_fig_path, dpi=200)
    plt.close()
    print(f"Saved confusion matrix figure to {cm_fig_path}")

    # Top 5 Confusions (off-diagonal)
    off_diag = []
    for r in range(len(classes)):
        for c in range(len(classes)):
            if r != c:
                off_diag.append({
                    "true_class": classes[r],
                    "pred_class": classes[c],
                    "count": int(cm_counts[r, c]),
                    "pct_of_true": float(cm_norm[r, c] * 100)
                })
    off_diag.sort(key=lambda x: x["count"], reverse=True)
    top_5_confusions = off_diag[:5]
    print("\nTop 5 Most Frequent Confusions:")
    for conf in top_5_confusions:
        print(f"  {conf['true_class']} -> predicted as {conf['pred_class']}: {conf['count']} cases ({conf['pct_of_true']:.1f}% of true {conf['true_class']})")

    # Binary View
    def compute_binary_point(y_pred_bin, score_arr):
        tn = int(np.sum((y_true_binary == 0) & (y_pred_bin == 0)))
        fp = int(np.sum((y_true_binary == 0) & (y_pred_bin == 1)))
        fn = int(np.sum((y_true_binary == 1) & (y_pred_bin == 0)))
        tp = int(np.sum((y_true_binary == 1) & (y_pred_bin == 1)))

        acc = (tp + tn) / (tp + tn + fp + fn)
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        sens = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        spec = tn / (tn + fp) if (tn + fp) > 0 else 0.0
        f1 = (2 * prec * sens) / (prec + sens) if (prec + sens) > 0 else 0.0
        auc = float(roc_auc_score(y_true_binary, score_arr))

        return {
            "TP": tp, "TN": tn, "FP": fp, "FN": fn,
            "accuracy": float(acc),
            "precision": float(prec),
            "recall_sensitivity": float(sens),
            "specificity": float(spec),
            "f1_score": float(f1),
            "roc_auc": auc
        }

    # 1. Argmax binary:
    y_pred_argmax_bin = np.isin(y_pred_str, MALIGNANT_CLASSES).astype(int)
    bin_argmax = compute_binary_point(y_pred_argmax_bin, malignant_scores)

    # 2. Threshold 0.30:
    y_pred_030_bin = (malignant_scores >= 0.30).astype(int)
    bin_030 = compute_binary_point(y_pred_030_bin, malignant_scores)

    # 3. Threshold 0.50:
    y_pred_050_bin = (malignant_scores >= 0.50).astype(int)
    bin_050 = compute_binary_point(y_pred_050_bin, malignant_scores)

    print("\n--- Binary Screening Metrics (Benign vs Malignant) ---")
    print(f"Argmax: Sens={bin_argmax['recall_sensitivity']*100:.2f}%, Spec={bin_argmax['specificity']*100:.2f}%, Prec={bin_argmax['precision']*100:.2f}%, F1={bin_argmax['f1_score']*100:.2f}%, TP={bin_argmax['TP']}, TN={bin_argmax['TN']}, FP={bin_argmax['FP']}, FN={bin_argmax['FN']}")
    print(f"Thresh 0.30: Sens={bin_030['recall_sensitivity']*100:.2f}%, Spec={bin_030['specificity']*100:.2f}%, Prec={bin_030['precision']*100:.2f}%, F1={bin_030['f1_score']*100:.2f}%, TP={bin_030['TP']}, TN={bin_030['TN']}, FP={bin_030['FP']}, FN={bin_030['FN']}")
    print(f"Thresh 0.50: Sens={bin_050['recall_sensitivity']*100:.2f}%, Spec={bin_050['specificity']*100:.2f}%, Prec={bin_050['precision']*100:.2f}%, F1={bin_050['f1_score']*100:.2f}%, TP={bin_050['TP']}, TN={bin_050['TN']}, FP={bin_050['FP']}, FN={bin_050['FN']}")

    # ─── SECTION 2: CONFIDENCE AND CALIBRATION ────────────────────────────
    print("\n[2/7] Calibration & Confidence Reliability...")
    uncalib_ece, uncalib_bins = compute_ece(uncalib_probs, y_true, n_bins=15)
    calib_ece, calib_bins = compute_ece(calib_probs, y_true, n_bins=15)

    print(f"ECE Uncalibrated: {uncalib_ece:.5f} ({uncalib_ece*100:.2f}%)")
    print(f"ECE Calibrated:   {calib_ece:.5f} ({calib_ece*100:.2f}%)")

    # Reliability diagram
    fig, axes = plt.subplots(1, 2, figsize=(13, 5))
    # Uncalibrated diagram
    uncal_confs = [b['confidence'] for b in uncalib_bins['bins']]
    uncal_accs = [b['accuracy'] for b in uncalib_bins['bins']]
    axes[0].plot([0, 1], [0, 1], 'k--', label='Perfect calibration')
    axes[0].plot(uncal_confs, uncal_accs, 's-', color='tab:red', label=f'Uncalibrated (ECE = {uncalib_ece*100:.1f}%)')
    axes[0].set_title("Reliability Diagram: Uncalibrated Logits", fontsize=11, fontweight='bold')
    axes[0].set_xlabel("Mean Predicted Confidence")
    axes[0].set_ylabel("Empirical Accuracy")
    axes[0].set_xlim([0, 1])
    axes[0].set_ylim([0, 1])
    axes[0].grid(True, alpha=0.3)
    axes[0].legend()

    # Calibrated diagram
    cal_confs = [b['confidence'] for b in calib_bins['bins']]
    cal_accs = [b['accuracy'] for b in calib_bins['bins']]
    axes[1].plot([0, 1], [0, 1], 'k--', label='Perfect calibration')
    axes[1].plot(cal_confs, cal_accs, 'o-', color='tab:blue', label=f'Temperature Scaled T={temperature:.2f} (ECE = {calib_ece*100:.1f}%)')
    axes[1].set_title(f"Reliability Diagram: Calibrated (T = {temperature:.2f})", fontsize=11, fontweight='bold')
    axes[1].set_xlabel("Mean Predicted Confidence")
    axes[1].set_ylabel("Empirical Accuracy")
    axes[1].set_xlim([0, 1])
    axes[1].set_ylim([0, 1])
    axes[1].grid(True, alpha=0.3)
    axes[1].legend()

    plt.tight_layout()
    rel_fig_path = ANALYSIS_OUT_DIR / "reliability_diagram.png"
    plt.savefig(rel_fig_path, dpi=200)
    plt.close()
    print(f"Saved reliability diagram to {rel_fig_path}")

    # Confidence Buckets: <0.5, 0.5-0.7, 0.7-0.9, >0.9
    buckets_def = [
        ("<0.5", 0.0, 0.5),
        ("0.5-0.7", 0.5, 0.7),
        ("0.7-0.9", 0.7, 0.9),
        (">0.9", 0.9, 1.0001)
    ]
    bucket_results = []
    is_correct_7 = (y_pred_idx == y_true)

    for label, low, high in buckets_def:
        mask = (confidences >= low) & (confidences < high)
        cnt = int(np.sum(mask))
        if cnt > 0:
            b_acc = float(np.mean(is_correct_7[mask]))
            b_conf = float(np.mean(confidences[mask]))
            b_err = 1.0 - b_acc
        else:
            b_acc, b_conf, b_err = 0.0, 0.0, 0.0
        bucket_results.append({
            "bucket": label,
            "count": cnt,
            "pct_of_test": float(cnt / len(test_df) * 100),
            "mean_confidence": b_conf,
            "accuracy": b_acc,
            "error_rate": b_err
        })

    print("\nConfidence Buckets Analysis:")
    for b in bucket_results:
        print(f"  Bucket {b['bucket']:<8}: {b['count']:>4} images ({b['pct_of_test']:>5.1f}%) | Accuracy: {b['accuracy']*100:>5.1f}% | Error Rate: {b['error_rate']*100:>5.1f}% | Mean Conf: {b['mean_confidence']*100:>5.1f}%")

    # Share of all errors with confidence < 0.5
    total_errors_mask = ~is_correct_7
    total_errors_count = int(np.sum(total_errors_mask))
    low_conf_mask = (confidences < 0.5)
    errors_low_conf = int(np.sum(total_errors_mask & low_conf_mask))
    share_errors_low_conf = float(errors_low_conf / total_errors_count) if total_errors_count > 0 else 0.0

    # Share of missed malignant cases with confidence < 0.5
    missed_mal_mask_030 = (y_true_binary == 1) & (malignant_scores < 0.30)
    total_missed_mal_030 = int(np.sum(missed_mal_mask_030))
    missed_mal_low_conf_030 = int(np.sum(missed_mal_mask_030 & low_conf_mask))
    share_missed_mal_low_conf_030 = float(missed_mal_low_conf_030 / total_missed_mal_030) if total_missed_mal_030 > 0 else 0.0

    print(f"\nShare of ALL 7-class errors with confidence < 0.5: {errors_low_conf}/{total_errors_count} ({share_errors_low_conf*100:.2f}%)")
    print(f"Share of MISSED MALIGNANT (at th=0.30) with confidence < 0.5: {missed_mal_low_conf_030}/{total_missed_mal_030} ({share_missed_mal_low_conf_030*100:.2f}%)")

    # ─── SECTION 3: ERROR ANALYSIS ───────────────────────────────────────
    print("\n[3/7] In-Depth Error Analysis on Missed Malignant Cases...")
    test_df["image_id"] = all_image_ids
    test_df["true_dx"] = y_true_str
    test_df["pred_dx"] = y_pred_str
    test_df["confidence"] = confidences
    test_df["malignant_score"] = malignant_scores
    test_df["flagged_030"] = y_pred_030_bin
    test_df["is_malignant_true"] = y_true_binary

    missed_mal_df = test_df[missed_mal_mask_030].copy()
    print(f"Total missed malignant cases at threshold 0.30: {len(missed_mal_df)} / {np.sum(y_true_binary)} ({len(missed_mal_df)/np.sum(y_true_binary)*100:.2f}% missed, sensitivity = {100 - len(missed_mal_df)/np.sum(y_true_binary)*100:.2f}%)")

    missed_breakdown = {}
    examples_per_type = {}
    per_class_recall_030 = {}

    for mal_cls in MALIGNANT_CLASSES:
        cls_total = int(np.sum(test_df["true_dx"] == mal_cls))
        cls_missed_df = missed_mal_df[missed_mal_df["true_dx"] == mal_cls]
        cls_missed_cnt = len(cls_missed_df)
        cls_recall = float((cls_total - cls_missed_cnt) / cls_total) if cls_total > 0 else 0.0
        avg_score = float(cls_missed_df["malignant_score"].mean()) if cls_missed_cnt > 0 else 0.0

        per_class_recall_030[mal_cls] = cls_recall
        missed_breakdown[mal_cls] = {
            "total_in_test": cls_total,
            "missed_count": cls_missed_cnt,
            "recall_at_030": cls_recall,
            "miss_rate_pct": float(cls_missed_cnt / cls_total * 100) if cls_total > 0 else 0.0,
            "avg_malignant_score": avg_score
        }

        # 6 examples per type
        sample_ex = cls_missed_df.head(6)[["image_id", "pred_dx", "malignant_score", "confidence"]].to_dict(orient="records")
        examples_per_type[mal_cls] = sample_ex

        print(f"  {mal_cls.upper()}: {cls_missed_cnt} missed out of {cls_total} (Recall@0.30 = {cls_recall*100:.2f}%, Avg Malignant Score of Missed = {avg_score:.4f})")

    # Patient / Lesion leakage check
    print("\n--- Split Leakage & Disjointness Check ---")
    train_lesions = set(train_df["lesion_id"])
    val_lesions = set(val_df["lesion_id"])
    test_lesions = set(test_df["lesion_id"])

    overlap_train_test = len(train_lesions.intersection(test_lesions))
    overlap_train_val = len(train_lesions.intersection(val_lesions))
    overlap_val_test = len(val_lesions.intersection(test_lesions))

    print(f"Train split: {len(train_df)} images across {len(train_lesions)} unique lesions")
    print(f"Val split:   {len(val_df)} images across {len(val_lesions)} unique lesions")
    print(f"Test split:  {len(test_df)} images across {len(test_lesions)} unique lesions")
    print(f"Overlap Train ∩ Test (lesion_id): {overlap_train_test}")
    print(f"Overlap Train ∩ Val  (lesion_id): {overlap_train_val}")
    print(f"Overlap Val ∩ Test   (lesion_id): {overlap_val_test}")

    # Training curves & Overfitting check from log
    print("\n--- Training Curves Analysis (from train_full.log) ---")
    log_path = PROJECT_ROOT / "ml" / "train_full.log"
    training_epochs_data = []
    best_val_epoch = None
    best_val_acc = 0.0

    if log_path.exists():
        with open(log_path) as f:
            for line in f:
                if "[FineTune " in line:
                    # e.g.: [FineTune 6/7] Loss: 0.6834 | Train BalAcc: 77.27% | Val BalAcc: 63.67% | Melanoma Recall: 59.54% (259.7s)
                    parts = line.split("[FineTune ")[1]
                    epoch_str = parts.split("]")[0]
                    loss = float(parts.split("Loss: ")[1].split(" |")[0])
                    train_acc = float(parts.split("Train BalAcc: ")[1].split("%")[0])
                    val_acc = float(parts.split("Val BalAcc: ")[1].split("%")[0])
                    mel_rec = float(parts.split("Melanoma Recall: ")[1].split("%")[0])

                    training_epochs_data.append({
                        "epoch": epoch_str,
                        "loss": loss,
                        "train_bal_acc": train_acc,
                        "val_bal_acc": val_acc,
                        "melanoma_recall": mel_rec,
                        "generalization_gap": train_acc - val_acc
                    })
                    if val_acc > best_val_acc:
                        best_val_acc = val_acc
                        best_val_epoch = epoch_str

    print(f"Best Validation Epoch: FineTune {best_val_epoch} with Val Balanced Accuracy = {best_val_acc:.2f}%")
    if training_epochs_data:
        final_epoch = training_epochs_data[-1]
        print(f"Final FineTune Epoch {final_epoch['epoch']}: Train BalAcc={final_epoch['train_bal_acc']:.2f}% vs Val BalAcc={final_epoch['val_bal_acc']:.2f}% (Gap: {final_epoch['generalization_gap']:.2f}%)")
        print(f"Best Epoch {best_val_epoch}: Gap = {[e for e in training_epochs_data if e['epoch']==best_val_epoch][0]['generalization_gap']:.2f}%")

    # ─── SECTION 4: ROBUSTNESS EVALUATION ─────────────────────────────────
    print("\n[4/7] Robustness Evaluation on 200 Sampled Test Images...")
    np.random.seed(42)
    sample_indices = np.random.choice(len(test_df), size=200, replace=False)
    sample_df = test_df.iloc[sample_indices].copy().reset_index(drop=True)

    perturbations = [
        "baseline_clean",
        "jpeg_q40",
        "brightness_minus30",
        "brightness_plus30",
        "gaussian_blur",
        "center_crop_20pct",
        "rotation_90deg"
    ]

    mean_imnet = [0.485, 0.456, 0.406]
    std_imnet = [0.229, 0.224, 0.225]

    def apply_perturbation(img: Image.Image, p_type: str) -> Image.Image:
        if p_type == "baseline_clean":
            return img
        elif p_type == "jpeg_q40":
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=40)
            buf.seek(0)
            return Image.open(buf).convert("RGB")
        elif p_type == "brightness_minus30":
            return ImageEnhance.Brightness(img).enhance(0.7)
        elif p_type == "brightness_plus30":
            return ImageEnhance.Brightness(img).enhance(1.3)
        elif p_type == "gaussian_blur":
            return img.filter(ImageFilter.GaussianBlur(radius=2))
        elif p_type == "center_crop_20pct":
            w, h = img.size
            return img.crop((int(0.1 * w), int(0.1 * h), int(0.9 * w), int(0.9 * h)))
        elif p_type == "rotation_90deg":
            return img.rotate(90, expand=True)
        return img

    robustness_results = []
    baseline_recall = None

    # Measure single-image inference timing accurately
    single_image_latencies = []

    for p_type in perturbations:
        p_tensors = []
        p_targets = []
        p_is_mal = []

        for idx, row in sample_df.iterrows():
            img_path = image_paths[row["image_id"]]
            with Image.open(img_path) as raw_img:
                raw_img = raw_img.convert("RGB")
                pert_img = apply_perturbation(raw_img, p_type)
                # Apply evaluation pre-processing (Resize to 256, CenterCrop to 224, Normalize)
                val_tensor = val_transform(pert_img)
                p_tensors.append(val_tensor)
                p_targets.append(class_to_idx[row["dx"]])
                p_is_mal.append(1 if row["dx"] in MALIGNANT_CLASSES else 0)

        p_tensor_batch = torch.stack(p_tensors, dim=0)
        p_loader = DataLoader(torch.utils.data.TensorDataset(p_tensor_batch, torch.tensor(p_targets)), batch_size=32, shuffle=False)

        pert_calib_probs = []
        with torch.no_grad():
            for b_images, _ in p_loader:
                t0 = time.perf_counter()
                b_images = b_images.to(device)
                logits = scaler(model(b_images))
                if p_type == "baseline_clean":
                    # timing measurement
                    torch.mps.synchronize() if device.type == "mps" else None
                    single_image_latencies.append((time.perf_counter() - t0) / len(b_images))
                probs = F.softmax(logits, dim=1).cpu().numpy()
                pert_calib_probs.append(probs)

        pert_calib_probs = np.concatenate(pert_calib_probs, axis=0)
        pert_preds = np.argmax(pert_calib_probs, axis=1)
        pert_confs = np.max(pert_calib_probs, axis=1)
        pert_mal_scores = pert_calib_probs[:, mal_indices].sum(axis=1)

        p_acc = float(accuracy_score(p_targets, pert_preds))
        p_conf = float(np.mean(pert_confs))

        # Binary recall at threshold 0.30
        p_targets_bin = np.array(p_is_mal)
        p_flagged_030 = (pert_mal_scores >= 0.30).astype(int)
        mal_count = int(np.sum(p_targets_bin == 1))
        p_bin_recall = float(np.sum((p_targets_bin == 1) & (p_flagged_030 == 1)) / mal_count) if mal_count > 0 else 0.0

        if p_type == "baseline_clean":
            baseline_recall = p_bin_recall
            drop = 0.0
        else:
            drop = float(baseline_recall - p_bin_recall)

        robustness_results.append({
            "perturbation": p_type,
            "accuracy": p_acc,
            "mean_confidence": p_conf,
            "binary_recall_030": p_bin_recall,
            "recall_drop": drop
        })
        print(f"  {p_type:<22}: Acc={p_acc*100:>5.2f}% | MeanConf={p_conf*100:>5.2f}% | MalRecall@0.30={p_bin_recall*100:>5.2f}% | Drop={drop*100:>+5.2f}%")

    avg_single_latency_ms = np.mean(single_image_latencies) * 1000
    print(f"Inference latency on {device.type.upper()}: {avg_single_latency_ms:.2f} ms/image ({1000/avg_single_latency_ms:.1f} img/sec)")

    # ─── SECTION 5: MODEL COMPARISON ─────────────────────────────────────
    print("\n[5/7] Model Comparison across Saved Architectures...")
    models_comparison = []

    # EfficientNet-B0 (our primary model)
    mel_idx = class_to_idx["mel"]
    eff_mel_recall = float(np.sum((y_true == mel_idx) & (y_pred_idx == mel_idx)) / np.sum(y_true == mel_idx))
    models_comparison.append({
        "model_name": "EfficientNet-B0",
        "accuracy": acc_7,
        "balanced_accuracy": bal_acc_7,
        "melanoma_recall": eff_mel_recall,
        "binary_recall_030": bin_030["recall_sensitivity"],
        "binary_specificity_030": bin_030["specificity"],
        "macro_roc_auc": macro_auc,
        "status": "Available & Verified"
    })

    # MobileNetV3
    mobilenet_ckpt = PROJECT_ROOT / "ml" / "artifacts_mobilenet" / "best_model.pt"
    mobilenet_calib = PROJECT_ROOT / "ml" / "artifacts_mobilenet" / "calibration.json"
    if mobilenet_ckpt.exists() and mobilenet_calib.exists():
        print("  Evaluating MobileNetV3 checkpoint on test split...")
        with open(mobilenet_calib) as f:
            mob_cal_data = json.load(f)
        mob_temp = float(mob_cal_data["temperature"])

        mob_model = SkinLesionClassifier(model_name="mobilenetv3_large_100", num_classes=len(classes), pretrained=False)
        mob_ckpt_obj = torch.load(mobilenet_ckpt, map_location=device, weights_only=False)
        mob_sd = mob_ckpt_obj["model_state_dict"] if isinstance(mob_ckpt_obj, dict) and "model_state_dict" in mob_ckpt_obj else mob_ckpt_obj
        mob_model.load_state_dict(mob_sd)
        mob_model.to(device)
        mob_model.eval()

        mob_scaler = TemperatureScaler()
        mob_scaler.temperature = torch.nn.Parameter(torch.tensor([mob_temp]))
        mob_scaler.to(device)
        mob_scaler.eval()

        mob_calib_logits = []
        with torch.no_grad():
            for images, _, _ in test_loader:
                images = images.to(device)
                logits = mob_scaler(mob_model(images))
                mob_calib_logits.append(logits.cpu())
        mob_probs = F.softmax(torch.cat(mob_calib_logits, dim=0), dim=1).numpy()
        mob_preds = np.argmax(mob_probs, axis=1)

        mob_acc = float(accuracy_score(y_true, mob_preds))
        mob_bal_acc = float(balanced_accuracy_score(y_true, mob_preds))
        mob_mel_recall = float(np.sum((y_true == mel_idx) & (mob_preds == mel_idx)) / np.sum(y_true == mel_idx))
        mob_mal_scores = mob_probs[:, mal_indices].sum(axis=1)
        mob_flagged_030 = (mob_mal_scores >= 0.30).astype(int)
        mob_bin_recall_030 = float(np.sum((y_true_binary == 1) & (mob_flagged_030 == 1)) / np.sum(y_true_binary == 1))
        mob_bin_spec_030 = float(np.sum((y_true_binary == 0) & (mob_flagged_030 == 0)) / np.sum(y_true_binary == 0))
        mob_macro_auc = float(roc_auc_score(y_true_onehot, mob_probs, average='macro', multi_class='ovr'))

        models_comparison.append({
            "model_name": "MobileNetV3-Large",
            "accuracy": mob_acc,
            "balanced_accuracy": mob_bal_acc,
            "melanoma_recall": mob_mel_recall,
            "binary_recall_030": mob_bin_recall_030,
            "binary_specificity_030": mob_bin_spec_030,
            "macro_roc_auc": mob_macro_auc,
            "status": "Available & Verified"
        })
    else:
        models_comparison.append({
            "model_name": "MobileNetV3-Large",
            "status": "Missing checkpoint or calibration"
        })

    # Random Forest
    rf_joblib_path = PROJECT_ROOT / "ml" / "artifacts_rf" / "random_forest_calibrated.joblib"
    rf_emb_path = PROJECT_ROOT / "ml" / "artifacts_rf" / "embeddings.npz"
    if rf_joblib_path.exists() and rf_emb_path.exists():
        print("  Evaluating Random Forest on cached test embeddings...")
        rf_model = joblib.load(rf_joblib_path)
        npz_data = np.load(rf_emb_path)
        X_test_emb = npz_data["X_test"]
        y_test_emb = npz_data["y_test"]

        rf_probs = rf_model.predict_proba(X_test_emb)
        rf_preds = np.argmax(rf_probs, axis=1)

        rf_acc = float(accuracy_score(y_test_emb, rf_preds))
        rf_bal_acc = float(balanced_accuracy_score(y_test_emb, rf_preds))
        rf_mel_recall = float(np.sum((y_test_emb == mel_idx) & (rf_preds == mel_idx)) / np.sum(y_test_emb == mel_idx))
        rf_mal_scores = rf_probs[:, mal_indices].sum(axis=1)
        rf_flagged_030 = (rf_mal_scores >= 0.30).astype(int)
        rf_bin_recall_030 = float(np.sum((y_true_binary == 1) & (rf_flagged_030 == 1)) / np.sum(y_true_binary == 1))
        rf_bin_spec_030 = float(np.sum((y_true_binary == 0) & (rf_flagged_030 == 0)) / np.sum(y_true_binary == 0))
        rf_macro_auc = float(roc_auc_score(y_true_onehot, rf_probs, average='macro', multi_class='ovr'))

        models_comparison.append({
            "model_name": "Random Forest (300 trees)",
            "accuracy": rf_acc,
            "balanced_accuracy": rf_bal_acc,
            "melanoma_recall": rf_mel_recall,
            "binary_recall_030": rf_bin_recall_030,
            "binary_specificity_030": rf_bin_spec_030,
            "macro_roc_auc": rf_macro_auc,
            "status": "Available & Verified"
        })
    else:
        models_comparison.append({
            "model_name": "Random Forest",
            "status": "Missing checkpoint or embeddings"
        })

    print("\nModel Comparison Table:")
    for mc in models_comparison:
        if mc.get("accuracy"):
            print(f"  {mc['model_name']:<25}: Acc={mc['accuracy']*100:.2f}% | BalAcc={mc['balanced_accuracy']*100:.2f}% | MelRecall={mc['melanoma_recall']*100:.2f}% | BinRecall@0.30={mc['binary_recall_030']*100:.2f}% | AUC={mc['macro_roc_auc']:.4f}")
        else:
            print(f"  {mc['model_name']:<25}: {mc['status']}")

    # ─── SECTION 6: APP CHECK ─────────────────────────────────────────────
    print("\n[6/7] App Check: Demo Candidates & Non-Skin Gate Validation...")
    # 1. 10 test images the app would most likely mislabel
    # Find incorrect predictions with highest confidence (confidently wrong)
    mislabel_candidates = test_df[test_df["true_dx"] != test_df["pred_dx"]].copy()
    mislabel_candidates.sort_values(by="confidence", ascending=False, inplace=True)
    top_10_mislabeled = mislabel_candidates.head(10)[["image_id", "true_dx", "pred_dx", "confidence", "malignant_score"]].to_dict(orient="records")
    for item in top_10_mislabeled:
        item["file_path"] = image_paths[item["image_id"]]

    print("\nTop 10 Most Likely Confidently Mislabeled Test Images:")
    for i, m in enumerate(top_10_mislabeled, 1):
        print(f"  {i}. {m['image_id']}: True={m['true_dx']} -> Pred={m['pred_dx']} (Confidence: {m['confidence']*100:.1f}%, MalignantScore: {m['malignant_score']*100:.1f}%)")

    # 2. 6 test images in suspicious zone: 0.30 <= malignant_score < 0.50
    suspicious_candidates = test_df[(test_df["malignant_score"] >= 0.30) & (test_df["malignant_score"] < 0.50)].copy()
    # pick 6 diverse ones across different true diagnoses
    suspicious_candidates.sort_values(by="malignant_score", inplace=True)
    six_suspicious = suspicious_candidates.head(6)[["image_id", "true_dx", "pred_dx", "confidence", "malignant_score"]].to_dict(orient="records")
    for item in six_suspicious:
        item["file_path"] = image_paths[item["image_id"]]

    print("\n6 Demo Images in Suspicious Zone (0.30 <= Malignant Score < 0.50):")
    for i, s in enumerate(six_suspicious, 1):
        print(f"  {i}. {s['image_id']}: True={s['true_dx']} -> Pred={s['pred_dx']} (MalignantScore: {s['malignant_score']*100:.1f}%, Confidence: {s['confidence']*100:.1f}%)")

    # 3. Non-skin gate validation on 100 random test images
    np.random.seed(123)
    gate_sample_ids = np.random.choice(test_df["image_id"].values, size=100, replace=False)

    rejected_images = []
    gate_stats = []

    for img_id in gate_sample_ids:
        fpath = image_paths[img_id]
        with Image.open(fpath) as img:
            img_rgb = img.convert("RGB")
            w, h = img_rgb.size

            # Match frontend validateSkinImage:
            target_w = min(w, 300)
            target_h = min(h, 300)
            img_resized = img_rgb.resize((target_w, target_h), Image.Resampling.BILINEAR)
            pixels = np.array(img_resized)  # shape (H, W, 3)

            r = pixels[:, :, 0].astype(int)
            g = pixels[:, :, 1].astype(int)
            b = pixels[:, :, 2].astype(int)

            lum = 0.299 * r + 0.587 * g + 0.114 * b
            total_lum = np.sum(lum)
            min_lum = np.min(lum)
            max_lum = np.max(lum)
            total_pixels = target_w * target_h

            max_rgb = np.maximum(np.maximum(r, g), b)
            min_rgb = np.minimum(np.minimum(r, g), b)

            is_skin = (
                (r > 60) & (g > 35) & (b > 20) &
                ((max_rgb - min_rgb) > 15) &
                (np.abs(r - g) > 15) &
                (r > g) & (r > b)
            )

            skin_pixels = np.sum(is_skin)
            skin_cov = round(float(skin_pixels / total_pixels) * 100)
            avg_lum = total_lum / total_pixels
            contrast_score = round(float((max_lum - min_lum) / 255.0) * 100)
            lighting_score = round(float(min(100, max(0, 100 - abs(avg_lum - 128)))))

            rejection_reason = None
            if w < 200 or h < 200:
                rejection_reason = "Resolution too low (<200x200)"
            elif skin_cov < 35:
                rejection_reason = f"Non-skin image detected (skin coverage {skin_cov}% < 35%)"
            elif lighting_score < 20:
                rejection_reason = f"Poor illumination (lighting score {lighting_score} < 20)"

            if rejection_reason is not None:
                rejected_images.append({
                    "image_id": img_id,
                    "reason": rejection_reason,
                    "skin_coverage": skin_cov,
                    "lighting_score": lighting_score
                })

            gate_stats.append({
                "skin_coverage": skin_cov,
                "lighting_score": lighting_score
            })

    rejection_rate = float(len(rejected_images) / 100 * 100)
    print(f"\nNon-skin gate validation on 100 random dermoscopic test images:")
    print(f"  Rejected: {len(rejected_images)} / 100 ({rejection_rate:.1f}% false rejection rate)")
    if rejected_images:
        print("  False rejections encountered:")
        for r in rejected_images:
            print(f"    - {r['image_id']}: {r['reason']}")
    else:
        print("  0 false rejections! All 100 genuine skin lesion images successfully passed.")

    # ─── SAVE STRUCTURED RESULTS JSON ────────────────────────────────────
    results_json = {
        "model_name": "EfficientNet-B0 (HAM10000 7-class)",
        "checkpoint": str(ARTIFACTS_DIR / "best_model.pt"),
        "temperature": temperature,
        "test_split_size": len(test_df),
        "core_metrics_7class": {
            "overall_accuracy": acc_7,
            "balanced_accuracy": bal_acc_7,
            "macro_f1": macro_f1_7,
            "macro_roc_auc": macro_auc,
            "per_class_auc": per_class_auc,
            "classification_report": cls_rep,
            "confusion_matrix_counts": cm_counts.tolist(),
            "confusion_matrix_normalized": cm_norm.tolist(),
            "top_5_confusions": top_5_confusions
        },
        "binary_metrics": {
            "argmax_operating_point": bin_argmax,
            "threshold_030_operating_point": bin_030,
            "threshold_050_operating_point": bin_050
        },
        "calibration": {
            "uncalibrated_ece": uncalib_ece,
            "calibrated_ece": calib_ece,
            "confidence_buckets": bucket_results,
            "share_all_errors_conf_under_05": share_errors_low_conf,
            "share_missed_mal_conf_under_05_thresh030": share_missed_mal_low_conf_030
        },
        "error_analysis": {
            "missed_malignant_at_030": {
                "total_missed": len(missed_mal_df),
                "total_malignant_in_test": int(np.sum(y_true_binary)),
                "breakdown_by_class": missed_breakdown,
                "examples_per_type": examples_per_type
            },
            "per_class_recall_at_030": per_class_recall_030,
            "split_disjointness": {
                "train_images": len(train_df),
                "train_lesions": len(train_lesions),
                "val_images": len(val_df),
                "val_lesions": len(val_lesions),
                "test_images": len(test_df),
                "test_lesions": len(test_lesions),
                "overlap_train_test": overlap_train_test,
                "overlap_train_val": overlap_train_val,
                "overlap_val_test": overlap_val_test
            },
            "training_curves_summary": {
                "best_val_epoch": best_val_epoch,
                "best_val_bal_acc": best_val_acc,
                "epochs_logged": training_epochs_data
            }
        },
        "robustness_200_images": {
            "perturbations": robustness_results,
            "avg_inference_latency_ms": avg_single_latency_ms,
            "device": str(device)
        },
        "model_comparison": models_comparison,
        "app_check": {
            "top_10_mislabeled": top_10_mislabeled,
            "six_suspicious_demo_images": six_suspicious,
            "non_skin_gate_test": {
                "images_tested": 100,
                "rejected_count": len(rejected_images),
                "rejection_rate_pct": rejection_rate,
                "rejected_details": rejected_images
            }
        }
    }

    with open(ANALYSIS_OUT_DIR / "evaluation_results.json", "w") as f:
        json.dump(results_json, f, indent=2)
    print(f"\nSaved structured evaluation results to {ANALYSIS_OUT_DIR / 'evaluation_results.json'}")

    return results_json

if __name__ == "__main__":
    run_evaluation()
