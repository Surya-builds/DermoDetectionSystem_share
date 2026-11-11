"""
model_loader.py — Load the EfficientNet-B0 HAM10000 model once at import time.

Exports:
    model              - SkinLesionClassifier (eval mode)
    scaler             - TemperatureScaler (eval mode)
    device             - torch.device
    classes            - List[str]  e.g. ["akiec","bcc","bkl","df","mel","nv","vasc"]
    class_to_idx       - Dict[str, int]
    descriptions       - Dict[str, str]
    val_transform      - torchvision transform for inference
    OPERATING_THRESHOLD- float (0.30)
    MALIGNANT_CLASSES  - Set[str]
"""

import json
import sys
from pathlib import Path

import torch

# ---------------------------------------------------------------------------
# Ensure the project root (parent of backend/) is on sys.path so that the
# ml/ package can be imported regardless of how uvicorn is launched.
# ---------------------------------------------------------------------------
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# ---------------------------------------------------------------------------
# Artifact paths
# ---------------------------------------------------------------------------
ARTIFACTS_DIR = PROJECT_ROOT / "ml" / "artifacts"
CHECKPOINT_PATH = ARTIFACTS_DIR / "best_model.pt"
CLASSES_JSON = ARTIFACTS_DIR / "classes.json"
CALIBRATION_JSON = ARTIFACTS_DIR / "calibration.json"

for _p in [CHECKPOINT_PATH, CLASSES_JSON, CALIBRATION_JSON]:
    if not _p.exists():
        raise FileNotFoundError(
            f"Required model artifact not found: {_p}. "
            "Please ensure all ml/artifacts/ files are present before starting the server."
        )

# ---------------------------------------------------------------------------
# Imports from the ml package
# ---------------------------------------------------------------------------
from ml.model import SkinLesionClassifier, get_device  # noqa: E402
from ml.calibration import TemperatureScaler  # noqa: E402
from ml.dataset import get_transforms, MALIGNANT_PREMALIGNANT_CLASSES  # noqa: E402

# ---------------------------------------------------------------------------
# Device
# ---------------------------------------------------------------------------
device = get_device()

# ---------------------------------------------------------------------------
# Load class metadata
# ---------------------------------------------------------------------------
with CLASSES_JSON.open() as fh:
    _classes_data = json.load(fh)

classes: list[str] = _classes_data["classes"]           # ordered list
class_to_idx: dict[str, int] = _classes_data["class_to_idx"]
descriptions: dict[str, str] = _classes_data.get("descriptions", {})

# ---------------------------------------------------------------------------
# Load calibration temperature
# ---------------------------------------------------------------------------
with CALIBRATION_JSON.open() as fh:
    _cal_data = json.load(fh)

_temperature: float = float(_cal_data["temperature"])

# ---------------------------------------------------------------------------
# Build model and load weights
# ---------------------------------------------------------------------------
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

# ---------------------------------------------------------------------------
# Temperature scaler
# ---------------------------------------------------------------------------
scaler = TemperatureScaler()
scaler.temperature = torch.nn.Parameter(torch.tensor([_temperature], dtype=torch.float32))
scaler.to(device)
scaler.eval()

# ---------------------------------------------------------------------------
# Inference transform (validation / test pipeline)
# ---------------------------------------------------------------------------
_, val_transform = get_transforms(224)

# ---------------------------------------------------------------------------
# Risk-scoring constants
# ---------------------------------------------------------------------------
OPERATING_THRESHOLD: float = 0.30  # highest threshold with mel sensitivity >= 85%
MALIGNANT_CLASSES: set[str] = {"mel", "bcc", "akiec"}
BENIGN_CLASSES: set[str] = {"nv", "bkl", "df", "vasc"}

# ---------------------------------------------------------------------------
# Optional Secondary Models: Random Forest & MobileNetV3
# ---------------------------------------------------------------------------
RF_PATH = PROJECT_ROOT / "ml" / "artifacts_rf" / "random_forest_calibrated.joblib"
_rf_model = None

def get_rf_model():
    global _rf_model
    if _rf_model is not None:
        return _rf_model
    if RF_PATH.exists():
        try:
            import joblib
            _rf_model = joblib.load(str(RF_PATH))
            return _rf_model
        except Exception:
            return None
    return None


MOBILENET_CHECKPOINT = PROJECT_ROOT / "ml" / "artifacts_mobilenet" / "best_model.pt"
MOBILENET_CALIB = PROJECT_ROOT / "ml" / "artifacts_mobilenet" / "calibration.json"
_mobilenet_model = None
_mobilenet_scaler = None

def get_mobilenet_model():
    global _mobilenet_model, _mobilenet_scaler
    if _mobilenet_model is not None and _mobilenet_scaler is not None:
        return _mobilenet_model, _mobilenet_scaler
    if MOBILENET_CHECKPOINT.exists() and MOBILENET_CALIB.exists():
        try:
            m = SkinLesionClassifier(
                model_name="mobilenetv3_large_100",
                num_classes=len(classes),
                pretrained=False,
            )
            m.load_state_dict(torch.load(str(MOBILENET_CHECKPOINT), map_location=device, weights_only=False))
            m.to(device)
            m.eval()

            with open(MOBILENET_CALIB) as f:
                cdata = json.load(f)
            t = float(cdata["temperature"])
            s = TemperatureScaler()
            s.temperature = torch.nn.Parameter(torch.tensor([t], dtype=torch.float32))
            s.to(device)
            s.eval()

            _mobilenet_model = m
            _mobilenet_scaler = s
            return _mobilenet_model, _mobilenet_scaler
        except Exception:
            return None, None
    return None, None
