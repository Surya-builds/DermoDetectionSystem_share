import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from 'react-i18next';
import { 
  Activity, 
  Scan, 
  Users, 
  Bot, 
  LogOut, 
  Globe, 
  ChevronDown,
  User as UserIcon,
  Apple
} from 'lucide-react';

interface NavbarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentPath, onNavigate }) => {
  const { user, logout } = useAuth();
  const { t, i18n } = useTranslation();
  const [langOpen, setLangOpen] = useState(false);

  const changeLanguage = (lang: string) => {
    i18n.changeLanguage(lang);
    setLangOpen(false);
  };

  const handleLogout = () => {
    logout();
    onNavigate('/');
  };

  const navItemClass = (path: string) => `
    flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer
    ${currentPath === path
      ? 'bg-zinc-800 text-zinc-100 border border-zinc-700/60'
      : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/60'}
  `;

  return (
    <header className="sticky top-0 z-50 bg-zinc-950/80 backdrop-blur-2xl border-b border-zinc-800/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14">
          
          {/* Brand Logo */}
          <div 
            onClick={() => onNavigate('/')} 
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-blue-400">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-sm text-zinc-100 tracking-tight">Dermo Detection</span>
            </div>
          </div>

          {/* Navigation Links based on Authenticated Role */}
          <nav className="hidden md:flex items-center gap-1">
            <button onClick={() => onNavigate('/')} className={navItemClass('/')}>
              {t('nav.home')}
            </button>

            {user?.role === 'patient' && (
              <>
                <button onClick={() => onNavigate('/patient/scan')} className={navItemClass('/patient/scan')}>
                  <Scan className="w-3.5 h-3.5 text-blue-400" />
                  {t('nav.scan')}
                </button>
                <button onClick={() => onNavigate('/patient/dashboard')} className={navItemClass('/patient/dashboard')}>
                  {t('nav.dashboard')}
                </button>
                <button onClick={() => onNavigate('/patient/monitoring')} className={navItemClass('/patient/monitoring')}>
                  {t('nav.monitoring')}
                </button>
                <button onClick={() => onNavigate('/patient/doctors')} className={navItemClass('/patient/doctors')}>
                  <Users className="w-3.5 h-3.5" />
                  {t('nav.doctors')}
                </button>
                <button onClick={() => onNavigate('/patient/ai-assistant')} className={navItemClass('/patient/ai-assistant')}>
                  <Bot className="w-3.5 h-3.5 text-blue-400" />
                  {t('nav.aiAssistant')}
                </button>
                <button onClick={() => onNavigate('/patient/diet')} className={navItemClass('/patient/diet')}>
                  <Apple className="w-3.5 h-3.5 text-emerald-400" />
                  {t('nav.diet')}
                </button>
              </>
            )}

            {user?.role === 'doctor' && (
              <>
                <button onClick={() => onNavigate('/doctor/dashboard')} className={navItemClass('/doctor/dashboard')}>
                  Doctor Dashboard
                </button>
                <button onClick={() => onNavigate('/doctor/upi-setup')} className={navItemClass('/doctor/upi-setup')}>
                  UPI Setup
                </button>
              </>
            )}

            {user?.role === 'admin' && (
              <>
                <button onClick={() => onNavigate('/admin/dashboard')} className={navItemClass('/admin/dashboard')}>
                  Admin Dashboard
                </button>
                <button onClick={() => onNavigate('/admin/verify')} className={navItemClass('/admin/verify')}>
                  Doctor Verification
                </button>
              </>
            )}
          </nav>

          {/* Controls: Language, User Profile, Sign In / Register */}
          <div className="flex items-center gap-2.5">
            
            {/* Language Selector */}
            <div className="relative">
              <button 
                onClick={() => setLangOpen(!langOpen)}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 rounded-lg text-xs transition"
              >
                <Globe className="w-3.5 h-3.5 text-zinc-400" />
                <span className="uppercase font-mono text-[11px] font-semibold">{i18n.language}</span>
                <ChevronDown className="w-3 h-3 text-zinc-500" />
              </button>

              {langOpen && (
                <div className="absolute right-0 mt-2 w-36 glass-panel rounded-xl border border-zinc-800 shadow-2xl py-1 z-50">
                  <button 
                    onClick={() => changeLanguage('en')} 
                    className="w-full text-left px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 flex items-center justify-between"
                  >
                    English <span>🇬🇧</span>
                  </button>
                  <button 
                    onClick={() => changeLanguage('hi')} 
                    className="w-full text-left px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 flex items-center justify-between"
                  >
                    हिंदी (Hindi) <span>🇮🇳</span>
                  </button>
                  <button 
                    onClick={() => changeLanguage('kn')} 
                    className="w-full text-left px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 flex items-center justify-between"
                  >
                    ಕನ್ನಡ (Kannada) <span>🇮🇳</span>
                  </button>
                </div>
              )}
            </div>

            {/* Authenticated User Session Info vs Sign In / Sign Up Buttons */}
            {user ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-900 border border-zinc-800 text-zinc-200 rounded-lg text-xs font-mono">
                  <UserIcon className="w-3.5 h-3.5 text-blue-400" />
                  <span className="font-semibold text-zinc-100 max-w-[130px] truncate">{user.full_name || user.email.split('@')[0]}</span>
                  <span className="text-[10px] text-zinc-400 uppercase">({user.role})</span>
                </div>

                <button 
                  onClick={handleLogout}
                  title="Sign Out"
                  className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-zinc-900 rounded-lg transition"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onNavigate('/login')}
                  className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 rounded-lg text-xs font-medium transition"
                >
                  {t('nav.login')}
                </button>
                <button
                  onClick={() => onNavigate('/register/patient')}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium transition shadow-sm"
                >
                  Register
                </button>
              </div>
            )}

          </div>

        </div>
      </div>
    </header>
  );
};
