"""
routers/admin.py — Administrator oversight, platform statistics, and immutable audit trail.
"""

from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.auth_utils import get_current_user_payload
from backend.db import get_platform_stats, list_audit_logs

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/stats")
def get_stats(payload: dict = Depends(get_current_user_payload)):
    """
    Returns real statistics counted from SQLite database tables.
    Only accessible by administrator role.
    """
    if payload.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to platform administrators.",
        )
    return get_platform_stats()


@router.get("/audit-logs")
def get_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    payload: dict = Depends(get_current_user_payload),
):
    """
    Returns real audit trail log records from SQLite.
    Only accessible by administrator role.
    """
    if payload.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to platform administrators.",
        )
    return list_audit_logs(limit=limit)
