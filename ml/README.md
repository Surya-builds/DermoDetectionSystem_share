# HAM10000 Skin Lesion PyTorch Training Pipeline

A production-grade, reproducible PyTorch training pipeline for skin cancer classification using the **HAM10000** dataset (10,015 dermatoscopic images across 7 diagnostic categories).

---

## 1. Key Design & Clinical Safeguards

### Lesion-Level Stratified Splitting (No Data Leakage)
In HAM10000, multiple images often belong to the same physical skin lesion (`lesion_id`).
* **The Problem:** Random image-level splitting places photographs of the same lesion in both training and test sets, artificially inflating test accuracy.
* **Our Solution:** Splits are performed strictly at the **`lesion_id` level** (70% train, 15% validation, 15% test) stratified by diagnosis (`dx`). Disjointness is programmatically verified, and splits are saved to `train.csv`, `val.csv`, and `test.csv` for 100% reproducibility.

### Class Imbalance Handling
The dataset exhibits extreme class imbalance (e.g., `nv` constitutes ~67% of cases, while `df`, `vasc`, and `akiec` each represent <3%).
* **Strategy Chosen:** **Class-Weighted CrossEntropyLoss** ($w_c = \frac{N}{C \cdot N_c}$).
* **Why not Weighted Random Sampler?** Weighted oversampling repeatedly feeds the exact same rare-class samples into every epoch, leading to overfitting on minority noise and artifacts while distorting batch statistics. Class-weighted cross-entropy preserves true empirical mini-batch diversity while penalizing errors on rare categories proportionally.

### Two-Phase Transfer Learning
1. **Phase 1 (Warmup):** The `timm` backbone (`efficientnet_b0`, `b3`, or `b4`) is frozen. Only the final classification head is trained for `warmup_epochs` (default 3) at a higher learning rate (`1e-3`).
2. **Phase 2 (Fine-Tuning):** The entire network is unfrozen and trained end-to-end with AdamW, Cosine Annealing learning rate schedule, and Early Stopping.

### Model Selection Criteria
The checkpoint is selected by **validation balanced accuracy**, with **melanoma recall (sensitivity)** as the tiebreaker to prioritize clinical safety.

### Post-Hoc Temperature Scaling Calibration
Modern deep neural networks are frequently overconfident. We learn a positive temperature scalar $T$ on validation logits via Negative Log Likelihood minimization (Guo et al., 2017). Calibrated probabilities ensure confidence scores represent true diagnostic probabilities, and we report the **Expected Calibration Error (ECE)** before and after calibration.

---

## 2. Directory Layout & Dataset Setup

Place your HAM10000 files inside `ml/data/`. The pipeline automatically supports both standard layout structures:

```
ml/
├── data/
│   ├── HAM10000_metadata.csv
│   ├── HAM10000_images_part_1/   <-- (Layout A)
│   │   ├── ISIC_0024306.jpg
│   │   └── ...
│   ├── HAM10000_images_part_2/
│   │   ├── ISIC_0029306.jpg
│   │   └── ...
│   └── images/                   <-- (Or Layout B: all images in one folder)
├── artifacts/                    <-- Generated checkpoints, splits, and metrics
│   ├── best_model.pt
│   ├── calibration.json
│   ├── classes.json
│   ├── metrics.json
│   ├── report.md
│   ├── test_confusion_matrix.png
│   ├── train.csv
│   ├── val.csv
│   └── test.csv
├── dataset.py
├── model.py
├── calibration.py
├── metrics.py
├── train.py
├── evaluate.py
├── predict.py
├── colab_train.ipynb
└── requirements.txt
```

---

## 3. Installation & Setup

```bash
# 1. Create and activate virtual environment
python3 -m venv ml/.venv
source ml/.venv/bin/activate

# 2. Install dependencies
pip install --upgrade pip
pip install -r ml/requirements.txt
```

---

## 4. How to Run

### A. Quick Smoke Test (Verify Pipeline End-to-End)
Runs a 1-epoch test on a small subset (automatically creates a synthetic mini-dataset if no local HAM10000 dataset is present) to test all layers, data loading, gradient backpropagation, temperature scaling, and evaluation without needing hours of GPU compute:

```bash
python ml/train.py --smoke_test --out_dir ml/artifacts
```

### B. Full Training Run (on GPU / Apple Silicon / CPU)
Once HAM10000 is placed in `ml/data/`:

```bash
python ml/train.py \
    --data_dir ml/data \
    --model efficientnet_b0 \
    --epochs 25 \
    --warmup_epochs 3 \
    --batch_size 32 \
    --lr 1e-4 \
    --out_dir ml/artifacts
```

*Arguments:*
* `--data_dir`: Root directory containing `HAM10000_metadata.csv` and image folders.
* `--model`: Any `timm` backbone (e.g. `efficientnet_b0`, `efficientnet_b3`, `efficientnet_b4`, `resnet50`).
* `--epochs`: Total training epochs (default 25).
* `--warmup_epochs`: Epochs for head training with frozen backbone (default 3).
* `--batch_size`: Batch size (default 32).
* `--lr`: Fine-tuning learning rate (default `1e-4`).
* `--device`: `'auto'` (automatically picks CUDA -> Apple Silicon MPS -> CPU).

### C. Standalone Evaluation of a Saved Checkpoint
Re-evaluates a saved model on the held-out test split:

```bash
python ml/evaluate.py \
    --checkpoint ml/artifacts/best_model.pt \
    --data_dir ml/data \
    --test_csv ml/artifacts/test.csv \
    --calibration ml/artifacts/calibration.json \
    --model efficientnet_b0 \
    --out_dir ml/artifacts
```

### D. Single-Image Calibrated Prediction
Runs calibrated inference on an image and outputs clean JSON:

```bash
python ml/predict.py \
    --image_path path/to/lesion.jpg \
    --checkpoint ml/artifacts/best_model.pt \
    --calibration ml/artifacts/calibration.json
```

**Example JSON Output:**
```json
{
  "status": "success",
  "image_path": "/path/to/lesion.jpg",
  "model_architecture": "efficientnet_b0",
  "calibrated_with_temperature": 1.1842,
  "prediction": {
    "class_code": "mel",
    "diagnosis_name": "Melanoma (Malignant)",
    "confidence_percentage": 92.4,
    "uncertainty_percentage": 7.6,
    "is_malignant_or_premalignant": true,
    "clinical_triage": "Prompt Biopsy / Specialist Consultation Recommended"
  },
  "class_probabilities": {
    "akiec": 0.0121,
    "bcc": 0.0245,
    "bkl": 0.0183,
    "df": 0.0031,
    "mel": 0.9240,
    "nv": 0.0152,
    "vasc": 0.0028
  }
}
```

---

## 5. Running on Google Colab or Kaggle (with Free GPU)

### Google Colab
1. Open Google Colab and upload `ml/colab_train.ipynb`.
2. Select **Runtime > Change runtime type > T4 GPU**.
3. Upload your `kaggle.json` to download HAM10000.
4. Run all cells: the notebook trains the model, plots the confusion matrix, and automatically packages all artifacts into `ml_artifacts.zip` for download.

### Kaggle Notebook
1. Create a new Kaggle Notebook.
2. In the right sidebar, click **Add Input** and search for `skin-cancer-mnist-ham10000`.
3. Set Accelerator to **GPU T4 x2**.
4. Run:
```bash
!python ml/train.py \
    --data_dir /kaggle/input/skin-cancer-mnist-ham10000 \
    --model efficientnet_b0 \
    --epochs 25 \
    --batch_size 32 \
    --out_dir /kaggle/working/artifacts
```
