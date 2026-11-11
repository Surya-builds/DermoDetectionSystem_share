"""
db.py — SQLite / SQLAlchemy database setup and models for DermoDetect.

Tables:
- users: user accounts with bcrypt hashed passwords and roles (patient, doctor, admin)
- doctors: professional doctor profiles requiring admin license approval
- scans: scan inference history linked to user_id
- appointments: consultation bookings with unique (doctor_id, date, slot) constraint
- payments: Razorpay transaction and video meeting link records
- doctor_notes: clinical progress notes entered by doctors per consultation
- hydration_logs: daily water intake tracking per user per day
- audit_logs: platform security compliance audit trail
"""

import json
import os
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Session, relationship, sessionmaker

load_dotenv()

DB_URL: str = os.getenv("DB_URL", "sqlite:///backend/dermo.db")

engine = create_engine(
    DB_URL,
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)


class Base(DeclarativeBase):
    pass


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------


class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    role = Column(String, nullable=False, default="patient")  # "patient" | "doctor" | "admin"
    phone = Column(String, nullable=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    doctor_profile = relationship("Doctor", back_populates="user", uselist=False, cascade="all, delete-orphan")
    scans = relationship("Scan", back_populates="user", cascade="all, delete-orphan")
    appointments_as_patient = relationship("Appointment", back_populates="patient", cascade="all, delete-orphan")


class Doctor(Base):
    __tablename__ = "doctors"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id"), unique=True, nullable=False, index=True)
    license_number = Column(String, nullable=False)
    specialization = Column(String, nullable=False)
    qualification = Column(String, nullable=False)
    years_experience = Column(Integer, nullable=False, default=1)
    hospital_name = Column(String, nullable=False)
    phone = Column(String, nullable=True)
    bio = Column(Text, nullable=True)
    consultation_fee = Column(Integer, nullable=False, default=750)  # INR
    upi_id = Column(String, nullable=True)
    upi_verified = Column(Boolean, nullable=False, default=False)
    approval_status = Column(String, nullable=False, default="pending")  # "pending" | "approved" | "rejected" | "suspended"
    rejection_reason = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="doctor_profile")
    appointments = relationship("Appointment", back_populates="doctor", cascade="all, delete-orphan")


class Scan(Base):
    __tablename__ = "scans"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id"), nullable=True, index=True)
    image_filename = Column(String, nullable=False)
    thumbnail_path = Column(String, nullable=True)
    top_class = Column(String, nullable=False)
    top_class_code = Column(String, nullable=False)
    confidence = Column(Float, nullable=False)
    entropy = Column(Float, nullable=False)
    risk_flag = Column(String, nullable=False)
    probabilities_json = Column(Text, nullable=False)
    models_json = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="scans")


class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(String, primary_key=True, index=True)
    patient_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    doctor_id = Column(String, ForeignKey("doctors.id"), nullable=False, index=True)
    appointment_date = Column(String, nullable=False, index=True)  # YYYY-MM-DD
    slot = Column(String, nullable=False)                          # e.g. "10:00 AM"
    status = Column(String, nullable=False, default="requested")   # "requested" | "confirmed" | "rejected" | "completed"
    payment_status = Column(String, nullable=False, default="unpaid") # "unpaid" | "paid" | "failed"
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("doctor_id", "appointment_date", "slot", name="uq_doctor_date_slot"),
    )

    patient = relationship("User", back_populates="appointments_as_patient")
    doctor = relationship("Doctor", back_populates="appointments")
    clinical_notes = relationship("DoctorNote", back_populates="appointment", cascade="all, delete-orphan")


class PaymentRecord(Base):
    __tablename__ = "payments"

    order_id = Column(String, primary_key=True, index=True)
    appointment_id = Column(String, index=True, nullable=False)
    doctor_id = Column(String, nullable=True)
    amount = Column(Integer, nullable=False)  # in paise
    currency = Column(String, nullable=False, default="INR")
    status = Column(String, nullable=False, default="created")  # "created" | "paid" | "failed"
    razorpay_payment_id = Column(String, nullable=True)
    razorpay_signature = Column(String, nullable=True)
    meeting_link = Column(String, nullable=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class DoctorNote(Base):
    __tablename__ = "doctor_notes"

    id = Column(String, primary_key=True, index=True)
    appointment_id = Column(String, ForeignKey("appointments.id"), nullable=False, index=True)
    doctor_id = Column(String, ForeignKey("doctors.id"), nullable=False, index=True)
    patient_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    notes = Column(Text, nullable=False)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    appointment = relationship("Appointment", back_populates="clinical_notes")


class HydrationLog(Base):
    __tablename__ = "hydration_logs"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    date = Column(String, nullable=False, index=True)  # YYYY-MM-DD
    amount_ml = Column(Integer, nullable=False, default=0)
    target_ml = Column(Integer, nullable=False, default=2500)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "date", name="uq_user_date_hydration"),
    )


