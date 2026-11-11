"""
ml/threshold_analysis.py
─────────────────────────────────────────────────────────────────────────────
Threshold analysis for the HAM10000 skin-lesion classifier.

Flag score = P(mel) + P(bcc) + P(akiec)  (calibrated softmax probabilities).
An image is "flagged" (referred for clinical review) when flag_score >= threshold.

Threshold selection rule (VAL SET ONLY):
  - Highest threshold where melanoma sensitivity >= 85 %
  - If no threshold satisfies this, report the closest / best trade-off instead

Results saved to:  ml/artifacts/threshold_analysis.json
STRICT RULES: No hardcoded numbers. All metrics come from real model inference.
"""

import sys
import os
import json
import logging

import numpy as np
import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader
import pandas as pd

# ── Path setup ──────────────────────────────────────────────────────────────
project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if project_root not in sys.path:
    sys.path.insert(0, project_root)

from ml.model import SkinLesionClassifier, get_device
from ml.dataset import SkinLesionDataset, find_ham10000_images, get_transforms
from ml.calibration import TemperatureScaler

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)

# ── Constants ────────────────────────────────────────────────────────────────
ARTIFACTS_DIR  = os.path.join(os.path.dirname(__file__), "artifacts")
DATA_DIR       = os.path.join(os.path.dirname(__file__), "data")
CHECKPOINT     = os.path.join(ARTIFACTS_DIR, "best_model.pt")
CLASSES_JSON   = os.path.join(ARTIFACTS_DIR, "classes.json")
CALIB_JSON     = os.path.join(ARTIFACTS_DIR, "calibration.json")
VAL_CSV        = os.path.join(ARTIFACTS_DIR, "val.csv")
TEST_CSV       = os.path.join(ARTIFACTS_DIR, "test.csv")
OUTPUT_JSON    = os.path.join(ARTIFACTS_DIR, "threshold_analysis.json")

THRESHOLDS     = [0.05, 0.10, 0.15, 0.20, 0.30, 0.40, 0.50]
MEL_SENS_TARGET = 0.85   # minimum melanoma sensitivity for threshold selection

MALIGNANT_CLASSES = {"mel", "bcc", "akiec"}
BENIGN_CLASSES    = {"nv", "bkl", "df", "vasc"}
BATCH_SIZE        = 64


# ── Sanity checks ─────────────────────────────────────────────────────────────
for path, label in [
    (CHECKPOINT,   "best_model.pt"),
    (CLASSES_JSON, "classes.json"),
    (CALIB_JSON,   "calibration.json"),
    (VAL_CSV,      "val.csv"),
    (TEST_CSV,     "test.csv"),
]:
    if not os.path.isfile(path):
        raise FileNotFoundError(
            f"Required artifact not found: {path}\n"
            f"Run `python ml/train.py` to generate all artifacts before running "
            f"threshold_analysis.py."
        )


# ── Load classes ──────────────────────────────────────────────────────────────
with open(CLASSES_JSON) as f:
    classes_data = json.load(f)
classes       = classes_data["classes"]            # list: ['akiec', 'bcc', ...]
class_to_idx  = classes_data["class_to_idx"]       # dict: {'akiec': 0, ...}
logger.info(f"Classes loaded ({len(classes)}): {classes}")

mal_indices    = [class_to_idx[c] for c in MALIGNANT_CLASSES if c in class_to_idx]
benign_indices = [class_to_idx[c] for c in BENIGN_CLASSES    if c in class_to_idx]
mel_index      = class_to_idx["mel"]
logger.info(f"Malignant indices: {mal_indices}  |  Benign indices: {benign_indices}")


# ── Load calibration temperature ───────────────────────────────────────────────
with open(CALIB_JSON) as f:
    calib_data = json.load(f)
temperature = float(calib_data["temperature"])
logger.info(f"Calibration temperature T = {temperature:.4f}")

scaler = TemperatureScaler()
scaler.temperature = torch.nn.Parameter(torch.tensor([temperature]))
scaler.eval()


# ── Load model ─────────────────────────────────────────────────────────────────
device = get_device()
checkpoint = torch.load(CHECKPOINT, map_location=device, weights_only=False)

# best_model.pt is saved as a raw state_dict
if isinstance(checkpoint, dict) and "model_state_dict" in checkpoint:
    state_dict = checkpoint["model_state_dict"]
    model_name = checkpoint.get("model_name", "efficientnet_b0")
else:
    # Raw state_dict — infer model name from classes.json or default
    state_dict = checkpoint
    model_name = "efficientnet_b0"

model = SkinLesionClassifier(
    model_name=model_name,
    num_classes=len(classes),
    pretrained=False,
)
model.load_state_dict(state_dict)
model.to(device)
model.eval()
logger.info(f"Loaded checkpoint '{model_name}' — {len(classes)} classes, device={device}")


