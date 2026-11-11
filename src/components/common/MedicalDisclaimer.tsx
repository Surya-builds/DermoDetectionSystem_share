import React from 'react';
import { AlertTriangle, Info } from 'lucide-react';

interface MedicalDisclaimerProps {
  variant?: 'banner' | 'card' | 'compact';
}

export const MedicalDisclaimer: React.FC<MedicalDisclaimerProps> = ({ variant = 'banner' }) => {
  if (variant === 'compact') {
    return (
      <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <span>
          <strong>AI Decision Support:</strong> Predictions are screening metrics only, not a confirmed medical diagnosis.
        </span>
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div className="glass-card p-5 rounded-2xl border border-amber-500/30 bg-amber-950/20 text-slate-300 text-xs leading-relaxed space-y-2">
        <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
          <AlertTriangle className="w-5 h-5" />
          <span>Medical Decision-Support Disclaimer</span>
        </div>
        <p>
          Dermo Detection provides AI-assisted skin lesion screening and risk evaluation. It does <strong>not</strong> provide a definitive medical diagnosis and is not a substitute for clinical evaluation, dermoscopy, or biopsy performed by a licensed dermatologist.
        </p>
        <p className="text-slate-400 text-[11px]">
          Always seek the advice of your physician or qualified health provider with any questions regarding a medical condition. Never disregard professional medical advice or delay seeking it because of an AI screening result.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full bg-slate-900/90 border-y border-amber-500/30 px-4 py-2.5">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 text-xs text-amber-200">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong>Clinical Disclaimer:</strong> Dermo Detection AI predictions serve as decision support tools only. Consult a board-certified dermatologist for clinical evaluation.
          </span>
        </div>
      </div>
    </div>
  );
};
