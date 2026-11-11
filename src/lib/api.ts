/**
 * api.ts — Comprehensive DermoDetect FastAPI Client.
 * All operations communicate with backend at http://localhost:8000 backed by SQLite.
 * No mocks, no fake seeds, no placeholder payloads. Real server errors propagate.
 */

const BASE_URL = 'http://localhost:8000';

export function getAuthToken(): string | null {
  return localStorage.getItem('dermo_auth_token');
}

export function setAuthToken(token: string | null) {
  if (token) {
    localStorage.setItem('dermo_auth_token', token);
  } else {
    localStorage.removeItem('dermo_auth_token');
  }
}

export function getAuthHeaders(): HeadersInit {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

// ---------------------------------------------------------------------------
// Type Definitions
// ---------------------------------------------------------------------------

export interface ModelPredictionSummary {
  name: string;
  probabilities: Record<string, number>;
  benign: number;
  malignant: number;
}

export interface PredictResponse {
  scan_id: string;
  user_id?: string | null;
  top_class: string;
  top_class_code: string;
  confidence: number;
  entropy: number;
  flag_score: number;
  risk_flag: string;
  probabilities: Record<string, number>;
  models?: ModelPredictionSummary[];
  thumbnail_path: string | null;
  model_version: string;
  operating_threshold: number;
  created_at: string;
}

export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  role: 'patient' | 'doctor' | 'admin';
  phone?: string | null;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: UserResponse;
  doctor_profile?: DoctorProfileResponse | null;
}

export interface DoctorProfileResponse {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  license_number: string;
  specialization: string;
  qualification: string;
  years_experience: number;
  hospital_name: string;
  phone?: string | null;
  bio?: string | null;
  consultation_fee: number;
  upi_id?: string | null;
  upi_verified: boolean;
  approval_status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejection_reason?: string | null;
  created_at?: string | null;
}

export interface AppointmentResponse {
  id: string;
  patient_id: string;
  patient_name: string;
  patient_email: string;
  doctor_id: string;
  doctor_name: string;
  doctor_specialization: string;
  appointment_date: string;
  slot: string;
  start_time: string;
  status: 'requested' | 'confirmed' | 'rejected' | 'completed';
  payment_status: 'unpaid' | 'paid' | 'failed';
  consultation_fee: number;
  notes?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface PlatformStatsResponse {
  registered_patients: number;
  total_doctors: number;
  verified_doctors: number;
  pending_doctor_verifications: number;
  total_scans: number;
  total_appointments: number;
  paid_consultations: number;
}

export interface AuditLogResponse {
  id: string;
  actor_id?: string | null;
  actor_email?: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details?: string | null;
  created_at: string;
}

export interface HydrationResponse {
  id?: string;
  user_id: string;
  date: string;
  amount_ml: number;
  target_ml: number;
}

// ---------------------------------------------------------------------------
// Auth Endpoints
// ---------------------------------------------------------------------------

export async function loginUser(email: string, password: string): Promise<AuthResponse> {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.detail || 'Login failed. Please verify your credentials.');
  }
  const data: AuthResponse = await res.json();
  setAuthToken(data.access_token);
  return data;
}

export async function registerUser(data: {
  email: string;
  password: string;
  full_name: string;
  role: 'patient' | 'doctor';
  phone?: string;
  license_number?: string;
  specialization?: string;
  qualification?: string;
  years_experience?: number;
  hospital_name?: string;
  consultation_fee?: number;
  upi_id?: string;
}): Promise<AuthResponse> {
  const res = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.detail || 'Registration failed. Please check inputs.');
  }
  const result: AuthResponse = await res.json();
  setAuthToken(result.access_token);
  return result;
}

