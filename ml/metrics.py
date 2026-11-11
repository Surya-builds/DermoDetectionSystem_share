import os
import sys

# Ensure project root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import json
import logging
from typing import Dict, Any, List
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    precision_recall_fscore_support,
    confusion_matrix,
    roc_auc_score
)
from ml.dataset import CLASSES, CLASS_NAMES_EXPANDED, MALIGNANT_PREMALIGNANT_CLASSES, BENIGN_CLASSES

logger = logging.getLogger(__name__)


def evaluate_predictions(
    targets: np.ndarray,
    probabilities: np.ndarray,
    out_dir: str,
    prefix: str = "test",
    ece_calibrated: float = None,
    ece_uncalibrated: float = None
) -> Dict[str, Any]:
    """
    Computes rigorous evaluation metrics on ground truth targets and predicted probabilities.
    Includes:
      - Overall Accuracy & Balanced Accuracy
      - Per-class Precision, Recall, F1, Support
      - Melanoma Sensitivity (Recall for 'mel')
      - Malignant/Pre-malignant Group (mel, bcc, akiec) Sensitivity
      - One-vs-Rest ROC-AUC per class and Macro-average ROC-AUC
      - Confusion Matrix plot saved as PNG
      - JSON report and formatted Markdown summary
    """
    os.makedirs(out_dir, exist_ok=True)
    preds = np.argmax(probabilities, axis=1)

    # 1. Overall & Balanced Accuracy
    overall_acc = float(accuracy_score(targets, preds))
    balanced_acc = float(balanced_accuracy_score(targets, preds))

    # 2. Per-class Precision, Recall, F1, Support
    precision, recall, f1, support = precision_recall_fscore_support(
        targets, preds, labels=list(range(len(CLASSES))), zero_division=0
    )

    per_class_metrics: Dict[str, Dict[str, Any]] = {}
    for idx, cls_name in enumerate(CLASSES):
        per_class_metrics[cls_name] = {
            'name': CLASS_NAMES_EXPANDED.get(cls_name, cls_name),
            'precision': float(round(precision[idx], 4)),
            'recall': float(round(recall[idx], 4)),
            'f1_score': float(round(f1[idx], 4)),
            'support': int(support[idx])
        }

    # 3. Melanoma Specific Sensitivity (Recall for 'mel')
    mel_idx = CLASSES.index('mel')
    melanoma_sensitivity = float(round(recall[mel_idx], 4))
    melanoma_precision = float(round(precision[mel_idx], 4))
    melanoma_f1 = float(round(f1[mel_idx], 4))

    # 4. Malignant / Pre-malignant Group Sensitivity
    # Classes: mel, bcc, akiec vs Benign: nv, bkl, df, vasc
    malignant_indices = {CLASSES.index(c) for c in MALIGNANT_PREMALIGNANT_CLASSES if c in CLASSES}
    is_true_malignant = np.isin(targets, list(malignant_indices))
    is_pred_malignant = np.isin(preds, list(malignant_indices))

    if np.sum(is_true_malignant) > 0:
        malignant_group_sensitivity = float(round(
            np.sum(is_true_malignant & is_pred_malignant) / np.sum(is_true_malignant), 4
        ))
        malignant_group_specificity = float(round(
            np.sum((~is_true_malignant) & (~is_pred_malignant)) / np.sum(~is_true_malignant), 4
        ))
    else:
        malignant_group_sensitivity = 0.0
        malignant_group_specificity = 0.0

    # 5. One-vs-Rest ROC-AUC
    roc_auc_dict: Dict[str, float] = {}
    valid_aucs = []
    for idx, cls_name in enumerate(CLASSES):
        binary_targets = (targets == idx).astype(int)
        # Check if class is present in test set
        if len(np.unique(binary_targets)) > 1:
            auc = float(roc_auc_score(binary_targets, probabilities[:, idx]))
            roc_auc_dict[cls_name] = float(round(auc, 4))
            valid_aucs.append(auc)
        else:
            roc_auc_dict[cls_name] = None

    macro_roc_auc = float(round(np.mean(valid_aucs), 4)) if valid_aucs else None

    # 6. Confusion Matrix
    cm = confusion_matrix(targets, preds, labels=list(range(len(CLASSES))))
    cm_path = os.path.join(out_dir, f"{prefix}_confusion_matrix.png")
    plot_and_save_confusion_matrix(cm, CLASSES, cm_path)

    # Compile structured metrics dictionary
    metrics_data = {
        'split': prefix,
        'sample_count': int(len(targets)),
        'overall_accuracy': float(round(overall_acc, 4)),
        'balanced_accuracy': float(round(balanced_acc, 4)),
        'macro_roc_auc': macro_roc_auc,
        'melanoma_clinical_metrics': {
            'melanoma_sensitivity_recall': melanoma_sensitivity,
            'melanoma_precision': melanoma_precision,
            'melanoma_f1': melanoma_f1,
            'melanoma_support': int(support[mel_idx])
        },
        'grouped_malignancy_screening': {
            'high_risk_classes': list(MALIGNANT_PREMALIGNANT_CLASSES),
            'benign_classes': list(BENIGN_CLASSES),
            'malignant_pre_malignant_sensitivity': malignant_group_sensitivity,
            'benign_group_specificity': malignant_group_specificity,
            'malignant_cases_in_test': int(np.sum(is_true_malignant)),
            'benign_cases_in_test': int(np.sum(~is_true_malignant))
        },
        'calibration': {
            'expected_calibration_error_uncalibrated': ece_uncalibrated,
            'expected_calibration_error_calibrated': ece_calibrated
        },
        'per_class_metrics': per_class_metrics,
        'roc_auc_one_vs_rest': roc_auc_dict,
        'confusion_matrix': cm.tolist()
    }

    # Save metrics.json
    metrics_json_path = os.path.join(out_dir, 'metrics.json')
    with open(metrics_json_path, 'w') as f:
        json.dump(metrics_data, f, indent=2)

    # Save report.md
    report_md_path = os.path.join(out_dir, 'report.md')
    generate_markdown_report(metrics_data, report_md_path, cm_path)

    logger.info(
        f"Evaluation Results on '{prefix}':\n"
        f"  Overall Accuracy:      {overall_acc*100:.2f}%\n"
        f"  Balanced Accuracy:     {balanced_acc*100:.2f}%\n"
        f"  Melanoma Recall:       {melanoma_sensitivity*100:.2f}%\n"
        f"  Malignant Sensitivity: {malignant_group_sensitivity*100:.2f}%\n"
        f"  Macro ROC-AUC:         {macro_roc_auc}\n"
        f"  Calibrated ECE:        {ece_calibrated}"
    )

    return metrics_data


