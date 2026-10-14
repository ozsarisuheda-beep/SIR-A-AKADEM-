import React, { useState, useEffect, useCallback } from 'react';
import { Download, X, Sparkles, Smartphone, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { triggerDirectInstall, getActivePromptEvent, getBrowserContext } from '../lib/force-install';

interface FloatingInstallPromptProps {
  onInstalled?: () => void;
}

export const FloatingInstallPrompt: React.FC<FloatingInstallPromptProps> = ({ onInstalled }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [isInstalling, setIsInstalling] = useState<boolean>(false);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);
  const [isDismissed, setIsDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('sirca_pwa_floating_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  const context = typeof window !== 'undefined' ? getBrowserContext() : { isIos: false, isIosChrome: false };

  const checkAndSetPrompt = useCallback((prompt: any) => {
    if (!prompt) return;
    setDeferredPrompt(prompt);
    if (!isDismissed && !isStandalone) {
      setIsVisible(true);
    }
  }, [isDismissed, isStandalone]);

  useEffect(() => {
    // 1. Standalone check
    const standaloneMode = 
      window.matchMedia('(display-mode: standalone)').matches || 
      (window.navigator as any).standalone === true ||
      document.referrer.includes('android-app://');
    
    setIsStandalone(standaloneMode);
    if (standaloneMode) {
      setIsVisible(false);
      return;
    }

    // On iOS Safari / iOS Chrome, show floating install prompt if not standalone and not dismissed
    if (context.isIos && !isDismissed) {
      setIsVisible(true);
      return;
    }

    // 2. Immediate check for globally captured prompt
    const initialPrompt = getActivePromptEvent();
    if (initialPrompt) {
      checkAndSetPrompt(initialPrompt);
    }

    // 3. Periodic polling for dynamically available prompt (e.g. Chrome evaluation delay)
    const pollInterval = setInterval(() => {
      const activePrompt = getActivePromptEvent();
      if (activePrompt) {
        checkAndSetPrompt(activePrompt);
      }
    }, 400);

    // 4. Custom & native event listeners
    const handlePromptAvailable = (e: any) => {
      const promptEvent = e.detail || e;
      (window as any).deferredPWAInstallPrompt = promptEvent;
      checkAndSetPrompt(promptEvent);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      (window as any).deferredPWAInstallPrompt = e;
      checkAndSetPrompt(e);
    };

    const handleAppInstalled = () => {
      setIsVisible(false);
      setIsStandalone(true);
      setDeferredPrompt(null);
      if (onInstalled) onInstalled();
    };

    window.addEventListener('pwa-prompt-available', handlePromptAvailable);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('pwa-prompt-available', handlePromptAvailable);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [checkAndSetPrompt, onInstalled, isDismissed, context.isIos]);

  // Manuel native kurulum penceresini çağıran fonksiyon
  const handleManualInstallClick = async () => {
    if (context.isIos) {
      // iPhone / iPad: Apple doesn't have prompt(), trigger clear visual modal guide immediately
      window.dispatchEvent(new CustomEvent('open-pwa-install-modal'));
      return;
    }

    setIsInstalling(true);
    try {
      const success = await triggerDirectInstall(
        () => {
          setIsVisible(false);
          if (onInstalled) onInstalled();
        },
        () => {
          console.log('[FloatingInstallPrompt] Kullanıcı kurulumu kapattı.');
        },
        () => {
          // Event hazır değilse veya tarayıcı engelliyorsa kurulum rehberi modalını aç
          window.dispatchEvent(new CustomEvent('open-pwa-install-modal'));
        }
      );
      if (success) {
        setIsVisible(false);
      }
    } catch (err) {
      console.warn('[FloatingInstallPrompt] Kurulum tetikleme hatası:', err);
    } finally {
      setIsInstalling(false);
    }
  };

  const handleDismiss = () => {
    setIsVisible(false);
    setIsDismissed(true);
    try {
      sessionStorage.setItem('sirca_pwa_floating_dismissed', 'true');
    } catch {}
  };

  if (!isVisible || isStandalone) return null;

  return (
    <aside 
      aria-label="Uygulamayı Yükle"
      className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-6 sm:bottom-6 sm:max-w-md z-[9998] animate-in fade-in slide-in-from-bottom-6 duration-300 pointer-events-auto select-none"
    >
      <div className="relative overflow-hidden bg-slate-900/95 backdrop-blur-2xl border border-amber-500/50 rounded-2xl sm:rounded-3xl shadow-2xl shadow-black/80 p-4 sm:p-5 text-white">
        
        {/* Visual Glow Ambient */}
        <div className="absolute -top-10 -right-10 w-24 h-24 bg-amber-500/25 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-24 h-24 bg-indigo-500/25 rounded-full blur-2xl pointer-events-none" />

        {/* Close Button */}
        <button
          onClick={handleDismiss}
          className="absolute top-3 right-3 p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
          title="Kapat"
          aria-label="Kapat"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header & App Information */}
        <div className="flex items-center gap-3.5 pr-6">
          <div className="relative shrink-0">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-950 via-slate-900 to-amber-950/40 border border-amber-400/40 flex items-center justify-center shadow-lg shadow-indigo-950/60 overflow-hidden">
              <img
                src="/pwa-192x192.png"
                alt="Sırça Akademi"
                className="w-10 h-10 object-contain drop-shadow"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-slate-900 flex items-center justify-center shadow">
              <ShieldCheck className="w-2.5 h-2.5 text-white stroke-[3]" />
            </span>
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="text-sm font-black text-slate-100 tracking-tight">
                SIRÇA AKADEMİ
              </h4>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                <Sparkles className="w-2.5 h-2.5 fill-amber-300" /> {context.isIos ? 'PWA / Mobil' : 'WebAPK'}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
              Tarayıcıdan bağımsız, tam ekran ve hızlı mobil deneyim için cihazınıza kurun.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="mt-3.5 pt-3 border-t border-slate-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-medium">
            <Smartphone className="w-3.5 h-3.5 text-amber-400" />
            <span>{context.isIos ? 'iPhone / Safari Kurulum' : 'Doğrudan Cihaza Kurulum'}</span>
          </div>

          <button
            onClick={handleManualInstallClick}
            disabled={isInstalling}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-amber-500/25 active:scale-95 transition-all duration-150 cursor-pointer disabled:opacity-50"
          >
            {isInstalling ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                <span>Hazırlanıyor...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>{context.isIos ? 'UYGULAMAYI YÜKLE' : 'ŞİMDİ KUR (YÜKLE)'}</span>
              </>
            )}
          </button>
        </div>

      </div>
    </aside>
  );
};