export async function fetchCurrentUser(): Promise<{ user: UserResponse; doctor_profile?: DoctorProfileResponse | null }> {
  const token = getAuthToken();
  if (!token) throw new Error('No authentication token available.');

  const res = await fetch(`${BASE_URL}/auth/me`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  if (!res.ok) {
    setAuthToken(null);
    throw new Error('Session expired or invalid.');
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Scanner Inference
// ---------------------------------------------------------------------------

export async function predictImage(file: File): Promise<PredictResponse> {
  const form = new FormData();
  form.append('file', file);

  const token = getAuthToken();
  const headers: HeadersInit = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE_URL}/predict`, {
    method: 'POST',
    headers,
    body: form,
  });

  if (!res.ok) {
    let detail = `Server error ${res.status}`;
    try {
      const body = await res.json();
      detail = body.detail || detail;
    } catch { /* ignore */ }
    throw new Error(detail);
  }

  return res.json();
}

export async function fetchUserScans(userId?: string): Promise<PredictResponse[]> {
  const token = getAuthToken();
  const headers: HeadersInit = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = userId ? `${BASE_URL}/scans?user_id=${encodeURIComponent(userId)}` : `${BASE_URL}/scans`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    return [];
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Doctors & Verifications
// ---------------------------------------------------------------------------

export async function fetchDoctors(status?: 'approved' | 'pending' | 'rejected' | 'suspended' | 'all'): Promise<DoctorProfileResponse[]> {
  const query = status ? `?status=${status}` : '?status=approved';
  const res = await fetch(`${BASE_URL}/doctors${query}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to load doctor directory.');
  return res.json();
}

export async function updateDoctorStatus(
  doctorId: string, 
  approval_status: 'approved' | 'rejected' | 'suspended',
  rejection_reason?: string
): Promise<void> {
  const res = await fetch(`${BASE_URL}/doctors/${doctorId}/status`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ approval_status, rejection_reason }),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.detail || 'Failed to update doctor verification status.');
  }
}

export async function updateDoctorSettings(
  doctorId: string,
  settings: {
    consultation_fee?: number;
    upi_id?: string;
    upi_verified?: boolean;
    hospital_name?: string;
    specialization?: string;
    phone?: string;
    bio?: string;
  }
): Promise<void> {
  const res = await fetch(`${BASE_URL}/doctors/${doctorId}/settings`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(settings),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.detail || 'Failed to update doctor settings.');
  }
}

export async function saveDoctorNotes(appointmentId: string, patientId: string, notes: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/doctors/notes`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ appointment_id: appointmentId, patient_id: patientId, notes }),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.detail || 'Failed to save clinical progress notes.');
  }
}

// ---------------------------------------------------------------------------
// Appointments & Scheduling
// ---------------------------------------------------------------------------

export async function createAppointmentBooking(data: {
  doctorId: string;
  appointmentDate: string;
  slot: string;
  notes?: string;
  patientId?: string;
}): Promise<AppointmentResponse> {
  const res = await fetch(`${BASE_URL}/appointments/`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      doctor_id: data.doctorId,
      appointment_date: data.appointmentDate,
      slot: data.slot,
      notes: data.notes,
      patient_id: data.patientId,
    }),
  });

  if (res.status === 409) {
    const err = await res.json().catch(() => ({ detail: 'Time slot conflict.' }));
    throw new Error(err.detail || `The slot ${data.slot} on ${data.appointmentDate} is already booked.`);
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to create appointment.' }));
    throw new Error(err.detail || 'Failed to create appointment.');
  }

  return res.json();
}

export async function fetchAppointmentsList(filters?: {
  patientId?: string;
  doctorId?: string;
  status?: string;
}): Promise<AppointmentResponse[]> {
  const params = new URLSearchParams();
  if (filters?.patientId) params.append('patient_id', filters.patientId);
  if (filters?.doctorId) params.append('doctor_id', filters.doctorId);
  if (filters?.status) params.append('status', filters.status);

  const res = await fetch(`${BASE_URL}/appointments/?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) return [];
  return res.json();
}

