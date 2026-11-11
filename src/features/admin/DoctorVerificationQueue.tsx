import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { DoctorProfile } from '../../types';
import { 
  ShieldCheck, 
  CheckCircle, 
  XCircle, 
  Ban,
  Inbox
} from 'lucide-react';

const getDoctorInitial = (name: string) => {
  const clean = name.replace(/^dr\.?\s+/i, '').trim();
  return clean ? clean.charAt(0).toUpperCase() : 'D';
};

interface DoctorVerificationQueueProps {
  onNavigate?: (path: string) => void;
}

export const DoctorVerificationQueue: React.FC<DoctorVerificationQueueProps> = () => {
  const { registeredDoctors, updateDoctorApproval } = useAuth();
  const [rejectionModalDoc, setRejectionModalDoc] = useState<DoctorProfile | null>(null);
  const [rejectionReasonText, setRejectionReasonText] = useState('');
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);

  const handleApprove = async (doc: DoctorProfile) => {
    await updateDoctorApproval(doc.id, 'approved');
    setActionSuccessMsg(`Verified medical license for ${doc.full_name}. Account is now Active.`);
    setTimeout(() => setActionSuccessMsg(null), 3500);
  };

  const handleConfirmReject = async () => {
    if (!rejectionModalDoc) return;
    await updateDoctorApproval(rejectionModalDoc.id, 'rejected', rejectionReasonText);
    setActionSuccessMsg(`Application for ${rejectionModalDoc.full_name} declined.`);
    setRejectionModalDoc(null);
    setRejectionReasonText('');
    setTimeout(() => setActionSuccessMsg(null), 3500);
  };

  const handleSuspend = async (doc: DoctorProfile) => {
    await updateDoctorApproval(doc.id, 'suspended');
    setActionSuccessMsg(`Account for ${doc.full_name} suspended.`);
    setTimeout(() => setActionSuccessMsg(null), 3500);
  };


  return (
    <div className="max-w-5xl mx-auto py-6 px-4 space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
        <div>
          <div className="flex items-center gap-2 text-blue-400 text-xs font-mono tracking-wider uppercase mb-1">
            <ShieldCheck className="w-3.5 h-3.5" /> License Compliance Verification
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">Doctor Verification Queue</h1>
          <p className="text-xs text-zinc-400">Review submitted medical licenses before unlocking doctor clinical dashboard access.</p>
        </div>
      </div>

      {actionSuccessMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs font-medium flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {/* Empty State */}
      {registeredDoctors.length === 0 ? (
        <div className="glass-panel p-12 rounded-2xl border border-zinc-800/60 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-500 flex items-center justify-center mx-auto">
            <Inbox className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-semibold text-zinc-200">No Doctor License Applications</h3>
          <p className="text-xs text-zinc-400 max-w-sm mx-auto">Newly registered doctors will appear here dynamically for license verification.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {registeredDoctors.map((doc) => (
            <div key={doc.id} className="glass-panel p-6 rounded-2xl border border-zinc-800/80 space-y-4 hover:border-zinc-700 transition">
              
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/60 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center font-bold text-sm border border-blue-500/20">
                    {getDoctorInitial(doc.full_name)}
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-zinc-100">{doc.full_name}</h3>
                    <span className="text-xs text-zinc-400">{doc.specialization} • {doc.qualification}</span>
                  </div>
                </div>

                <span className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-medium capitalize ${
                  doc.approval_status === 'approved' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                  doc.approval_status === 'rejected' ? 'bg-red-500/10 text-red-400 border border-red-500/20' :
                  doc.approval_status === 'suspended' ? 'bg-red-950 text-red-400 border border-red-800' :
                  'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                }`}>
                  Status: {doc.approval_status}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-zinc-300 bg-zinc-900/40 p-3.5 rounded-xl border border-zinc-800/60">
                <div>
                  <span className="text-[10px] text-zinc-500 block uppercase font-mono">License Number</span>
                  <strong className="text-blue-400 font-mono">{doc.license_number}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block uppercase font-mono">Hospital / Clinic</span>
                  <strong className="text-zinc-200">{doc.hospital_name || 'Unspecified'}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block uppercase font-mono">Experience</span>
                  <strong className="text-zinc-200">{doc.years_experience} Years</strong>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 pt-1">
                <button
                  onClick={() => handleApprove(doc)}
                  disabled={doc.approval_status === 'approved'}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl text-xs font-medium transition shadow-sm flex items-center gap-1.5"
                >
                  <CheckCircle className="w-3.5 h-3.5" /> Approve License
                </button>

                <button
                  onClick={() => setRejectionModalDoc(doc)}
                  disabled={doc.approval_status === 'rejected'}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-red-400 border border-zinc-700/60 disabled:opacity-40 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </button>

                <button
                  onClick={() => handleSuspend(doc)}
                  disabled={doc.approval_status === 'suspended'}
                  className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
                >
                  <Ban className="w-3.5 h-3.5 text-zinc-500" /> Suspend
                </button>
              </div>

            </div>
          ))}
        </div>
      )}

      {/* Rejection Modal */}
      {rejectionModalDoc && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm overflow-y-auto flex items-center justify-center p-4 py-8">
          <div className="glass-panel p-6 rounded-2xl border border-zinc-800 max-w-md w-full space-y-4 shadow-2xl my-auto max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-zinc-100">Decline Doctor Application</h3>
            <p className="text-xs text-zinc-400">Reason for declining {rejectionModalDoc.full_name}:</p>

            <textarea
              rows={3}
              value={rejectionReasonText}
              onChange={(e) => setRejectionReasonText(e.target.value)}
              placeholder="e.g. Medical license unverified in council registry."
              className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-3 focus:outline-none focus:border-red-500"
            />

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setRejectionModalDoc(null)}
                className="w-1/3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmReject}
                className="w-2/3 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-medium shadow-sm"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