# ── Inference helper ──────────────────────────────────────────────────────────
def run_inference(split_csv: str, split_name: str):
    """
    Runs model inference on a CSV split and returns:
      - calibrated_probs: np.ndarray (N, C)  calibrated softmax probabilities
      - true_labels_str:  list[str]           ground-truth class names
    """
    df = pd.read_csv(split_csv)
    logger.info(f"[{split_name}] Loaded {len(df)} rows from {split_csv}")

    # Find image paths
    image_map = find_ham10000_images(DATA_DIR)
    if len(image_map) == 0:
        raise RuntimeError(
            f"No images found under {DATA_DIR}. "
            "Ensure HAM10000_images_part_1 / part_2 are present."
        )

    _, val_transform = get_transforms()
    dataset = SkinLesionDataset(
        df=df,
        image_paths=image_map,
        transform=val_transform,
    )
    loader = DataLoader(dataset, batch_size=BATCH_SIZE, shuffle=False, num_workers=0)

    all_logits = []
    all_labels = []

    with torch.no_grad():
        for batch_idx, (images, targets, _) in enumerate(loader):
            images = images.to(device)
            logits = model(images)
            all_logits.append(logits.cpu())
            all_labels.append(targets.cpu())
            if (batch_idx + 1) % 5 == 0:
                logger.info(f"  [{split_name}] Processed {min((batch_idx + 1) * BATCH_SIZE, len(dataset))} / {len(dataset)} images...")

    logits_tensor = torch.cat(all_logits, dim=0)   # (N, C)
    labels_tensor = torch.cat(all_labels, dim=0)   # (N,)

    # Apply temperature scaling then softmax
    calibrated_logits = scaler(logits_tensor)
    probs = F.softmax(calibrated_logits, dim=1).detach().numpy()  # (N, C)
    true_labels_idx = labels_tensor.numpy()

    true_labels_str = [classes[int(i)] for i in true_labels_idx]
    logger.info(f"[{split_name}] Inference complete. probs shape: {probs.shape}")
    return probs, true_labels_str


# ── Metric computation ─────────────────────────────────────────────────────────
def compute_threshold_metrics(probs: np.ndarray, true_labels: list, threshold: float) -> dict:
    """
    Computes screening metrics at a given threshold.
    flag_score = P(mel) + P(bcc) + P(akiec)
    """
    flag_scores = probs[:, mal_indices].sum(axis=1)   # (N,)
    flagged     = flag_scores >= threshold             # boolean mask

    true_arr = np.array(true_labels)

    # Masks for clinical groups
    is_mel     = true_arr == "mel"
    is_mal     = np.isin(true_arr, list(MALIGNANT_CLASSES))
    is_benign  = np.isin(true_arr, list(BENIGN_CLASSES))

    # Melanoma sensitivity: among true melanoma, fraction flagged
    n_mel = is_mel.sum()
    mel_sensitivity = float(flagged[is_mel].sum() / n_mel) if n_mel > 0 else float("nan")

    # Malignant-group sensitivity: among true mal+pre-mal, fraction flagged
    n_mal = is_mal.sum()
    mal_sensitivity = float(flagged[is_mal].sum() / n_mal) if n_mal > 0 else float("nan")

    # Benign specificity: among true benign, fraction NOT flagged
    n_benign = is_benign.sum()
    benign_specificity = float((~flagged)[is_benign].sum() / n_benign) if n_benign > 0 else float("nan")

    false_alarm_rate = 1.0 - benign_specificity if not np.isnan(benign_specificity) else float("nan")
    pct_flagged      = float(flagged.sum() / len(flagged)) * 100.0

    return {
        "threshold":            round(threshold, 4),
        "melanoma_sensitivity": round(mel_sensitivity, 4),
        "malignant_sensitivity":round(mal_sensitivity, 4),
        "benign_specificity":   round(benign_specificity, 4),
        "false_alarm_rate":     round(false_alarm_rate, 4),
        "pct_flagged":          round(pct_flagged, 2),
        "n_total":              int(len(flagged)),
        "n_flagged":            int(flagged.sum()),
        "n_mel":                int(n_mel),
        "n_mal":                int(n_mal),
        "n_benign":             int(n_benign),
    }


# ── Run inference on both splits ───────────────────────────────────────────────
logger.info("=" * 60)
logger.info("Running inference on VAL split...")
val_probs, val_labels = run_inference(VAL_CSV, "val")

logger.info("=" * 60)
logger.info("Running inference on TEST split...")
test_probs, test_labels = run_inference(TEST_CSV, "test")


# ── Compute metrics for all thresholds ────────────────────────────────────────
logger.info("=" * 60)
logger.info("Computing metrics for all thresholds...")

val_results  = [compute_threshold_metrics(val_probs,  val_labels,  t) for t in THRESHOLDS]
test_results = [compute_threshold_metrics(test_probs, test_labels, t) for t in THRESHOLDS]


# ── Choose operating threshold (val set only) ──────────────────────────────────
# Highest threshold with melanoma sensitivity >= 85 %
eligible = [r for r in val_results if r["melanoma_sensitivity"] >= MEL_SENS_TARGET]

