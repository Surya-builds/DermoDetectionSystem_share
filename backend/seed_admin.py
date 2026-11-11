"""
seed_admin.py — Seeds exactly ONE administrator account from .env.

Usage:
    ml/.venv/bin/python backend/seed_admin.py
"""

import os
import sys
from pathlib import Path

# Ensure project root is in sys.path
ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv

load_dotenv()

from backend.auth_utils import hash_password
from backend.db import create_audit_log, create_user, get_user_by_email


def seed_admin():
    admin_email = os.getenv("ADMIN_EMAIL", "admin@dermodetect.local").strip().lower()
    admin_password = os.getenv("ADMIN_PASSWORD", "admin_change_me_123")

    existing = get_user_by_email(admin_email)
    if existing:
        print(f"✅ Admin user already exists: {admin_email} (ID: {existing.id}, Role: {existing.role})")
        return existing

    hashed = hash_password(admin_password)
    admin_user = create_user({
        "id": "usr_admin_master",
        "email": admin_email,
        "password_hash": hashed,
        "full_name": "System Administrator",
        "role": "admin",
        "phone": "+91 99999 00000",
    })

    create_audit_log(
        action="ADMIN_INITIALIZED",
        target_type="user",
        target_id=admin_user.id,
        actor_id=admin_user.id,
        actor_email=admin_email,
        details={"message": "Master administrator account seeded successfully."},
    )

    print(f"🎉 Created Master Administrator: {admin_email} (ID: {admin_user.id})")
    return admin_user


if __name__ == "__main__":
    seed_admin()
