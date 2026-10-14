import React, { useState, useEffect, useCallback } from 'react';
import { 
  Bot, 
  Sparkles, 
  CheckCircle, 
  XCircle, 
  AlertTriangle, 
  RefreshCw, 
  Smartphone, 
  Layers, 
  Download, 
  ExternalLink, 
  Copy, 
  Check, 
  FileCode, 
  Terminal, 
  ShieldAlert, 
  ShieldCheck, 
  X, 
  Loader2, 
  Radio, 
  Info,
  Globe
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeRaw from 'rehype-raw';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import { collectPWATelemetry, analyzePWAIssueWithAI, PWATelemetry } from '../lib/pwa-diagnostics';
import { triggerDirectInstall, getActivePromptEvent } from '../lib/force-install';

interface PWAAIDebuggerModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAdmin?: boolean;
}

export const PWAAIDebuggerModal: React.FC<PWAAIDebuggerModalProps> = ({ 
  isOpen, 
  onClose, 
  isAdmin = true 
}) => {
  // STRICT ACCESS: Only administrators can access this diagnostic tool
  if (!isAdmin && isOpen) {
    return null;
  }

  const [telemetry, setTelemetry] = useState<PWATelemetry | null>(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<string>('');
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'ai' | 'telemetry' | 'icons' | 'logs'>('ai');

  const addLog = useCallback((msg: string) => {
    const time = new Date().toLocaleTimeString();
    setLogs(prev => [`[${time}] ${msg}`, ...prev.slice(0, 30)]);
  }, []);

  const runTelemetryScan = useCallback(async () => {
    setLoadingTelemetry(true);
    addLog('Canlı PWA telemetri taraması başlatıldı...');
    try {
      const data = await collectPWATelemetry();
      setTelemetry(data);
      addLog(`Telemetri toplandı. Tarayıcı: ${data.deviceInfo.userAgent.substring(0, 40)}...`);
      addLog(`beforeinstallprompt Durumu: ${data.promptState.hasEvent ? 'YAKALANDI' : 'YAKALANAMADI'}`);
      addLog(`Iframe Durumu: ${data.urlInfo.isIframe ? 'EVET (Iframe İçinde)' : 'HAYIR (Top Window)'}`);
      addLog(`Service Worker: ${data.serviceWorker.supported ? (data.serviceWorker.controllerActive ? 'AKTİF DENETLİYOR' : 'Kayıtlı') : 'Desteklenmiyor'}`);
    } catch (err: any) {
      addLog(`Telemetri Hatası: ${err.message}`);
    } finally {
      setLoadingTelemetry(false);
    }
  }, [addLog]);

  const runAiAnalysis = async () => {
    if (!telemetry) {
      await runTelemetryScan();
    }
    setLoadingAi(true);
    setAiError('');
    setActiveTab('ai');
    addLog('Gemini 3 Flash PWA Teşhis Motoru çalıştırılıyor...');

    try {
      const currentTelemetry = telemetry || await collectPWATelemetry();
      const response = await analyzePWAIssueWithAI(currentTelemetry);
      setAiAnalysis(response);
      addLog('Yapay zeka analiz raporu başarıyla tamamlandı.');
    } catch (err: any) {
      setAiError(err.message || 'Yapay zeka analizinde hata oluştu.');
      addLog(`YZ Hatası: ${err.message}`);
    } finally {
      setLoadingAi(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      runTelemetryScan();
    }
  }, [isOpen, runTelemetryScan]);

  const handleTriggerInstall = async () => {
    addLog('Yükleme penceresi doğrudan tetikleniyor (promptEvent.prompt())...');
    const success = await triggerDirectInstall(
      () => addLog('Kullanıcı YÜKLE onayını verdi! WebAPK oluşturma başladı.'),
      () => addLog('Kullanıcı indirme penceresini kapattı/reddetti.'),
      () => addLog('beforeinstallprompt olayı yakalanamadığı için alternatif rehber açıldı.')
    );
    addLog(`Tetikleme sonucu: ${success ? 'Başarılı (Native Prompt Açıldı)' : 'Başarısız (Event hazır değil)'}`);
  };

  const copyTelemetryJSON = () => {
    if (!telemetry) return;
    const payload = {
      telemetry,
      aiAnalysis,
      logs
    };
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    addLog('Teşhis raporu panoya kopyalandı.');
  };

  const openInTopWindow = () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    window.open(url, '_blank');
    addLog('Uygulama iframe dışına yeni sekmede açıldı.');
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-5 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-slate-100">
        
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0 shadow-lg shadow-purple-500/10">
              <Bot className="w-5 h-5 sm:w-6 sm:h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-black tracking-tight text-white flex items-center gap-1.5">
                  PWA İndirme Teşhis Yapay Zekası
                </h3>
                <span className="px-2 py-0.5 text-[9px] font-extrabold uppercase rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  Gemini 3 Flash
                </span>
                <span className="px-2 py-0.5 text-[9px] font-extrabold uppercase rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Yalnızca Yönetici
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Cihaz, tarayıcı, manifest ve prompt kısıtlamalarını gerçek zamanlı teşhis eder
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors"
            title="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="p-3 sm:p-4 bg-slate-950/40 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={runAiAnalysis}
              disabled={loadingAi || loadingTelemetry}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-extrabold text-xs flex items-center gap-2 shadow-lg shadow-purple-600/20 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
            >
              {loadingAi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-purple-200" />}
              <span>{loadingAi ? 'YZ Analiz Ediyor...' : 'Yapay Zekayı Çalıştır'}</span>
            </button>

            <button
              onClick={handleTriggerInstall}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 active:scale-95 transition-all shadow-md shadow-amber-500/20 cursor-pointer"
              title="Doğrudan Chrome prompt() tetiklemesini sına"
            >
              <Download className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Prompt'u Tetikle</span>
            </button>

            <button
              onClick={runTelemetryScan}
              disabled={loadingTelemetry}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              title="Canlı verileri tazele"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTelemetry ? 'animate-spin' : ''}`} />
              <span>Yenile</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {telemetry?.urlInfo.isIframe && (
              <button
                onClick={openInTopWindow}
                className="px-3 py-1.5 rounded-xl bg-blue-600/20 text-blue-300 border border-blue-500/30 hover:bg-blue-600/30 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Google AI Studio iframe'inden çıkıp doğrudan tarayıcı sekmesinde aç"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Yeni Sekmede Aç</span>
              </button>
            )}

            <button
              onClick={copyTelemetryJSON}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Tüm telemetriyi panoya kopyala"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Kopyalandı' : 'Raporu Kopyala'}</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-800 px-4 bg-slate-950/20 gap-2 text-xs font-bold overflow-x-auto">
          <button
            onClick={() => setActiveTab('ai')}
            className={`py-3 px-3 border-b-2 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'ai' 
                ? 'border-purple-500 text-purple-300' 
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Yapay Zeka Teşhis Raporu</span>
            {aiAnalysis && <span className="w-2 h-2 rounded-full bg-purple-500" />}
          </button>

          <button
            onClick={() => setActiveTab('telemetry')}
            className={`py-3 px-3 border-b-2 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'telemetry' 
                ? 'border-purple-500 text-purple-300' 
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            <span>Cihaz & Manifest Matrisi</span>
          </button>

          <button
            onClick={() => setActiveTab('icons')}
            className={`py-3 px-3 border-b-2 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'icons' 
                ? 'border-purple-500 text-purple-300' 
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>İkon Ağ Testleri</span>
          </button>

          <button
            onClick={() => setActiveTab('logs')}
            className={`py-3 px-3 border-b-2 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'logs' 
                ? 'border-purple-500 text-purple-300' 
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="w-4 h-4" />
            <span>Canlı Günlük ({logs.length})</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 text-xs">

          {/* TAB 1: AI ANALYSIS */}
          {activeTab === 'ai' && (
            <div className="space-y-4">
              {/* Iframe Quick Remedy Banner */}
              {telemetry?.urlInfo.isIframe && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-950/60 to-indigo-950/60 border border-blue-500/40 text-blue-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-black text-xs text-blue-300">
                      <Globe className="w-4 h-4 text-blue-400" />
                      <span>ÖNİZLEME (IFRAME) TESPİT EDİLDİ</span>
                    </div>
                    <p className="text-[11px] text-blue-200/80 leading-relaxed max-w-xl">
                      Chrome güvenlik standardı gereği iframe içinde <code>beforeinstallprompt</code> olayını bloke eder. Gerçek WebAPK yükleme penceresini test etmek için uygulamayı bağımsız bir sekmede açmalısınız.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                    <button
                      onClick={openInTopWindow}
                      className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md shadow-blue-600/30 transition-all active:scale-95 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Yeni Sekmede Aç</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Critical Blockers Alert Banner */}
              {telemetry?.detectedBlockers && telemetry.detectedBlockers.length > 0 && (
                <div className="p-4 rounded-2xl bg-amber-950/30 border border-amber-500/40 text-amber-200 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-300 text-xs uppercase tracking-wider">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <span>Algılanan Kritik Kısıtlamalar ({telemetry.detectedBlockers.length})</span>
                  </div>
                  <ul className="space-y-1.5 pl-5 list-disc text-[11px] leading-relaxed">
                    {telemetry.detectedBlockers.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* AI Report Container */}
              {loadingAi ? (
                <div className="p-12 rounded-3xl bg-slate-950/60 border border-purple-500/30 flex flex-col items-center justify-center text-center space-y-4">
                  <div className="relative">
                    <div className="w-16 h-16 rounded-full bg-purple-500/20 border border-purple-500/40 flex items-center justify-center text-purple-400 animate-pulse">
                      <Bot className="w-8 h-8" />
                    </div>
                    <Loader2 className="w-20 h-20 text-purple-500 animate-spin absolute -top-2 -left-2 opacity-50" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-white">Gemini 3 Flash Cihazınızı Teşhis Ediyor...</h4>
                    <p className="text-xs text-slate-400 max-w-md">
                      Tarayıcı motoru, güvenlik bağlamı, manifest ikonları ve beforeinstallprompt olayı karşılaştırılıyor.
                    </p>
                  </div>
                </div>
              ) : aiError ? (
                <div className="p-6 rounded-2xl bg-red-950/30 border border-red-500/40 text-red-200 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-red-400">
                    <XCircle className="w-5 h-5" />
                    <span>Yapay Zeka Analiz Hatası</span>
                  </div>
                  <p className="text-xs leading-relaxed">{aiError}</p>
                  <button
                    onClick={runAiAnalysis}
                    className="mt-2 px-4 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs"
                  >
                    Tekrar Dene
                  </button>
                </div>
              ) : aiAnalysis ? (
                <div className="p-5 sm:p-6 rounded-2xl bg-slate-950/70 border border-purple-500/30 text-slate-200 leading-relaxed shadow-inner">
                  <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-purple-400" />
                      <span className="font-mono text-[10px] uppercase tracking-wider text-purple-300 font-extrabold">
                        UZMAN SİSTEM ANALİZİ RAPORU
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {new Date().toLocaleTimeString()}
                    </span>
                  </div>

                  <div className="prose prose-invert prose-purple max-w-none text-xs space-y-3 leading-relaxed">
                    <ReactMarkdown
                      remarkPlugins={[remarkMath]}
                      rehypePlugins={[rehypeRaw]}
                      components={safeMarkdownComponents}
                    >
                      {aiAnalysis}
                    </ReactMarkdown>
                  </div>
                </div>
              ) : (
                <div className="p-10 rounded-3xl bg-slate-950/40 border border-slate-800 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-purple-500/10 border border-purple-500/20 text-purple-400 mx-auto flex items-center justify-center">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-white">Yapay Zeka Teşhisi Henüz Çalıştırılmadı</h4>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Yukarıdaki <b>"Yapay Zekayı Çalıştır"</b> butonuna basarak bu cihazdaki tüm indirme engellerini Gemini ile analiz ettirebilirsiniz.
                  </p>
                  <button
                    onClick={runAiAnalysis}
                    className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black text-xs inline-flex items-center gap-2 shadow-lg shadow-purple-600/20 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Şimdi Teşhis Et</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: TELEMETRY MATRIX */}
          {activeTab === 'telemetry' && (
            <div className="space-y-4">
              {/* Quick Status Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* Prompt Status */}
                <div className={`p-3.5 rounded-2xl border ${
                  telemetry?.promptState.hasEvent 
                    ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200' 
                    : 'bg-amber-950/20 border-amber-500/30 text-amber-200'
                }`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-[11px] text-slate-100">beforeinstallprompt</span>
                    {telemetry?.promptState.hasEvent ? (
                      <CheckCircle className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                    )}
                  </div>
                  <p className="text-[10px] leading-tight text-slate-300">
                    {telemetry?.promptState.hasEvent ? 'Yakalandı & Tetiklenebilir' : 'Beklemede / Yakalanmadı'}
                  </p>
                </div>

                {/* Iframe Status */}
                <div className={`p-3.5 rounded-2xl border ${
                  !telemetry?.urlInfo.isIframe 
                    ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200' 
                    : 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                }`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-[11px] text-slate-100">Pencere Türü</span>
                    {!telemetry?.urlInfo.isIframe ? (
                      <CheckCircle className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400" />
                    )}
                  </div>
                  <p className="text-[10px] leading-tight text-slate-300">
                    {telemetry?.urlInfo.isIframe ? 'Iframe İçinde (Engel!)' : 'Top Window (Normal)'}
                  </p>
                </div>

                {/* Service Worker */}
                <div className={`p-3.5 rounded-2xl border ${
                  telemetry?.serviceWorker.controllerActive || (telemetry?.serviceWorker.registrationCount || 0) > 0
                    ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200' 
                    : 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                }`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-[11px] text-slate-100">Service Worker</span>
                    {(telemetry?.serviceWorker.registrationCount || 0) > 0 ? (
                      <CheckCircle className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400" />
                    )}
                  </div>
                  <p className="text-[10px] leading-tight text-slate-300">
                    {(telemetry?.serviceWorker.registrationCount || 0) > 0 ? 'Tescilli & Aktif' : 'Aktif Değil'}
                  </p>
                </div>

                {/* Standalone Status */}
                <div className="p-3.5 rounded-2xl bg-slate-950/50 border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-[11px] text-slate-100">Ekran Modu</span>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                      telemetry?.deviceInfo.isStandalone ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                    }`}>
                      {telemetry?.deviceInfo.isStandalone ? 'Uygulama' : 'Sekme'}
                    </span>
                  </div>
                  <p className="text-[10px] leading-tight text-slate-400">
                    {telemetry?.deviceInfo.isStandalone ? 'Zaten Kurulu / PWA Açık' : 'Tarayıcıda Çalışıyor'}
                  </p>
                </div>
              </div>

              {/* Manifest Checklist Matrix */}
              <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-200 flex items-center gap-2 text-xs">
                    <ShieldCheck className="w-4 h-4 text-purple-400" />
                    W3C Manifest Kriterleri Uygunluğu
                  </h4>
                  <span className="text-[10px] font-mono text-slate-400">
                    HTTP {telemetry?.manifest.httpStatus || '---'} ({telemetry?.manifest.contentType || '---'})
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-[11px]">
                  <StatusPill label="name / short_name" ok={!!telemetry?.manifest.checks.hasName} />
                  <StatusPill label="start_url: '/'" ok={!!telemetry?.manifest.checks.hasStartUrl} />
                  <StatusPill label="display: standalone" ok={!!telemetry?.manifest.checks.hasDisplayStandalone} />
                  <StatusPill label="theme_color" ok={!!telemetry?.manifest.checks.hasThemeColor} />
                  <StatusPill label="background_color" ok={!!telemetry?.manifest.checks.hasBackgroundColor} />
                  <StatusPill label="id parametresi" ok={!!telemetry?.manifest.checks.hasId} />
                  <StatusPill label="144x144 PNG İkon" ok={!!telemetry?.manifest.checks.has144Icon} />
                  <StatusPill label="192x192 PNG İkon" ok={!!telemetry?.manifest.checks.has192Icon} />
                  <StatusPill label="512x512 PNG İkon" ok={!!telemetry?.manifest.checks.has512Icon} />
                  <StatusPill label="Maskable İkon" ok={!!telemetry?.manifest.checks.hasMaskableIcon} />
                  <StatusPill label="SVG (Vektörel) İkon" ok={!!telemetry?.manifest.checks.hasSvgIcon} />
                  <StatusPill label="HTTPS / Güvenli Bağlam" ok={!!telemetry?.urlInfo.isSecureContext} />
                </div>
              </div>

              {/* Raw Environment Details */}
              <div className="p-4 rounded-2xl bg-slate-950/40 border border-slate-800 space-y-2 text-[11px]">
                <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                  CİHAZ VE ORTAM BİLGİLERİ
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-300 font-mono text-[10px]">
                  <div><b>Origin:</b> {telemetry?.urlInfo.origin}</div>
                  <div><b>URL Türü:</b> {telemetry?.urlInfo.urlType}</div>
                  <div><b>User-Agent:</b> {telemetry?.deviceInfo.userAgent.substring(0, 50)}...</div>
                  <div><b>Cihaz Tipi:</b> {telemetry?.deviceInfo.isMobile ? 'Mobil / Tablet' : 'Masaüstü'}</div>
                  <div><b>Xiaomi/MIUI:</b> {telemetry?.deviceInfo.browserContext.isXiaomiDevice ? 'Evet' : 'Hayır'}</div>
                  <div><b>iOS/Safari:</b> {telemetry?.deviceInfo.browserContext.isIos ? 'Evet' : 'Hayır'}</div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ICONS NETWORK CHECKS */}
          {activeTab === 'icons' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                Aşağıdaki tüm ikon dosyaları tarayıcınız tarafından doğrudan HTTP isteğiyle test edilmiştir. Chrome WebAPK oluşturabilmek için 200 OK ve geçerli PNG yanıtı arar.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {telemetry?.iconChecks.map((icon, i) => (
                  <div 
                    key={i} 
                    className={`p-3 rounded-xl border flex items-center justify-between ${
                      icon.ok 
                        ? 'bg-emerald-950/20 border-emerald-500/30 text-emerald-200' 
                        : 'bg-rose-950/20 border-rose-500/30 text-rose-200'
                    }`}
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="font-mono text-xs font-bold text-slate-100 truncate">{icon.url}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {icon.contentType} {icon.size ? `• ${(icon.size / 1024).toFixed(1)} KB` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                        icon.ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                      }`}>
                        {icon.status ? `HTTP ${icon.status}` : 'Hata'}
                      </span>
                      {icon.ok ? (
                        <CheckCircle className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: LIVE LOGS */}
          {activeTab === 'logs' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                  CANLI GELİŞTİRİCİ GÜNLÜĞÜ (DEBUG LOGS)
                </span>
                <span className="text-[10px] text-slate-500 font-mono">{logs.length} olay</span>
              </div>
              <div className="font-mono text-[10px] space-y-1 max-h-72 overflow-y-auto text-slate-300 bg-slate-950 p-3 rounded-2xl border border-slate-800">
                {logs.length === 0 ? (
                  <div className="text-slate-500 italic">Henüz günlük kaydı bulunmuyor.</div>
                ) : (
                  logs.map((log, i) => (
                    <div key={i} className="leading-relaxed border-b border-slate-900/50 pb-0.5">{log}</div>
                  ))
                )}
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="p-3.5 sm:p-4 border-t border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <Info className="w-3.5 h-3.5 text-purple-400" />
            <span>Bu teşhis aracı yalnızca yönetici yetkisine sahip kullanıcılar tarafından görüntülenebilir.</span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition-colors cursor-pointer"
          >
            Kapat
          </button>
        </div>

      </div>
    </div>
  );
};

const StatusPill: React.FC<{ label: string; ok: boolean }> = ({ label, ok }) => (
  <div className={`flex items-center justify-between gap-1.5 p-2 rounded-xl border ${
    ok 
      ? 'bg-emerald-950/20 border-emerald-500/20 text-emerald-300' 
      : 'bg-rose-950/20 border-rose-500/20 text-rose-300'
  }`}>
    <span className="truncate text-[10px] font-medium">{label}</span>
    {ok ? (
      <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    ) : (
      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
    )}
  </div>
);

// Backward compatibility export
export const PWADebugModal = PWAAIDebuggerModal;
export default PWAAIDebuggerModal;
