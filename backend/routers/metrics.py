"""
routers/metrics.py — GET /metrics and GET /health endpoints.
"""

import json
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from backend.model_loader import device

router = APIRouter()

# ---------------------------------------------------------------------------
# Artifact paths
# ---------------------------------------------------------------------------
_ML_DIR = Path(__file__).resolve().parent.parent.parent / "ml"
_METRICS_JSON = _ML_DIR / "artifacts" / "metrics.json"
_THRESHOLD_JSON = _ML_DIR / "artifacts" / "threshold_analysis.json"
_RF_METRICS_JSON = _ML_DIR / "artifacts_rf" / "metrics.json"
_MB_METRICS_JSON = _ML_DIR / "artifacts_mobilenet" / "metrics.json"


# ---------------------------------------------------------------------------
# GET /metrics
# ---------------------------------------------------------------------------

@router.get("/metrics")
def get_metrics():
    """
    Return merged metrics.json + threshold_analysis.json + all trained models evaluation.
    Returns HTTP 503 with {"error": "Metrics unavailable"} if baseline artifacts are missing.
    """
    if not _METRICS_JSON.exists() or not _THRESHOLD_JSON.exists():
        return JSONResponse(
            status_code=503,
            content={"error": "Metrics unavailable"},
        )

    with _METRICS_JSON.open() as fh:
        metrics_data: dict = json.load(fh)

    with _THRESHOLD_JSON.open() as fh:
        threshold_data: dict = json.load(fh)

    models_evaluation = {
        "EfficientNet-B0": {
            "test_accuracy": metrics_data.get("overall_accuracy"),
            "test_balanced_accuracy": metrics_data.get("balanced_accuracy"),
            "melanoma_recall": metrics_data.get("melanoma_clinical_metrics", {}).get("melanoma_sensitivity_recall"),
            "macro_roc_auc": metrics_data.get("macro_roc_auc"),
        }
    }

    if _RF_METRICS_JSON.exists():
        try:
            with _RF_METRICS_JSON.open() as fh:
                rf_data = json.load(fh)
            models_evaluation["Random Forest"] = {
                "test_accuracy": rf_data.get("test_accuracy"),
                "test_balanced_accuracy": rf_data.get("test_balanced_accuracy"),
                "melanoma_recall": rf_data.get("melanoma_recall"),
                "macro_roc_auc": rf_data.get("macro_roc_auc"),
            }
        except Exception:
            pass

    if _MB_METRICS_JSON.exists():
        try:
            with _MB_METRICS_JSON.open() as fh:
                mb_data = json.load(fh)
            models_evaluation["MobileNetV3"] = {
                "test_accuracy": mb_data.get("overall_accuracy"),
                "test_balanced_accuracy": mb_data.get("balanced_accuracy"),
                "melanoma_recall": mb_data.get("melanoma_clinical_metrics", {}).get("melanoma_sensitivity_recall"),
                "macro_roc_auc": mb_data.get("macro_roc_auc"),
            }
        except Exception:
            pass

    return {
        **metrics_data,
        **threshold_data,
        "models_evaluation": models_evaluation,
    }


# ---------------------------------------------------------------------------
# GET /health
# ---------------------------------------------------------------------------

@router.get("/health")
def health_check():
    """Liveness probe — confirms the model is loaded and returns basic info."""
    return {
        "status": "ok",
        "model": "efficientnet_b0",
        "device": str(device),
        "classes": 7,
    }
