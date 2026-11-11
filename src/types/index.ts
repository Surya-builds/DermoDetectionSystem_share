export type UserRole = 'patient' | 'doctor' | 'admin';

export type DoctorApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type AppointmentStatus = 
  | 'requested' 
  | 'approved' 
  | 'payment_pending' 
  | 'confirmed' 
  | 'rejected' 
  | 'cancelled' 
  | 'completed';

export type RiskLevel = 'Low' | 'Intermediate' | 'Higher Risk';

export interface User {
  id: string;
  email: string;
  full_name?: string;
  role: UserRole;
  phone?: string;
  is_verified: boolean;
  created_at: string;
}


export interface DoctorProfile {
  id: string;
  user_id: string;
  license_number: string;
  full_name: string;
  specialization: string;
  qualification: string;
  years_experience: number;
  hospital_name: string;
  phone: string;
  profile_photo_url?: string;
  bio: string;
  consultation_fee: number;
  upi_id?: string;
  upi_verified: boolean;
  approval_status: DoctorApprovalStatus;
  approved_by?: string;
  approved_at?: string;
  rejection_reason?: string;
  created_at: string;
}

export interface PatientProfile {
  id: string;
  user_id: string;
  full_name: string;
  date_of_birth: string;
  gender: string;
  phone: string;
  profile_photo_url?: string;
  emergency_contact?: string;
  preferred_language: 'en' | 'hi' | 'kn';
  timezone: string;
  medical_notes?: string;
  created_at: string;
}

export interface AdminProfile {
  id: string;
  user_id: string;
  full_name: string;
  created_at: string;
}

export interface ImageValidationResult {
  isValidSkin: boolean;
  isQualityAcceptable: boolean;
  skinCoveragePercentage: number;
  sharpnessScore: number;
  lightingScore: number;
  contrastScore: number;
  rejectionReason?: string;
  detectedLesionRoi?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export type HAM10000ClassCode = 
  | 'nv'      // Melanocytic nevi
  | 'mel'     // Melanoma
  | 'bkl'     // Benign keratosis-like lesions
  | 'bcc'     // Basal cell carcinoma
  | 'akiec'   // Actinic keratoses / Bowen's disease
  | 'vasc'    // Vascular lesions
  | 'df';     // Dermatofibroma

export interface SubModelPrediction {
  name: string;
  architecture: string;
  predictedClass: string;
  classCode: HAM10000ClassCode;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface MultiModelAnalysisResult {
  analysisId: string;
  patientId: string;
  imageUrl: string;
  perceptualHash: string;
  validation: ImageValidationResult;
  modelVersion: string;
  predictedClass: string;
  classCode: HAM10000ClassCode;
  probabilities: Record<string, number>;
  confidence: number;
  uncertainty: number;
  modelAgreement: 'High (4/4 Consensus)' | 'Moderate (3/4 Consensus)' | 'Low (Models Disagree)';
  riskLevel: RiskLevel;
  requiresClinicalReview: boolean;
  subModels: SubModelPrediction[];
  clinicalGuidance: string;
  createdAt: string;
}

export interface LongitudinalScanEntry {
  id: string;
  date: string;
  imageUrl: string;
  bodyLocation: string;
  lesionId: string;
  prediction: string;
  riskLevel: RiskLevel;
  confidence: number;
  estimatedSizeMm: number;
  colorChangeDetected: boolean;
}

export interface Appointment {
  id: string;
  patient_id: string;
  doctor_id: string;
  patient_name?: string;
  doctor_name?: string;
  specialization?: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  custom_date_requested: boolean;
  consultation_fee: number;
  notes?: string;
  created_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name?: string;
  recipient_id: string;
  content: string;
  attachment_url?: string;
  read_at?: string;
  created_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'success' | 'danger';
  read: boolean;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_user_id: string;
  actor_email?: string;
  action: string;
  resource_type: string;
  resource_id?: string;
  metadata?: Record<string, any>;
  created_at: string;
}

export interface DietLifestylePlan {
  patient_id: string;
  hydration_target_ml: number;
  skin_nutrients: string[];
  lifestyle_tips: string[];
  sun_protection_advice: string;
}