def plot_and_save_confusion_matrix(cm: np.ndarray, class_names: List[str], save_path: str) -> None:
    """Renders high-resolution confusion matrix heatmap."""
    plt.figure(figsize=(9, 7))
    sns.heatmap(
        cm,
        annot=True,
        fmt='d',
        cmap='Blues',
        xticklabels=class_names,
        yticklabels=class_names,
        cbar=True
    )
    plt.title("HAM10000 Test Set - Confusion Matrix", fontsize=14, pad=15)
    plt.xlabel("Predicted Class", fontsize=12)
    plt.ylabel("Ground Truth Class", fontsize=12)
    plt.tight_layout()
    plt.savefig(save_path, dpi=300)
    plt.close()
    logger.info(f"Saved confusion matrix plot to {save_path}")


def generate_markdown_report(metrics: Dict[str, Any], save_path: str, cm_image_path: str) -> None:
    """Writes a clean clinical markdown report."""
    per_class = metrics['per_class_metrics']
    mel = metrics['melanoma_clinical_metrics']
    grp = metrics['grouped_malignancy_screening']
    cal = metrics.get('calibration', {})

    lines = [
        "# HAM10000 Skin Lesion Screening - Model Evaluation Report",
        "",
        f"**Evaluation Split:** `{metrics['split']}` | **Sample Count:** `{metrics['sample_count']}`",
        "",
        "---",
        "",
        "## 1. Executive Screening Metrics",
        "",
        "| Metric | Value | Target Standard |",
        "| :--- | :---: | :--- |",
        f"| **Overall Accuracy** | **{metrics['overall_accuracy']*100:.2f}%** | Multi-class top-1 agreement |",
        f"| **Balanced Accuracy** | **{metrics['balanced_accuracy']*100:.2f}%** | Average per-class recall (unbiased by class distribution) |",
        f"| **Macro ROC-AUC** | **{metrics['macro_roc_auc']}** | One-vs-Rest area under ROC curve |",
        f"| **Melanoma Sensitivity (Recall)** | **{mel['melanoma_sensitivity_recall']*100:.2f}%** | Critical clinical safety metric for early malignant detection |",
        f"| **Malignant / Pre-malignant Group Sensitivity** | **{grp['malignant_pre_malignant_sensitivity']*100:.2f}%** | Catch rate for `mel` + `bcc` + `akiec` |",
        f"| **Benign Group Specificity** | **{grp['benign_group_specificity']*100:.2f}%** | Avoidance of false positives on `nv`, `bkl`, `df`, `vasc` |",
        "",
        "---",
        "",
        "## 2. Confidence Calibration (Temperature Scaling)",
        "",
        f"- **Uncalibrated Expected Calibration Error (ECE):** `{cal.get('expected_calibration_error_uncalibrated')}`",
        f"- **Calibrated Expected Calibration Error (ECE):** `{cal.get('expected_calibration_error_calibrated')}`",
        "- Post-hoc temperature scaling adjusts overconfident softmax logits to ensure the predicted probabilities reliably mirror true diagnostic frequencies.",
        "",
        "---",
        "",
        "## 3. Per-Class Performance Breakdown",
        "",
        "| Class Code | Diagnosis Name | Precision | Recall (Sens.) | F1-Score | Support | One-vs-Rest AUC |",
        "| :--- | :--- | :---: | :---: | :---: | :---: | :---: |"
    ]

    for c in CLASSES:
        pm = per_class[c]
        auc = metrics['roc_auc_one_vs_rest'].get(c)
        auc_str = f"{auc:.4f}" if auc is not None else "N/A"
        lines.append(
            f"| `{c}` | {pm['name']} | {pm['precision']:.4f} | {pm['recall']:.4f} | {pm['f1_score']:.4f} | {pm['support']} | {auc_str} |"
        )

    lines.extend([
        "",
        "---",
        "",
        "## 4. Confusion Matrix",
        "",
        f"![Confusion Matrix]({os.path.basename(cm_image_path)})",
        "",
        "> **Clinical Reminder:** This screening algorithm is an assistive medical decision-support instrument, not a standalone histology replacement. All suspicious or flagged lesions must undergo clinical dermatoscopy and biopsy confirmation."
    ])

    with open(save_path, 'w') as f:
        f.write("\n".join(lines) + "\n")

    logger.info(f"Generated evaluation markdown report at {save_path}")
