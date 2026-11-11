# HAM10000 Skin Lesion Screening - Model Evaluation Report

**Evaluation Split:** `test` | **Sample Count:** `1502`

---

## 1. Executive Screening Metrics

| Metric | Value | Target Standard |
| :--- | :---: | :--- |
| **Overall Accuracy** | **69.71%** | Multi-class top-1 agreement |
| **Balanced Accuracy** | **67.29%** | Average per-class recall (unbiased by class distribution) |
| **Macro ROC-AUC** | **0.9374** | One-vs-Rest area under ROC curve |
| **Melanoma Sensitivity (Recall)** | **53.29%** | Critical clinical safety metric for early malignant detection |
| **Malignant / Pre-malignant Group Sensitivity** | **76.55%** | Catch rate for `mel` + `bcc` + `akiec` |
| **Benign Group Specificity** | **82.10%** | Avoidance of false positives on `nv`, `bkl`, `df`, `vasc` |

---

## 2. Confidence Calibration (Temperature Scaling)

- **Uncalibrated Expected Calibration Error (ECE):** `0.11489`
- **Calibrated Expected Calibration Error (ECE):** `0.03402`
- Post-hoc temperature scaling adjusts overconfident softmax logits to ensure the predicted probabilities reliably mirror true diagnostic frequencies.

---

## 3. Per-Class Performance Breakdown

| Class Code | Diagnosis Name | Precision | Recall (Sens.) | F1-Score | Support | One-vs-Rest AUC |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `akiec` | Actinic Keratoses and Intraepithelial Carcinoma (Pre-malignant) | 0.3854 | 0.7115 | 0.5000 | 52 | 0.9622 |
| `bcc` | Basal Cell Carcinoma (Malignant) | 0.5644 | 0.8028 | 0.6628 | 71 | 0.9771 |
| `bkl` | Benign Keratosis-like Lesions (Benign) | 0.3853 | 0.5030 | 0.4364 | 167 | 0.8670 |
| `df` | Dermatofibroma (Benign) | 0.3714 | 0.6500 | 0.4727 | 20 | 0.9863 |
| `mel` | Melanoma (Malignant) | 0.3678 | 0.5329 | 0.4352 | 167 | 0.8480 |
| `nv` | Melanocytic Nevi (Benign) | 0.9518 | 0.7480 | 0.8377 | 1004 | 0.9266 |
| `vasc` | Vascular Lesions (Benign) | 0.7619 | 0.7619 | 0.7619 | 21 | 0.9944 |

---

## 4. Confusion Matrix

![Confusion Matrix](test_confusion_matrix.png)

> **Clinical Reminder:** This screening algorithm is an assistive medical decision-support instrument, not a standalone histology replacement. All suspicious or flagged lesions must undergo clinical dermatoscopy and biopsy confirmation.
