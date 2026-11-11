import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { 
  User, 
  DoctorProfile, 
  PatientProfile, 
  Appointment, 
  AppointmentStatus 
} from '../types';
import { 
  loginUser, 
  registerUser, 
  fetchCurrentUser, 
  setAuthToken, 
  getAuthToken, 
  fetchDoctors, 
  updateDoctorStatus, 
  updateDoctorSettings, 
  createAppointmentBooking, 
  fetchAppointmentsList, 
  updateAppointmentStatusOnServer 
} from '../lib/api';

interface AuthContextType {
  user: User | null;
  doctorProfile: DoctorProfile | null;
  patientProfile: PatientProfile | null;
  registeredDoctors: DoctorProfile[];
  appointments: Appointment[];
  isLoading: boolean;
  login: (email: string, password?: string) => Promise<{ success: boolean; user?: User; error?: string }>;
  registerPatient: (data: { email: string; password?: string; fullName: string; phone: string }) => Promise<boolean>;
  registerDoctor: (data: { 
    email: string; 
    password?: string;
    fullName: string; 
    licenseNumber: string; 
    specialization: string; 
    qualification: string; 
    experience: number;
    phone: string;
  }) => Promise<boolean>;
  updateDoctorApproval: (doctorId: string, status: 'approved' | 'rejected' | 'suspended', reason?: string) => Promise<void>;
  updateDoctorUPI: (upiId: string, fee: number) => Promise<void>;
  createAppointment: (data: {
    doctorId: string;
    doctorName?: string;
    specialization?: string;
    date: string;
    timeSlot: string;
    fee?: number;
    paymentId?: string;
    notes?: string;
  }) => Promise<Appointment>;
  updateAppointmentStatus: (appointmentId: string, status: AppointmentStatus, notes?: string) => Promise<void>;
  refreshDoctors: () => Promise<void>;
  refreshAppointments: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [doctorProfile, setDoctorProfile] = useState<DoctorProfile | null>(null);
  const [patientProfile, setPatientProfile] = useState<PatientProfile | null>(null);
  const [registeredDoctors, setRegisteredDoctors] = useState<DoctorProfile[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Sync doctors from API
  const refreshDoctors = useCallback(async () => {
    try {
      // For admins, load all statuses; for others, load approved
      const statusParam = user?.role === 'admin' ? 'all' : 'approved';
      const docs = await fetchDoctors(statusParam);
      const mapped: DoctorProfile[] = docs.map(d => ({
        id: d.id,
        user_id: d.user_id,
        license_number: d.license_number,
        full_name: d.full_name,
        specialization: d.specialization,
        qualification: d.qualification,
        years_experience: d.years_experience,
        hospital_name: d.hospital_name,
        phone: d.phone || '',
        bio: d.bio || '',
        consultation_fee: d.consultation_fee,
        upi_id: d.upi_id || '',
        upi_verified: d.upi_verified,
        approval_status: d.approval_status,
        rejection_reason: d.rejection_reason || undefined,
        created_at: d.created_at || new Date().toISOString()
      }));
      setRegisteredDoctors(mapped);
    } catch {
      // Fallback empty
      setRegisteredDoctors([]);
    }
  }, [user?.role]);

  // Sync appointments from API
  const refreshAppointments = useCallback(async () => {
    try {
      const appts = await fetchAppointmentsList();
      const mapped: Appointment[] = appts.map(a => ({
        id: a.id,
        patient_id: a.patient_id,
        doctor_id: a.doctor_id,
        patient_name: a.patient_name,
        doctor_name: a.doctor_name,
        specialization: a.doctor_specialization,
        appointment_date: a.appointment_date,
        start_time: a.slot,
        end_time: a.slot,
        status: a.status as AppointmentStatus,
        custom_date_requested: false,
        consultation_fee: a.consultation_fee,
        notes: a.notes || undefined,
        created_at: a.created_at
      }));
      setAppointments(mapped);
    } catch {
      setAppointments([]);
    }
  }, []);

  // Validate active JWT session on startup
  useEffect(() => {
    const initSession = async () => {
      const token = getAuthToken();
      if (!token) {
        setIsLoading(false);
        return;
      }

      try {
        const { user: serverUser, doctor_profile: serverDoc } = await fetchCurrentUser();
        const activeUser: User = {
          id: serverUser.id,
          email: serverUser.email,
          full_name: serverUser.full_name,
          role: serverUser.role,
          phone: serverUser.phone || undefined,
          is_verified: true,
          created_at: new Date().toISOString()
        };
        setUser(activeUser);

        if (serverDoc) {
          setDoctorProfile({
            id: serverDoc.id,
            user_id: serverDoc.user_id,
            license_number: serverDoc.license_number,
            full_name: serverDoc.full_name,
            specialization: serverDoc.specialization,
            qualification: serverDoc.qualification,
            years_experience: serverDoc.years_experience,
            hospital_name: serverDoc.hospital_name,
            phone: serverDoc.phone || '',
            bio: serverDoc.bio || '',
            consultation_fee: serverDoc.consultation_fee,
            upi_id: serverDoc.upi_id || '',
            upi_verified: serverDoc.upi_verified,
            approval_status: serverDoc.approval_status,
            rejection_reason: serverDoc.rejection_reason || undefined,
            created_at: serverDoc.created_at || new Date().toISOString()
          });
        } else if (serverUser.role === 'patient') {
          setPatientProfile({
            id: `pp_${serverUser.id}`,
            user_id: serverUser.id,
            full_name: serverUser.full_name,
            date_of_birth: '1995-01-01',
            gender: 'Unspecified',
            phone: serverUser.phone || '',
            preferred_language: 'en',
            timezone: 'Asia/Kolkata',
            created_at: new Date().toISOString()
          });
        }
      } catch {
        setAuthToken(null);
        setUser(null);
        setDoctorProfile(null);
        setPatientProfile(null);
      } finally {
        setIsLoading(false);
      }
    };

    initSession();
  }, []);

  // Sync data whenever user state changes
  useEffect(() => {
    if (!isLoading) {
      refreshDoctors();
      refreshAppointments();
    }
  }, [user, isLoading, refreshDoctors, refreshAppointments]);

  // Login handler
  const login = async (email: string, password?: string) => {
    try {
      setIsLoading(true);
      const res = await loginUser(email, password || '');
      const activeUser: User = {
        id: res.user.id,
        email: res.user.email,
        full_name: res.user.full_name,
        role: res.user.role,
        phone: res.user.phone || undefined,
        is_verified: true,
        created_at: new Date().toISOString()
      };
      setUser(activeUser);

      if (res.doctor_profile) {
        const d = res.doctor_profile;
        setDoctorProfile({
          id: d.id,
          user_id: d.user_id,
          license_number: d.license_number,
          full_name: d.full_name,
          specialization: d.specialization,
          qualification: d.qualification,
          years_experience: d.years_experience,
          hospital_name: d.hospital_name,
          phone: d.phone || '',
          bio: d.bio || '',
          consultation_fee: d.consultation_fee,
          upi_id: d.upi_id || '',
          upi_verified: d.upi_verified,
          approval_status: d.approval_status,
          rejection_reason: d.rejection_reason || undefined,
          created_at: d.created_at || new Date().toISOString()
        });
        setPatientProfile(null);
      } else if (res.user.role === 'patient') {
        setPatientProfile({
          id: `pp_${res.user.id}`,
          user_id: res.user.id,
          full_name: res.user.full_name,
          date_of_birth: '1995-01-01',
          gender: 'Unspecified',
          phone: res.user.phone || '',
          preferred_language: 'en',
          timezone: 'Asia/Kolkata',
          created_at: new Date().toISOString()
        });
        setDoctorProfile(null);
      }

      await refreshDoctors();
      await refreshAppointments();
      return { success: true, user: activeUser };
    } catch (err: any) {
      return { success: false, error: err.message || 'Invalid credentials' };
    } finally {
      setIsLoading(false);
    }
  };

  // Register Patient
  const registerPatient = async (data: { email: string; password?: string; fullName: string; phone: string }): Promise<boolean> => {
    try {
      setIsLoading(true);
      const res = await registerUser({
        email: data.email,
        password: data.password || 'DefaultPass123!',
        full_name: data.fullName,
        role: 'patient',
        phone: data.phone
      });

      const activeUser: User = {
        id: res.user.id,
        email: res.user.email,
        full_name: res.user.full_name,
        role: 'patient',
        phone: res.user.phone || undefined,
        is_verified: true,
        created_at: new Date().toISOString()
      };
      setUser(activeUser);
      setPatientProfile({
        id: `pp_${res.user.id}`,
        user_id: res.user.id,
        full_name: res.user.full_name,
        date_of_birth: '1995-01-01',
        gender: 'Unspecified',
        phone: res.user.phone || '',
        preferred_language: 'en',
        timezone: 'Asia/Kolkata',
        created_at: new Date().toISOString()
      });
      setDoctorProfile(null);
      await refreshDoctors();
      await refreshAppointments();
      return true;
    } catch (err: any) {
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  // Register Doctor
  const registerDoctor = async (data: { 
    email: string; 
    password?: string;
    fullName: string; 
    licenseNumber: string; 
    specialization: string; 
    qualification: string; 
    experience: number;
    phone: string;
  }): Promise<boolean> => {
    try {
      setIsLoading(true);
      const res = await registerUser({
        email: data.email,
        password: data.password || 'DefaultPass123!',
        full_name: data.fullName,
        role: 'doctor',
        phone: data.phone,
        license_number: data.licenseNumber,
        specialization: data.specialization,
        qualification: data.qualification,
        years_experience: data.experience,
        hospital_name: 'City Skin Institute',
        consultation_fee: 750
      });

      const activeUser: User = {
        id: res.user.id,
        email: res.user.email,
        full_name: res.user.full_name,
        role: 'doctor',
        phone: res.user.phone || undefined,
        is_verified: false,
        created_at: new Date().toISOString()
      };
      setUser(activeUser);

      if (res.doctor_profile) {
        const d = res.doctor_profile;
        setDoctorProfile({
          id: d.id,
          user_id: d.user_id,
          license_number: d.license_number,
          full_name: d.full_name,
          specialization: d.specialization,
          qualification: d.qualification,
          years_experience: d.years_experience,
          hospital_name: d.hospital_name,
          phone: d.phone || '',
          bio: d.bio || '',
          consultation_fee: d.consultation_fee,
          upi_id: d.upi_id || '',
          upi_verified: d.upi_verified,
          approval_status: d.approval_status,
          rejection_reason: d.rejection_reason || undefined,
          created_at: d.created_at || new Date().toISOString()
        });
      }
      setPatientProfile(null);
      await refreshDoctors();
      await refreshAppointments();
      return true;
    } catch (err: any) {
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  // Admin approves/rejects doctor
  const updateDoctorApproval = async (doctorId: string, status: 'approved' | 'rejected' | 'suspended', reason?: string) => {
    await updateDoctorStatus(doctorId, status, reason);
    await refreshDoctors();
  };

  // Doctor updates fee and UPI
  const updateDoctorUPI = async (upiId: string, fee: number) => {
    if (!doctorProfile) return;
    await updateDoctorSettings(doctorProfile.id, {
      upi_id: upiId,
      consultation_fee: fee,
      upi_verified: true
    });
    setDoctorProfile(prev => prev ? ({ ...prev, upi_id: upiId, consultation_fee: fee, upi_verified: true }) : null);
    await refreshDoctors();
  };

  // Create real appointment
  const createAppointment = async (data: {
    doctorId: string;
    doctorName?: string;
    specialization?: string;
    date: string;
    timeSlot: string;
    fee?: number;
    paymentId?: string;
    notes?: string;
  }): Promise<Appointment> => {
    const res = await createAppointmentBooking({
      doctorId: data.doctorId,
      appointmentDate: data.date,
      slot: data.timeSlot,
      notes: data.notes,
      patientId: user?.id,
    });

    const newAppt: Appointment = {
      id: res.id,
      patient_id: res.patient_id,
      doctor_id: res.doctor_id,
      patient_name: res.patient_name,
      doctor_name: res.doctor_name,
      specialization: res.doctor_specialization,
      appointment_date: res.appointment_date,
      start_time: res.slot,
      end_time: res.slot,
      status: res.status as AppointmentStatus,
      custom_date_requested: false,
      consultation_fee: res.consultation_fee,
      notes: res.notes || undefined,
      created_at: res.created_at
    };

    setAppointments(prev => [newAppt, ...prev]);
    return newAppt;
  };

  // Update appointment status
  const updateAppointmentStatus = async (appointmentId: string, status: AppointmentStatus, notes?: string) => {
    if (status === 'confirmed' || status === 'rejected' || status === 'completed') {
      await updateAppointmentStatusOnServer(appointmentId, status, notes);
    }
    await refreshAppointments();
  };

  const logout = () => {
    setAuthToken(null);
    setUser(null);
    setDoctorProfile(null);
    setPatientProfile(null);
    setAppointments([]);
  };

  return (
    <AuthContext.Provider value={{
      user,
      doctorProfile,
      patientProfile,
      registeredDoctors,
      appointments,
      isLoading,
      login,
      registerPatient,
      registerDoctor,
      updateDoctorApproval,
      updateDoctorUPI,
      createAppointment,
      updateAppointmentStatus,
      refreshDoctors,
      refreshAppointments,
      logout
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
