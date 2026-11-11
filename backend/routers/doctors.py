"""
routers/doctors.py — Doctor directory, verification queue, and settings management.
"""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from backend.auth_utils import get_current_user_payload
from backend.db import (
    create_audit_log,
    get_doctor_by_id,
    get_doctor_by_user_id,
    get_notes_for_appointment,
    get_user_by_id,
    list_doctors,
    save_doctor_note,
    update_doctor_profile,
)

router = APIRouter(prefix="/doctors", tags=["doctors"])


class DoctorStatusUpdate(BaseModel):
    approval_status: str  # "approved" | "rejected" | "suspended"
    rejection_reason: Optional[str] = None


class DoctorSettingsUpdate(BaseModel):
    consultation_fee: Optional[int] = None
    upi_id: Optional[str] = None
    upi_verified: Optional[bool] = None
    hospital_name: Optional[str] = None
    specialization: Optional[str] = None
    phone: Optional[str] = None
    bio: Optional[str] = None


class DoctorNoteCreate(BaseModel):
    appointment_id: str
    patient_id: str
    notes: str


@router.get("/")
def get_doctors(status: Optional[str] = "approved"):
    """
    List doctors from SQLite.
    Default status='approved' for public/patient directory.
    Pass status='pending' or status='all' for admin queue.
    """
    filter_status = None if status == "all" else status
    return list_doctors(approval_status=filter_status)


@router.get("/{doctor_id}")
def get_doctor(doctor_id: str):
    doc = get_doctor_by_id(doctor_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Doctor not found.",
        )
    user = get_user_by_id(doc.user_id)
    return {
        "id": doc.id,
        "user_id": doc.user_id,
        "full_name": user.full_name if user else "Doctor",
        "email": user.email if user else "",
        "license_number": doc.license_number,
        "specialization": doc.specialization,
        "qualification": doc.qualification,
        "years_experience": doc.years_experience,
        "hospital_name": doc.hospital_name,
        "phone": doc.phone,
        "bio": doc.bio,
        "consultation_fee": doc.consultation_fee,
        "upi_id": doc.upi_id,
        "upi_verified": doc.upi_verified,
        "approval_status": doc.approval_status,
        "rejection_reason": doc.rejection_reason,
    }


@router.put("/{doctor_id}/status")
def update_status(
    doctor_id: str,
    req: DoctorStatusUpdate,
    payload: dict = Depends(get_current_user_payload),
):
    """
    Admin endpoint to approve, reject, or suspend a doctor.
    """
    if payload.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only platform administrators can modify doctor approval status.",
        )

    doc = get_doctor_by_id(doctor_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Doctor not found.",
        )

    updates = {
        "approval_status": req.approval_status,
        "rejection_reason": req.rejection_reason if req.approval_status == "rejected" else None,
    }
    updated = update_doctor_profile(doctor_id, updates)

    create_audit_log(
        action=f"DOCTOR_{req.approval_status.upper()}",
        target_type="doctor",
        target_id=doctor_id,
        actor_id=payload.get("sub"),
        actor_email=payload.get("email"),
        details={
            "status": req.approval_status,
            "rejection_reason": req.rejection_reason,
        },
    )

    return {
        "message": f"Doctor status updated to {req.approval_status}.",
        "doctor_id": doctor_id,
        "approval_status": updated.approval_status if updated else req.approval_status,
    }


@router.put("/{doctor_id}/settings")
def update_settings(
    doctor_id: str,
    req: DoctorSettingsUpdate,
    payload: dict = Depends(get_current_user_payload),
):
    """
    Doctor updates their fee, upi_id, or clinic profile.
    """
    doc = get_doctor_by_id(doctor_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Doctor not found.",
        )

    user_id = payload.get("sub")
    role = payload.get("role")
    if role != "admin" and doc.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to update this doctor profile.",
        )

    updates = {}
    if req.consultation_fee is not None:
        updates["consultation_fee"] = max(100, req.consultation_fee)
    if req.upi_id is not None:
        updates["upi_id"] = req.upi_id.strip()
    if req.upi_verified is not None:
        updates["upi_verified"] = req.upi_verified
    if req.hospital_name is not None:
        updates["hospital_name"] = req.hospital_name.strip()
    if req.specialization is not None:
        updates["specialization"] = req.specialization.strip()
    if req.phone is not None:
        updates["phone"] = req.phone.strip()
    if req.bio is not None:
        updates["bio"] = req.bio.strip()

    updated = update_doctor_profile(doctor_id, updates)

    create_audit_log(
        action="DOCTOR_PROFILE_UPDATED",
        target_type="doctor",
        target_id=doctor_id,
        actor_id=user_id,
        actor_email=payload.get("email"),
        details=updates,
    )

    return {
        "message": "Doctor settings updated successfully.",
        "doctor_id": doctor_id,
        "consultation_fee": updated.consultation_fee if updated else None,
        "upi_id": updated.upi_id if updated else None,
        "upi_verified": updated.upi_verified if updated else None,
    }


@router.post("/notes")
def add_doctor_note(
    req: DoctorNoteCreate,
    payload: dict = Depends(get_current_user_payload),
):
    """
    Doctor records consultation notes for a patient.
    """
    user_id = payload.get("sub")
    doc = get_doctor_by_user_id(user_id)
    if not doc and payload.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only licensed doctors can save clinical consultation notes.",
        )

    doctor_id = doc.id if doc else "doc_admin"
    note = save_doctor_note({
        "appointment_id": req.appointment_id,
        "doctor_id": doctor_id,
        "patient_id": req.patient_id,
        "notes": req.notes,
    })

    create_audit_log(
        action="DOCTOR_NOTE_SAVED",
        target_type="appointment",
        target_id=req.appointment_id,
        actor_id=user_id,
        actor_email=payload.get("email"),
        details={"appointment_id": req.appointment_id},
    )

    return {
        "message": "Clinical consultation note saved.",
        "note": {
            "id": note.id,
            "appointment_id": note.appointment_id,
            "notes": note.notes,
            "created_at": note.created_at.isoformat() if note.created_at else None,
        },
    }


@router.get("/notes/{appointment_id}")
def get_appointment_notes(
    appointment_id: str,
    payload: dict = Depends(get_current_user_payload),
):
    return get_notes_for_appointment(appointment_id)
