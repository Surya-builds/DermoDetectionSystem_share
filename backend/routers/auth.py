"""
routers/auth.py — Authentication endpoints with bcrypt and JWT.
"""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr

from backend.auth_utils import (
    create_access_token,
    get_current_user_payload,
    hash_password,
    verify_password,
)
from backend.db import (
    create_audit_log,
    create_doctor_profile,
    create_user,
    get_doctor_by_user_id,
    get_user_by_email,
    get_user_by_id,
)

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterRequest(BaseModel):
    email: str
    password: str
    full_name: str
    role: str = "patient"  # "patient" | "doctor"
    phone: Optional[str] = None

    # Doctor specific fields
    license_number: Optional[str] = None
    specialization: Optional[str] = None
    qualification: Optional[str] = None
    years_experience: Optional[int] = 1
    hospital_name: Optional[str] = None
    consultation_fee: Optional[int] = 750
    upi_id: Optional[str] = None


@router.post("/register")
def register(req: RegisterRequest):
    req_email = req.email.strip().lower()
    existing = get_user_by_email(req_email)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email address is already registered.",
        )

    if req.role not in ("patient", "doctor"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Role must be either 'patient' or 'doctor'.",
        )

    if req.role == "doctor" and not req.license_number:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Medical license number is strictly required for doctor registration.",
        )

    hashed = hash_password(req.password)
    user = create_user({
        "email": req_email,
        "password_hash": hashed,
        "full_name": req.full_name.strip(),
        "role": req.role,
        "phone": req.phone,
    })

    doctor_data = None
    if req.role == "doctor":
        doc = create_doctor_profile({
            "user_id": user.id,
            "license_number": req.license_number.strip(),
            "specialization": req.specialization or "General Dermatology",
            "qualification": req.qualification or "MD Dermatology",
            "years_experience": req.years_experience or 1,
            "hospital_name": req.hospital_name or "Private Clinic",
            "phone": req.phone,
            "consultation_fee": req.consultation_fee or 750,
            "upi_id": req.upi_id,
            "approval_status": "pending",
        })
        doctor_data = {
            "id": doc.id,
            "user_id": doc.user_id,
            "full_name": user.full_name,
            "email": user.email,
            "license_number": doc.license_number,
            "specialization": doc.specialization,
            "qualification": doc.qualification,
            "years_experience": doc.years_experience,
            "hospital_name": doc.hospital_name,
            "consultation_fee": doc.consultation_fee,
            "upi_id": doc.upi_id,
            "approval_status": doc.approval_status,
        }

    token = create_access_token({
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "full_name": user.full_name,
    })

    create_audit_log(
        action="USER_REGISTERED",
        target_type="user",
        target_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        details={"role": user.role, "full_name": user.full_name},
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role,
            "phone": user.phone,
        },
        "doctor_profile": doctor_data,
    }


@router.post("/login")
def login(req: LoginRequest):
    req_email = req.email.strip().lower()
    user = get_user_by_email(req_email)
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    doctor_data = None
    if user.role == "doctor":
        doc = get_doctor_by_user_id(user.id)
        if doc:
            doctor_data = {
                "id": doc.id,
                "user_id": doc.user_id,
                "full_name": user.full_name,
                "email": user.email,
                "license_number": doc.license_number,
                "specialization": doc.specialization,
                "qualification": doc.qualification,
                "years_experience": doc.years_experience,
                "hospital_name": doc.hospital_name,
                "phone": doc.phone or user.phone,
                "bio": doc.bio,
                "consultation_fee": doc.consultation_fee,
                "upi_id": doc.upi_id,
                "upi_verified": doc.upi_verified,
                "approval_status": doc.approval_status,
                "rejection_reason": doc.rejection_reason,
            }

    token = create_access_token({
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "full_name": user.full_name,
    })

    create_audit_log(
        action="USER_LOGIN",
        target_type="user",
        target_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        details={"role": user.role},
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role,
            "phone": user.phone,
        },
        "doctor_profile": doctor_data,
    }


@router.get("/me")
def get_me(payload: dict = Depends(get_current_user_payload)):
    user_id = payload.get("sub")
    user = get_user_by_id(user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found.",
        )

    doctor_data = None
    if user.role == "doctor":
        doc = get_doctor_by_user_id(user.id)
        if doc:
            doctor_data = {
                "id": doc.id,
                "user_id": doc.user_id,
                "full_name": user.full_name,
                "email": user.email,
                "license_number": doc.license_number,
                "specialization": doc.specialization,
                "qualification": doc.qualification,
                "years_experience": doc.years_experience,
                "hospital_name": doc.hospital_name,
                "phone": doc.phone or user.phone,
                "bio": doc.bio,
                "consultation_fee": doc.consultation_fee,
                "upi_id": doc.upi_id,
                "upi_verified": doc.upi_verified,
                "approval_status": doc.approval_status,
                "rejection_reason": doc.rejection_reason,
            }

    return {
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role,
            "phone": user.phone,
        },
        "doctor_profile": doctor_data,
    }
