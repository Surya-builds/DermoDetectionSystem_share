import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Users, 
  Scan, 
  Activity, 
  UserCheck, 
  Lock,
  RefreshCw
} from 'lucide-react';
import { 
  fetchAdminStats, 
  fetchAdminAuditLogs, 
  type PlatformStatsResponse, 
  type AuditLogResponse 
} from '../../lib/api';

export const AdminDashboard: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const [stats, setStats] = useState<PlatformStatsResponse | null>(null);
  const [logs, setLogs] = useState<AuditLogResponse[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsData, logsData] = await Promise.all([
        fetchAdminStats(),
        fetchAdminAuditLogs(50),
      ]);
      setStats(statsData);
      setLogs(logsData);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch admin data from server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <div className="flex items-center gap-2 text-indigo-400 text-xs font-mono tracking-wider uppercase mb-1">
            <ShieldCheck className="w-3.5 h-3.5" /> System Oversight & Compliance
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">Admin Overview Dashboard</h1>
          <p className="text-xs text-zinc-400">Real platform analytics, doctor verification queues, and immutable security audit logs from SQLite.</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            title="Refresh Server Metrics"
            className="p-2.5 bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 rounded-xl transition"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => onNavigate('/admin/verify')}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition shadow-md shadow-indigo-600/30"
          >
            <UserCheck className="w-4 h-4" /> Open Verification Queue
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-mono">
          {error}
        </div>
      )}

      {/* Real Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-5 rounded-2xl border border-zinc-800 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center border border-blue-500/20">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-mono uppercase text-zinc-400">Registered Patients</span>
            <span className="text-2xl font-bold text-zinc-100 block">
              {stats ? stats.registered_patients : '...'}
            </span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-zinc-800 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/20">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-mono uppercase text-zinc-400">Verified Doctors</span>
            <span className="text-2xl font-bold text-zinc-100 block">
              {stats ? stats.verified_doctors : '...'}
            </span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-zinc-800 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-teal-500/10 text-teal-400 flex items-center justify-center border border-teal-500/20">
            <Scan className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-mono uppercase text-zinc-400">Total AI Scans</span>
            <span className="text-2xl font-bold text-zinc-100 block">
              {stats ? stats.total_scans : '...'}
            </span>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-zinc-800 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-mono uppercase text-zinc-400">Pending Doctor Approvals</span>
            <span className="text-2xl font-bold text-amber-400 block font-mono">
              {stats ? stats.pending_doctor_verifications : '...'}
            </span>
          </div>
        </div>
      </div>

      {/* Real Audit Log Table */}
      <div className="glass-panel p-6 rounded-2xl border border-zinc-800 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
            <Lock className="w-5 h-5 text-indigo-400" /> Platform Audit Trail Log (`audit_logs`)
          </h3>
          <span className="text-xs text-zinc-400 font-mono">
            {logs.length} Immutable Events Recorded
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-zinc-300">
            <thead className="bg-zinc-900/80 text-zinc-400 uppercase font-mono text-[10px] border-b border-zinc-800">
              <tr>
                <th className="p-3">Actor / Email</th>
                <th className="p-3">Action Type</th>
                <th className="p-3">Target Entity</th>
                <th className="p-3">Action Details</th>
                <th className="p-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-zinc-500 text-xs">
                    {loading ? 'Loading system audit logs...' : 'No audit log entries recorded yet.'}
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-zinc-900/40 transition font-mono">
                    <td className="p-3 text-blue-400 font-semibold">{log.actor_email || log.actor_id || 'system'}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px]">
                        {log.action}
                      </span>
                    </td>
                    <td className="p-3 text-zinc-400">{log.target_type} ({log.target_id.slice(0, 10)})</td>
                    <td className="p-3 text-zinc-300 text-[11px] font-sans max-w-xs truncate">{log.details || '-'}</td>
                    <td className="p-3 text-zinc-500">{new Date(log.created_at).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};
