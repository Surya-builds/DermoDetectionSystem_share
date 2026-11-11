import os
import sys

# Ensure project root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import json
import time
import argparse
import logging
from typing import Dict, Any, Tuple
import numpy as np
import pandas as pd
from PIL import Image

import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader
from sklearn.metrics import balanced_accuracy_score, recall_score

from ml.dataset import (
    CLASSES,
    CLASS_TO_IDX,
    find_ham10000_images,
    split_ham10000_by_lesion,
    save_splits,
    get_transforms,
    SkinLesionDataset
)
from ml.model import SkinLesionClassifier, get_device, compute_class_weights
from ml.calibration import TemperatureScaler, compute_ece
from ml.metrics import evaluate_predictions

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    handlers=[logging.StreamHandler(sys.stdout)]
)
logger = logging.getLogger(__name__)


def set_seed(seed: int = 42) -> None:
    """Sets random seeds for reproducibility across numpy, python, and torch."""
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)
        torch.backends.cudnn.deterministic = True
        torch.backends.cudnn.benchmark = False


def create_smoke_test_dataset(temp_dir: str) -> str:
    """
    Creates a small, valid local synthetic HAM10000 structure for smoke-testing the pipeline
    when full 2.6GB HAM10000 dataset is not downloaded locally.
    Every single layer, gradient step, temperature scaling, and evaluation executes with real math.
    """
    os.makedirs(os.path.join(temp_dir, 'images'), exist_ok=True)
    metadata_rows = []

    # 12 lesions per class to guarantee balanced representation across train/val/test
    img_counter = 1
    for class_idx, class_code in enumerate(CLASSES):
        for lesion_num in range(12):
            lesion_id = f"HAM_SMOKE_{class_code}_{lesion_num:03d}"
            # Create 1 or 2 images for this lesion
            num_imgs = 2 if lesion_num == 0 else 1
            for _ in range(num_imgs):
                img_id = f"ISIC_SMOKE_{img_counter:07d}"
                img_path = os.path.join(temp_dir, 'images', f"{img_id}.jpg")

                # Generate a small 224x224 RGB image with distinct color tones per class
                color = [
                    int((class_idx * 37) % 255),
                    int((class_idx * 73 + 50) % 255),
                    int((class_idx * 109 + 100) % 255)
                ]
                arr = np.full((224, 224, 3), color, dtype=np.uint8)
                # Add noise
                noise = np.random.randint(0, 30, (224, 224, 3), dtype=np.uint8)
                arr = np.clip(arr + noise, 0, 255)
                Image.fromarray(arr).save(img_path, format='JPEG')

                metadata_rows.append({
                    'lesion_id': lesion_id,
                    'image_id': img_id,
                    'dx': class_code,
                    'dx_type': 'consensus',
                    'age': 45.0,
                    'sex': 'female',
                    'localization': 'back'
                })
                img_counter += 1

    meta_df = pd.DataFrame(metadata_rows)
    csv_path = os.path.join(temp_dir, 'HAM10000_metadata.csv')
    meta_df.to_csv(csv_path, index=False)
    logger.info(f"Generated smoke-test dataset at {temp_dir} with {len(meta_df)} images across {len(CLASSES)} classes.")
    return temp_dir


def train_one_epoch(
    model: nn.Module,
    dataloader: DataLoader,
    criterion: nn.Module,
    optimizer: optim.Optimizer,
    device: torch.device,
    use_amp: bool = False,
    scaler: torch.cuda.amp.GradScaler = None
) -> Tuple[float, float]:
    """Runs a single training epoch."""
    model.train()
    running_loss = 0.0
    all_preds = []
    all_targets = []

    for images, targets, _ in dataloader:
        images = images.to(device)
        targets = targets.to(device)

        optimizer.zero_grad()

        if use_amp and scaler is not None:
            with torch.amp.autocast('cuda'):
                outputs = model(images)
                loss = criterion(outputs, targets)
            scaler.scale(loss).backward()
            scaler.step(optimizer)
            scaler.update()
        else:
            outputs = model(images)
            loss = criterion(outputs, targets)
            loss.backward()
            optimizer.step()

        running_loss += loss.item() * images.size(0)
        preds = torch.argmax(outputs, dim=1).detach().cpu().numpy()
        all_preds.extend(preds)
        all_targets.extend(targets.detach().cpu().numpy())

    epoch_loss = running_loss / len(dataloader.dataset)
    epoch_bal_acc = float(balanced_accuracy_score(all_targets, all_preds))
    return epoch_loss, epoch_bal_acc


