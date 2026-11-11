import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { 
  Camera, 
  Scan, 
  CalendarCheck, 
  ArrowRight,
  Search
} from 'lucide-react';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t } = useTranslation();

  const handleStartScanClick = () => {
    if (user) {
      if (user.role === 'patient') {
        onNavigate('/patient/scan');
      } else if (user.role === 'doctor') {
        onNavigate('/doctor/dashboard');
      } else if (user.role === 'admin') {
        onNavigate('/admin/dashboard');
      }
    } else {
      // Unauthenticated visitor -> route to patient registration to start scanning
      onNavigate('/register/patient');
    }
  };

  const handleFindDoctorClick = () => {
    if (user) {
      onNavigate('/patient/doctors');
    } else {
      onNavigate('/login');
    }
  };

  return (
    <div className="space-y-16 pb-16 pt-8">
      
      {/* Minimal Hero Section */}
      <section className="text-center space-y-6 max-w-3xl mx-auto px-4">
        
        {/* 1-Line Headline */}
        <h1 className="text-4xl sm:text-5xl font-bold text-zinc-50 tracking-tight">
          {t('landing.headline', 'Skin Lesion Screening')}
        </h1>

        {/* 1-Line Subtitle */}
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto leading-relaxed">
          {t('landing.subtitle', 'Upload a skin photo and get an instant benign or cancerous risk check using deep learning.')}
        </p>

        {/* Action Buttons: "Start Free Skin Scan" & "Find a Doctor" */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <button
            onClick={handleStartScanClick}
            className="w-full sm:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs transition shadow-sm flex items-center justify-center gap-2"
          >
            {t('landing.startScanBtn', 'Start Free Skin Scan')} <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleFindDoctorClick}
            className="w-full sm:w-auto px-6 py-3 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 font-medium rounded-xl text-xs transition flex items-center justify-center gap-2"
          >
            <Search className="w-3.5 h-3.5 text-zinc-400" />
            {t('landing.findDoctorBtn', 'Find a Doctor')}
          </button>
        </div>

      </section>

      {/* How it works */}
      <section className="max-w-4xl mx-auto px-4 space-y-6">
        <h2 className="text-xl font-bold text-zinc-100 text-center">
          {t('landing.howItWorksTitle', 'How it works')}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          {/* Step 1 */}
          <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-blue-400">
              <Camera className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-200">
              {t('landing.step1Title', '1. Upload a photo')}
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {t('landing.step1Desc', 'Take or select a clear close-up image of the skin lesion.')}
            </p>
          </div>

          {/* Step 2 */}
          <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-emerald-400">
              <Scan className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-200">
              {t('landing.step2Title', '2. Get your result')}
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {t('landing.step2Desc', 'Instant AI analysis predicts lesion type and malignant risk.')}
            </p>
          </div>

          {/* Step 3 */}
          <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-amber-400">
              <CalendarCheck className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-200">
              {t('landing.step3Title', '3. Book a doctor if needed')}
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {t('landing.step3Desc', 'Connect with certified dermatologists for follow-up care.')}
            </p>
          </div>

        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-zinc-800/60 pt-6 max-w-4xl mx-auto px-4 text-center space-y-3">
        <div className="flex justify-center gap-6 text-xs text-zinc-400">
          <button onClick={() => onNavigate('/')} className="hover:text-zinc-200 transition">Home</button>
          <button onClick={handleStartScanClick} className="hover:text-zinc-200 transition">Scanner</button>
          <button onClick={handleFindDoctorClick} className="hover:text-zinc-200 transition">Find Doctor</button>
          <button onClick={() => onNavigate('/login')} className="hover:text-zinc-200 transition">Sign In</button>
        </div>
        
        {/* Small grey footer line */}
        <p className="text-xs text-zinc-500">
          {t('landing.footerDisclaimer', 'Not a medical diagnosis.')}
        </p>
      </footer>

    </div>
  );
};

export default LandingPage;
