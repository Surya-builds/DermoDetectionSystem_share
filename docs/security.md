# Security & Compliance Architecture

## 1. Role-Based Access Control (RBAC)

- Roles (`patient`, `doctor`, `admin`) are strictly managed server-side in database records.
- Client-side modifications to `localStorage`, JWT payloads, or request bodies cannot escalate user permissions.
- Doctor accounts default to `is_verified = false` and `approval_status = 'pending'`. Access to clinical routes (`/doctor/*`) is blocked until an administrator approves the medical license.

## 2. Medical Data Privacy

- Sensitive skin images are stored in private InsForge storage buckets.
- Doctor-patient relationships (`patient_doctors`) govern read/write authorizations.
- Patient scans and medical notes are shielded from unassigned third parties.

## 3. Medical Decision Support & Disclaimer Standard

- AI predictions are framed as decision support metrics only (*Risk Score*, *Model Confidence*, *Likely Benign*, *Suspicious / Higher Risk*).
- System never issues a confirmed diagnostic declaration.
- Prominent medical disclaimers are presented contextually next to all AI outputs.
