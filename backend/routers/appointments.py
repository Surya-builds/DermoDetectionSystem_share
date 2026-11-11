"""
routers/appointments.py — Appointment scheduling with database-enforced unique slot constraints.
"""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError

from backend.auth_utils import get_current_user_payload, get_optional_user_payload
from backend.db import (
    create_appointment,
    create_audit_log,
    get_appointment_by_id,
    get_doctor_by_id,
    get_doctor_by_user_id,
    list_appointments,
    update_appointment_record,
)

router = APIRouter(prefix="/appointments", tags=["appointments"])


class AppointmentCreateRequest(BaseModel):
    doctor_id: str
    appointment_date: str  # YYYY-MM-DD
    slot: str              # e.g. "10:00 AM"
    patient_id: Optional[str] = None
    notes: Optional[str] = None


class AppointmentStatusUpdateRequest(BaseModel):
    status: str            # "confirmed" | "rejected" | "completed"
    notes: Optional[str] = None


@router.post("/", status_code=status.HTTP_201_CREATED)
def book_appointment(
    req: AppointmentCreateRequest,
    payload: Optional[dict] = Depends(get_optional_user_payload),
):
    """
    Create a new appointment.
    Enforces server-side slot isolation: a double booking on (doctor_id, date, slot)
    triggers a database constraint violation and returns HTTP 409 Conflict.
    """
    patient_id = req.patient_id or (payload.get("sub") if payload else None)
    if not patient_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="You must be logged in as a patient to book a consultation.",
        )

    doctor = get_doctor_by_id(req.doctor_id)
    if not doctor:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The requested doctor profile could not be found.",
        )

    if doctor.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot book an appointment with an unapproved doctor.",
        )

    try:
        appt = create_appointment({
            "patient_id": patient_id,
            "doctor_id": req.doctor_id,
            "appointment_date": req.appointment_date,
            "slot": req.slot,
            "status": "requested",
            "payment_status": "unpaid",
            "notes": req.notes,
        })
    except IntegrityError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"The time slot '{req.slot}' on {req.appointment_date} is already booked. Please choose a different slot.",
        )

    create_audit_log(
        action="APPOINTMENT_REQUESTED",
        target_type="appointment",
        target_id=appt.id,
        actor_id=patient_id,
        details={
            "doctor_id": req.doctor_id,
            "date": req.appointment_date,
            "slot": req.slot,
        },
    )

    return {
        "id": appt.id,
        "patient_id": appt.patient_id,
        "doctor_id": appt.doctor_id,
        "appointment_date": appt.appointment_date,
        "slot": appt.slot,
        "start_time": appt.slot,
        "status": appt.status,
        "payment_status": appt.payment_status,
        "notes": appt.notes,
        "consultation_fee": doctor.consultation_fee,
        "created_at": appt.created_at.isoformat() if appt.created_at else None,
    }


@router.get("/")
def get_appointments(
    patient_id: Optional[str] = None,
    doctor_id: Optional[str] = None,
    status: Optional[str] = None,
    payload: Optional[dict] = Depends(get_optional_user_payload),
):
    """
    List appointments. If caller is a doctor, filters to their doctor_id automatically
    unless specified otherwise.
    """
    filter_patient_id = patient_id
    filter_doctor_id = doctor_id

    if payload:
        if payload.get("role") == "doctor" and not doctor_id:
            doc = get_doctor_by_user_id(payload.get("sub"))
            if doc:
                filter_doctor_id = doc.id
        elif payload.get("role") == "patient" and not patient_id:
            filter_patient_id = payload.get("sub")

    return list_appointments(
        patient_id=filter_patient_id,
        doctor_id=filter_doctor_id,
        status=status,
    )


@router.get("/booked-slots")
def get_booked_slots(doctor_id: str, date: str):
    """
    Returns a list of slots already booked for a specific doctor on a date.
    Used by frontend slot selector to disable unavailable times.
    """
    appts = list_appointments(doctor_id=doctor_id)
    booked = [
        a["slot"] for a in appts
        if a["appointment_date"] == date and a["status"] not in ("rejected", "cancelled")
    ]
    return {"doctor_id": doctor_id, "date": date, "booked_slots": booked}


@router.put("/{appointment_id}/status")
def update_status(
    appointment_id: str,
    req: AppointmentStatusUpdateRequest,
    payload: dict = Depends(get_current_user_payload),
):
    """
    Update appointment status (e.g. Accept / Decline by doctor).
    """
    appt = get_appointment_by_id(appointment_id)
    if not appt:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    user_id = payload.get("sub")
    role = payload.get("role")
    doc = get_doctor_by_user_id(user_id)

    # Doctor or admin check
    if role != "admin" and (not doc or doc.id != appt.doctor_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the attending doctor or platform admin can update this appointment.",
        )

    updates = {"status": req.status}
    if req.notes:
        updates["notes"] = req.notes

    updated = update_appointment_record(appointment_id, updates)

    create_audit_log(
        action=f"APPOINTMENT_{req.status.upper()}",
        target_type="appointment",
        target_id=appointment_id,
        actor_id=user_id,
        actor_email=payload.get("email"),
        details={"status": req.status, "notes": req.notes},
    )

    return {
        "message": f"Appointment status updated to {req.status}.",
        "id": appointment_id,
        "status": updated.status if updated else req.status,
    }
