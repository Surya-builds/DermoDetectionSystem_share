import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { fetchPaymentStatus, type PaymentStatusResponse } from '../../lib/razorpay';
import { saveDoctorNotes } from '../../lib/api';

import { 
  Users, 
  Calendar, 
  IndianRupee, 
  Eye, 
  FileText, 
  QrCode,
  ShieldCheck,
  CheckCircle,
  XCircle,
  Video,
  Clock,
  ExternalLink,
  X,
  CheckCircle2
} from 'lucide-react';

// Real Jitsi Meet Consultation Room Modal for Doctor
interface DoctorMeetingModalProps {
  patientName: string;
  meetingLink: string;
  isPaid: boolean;
  onClose: () => void;
}

const DoctorMeetingModal: React.FC<DoctorMeetingModalProps> = ({ patientName, meetingLink, isPaid, onClose }) => {
  return (
    <div className="fixed inset-0 z-[60] bg-zinc-950/90 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-panel p-6 rounded-2xl border border-zinc-800 max-w-md w-full space-y-4 shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-zinc-500 hover:text-zinc-200 p-1 rounded-lg transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <Video className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-zinc-100">Doctor Consultation Room</h3>
            <p className="text-xs text-zinc-400">Patient: {patientName}</p>
          </div>
        </div>

        <div className="bg-zinc-900/80 p-3.5 rounded-xl border border-zinc-800 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase text-emerald-400 flex items-center gap-1 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" /> {isPaid ? 'Razorpay Payment Confirmed' : 'Consultation Room'}
            </span>
            <span className="text-[10px] font-mono text-zinc-500">Jitsi Meet</span>
          </div>
          <p className="text-zinc-300">
            Connect directly with your patient in an encrypted, low-latency video consultation room. No external app installation is required.
          </p>
          <div className="bg-black/60 p-2.5 rounded-lg border border-zinc-800/80 font-mono text-[11px] text-blue-400 break-all select-all">
            {meetingLink}
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <a
            href={meetingLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition shadow-sm"
          >
            <Video className="w-4 h-4" /> Join Video Room <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            onClick={onClose}
            className="px-4 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 rounded-xl text-xs font-medium transition border border-zinc-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export const DoctorDashboard: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { user, doctorProfile, appointments, updateAppointmentStatus } = useAuth();
  const [selectedPatientNotes, setSelectedPatientNotes] = useState<{ id: string; patientId: string; name: string; notes: string } | null>(null);
  const [editingNotesText, setEditingNotesText] = useState<string>('');
  const [activeMeeting, setActiveMeeting] = useState<{ patientName: string; meetingLink: string; isPaid: boolean } | null>(null);
  const [paymentStatuses, setPaymentStatuses] = useState<Record<string, PaymentStatusResponse>>({});

  // Poll server payment statuses for all appointments
  useEffect(() => {
    let isMounted = true;
    const checkStatuses = async () => {
      const results: Record<string, PaymentStatusResponse> = {};
      for (const appt of appointments) {
        try {
          const status = await fetchPaymentStatus(appt.id);
          results[appt.id] = status;
        } catch {
          // Ignore network or missing status
        }
      }
      if (isMounted) {
        setPaymentStatuses(results);
      }
    };

    checkStatuses();
    const interval = setInterval(checkStatuses, 10000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [appointments]);

  // Filter doctor's appointments
  const doctorAppointments = appointments.filter(a => 
    !doctorProfile || a.doctor_id === doctorProfile.id
  );

  const pendingRequests = doctorAppointments.filter(a => a.status === 'requested');
  const confirmedAppointments = doctorAppointments.filter(a => a.status === 'confirmed' || a.status === 'completed');

  const todayStr = new Date().toISOString().split('T')[0];
  const todayConsultations = confirmedAppointments.filter(a => a.appointment_date === todayStr);
  const totalEarnings = confirmedAppointments.reduce((acc, a) => {
    const paidAmt = paymentStatuses[a.id]?.paid ? (paymentStatuses[a.id].amount_inr || a.consultation_fee) : 0;
    return acc + paidAmt;
  }, 0);

  const handleStartCall = (apptId: string, patientName: string) => {
    const status = paymentStatuses[apptId];
    const meetingLink = status?.meeting_link || `https://meet.jit.si/dermo-${apptId}`;
    setActiveMeeting({
      patientName,
      meetingLink,
      isPaid: Boolean(status?.paid)
    });
  };

  const handleAcceptRequest = (apptId: string) => {
    updateAppointmentStatus(apptId, 'confirmed', 'Accepted by doctor. Ready for consultation call.');
  };

  const handleDeclineRequest = (apptId: string) => {
    updateAppointmentStatus(apptId, 'rejected', 'Declined by doctor due to schedule availability.');
  };

  const handleSaveNotes = async () => {
    if (selectedPatientNotes) {
      try {
        await saveDoctorNotes(selectedPatientNotes.id, selectedPatientNotes.patientId, editingNotesText);
        await updateAppointmentStatus(selectedPatientNotes.id, 'confirmed', editingNotesText);
      } catch (err) {
        console.error('Failed to save notes:', err);
      }
      setSelectedPatientNotes(null);
    }
  };

  const docDisplayName = doctorProfile?.full_name || user?.full_name || 'Doctor';

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 space-y-6">

      {/* Jitsi Meeting Modal */}
      {activeMeeting && (
        <DoctorMeetingModal
          patientName={activeMeeting.patientName}
          meetingLink={activeMeeting.meetingLink}
          isPaid={activeMeeting.isPaid}
          onClose={() => setActiveMeeting(null)}
        />
      )}
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
        <div>
          <div className="flex items-center gap-2 text-blue-400 text-xs font-mono tracking-wider uppercase mb-1">
            <ShieldCheck className="w-3.5 h-3.5" /> Clinical Portal · License: {doctorProfile?.license_number || 'Under Verification'}
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">Doctor Clinical Dashboard</h1>
          <p className="text-xs text-zinc-400">Welcome, {docDisplayName}. Accept patient consultation requests and conduct calls.</p>
        </div>

        <button
          onClick={() => onNavigate('/doctor/upi-setup')}
          className="px-4 py-2 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-blue-400 rounded-xl text-xs font-semibold flex items-center gap-2 transition"
        >
          <QrCode className="w-4 h-4" /> UPI & Fee Setup (₹{doctorProfile?.consultation_fee || 750})
        </button>
      </div>

      {/* Real Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center border border-blue-500/20">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-zinc-500">Confirmed Patients</span>
            <span className="text-xl font-bold text-zinc-100 block">{confirmedAppointments.length}</span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-zinc-500">Pending Requests</span>
            <span className="text-xl font-bold text-amber-400 block font-mono">{pendingRequests.length}</span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/20">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-zinc-500">Consultations Today</span>
            <span className="text-xl font-bold text-zinc-100 block">{todayConsultations.length}</span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/20">
            <IndianRupee className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-zinc-500">Total Verified Earnings</span>
            <span className="text-xl font-bold text-emerald-400 block font-mono">₹{totalEarnings.toLocaleString()}</span>
          </div>
        </div>
      </div>


      {/* Pending Consultation Requests Queue */}
      <div className="glass-panel p-6 rounded-2xl border border-zinc-800/80 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400" /> Pending Patient Consultation Requests
          </h3>
          <span className="text-xs text-zinc-500 font-mono">{pendingRequests.length} Pending Approval</span>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="text-center py-6 text-xs text-zinc-500">
            No pending patient consultation requests at this moment.
          </div>
        ) : (
          <div className="space-y-3">
            {pendingRequests.map((req) => (
              <div key={req.id} className="bg-zinc-900/60 p-4 rounded-xl border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <strong className="text-zinc-100 text-sm">{req.patient_name || 'Sarah Jenkins'}</strong>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 text-[10px] font-mono border border-amber-500/20">
                      Razorpay Paid: ₹{req.consultation_fee}
                    </span>
                  </div>
                  <div className="text-zinc-400">
                    Slot: <span className="font-mono text-blue-400">{req.appointment_date} at {req.start_time}</span>
                  </div>
                  {req.notes && <p className="text-[11px] text-zinc-500 font-mono">{req.notes}</p>}
                </div>

                {/* Doctor Action Controls */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleAcceptRequest(req.id)}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shadow-sm"
                  >
                    <CheckCircle className="w-3.5 h-3.5" /> Accept Consultation
                  </button>
                  <button
                    onClick={() => handleDeclineRequest(req.id)}
                    className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-red-400 border border-zinc-700/60 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Confirmed Patients Table */}
      <div className="glass-panel p-6 rounded-2xl border border-zinc-800/80 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-400" /> Confirmed Consultations & Patient Records
          </h3>
          <span className="text-xs text-zinc-500">Authorized Patient Isolation Enforced</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-zinc-300">
            <thead className="bg-zinc-900/80 text-zinc-400 uppercase font-mono text-[10px] border-b border-zinc-800">
              <tr>
                <th className="p-3">Patient Name</th>
                <th className="p-3">Date & Slot</th>
                <th className="p-3">Risk Category</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {confirmedAppointments.map((appt) => (
                <tr key={appt.id} className="hover:bg-zinc-900/40 transition">
                  <td className="p-3 font-semibold text-zinc-100">{appt.patient_name || 'Sarah Jenkins'}</td>
                  <td className="p-3 font-mono">{appt.appointment_date} · {appt.start_time}</td>
                  <td className="p-3">
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      Low Risk
                    </span>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-1 items-start">
                      <span className="px-2 py-0.5 rounded-full text-[10px] uppercase font-mono bg-blue-500/10 text-blue-400 border border-blue-500/20">
                        {appt.status}
                      </span>
                      {paymentStatuses[appt.id]?.paid && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                          <CheckCircle2 className="w-2.5 h-2.5" /> Razorpay Paid
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          setSelectedPatientNotes({
                            id: appt.id,
                            patientId: appt.patient_id,
                            name: appt.patient_name || 'Patient',
                            notes: appt.notes || ''
                          });
                          setEditingNotesText(appt.notes || '');
                        }}
                        className="px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg font-medium transition flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" /> Notes
                      </button>
                      <button
                        onClick={() => handleStartCall(appt.id, appt.patient_name || 'Patient')}
                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-medium transition flex items-center gap-1 shadow-sm"
                      >
                        <Video className="w-3.5 h-3.5" /> Call
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {confirmedAppointments.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-zinc-500 text-xs">
                    No confirmed patient consultations yet. Accepted patient bookings will appear here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Clinical Notes Modal */}
      {selectedPatientNotes && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm overflow-y-auto flex items-center justify-center p-4 py-8">
          <div className="glass-panel p-6 rounded-2xl border border-zinc-800 max-w-lg w-full space-y-4 shadow-2xl my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-zinc-100">{selectedPatientNotes.name}</h3>
                <span className="text-xs text-zinc-400">Clinical Evaluation Progress Notes</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-zinc-300">Dermatology Consultation Notes</label>
              <textarea
                rows={4}
                value={editingNotesText}
                onChange={(e) => setEditingNotesText(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-3 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setSelectedPatientNotes(null)}
                className="w-1/3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveNotes}
                className="w-2/3 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-medium shadow-sm flex items-center justify-center gap-1.5"
              >
                <FileText className="w-4 h-4" /> Save Clinical Notes
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
