import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Download, Smartphone, Chrome, ShieldAlert, Sparkles, HelpCircle, Check, Info } from 'lucide-react';
import { getBrowserContext, getActivePromptEvent, clearActivePromptEvent } from '../lib/force-install';

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

type DeviceTab = 'chrome' | 'ios' | 'samsung' | 'xiaomi' | 'general';

export default function PWAInstallModal({ isOpen, onClose, onSuccess }: PWAInstallModalProps) {
  const [activeTab, setActiveTab] = useState<DeviceTab>('general');
  const [isInstallApproved, setIsInstallApproved] = useState(true);
  const [nativePromptAvailable, setNativePromptAvailable] = useState(false);
  const [showGuideImmediately, setShowGuideImmediately] = useState(false);
  const [installStatus, setInstallStatus] = useState<'idle' | 'prompting' | 'success' | 'failed'>('idle');

  const context = getBrowserContext();

  useEffect(() => {
    if (!isOpen) return;

    // Detect browser context to auto-select the best guide tab
    if (context.isIos) {
      setActiveTab('ios');
      setShowGuideImmediately(true);
    } else if (context.isSamsung) {
      setActiveTab('samsung');
    } else if (context.isXiaomiDevice) {
      setActiveTab('xiaomi');
    } else if (context.isChromeAndroid) {
      setActiveTab('chrome');
    } else {
      setActiveTab('general');
    }

    // Check if native prompt is ready and poll every 200ms
    let checkCount = 0;
    const checkPrompt = () => {
      checkCount++;
      const promptEvent = getActivePromptEvent();
      if (promptEvent && typeof promptEvent.prompt === 'function') {
        setNativePromptAvailable(true);
      } else {
        setNativePromptAvailable(false);
        // After 500ms (2 checks) without prompt, default to showing guide
        if (checkCount >= 3) {
          setShowGuideImmediately(true);
        }
      }
    };

    checkPrompt();
    const interval = setInterval(checkPrompt, 200);

    // If inside iframe or already standalone, guide might be needed immediately
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true;
    if (isStandalone) {
      setInstallStatus('success');
    }

    return () => clearInterval(interval);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleNativeInstall = async () => {
    if (!isInstallApproved) return;
    setInstallStatus('prompting');

    let promptEvent = getActivePromptEvent();
    
    // Poll for up to 2000ms if prompt not immediately ready
    if (!promptEvent || typeof promptEvent.prompt !== 'function') {
      let attempts = 0;
      await new Promise<void>((resolve) => {
        const check = setInterval(() => {
          attempts++;
          promptEvent = getActivePromptEvent();
          if ((promptEvent && typeof promptEvent.prompt === 'function') || attempts >= 20) {
            clearInterval(check);
            resolve();
          }
        }, 100);
      });
    }

    if (promptEvent && typeof promptEvent.prompt === 'function') {
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        
        if (outcome === 'accepted') {
          clearActivePromptEvent();
          setInstallStatus('success');
          if (onSuccess) onSuccess();
          setTimeout(() => {
            onClose();
          }, 2000);
        } else {
          setInstallStatus('idle');
        }
      } catch (err) {
        console.error('[PWAInstallModal] Error invoking native prompt:', err);
        setInstallStatus('failed');
        setShowGuideImmediately(true);
      }
    } else {
      // Prompt not available after polling, transition to guide
      setInstallStatus('failed');
      setShowGuideImmediately(true);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-neutral-900/60 backdrop-blur-md">
        {/* Backdrop click */}
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 cursor-pointer"
          onClick={onClose}
        />

        {/* Modal content */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ type: 'spring', duration: 0.5 }}
          className="relative bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-neutral-100 overflow-hidden z-10 flex flex-col max-h-[90vh]"
        >
          {/* Header */}
          <div className="p-5 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 bg-amber-500/10 rounded-2xl flex items-center justify-center text-amber-500">
                <Download className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <h3 className="text-base font-black text-neutral-900 leading-none">Uygulamayı Cihaza Yükle</h3>
                <p className="text-[10px] text-neutral-400 font-bold mt-1 uppercase tracking-wider">Sırça Akademi PWA Kurulumu</p>
              </div>
            </div>
            <button 
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-500 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-6 overflow-y-auto space-y-6 flex-1">
            
            {/* App presentation header */}
            <div className="flex items-center space-x-4 bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
              <img 
                src="/pwa-192x192.png" 
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/icon.svg';
                }}
                className="w-16 h-16 rounded-[22%] shadow-md border border-neutral-200/50 object-cover" 
                alt="Sırça Akademi" 
              />
              <div className="space-y-1">
                <h4 className="text-sm font-black text-neutral-900 flex items-center">
                  Sırça Akademi <Sparkles className="w-3.5 h-3.5 text-amber-500 ml-1.5" />
                </h4>
                <p className="text-xs text-neutral-500 leading-relaxed font-medium">
                  Telefonunuza doğrudan yükleyerek internet tarayıcısı karmaşasından kurtulun ve tam ekran, kesintisiz bir deneyim yaşayın.
                </p>
              </div>
            </div>

            {/* In-App Browser Warning Banner */}
            {context.isInApp && (
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-rose-50 border border-rose-100 p-4 rounded-2xl space-y-2"
              >
                <div className="flex items-center space-x-2 text-rose-800">
                  <ShieldAlert className="w-5 h-5 text-rose-500 flex-shrink-0 animate-bounce" />
                  <span className="font-black text-xs uppercase tracking-wider">UYGULAMA İÇİ TARAYICI TESPİT EDİLDİ</span>
                </div>
                <p className="text-xs text-rose-700 leading-relaxed font-medium">
                  Bağlantıyı şu anda <span className="font-black">WhatsApp, Gmail, Instagram veya başka bir uygulama</span> içinden açtınız. Uygulama içi tarayıcılar (Webview) güvenlik sınırlandırmaları nedeniyle doğrudan ana ekrana yüklemeyi (WebAPK) tamamen engeller.
                </p>
                <div className="pt-1.5 border-t border-rose-200/40 text-rose-800 text-xs font-bold leading-relaxed">
                  💡 <span className="font-black">ÇÖZÜM:</span> Sağ üst köşedeki <span className="font-black">üç noktaya (⋮ veya ⋯)</span> veya paylaş simgesine dokunup <span className="font-black">"Chrome ile Aç"</span> veya <span className="font-black">"Sistem Tarayıcısında Aç"</span> seçeneğini seçerek normal tarayıcıya geçiş yapın!
                </div>
              </motion.div>
            )}

            {/* If installation success */}
            {installStatus === 'success' ? (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-center py-6 space-y-3 bg-emerald-50 rounded-2xl border border-emerald-100 p-4"
              >
                <div className="w-12 h-12 bg-emerald-500 text-white rounded-full flex items-center justify-center mx-auto shadow-md">
                  <Check className="w-6 h-6" />
                </div>
                <h4 className="text-base font-black text-emerald-900">Uygulama Zaten Yüklü veya Kuruluyor!</h4>
                <p className="text-xs text-emerald-600 font-medium leading-relaxed px-6">
                  Tebrikler! Sırça Akademi telefonunuzun ana ekranına eklendi. Tarayıcıyı kapatıp ana ekrandaki uygulama logosuna tıklayarak devam edebilirsiniz.
                </p>
              </motion.div>
            ) : (
              <>
                {/* Native Prompt Trigger & Confirmation Form */}
                {!showGuideImmediately && nativePromptAvailable && (
                  <div className="space-y-4">
                    <div className="bg-amber-50 rounded-2xl border border-amber-100 p-4 space-y-3">
                      <div className="flex items-start space-x-3">
                        <input
                          id="install-approve"
                          type="checkbox"
                          checked={isInstallApproved}
                          onChange={(e) => setIsInstallApproved(e.target.checked)}
                          className="mt-1 w-4.5 h-4.5 text-amber-500 bg-neutral-100 border-neutral-300 rounded-lg focus:ring-amber-500 focus:ring-2 cursor-pointer"
                        />
                        <label htmlFor="install-approve" className="text-xs text-amber-800 font-bold leading-relaxed cursor-pointer select-none">
                          Sırça Akademi'yi telefonuma orijinal bir uygulama (PWA) olarak eklemek ve yükleme onay penceresini başlatmak istiyorum.
                        </label>
                      </div>
                    </div>

                    <button
                      onClick={handleNativeInstall}
                      disabled={!isInstallApproved || installStatus === 'prompting'}
                      className={`w-full py-4 rounded-2xl font-black text-sm uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${
                        isInstallApproved && installStatus !== 'prompting'
                          ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-[0_8px_20px_rgba(249,115,22,0.25)] hover:scale-[1.01] active:scale-95 cursor-pointer'
                          : 'bg-neutral-100 text-neutral-400 cursor-not-allowed'
                      }`}
                    >
                      {installStatus === 'prompting' ? (
                        <>
                          <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          <span>LÜTFEN BEKLEYİN...</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-5 h-5" />
                          <span>KURULUMU ONAYLA VE BAŞLAT</span>
                        </>
                      )}
                    </button>

                    <div className="text-center">
                      <button 
                        onClick={() => setShowGuideImmediately(true)}
                        className="text-xs text-neutral-500 hover:text-amber-500 font-bold underline transition-colors cursor-pointer"
                      >
                        Otomatik kurulum çalışmazsa, manuel rehberi göster
                      </button>
                    </div>
                  </div>
                )}

                {/* Manual Visual Guide (Shown when prompt unavailable or requested) */}
                {(showGuideImmediately || !nativePromptAvailable) && (
                  <div className="space-y-4">
                    {!nativePromptAvailable && (
                      <div className="bg-amber-50 border border-amber-200/80 p-4 rounded-2xl space-y-2">
                        <div className="flex items-center space-x-2 text-amber-900 font-black text-xs uppercase tracking-wider">
                          <Info className="w-4.5 h-4.5 text-amber-600 flex-shrink-0 animate-pulse" />
                          <span>Otomatik Yükleme Bildirimi Durduruldu</span>
                        </div>
                        <p className="text-xs text-amber-800 leading-relaxed font-medium">
                          Uygulama telefonunuzda daha önce silindiği veya önbellekte kaldığı için Chrome güvenlik kuralları gereği otomatik açılır pencereyi geçici olarak engellemiştir.
                        </p>
                        <div className="pt-2 border-t border-amber-200/60 text-xs font-bold text-amber-900 leading-relaxed">
                          💡 <span className="font-black text-orange-600">3 SANİYEDE ÇÖZÜM:</span> Tarayıcınızın sağ üst köşesindeki <span className="font-black underline">üç noktaya (⋮)</span> dokunup <span className="font-black underline">"Uygulamayı Yükle"</span> veya <span className="font-black underline">"Ana Ekrana Ekle"</span> butonuna tıklayın. WebAPK indirmesi üst bildirim çubuğunuza anında düşecektir!
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-neutral-800 uppercase tracking-wider flex items-center">
                        <Info className="w-4 h-4 text-amber-500 mr-1.5" /> Manuel Kurulum Kılavuzu
                      </span>
                      {nativePromptAvailable && (
                        <button 
                          onClick={() => setShowGuideImmediately(false)}
                          className="text-[10px] text-amber-500 hover:underline font-bold uppercase tracking-wider cursor-pointer"
                        >
                          ← Otomatik Ekrana Dön
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-neutral-500 leading-relaxed font-medium">
                      Aşağıdaki sekmelerden cihazınızı seçerek <span className="font-bold text-neutral-800">5 saniyede manuel kurulum</span> yapabilirsiniz:
                    </p>

                    {/* Device Selector Tabs */}
                    <div className="flex gap-1 p-1 bg-neutral-100 rounded-2xl border border-neutral-200/40 overflow-x-auto sb-hidden">
                      {(['chrome', 'ios', 'samsung', 'xiaomi', 'general'] as DeviceTab[]).map((tab) => (
                        <button
                          key={tab}
                          onClick={() => setActiveTab(tab)}
                          className={`flex-1 py-2 px-3 rounded-xl text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer ${
                            activeTab === tab
                              ? 'bg-white text-neutral-900 shadow-sm'
                              : 'text-neutral-500 hover:text-neutral-900'
                          }`}
                        >
                          {tab === 'chrome' && 'Chrome'}
                          {tab === 'ios' && 'iOS (Safari)'}
                          {tab === 'samsung' && 'Samsung'}
                          {tab === 'xiaomi' && 'Xiaomi'}
                          {tab === 'general' && 'Diğer'}
                        </button>
                      ))}
                    </div>

                    {/* Tab Guides Content */}
                    <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-4 text-xs font-bold text-neutral-700 space-y-4">
                      {activeTab === 'chrome' && (
                        <div className="space-y-3">
                          <p className="text-amber-600 uppercase text-[10px] font-black tracking-widest flex items-center">
                            <Chrome className="w-3.5 h-3.5 mr-1" /> Chrome Kurulum Adımları:
                          </p>
                          <ol className="list-decimal list-inside space-y-2 text-neutral-600 leading-relaxed font-medium pl-1">
                            <li>Tarayıcınızın sağ üstündeki <span className="font-bold text-neutral-900">üç nokta (⋮)</span> simgesine dokunun.</li>
                            <li>Açılan menüde <span className="font-bold text-neutral-900">"Uygulamayı Yükle"</span> veya <span className="font-bold text-neutral-900">"Ana Ekrana Ekle"</span> seçeneğine dokunun.</li>
                            <li>Gelen onay penceresinde <span className="font-bold text-neutral-900">"Yükle" / "Ekle"</span> diyerek onaylayın.</li>
                          </ol>
                        </div>
                      )}

                      {activeTab === 'ios' && (
                        <div className="space-y-3">
                          <p className="text-amber-600 uppercase text-[10px] font-black tracking-widest flex items-center">
                            <Smartphone className="w-3.5 h-3.5 mr-1" /> iOS (Safari) Kurulum Adımları:
                          </p>
                          <ol className="list-decimal list-inside space-y-2 text-neutral-600 leading-relaxed font-medium pl-1">
                            <li>Safari tarayıcınızın altındaki <span className="font-bold text-neutral-900">"Paylaş" (Yukarı oklu kare)</span> butonuna dokunun.</li>
                            <li>Açılan menüyü yukarı kaydırıp <span className="font-bold text-neutral-900">"Ana Ekrana Ekle"</span> seçeneğini bulun ve dokunun.</li>
                            <li>Sağ üstteki <span className="font-bold text-neutral-900">"Ekle"</span> butonuna basarak kurulumu tamamlayın.</li>
                          </ol>
                        </div>
                      )}

                      {activeTab === 'samsung' && (
                        <div className="space-y-3">
                          <p className="text-amber-600 uppercase text-[10px] font-black tracking-widest flex items-center">
                            <Smartphone className="w-3.5 h-3.5 mr-1" /> Samsung Internet Kurulum Adımları:
                          </p>
                          <ol className="list-decimal list-inside space-y-2 text-neutral-600 leading-relaxed font-medium pl-1">
                            <li>Sağ alt köşedeki <span className="font-bold text-neutral-900">menü (☰)</span> butonuna dokunun.</li>
                            <li>Açılan panelde <span className="font-bold text-neutral-900">"Uygulama Ekle"</span> veya <span className="font-bold text-neutral-900">"Yükle"</span> seçeneğine dokunun.</li>
                            <li>Açılan listeden <span className="font-bold text-neutral-900">"Ana Ekran"</span> seçeneğini işaretleyerek kurulumu onaylayın.</li>
                          </ol>
                        </div>
                      )}

                      {activeTab === 'xiaomi' && (
                        <div className="space-y-3">
                          <p className="text-amber-600 uppercase text-[10px] font-black tracking-widest flex items-center">
                            <Smartphone className="w-3.5 h-3.5 mr-1" /> Xiaomi (Miui) Kurulum Adımları:
                          </p>
                          <ol className="list-decimal list-inside space-y-2 text-neutral-600 leading-relaxed font-medium pl-1">
                            <li>Sağ üstteki <span className="font-bold text-neutral-900">üç noktaya (⋮)</span> dokunun.</li>
                            <li><span className="font-bold text-neutral-900">"Ana Ekrana Ekle"</span> veya <span className="font-bold text-neutral-900">"Uygulamayı Yükle"</span> seçeneğini seçin.</li>
                            <li>Eğer otomatik olarak eklenmiyorsa, <span className="font-bold text-neutral-900">Telefon Ayarları → Uygulamalar → İzinler → Ana Ekran Kısayolu Oluşturma</span> iznini tarayıcınıza verin.</li>
                          </ol>
                        </div>
                      )}

                      {activeTab === 'general' && (
                        <div className="space-y-3">
                          <p className="text-amber-600 uppercase text-[10px] font-black tracking-widest flex items-center">
                            <HelpCircle className="w-3.5 h-3.5 mr-1" /> Genel Kurulum Adımları:
                          </p>
                          <ol className="list-decimal list-inside space-y-2 text-neutral-600 leading-relaxed font-medium pl-1">
                            <li>Tarayıcınızın sağ üstündeki <span className="font-bold text-neutral-900">üç noktaya (⋮)</span> veya menü simgesine dokunun.</li>
                            <li>Açılan menüde <span className="font-bold text-neutral-900">"Uygulamayı Yükle"</span> veya <span className="font-bold text-neutral-900">"Ana Ekrana Ekle"</span> seçeneğini bulun.</li>
                            <li>Gelen ekranda <span className="font-bold text-neutral-900">"Ekle" veya "Yükle"</span> diyerek ana ekranınıza kalıcı bir logo ekleyin.</li>
                          </ol>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-neutral-100 bg-neutral-50/50 flex justify-end">
            <button
              onClick={onClose}
              className="px-5 py-2.5 bg-neutral-200 hover:bg-neutral-300 text-neutral-700 font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer"
            >
              KAPAT
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