class WellnessProfile(Base):
    __tablename__ = "wellness_profiles"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id"), unique=True, nullable=False, index=True)
    weight = Column(Float, nullable=False, default=65.0)  # in kg
    age_group = Column(String, nullable=False, default="18_40")  # "under_18" | "18_40" | "41_60" | "60_plus"
    diet_type = Column(String, nullable=False, default="vegetarian")  # "vegetarian" | "eggetarian" | "non_vegetarian" | "vegan"
    skin_tone = Column(Integer, nullable=False, default=3)  # 1 to 6
    outdoor_hours = Column(String, nullable=False, default="1_3")  # "0_1" | "1_3" | "3_plus"
    allergies = Column(Text, nullable=True, default="")
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class DailyChecklist(Base):
    __tablename__ = "daily_checklists"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    date = Column(String, nullable=False, index=True)  # YYYY-MM-DD
    completed_items_json = Column(Text, nullable=False, default="[]")
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "date", name="uq_user_date_checklist"),
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String, primary_key=True, index=True)
    actor_id = Column(String, nullable=True, index=True)
    actor_email = Column(String, nullable=True)
    action = Column(String, nullable=False, index=True)
    target_type = Column(String, nullable=False)
    target_id = Column(String, nullable=False)
    details = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))


# Create all tables
Base.metadata.create_all(bind=engine)


# ---------------------------------------------------------------------------
# Database Helpers
# ---------------------------------------------------------------------------

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# Users
def get_user_by_id(user_id: str) -> Optional[User]:
    with Session(engine) as session:
        user = session.query(User).filter(User.id == user_id).first()
        if user:
            session.expunge(user)
        return user


def get_user_by_email(email: str) -> Optional[User]:
    with Session(engine) as session:
        user = session.query(User).filter(User.email == email.strip().lower()).first()
        if user:
            session.expunge(user)
        return user


def create_user(user_data: dict) -> User:
    user = User(
        id=user_data.get("id") or f"usr_{uuid.uuid4().hex[:10]}",
        email=user_data["email"].strip().lower(),
        password_hash=user_data["password_hash"],
        full_name=user_data["full_name"],
        role=user_data.get("role", "patient"),
        phone=user_data.get("phone"),
    )
    with Session(engine) as session:
        session.add(user)
        session.commit()
        session.refresh(user)
        session.expunge(user)
        return user


# Doctors
def create_doctor_profile(doc_data: dict) -> Doctor:
    doc = Doctor(
        id=doc_data.get("id") or f"doc_{uuid.uuid4().hex[:10]}",
        user_id=doc_data["user_id"],
        license_number=doc_data["license_number"],
        specialization=doc_data.get("specialization", "Dermatology"),
        qualification=doc_data.get("qualification", "MBBS, MD (Dermatology)"),
        years_experience=doc_data.get("years_experience", 1),
        hospital_name=doc_data.get("hospital_name", "Private Practice"),
        phone=doc_data.get("phone"),
        bio=doc_data.get("bio", ""),
        consultation_fee=doc_data.get("consultation_fee", 750),
        upi_id=doc_data.get("upi_id"),
        upi_verified=doc_data.get("upi_verified", False),
        approval_status=doc_data.get("approval_status", "pending"),
    )
    with Session(engine) as session:
        session.add(doc)
        session.commit()
        session.refresh(doc)
        session.expunge(doc)
        return doc


def get_doctor_by_user_id(user_id: str) -> Optional[Doctor]:
    with Session(engine) as session:
        doc = session.query(Doctor).filter(Doctor.user_id == user_id).first()
        if doc:
            session.expunge(doc)
        return doc


def get_doctor_by_id(doctor_id: str) -> Optional[Doctor]:
    with Session(engine) as session:
        doc = session.query(Doctor).filter(Doctor.id == doctor_id).first()
        if doc:
            session.expunge(doc)
        return doc


