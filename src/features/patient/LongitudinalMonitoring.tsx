import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { MedicalDisclaimer } from '../../components/common/MedicalDisclaimer';
import { fetchUserScans, type PredictResponse } from '../../lib/api';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  Tooltip, 
  ResponsiveContainer, 
  CartesianGrid,
  Legend
} from 'recharts';
import { 
  Clock, 
  Calendar, 
  TrendingUp, 
  Sparkles,
  ChevronRight,
  Scan,
  Inbox,
  ShieldCheck
} from 'lucide-react';

export const LongitudinalMonitoring: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [scans, setScans] = useState<PredictResponse[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let isMounted = true;
    const loadScans = async () => {
      try {
        const userScans = await fetchUserScans(user?.id);
        if (isMounted) {
          setScans(userScans);
        }
      } catch {
        if (isMounted) setScans([]);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadScans();
    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-12 px-4 text-center">
        <div className="text-xs font-mono text-zinc-500">Loading lesion monitoring history...</div>
      </div>
    );
  }

  // If fewer than 2 scans -> empty state
  if (scans.length < 2) {
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 space-y-6">
        <div className="border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-2 text-blue-400 text-xs font-mono tracking-wider uppercase mb-1">
            <Clock className="w-3.5 h-3.5" /> Longitudinal Evolution Tracker
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">Skin Lesion Monitoring</h1>
          <p className="text-xs text-zinc-400">
            Compare lesion probability evolution and risk classification over time.
          </p>
        </div>

        <div className="glass-panel p-12 rounded-3xl border border-zinc-800 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center mx-auto">
            <Inbox className="w-8 h-8 text-blue-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-zinc-100">Run two scans to compare</h2>
            <p className="text-xs text-zinc-400 max-w-md mx-auto mt-1">
              Longitudinal analysis requires at least two separate scan records: a baseline scan and a follow-up check.
              You currently have <strong className="text-zinc-200">{scans.length} {scans.length === 1 ? 'scan' : 'scans'}</strong> recorded.
            </p>
          </div>
          <button
            onClick={() => onNavigate('/patient/scan')}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-medium rounded-xl text-xs transition shadow-sm inline-flex items-center gap-2"
          >
            <Scan className="w-4 h-4" /> Start AI Skin Scan
          </button>
        </div>
      </div>
    );
  }

  // Scans from newest to oldest
  const latestScan = scans[0];
  const baselineScan = scans[scans.length - 1];

  // Chronological data for chart
  const chronologicalScans = [...scans].reverse();
  const chartData = chronologicalScans.map((s, idx) => ({
    scanLabel: `Scan ${idx + 1} (${new Date(s.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })})`,
    date: new Date(s.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' }),
    confidence: Math.round(s.confidence * 1000) / 10,
    flagScore: Math.round(s.flag_score * 1000) / 10,
    topClass: s.top_class,
    risk: s.risk_flag
  }));

  const probDiff = Math.round((latestScan.confidence - baselineScan.confidence) * 1000) / 10;
  const flagDiff = Math.round((latestScan.flag_score - baselineScan.flag_score) * 1000) / 10;

  return (
    <div className="max-w-6xl mx-auto py-6 px-4 space-y-6">
      
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <div className="flex items-center gap-2 text-blue-400 text-xs font-mono tracking-wider uppercase mb-1">
            <Clock className="w-3.5 h-3.5" /> Longitudinal Evolution Tracker
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">Skin Lesion Monitoring</h1>
          <p className="text-xs text-zinc-400">
            Compare your baseline scan and latest follow-up screening from real inference data.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono text-zinc-400 glass-panel px-3 py-1.5 rounded-xl border border-zinc-800">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>{scans.length} Scans in History</span>
        </div>
      </div>

      <MedicalDisclaimer variant="banner" />

      {/* Side-by-Side Real Scan Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Baseline Scan */}
        <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase text-zinc-400">Baseline Scan (First Record)</span>
            <span className="text-xs font-semibold text-zinc-300 font-mono">
              {new Date(baselineScan.created_at).toLocaleDateString()}
            </span>
          </div>
          <div className="aspect-video rounded-2xl overflow-hidden border border-zinc-800 bg-black flex items-center justify-center relative">
            {baselineScan.thumbnail_path ? (
              <img 
                src={`http://localhost:8000/${baselineScan.thumbnail_path}`} 
                alt="Baseline Skin Scan" 
                className="w-full h-full object-cover" 
              />
            ) : (
              <Scan className="w-10 h-10 text-zinc-600" />
            )}
          </div>
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Top Prediction: <strong className="text-zinc-200">{baselineScan.top_class}</strong></span>
              <span className={`px-2.5 py-0.5 rounded-full font-mono text-[10px] border ${
                baselineScan.risk_flag.toLowerCase().includes('review')
                  ? 'bg-red-500/10 text-red-400 border-red-500/20'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              }`}>
                {baselineScan.risk_flag}
              </span>
            </div>
            <div className="text-[11px] font-mono text-zinc-500">
              Confidence: {(baselineScan.confidence * 100).toFixed(1)}% · Malignant Score: {(baselineScan.flag_score * 100).toFixed(1)}%
            </div>
          </div>
        </div>

        {/* Latest Scan */}
        <div className="glass-panel p-6 rounded-3xl border border-blue-500/30 bg-blue-950/10 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase text-blue-400 font-semibold flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" /> Latest Follow-up Scan
            </span>
            <span className="text-xs font-semibold text-blue-300 font-mono">
              {new Date(latestScan.created_at).toLocaleDateString()}
            </span>
          </div>
          <div className="aspect-video rounded-2xl overflow-hidden border border-blue-500/30 bg-black flex items-center justify-center relative">
            {latestScan.thumbnail_path ? (
              <img 
                src={`http://localhost:8000/${latestScan.thumbnail_path}`} 
                alt="Latest Skin Scan" 
                className="w-full h-full object-cover" 
              />
            ) : (
              <Scan className="w-10 h-10 text-zinc-600" />
            )}
          </div>
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Top Prediction: <strong className="text-zinc-100">{latestScan.top_class}</strong></span>
              <span className={`px-2.5 py-0.5 rounded-full font-mono text-[10px] border ${
                latestScan.risk_flag.toLowerCase().includes('review')
                  ? 'bg-red-500/10 text-red-400 border-red-500/20'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              }`}>
                {latestScan.risk_flag}
              </span>
            </div>
            <div className="text-[11px] font-mono text-blue-400">
              Confidence: {(latestScan.confidence * 100).toFixed(1)}% ({probDiff >= 0 ? `+${probDiff}%` : `${probDiff}%`}) · 
              Malignant Score: {(latestScan.flag_score * 100).toFixed(1)}% ({flagDiff >= 0 ? `+${flagDiff}%` : `${flagDiff}%`})
            </div>
          </div>
        </div>

      </div>

      {/* Probability Evolution & Risk Progression Chart */}
      <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-400" /> Probability & Malignant Score Progression (%)
            </h3>
            <p className="text-xs text-zinc-400">
              Evaluates model prediction confidence and malignant-group score over time.
            </p>
          </div>
          <span className="text-xs text-blue-400 font-mono bg-blue-500/10 px-3 py-1 rounded-full border border-blue-500/20">
            {flagDiff >= 0 ? `+${flagDiff}% Malignant Shift` : `${flagDiff}% Malignant Shift`}
          </span>
        </div>

        <div className="h-64 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 30, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis dataKey="date" stroke="#71717a" fontSize={11} />
              <YAxis stroke="#71717a" fontSize={11} domain={[0, 100]} />
              <Tooltip 
                contentStyle={{
                  backgroundColor: '#18181b',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  borderRadius: 8,
                  fontSize: '12px'
                }}
                labelStyle={{ color: '#fafafa', fontWeight: 600, marginBottom: '4px' }}
                itemStyle={{ color: '#fafafa' }}
                cursor={{ stroke: 'rgba(255, 255, 255, 0.2)', strokeWidth: 1 }}
                formatter={(v: any, name: any) => [`${v}%`, name]}
              />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
              <Line 
                type="monotone" 
                dataKey="confidence" 
                name="Top Class Confidence (%)" 
                stroke="#38bdf8" 
                strokeWidth={2.5} 
                dot={{ r: 4, fill: '#38bdf8' }} 
              />
              <Line 
                type="monotone" 
                dataKey="flagScore" 
                name="Malignant Risk Score P(mel+bcc+akiec) (%)" 
                stroke="#f43f5e" 
                strokeWidth={2.5} 
                dot={{ r: 4, fill: '#f43f5e' }} 
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Historical Scan Timeline Log */}
      <div className="glass-panel p-6 rounded-3xl border border-zinc-800 space-y-4">
        <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-blue-400" /> Historical Scan Log
        </h3>

        <div className="space-y-3">
          {scans.map((item) => (
            <div 
              key={item.scan_id} 
              className="bg-zinc-900/60 p-4 rounded-2xl border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-zinc-700 transition"
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl overflow-hidden bg-black shrink-0 border border-zinc-800 flex items-center justify-center">
                  {item.thumbnail_path ? (
                    <img src={`http://localhost:8000/${item.thumbnail_path}`} alt="Scan preview" className="w-full h-full object-cover" />
                  ) : (
                    <Scan className="w-6 h-6 text-zinc-600" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-zinc-100">{item.top_class}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${
                      item.risk_flag.toLowerCase().includes('review') 
                        ? 'bg-red-500/10 text-red-400 border-red-500/20' 
                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                    }`}>
                      {item.risk_flag}
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-400 block mt-0.5 font-mono">
                    Class: {item.top_class_code.toUpperCase()} • Confidence: {(item.confidence * 100).toFixed(1)}% • Malignant Score: {(item.flag_score * 100).toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <span className="text-xs font-mono text-zinc-400">{new Date(item.created_at).toLocaleDateString()}</span>
                <button 
                  onClick={() => onNavigate('/patient/scan')}
                  className="p-2 text-zinc-400 hover:text-blue-400 hover:bg-zinc-800 rounded-lg transition"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

    </div>
  );
};
