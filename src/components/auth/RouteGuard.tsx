import React from 'react';
import { useAuth } from '../../context/AuthContext';
import type { UserRole } from '../../types';
import { ShieldAlert, Clock, LogIn, UserPlus } from 'lucide-react';

interface GuardProps {
  children: React.ReactNode;
}

interface GuardWithNavigateProps {
  children: React.ReactNode;
  onNavigate?: (path: string) => void;
}

export const RequireAuth: React.FC<GuardWithNavigateProps> = ({ children, onNavigate }) => {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <div className="min-h-[60vh] flex items-center justify-center text-xs text-zinc-500 font-mono">Verifying server authentication...</div>;
  }
  if (!user) {
    return <UnauthorizedFallback reason="not_logged_in" onNavigate={onNavigate} />;
  }
  return <>{children}</>;
};

export const RequireRole: React.FC<GuardProps & { allowedRoles: UserRole[]; onNavigate?: (path: string) => void }> = ({ children, allowedRoles, onNavigate }) => {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <div className="min-h-[60vh] flex items-center justify-center text-xs text-zinc-500 font-mono">Verifying server authentication...</div>;
  }

  if (!user) {
    return <UnauthorizedFallback reason="not_logged_in" onNavigate={onNavigate} />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <UnauthorizedFallback reason="role_mismatch" requiredRoles={allowedRoles} onNavigate={onNavigate} />;
  }

  return <>{children}</>;
};

export const RequireVerifiedDoctor: React.FC<GuardWithNavigateProps> = ({ children }) => {
  const { user, doctorProfile, isLoading } = useAuth();
  if (isLoading) {
    return <div className="min-h-[60vh] flex items-center justify-center text-xs text-zinc-500 font-mono">Verifying doctor license status...</div>;
  }

  if (!user) {
    return <UnauthorizedFallback reason="not_logged_in" />;
  }

  if (user.role !== 'doctor') {
    return <UnauthorizedFallback reason="role_mismatch" requiredRoles={['doctor']} />;
  }

  if (doctorProfile?.approval_status === 'pending') {
    return <PendingApprovalScreen />;
  }

  if (doctorProfile?.approval_status === 'rejected') {
    return <PendingApprovalScreen isRejected reason={doctorProfile.rejection_reason} />;
  }

  if (doctorProfile?.approval_status === 'suspended') {
    return <AccountSuspendedScreen />;
  }

  return <>{children}</>;
};

export const RequireAdmin: React.FC<GuardProps> = ({ children }) => {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <div className="min-h-[60vh] flex items-center justify-center text-xs text-zinc-500 font-mono">Verifying administrator privileges...</div>;
  }

  if (!user) {
    return <UnauthorizedFallback reason="not_logged_in" />;
  }

  if (user.role !== 'admin') {
    return <UnauthorizedFallback reason="role_mismatch" requiredRoles={['admin']} />;
  }

  return <>{children}</>;
};


// ─── Fallback Screens ────────────────────────────────────────────────────────

export const UnauthorizedFallback: React.FC<{ reason: 'not_logged_in' | 'role_mismatch'; requiredRoles?: UserRole[]; onNavigate?: (path: string) => void }> = ({ reason, onNavigate }) => {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6 text-center">
      <div className="glass-panel p-8 rounded-2xl max-w-sm w-full border border-zinc-800 shadow-xl space-y-5">
        <div className="w-12 h-12 bg-blue-500/10 text-blue-400 rounded-full flex items-center justify-center mx-auto border border-blue-500/20">
          <LogIn className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-zinc-100 mb-2">
            {reason === 'not_logged_in' ? 'Sign In Required' : 'Role Restricted'}
          </h2>
          <p className="text-zinc-400 text-xs leading-relaxed">
            {reason === 'not_logged_in'
              ? 'Please sign in or create an account to use the AI Skin Scanner and consultation features.'
              : 'Your current account role does not have permission to access this area.'}
          </p>
        </div>

        <div className="space-y-2">
          {reason === 'not_logged_in' ? (
            <>
              <button
                onClick={() => onNavigate ? onNavigate('/register/patient') : (window.location.pathname = '/register/patient')}
                className="inline-flex items-center justify-center gap-2 w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs transition shadow-sm"
              >
                <UserPlus className="w-4 h-4" /> Create Free Patient Account
              </button>
              <button
                onClick={() => onNavigate ? onNavigate('/login') : (window.location.pathname = '/login')}
                className="inline-flex items-center justify-center gap-2 w-full py-2.5 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 font-medium rounded-xl text-xs transition"
              >
                <LogIn className="w-4 h-4" /> Sign In
              </button>
            </>
          ) : (
            <button
              onClick={() => onNavigate ? onNavigate('/login') : (window.location.pathname = '/login')}
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs transition"
            >
              <LogIn className="w-4 h-4" /> Return to Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const PendingApprovalScreen: React.FC<{ isRejected?: boolean; reason?: string }> = ({ isRejected, reason }) => {
  const { doctorProfile, logout } = useAuth();
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6 text-center">
      <div className="glass-panel p-8 rounded-2xl max-w-md w-full border border-zinc-800 shadow-xl space-y-5">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto border ${
          isRejected ? 'bg-red-500/10 text-red-400 border-red-500/20' : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
        }`}>
          <Clock className="w-6 h-6" />
        </div>

        <div>
          <h2 className="text-xl font-bold text-zinc-100 mb-2">
            {isRejected ? 'Application Not Approved' : 'License Under Review'}
          </h2>
          <p className="text-zinc-400 text-xs leading-relaxed max-w-xs mx-auto">
            {isRejected
              ? `Your medical license verification application was not approved. ${reason ? `Reason: "${reason}"` : ''}`
              : 'For patient safety, all doctor licenses are manually verified by platform administrators before clinical access is granted.'}
          </p>
        </div>

        {doctorProfile && (
          <div className="bg-zinc-900/60 p-4 rounded-xl text-left border border-zinc-800 text-xs text-zinc-400 space-y-1.5">
            <div><strong className="text-zinc-200">Doctor:</strong> {doctorProfile.full_name}</div>
            <div><strong className="text-zinc-200">License:</strong> <span className="font-mono text-blue-400">{doctorProfile.license_number}</span></div>
            <div><strong className="text-zinc-200">Status:</strong> <span className={`capitalize font-semibold ${isRejected ? 'text-red-400' : 'text-amber-400'}`}>{doctorProfile.approval_status}</span></div>
          </div>
        )}

        <p className="text-xs text-zinc-500">
          Contact <span className="text-blue-400">admin@dermodetection.ai</span> for expedited review.
        </p>

        <button
          onClick={logout}
          className="text-xs text-zinc-400 hover:text-zinc-200 underline transition"
        >
          Sign out
        </button>
      </div>
    </div>
  );
};

export const AccountSuspendedScreen: React.FC = () => {
  const { logout } = useAuth();
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6 text-center">
      <div className="glass-panel p-8 rounded-2xl max-w-sm w-full border border-red-900/40 shadow-xl space-y-5">
        <div className="w-12 h-12 bg-red-500/10 text-red-400 rounded-full flex items-center justify-center mx-auto border border-red-500/20">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-zinc-100 mb-2">Account Suspended</h2>
          <p className="text-zinc-400 text-xs leading-relaxed">
            This doctor account has been suspended by administration. Contact support for assistance.
          </p>
        </div>
        <button
          onClick={logout}
          className="w-full py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium rounded-xl text-xs transition"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
};
