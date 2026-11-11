import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/common/Navbar';
import { 
  RequireAuth, 
  RequireRole, 
  RequireVerifiedDoctor, 
  RequireAdmin,
  PendingApprovalScreen,
  AccountSuspendedScreen,
  UnauthorizedFallback
} from './components/auth/RouteGuard';
import { LandingPage } from './features/public/LandingPage';
import { AuthPages } from './features/auth/AuthPages';
import { PatientOnboarding } from './features/onboarding/PatientOnboarding';
import { PatientDashboard } from './features/patient/PatientDashboard';
import { SkinScanner } from './features/patient/SkinScanner';
import { LongitudinalMonitoring } from './features/patient/LongitudinalMonitoring';
import { AiAssistant } from './features/patient/AiAssistant';
import { DietPlan } from './features/patient/DietPlan';
import { DoctorDirectory } from './features/appointments/DoctorDirectory';
import { DoctorDashboard } from './features/doctor/DoctorDashboard';
import { DoctorUpiSetup } from './features/doctor/DoctorUpiSetup';
import { AdminDashboard } from './features/admin/AdminDashboard';
import { DoctorVerificationQueue } from './features/admin/DoctorVerificationQueue';

function MainRouter() {
  const [currentPath, setCurrentPath] = useState<string>(() => window.location.pathname || '/');
  const { doctorProfile, user } = useAuth();

  const handleNavigate = (path: string) => {
    setCurrentPath(path);
    window.history.pushState({}, '', path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Auto-redirect logged-in users away from public landing/auth pages to their role dashboard
  useEffect(() => {
    if (user && (currentPath === '/' || currentPath === '/login' || currentPath === '/register' || currentPath === '/register/patient' || currentPath === '/register/doctor')) {
      if (user.role === 'admin') handleNavigate('/admin/dashboard');
      else if (user.role === 'doctor') handleNavigate('/doctor/dashboard');
      else handleNavigate('/patient/dashboard');
    }
  }, [user, currentPath]);

  const renderContent = () => {
    switch (currentPath) {
      // Public & Auth Routes
      case '/':
        return <LandingPage onNavigate={handleNavigate} />;
      case '/login':
        return <AuthPages mode="login" onNavigate={handleNavigate} />;
      case '/register':
      case '/register/patient':
        return <AuthPages mode="register-patient" onNavigate={handleNavigate} />;
      case '/register/doctor':
        return <AuthPages mode="register-doctor" onNavigate={handleNavigate} />;

      // Status Screens
      case '/pending-approval':
        return <PendingApprovalScreen isRejected={doctorProfile?.approval_status === 'rejected'} reason={doctorProfile?.rejection_reason} />;
      case '/account-suspended':
        return <AccountSuspendedScreen />;
      case '/unauthorized':
        return <UnauthorizedFallback reason="role_mismatch" onNavigate={handleNavigate} />;

      // Patient Protected Routes
      case '/patient/onboarding':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireRole allowedRoles={['patient']} onNavigate={handleNavigate}>
              <PatientOnboarding onComplete={() => handleNavigate('/patient/scan')} />
            </RequireRole>
          </RequireAuth>
        );
      case '/patient/dashboard':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireRole allowedRoles={['patient']} onNavigate={handleNavigate}>
              <PatientDashboard onNavigate={handleNavigate} />
            </RequireRole>
          </RequireAuth>
        );
      case '/patient/scan':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireRole allowedRoles={['patient']} onNavigate={handleNavigate}>
              <SkinScanner onNavigate={handleNavigate} />
            </RequireRole>
          </RequireAuth>
        );
      case '/patient/monitoring':
      case '/patient/history':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireRole allowedRoles={['patient']} onNavigate={handleNavigate}>
              <LongitudinalMonitoring onNavigate={handleNavigate} />
            </RequireRole>
          </RequireAuth>
        );
      case '/patient/doctors':
      case '/patient/appointments':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireRole allowedRoles={['patient']} onNavigate={handleNavigate}>
              <DoctorDirectory onNavigate={handleNavigate} />
            </RequireRole>
          </RequireAuth>
        );
      case '/patient/ai-assistant':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireRole allowedRoles={['patient']} onNavigate={handleNavigate}>
              <AiAssistant onNavigate={handleNavigate} />
            </RequireRole>
          </RequireAuth>
        );
      case '/patient/diet':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireRole allowedRoles={['patient']} onNavigate={handleNavigate}>
              <DietPlan onNavigate={handleNavigate} />
            </RequireRole>
          </RequireAuth>
        );

      // Doctor Protected Routes
      case '/doctor/dashboard':
      case '/doctor/patients':
      case '/doctor/appointments':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireVerifiedDoctor>
              <DoctorDashboard onNavigate={handleNavigate} />
            </RequireVerifiedDoctor>
          </RequireAuth>
        );
      case '/doctor/upi-setup':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireVerifiedDoctor>
              <DoctorUpiSetup onNavigate={handleNavigate} />
            </RequireVerifiedDoctor>
          </RequireAuth>
        );

      // Admin Protected Routes
      case '/admin/dashboard':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireAdmin>
              <AdminDashboard onNavigate={handleNavigate} />
            </RequireAdmin>
          </RequireAuth>
        );
      case '/admin/verify':
        return (
          <RequireAuth onNavigate={handleNavigate}>
            <RequireAdmin>
              <DoctorVerificationQueue onNavigate={handleNavigate} />
            </RequireAdmin>
          </RequireAuth>
        );

      default:
        return <LandingPage onNavigate={handleNavigate} />;
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-blue-500 selection:text-white">
      <Navbar currentPath={currentPath} onNavigate={handleNavigate} />
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
        {renderContent()}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainRouter />
    </AuthProvider>
  );
}
