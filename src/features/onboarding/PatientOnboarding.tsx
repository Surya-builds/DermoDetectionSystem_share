import React, { useState } from 'react';
import { 
  Sparkles, 
  ArrowRight, 
  CheckCircle2, 
  Clock, 
  ShieldCheck, 
  Scan
} from 'lucide-react';

interface PatientOnboardingProps {
  onComplete: () => void;
}

export const PatientOnboarding: React.FC<PatientOnboardingProps> = ({ onComplete }) => {
  const [step, setStep] = useState<number>(1);
  const [concern, setConcern] = useState<string>('New skin lesion');
  const [symptoms, setSymptoms] = useState({
    duration: '1-3 months',
    changedRecently: true,
    isItchy: false,
    isPainful: false,
    hasBled: false,
    shapeChanged: true,
    colorChanged: false
  });

  return (
    <div className="max-w-3xl mx-auto py-8 px-4">
      <div className="glass-panel p-8 rounded-3xl border border-slate-800 shadow-2xl relative overflow-hidden">
        
        {/* Step Indicator */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-6 mb-8">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-sky-500/20 text-sky-400 font-bold flex items-center justify-center text-sm border border-sky-500/40">
              {step}
            </div>
            <span className="text-sm font-semibold text-slate-200">
              {step === 1 && 'Welcome & Overview'}
              {step === 2 && 'Primary Skin Concern'}
              {step === 3 && 'Lesion Symptoms & Context'}
              {step === 4 && 'Ready for AI Screening'}
            </span>
          </div>
          <span className="text-xs font-mono text-slate-400">Step {step} of 4</span>
        </div>

        {/* STEP 1: Welcome */}
        {step === 1 && (
          <div className="space-y-6 animate-fade-in">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-sky-500 to-teal-400 p-0.5 shadow-xl shadow-sky-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center">
                <Sparkles className="w-8 h-8 text-sky-400" />
              </div>
            </div>

            <div>
              <h2 className="text-3xl font-extrabold text-white tracking-tight mb-2">
                Welcome to Dermo Detection
              </h2>
              <p className="text-slate-300 text-sm leading-relaxed">
                Your intelligent skin screening assistant. We use deep learning to analyze skin lesions and monitor skin health.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="bg-slate-900/60 p-4 rounded-2xl border border-slate-800/80 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-semibold text-slate-200 mb-1">Deep Learning AI Screening</h4>
                  <p className="text-[11px] text-slate-400">Analyzed via calibrated EfficientNet deep learning model.</p>
                </div>
              </div>
              <div className="bg-slate-900/60 p-4 rounded-2xl border border-slate-800/80 flex items-start gap-3">
                <Clock className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-semibold text-slate-200 mb-1">Longitudinal Monitoring</h4>
                  <p className="text-[11px] text-slate-400">Track lesion evolution, size changes, and risk trends over time.</p>
                </div>
              </div>
            </div>

            <button
              onClick={() => setStep(2)}
              className="w-full py-4 bg-sky-600 hover:bg-sky-500 text-white font-semibold rounded-2xl shadow-lg shadow-sky-600/30 flex items-center justify-center gap-2 transition"
            >
              Get Started <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* STEP 2: Primary Concern */}
        {step === 2 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-white mb-1">What would you like help with today?</h2>
              <p className="text-xs text-slate-400">Select your primary reason for scanning or consultation.</p>
            </div>

            <div className="space-y-3">
              {[
                { label: 'New skin lesion', desc: 'A newly noticed mole, spot, or skin irregularity.' },
                { label: 'Existing skin condition', desc: 'Monitoring an existing diagnosed or ongoing skin spot.' },
                { label: 'Routine skin monitoring', desc: 'Periodic checkup and baseline documentation.' },
                { label: 'Concerned about a changing mole', desc: 'A mole that has recently grown, darkened, or changed shape.' },
                { label: 'Doctor consultation', desc: 'Direct appointment booking with a dermatologist.' }
              ].map((opt) => (
                <div
                  key={opt.label}
                  onClick={() => setConcern(opt.label)}
                  className={`p-4 rounded-2xl border cursor-pointer transition flex items-start gap-3 ${
                    concern === opt.label
                      ? 'bg-sky-500/15 border-sky-500 text-white shadow-md'
                      : 'bg-slate-900/50 border-slate-800 text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center mt-0.5 ${
                    concern === opt.label ? 'border-sky-400 bg-sky-500 text-white' : 'border-slate-600'
                  }`}>
                    {concern === opt.label && <CheckCircle2 className="w-4 h-4" />}
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-0.5">{opt.label}</h4>
                    <p className="text-xs text-slate-400">{opt.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-3 pt-4">
              <button
                onClick={() => setStep(1)}
                className="w-1/3 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-medium text-xs transition"
              >
                Back
              </button>
              <button
                onClick={() => setStep(3)}
                className="w-2/3 py-3 bg-sky-600 hover:bg-sky-500 text-white rounded-xl font-semibold text-xs transition shadow-md shadow-sky-600/30 flex items-center justify-center gap-1.5"
              >
                Continue <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Symptoms Context */}
        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-white mb-1">Lesion History & Characteristics</h2>
              <p className="text-xs text-slate-400">Non-diagnostic contextual information to aid screening insights.</p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">How long has this lesion been present?</label>
                <select
                  value={symptoms.duration}
                  onChange={(e) => setSymptoms({ ...symptoms, duration: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-xl p-3 focus:outline-none focus:border-sky-500"
                >
                  <option value="Less than 1 month">Less than 1 month</option>
                  <option value="1-3 months">1-3 months</option>
                  <option value="3-6 months">3-6 months</option>
                  <option value="More than 6 months">More than 6 months</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {[
                  { key: 'changedRecently', label: 'Has it changed recently?' },
                  { key: 'isItchy', label: 'Is it itchy or irritated?' },
                  { key: 'isPainful', label: 'Is it tender or painful?' },
                  { key: 'hasBled', label: 'Has it bled or oozed?' },
                  { key: 'shapeChanged', label: 'Has its shape or border changed?' },
                  { key: 'colorChanged', label: 'Has its color darkened or varied?' }
                ].map((item) => {
                  const val = (symptoms as any)[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSymptoms({ ...symptoms, [item.key]: !val })}
                      className={`p-3 rounded-xl border text-left text-xs font-medium transition flex items-center justify-between ${
                        val
                          ? 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-mono ${val ? 'bg-sky-500 text-white' : 'bg-slate-800 text-slate-500'}`}>
                        {val ? 'Yes' : 'No'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-3 pt-4">
              <button
                onClick={() => setStep(2)}
                className="w-1/3 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-medium text-xs transition"
              >
                Back
              </button>
              <button
                onClick={() => setStep(4)}
                className="w-2/3 py-3 bg-sky-600 hover:bg-sky-500 text-white rounded-xl font-semibold text-xs transition shadow-md shadow-sky-600/30 flex items-center justify-center gap-1.5"
              >
                Continue <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: Ready for Scanner */}
        {step === 4 && (
          <div className="space-y-6 text-center py-4">
            <div className="w-20 h-20 bg-teal-500/15 text-teal-400 rounded-full flex items-center justify-center mx-auto border border-teal-500/30 pulse-glow">
              <Scan className="w-10 h-10" />
            </div>

            <div>
              <h2 className="text-2xl font-bold text-white mb-2">Ready for Skin Lesion Screening</h2>
              <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                Your onboarding baseline is configured. You can now upload a clear photo of your skin lesion for multi-model AI validation and screening.
              </p>
            </div>

            <div className="bg-slate-900/80 p-4 rounded-2xl border border-slate-800 text-left text-xs text-slate-300 max-w-md mx-auto space-y-2">
              <div className="flex items-center gap-2 text-teal-400 font-semibold">
                <CheckCircle2 className="w-4 h-4" /> Best Image Practices:
              </div>
              <ul className="list-disc list-inside space-y-1 text-slate-400 pl-1">
                <li>Ensure well-lit room or clear natural daylight</li>
                <li>Keep camera 10–15 cm directly above skin spot</li>
                <li>Ensure image is focused and non-blurry</li>
              </ul>
            </div>

            <button
              onClick={onComplete}
              className="w-full max-w-md mx-auto py-4 bg-gradient-to-r from-sky-600 to-teal-500 hover:from-sky-500 hover:to-teal-400 text-white font-bold rounded-2xl shadow-xl shadow-sky-600/30 transition flex items-center justify-center gap-2"
            >
              Open AI Skin Scanner <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        )}

      </div>
    </div>
  );
};
