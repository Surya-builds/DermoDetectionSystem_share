# Dermo Detection System — AI Skin Lesion Screening System

> **Notice:** This project is a college demonstration and academic research prototype; it is **not a certified medical device** and does **not** provide a medical diagnosis.
> *"Research prototype trained on dermoscopic images; not a medical diagnosis."*

---

## 1. Project Overview & Architecture

Dermo Detection System is an end-to-end clinical decision-support and screening application for dermatological lesions. The application accepts high-resolution dermoscopic images, passes them through a pre-screening quality gate (rejecting non-skin images or blurred captures), and runs multi-class inference using an EfficientNet-B0 backbone fine-tuned on the HAM10000 dataset.

The system incorporates post-training temperature scaling ($T = 1.6167$) to eliminate overconfidence and features an asymmetric clinical risk triage threshold ($\theta = 0.30$) that elevates malignant lesion sensitivity to **90.34%**.

### Key Technologies
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts, i18next (Full English, Hindi, and Kannada localization).
- **Backend:** FastAPI, Python 3.10+, SQLAlchemy (SQLite with write-ahead logging), Uvicorn, Pydantic, Python-Jose / PyJWT, Bcrypt, Razorpay Payments SDK.
- **Machine Learning:** PyTorch, Torchvision, `timm` (EfficientNet-B0), Temperature Scaling calibration, Scikit-Learn, Pandas, NumPy, PIL.

---

## 2. Directory Layout

```
DermoDetectionSystem_share/
├── .env.example               # Frontend environment variable template
├── .gitignore                  # Git ignore rules for node_modules, weights, and caches
├── index.html                 # Vite entry HTML
├── package.json               # Node packages and unified scripts
├── package-lock.json          # Node dependency lockfile
├── vite.config.ts             # Vite configuration
├── tsconfig.json              # TypeScript root configuration
├── README.md                  # Project documentation & setup instructions
├── backend/
│   ├── .env.example           # Backend environment variable template
│   ├── main.py                # FastAPI app initialization and CORS
│   ├── db.py                  # Database schema & SQLAlchemy models
│   ├── auth_utils.py          # Password hashing and JWT generation
│   ├── model_loader.py        # Checkpoint loader & device selector (MPS/CUDA/CPU)
│   ├── requirements.txt       # Backend dependencies
│   ├── seed_admin.py          # Database seed script for default admin
│   ├── migrations/            # SQL schema migrations
│   ├── routers/               # Modular API routes (scan, auth, appointments, etc.)
│   └── tests/                 # Backend automated tests
├── ml/
│   ├── requirements.txt       # PyTorch & ML dependencies
│   ├── dataset.py             # HAM10000 dataset loader, splits & augmentations
│   ├── model.py               # SkinLesionClassifier architecture wrapper
│   ├── calibration.py         # TemperatureScaler implementation
│   ├── metrics.py             # Balanced accuracy, Macro-F1, and ROC-AUC
│   ├── train.py               # Two-stage training pipeline (warmup + fine-tuning)
│   ├── evaluate.py            # Standalone evaluation script
│   ├── predict.py             # Single-image command-line inference
│   ├── threshold_analysis.py  # Operating threshold tuning script
│   ├── analysis/
│   │   └── run_full_evaluation.py # 7-domain comprehensive benchmark script
│   ├── artifacts/             # Verified production weights & evaluation logs
│   │   ├── best_model.pt      # 16 MB fine-tuned EfficientNet-B0 checkpoint
│   │   ├── calibration.json   # Learned temperature parameter (T = 1.6167)
│   │   ├── classes.json       # 7-class taxonomy mapping
│   │   ├── metrics.json       # Split performance metrics
│   │   ├── train.csv, val.csv, test.csv # Patient-stratified split CSVs
│   │   └── analysis/
│   │       ├── EVALUATION.md  # Complete clinical benchmark report
│   │       ├── confusion_matrix.png
│   │       └── reliability_diagram.png
│   └── artifacts_mobilenet/   # Comparison MobileNetV3-Large checkpoint
├── public/                    # Static assets & icons
└── src/                       # Frontend source code (React + TypeScript)
    ├── assets/                # App images and logos
    ├── components/            # Reusable UI components & route guards
    ├── context/               # AuthContext & user session state
    ├── features/              # Feature modules (scanner, appointments, doctor, admin)
    ├── lib/                   # API clients (api.ts, razorpay.ts, i18n.ts)
    └── types/                 # TypeScript interfaces
```

---

## 3. Real Evaluation Results (Held-Out Test Set: $N = 1,502$)

All metrics below are derived directly from real inference on the held-out test split (`ml/artifacts/test.csv`, zero patient or lesion overlap with training) using `best_model.pt` on Apple Silicon MPS:

### 3.1 7-Class Dermoscopic Classification Performance

