# HAM10000 Skin Lesion Screening - Model Evaluation Report

**Evaluation Split:** `test` | **Sample Count:** `1502`

---

## 1. Executive Screening Metrics

| Metric | Value | Target Standard |
| :--- | :---: | :--- |
| **Overall Accuracy** | **64.91%** | Multi-class top-1 agreement |
| **Balanced Accuracy** | **64.55%** | Average per-class recall (unbiased by class distribution) |
| **Macro ROC-AUC** | **0.9073** | One-vs-Rest area under ROC curve |
| **Melanoma Sensitivity (Recall)** | **46.11%** | Critical clinical safety metric for early malignant detection |
| **Malignant / Pre-malignant Group Sensitivity** | **78.28%** | Catch rate for `mel` + `bcc` + `akiec` |
| **Benign Group Specificity** | **80.03%** | Avoidance of false positives on `nv`, `bkl`, `df`, `vasc` |

---

## 2. Confidence Calibration (Temperature Scaling)

- **Uncalibrated Expected Calibration Error (ECE):** `0.13682`
- **Calibrated Expected Calibration Error (ECE):** `0.03475`
- Post-hoc temperature scaling adjusts overconfident softmax logits to ensure the predicted probabilities reliably mirror true diagnostic frequencies.

---

## 3. Per-Class Performance Breakdown

| Class Code | Diagnosis Name | Precision | Recall (Sens.) | F1-Score | Support | One-vs-Rest AUC |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `akiec` | Actinic Keratoses and Intraepithelial Carcinoma (Pre-malignant) | 0.2993 | 0.7885 | 0.4339 | 52 | 0.9494 |
| `bcc` | Basal Cell Carcinoma (Malignant) | 0.4762 | 0.7042 | 0.5682 | 71 | 0.9555 |
| `bkl` | Benign Keratosis-like Lesions (Benign) | 0.4183 | 0.5210 | 0.4640 | 167 | 0.8363 |
| `df` | Dermatofibroma (Benign) | 0.1698 | 0.4500 | 0.2466 | 20 | 0.8892 |
| `mel` | Melanoma (Malignant) | 0.3392 | 0.4611 | 0.3909 | 167 | 0.8193 |
| `nv` | Melanocytic Nevi (Benign) | 0.9415 | 0.6892 | 0.7959 | 1004 | 0.9050 |
| `vasc` | Vascular Lesions (Benign) | 0.5135 | 0.9048 | 0.6552 | 21 | 0.9964 |

---

## 4. Confusion Matrix

![Confusion Matrix](test_confusion_matrix.png)

> **Clinical Reminder:** This screening algorithm is an assistive medical decision-support instrument, not a standalone histology replacement. All suspicious or flagged lesions must undergo clinical dermatoscopy and biopsy confirmation.