if eligible:
    chosen_val_row = max(eligible, key=lambda r: r["threshold"])
    chosen_threshold = chosen_val_row["threshold"]
    threshold_selection_note = (
        f"Chosen as highest threshold satisfying melanoma_sensitivity >= {MEL_SENS_TARGET:.0%} on val set."
    )
    logger.info(f"Threshold chosen: {chosen_threshold} (mel_sensitivity={chosen_val_row['melanoma_sensitivity']:.2%} on val)")
else:
    # No threshold reaches 85 % — pick best trade-off: closest mel_sensitivity below target,
    # preferring higher specificity among ties
    best_val_row = max(val_results, key=lambda r: (r["melanoma_sensitivity"], -r["false_alarm_rate"]))
    chosen_threshold = best_val_row["threshold"]
    threshold_selection_note = (
        f"No threshold achieved melanoma_sensitivity >= {MEL_SENS_TARGET:.0%} on val set. "
        f"Chosen as best trade-off: highest mel_sensitivity with lowest false-alarm rate. "
        f"Val mel_sensitivity at chosen threshold: {best_val_row['melanoma_sensitivity']:.2%}."
    )
    logger.warning(f"No threshold reaches {MEL_SENS_TARGET:.0%} mel sensitivity on val. Best: threshold={chosen_threshold}")

# Find corresponding test row
chosen_val_result  = next(r for r in val_results  if r["threshold"] == chosen_threshold)
chosen_test_result = next(r for r in test_results if r["threshold"] == chosen_threshold)


# ── Print tables ───────────────────────────────────────────────────────────────
def print_table(rows: list, split_name: str, chosen_t: float):
    header = (
        f"\n{'─'*90}\n"
        f"  {split_name.upper()} SET — Threshold Analysis\n"
        f"{'─'*90}\n"
        f"  {'Thresh':>6}  {'Mel Sens':>9}  {'Mal Sens':>9}  {'Ben Spec':>9}  "
        f"{'Alarm%':>7}  {'Flagged%':>9}  {'Flagged/N':>12}\n"
        f"{'─'*90}"
    )
    print(header)
    for r in rows:
        marker = " ◀ chosen" if r["threshold"] == chosen_t else ""
        print(
            f"  {r['threshold']:>6.2f}  "
            f"{r['melanoma_sensitivity']:>8.1%}  "
            f"{r['malignant_sensitivity']:>8.1%}  "
            f"{r['benign_specificity']:>8.1%}  "
            f"{r['false_alarm_rate']:>6.1%}  "
            f"{r['pct_flagged']:>8.1f}%  "
            f"{r['n_flagged']:>5}/{r['n_total']:<5}"
            f"{marker}"
        )
    print(f"{'─'*90}")

print_table(val_results,  "val",  chosen_threshold)
print_table(test_results, "test", chosen_threshold)

print(f"\n{'═'*60}")
print(f"  CHOSEN THRESHOLD: {chosen_threshold}")
print(f"  NOTE: {threshold_selection_note}")
print(f"\n  ── Performance on TEST set at threshold={chosen_threshold} ──")
print(f"  Melanoma Sensitivity  : {chosen_test_result['melanoma_sensitivity']:.1%}")
print(f"  Malignant-group Sens  : {chosen_test_result['malignant_sensitivity']:.1%}")
print(f"  Benign Specificity    : {chosen_test_result['benign_specificity']:.1%}")
print(f"  False-Alarm Rate      : {chosen_test_result['false_alarm_rate']:.1%}")
print(f"  Images flagged        : {chosen_test_result['n_flagged']}/{chosen_test_result['n_total']} ({chosen_test_result['pct_flagged']:.1f}%)")
print(f"{'═'*60}\n")


# ── Save JSON ──────────────────────────────────────────────────────────────────
output = {
    "description": "Threshold analysis for HAM10000 EfficientNet-B0 skin lesion classifier.",
    "flag_score_definition": "P(mel) + P(bcc) + P(akiec) using calibrated (temperature-scaled) probabilities.",
    "melanoma_sensitivity_target": MEL_SENS_TARGET,
    "threshold_selection_rule": "Highest threshold on val set with melanoma_sensitivity >= target. Val set only — test set NOT used for selection.",
    "chosen_threshold": chosen_threshold,
    "threshold_selection_note": threshold_selection_note,
    "chosen_threshold_val_metrics":  chosen_val_result,
    "chosen_threshold_test_metrics": chosen_test_result,
    "all_thresholds_val":  val_results,
    "all_thresholds_test": test_results,
    "model_checkpoint": CHECKPOINT,
    "calibration_temperature": temperature,
    "classes": classes,
    "malignant_classes": sorted(MALIGNANT_CLASSES),
    "benign_classes": sorted(BENIGN_CLASSES),
}

with open(OUTPUT_JSON, "w") as f:
    json.dump(output, f, indent=2)

logger.info(f"Saved threshold analysis to {OUTPUT_JSON}")
logger.info("Done.")