| Class Code | Full Clinical Diagnosis | Type | Support | Precision | Recall (Sens.) | F1-Score | ROC-AUC |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **akiec** | Actinic Keratoses / Intraepithelial Carcinoma | Pre-malignant | 52 | 38.54% | **71.15%** | 50.00% | 0.9622 |
| **bcc** | Basal Cell Carcinoma | Malignant | 71 | 56.44% | **80.28%** | 66.28% | 0.9771 |
| **bkl** | Benign Keratosis-like Lesions | Benign | 167 | 38.53% | 50.30% | 43.64% | 0.8670 |
| **df** | Dermatofibroma | Benign | 20 | 37.14% | 65.00% | 47.27% | 0.9863 |
| **mel** | Melanoma | Malignant | 167 | 36.78% | **53.29%** | 43.52% | 0.8480 |
| **nv** | Melanocytic Nevi | Benign | 1,004 | 95.18% | 74.80% | 83.77% | 0.9266 |
| **vasc** | Vascular Lesions | Benign | 21 | 76.19% | 76.19% | 76.19% | 0.9944 |
| **Macro Average** | *(Equal weight across 7 classes)* | — | — | **54.11%** | **67.29%** | **58.67%** | **0.9374** |
| **Overall Accuracy** | *(Total correct / Total test samples)* | — | 1,502 | — | — | — | **69.71%** |

### 3.2 Binary Triage Operating Points (Benign vs. Malignant)

Benign classes: `nv`, `bkl`, `df`, `vasc` ($N = 1,212$).  
Malignant / Pre-malignant classes: `mel`, `bcc`, `akiec` ($N = 290$).  
Malignancy score: $S_m = P(\text{mel}) + P(\text{bcc}) + P(\text{akiec})$.

| Operating Rule | TP | TN | FP | FN | Sensitivity (Recall) | Specificity | Precision | F1-Score | Binary Accuracy | Binary AUC |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Argmax Prediction** | 222 | 995 | 217 | 68 | 76.55% | 82.10% | 50.57% | 60.91% | 81.03% | 0.8936 |
| **Threshold $\theta = 0.30$ (App Setting)** | **262** | **833** | **379** | **28** | **90.34%** | **68.73%** | **40.87%** | **56.28%** | **72.90%** | **0.8936** |
| **Balanced Threshold $\theta = 0.50$** | 217 | 1,023 | 189 | 73 | 74.83% | 84.41% | 53.45% | 62.36% | 82.56% | 0.8936 |

> **Calibration:** Post-training temperature scaling ($T = 1.6167$) reduced Expected Calibration Error (ECE) from **11.49% down to 3.40%**. When the model reports $>90\%$ confidence, accuracy is **97.8%**.

---

## 4. Setup & Installation Guide

### Prerequisites
- Node.js 18+ and `npm`
- Python 3.10+ (macOS, Linux, or Windows WSL2)
- Git

### Step 1: Clone or Copy the Repository
```bash
cd DermoDetectionSystem_share
```

### Step 2: Install Frontend Dependencies
```bash
npm install
```

### Step 3: Set Up Python Virtual Environment & Dependencies
```bash
# Create dedicated virtual environment inside ml/.venv
python3 -m venv ml/.venv

# Activate environment:
# On macOS / Linux:
source ml/.venv/bin/activate
# On Windows (PowerShell):
# .\ml\.venv\Scripts\Activate.ps1

# Upgrade pip and install all required ML & backend packages
pip install --upgrade pip
pip install -r ml/requirements.txt -r backend/requirements.txt
```

### Step 4: Configure Environment Variables
Copy the sample configuration files:
```bash
# Frontend environment file
cp .env.example .env

# Backend environment file
cp backend/.env.example backend/.env
```
Open `backend/.env` to configure your admin email/password, Razorpay keys (optional for payments demo), and OpenAI/Gemini API key for the AI assistant chatbot.

### Step 5: (Optional) Download HAM10000 Dataset for Retraining
The pre-trained model weights (`ml/artifacts/best_model.pt`, 16 MB) are already included so you can run inference immediately. If you wish to retrain or run data augmentations:
1. Download the HAM10000 dataset from Kaggle:
   [`kmader/skin-cancer-mnist-ham10000`](https://www.kaggle.com/datasets/kmader/skin-cancer-mnist-ham10000)
2. Extract the archive into `ml/data/` such that it contains:
   ```
   ml/data/
   ├── HAM10000_metadata.csv
   ├── HAM10000_images_part_1/
   └── HAM10000_images_part_2/
   ```

---

## 5. Running the Application

### Option A: Run Both Backend & Frontend Simultaneously (Recommended)
From the root directory:
```bash
npm run dev
```
This concurrently boots:
- **FastAPI Backend:** `http://localhost:8000` (API docs at `http://localhost:8000/docs`)
- **React Frontend:** `http://localhost:5173`

### Option B: Run Backend & Frontend Separately

**Terminal 1 — Backend:**
```bash
source ml/.venv/bin/activate
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

**Terminal 2 — Frontend:**
```bash
npm run frontend
```

---

## 6. How to Retrain or Evaluate the Model

To train the EfficientNet-B0 model from scratch with the exact hyperparameters used for the production checkpoint:

```bash
source ml/.venv/bin/activate

python ml/train.py \
    --data_dir ml/data \
    --model efficientnet_b0 \
    --epochs 10 \
    --warmup_epochs 3 \
    --batch_size 32 \
    --lr 1e-4 \
    --out_dir ml/artifacts
```

To run the complete 7-domain benchmark (core metrics, calibration, error analysis, robustness perturbations, and latency):
```bash
python ml/analysis/run_full_evaluation.py
```

---

## 7. Disclaimer & Ethics

This software is an educational project created for demonstration and academic evaluation purposes. It is **not** approved by the FDA, CDSCO, or CE as a diagnostic medical device. It should never be used as a substitute for professional clinical diagnosis, dermoscopy, or biopsy performed by a licensed dermatologist.