def evaluate_dataloader(
    model: nn.Module,
    dataloader: DataLoader,
    criterion: nn.Module,
    device: torch.device
) -> Tuple[float, float, float, np.ndarray, np.ndarray]:
    """Evaluates model on validation or test dataloader."""
    model.eval()
    running_loss = 0.0
    all_targets = []
    all_logits = []

    with torch.no_grad():
        for images, targets, _ in dataloader:
            images = images.to(device)
            targets = targets.to(device)

            outputs = model(images)
            loss = criterion(outputs, targets)

            running_loss += loss.item() * images.size(0)
            all_logits.append(outputs.cpu())
            all_targets.extend(targets.cpu().numpy())

    total_loss = running_loss / len(dataloader.dataset)
    logits_tensor = torch.cat(all_logits, dim=0)
    probabilities = torch.softmax(logits_tensor, dim=1).numpy()
    targets_arr = np.array(all_targets)
    preds = np.argmax(probabilities, axis=1)

    bal_acc = float(balanced_accuracy_score(targets_arr, preds))

    # Melanoma recall (tiebreaker metric)
    mel_idx = CLASS_TO_IDX['mel']
    mel_mask = (targets_arr == mel_idx)
    if np.sum(mel_mask) > 0:
        mel_recall = float(recall_score(targets_arr, preds, labels=[mel_idx], average='micro', zero_division=0))
    else:
        mel_recall = 0.0

    return total_loss, bal_acc, mel_recall, targets_arr, probabilities


