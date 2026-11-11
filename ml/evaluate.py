import os
import sys

# Ensure project root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import json
import argparse
import logging
import numpy as np
import pandas as pd
import torch
from torch.utils.data import DataLoader

from ml.dataset import (
    CLASSES,
    find_ham10000_images,
    get_transforms,
    SkinLesionDataset
)
from ml.model import SkinLesionClassifier, get_device
from ml.calibration import compute_ece
from ml.metrics import evaluate_predictions

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    handlers=[logging.StreamHandler(sys.stdout)]
)
logger = logging.getLogger(__name__)


def main():
    parser = argparse.ArgumentParser(description="Evaluate a trained skin lesion checkpoint on test set")
    parser.add_argument('--checkpoint', type=str, default='ml/artifacts/best_model.pt', help="Path to .pt checkpoint")
    parser.add_argument('--data_dir', type=str, default='ml/data', help="Path to HAM10000 images")
    parser.add_argument('--test_csv', type=str, default='ml/artifacts/test.csv', help="Path to test.csv split")
    parser.add_argument('--calibration', type=str, default='ml/artifacts/calibration.json', help="Path to calibration.json")
    parser.add_argument('--model', type=str, default='efficientnet_b0', help="timm model architecture")
    parser.add_argument('--batch_size', type=int, default=32, help="Batch size")
    parser.add_argument('--out_dir', type=str, default='ml/artifacts', help="Output directory for reports")
    parser.add_argument('--device', type=str, default='auto', help="'auto', 'cuda', 'mps', or 'cpu'")
    args = parser.parse_args()

    if not os.path.exists(args.checkpoint):
        raise FileNotFoundError(f"Model checkpoint not found at '{args.checkpoint}'")
    if not os.path.exists(args.test_csv):
        raise FileNotFoundError(f"Test split CSV not found at '{args.test_csv}'")

    device = get_device(args.device)
    os.makedirs(args.out_dir, exist_ok=True)

    # Load test split
    test_df = pd.read_csv(args.test_csv)
    image_paths = find_ham10000_images(args.data_dir)

    _, val_transform = get_transforms(224)
    test_dataset = SkinLesionDataset(test_df, image_paths, transform=val_transform)
    test_loader = DataLoader(test_dataset, batch_size=args.batch_size, shuffle=False)

    # Load model
    logger.info(f"Loading checkpoint from '{args.checkpoint}' with architecture '{args.model}'...")
    model = SkinLesionClassifier(
        model_name=args.model,
        num_classes=len(CLASSES),
        pretrained=False
    ).to(device)

    model.load_state_dict(torch.load(args.checkpoint, map_location=device))
    model.eval()

    # Load temperature calibration if available
    temperature = 1.0
    if os.path.exists(args.calibration):
        with open(args.calibration, 'r') as f:
            calib_data = json.load(f)
            temperature = float(calib_data.get('temperature', 1.0))
            logger.info(f"Loaded calibration temperature T = {temperature:.4f} from '{args.calibration}'")
    else:
        logger.warning(f"No calibration file found at '{args.calibration}'. Using unscaled logits (T=1.0).")

    # Run inference
    test_logits_list = []
    test_targets_list = []

    logger.info(f"Running inference on {len(test_dataset)} test images...")
    with torch.no_grad():
        for images, targets, _ in test_loader:
            images = images.to(device)
            outputs = model(images)
            test_logits_list.append(outputs.detach().cpu())
            test_targets_list.extend(targets.numpy())

    raw_logits = torch.cat(test_logits_list, dim=0)
    targets_arr = np.array(test_targets_list)

    uncalibrated_probs = torch.softmax(raw_logits, dim=1).numpy()
    calibrated_logits = raw_logits / max(temperature, 1e-4)
    calibrated_probs = torch.softmax(calibrated_logits, dim=1).numpy()

    ece_uncal, _ = compute_ece(uncalibrated_probs, targets_arr)
    ece_cal, _ = compute_ece(calibrated_probs, targets_arr)

    # Compute comprehensive evaluation metrics
    metrics = evaluate_predictions(
        targets=targets_arr,
        probabilities=calibrated_probs,
        out_dir=args.out_dir,
        prefix="test",
        ece_calibrated=ece_cal,
        ece_uncalibrated=ece_uncal
    )

    print("\n" + "=" * 60)
    print("HAM10000 EVALUATION SUMMARY (Held-out Test Set)")
    print("=" * 60)
    print(f"Overall Accuracy:          {metrics['overall_accuracy']*100:.2f}%")
    print(f"Balanced Accuracy:         {metrics['balanced_accuracy']*100:.2f}%")
    print(f"Macro ROC-AUC:             {metrics['macro_roc_auc']}")
    print(f"Melanoma Recall (Sens.):   {metrics['melanoma_clinical_metrics']['melanoma_sensitivity_recall']*100:.2f}%")
    print(f"Malignant Group Sens.:     {metrics['grouped_malignancy_screening']['malignant_pre_malignant_sensitivity']*100:.2f}%")
    print(f"Calibrated ECE:            {ece_cal:.4f} (Uncalibrated: {ece_uncal:.4f})")
    print("=" * 60)
    print(f"Saved evaluation artifacts to '{args.out_dir}'\n")


if __name__ == '__main__':
    main()
