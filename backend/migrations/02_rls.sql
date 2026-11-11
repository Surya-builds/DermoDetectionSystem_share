-- DERMO DETECTION - PostgreSQL Row Level Security (RLS) Policies
-- Migration 02: Authorization & Data Isolation Rules

-- Enable RLS on core tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE scan_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. Users RLS Policies
CREATE POLICY "Users can read own profile" ON users
    FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Admins can read all users" ON users
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM users WHERE id = auth.uid() AND role = 'admin')
    );

-- 2. Doctor Profiles RLS Policies
CREATE POLICY "Public can view approved doctor profiles" ON doctor_profiles
    FOR SELECT USING (approval_status = 'approved' AND EXISTS (SELECT 1 FROM users WHERE id = user_id AND is_verified = true));

CREATE POLICY "Doctors can read own profile" ON doctor_profiles
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Admins can view and update all doctor profiles" ON doctor_profiles
    FOR ALL USING (
        EXISTS (SELECT 1 FROM users WHERE id = auth.uid() AND role = 'admin')
    );

-- 3. Patient Profiles RLS Policies
CREATE POLICY "Patients can read and update own profile" ON patient_profiles
    FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Associated Doctors can read patient profiles" ON patient_profiles
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM patient_doctors 
            WHERE patient_doctors.patient_id = patient_profiles.user_id 
              AND patient_doctors.doctor_id = auth.uid()
              AND patient_doctors.relationship_status = 'active'
        )
    );

-- 4. Scan Analyses RLS Policies
CREATE POLICY "Patients can view own scan analyses" ON scan_analyses
    FOR SELECT USING (auth.uid() = patient_id);

CREATE POLICY "Patients can insert own scan analyses" ON scan_analyses
    FOR INSERT WITH CHECK (auth.uid() = patient_id);

CREATE POLICY "Associated Doctors can view patient scans" ON scan_analyses
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM patient_doctors 
            WHERE patient_doctors.patient_id = scan_analyses.patient_id 
              AND patient_doctors.doctor_id = auth.uid()
              AND patient_doctors.relationship_status = 'active'
        )
    );

-- 5. Appointments RLS Policies
CREATE POLICY "Patients can view and insert own appointments" ON appointments
    FOR ALL USING (auth.uid() = patient_id);

CREATE POLICY "Doctors can view and manage assigned appointments" ON appointments
    FOR ALL USING (auth.uid() = doctor_id);

-- 6. Messages RLS Policies
CREATE POLICY "Conversation participants can read messages" ON messages
    FOR SELECT USING (auth.uid() = sender_id OR auth.uid() = recipient_id);

CREATE POLICY "Participants can send messages" ON messages
    FOR INSERT WITH CHECK (auth.uid() = sender_id);

-- 7. Audit Logs RLS Policies
CREATE POLICY "Only admins can view audit logs" ON audit_logs
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM users WHERE id = auth.uid() AND role = 'admin')
    );
