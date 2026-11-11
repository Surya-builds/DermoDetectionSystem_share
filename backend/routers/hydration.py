"""
routers/hydration.py — Daily patient hydration logging, wellness profile, and daily checklist per user.
"""

from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from backend.auth_utils import get_current_user_payload
from backend.db import (
    get_user_hydration,
    update_user_hydration,
    save_wellness_profile,
    get_wellness_profile,
    get_user_hydration_history,
    get_user_hydration_streak,
    save_daily_checklist,
    get_daily_checklist,
)

router = APIRouter(prefix="/hydration", tags=["hydration"])


class HydrationUpdateRequest(BaseModel):
    amount_ml: int
    target_ml: Optional[int] = 2500
    date: Optional[str] = None  # YYYY-MM-DD (defaults to today UTC)


class WellnessProfileRequest(BaseModel):
    weight: float
    age_group: str  # "under_18" | "18_40" | "41_60" | "60_plus"
    diet_type: str  # "vegetarian" | "eggetarian" | "non_vegetarian" | "vegan"
    skin_tone: int  # 1 to 6
    outdoor_hours: str  # "0_1" | "1_3" | "3_plus"
    allergies: Optional[str] = ""


class ChecklistUpdateRequest(BaseModel):
    completed_items: List[str]
    date: Optional[str] = None


@router.get("/")
def get_hydration(
    date: Optional[str] = None,
    payload: dict = Depends(get_current_user_payload),
):
    user_id = payload.get("sub")
    target_date = date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    log = get_user_hydration(user_id, target_date)
    if not log:
        return {
            "user_id": user_id,
            "date": target_date,
            "amount_ml": 0,
            "target_ml": 2500,
        }
    return log


@router.post("/")
def save_hydration(
    req: HydrationUpdateRequest,
    payload: dict = Depends(get_current_user_payload),
):
    user_id = payload.get("sub")
    target_date = req.date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return update_user_hydration(
        user_id=user_id,
        date_str=target_date,
        amount_ml=req.amount_ml,
        target_ml=req.target_ml or 2500,
    )


# ---------------------------------------------------------------------------
# 7-Day History & Streaks
# ---------------------------------------------------------------------------

@router.get("/history")
def get_history(
    days: int = 7,
    payload: dict = Depends(get_current_user_payload),
):
    user_id = payload.get("sub")
    history = get_user_hydration_history(user_id, days=days)
    streak = get_user_hydration_streak(user_id)
    return {
        "history": history,
        "streak": streak,
    }


# ---------------------------------------------------------------------------
# Personalized Wellness Profile
# ---------------------------------------------------------------------------

@router.get("/profile")
def get_profile(payload: dict = Depends(get_current_user_payload)):
    user_id = payload.get("sub")
    prof = get_wellness_profile(user_id)
    return {"profile": prof}


@router.post("/profile")
def update_profile(
    req: WellnessProfileRequest,
    payload: dict = Depends(get_current_user_payload),
):
    user_id = payload.get("sub")
    prof = save_wellness_profile(user_id, req.dict())
    return {"profile": prof}


# ---------------------------------------------------------------------------
# Daily Checklist
# ---------------------------------------------------------------------------

@router.get("/checklist")
def get_checklist(
    date: Optional[str] = None,
    payload: dict = Depends(get_current_user_payload),
):
    user_id = payload.get("sub")
    target_date = date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    items = get_daily_checklist(user_id, target_date)
    return {
        "date": target_date,
        "completed_items": items,
    }


@router.post("/checklist")
def update_checklist(
    req: ChecklistUpdateRequest,
    payload: dict = Depends(get_current_user_payload),
):
    user_id = payload.get("sub")
    target_date = req.date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    items = save_daily_checklist(user_id, target_date, req.completed_items)
    return {
        "date": target_date,
        "completed_items": items,
    }
