import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { 
  Activity, 
  AlertCircle
} from 'lucide-react';

interface AuthPageProps {
  mode: 'login' | 'register-patient' | 'register-doctor';
  onNavigate: (path: string) => void;
}

export const AuthPages: React.FC<AuthPageProps> = ({ mode, onNavigate }) => {
  const { login, registerPatient, registerDoctor, isLoading } = useAuth();
  
  // Sign In fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  
  // Doctor Registration fields
  const [docFullName, setDocFullName] = useState('');
  const [docEmail, setDocEmail] = useState('');
  const [docPassword, setDocPassword] = useState('');
  const [docLicense, setDocLicense] = useState('');
  const [docSpec, setDocSpec] = useState('Dermatology');
  const [docQual] = useState('MD Dermatology');
  const [docExp, setDocExp] = useState(5);
  const [docPhone] = useState('');

  // Patient Registration fields
  const [patFullName, setPatFullName] = useState('');
  const [patEmail, setPatEmail] = useState('');
  const [patPassword, setPatPassword] = useState('');
  const [patPhone, setPatPhone] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email || !password) {
      setErrorMsg('Please enter both email and password.');
      return;
    }

    const res = await login(email, password);
    if (res.success && res.user) {
      if (res.user.role === 'admin') {
        onNavigate('/admin/dashboard');
      } else if (res.user.role === 'doctor') {
        onNavigate('/doctor/dashboard');
      } else {
        onNavigate('/patient/dashboard');
      }
    } else {
      setErrorMsg(res.error || 'Invalid email or password.');
    }
  };

  const handleRegisterPatientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!patEmail || !patFullName || !patPassword) {
      setErrorMsg('Please fill in all required fields.');
      return;
    }
    try {
      await registerPatient({ 
        email: patEmail, 
        password: patPassword, 
        fullName: patFullName, 
        phone: patPhone 
      });
      onNavigate('/patient/dashboard');
    } catch (err: any) {
      setErrorMsg(err.message || 'Registration failed.');
    }
  };

  const handleRegisterDoctorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!docEmail || !docLicense || !docFullName || !docPassword) {
      setErrorMsg('Please fill in all required doctor application fields.');
      return;
    }
    
    try {
      await registerDoctor({
        email: docEmail,
        password: docPassword,
        fullName: docFullName,
        licenseNumber: docLicense,
        specialization: docSpec,
        qualification: docQual,
        experience: docExp,
        phone: docPhone
      });
      onNavigate('/pending-approval');
    } catch (err: any) {
      setErrorMsg(err.message || 'Doctor application submission failed.');
    }
  };


  return (
    <div className="max-w-md mx-auto py-10 px-4">
      <div className="glass-panel p-8 rounded-2xl border border-zinc-800 shadow-xl space-y-6">
        
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-blue-400 mx-auto">
            <Activity className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-zinc-100 tracking-tight">
            {mode === 'login' && 'Sign In'}
            {mode === 'register-patient' && 'Patient Registration'}
            {mode === 'register-doctor' && 'Doctor Application'}
          </h2>
        </div>

        {/* Mode Selector Tabs */}
        <div className="grid grid-cols-3 gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800 text-xs font-medium">
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className={`py-1.5 rounded-lg transition ${mode === 'login' ? 'bg-zinc-800 text-zinc-100 font-semibold' : 'text-zinc-400 hover:text-zinc-200'}`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/register/patient')}
            className={`py-1.5 rounded-lg transition ${mode === 'register-patient' ? 'bg-zinc-800 text-zinc-100 font-semibold' : 'text-zinc-400 hover:text-zinc-200'}`}
          >
            Patient Sign Up
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/register/doctor')}
            className={`py-1.5 rounded-lg transition ${mode === 'register-doctor' ? 'bg-zinc-800 text-zinc-100 font-semibold' : 'text-zinc-400 hover:text-zinc-200'}`}
          >
            Doctor Sign Up
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* LOGIN FORM */}
        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@example.com"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-3 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-3 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs uppercase tracking-wider transition shadow-sm"
            >
              Sign In
            </button>
          </form>
        )}

        {/* PATIENT REGISTER FORM */}
        {mode === 'register-patient' && (
          <form onSubmit={handleRegisterPatientSubmit} className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={patFullName}
                onChange={(e) => setPatFullName(e.target.value)}
                placeholder="Sarah Jenkins"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={patEmail}
                onChange={(e) => setPatEmail(e.target.value)}
                placeholder="sarah@example.com"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Password</label>
              <input
                type="password"
                required
                value={patPassword}
                onChange={(e) => setPatPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Phone Number</label>
              <input
                type="tel"
                value={patPhone}
                onChange={(e) => setPatPhone(e.target.value)}
                placeholder="+1 (555) 019-2831"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs uppercase tracking-wider transition shadow-sm"
            >
              Create Patient Account
            </button>
          </form>
        )}

        {/* DOCTOR REGISTER FORM */}
        {mode === 'register-doctor' && (
          <form onSubmit={handleRegisterDoctorSubmit} className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Full Doctor Name</label>
              <input
                type="text"
                required
                value={docFullName}
                onChange={(e) => setDocFullName(e.target.value)}
                placeholder="Dr. Vikram Seth"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Professional Email</label>
              <input
                type="email"
                required
                value={docEmail}
                onChange={(e) => setDocEmail(e.target.value)}
                placeholder="dr.vikram@hospital.org"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Password</label>
              <input
                type="password"
                required
                value={docPassword}
                onChange={(e) => setDocPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Medical License Registration No.</label>
              <input
                type="text"
                required
                value={docLicense}
                onChange={(e) => setDocLicense(e.target.value)}
                placeholder="MCI-998231-DERM"
                className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Specialization</label>
                <input
                  type="text"
                  required
                  value={docSpec}
                  onChange={(e) => setDocSpec(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-300 mb-1">Years Experience</label>
                <input
                  type="number"
                  required
                  value={docExp}
                  onChange={(e) => setDocExp(Number(e.target.value))}
                  className="w-full bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl p-2.5 font-mono"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 text-[11px]">
              <strong className="block mb-0.5 text-zinc-200">Admin Review Notice:</strong>
              Submitted applications appear in the Admin Verification Queue.
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs uppercase tracking-wider transition shadow-sm"
            >
              Submit Doctor Application
            </button>
          </form>
        )}

      </div>
    </div>
  );
};
