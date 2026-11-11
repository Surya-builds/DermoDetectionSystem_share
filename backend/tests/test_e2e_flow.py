import sys
import os
import json
import requests
import uuid

BASE_URL = "http://localhost:8000"

def test_full_pipeline():
    print("=" * 60)
    print("DERMODETECT COMPLETE END-TO-END VERIFICATION")
    print("=" * 60)

    session_id = uuid.uuid4().hex[:6]
    pat_email = f"patient_{session_id}@example.com"
    doc_email = f"doctor_{session_id}@example.com"
    admin_email = os.environ.get("ADMIN_EMAIL", "admin@dermodetect.local")
    admin_password = os.environ.get("ADMIN_PASSWORD", "admin_change_me_123")

    # 1. Health check
    print("\n[1] Health Check")
    r = requests.get(f"{BASE_URL}/health")
    assert r.status_code == 200, f"Health check failed: {r.text}"
    health_data = r.json()
    print(f" -> Backend Status: {health_data['status']}, Model: {health_data.get('model')}, Device: {health_data.get('device')}")

    # 2. Register Patient
    print(f"\n[2] Register Patient ({pat_email})")
    pat_payload = {
        "email": pat_email,
        "password": "Password123!",
        "full_name": f"Alice Patient {session_id}",
        "role": "patient",
        "phone": "+919876543210"
    }
    r = requests.post(f"{BASE_URL}/auth/register", json=pat_payload)
    assert r.status_code == 200, f"Patient registration failed: {r.text}"
    pat_data = r.json()
    pat_token = pat_data["access_token"]
    pat_id = pat_data["user"]["id"]
    print(f" -> Patient registered successfully! ID: {pat_id}, Full Name: {pat_data['user']['full_name']}")

    # 3. Register Doctor
    print(f"\n[3] Register Doctor ({doc_email})")
    doc_payload = {
        "email": doc_email,
        "password": "DoctorPass123!",
        "full_name": f"Dr. Sarah Jenkins {session_id}",
        "role": "doctor",
        "license_number": f"MCI-2026-{session_id.upper()}",
        "specialization": "Dermatology & Dermatosurgery",
        "qualification": "MBBS, MD (Dermatology)",
        "years_experience": 8,
        "hospital_name": "Apollo Super Specialty Hospital",
        "consultation_fee": 750,
        "upi_id": "sarah.jenkins@okaxis",
        "bio": "Experienced consultant dermatologist specializing in early lesion detection."
    }
    r = requests.post(f"{BASE_URL}/auth/register", json=doc_payload)
    assert r.status_code == 200, f"Doctor registration failed: {r.text}"
    doc_data = r.json()
    doc_token = doc_data["access_token"]
    doc_id = doc_data["doctor_profile"]["id"]
    assert doc_data["doctor_profile"]["approval_status"] == "pending"
    print(f" -> Doctor registered! ID: {doc_id}, Status: {doc_data['doctor_profile']['approval_status']}")

    # 4. Verify Doctor is NOT in approved directory
    print("\n[4] Verify Doctor Directory Excludes Pending Doctor")
    r = requests.get(f"{BASE_URL}/doctors?status=approved")
    assert r.status_code == 200
    approved_docs = r.json()
    doc_ids_approved = [d["id"] for d in approved_docs]
    assert doc_id not in doc_ids_approved, "Pending doctor should NOT be in approved directory!"
    print(f" -> Confirmed: Doctor {doc_id} is NOT shown to patients.")

    # 5. Check Pending Verification Queue
    print("\n[5] Check Verification Queue")
    r = requests.get(f"{BASE_URL}/doctors?status=pending")
    assert r.status_code == 200
    pending_docs = r.json()
    pending_ids = [d["id"] for d in pending_docs]
    assert doc_id in pending_ids, "Newly registered doctor should be in pending queue!"
    print(f" -> Confirmed: Doctor {doc_id} is waiting in the verification queue.")

    # 6. Admin Login
    print(f"\n[6] Admin Login ({admin_email})")
    r = requests.post(f"{BASE_URL}/auth/login", json={"email": admin_email, "password": admin_password})
    assert r.status_code == 200, f"Admin login failed: {r.text}"
    admin_token = r.json()["access_token"]
    print(" -> Admin authenticated successfully.")

    # 7. Admin Approves Doctor
    print(f"\n[7] Admin Approves Doctor {doc_id}")
    r = requests.put(
        f"{BASE_URL}/doctors/{doc_id}/status",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"approval_status": "approved"}
    )
    assert r.status_code == 200, f"Doctor approval failed: {r.text}"
    print(" -> Doctor approved.")

    # 8. Verify Doctor NOW appears in Approved Directory
    print("\n[8] Verify Doctor Appears in Patient Directory")
    r = requests.get(f"{BASE_URL}/doctors?status=approved")
    assert r.status_code == 200
    approved_docs = r.json()
    matched_doc = next((d for d in approved_docs if d["id"] == doc_id), None)
    assert matched_doc is not None, "Approved doctor MUST appear in directory!"
    print(f" -> Confirmed: {matched_doc['full_name']} is now live in patient directory with fee Rs.{matched_doc['consultation_fee']}.")

    # 9. Real Image Prediction & Scan Persistence
    print("\n[9] Patient Runs Real Scan Inference (/predict)")
    sample_img_path = "ml/artifacts_smoke_backup/smoke_test_data/images/ISIC_SMOKE_0000085.jpg"
    assert os.path.exists(sample_img_path), f"Missing test image: {sample_img_path}"

    with open(sample_img_path, "rb") as f:
        r = requests.post(
            f"{BASE_URL}/predict",
            headers={"Authorization": f"Bearer {pat_token}"},
            files={"file": ("lesion.jpg", f, "image/jpeg")}
        )
    assert r.status_code == 200, f"Scan prediction failed: {r.text}"
    scan_res = r.json()
    assert scan_res["user_id"] == pat_id, f"Scan user_id mismatch: {scan_res.get('user_id')} != {pat_id}"
    assert "probabilities" in scan_res and len(scan_res["probabilities"]) == 7
    print(f" -> Prediction: Top Class = {scan_res['top_class']} ({scan_res['confidence'] * 100:.1f}%), Risk Flag = '{scan_res['risk_flag']}'")
    print(f" -> Calibrated Probs: {json.dumps(scan_res['probabilities'])}")
    if scan_res.get("models"):
        print(f" -> Multi-Model Consensus: {len(scan_res['models'])} models reported")

    # 10. Check User's Saved Scans
    print(f"\n[10] Fetch User's Scan History (user_id={pat_id})")
    r = requests.get(
        f"{BASE_URL}/scans?user_id={pat_id}",
        headers={"Authorization": f"Bearer {pat_token}"}
    )
    assert r.status_code == 200
    user_scans = r.json()
    assert len(user_scans) >= 1
    assert user_scans[0]["id"] == scan_res["scan_id"]
    print(f" -> Confirmed: {len(user_scans)} scan(s) found in SQLite for patient.")

    # 11. Book Appointment
    appt_date = "2026-10-25"
    slot_time = "10:00 AM"
    print(f"\n[11] Patient Books Appointment ({appt_date} at {slot_time})")
    appt_payload = {
        "doctor_id": doc_id,
        "appointment_date": appt_date,
        "slot": slot_time,
        "notes": "Concerned about changing asymmetry on left forearm mole."
    }
    r = requests.post(
        f"{BASE_URL}/appointments/",
        headers={"Authorization": f"Bearer {pat_token}"},
        json=appt_payload
    )
    assert r.status_code in (200, 201), f"Appointment creation failed: {r.text}"
    appt_data = r.json()
    appt_id = appt_data["id"]
    print(f" -> Appointment created: ID: {appt_id}, Status: {appt_data['status']}, Payment: {appt_data['payment_status']}")

    # 12. Slot Conflict Test (Double Booking Protection)
    print("\n[12] Double Booking Conflict Test (HTTP 409)")
    r_conflict = requests.post(
        f"{BASE_URL}/appointments/",
        headers={"Authorization": f"Bearer {pat_token}"},
        json=appt_payload
    )
    assert r_conflict.status_code == 409, f"Expected 409 Conflict, got {r_conflict.status_code}: {r_conflict.text}"
    print(f" -> Confirmed: Server returned HTTP 409 on duplicate slot booking: {r_conflict.json()['detail']}")

    # 13. Doctor Views and Accepts Appointment
    print(f"\n[13] Doctor Accepts Consultation Request ({appt_id})")
    r = requests.put(
        f"{BASE_URL}/appointments/{appt_id}/status",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"status": "confirmed", "notes": "Approved for 10:00 AM video consultation."}
    )
    assert r.status_code == 200, f"Doctor accept failed: {r.text}"
    print(" -> Doctor accepted consultation.")

    # 14. Create Payment Order
    print(f"\n[14] Patient Creates Razorpay Order for Appointment {appt_id}")
    r = requests.post(
        f"{BASE_URL}/payments/create-order",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"appointment_id": appt_id, "doctor_id": doc_id}
    )
    assert r.status_code == 200, f"Create order failed: {r.text}"
    order_data = r.json()
    print(f" -> Order created: Order ID = {order_data['order_id']}, Amount = Rs.{order_data['amount'] / 100} ({order_data['currency']})")
    assert order_data["amount"] == 75000, f"Expected 75000 paise (Rs.750), got {order_data['amount']}"

    # 15. Verify Razorpay Payment
    print(f"\n[15] Payment Verification & Secure Video Meeting Link Generation")
    import hmac
    import hashlib
    # Compute valid signature using the key secret from .env
    from dotenv import load_dotenv
    load_dotenv("backend/.env")
    key_secret = os.environ.get("RAZORPAY_KEY_SECRET", "")
    fake_payment_id = f"pay_{uuid.uuid4().hex[:14]}"
    msg = f"{order_data['order_id']}|{fake_payment_id}"
    sig = hmac.new(key_secret.encode(), msg.encode(), hashlib.sha256).hexdigest()

    r = requests.post(
        f"{BASE_URL}/payments/verify",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={
            "razorpay_order_id": order_data["order_id"],
            "razorpay_payment_id": fake_payment_id,
            "razorpay_signature": sig,
            "appointment_id": appt_id
        }
    )
    assert r.status_code == 200, f"Payment verification failed: {r.text}"
    verify_res = r.json()
    assert verify_res["verified"] is True
    print(f" -> Payment verified: Meeting Link = {verify_res['meeting_link']}")

    # 16. Doctor Progress Notes
    print(f"\n[16] Doctor Records Clinical Progress Notes")
    r = requests.post(
        f"{BASE_URL}/doctors/notes",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={
            "appointment_id": appt_id,
            "patient_id": pat_id,
            "notes": "Lesion borders appear regular on visual check. Advised SPF 50 sunscreen daily and follow-up in 3 months."
        }
    )
    assert r.status_code in (200, 201), f"Doctor note recording failed: {r.text}"
    r_notes = requests.get(
        f"{BASE_URL}/doctors/notes/{appt_id}",
        headers={"Authorization": f"Bearer {doc_token}"}
    )
    assert r_notes.status_code == 200
    notes_data = r_notes.json()
    assert len(notes_data) >= 1
    print(f" -> Saved note verified: '{notes_data[0]['notes'][:60]}...'")

    # 17. Hydration Logging
    print("\n[17] Daily Hydration Logging (Diet Module)")
    r = requests.post(
        f"{BASE_URL}/hydration/",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"amount_ml": 1750, "target_ml": 2500}
    )
    assert r.status_code in (200, 201)
    r = requests.get(f"{BASE_URL}/hydration/", headers={"Authorization": f"Bearer {pat_token}"})
    assert r.status_code == 200
    hyd_data = r.json()
    assert hyd_data["amount_ml"] == 1750
    print(f" -> Confirmed: Hydration record saved in SQLite: {hyd_data['amount_ml']}ml / {hyd_data['target_ml']}ml")

    # 18. Admin Platform Statistics
    print("\n[18] Admin Real-Time Platform Statistics")
    r = requests.get(f"{BASE_URL}/admin/stats", headers={"Authorization": f"Bearer {admin_token}"})
    assert r.status_code == 200
    stats = r.json()
    print(f" -> Platform Stats: {json.dumps(stats, indent=2)}")
    assert stats["registered_patients"] >= 1
    assert stats["verified_doctors"] >= 1
    assert stats["total_scans"] >= 1
    assert stats["total_appointments"] >= 1
    assert stats["paid_consultations"] >= 1

    # 19. Admin Audit Logs
    print("\n[19] Admin Immutable Audit Log Trail")
    r = requests.get(f"{BASE_URL}/admin/audit-logs?limit=10", headers={"Authorization": f"Bearer {admin_token}"})
    assert r.status_code == 200
    audit_logs = r.json()
    print(f" -> Found {len(audit_logs)} audit records in database.")
    for al in audit_logs[:5]:
        print(f"    * [{al['created_at'][:19]}] {al['action']} on {al['target_type']} ({al.get('actor_email')})")

    print("\n" + "=" * 60)
    print("ALL 19 END-TO-END VERIFICATION CHECKS PASSED PERFECTLY!")
    print("=" * 60)

if __name__ == "__main__":
    test_full_pipeline()
