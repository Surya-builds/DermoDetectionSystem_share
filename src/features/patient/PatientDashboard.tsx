import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { MedicalDisclaimer } from '../../components/common/MedicalDisclaimer';
import { fetchUserScans, type PredictResponse } from '../../lib/api';
import { 
  Scan, 
  Activity, 
  Users, 
  Bot, 
  Calendar, 
  Clock, 
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Inbox
} from 'lucide-react';

export const PatientDashboard: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { user, patientProfile, appointments } = useAuth();
  const [scans, setScans] = useState<PredictResponse[]>([]);
  const [loadingScans, setLoadingScans] = useState<boolean>(true);

  useEffect(() => {
    let isMounted = true;
    const loadScans = async () => {
      try {
        const userScans = await fetchUserScans(user?.id);
        if (isMounted) {
          setScans(userScans);
        }
      } catch {
        if (isMounted) setScans([]);
      } finally {
        if (isMounted) setLoadingScans(false);
      }
    };

    loadScans();
    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  const latestScan = scans.length > 0 ? scans[0] : null;
  const highRiskCount = scans.filter(s => s.risk_flag.toLowerCase().includes('review') || s.flag_score >= s.operating_threshold).length;
  
  // Real upcoming appointment
  const userAppointments = appointments.filter(a => !user || a.patient_id === user.id);
  const upcomingAppointment = userAppointments.find(a => a.status === 'confirmed' || a.status === 'requested');

  const displayName = user?.full_name || patientProfile?.full_name || user?.email.split('@')[0] || 'Patient';

  return (
    <div className="max-w-6xl mx-auto py-6 px-4 space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
        <div>
          <span className="text-[11px] font-mono text-zinc-500 uppercase tracking-wider block mb-1">Patient Portal</span>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">
            Welcome back, {displayName}
          </h1>
          <p className="text-xs text-zinc-400">Monitor skin lesion health, view AI multi-model screening results, and consult verified doctors.</p>
        </div>

        <button
          onClick={() => onNavigate('/patient/scan')}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs transition shadow-sm flex items-center justify-center gap-2"
        >
          <Scan className="w-4 h-4" /> Start AI Skin Scan
        </button>
      </div>

      <MedicalDisclaimer variant="banner" />

      {/* Metrics & Latest Scan Overview */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        
        {/* Latest AI Screening Result Card */}
        <div className="md:col-span-8 glass-panel p-6 rounded-2xl border border-zinc-800/80 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase text-zinc-400 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> 
              {latestScan ? `Latest Screening Record (${new Date(latestScan.created_at).toLocaleDateString()})` : 'Recent Screening Record'}
            </span>
            {latestScan && (
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium font-mono border ${
                latestScan.risk_flag.toLowerCase().includes('review')
                  ? 'bg-red-500/10 text-red-400 border-red-500/20'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              }`}>
                {latestScan.risk_flag}
              </span>
            )}
          </div>

          {loadingScans ? (
            <div className="py-8 text-center text-xs font-mono text-zinc-500">
              Loading recent screening history...
            </div>
          ) : latestScan ? (
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
              <div className="w-20 h-20 rounded-xl overflow-hidden border border-zinc-800 shrink-0 bg-black flex items-center justify-center">
                {latestScan.thumbnail_path ? (
                  <img 
                    src={`http://localhost:8000/${latestScan.thumbnail_path}`} 
                    alt="Lesion preview" 
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Scan className="w-8 h-8 text-zinc-600" />
                )}
              </div>
              <div className="space-y-1">
                <span className="text-[10px] font-mono text-zinc-500 uppercase">
                  Class: {latestScan.top_class_code.toUpperCase()} · Threshold: {latestScan.operating_threshold}
                </span>
                <h3 className="text-xl font-bold text-zinc-100">{latestScan.top_class}</h3>
                <p className="text-xs text-zinc-400">
                  Calibrated Confidence: <strong className="text-blue-400 font-mono">{(latestScan.confidence * 100).toFixed(1)}%</strong>
                  {latestScan.models && latestScan.models.length > 0 && (
                    <> • Models: <strong className="text-emerald-400">{latestScan.models.length} Evaluated</strong></>
                  )}
                </p>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center space-y-2">
              <Inbox className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-xs text-zinc-400">No skin scan recorded yet for your account.</p>
              <button
                onClick={() => onNavigate('/patient/scan')}
                className="text-xs text-blue-400 hover:text-blue-300 font-semibold inline-flex items-center gap-1"
              >
                Perform your first scan <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {latestScan && (
            <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-xs">
              <span className="text-zinc-400">Status: <strong className="text-zinc-200">{latestScan.risk_flag}</strong></span>
              <button 
                onClick={() => onNavigate('/patient/monitoring')}
                className="text-blue-400 hover:text-blue-300 font-medium flex items-center gap-1"
              >
                Longitudinal Evolution <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Real Stats & Upcoming Appointment */}
        <div className="md:col-span-4 space-y-4">
          <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-zinc-900 text-zinc-400 flex items-center justify-center border border-zinc-800">
                <Clock className="w-4 h-4 text-blue-400" />
              </div>
              <div>
                <span className="text-[10px] uppercase font-mono text-zinc-500">Total Scans Recorded</span>
                <h4 className="text-base font-bold text-zinc-100">{scans.length} {scans.length === 1 ? 'Scan' : 'Scans'}</h4>
              </div>
            </div>
            {highRiskCount > 0 && (
              <div className="flex items-center gap-1 text-[11px] text-red-400 pt-1 font-mono">
                <AlertTriangle className="w-3 h-3" /> {highRiskCount} required clinician review
              </div>
            )}
          </div>

          <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-zinc-900 text-zinc-400 flex items-center justify-center border border-zinc-800">
                <Calendar className="w-4 h-4 text-emerald-400" />
              </div>
              <div>
                <span className="text-[10px] uppercase font-mono text-zinc-500">Upcoming Consultation</span>
                <h4 className="text-xs font-semibold text-zinc-200">
                  {upcomingAppointment ? upcomingAppointment.doctor_name || 'Dr. Consultant' : 'None Scheduled'}
                </h4>
              </div>
            </div>
            {upcomingAppointment ? (
              <div className="pt-1">
                <span className="text-xs font-mono text-blue-400 block">
                  {upcomingAppointment.appointment_date} at {upcomingAppointment.start_time}
                </span>
                <span className="text-[10px] font-mono uppercase text-emerald-400">
                  Status: {upcomingAppointment.status}
                </span>
              </div>
            ) : (
              <button
                onClick={() => onNavigate('/patient/doctors')}
                className="text-[11px] text-blue-400 hover:text-blue-300 font-medium pt-1 block"
              >
                Book a consultation →
              </button>
            )}
          </div>
        </div>

      </div>

      {/* Feature Action Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        <div 
          onClick={() => onNavigate('/patient/scan')}
          className="glass-panel p-5 rounded-2xl border border-zinc-800/80 hover:border-zinc-700 cursor-pointer transition space-y-2 group"
        >
          <div className="w-10 h-10 rounded-xl bg-zinc-900 text-blue-400 flex items-center justify-center border border-zinc-800 group-hover:scale-105 transition-transform">
            <Scan className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-zinc-100 group-hover:text-blue-400 transition">AI Skin Scanner</h4>
          <p className="text-xs text-zinc-400">Upload skin photo for deep learning analysis & risk screening.</p>
        </div>

        <div 
          onClick={() => onNavigate('/patient/monitoring')}
          className="glass-panel p-5 rounded-2xl border border-zinc-800/80 hover:border-zinc-700 cursor-pointer transition space-y-2 group"
        >
          <div className="w-10 h-10 rounded-xl bg-zinc-900 text-emerald-400 flex items-center justify-center border border-zinc-800 group-hover:scale-105 transition-transform">
            <Activity className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-zinc-100 group-hover:text-emerald-400 transition">Skin Evolution Log</h4>
          <p className="text-xs text-zinc-400">Track probability progression, risk evolution, and historical comparison.</p>
        </div>

        <div 
          onClick={() => onNavigate('/patient/doctors')}
          className="glass-panel p-5 rounded-2xl border border-zinc-800/80 hover:border-zinc-700 cursor-pointer transition space-y-2 group"
        >
          <div className="w-10 h-10 rounded-xl bg-zinc-900 text-zinc-300 flex items-center justify-center border border-zinc-800 group-hover:scale-105 transition-transform">
            <Users className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-zinc-100 group-hover:text-zinc-300 transition">Book Dermatologist</h4>
          <p className="text-xs text-zinc-400">Find board-certified doctors, schedule custom date slots & UPI pay.</p>
        </div>

        <div 
          onClick={() => onNavigate('/patient/ai-assistant')}
          className="glass-panel p-5 rounded-2xl border border-zinc-800/80 hover:border-zinc-700 cursor-pointer transition space-y-2 group"
        >
          <div className="w-10 h-10 rounded-xl bg-zinc-900 text-blue-400 flex items-center justify-center border border-zinc-800 group-hover:scale-105 transition-transform">
            <Bot className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-zinc-100 group-hover:text-blue-400 transition">Voice AI Assistant</h4>
          <p className="text-xs text-zinc-400">Multilingual conversational guidance with Web Speech voice input.</p>
        </div>

      </div>

    </div>
  );
};
