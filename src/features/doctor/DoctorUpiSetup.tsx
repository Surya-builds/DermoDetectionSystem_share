import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { QrCode, CheckCircle, ShieldCheck } from 'lucide-react';

export const DoctorUpiSetup: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { doctorProfile, updateDoctorUPI } = useAuth();
  
  const [upiId, setUpiId] = useState(doctorProfile?.upi_id || '');
  const [fee, setFee] = useState<number>(doctorProfile?.consultation_fee || 500);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!upiId.trim()) return;

    updateDoctorUPI(upiId.trim(), Number(fee));
    setSavedSuccess(true);
    setTimeout(() => {
      onNavigate('/doctor/dashboard');
    }, 1200);
  };

  return (
    <div className="max-w-xl mx-auto py-10 px-4">
      <div className="glass-panel p-8 rounded-3xl border border-slate-800 space-y-6 shadow-2xl">
        
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-sky-500/10 text-sky-400 rounded-2xl flex items-center justify-center mx-auto border border-sky-500/20">
            <QrCode className="w-7 h-7" />
          </div>
          <h2 className="text-2xl font-bold text-white">Doctor Consultation Payment Setup</h2>
          <p className="text-xs text-slate-400">Configure your UPI ID and consultation fees to receive direct payments from patients upon appointment confirmation.</p>
        </div>

        {savedSuccess && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-400" /> Payment UPI settings updated successfully!
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Doctor UPI VPA Address</label>
            <input
              type="text"
              required
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="e.g. drananyarao@okicici or doctor@upi"
              className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-xl p-3 focus:outline-none focus:border-sky-500 font-mono"
            />
            <span className="text-[11px] text-slate-500 block mt-1">UPI verification status: {doctorProfile?.upi_verified ? 'Verified ✓' : 'Pending Verification'}</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Standard Consultation Fee (₹ INR)</label>
            <input
              type="number"
              required
              min={100}
              max={10000}
              value={fee}
              onChange={(e) => setFee(Number(e.target.value))}
              className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-xl p-3 focus:outline-none focus:border-sky-500 font-mono"
            />
          </div>

          <div className="pt-2">
            <button
              type="submit"
              className="w-full py-3.5 bg-gradient-to-r from-sky-600 to-teal-500 hover:from-sky-500 hover:to-teal-400 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition shadow-lg shadow-sky-600/30 flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" /> Save Payment Configuration
            </button>
          </div>
        </form>

      </div>
    </div>
  );
};
