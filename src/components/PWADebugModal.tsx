import React, { useState, useEffect } from 'react';
import { 
  CheckCircle, 
  XCircle, 
  AlertCircle, 
  RefreshCw, 
  Smartphone, 
  FileCode, 
  Radio, 
  Layers, 
  ShieldCheck, 
  ExternalLink,
  Download,
  Terminal,
  Zap,
  Info,
  X
} from 'lucide-react';
import { getActivePromptEvent, triggerDirectInstall } from '../lib/force-install';

interface PWADebugModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ManifestValidation {
  fetched: boolean;
  status?: number;
  data?: any;
  error?: string;
  checks: {
    hasName: boolean;
    hasShortName: boolean;
    hasStartUrl: boolean;
    hasDisplayStandalone: boolean;
    hasThemeColor: boolean;
    hasBackgroundColor: boolean;
    hasIcons: boolean;
    has192Icon: boolean;
    has512Icon: boolean;
    hasMaskableIcon: boolean;
    hasId: boolean;
  };
}

export const PWADebugModal: React.FC<PWADebugModalProps> = ({ isOpen, onClose }) => {
  const [activePrompt, setActivePrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);
  const [swRegistered, setSwRegistered] = useState<'checking' | 'active' | 'none' | 'error'>('checking');
  const [swDetails, setSwDetails] = useState<string>('');
  const [manifestInfo, setManifestInfo] = useState<ManifestValidation>({
    fetched: false,
    checks: {
      hasName: false,
      hasShortName: false,
      hasStartUrl: false,
      hasDisplayStandalone: false,
      hasThemeColor: false,
      hasBackgroundColor: false,
      hasIcons: false,
      has192Icon: false,
      has512Icon: false,
      hasMaskableIcon: false,
      hasId: false,
    }
  });
  const [loading, setLoading] = useState<boolean>(false);
  const [triggerLog, setTriggerLog] = useState<string[]>([]);

  const addLog = (msg: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setTriggerLog(prev => [`[${timestamp}] ${msg}`, ...prev.slice(0, 15)]);
  };

  const evaluatePWAEnvironment = async () => {
    setLoading(true);
    addLog('PWA Teşhis ve Doğrulama başlatıldı...');

    // 1. Standalone display check
    const standaloneMode = 
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true ||
      document.referrer.includes('android-app://');
    setIsStandalone(standaloneMode);
    addLog(`Ekran Modu: ${standaloneMode ? 'Standalone (Uygulama Modu)' : 'Tarayıcı Sekmesi'}`);

    // 2. Active Prompt Event Check
    const prompt = getActivePromptEvent() || (window as any).deferredPWAInstallPrompt;
    setActivePrompt(prompt);
    if (prompt) {
      addLog(`beforeinstallprompt: YAKALANDI ve tetiklemeye HAZIR!`);
    } else {
      addLog(`beforeinstallprompt: Henüz yakalanmadı (Chrome beklemede veya şartları sınıyor).`);
    }

    // 3. Service Worker Check
    if ('serviceWorker' in navigator) {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        if (registrations.length > 0) {
          const reg = registrations[0];
          const state = reg.active?.state || reg.installing?.state || reg.waiting?.state || 'unknown';
          setSwRegistered('active');
          setSwDetails(`Kayıtlı (Scope: ${reg.scope}, Durum: ${state})`);
          addLog(`Service Worker: AKTİF (Scope: ${reg.scope})`);
        } else {
          setSwRegistered('none');
          setSwDetails('Henüz tescil edilmiş Service Worker bulunamadı.');
          addLog('Service Worker: Bulunamadı');
        }
      } catch (err: any) {
        setSwRegistered('error');
        setSwDetails(`Hata: ${err.message}`);
        addLog(`Service Worker Hatası: ${err.message}`);
      }
    } else {
      setSwRegistered('error');
      setSwDetails('Tarayıcı Service Worker API desteklemiyor.');
      addLog('Tarayıcı Service Worker desteklemiyor.');
    }

    // 4. Manifest Fetch and Content Validation
    try {
      addLog('/manifest.json doğrulanıyor...');
      let res = await fetch('/manifest.json', { cache: 'no-store' });
      if (!res.ok) {
        res = await fetch('/manifest.webmanifest', { cache: 'no-store' });
      }
      const status = res.status;
      if (res.ok) {
        const data = await res.json();
        const icons = Array.isArray(data.icons) ? data.icons : [];
        const has192 = icons.some((i: any) => i.sizes?.includes('192x192') || i.sizes === '192x192');
        const has512 = icons.some((i: any) => i.sizes?.includes('512x512') || i.sizes === '512x512');
        const hasMaskable = icons.some((i: any) => i.purpose?.includes('maskable') || i.purpose === 'maskable');

        setManifestInfo({
          fetched: true,
          status,
          data,
          checks: {
            hasName: !!data.name,
            hasShortName: !!data.short_name,
            hasStartUrl: !!data.start_url,
            hasDisplayStandalone: data.display === 'standalone' || data.display === 'fullscreen',
            hasThemeColor: !!data.theme_color,
            hasBackgroundColor: !!data.background_color,
            hasIcons: icons.length > 0,
            has192Icon: has192,
            has512Icon: has512,
            hasMaskableIcon: hasMaskable,
            hasId: !!data.id,
          }
        });
        addLog(`Manifest: Başarıyla okundu (${icons.length} ikon tanımlı, 192px:${has192 ? 'VAR' : 'YOK'}, 512px:${has512 ? 'VAR' : 'YOK'})`);
      } else {
        setManifestInfo(prev => ({
          ...prev,
          fetched: true,
          status,
          error: `HTTP ${status} hatası döndü.`
        }));
        addLog(`Manifest Hatası: HTTP ${status}`);
      }
    } catch (err: any) {
      setManifestInfo(prev => ({
        ...prev,
        fetched: true,
        error: err.message
      }));
      addLog(`Manifest Okuma Hatası: ${err.message}`);
    }

    setLoading(false);
  };

  useEffect(() => {
    if (isOpen) {
      evaluatePWAEnvironment();
    }
  }, [isOpen]);

  const handleTestInstallClick = async () => {
    addLog('Doğrudan WebAPK Yükleme Penceresi tetikleniyor...');
    const result = await triggerDirectInstall(
      () => addLog('Kullanıcı YÜKLE onayını verdi! WebAPK oluşturma başladı.'),
      () => addLog('Kullanıcı yüklemeyi reddetti/kapattı.'),
      () => addLog('beforeinstallprompt hazır olmadığı için manuel yönlendirme uygulandı.')
    );
    addLog(`Tetikleme sonucu: ${result ? 'Başarılı (Native Prompt Açıldı)' : 'Başarısız (Event yok veya engellendi)'}`);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-slate-100">
        
        {/* Header */}
        <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold tracking-tight text-white">PWA & WebAPK Teşhis ve Doğrulama</h3>
                <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Geliştirici Aracı
                </span>
              </div>
              <p className="text-xs text-slate-400">beforeinstallprompt ve manifest uygunluk denetimi</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1 text-xs">
          
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-slate-950/40 rounded-2xl border border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Ortam URL:</span>
              <code className="px-2 py-1 rounded bg-slate-800 text-amber-300 font-mono text-[11px]">
                {window.location.origin}
              </code>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={evaluatePWAEnvironment}
                disabled={loading}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Yeniden Doğrula
              </button>
              <button
                onClick={handleTestInstallClick}
                className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold flex items-center gap-1.5 transition-all shadow-md shadow-amber-500/20"
              >
                <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                Prompt'u Test Et
              </button>
            </div>
          </div>

          {/* Diagnostic Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            
            {/* 1. Prompt Status */}
            <div className={`p-4 rounded-2xl border ${
              activePrompt 
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200' 
                : 'bg-amber-950/20 border-amber-500/30 text-amber-200'
            }`}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4" />
                  <span className="font-bold text-slate-100">beforeinstallprompt Olayı</span>
                </div>
                {activePrompt ? (
                  <CheckCircle className="w-4 h-4 text-emerald-400" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-400" />
                )}
              </div>
              <p className="text-[11px] leading-relaxed">
                {activePrompt ? (
                  <b className="text-emerald-300">YAKALANDI:</b>
                ) : (
                  <b className="text-amber-300">BEKLEMEDE / YAKALANAMADI:</b>
                )}{' '}
                {activePrompt
                  ? 'Chrome tarayıcısı bu cihazda doğrudan yerel WebAPK kurulumunu destekliyor ve onay penceresini açabilir.'
                  : 'Chrome henüz prompt eventini tetiklemedi. (Önbellekte eski kısayol kalmış olabilir veya Chrome etkileşim bekliyor olabilir).'}
              </p>
            </div>

            {/* 2. Service Worker Status */}
            <div className={`p-4 rounded-2xl border ${
              swRegistered === 'active' 
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200' 
                : 'bg-red-950/20 border-red-500/30 text-red-200'
            }`}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4" />
                  <span className="font-bold text-slate-100">Service Worker (sw.js)</span>
                </div>
                {swRegistered === 'active' ? (
                  <CheckCircle className="w-4 h-4 text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-400" />
                )}
              </div>
              <p className="text-[11px] leading-relaxed">
                {swRegistered === 'active' ? (
                  <span className="text-emerald-300 font-bold">AKTİF: </span>
                ) : (
                  <span className="text-red-300 font-bold">PASİF / HATA: </span>
                )}
                {swDetails}
              </p>
            </div>

            {/* 3. Standalone Mode */}
            <div className="p-4 rounded-2xl bg-slate-950/50 border border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-slate-300" />
                  <span className="font-bold text-slate-100">Çalışma Modu</span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  isStandalone ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-300'
                }`}>
                  {isStandalone ? 'Standalone App' : 'Tarayıcı Sekmesi'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {isStandalone
                  ? 'Uygulama bağımsız WebAPK / PWA modunda çalıştırılıyor.'
                  : 'Uygulama standart bir tarayıcı penceresinde çalıştırılıyor.'}
              </p>
            </div>

            {/* 4. Manifest General Status */}
            <div className="p-4 rounded-2xl bg-slate-950/50 border border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <FileCode className="w-4 h-4 text-slate-300" />
                  <span className="font-bold text-slate-100">Manifest Dosyası</span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  manifestInfo.fetched && !manifestInfo.error
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-red-500/20 text-red-300'
                }`}>
                  {manifestInfo.fetched && !manifestInfo.error ? '200 OK' : 'HATA'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {manifestInfo.fetched && !manifestInfo.error
                  ? `Manifest başarıyla çekildi. (Uygulama: "${manifestInfo.data?.name}")`
                  : manifestInfo.error || 'Manifest yüklenemedi.'}
              </p>
            </div>

          </div>

          {/* Manifest Checklist Matrix */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
            <h4 className="font-bold text-slate-200 flex items-center gap-2 text-xs">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
              Chrome WebAPK Kriterleri Uygunluk Matrisi
            </h4>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
              <CheckItem label="name & short_name" ok={manifestInfo.checks.hasName && manifestInfo.checks.hasShortName} />
              <CheckItem label="start_url" ok={manifestInfo.checks.hasStartUrl} />
              <CheckItem label="display: standalone" ok={manifestInfo.checks.hasDisplayStandalone} />
              <CheckItem label="theme_color (#0b0f19)" ok={manifestInfo.checks.hasThemeColor} />
              <CheckItem label="background_color" ok={manifestInfo.checks.hasBackgroundColor} />
              <CheckItem label="id parametresi" ok={manifestInfo.checks.hasId} />
              <CheckItem label="192x192 PNG İkon" ok={manifestInfo.checks.has192Icon} />
              <CheckItem label="512x512 PNG İkon" ok={manifestInfo.checks.has512Icon} />
              <CheckItem label="Maskable İkon" ok={manifestInfo.checks.hasMaskableIcon} />
            </div>
          </div>

          {/* Live Debug Logs */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                CANLI OLAY GÜNLÜĞÜ (DEBUG LOGS)
              </span>
              <span className="text-[10px] text-slate-500">{triggerLog.length} kayıt</span>
            </div>
            <div className="font-mono text-[10px] space-y-1 max-h-28 overflow-y-auto text-slate-300 bg-slate-900/60 p-2.5 rounded-xl border border-slate-800/80">
              {triggerLog.length === 0 ? (
                <div className="text-slate-500 italic">Henüz olay tetiklenmedi.</div>
              ) : (
                triggerLog.map((log, i) => (
                  <div key={i} className="leading-snug">{log}</div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Info className="w-3.5 h-3.5 text-amber-400" />
            <span>Bu panel sadece yöneticilere özel test amaçlıdır.</span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition-colors"
          >
            Kapat
          </button>
        </div>

      </div>
    </div>
  );
};

const CheckItem: React.FC<{ label: string; ok: boolean }> = ({ label, ok }) => (
  <div className={`flex items-center gap-2 p-2 rounded-xl border ${
    ok 
      ? 'bg-emerald-950/20 border-emerald-500/20 text-emerald-300' 
      : 'bg-rose-950/20 border-rose-500/20 text-rose-300'
  }`}>
    {ok ? (
      <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    ) : (
      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
    )}
    <span className="truncate">{label}</span>
  </div>
);