def list_doctors(approval_status: Optional[str] = None) -> List[dict]:
    with Session(engine) as session:
        query = session.query(Doctor, User).join(User, Doctor.user_id == User.id)
        if approval_status:
            query = query.filter(Doctor.approval_status == approval_status)
        results = []
        for doc, user in query.order_by(Doctor.created_at.desc()).all():
            results.append({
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
                "created_at": doc.created_at.isoformat() if doc.created_at else None,
            })
        return results


def update_doctor_profile(doctor_id: str, updates: dict) -> Optional[Doctor]:
    with Session(engine) as session:
        doc = session.query(Doctor).filter(Doctor.id == doctor_id).first()
        if not doc:
            return None
        for key, val in updates.items():
            if hasattr(doc, key):
                setattr(doc, key, val)
        doc.updated_at = datetime.now(timezone.utc)
        session.commit()
        session.refresh(doc)
        session.expunge(doc)
        return doc


# Scans
def save_scan_result(data: dict) -> Scan:
    scan = Scan(
        id=data.get("id") or data.get("scan_id") or f"scan_{uuid.uuid4().hex[:10]}",
        user_id=data.get("user_id"),
        image_filename=data["image_filename"],
        thumbnail_path=data.get("thumbnail_path"),
        top_class=data["top_class"],
        top_class_code=data["top_class_code"],
        confidence=data["confidence"],
        entropy=data["entropy"],
        risk_flag=data["risk_flag"],
        probabilities_json=data["probabilities_json"] if isinstance(data["probabilities_json"], str) else json.dumps(data["probabilities_json"]),
        models_json=json.dumps(data.get("models")) if data.get("models") is not None else None,
    )
    with Session(engine) as session:
        session.add(scan)
        session.commit()
        session.refresh(scan)
        session.expunge(scan)
        return scan


def get_user_scans(user_id: str, limit: Optional[int] = None) -> List[dict]:
    with Session(engine) as session:
        query = session.query(Scan).filter(Scan.user_id == user_id).order_by(Scan.created_at.desc())
        if limit:
            query = query.limit(limit)
        results = []
        for s in query.all():
            results.append({
                "id": s.id,
                "user_id": s.user_id,
                "image_filename": s.image_filename,
                "thumbnail_path": s.thumbnail_path,
                "top_class": s.top_class,
                "top_class_code": s.top_class_code,
                "confidence": s.confidence,
                "entropy": s.entropy,
                "risk_flag": s.risk_flag,
                "probabilities": json.loads(s.probabilities_json) if s.probabilities_json else {},
                "models": json.loads(s.models_json) if s.models_json else [],
                "created_at": s.created_at.isoformat() if s.created_at else None,
            })
        return results


def get_all_scans_count() -> int:
    with Session(engine) as session:
        return session.query(func.count(Scan.id)).scalar() or 0


# Appointments
def create_appointment(data: dict) -> Appointment:
    appt = Appointment(
        id=data.get("id") or f"appt_{uuid.uuid4().hex[:10]}",
        patient_id=data["patient_id"],
        doctor_id=data["doctor_id"],
        appointment_date=data["appointment_date"],
        slot=data["slot"],
        status=data.get("status", "requested"),
        payment_status=data.get("payment_status", "unpaid"),
        notes=data.get("notes"),
    )
    with Session(engine) as session:
        session.add(appt)
        session.commit()
        session.refresh(appt)
        session.expunge(appt)
        return appt


def get_appointment_by_id(appointment_id: str) -> Optional[Appointment]:
    with Session(engine) as session:
        appt = session.query(Appointment).filter(Appointment.id == appointment_id).first()
        if appt:
            session.expunge(appt)
        return appt


