"""
routers/payments.py — Official Razorpay Test Mode checkout integration.

Endpoints:
- POST /payments/create-order: creates a real Razorpay order using official SDK
- POST /payments/verify: verifies signature using official SDK utility and activates consultation
- GET /payments/status/{appointment_id}: checks server-side payment & meeting status
"""

import hashlib
import os
import uuid
from typing import Optional

from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import razorpay
from razorpay.errors import SignatureVerificationError

from backend.db import (
    create_audit_log,
    get_doctor_by_id,
    get_payment_by_appointment_id,
    get_payment_by_order_id,
    save_payment_record,
    update_appointment_record,
    update_payment_record,
)

load_dotenv()

router = APIRouter(prefix="/payments", tags=["payments"])


def _get_razorpay_client() -> tuple[razorpay.Client, str]:
    key_id = os.getenv("RAZORPAY_KEY_ID")
    key_secret = os.getenv("RAZORPAY_KEY_SECRET")

    if not key_id or not key_secret:
        raise HTTPException(
            status_code=500,
            detail="Razorpay API credentials missing. Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env.",
        )
    return razorpay.Client(auth=(key_id, key_secret)), key_id


def _get_doctor_fee(doctor_id: str) -> float:
    """
    Resolves the canonical consultation fee for a doctor strictly on the server from SQLite.
    Never trusts client-supplied amount.
    """
    doc = get_doctor_by_id(doctor_id)
    if doc and doc.consultation_fee:
        return float(doc.consultation_fee)
    return 750.0


# ── Request Models ─────────────────────────────────────────────────────────

class CreateOrderRequest(BaseModel):
    appointment_id: str
    doctor_id: str


class VerifyPaymentRequest(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


# ── Endpoints ──────────────────────────────────────────────────────────────

@router.post("/create-order")
def create_order(req: CreateOrderRequest):
    """
    Creates an official Razorpay order in test mode.
    Doctor fee is strictly resolved on the server and converted to paise.
    Persists a payment record in SQLite with status='created'.
    """
    client, key_id = _get_razorpay_client()

    # Canonical server-side fee lookup
    fee_inr = _get_doctor_fee(req.doctor_id)
    amount_paise = int(round(fee_inr * 100))

    try:
        receipt_id = f"rcpt_{req.appointment_id[:16]}"
        order_payload = {
            "amount": amount_paise,
            "currency": "INR",
            "receipt": receipt_id,
            "notes": {
                "appointment_id": req.appointment_id,
                "doctor_id": req.doctor_id,
            },
        }
        order = client.order.create(data=order_payload)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Razorpay order creation failed: {exc}",
        )

    # Persist in SQLite
    save_payment_record(
        {
            "order_id": order["id"],
            "appointment_id": req.appointment_id,
            "doctor_id": req.doctor_id,
            "amount": amount_paise,
            "currency": "INR",
            "status": "created",
        }
    )

    return {
        "order_id": order["id"],
        "amount": amount_paise,
        "currency": "INR",
        "key_id": key_id,
    }


@router.post("/verify")
def verify_payment(req: VerifyPaymentRequest):
    """
    Verifies payment signature using Razorpay's official HMAC verification utility.
    On success: marks status as 'paid' in SQLite, generates Jitsi Meet room link,
    and updates appointment status.
    On failure: marks status as 'failed' in SQLite and returns HTTP 400.
    """
    client, _ = _get_razorpay_client()

    # Look up payment record in SQLite
    payment = get_payment_by_order_id(req.razorpay_order_id)

    # 1. Official HMAC Signature Verification
    try:
        client.utility.verify_payment_signature(
            {
                "razorpay_order_id": req.razorpay_order_id,
                "razorpay_payment_id": req.razorpay_payment_id,
                "razorpay_signature": req.razorpay_signature,
            }
        )
    except SignatureVerificationError:
        if payment:
            update_payment_record(
                req.razorpay_order_id,
                {
                    "status": "failed",
                    "razorpay_payment_id": req.razorpay_payment_id,
                    "razorpay_signature": req.razorpay_signature,
                },
            )
        raise HTTPException(
            status_code=400,
            detail="Invalid Razorpay payment signature. Verification failed.",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Signature verification error: {exc}",
        )

    # 2. Generate persistent Jitsi Meet room link for this consultation
    appt_id = payment.appointment_id if payment else req.razorpay_order_id
    room_token = hashlib.sha256(f"{appt_id}_{req.razorpay_order_id}".encode()).hexdigest()[:12]
    meeting_link = f"https://meet.jit.si/dermo-{room_token}"

    # 3. Mark payment as 'paid' in SQLite
    updated = update_payment_record(
        req.razorpay_order_id,
        {
            "status": "paid",
            "razorpay_payment_id": req.razorpay_payment_id,
            "razorpay_signature": req.razorpay_signature,
            "meeting_link": meeting_link,
        },
    )

    # 4. Mark appointment as paid and confirmed in SQLite
    if appt_id:
        update_appointment_record(
            appt_id,
            {"payment_status": "paid", "status": "confirmed"}
        )

    create_audit_log(
        action="PAYMENT_VERIFIED",
        target_type="payment",
        target_id=req.razorpay_order_id,
        actor_id=payment.doctor_id if payment else None,
        details={
            "order_id": req.razorpay_order_id,
            "payment_id": req.razorpay_payment_id,
            "appointment_id": appt_id,
            "meeting_link": meeting_link,
        },
    )

    return {
        "verified": True,
        "status": "paid",
        "order_id": req.razorpay_order_id,
        "payment_id": req.razorpay_payment_id,
        "appointment_id": appt_id,
        "meeting_link": meeting_link,
    }


@router.get("/status/{appointment_id}")
def get_payment_status(appointment_id: str):
    """
    Returns the real server-side payment status and meeting link from SQLite.
    Survives page refresh and browser restart without any client-side localStorage.
    """
    payment = get_payment_by_appointment_id(appointment_id)

    if not payment:
        return {
            "paid": False,
            "status": "unpaid",
            "appointment_id": appointment_id,
            "meeting_link": None,
        }

    return {
        "paid": payment.status == "paid",
        "status": payment.status,
        "appointment_id": payment.appointment_id,
        "order_id": payment.order_id,
        "amount_inr": round(payment.amount / 100.0, 2),
        "payment_id": payment.razorpay_payment_id,
        "meeting_link": payment.meeting_link,
        "created_at": payment.created_at.isoformat() if payment.created_at else None,
        "updated_at": payment.updated_at.isoformat() if payment.updated_at else None,
    }