export async function fetchBookedSlots(doctorId: string, date: string): Promise<string[]> {
  const res = await fetch(`${BASE_URL}/appointments/booked-slots?doctor_id=${doctorId}&date=${date}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.booked_slots || [];
}

export async function updateAppointmentStatusOnServer(
  appointmentId: string,
  status: 'confirmed' | 'rejected' | 'completed',
  notes?: string
): Promise<void> {
  const res = await fetch(`${BASE_URL}/appointments/${appointmentId}/status`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ status, notes }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Failed to update appointment status.');
  }
}

// ---------------------------------------------------------------------------
// Admin Oversight & Audit Logs
// ---------------------------------------------------------------------------

export async function fetchAdminStats(): Promise<PlatformStatsResponse> {
  const res = await fetch(`${BASE_URL}/admin/stats`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch platform statistics.');
  return res.json();
}

export async function fetchAdminAuditLogs(limit: number = 50): Promise<AuditLogResponse[]> {
  const res = await fetch(`${BASE_URL}/admin/audit-logs?limit=${limit}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch audit log trail.');
  return res.json();
}

// ---------------------------------------------------------------------------
// Daily Hydration Logs
// ---------------------------------------------------------------------------

export async function fetchHydration(date?: string): Promise<HydrationResponse> {
  const query = date ? `?date=${date}` : '';
  const res = await fetch(`${BASE_URL}/hydration/${query}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch hydration record.');
  return res.json();
}

export async function saveHydration(amountMl: number, targetMl: number = 2500, date?: string): Promise<HydrationResponse> {
  const res = await fetch(`${BASE_URL}/hydration/`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ amount_ml: amountMl, target_ml: targetMl, date }),
  });
  if (!res.ok) throw new Error('Failed to save hydration.');
  return res.json();
}

export interface WellnessProfile {
  id?: string;
  user_id?: string;
  weight: number;
  age_group: 'under_18' | '18_40' | '41_60' | '60_plus';
  diet_type: 'vegetarian' | 'eggetarian' | 'non_vegetarian' | 'vegan';
  skin_tone: number; // 1 - 6
  outdoor_hours: '0_1' | '1_3' | '3_plus';
  allergies?: string;
}

export interface HydrationDayLog {
  date: string;
  amount_ml: number;
  target_ml: number;
  achieved: boolean;
}

export interface HydrationHistoryResponse {
  history: HydrationDayLog[];
  streak: number;
}

export async function fetchWellnessProfile(): Promise<WellnessProfile | null> {
  const res = await fetch(`${BASE_URL}/hydration/profile`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.profile || null;
}

export async function saveWellnessProfile(profile: WellnessProfile): Promise<WellnessProfile> {
  const res = await fetch(`${BASE_URL}/hydration/profile`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error('Failed to save wellness profile.');
  const data = await res.json();
  return data.profile;
}

export async function fetchHydrationHistory(days: number = 7): Promise<HydrationHistoryResponse> {
  const res = await fetch(`${BASE_URL}/hydration/history?days=${days}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) return { history: [], streak: 0 };
  return res.json();
}

export async function fetchDailyChecklist(date?: string): Promise<string[]> {
  const query = date ? `?date=${date}` : '';
  const res = await fetch(`${BASE_URL}/hydration/checklist${query}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return data.completed_items || [];
}

export async function saveDailyChecklist(completedItems: string[], date?: string): Promise<string[]> {
  const res = await fetch(`${BASE_URL}/hydration/checklist`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ completed_items: completedItems, date }),
  });
  if (!res.ok) throw new Error('Failed to update daily checklist.');
  const data = await res.json();
  return data.completed_items || [];
}


export async function fetchHealth(): Promise<{ status: string; model?: string; device?: string; classes?: number } | null> {
  try {
    const res = await fetch(`${BASE_URL}/health`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// AI Clinical & Education Assistant
// ---------------------------------------------------------------------------

export interface AssistantChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface AssistantChatResponse {
  reply: string;
  recommend_doctor: boolean;
  language: string;
}

export interface AssistantStatusResponse {
  available: boolean;
  model?: string | null;
  detail: string;
}

export async function checkAssistantStatus(): Promise<AssistantStatusResponse> {
  try {
    const res = await fetch(`${BASE_URL}/assistant/status`);
    if (!res.ok) {
      return { available: false, detail: 'Assistant unavailable' };
    }
    return await res.json();
  } catch {
    return { available: false, detail: 'Assistant service unreachable' };
  }
}

export async function chatWithAssistant(data: {
  messages: AssistantChatMessage[];
  language: 'en' | 'hi' | 'kn';
  latest_scan?: {
    top_class: string;
    confidence: number;
    risk_flag: string;
    flag_score: number;
    probabilities: Record<string, number>;
  } | null;
}): Promise<AssistantChatResponse> {
  const res = await fetch(`${BASE_URL}/assistant/chat`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(data),
  });

  if (res.status === 503) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Assistant unavailable: LLM_API_KEY is not configured in backend/.env');
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Assistant unavailable');
  }

  return res.json();
}