def list_appointments(
    patient_id: Optional[str] = None,
    doctor_id: Optional[str] = None,
    status: Optional[str] = None,
) -> List[dict]:
    with Session(engine) as session:
        query = session.query(
            Appointment,
            User,
            Doctor,
        ).join(
            User, Appointment.patient_id == User.id
        ).join(
            Doctor, Appointment.doctor_id == Doctor.id
        )

        if patient_id:
            query = query.filter(Appointment.patient_id == patient_id)
        if doctor_id:
            query = query.filter(Appointment.doctor_id == doctor_id)
        if status:
            query = query.filter(Appointment.status == status)

        doctor_user_alias = session.query(Doctor.id, User.full_name).join(User, Doctor.user_id == User.id).all()
        doc_names = {d_id: name for d_id, name in doctor_user_alias}

        results = []
        for appt, patient, doc in query.order_by(Appointment.created_at.desc()).all():
            results.append({
                "id": appt.id,
                "patient_id": appt.patient_id,
                "patient_name": patient.full_name,
                "patient_email": patient.email,
                "doctor_id": appt.doctor_id,
                "doctor_name": doc_names.get(doc.id, "Dr. Consultant"),
                "doctor_specialization": doc.specialization,
                "appointment_date": appt.appointment_date,
                "slot": appt.slot,
                "start_time": appt.slot,
                "status": appt.status,
                "payment_status": appt.payment_status,
                "consultation_fee": doc.consultation_fee,
                "notes": appt.notes,
                "created_at": appt.created_at.isoformat() if appt.created_at else None,
                "updated_at": appt.updated_at.isoformat() if appt.updated_at else None,
            })
        return results


def update_appointment_record(appointment_id: str, updates: dict) -> Optional[Appointment]:
    with Session(engine) as session:
        appt = session.query(Appointment).filter(Appointment.id == appointment_id).first()
        if not appt:
            return None
        for key, val in updates.items():
            if hasattr(appt, key):
                setattr(appt, key, val)
        appt.updated_at = datetime.now(timezone.utc)
        session.commit()
        session.refresh(appt)
        session.expunge(appt)
        return appt


# Payments
def save_payment_record(data: dict) -> PaymentRecord:
    record = PaymentRecord(**data)
    with Session(engine) as session:
        session.add(record)
        session.commit()
        session.refresh(record)
        session.expunge(record)
        return record


def get_payment_by_order_id(order_id: str) -> Optional[PaymentRecord]:
    with Session(engine) as session:
        record = session.query(PaymentRecord).filter(PaymentRecord.order_id == order_id).first()
        if record:
            session.expunge(record)
        return record


def get_payment_by_appointment_id(appointment_id: str) -> Optional[PaymentRecord]:
    with Session(engine) as session:
        record = (
            session.query(PaymentRecord)
            .filter(PaymentRecord.appointment_id == appointment_id)
            .order_by(PaymentRecord.created_at.desc())
            .first()
        )
        if record:
            session.expunge(record)
        return record


def update_payment_record(order_id: str, updates: dict) -> Optional[PaymentRecord]:
    with Session(engine) as session:
        record = session.query(PaymentRecord).filter(PaymentRecord.order_id == order_id).first()
        if not record:
            return None
        for key, val in updates.items():
            if hasattr(record, key):
                setattr(record, key, val)
        record.updated_at = datetime.now(timezone.utc)
        session.commit()
        session.refresh(record)
        session.expunge(record)
        return record


# Doctor Notes
def save_doctor_note(data: dict) -> DoctorNote:
    note = DoctorNote(
        id=data.get("id") or f"note_{uuid.uuid4().hex[:10]}",
        appointment_id=data["appointment_id"],
        doctor_id=data["doctor_id"],
        patient_id=data["patient_id"],
        notes=data["notes"],
    )
    with Session(engine) as session:
        session.add(note)
        session.commit()
        session.refresh(note)
        session.expunge(note)
        return note


def get_notes_for_appointment(appointment_id: str) -> List[dict]:
    with Session(engine) as session:
        notes = (
            session.query(DoctorNote)
            .filter(DoctorNote.appointment_id == appointment_id)
            .order_by(DoctorNote.created_at.asc())
            .all()
        )
        return [
            {
                "id": n.id,
                "appointment_id": n.appointment_id,
                "doctor_id": n.doctor_id,
                "patient_id": n.patient_id,
                "notes": n.notes,
                "created_at": n.created_at.isoformat() if n.created_at else None,
            }
            for n in notes
        ]


# Hydration Logs
def get_user_hydration(user_id: str, date_str: str) -> Optional[dict]:
    with Session(engine) as session:
        log = (
            session.query(HydrationLog)
            .filter(HydrationLog.user_id == user_id, HydrationLog.date == date_str)
            .first()
        )
        if log:
            return {
                "id": log.id,
                "user_id": log.user_id,
                "date": log.date,
                "amount_ml": log.amount_ml,
                "target_ml": log.target_ml,
            }
        return None


