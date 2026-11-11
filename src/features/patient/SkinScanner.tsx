import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { validateSkinImage } from '../../lib/ml-engine';
import { predictImage, fetchHealth } from '../../lib/api';
import type { PredictResponse } from '../../lib/api';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  Legend
} from 'recharts';
import {
  Upload,
  Scan,
  ShieldAlert,
  Activity,
  RotateCcw,
  WifiOff,
  CheckCircle2,
  AlertOctagon,
  AlertTriangle,
  BookmarkPlus,
  Globe
} from 'lucide-react';

// Short taxonomy metadata for the 7 HAM10000 classes
const CLASS_SHORT_INFO: Record<string, { 
  code: string; 
  short: string; 
  name: string; 
  color: string;
  category: 'non-cancerous' | 'cancerous' | 'pre-cancerous';
}> = {
  nv:    { code: 'nv',    short: 'NV',    name: 'Melanocytic Nevi',       color: '#3b82f6', category: 'non-cancerous' },
  bkl:   { code: 'bkl',   short: 'BKL',   name: 'Benign Keratosis',       color: '#10b981', category: 'non-cancerous' },
  mel:   { code: 'mel',   short: 'MEL',   name: 'Melanoma',               color: '#ef4444', category: 'cancerous' },
  df:    { code: 'df',    short: 'DF',    name: 'Dermatofibroma',          color: '#06b6d4', category: 'non-cancerous' },
  akiec: { code: 'akiec', short: 'AKIEC', name: 'Actinic Keratosis',      color: '#f59e0b', category: 'pre-cancerous' },
  bcc:   { code: 'bcc',   short: 'BCC',   name: 'Basal Cell Carcinoma',   color: '#dc2626', category: 'cancerous' },
  vasc:  { code: 'vasc',  short: 'VASC',  name: 'Vascular Lesion',        color: '#8b5cf6', category: 'non-cancerous' },
};

const ORDERED_CODES = ['nv', 'bkl', 'mel', 'df', 'akiec', 'bcc', 'vasc'];

interface SkinScannerProps {
  onNavigate: (path: string) => void;
}

