"""
main.py — DermoDetect API entry point.

Run with:
    cd /Users/surya/Desktop/DermoDetectionSystem
    ml/.venv/bin/python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
"""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s — %(message)s",
)
logger = logging.getLogger("dermodetect")

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------
app = FastAPI(
    title="DermoDetect API",
    description="Skin-lesion classification powered by EfficientNet-B0 trained on HAM10000.",
    version="1.0.0",
)

# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:5175",
        "http://localhost:4173",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
        "http://127.0.0.1:5175",
        "http://127.0.0.1:4173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Routers
# ---------------------------------------------------------------------------
from backend.routers import (  # noqa: E402
    scan as scan_router,
    metrics as metrics_router,
    payments as payments_router,
    appointments as appointments_router,
    doctors as doctors_router,
    auth as auth_router,
    assistant as assistant_router,
    admin as admin_router,
    hydration as hydration_router,
)

app.include_router(scan_router.router, prefix="")
app.include_router(metrics_router.router, prefix="")
app.include_router(payments_router.router)
app.include_router(appointments_router.router)
app.include_router(doctors_router.router)
app.include_router(auth_router.router)
app.include_router(assistant_router.router)
app.include_router(admin_router.router)
app.include_router(hydration_router.router)


# ---------------------------------------------------------------------------
# Static files (uploaded images & thumbnails)
# ---------------------------------------------------------------------------
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", "backend/uploads"))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
(UPLOAD_DIR / "thumbnails").mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


@app.on_event("startup")
async def startup_event() -> None:
    from backend import model_loader  # noqa: F401

    logger.info(
        "✅ DermoDetect API started — model=efficientnet_b0_ham10000_10ep  "
        "device=%s  classes=%d  threshold=%.2f",
        model_loader.device,
        len(model_loader.classes),
        model_loader.OPERATING_THRESHOLD,
    )