def update_user_hydration(user_id: str, date_str: str, amount_ml: int, target_ml: int = 2500) -> dict:
    with Session(engine) as session:
        log = (
            session.query(HydrationLog)
            .filter(HydrationLog.user_id == user_id, HydrationLog.date == date_str)
            .first()
        )
        if log:
            log.amount_ml = max(0, amount_ml)
            log.target_ml = target_ml
            log.updated_at = datetime.now(timezone.utc)
        else:
            log = HydrationLog(
                id=f"hyd_{uuid.uuid4().hex[:10]}",
                user_id=user_id,
                date=date_str,
                amount_ml=max(0, amount_ml),
                target_ml=target_ml,
            )
            session.add(log)
        session.commit()
        session.refresh(log)
        return {
            "id": log.id,
            "user_id": log.user_id,
            "date": log.date,
            "amount_ml": log.amount_ml,
            "target_ml": log.target_ml,
        }


# Audit Logs
def create_audit_log(
    action: str,
    target_type: str,
    target_id: str,
    actor_id: Optional[str] = None,
    actor_email: Optional[str] = None,
    details: Optional[Any] = None,
) -> AuditLog:
    details_str = json.dumps(details) if isinstance(details, (dict, list)) else str(details or "")
    log = AuditLog(
        id=f"log_{uuid.uuid4().hex[:10]}",
        actor_id=actor_id,
        actor_email=actor_email,
        action=action,
        target_type=target_type,
        target_id=target_id,
        details=details_str,
    )
    with Session(engine) as session:
        session.add(log)
        session.commit()
        session.refresh(log)
        session.expunge(log)
        return log


