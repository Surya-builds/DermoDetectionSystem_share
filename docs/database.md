# Database Architecture & RLS Documentation

## Core PostgreSQL Tables

- `users`: Stores core user identities, email, role (`patient`, `doctor`, `admin`), and `is_verified` state.
- `doctor_profiles`: Stores medical license numbers, specialization, experience, hospital affiliation, consultation fee, UPI ID, and `approval_status` (`pending`, `approved`, `rejected`, `suspended`).
- `patient_profiles`: Stores DOB, gender, emergency contacts, preferred language (`en`, `hi`, `kn`), and medical notes.
- `admin_profiles`: System administrator records.
- `patient_doctors`: Enforces explicit patient-doctor clinical relationships for RLS isolation.
- `scan_analyses`: Multi-model AI screening records, perceptual hashes, HAM10000 taxonomy predictions, calibrated confidence, uncertainty, and risk levels (`Low`, `Intermediate`, `Higher Risk`).
- `appointments`: Consultation booking records with atomic time-slot uniqueness constraints.
- `payments`: Consultation payment records with provider references and UPI IDs.
- `ml_models`: AI model versioning registry.
- `audit_logs`: Immutable audit trails logging sensitive admin approvals, doctor rejections, and access events.

## Row-Level Security (RLS) Isolation Rules

- Patients can access **only** their own scans, appointments, and medical profile.
- Doctors can access **only** patients legitimately associated with them via `patient_doctors`. URL parameter manipulation to view unassociated patients is blocked at database level.
- Admins can access administrative verification queues and audit logs.