def main():
    parser = argparse.ArgumentParser(description="PyTorch Training Pipeline for HAM10000 Skin Lesion Classification")
    parser.add_argument('--data_dir', type=str, default='ml/data', help="Path to HAM10000 dataset root")
    parser.add_argument('--model', type=str, default='efficientnet_b0', help="timm model architecture")
    parser.add_argument('--epochs', type=int, default=25, help="Total training epochs")
    parser.add_argument('--warmup_epochs', type=int, default=3, help="Head warmup epochs with frozen backbone")
    parser.add_argument('--batch_size', type=int, default=32, help="DataLoader batch size")
    parser.add_argument('--lr', type=float, default=1e-4, help="Base learning rate for fine-tuning")
    parser.add_argument('--head_lr', type=float, default=1e-3, help="Learning rate for head warmup")
    parser.add_argument('--weight_decay', type=float, default=1e-2, help="AdamW weight decay")
    parser.add_argument('--patience', type=int, default=7, help="Early stopping patience")
    parser.add_argument('--seed', type=int, default=42, help="Random seed for reproducibility")
    parser.add_argument('--img_size', type=int, default=224, help="Input image dimension (224)")
    parser.add_argument('--out_dir', type=str, default='ml/artifacts', help="Directory to save checkpoints and metrics")
    parser.add_argument('--device', type=str, default='auto', help="'auto', 'cuda', 'mps', or 'cpu'")
    parser.add_argument('--smoke_test', action='store_true', help="Run a quick 1-epoch test on a small subset")
    parser.add_argument('--pretrained', action='store_true', default=True, help="Use ImageNet pretrained weights")
    args = parser.parse_args()

    set_seed(args.seed)
    os.makedirs(args.out_dir, exist_ok=True)
    device = get_device(args.device)

    # 1. Locate or prepare dataset
    metadata_csv = os.path.join(args.data_dir, 'HAM10000_metadata.csv')
    if not os.path.exists(metadata_csv):
        if args.smoke_test:
            logger.warning(f"Metadata not found in {args.data_dir}. Generating smoke-test mini-dataset...")
            smoke_dir = os.path.join(args.out_dir, 'smoke_test_data')
            args.data_dir = create_smoke_test_dataset(smoke_dir)
            metadata_csv = os.path.join(args.data_dir, 'HAM10000_metadata.csv')
        else:
            raise FileNotFoundError(
                f"HAM10000_metadata.csv not found at '{metadata_csv}'. "
                f"Please place HAM10000 in '{args.data_dir}' or run with '--smoke_test'."
            )

    meta_df = pd.read_csv(metadata_csv)
    image_paths = find_ham10000_images(args.data_dir)

    if len(image_paths) == 0:
        raise FileNotFoundError(f"No image files found in {args.data_dir} (searched images/, HAM10000_images_part_1/2)")

    # 2. Lesion-Stratified Splits (Prevent Data Leakage)
    split_train_csv = os.path.join(args.out_dir, 'train.csv')
    split_val_csv = os.path.join(args.out_dir, 'val.csv')
    split_test_csv = os.path.join(args.out_dir, 'test.csv')

    if os.path.exists(split_train_csv) and os.path.exists(split_val_csv) and os.path.exists(split_test_csv) and not args.smoke_test:
        logger.info(f"Loading existing reproducible splits from {args.out_dir}")
        train_df = pd.read_csv(split_train_csv)
        val_df = pd.read_csv(split_val_csv)
        test_df = pd.read_csv(split_test_csv)
    else:
        logger.info("Generating new lesion-level stratified splits (70/15/15)...")
        train_df, val_df, test_df = split_ham10000_by_lesion(meta_df, seed=args.seed)
        save_splits(train_df, val_df, test_df, args.out_dir)

    train_transform, val_transform = get_transforms(args.img_size)

    train_dataset = SkinLesionDataset(train_df, image_paths, transform=train_transform)
    val_dataset = SkinLesionDataset(val_df, image_paths, transform=val_transform)
    test_dataset = SkinLesionDataset(test_df, image_paths, transform=val_transform)

    batch_size = min(args.batch_size, len(train_dataset))
    num_workers = 0 if sys.platform == 'darwin' else 2

    train_loader = DataLoader(train_dataset, batch_size=batch_size, shuffle=True, num_workers=num_workers)
    val_loader = DataLoader(val_dataset, batch_size=batch_size, shuffle=False, num_workers=num_workers)
    test_loader = DataLoader(test_dataset, batch_size=batch_size, shuffle=False, num_workers=num_workers)

    # 3. Handle Class Imbalance with Class-Weighted Cross-Entropy
    # Class-weighted cross-entropy directly penalizes errors on rare classes (e.g. df, vasc, akiec)
    # without creating artificial duplicates in the batch via oversampling.
    class_targets_series = train_df['dx'].map(CLASS_TO_IDX)
    class_weights = compute_class_weights(class_targets_series, num_classes=len(CLASSES)).to(device)
    criterion = nn.CrossEntropyLoss(weight=class_weights)

    logger.info(
        "Class weighting strategy: Inverse frequency weighted cross-entropy. "
        f"Weights: { {c: round(float(w), 3) for c, w in zip(CLASSES, class_weights.cpu().numpy())} }"
    )

    # 4. Initialize Model
    model = SkinLesionClassifier(
        model_name=args.model,
        num_classes=len(CLASSES),
        pretrained=args.pretrained
    ).to(device)

    use_amp = (device.type == 'cuda')
    scaler = torch.cuda.amp.GradScaler() if use_amp else None

    # Total epochs handling for smoke_test
    total_epochs = 1 if args.smoke_test else args.epochs
    warmup_epochs = 1 if args.smoke_test else args.warmup_epochs

    best_val_bal_acc = -1.0
    best_mel_recall = -1.0
    best_model_path = os.path.join(args.out_dir, 'best_model.pt')
    patience_counter = 0

    # 5. Phase 1: Head Warmup (Backbone Frozen)
    logger.info(f"=== Starting Phase 1: Head Warmup ({warmup_epochs} epochs, lr={args.head_lr}) ===")
    model.freeze_backbone()
    head_optimizer = optim.AdamW(
        [p for p in model.parameters() if p.requires_grad],
        lr=args.head_lr,
        weight_decay=args.weight_decay
    )

    for epoch in range(1, warmup_epochs + 1):
        t0 = time.time()
        train_loss, train_bal_acc = train_one_epoch(
            model, train_loader, criterion, head_optimizer, device, use_amp=use_amp, scaler=scaler
        )
        val_loss, val_bal_acc, mel_recall, _, _ = evaluate_dataloader(model, val_loader, criterion, device)
        elapsed = time.time() - t0

        logger.info(
            f"[Warmup {epoch}/{warmup_epochs}] Loss: {train_loss:.4f} | "
            f"Train BalAcc: {train_bal_acc*100:.2f}% | Val BalAcc: {val_bal_acc*100:.2f}% | "
            f"Melanoma Recall: {mel_recall*100:.2f}% ({elapsed:.1f}s)"
        )

        if val_bal_acc > best_val_bal_acc or (val_bal_acc == best_val_bal_acc and mel_recall > best_mel_recall):
            best_val_bal_acc = val_bal_acc
            best_mel_recall = mel_recall
            torch.save(model.state_dict(), best_model_path)

    # 6. Phase 2: Full Fine-Tuning (Backbone Unfrozen)
    fine_tune_epochs = total_epochs - warmup_epochs
    if fine_tune_epochs > 0:
        logger.info(f"=== Starting Phase 2: Full Fine-Tuning ({fine_tune_epochs} epochs, lr={args.lr}) ===")
        model.unfreeze_backbone()
        full_optimizer = optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.weight_decay)
        scheduler = optim.lr_scheduler.CosineAnnealingLR(full_optimizer, T_max=fine_tune_epochs, eta_min=1e-6)

        for epoch in range(1, fine_tune_epochs + 1):
            t0 = time.time()
            train_loss, train_bal_acc = train_one_epoch(
                model, train_loader, criterion, full_optimizer, device, use_amp=use_amp, scaler=scaler
            )
            val_loss, val_bal_acc, mel_recall, _, _ = evaluate_dataloader(model, val_loader, criterion, device)
            scheduler.step()
            elapsed = time.time() - t0

            logger.info(
                f"[FineTune {epoch}/{fine_tune_epochs}] Loss: {train_loss:.4f} | "
                f"Train BalAcc: {train_bal_acc*100:.2f}% | Val BalAcc: {val_bal_acc*100:.2f}% | "
                f"Melanoma Recall: {mel_recall*100:.2f}% ({elapsed:.1f}s)"
            )

            # Checkpoint selection: Primary = Val Balanced Acc, Tiebreaker = Melanoma Recall
            if (val_bal_acc > best_val_bal_acc + 1e-4) or (abs(val_bal_acc - best_val_bal_acc) <= 1e-4 and mel_recall > best_mel_recall):
                best_val_bal_acc = val_bal_acc
                best_mel_recall = mel_recall
                patience_counter = 0
                torch.save(model.state_dict(), best_model_path)
                logger.info(f"  -> Checkpoint updated! Saved best model weights to {best_model_path}")
            else:
                patience_counter += 1
                if patience_counter >= args.patience:
                    logger.info(f"Early stopping triggered at epoch {epoch} (patience={args.patience})")
                    break

    # 7. Post-Training Calibration: Fit Temperature Scaling on Validation Set
    logger.info("=== Fitting Post-Training Temperature Scaling on Validation Set ===")
    if os.path.exists(best_model_path):
        model.load_state_dict(torch.load(best_model_path, map_location=device))

    scaler_module = TemperatureScaler()
    fitted_temperature = scaler_module.fit(val_loader, model, device)

    # 8. Rigorous Test Set Evaluation (Uncalibrated vs Calibrated)
    logger.info("=== Running Final Evaluation on Held-Out Test Set ===")
    model.eval()
    test_logits_list = []
    test_targets_list = []

    with torch.no_grad():
        for images, targets, _ in test_loader:
            images = images.to(device)
            outputs = model(images)
            test_logits_list.append(outputs.detach().cpu())
            test_targets_list.extend(targets.numpy())

    raw_test_logits = torch.cat(test_logits_list, dim=0)
    test_targets_arr = np.array(test_targets_list)

    uncalibrated_probs = torch.softmax(raw_test_logits, dim=1).detach().numpy()
    calibrated_logits = scaler_module(raw_test_logits)
    calibrated_probs = torch.softmax(calibrated_logits, dim=1).detach().numpy()

    # Calculate ECE before and after calibration
    ece_uncal, _ = compute_ece(uncalibrated_probs, test_targets_arr)
    ece_cal, bin_details = compute_ece(calibrated_probs, test_targets_arr)

    # Save calibration.json
    calib_json_path = os.path.join(args.out_dir, 'calibration.json')
    scaler_module.save(calib_json_path, extra_metrics={
        'test_uncalibrated_ece': ece_uncal,
        'test_calibrated_ece': ece_cal,
        'model_name': args.model,
        'num_classes': len(CLASSES),
        'bin_calibration_details': bin_details
    })

    # Generate final metrics.json, report.md, and confusion_matrix.png
    metrics_summary = evaluate_predictions(
        targets=test_targets_arr,
        probabilities=calibrated_probs,
        out_dir=args.out_dir,
        prefix="test",
        ece_calibrated=ece_cal,
        ece_uncalibrated=ece_uncal
    )

    logger.info("Training, calibration, and evaluation pipeline completed successfully!")
    logger.info(f"Artifacts saved in '{args.out_dir}':")
    logger.info(f"  - {best_model_path}")
    logger.info(f"  - {calib_json_path}")
    logger.info(f"  - {os.path.join(args.out_dir, 'metrics.json')}")
    logger.info(f"  - {os.path.join(args.out_dir, 'report.md')}")
    logger.info(f"  - {os.path.join(args.out_dir, 'test_confusion_matrix.png')}")


if __name__ == '__main__':
    main()