def list_audit_logs(limit: int = 50) -> List[dict]:
    with Session(engine) as session:
        logs = session.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
        return [
            {
                "id": l.id,
                "actor_id": l.actor_id,
                "actor_email": l.actor_email,
                "action": l.action,
                "target_type": l.target_type,
                "target_id": l.target_id,
                "details": l.details,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ]


# Platform Stats
def get_platform_stats() -> dict:
    with Session(engine) as session:
        patient_count = session.query(func.count(User.id)).filter(User.role == "patient").scalar() or 0
        doctor_total = session.query(func.count(Doctor.id)).scalar() or 0
        doctor_verified = session.query(func.count(Doctor.id)).filter(Doctor.approval_status == "approved").scalar() or 0
        doctor_pending = session.query(func.count(Doctor.id)).filter(Doctor.approval_status == "pending").scalar() or 0
        scan_count = session.query(func.count(Scan.id)).scalar() or 0
        appointment_count = session.query(func.count(Appointment.id)).scalar() or 0
        paid_appointment_count = session.query(func.count(Appointment.id)).filter(Appointment.payment_status == "paid").scalar() or 0

        return {
            "registered_patients": patient_count,
            "total_doctors": doctor_total,
            "verified_doctors": doctor_verified,
            "pending_doctor_verifications": doctor_pending,
            "total_scans": scan_count,
            "total_appointments": appointment_count,
            "paid_consultations": paid_appointment_count,
        }


# ---------------------------------------------------------------------------
# Wellness Profiles, Daily Checklists & Hydration History
# ---------------------------------------------------------------------------

def save_wellness_profile(user_id: str, data: dict) -> dict:
    with Session(engine) as session:
        prof = session.query(WellnessProfile).filter(WellnessProfile.user_id == user_id).first()
        if prof:
            prof.weight = float(data.get("weight", prof.weight))
            prof.age_group = str(data.get("age_group", prof.age_group))
            prof.diet_type = str(data.get("diet_type", prof.diet_type))
            prof.skin_tone = int(data.get("skin_tone", prof.skin_tone))
            prof.outdoor_hours = str(data.get("outdoor_hours", prof.outdoor_hours))
            prof.allergies = str(data.get("allergies", prof.allergies or ""))
            prof.updated_at = datetime.now(timezone.utc)
        else:
            prof = WellnessProfile(
                id=f"wp_{uuid.uuid4().hex[:10]}",
                user_id=user_id,
                weight=float(data.get("weight", 65.0)),
                age_group=str(data.get("age_group", "18_40")),
                diet_type=str(data.get("diet_type", "vegetarian")),
                skin_tone=int(data.get("skin_tone", 3)),
                outdoor_hours=str(data.get("outdoor_hours", "1_3")),
                allergies=str(data.get("allergies", "")),
            )
            session.add(prof)
        session.commit()
        session.refresh(prof)
        return {
            "id": prof.id,
            "user_id": prof.user_id,
            "weight": prof.weight,
            "age_group": prof.age_group,
            "diet_type": prof.diet_type,
            "skin_tone": prof.skin_tone,
            "outdoor_hours": prof.outdoor_hours,
            "allergies": prof.allergies,
            "created_at": prof.created_at.isoformat() if prof.created_at else None,
            "updated_at": prof.updated_at.isoformat() if prof.updated_at else None,
        }


def get_wellness_profile(user_id: str) -> Optional[dict]:
    with Session(engine) as session:
        prof = session.query(WellnessProfile).filter(WellnessProfile.user_id == user_id).first()
        if not prof:
            return None
        return {
            "id": prof.id,
            "user_id": prof.user_id,
            "weight": prof.weight,
            "age_group": prof.age_group,
            "diet_type": prof.diet_type,
            "skin_tone": prof.skin_tone,
            "outdoor_hours": prof.outdoor_hours,
            "allergies": prof.allergies,
            "created_at": prof.created_at.isoformat() if prof.created_at else None,
            "updated_at": prof.updated_at.isoformat() if prof.updated_at else None,
        }


def get_user_hydration_history(user_id: str, days: int = 7) -> list[dict]:
    today = datetime.now(timezone.utc).date()
    # Generate past days in ascending order (e.g. today-6 to today)
    dates = [(today - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(days - 1, -1, -1)]
    
    with Session(engine) as session:
        logs = (
            session.query(HydrationLog)
            .filter(HydrationLog.user_id == user_id, HydrationLog.date.in_(dates))
            .all()
        )
        logs_by_date = {log.date: log for log in logs}
        
        result = []
        for d in dates:
            log = logs_by_date.get(d)
            result.append({
                "date": d,
                "amount_ml": log.amount_ml if log else 0,
                "target_ml": log.target_ml if log else 2500,
                "achieved": bool(log and log.amount_ml >= log.target_ml and log.target_ml > 0)
            })
        return result


def get_user_hydration_streak(user_id: str) -> int:
    today = datetime.now(timezone.utc).date()
    dates = [(today - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(60)]
    with Session(engine) as session:
        logs = (
            session.query(HydrationLog)
            .filter(HydrationLog.user_id == user_id, HydrationLog.date.in_(dates))
            .all()
        )
        logs_by_date = {log.date: log for log in logs}
        
        streak = 0
        today_str = dates[0]
        today_log = logs_by_date.get(today_str)
        today_achieved = bool(today_log and today_log.amount_ml >= today_log.target_ml and today_log.target_ml > 0)
        
        # If today achieved, include today; otherwise check starting from yesterday
        start_idx = 0 if today_achieved else 1
        for i in range(start_idx, len(dates)):
            d = dates[i]
            log = logs_by_date.get(d)
            if log and log.amount_ml >= log.target_ml and log.target_ml > 0:
                streak += 1
            else:
                break
        return streak


def save_daily_checklist(user_id: str, date_str: str, completed_items: list[str]) -> list[str]:
    with Session(engine) as session:
        chk = session.query(DailyChecklist).filter(
            DailyChecklist.user_id == user_id, DailyChecklist.date == date_str
        ).first()
        items_json = json.dumps(list(set(completed_items)))
        if chk:
            chk.completed_items_json = items_json
            chk.updated_at = datetime.now(timezone.utc)
        else:
            chk = DailyChecklist(
                id=f"chk_{uuid.uuid4().hex[:10]}",
                user_id=user_id,
                date=date_str,
                completed_items_json=items_json,
            )
            session.add(chk)
        session.commit()
        return json.loads(chk.completed_items_json)


def get_daily_checklist(user_id: str, date_str: str) -> list[str]:
    with Session(engine) as session:
        chk = session.query(DailyChecklist).filter(
            DailyChecklist.user_id == user_id, DailyChecklist.date == date_str
        ).first()
        if not chk or not chk.completed_items_json:
            return []
        try:
            return json.loads(chk.completed_items_json)
        except Exception:
            return []

