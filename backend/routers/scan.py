"""
routers/scan.py — POST /predict endpoint.

Accepts a multipart image upload, runs EfficientNet-B0 inference with
temperature-scaled calibration, persists the result, and returns a rich
JSON response.
"""

import json
import math
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional


import torch
import torch.nn.functional as F
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from PIL import Image

from backend.auth_utils import get_optional_user_payload
from backend.db import create_audit_log, get_user_scans, save_scan_result
from backend.model_loader import (
    MALIGNANT_CLASSES,
    OPERATING_THRESHOLD,
    classes,
    descriptions,
    device,
    model,
    scaler,
    val_transform,
)

router = APIRouter()

# ---------------------------------------------------------------------------
# Upload directory (resolved at request time from env so tests can override)
# ---------------------------------------------------------------------------

def _upload_dir() -> Path:
    raw = os.getenv("UPLOAD_DIR", "backend/uploads")
    return Path(raw)


def _thumb_dir() -> Path:
    return _upload_dir() / "thumbnails"


# ---------------------------------------------------------------------------
# POST /predict
# ---------------------------------------------------------------------------

@router.post("/predict")
async def predict(
    file: UploadFile = File(...),
    payload: Optional[dict] = Depends(get_optional_user_payload),
):

    """
    Run skin-lesion classification on an uploaded image.

    - Saves the raw upload under UPLOAD_DIR/<uuid>.<ext>
    - Applies val_transform and runs EfficientNet-B0 + temperature scaler
    - Returns calibrated probabilities, risk flag, entropy, and metadata
    """
    # ── 1. Persist the uploaded file ──────────────────────────────────────
    try:
        upload_dir = _upload_dir()
        upload_dir.mkdir(parents=True, exist_ok=True)

        suffix = Path(file.filename or "upload.jpg").suffix or ".jpg"
        scan_id = str(uuid.uuid4())
        filename = f"{scan_id}{suffix}"
        save_path = upload_dir / filename

        raw_bytes = await file.read()
        save_path.write_bytes(raw_bytes)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to save uploaded file: {exc}")

    # ── 2. Open and convert image ──────────────────────────────────────────
    try:
        from io import BytesIO
        pil_image = Image.open(BytesIO(raw_bytes)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to open image: {exc}")

    # ── 3. Transform → tensor → device ────────────────────────────────────
    try:
        tensor = val_transform(pil_image)          # C×H×W
        tensor = tensor.unsqueeze(0).to(device)    # 1×C×H×W
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Image transform failed: {exc}")

    # ── 4. Inference ───────────────────────────────────────────────────────
    try:
        with torch.no_grad():
            logits = model(tensor)                 # 1×7
            scaled_logits = scaler(logits)         # temperature scaling
            probs_tensor = F.softmax(scaled_logits, dim=1).squeeze(0)  # 7
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Model inference failed: {exc}")

    # ── 5. Build probability dict & derive metrics ─────────────────────────
    try:
        probs_list: list[float] = probs_tensor.cpu().tolist()
        probabilities: dict[str, float] = {
            cls_code: float(prob)
            for cls_code, prob in zip(classes, probs_list)
        }

        # Top prediction
        top_idx: int = int(probs_tensor.argmax().item())
        top_class_code: str = classes[top_idx]
        top_class_name: str = descriptions.get(top_class_code, top_class_code)
        confidence: float = float(probs_tensor[top_idx].item())

        # Normalised Shannon entropy  H / log(N)
        entropy: float = float(
            -sum(p * math.log(p + 1e-9) for p in probs_list) / math.log(len(classes))
        )

        # Flag score: sum of malignant/pre-malignant class probabilities
        flag_score: float = sum(
            probabilities.get(cls, 0.0) for cls in MALIGNANT_CLASSES
        )
        benign_score: float = sum(
            probabilities.get(cls, 0.0) for cls in ("nv", "bkl", "df", "vasc")
        )

        # Risk flag
        if flag_score >= OPERATING_THRESHOLD or top_class_code in MALIGNANT_CLASSES:
            risk_flag = "Needs dermatologist review"
        elif confidence < 0.50:
            risk_flag = "Uncertain, consult a dermatologist"
        else:
            risk_flag = "Likely benign, continue monitoring"
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Result computation failed: {exc}")

    # ── 6. Save thumbnail ──────────────────────────────────────────────────
    thumbnail_path: str | None = None
    try:
        thumb_dir = _thumb_dir()
        thumb_dir.mkdir(parents=True, exist_ok=True)
        thumb_filename = f"{scan_id}_thumb.jpg"
        thumb_save = thumb_dir / thumb_filename
        thumb_image = pil_image.resize((256, 256), Image.LANCZOS)
        thumb_image.save(str(thumb_save), format="JPEG", quality=85)
        thumbnail_path = f"uploads/thumbnails/{thumb_filename}"
    except Exception as exc:
        # Non-fatal: log but continue
        thumbnail_path = None

    # ── 7. Multi-Model Predictions ─────────────────────────────────────────
    from backend.model_loader import get_rf_model, get_mobilenet_model, BENIGN_CLASSES

    eff_benign = sum(probabilities.get(cls, 0.0) for cls in BENIGN_CLASSES)
    eff_malignant = sum(probabilities.get(cls, 0.0) for cls in MALIGNANT_CLASSES)

    models = [
        {
            "name": "EfficientNet-B0",
            "probabilities": {k: round(v, 6) for k, v in probabilities.items()},
            "benign": round(eff_benign * 100, 2),
            "malignant": round(eff_malignant * 100, 2),
        }
    ]

    # Model 2: MobileNetV3 (if trained & calibrated)
    mb_model, mb_scaler = get_mobilenet_model()
    if mb_model is not None and mb_scaler is not None:
        try:
            with torch.no_grad():
                mb_logits = mb_model(tensor)
                mb_scaled = mb_scaler(mb_logits)
                mb_probs = F.softmax(mb_scaled, dim=1).squeeze(0).cpu().tolist()
            mb_dict = {cls_code: float(p) for cls_code, p in zip(classes, mb_probs)}
            mb_benign = sum(mb_dict.get(cls, 0.0) for cls in BENIGN_CLASSES)
            mb_malignant = sum(mb_dict.get(cls, 0.0) for cls in MALIGNANT_CLASSES)
            models.append({
                "name": "MobileNetV3",
                "probabilities": {k: round(v, 6) for k, v in mb_dict.items()},
                "benign": round(mb_benign * 100, 2),
                "malignant": round(mb_malignant * 100, 2),
            })
        except Exception:
            pass

    # Model 3: Random Forest (trained on 1280-d EfficientNet embeddings)
    rf = get_rf_model()
    if rf is not None:
        try:
            with torch.no_grad():
                feats = model.backbone.forward_features(tensor)
                emb = model.backbone.forward_head(feats, pre_logits=True).cpu().numpy()
            rf_probs = rf.predict_proba(emb)[0]
            rf_dict = {cls_code: float(p) for cls_code, p in zip(classes, rf_probs)}
            rf_benign = sum(rf_dict.get(cls, 0.0) for cls in BENIGN_CLASSES)
            rf_malignant = sum(rf_dict.get(cls, 0.0) for cls in MALIGNANT_CLASSES)
            models.append({
                "name": "Random Forest",
                "probabilities": {k: round(v, 6) for k, v in rf_dict.items()},
                "benign": round(rf_benign * 100, 2),
                "malignant": round(rf_malignant * 100, 2),
            })
        except Exception:
            pass

    # ── 8. Persist to DB ──────────────────────────────────────────────────
    user_id = payload.get("sub") if payload else None
    try:
        created_at = datetime.now(timezone.utc)
        save_scan_result(
            {
                "id": scan_id,
                "user_id": user_id,
                "created_at": created_at,
                "image_filename": filename,
                "top_class": top_class_name,
                "top_class_code": top_class_code,
                "confidence": confidence,
                "entropy": entropy,
                "risk_flag": risk_flag,
                "thumbnail_path": thumbnail_path,
                "probabilities_json": json.dumps(probabilities),
                "models": models,
            }
        )
        if user_id:
            create_audit_log(
                action="SCAN_COMPLETED",
                target_type="scan",
                target_id=scan_id,
                actor_id=user_id,
                actor_email=payload.get("email"),
                details={"top_class": top_class_name, "risk_flag": risk_flag},
            )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to save result to database: {exc}")

    return {
        "scan_id": scan_id,
        "user_id": user_id,
        "top_class": top_class_name,
        "top_class_code": top_class_code,
        "confidence": round(confidence, 6),
        "entropy": round(entropy, 6),
        "flag_score": round(flag_score, 6),
        "risk_flag": risk_flag,
        "probabilities": {k: round(v, 6) for k, v in probabilities.items()},
        "models": models,
        "thumbnail_path": thumbnail_path,
        "model_version": "efficientnet_b0_ham10000_10ep",
        "operating_threshold": OPERATING_THRESHOLD,
        "created_at": created_at.isoformat(),
    }


@router.get("/scans")
def get_scans(
    user_id: Optional[str] = None,
    payload: Optional[dict] = Depends(get_optional_user_payload),
):
    target_user_id = user_id or (payload.get("sub") if payload else None)
    if not target_user_id:
        return []
    return get_user_scans(target_user_id)