export const SkinScanner: React.FC<SkinScannerProps> = ({ onNavigate }) => {
  const { t, i18n } = useTranslation();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [result, setResult] = useState<PredictResponse | null>(null);
  const [rejectionError, setRejectionError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  // Check backend liveness on mount
  useEffect(() => {
    fetchHealth().then((h: { status?: string } | null) => setBackendOnline(h?.status === 'ok'));
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setPreviewUrl(URL.createObjectURL(file));
      setResult(null);
      setRejectionError(null);
      setApiError(null);
    }
  };

  const handleStartScan = async () => {
    if (!selectedFile) return;

    setIsScanning(true);
    setRejectionError(null);
    setApiError(null);

    // 1. Client-side skin gate pre-check
    const val = await validateSkinImage(selectedFile);
    if (!val.isValidSkin || !val.isQualityAcceptable) {
      setIsScanning(false);
      setRejectionError(val.rejectionReason || 'Image validation failed.');
      return;
    }

    // 2. Real backend inference
    try {
      const prediction = await predictImage(selectedFile);
      setResult(prediction);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Analysis service unavailable.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleReset = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setResult(null);
    setRejectionError(null);
    setApiError(null);
    setIsScanning(false);
  };

  // Derive malignant score directly from real /predict response: P(mel) + P(bcc) + P(akiec)
  const malignantScore = result
    ? (typeof result.flag_score === 'number'
        ? result.flag_score
        : ((result.probabilities?.mel ?? 0) + (result.probabilities?.bcc ?? 0) + (result.probabilities?.akiec ?? 0)))
    : 0;

  // 3-state verdict based on malignant_score:
  // - malignant_score < 0.30: "Benign (Non-cancerous)" in green
  // - 0.30 <= malignant_score < 0.50: "Suspicious (Possibly cancerous)" in amber with subtext
  // - malignant_score >= 0.50: "Malignant (Cancerous)" in red
  const isSuspicious = malignantScore >= 0.30 && malignantScore < 0.50;
  const isMalignant = malignantScore >= 0.50;

  // Percentages for the two comparison bars
  const malignantPct = parseFloat((malignantScore * 100).toFixed(1));
  const benignPct = parseFloat((Math.max(0, 100 - malignantPct)).toFixed(1));

  // Determine cancer wording tag for detected type:
  // - nv, bkl, df, vasc -> "(Non-cancerous)"
  // - mel, bcc -> "(Cancerous)"
  // - akiec -> "(Pre-cancerous)"
  const topCode = (result?.top_class_code || '').toLowerCase();
  const classMeta = CLASS_SHORT_INFO[topCode];

  let cancerTag = t('scanner.nonCancerous');
  let cancerColor = 'text-emerald-400';

  if (topCode === 'mel' || topCode === 'bcc' || classMeta?.category === 'cancerous') {
    cancerTag = t('scanner.cancerous');
    cancerColor = 'text-red-400';
  } else if (topCode === 'akiec' || classMeta?.category === 'pre-cancerous') {
    cancerTag = t('scanner.preCancerous');
    cancerColor = 'text-amber-400';
  } else {
    cancerTag = t('scanner.nonCancerous');
    cancerColor = 'text-emerald-400';
  }

  // Base name: clean off any old "(Benign)", "(Malignant)", "(Pre-malignant)" labels from the server string
  const cleanBaseName = (result?.top_class || '')
    .replace(/\s*\((Benign|Malignant|Pre-malignant|Pre-cancerous|Cancerous|Non-cancerous)\)/gi, '')
    .trim() || classMeta?.name || 'Unknown';

  // 7-class probability bar chart data with short codes (NV, BKL, MEL, etc.)
  const classChartData = result
    ? ORDERED_CODES.map(code => {
        const info = CLASS_SHORT_INFO[code];
        const prob = result.probabilities[code] ?? 0;
        return {
          code: info.short,
          fullName: info.name,
          pct: parseFloat((prob * 100).toFixed(1)),
          color: info.color,
        };
      })
    : [];

  // Grouped comparison data for any models returned in the API field `models`
  const modelComparisonData = result?.models && result.models.length > 0
    ? result.models.map(m => ({
        name: m.name,
        benign: typeof m.benign === 'number' ? (m.benign > 1 ? m.benign : m.benign * 100) : 0,
        malignant: typeof m.malignant === 'number' ? (m.malignant > 1 ? m.malignant : m.malignant * 100) : 0,
      }))
    : [];

  return (
    <div className="max-w-4xl mx-auto py-6 px-4 space-y-6">

      {/* Header */}
      <div className="border-b border-zinc-800/80 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-100 tracking-tight">{t('scanner.title')}</h1>
          <p className="text-xs text-zinc-400 mt-1">{t('scanner.subtitle')}</p>
        </div>

        {/* Language selector toggle */}
        <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 p-1 rounded-xl text-xs self-start sm:self-auto">
          <Globe className="w-3.5 h-3.5 text-zinc-400 ml-1 mr-0.5" />
          {(['en', 'hi', 'kn'] as const).map(lang => (
            <button
              key={lang}
              onClick={() => i18n.changeLanguage(lang)}
              className={`px-2.5 py-1 rounded-lg font-mono font-semibold uppercase transition ${
                i18n.language.startsWith(lang) ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {lang}
            </button>
          ))}
        </div>
      </div>

      {/* Backend offline alert */}
      {backendOnline === false && (
        <div className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
          <WifiOff className="w-4 h-4 flex-shrink-0" />
          <span>{t('scanner.analysisUnavailable')}</span>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">

        {/* Left Column: Image Input */}
        <div className="md:col-span-5 space-y-4">
          <div className="glass-panel p-5 rounded-2xl border border-zinc-800/80 space-y-4">
            <div className="flex items-center justify-between text-xs font-semibold text-zinc-300 font-mono uppercase">
              <span>{t('scanner.imageInput')}</span>
              {selectedFile && (
                <button onClick={handleReset} className="text-zinc-400 hover:text-white flex items-center gap-1 font-sans text-xs">
                  <RotateCcw className="w-3 h-3" /> {t('scanner.clear')}
                </button>
              )}
            </div>

            {!previewUrl ? (
              <label className="border border-dashed border-zinc-800 hover:border-zinc-600 bg-zinc-900/40 hover:bg-zinc-900/80 rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer transition text-center min-h-[220px]">
                <div className="w-10 h-10 rounded-xl bg-zinc-900 text-zinc-400 flex items-center justify-center mb-2 border border-zinc-800">
                  <Upload className="w-5 h-5 text-blue-400" />
                </div>
                <span className="text-xs font-semibold text-zinc-200">{t('scanner.uploadPrompt')}</span>
                <span className="text-[11px] text-zinc-500 mt-0.5">{t('scanner.supportedFormats')}</span>
                <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
              </label>
            ) : (
              <div className="relative rounded-xl overflow-hidden border border-zinc-800 bg-black aspect-square flex items-center justify-center">
                <img src={previewUrl} alt="Skin Lesion" className="w-full h-full object-cover" />
                {isScanning && (
                  <div className="absolute inset-0 bg-blue-950/30 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2">
                    <Activity className="w-6 h-6 text-blue-400 animate-spin" />
                    <span className="text-xs text-blue-200 font-mono">{t('scanner.analyzing')}</span>
                  </div>
                )}
              </div>
            )}

            {/* Scan Button */}
            {previewUrl && !result && (
              <button
                onClick={handleStartScan}
                disabled={isScanning || backendOnline === false}
                className={`w-full py-3 rounded-xl font-medium text-xs uppercase tracking-wider transition flex items-center justify-center gap-2 ${
                  isScanning || backendOnline === false
                    ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                }`}
              >
                {isScanning ? (
                  <><Activity className="w-4 h-4 animate-spin" /> {t('scanner.analyzing')}</>
                ) : (
                  <><Scan className="w-4 h-4" /> {t('scanner.scanLesion')}</>
                )}
              </button>
            )}

            {/* Non-skin validation rejection */}
            {rejectionError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-red-400">
                  <ShieldAlert className="w-4 h-4" /> {t('scanner.imageValidationError')}
                </div>
                <p>{rejectionError}</p>
              </div>
            )}

            {/* Backend API error */}
            {apiError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-red-400">
                  <WifiOff className="w-4 h-4" /> {t('scanner.serviceError')}
                </div>
                <p>{apiError}</p>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Result Layout */}
        <div className="md:col-span-7 space-y-4">
          {!result ? (
            <div className="glass-panel p-10 rounded-2xl border border-zinc-800/60 text-center text-zinc-500 min-h-[300px] flex flex-col items-center justify-center space-y-2">
              <div className="w-12 h-12 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-600">
                <Scan className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold text-zinc-300">{t('scanner.awaitingImage')}</h3>
              <p className="text-xs max-w-xs">{t('scanner.awaitingDesc')}</p>
            </div>
          ) : (
            <div className="glass-panel p-6 rounded-2xl border border-zinc-800/80 space-y-5">

              {/* 1. Big Verdict at Top (3 States with cancer wording & corner malignant score) */}
              <div className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isMalignant
                  ? 'bg-red-500/10 border-red-500/30'
                  : isSuspicious
                  ? 'bg-amber-500/10 border-amber-500/30'
                  : 'bg-emerald-500/10 border-emerald-500/30'
              }`}>
                <div>
                  <span className="text-[10px] uppercase font-mono tracking-wider block text-zinc-400">
                    {t('scanner.aiVerdict')}
                  </span>
                  <div className={`text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2 mt-0.5 ${
                    isMalignant ? 'text-red-400' : isSuspicious ? 'text-amber-400' : 'text-emerald-400'
                  }`}>
                    {isMalignant ? (
                      <><AlertOctagon className="w-7 h-7 sm:w-8 sm:h-8 flex-shrink-0" /> {t('scanner.malignantHeadline')}</>
                    ) : isSuspicious ? (
                      <><AlertTriangle className="w-7 h-7 sm:w-8 sm:h-8 flex-shrink-0" /> {t('scanner.suspiciousHeadline')}</>
                    ) : (
                      <><CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8 flex-shrink-0" /> {t('scanner.benignHeadline')}</>
                    )}
                  </div>

                  {/* Small line for suspicious cutoff range (0.30 <= score < 0.50) */}
                  {isSuspicious && (
                    <p className="text-xs text-amber-300/90 font-medium mt-1">
                      {t('scanner.suspiciousSubtext')}
                    </p>
                  )}
                </div>

                {/* Corner Label: real malignant score (e.g. "Malignant score 32.4%") */}
                <div className="text-left sm:text-right font-mono flex-shrink-0">
                  <span className="text-xs sm:text-sm font-semibold text-zinc-300">
                    {t('scanner.malignantScoreLabel')} {malignantPct}%
                  </span>
                </div>
              </div>

              {/* 2. Two Large Percentage Bars (Benign xx% & Malignant xx%) */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="font-bold text-emerald-400">{t('scanner.benign')}</span>
                    <span className="font-bold text-emerald-400">{benignPct}%</span>
                  </div>
                  <div className="w-full h-3 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                      style={{ width: `${benignPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="font-bold text-red-400">{t('scanner.malignant')}</span>
                    <span className="font-bold text-red-400">{malignantPct}%</span>
                  </div>
                  <div className="w-full h-3 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800">
                    <div
                      className="h-full bg-red-500 rounded-full transition-all duration-500"
                      style={{ width: `${malignantPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* 3. Detected Type (One line with base name, cancer wording in brackets & confidence) */}
              <div className="bg-zinc-900/60 p-3 rounded-xl border border-zinc-800/60 text-xs">
                <span className="text-zinc-500 font-mono uppercase text-[10px] block">
                  {t('scanner.detectedType')}:
                </span>
                <div className="flex flex-wrap items-baseline gap-1.5 mt-0.5">
                  <span className="font-bold text-zinc-200 text-sm">
                    {cleanBaseName}
                  </span>
                  <span className={`font-semibold text-xs ${cancerColor}`}>
                    {cancerTag}
                  </span>
                  <span className="text-blue-400 font-mono font-semibold text-xs ml-1">
                    ({(result.confidence * 100).toFixed(1)}% {t('scanner.confidence')})
                  </span>
                </div>
              </div>

              {/* 4. Bar Chart of the 7 Class Probabilities (Short codes on x-axis + Legend) */}
              <div className="space-y-2 pt-1 border-t border-zinc-800/80">
                <h4 className="text-xs font-semibold text-zinc-300 font-mono uppercase">
                  {t('scanner.classDistribution')}
                </h4>
                <div className="h-40 w-full bg-zinc-900/30 p-2 rounded-xl border border-zinc-800/60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={classChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <XAxis
                        dataKey="code"
                        stroke="#71717a"
                        fontSize={11}
                        tickLine={false}
                        interval={0}
                        tick={{ fill: '#a1a1aa', fontWeight: 600 }}
                      />
                      <YAxis stroke="#52525b" fontSize={9} domain={[0, 100]} unit="%" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181b',
                          border: '1px solid rgba(255, 255, 255, 0.15)',
                          borderRadius: 8,
                          fontSize: '12px'
                        }}
                        labelStyle={{ color: '#fafafa', fontWeight: 600, marginBottom: '4px' }}
                        itemStyle={{ color: '#fafafa' }}
                        cursor={{ fill: 'rgba(255, 255, 255, 0.06)' }}
                        formatter={(val: any, _name: any, item: any) => [
                          `${Number(val || 0).toFixed(1)}%`,
                          item.payload.fullName
                        ]}
                      />
                      <Bar dataKey="pct" radius={[4, 4, 0, 0]}>
                        {classChartData.map(entry => (
                          <Cell key={entry.code} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Compact Legend for short codes */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 text-[10px] font-mono text-zinc-400">
                  {ORDERED_CODES.map(code => {
                    const info = CLASS_SHORT_INFO[code];
                    return (
                      <div key={code} className="flex items-center gap-1.5 truncate">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: info.color }} />
                        <span className="font-bold text-zinc-300">{info.short}:</span>
                        <span className="truncate text-zinc-400">{info.name}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 5. Model Comparison Chart (Grouped bars from API field `models`) */}
              {modelComparisonData.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-zinc-800/80">
                  <h4 className="text-xs font-semibold text-zinc-300 font-mono uppercase">
                    {t('scanner.modelComparison')}
                  </h4>
                  <div className="h-40 w-full bg-zinc-900/30 p-2 rounded-xl border border-zinc-800/60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={modelComparisonData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <XAxis
                          dataKey="name"
                          stroke="#71717a"
                          fontSize={11}
                          tickLine={false}
                          tick={{ fill: '#d4d4d8' }}
                        />
                        <YAxis stroke="#52525b" fontSize={9} domain={[0, 100]} unit="%" />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#18181b',
                            border: '1px solid rgba(255, 255, 255, 0.15)',
                            borderRadius: 8,
                            fontSize: '12px'
                          }}
                          labelStyle={{ color: '#fafafa', fontWeight: 600, marginBottom: '4px' }}
                          itemStyle={{ color: '#fafafa' }}
                          cursor={{ fill: 'rgba(255, 255, 255, 0.06)' }}
                          formatter={(v: any) => [`${Number(v || 0).toFixed(1)}%`]}
                        />
                        <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '4px' }} />
                        <Bar dataKey="benign" name={`${t('scanner.benign')} %`} fill="#10b981" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="malignant" name={`${t('scanner.malignant')} %`} fill="#ef4444" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Save Log Action */}
              <div className="pt-2">
                <button
                  onClick={() => onNavigate('/patient/monitoring')}
                  className="w-full py-2.5 px-4 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition border border-zinc-700/60"
                >
                  <BookmarkPlus className="w-4 h-4 text-emerald-400" /> {t('scanner.saveLog')}
                </button>
              </div>

            </div>
          )}
        </div>

      </div>

      {/* Disclaimer notice — single small grey line at bottom */}
      <p className="text-center text-xs text-zinc-500 pt-4">
        {t('scanner.footerNotice')}
      </p>

    </div>
  );
};
