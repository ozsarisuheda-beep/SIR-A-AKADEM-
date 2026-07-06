import React, { useState, useEffect, useRef } from 'react';
import { UserProfile } from '../types';
import { BookOpen, Shield, LogOut, User as UserIcon, Link, XCircle, Maximize2, Minimize2, Trophy, Puzzle, Download, Smartphone, Share, QrCode, RefreshCw, Sparkles, Brain, Bookmark } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { QRCodeSVG } from 'qrcode.react';
import { motion } from 'motion/react';

import { getDeferredPrompt, clearDeferredPrompt } from '../main';

interface NavbarProps {
  userProfile: UserProfile | null;
  onLogout: () => void;
  activeTab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop' | 'visual-workshop' | 'vocab-workshop';
  setActiveTab: (tab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop' | 'visual-workshop' | 'vocab-workshop') => void;
  graduationBadgeCount?: number;
  onHome?: () => void;
  onNotificationClick: (notification: any) => void;
}

export default function Navbar({ userProfile, onLogout, activeTab, setActiveTab, graduationBadgeCount, onHome, onNotificationClick }: NavbarProps) {
  const { theme } = useTheme();
  const [isScrolled, setIsScrolled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [installTab, setInstallTab] = useState<'inapp' | 'ios' | 'samsung' | 'android'>('android');
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [directInstallError, setDirectInstallError] = useState<string | null>(null);
  const [isXiaomiDevice, setIsXiaomiDevice] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'info') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const ua = window.navigator.userAgent.toLowerCase();
      setIsXiaomiDevice(/xiaomi|redmi|miui|poco/.test(ua));
    }
  }, []);

  useEffect(() => {
    setIsStandalone(window.matchMedia('(display-mode: standalone)').matches);
    const handleAppInstalled = () => {
      setIsStandalone(true);
      showToast('Sırça Akademi başarıyla telefonunuza indirildi ve kuruldu! Ana ekrandaki logosuna tıklayarak girebilirsiniz.', 'success');
    };
    const showQrHandler = () => setShowQRModal(true);
    
    // Check global prompt immediately
    const initialPrompt = (window as any).deferredPWAInstallPrompt;
    setDeferredPrompt(initialPrompt);

    const handleBeforeInstallPrompt = (e: any) => {
      setDeferredPrompt(e);
    };

    const handleCustomPromptAvailable = (e: any) => {
      const promptEvent = e.detail || (window as any).deferredPWAInstallPrompt;
      setDeferredPrompt(promptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('pwa-prompt-available', handleCustomPromptAvailable);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('show-qr-modal', showQrHandler);
    
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('pwa-prompt-available', handleCustomPromptAvailable);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('show-qr-modal', showQrHandler);
    };
  }, []);

  useEffect(() => {
    if (showInstallModal) {
      const { isInApp, isIos, isSamsung } = getBrowserContext();
      if (isInApp) setInstallTab('inapp');
      else if (isIos) setInstallTab('ios');
      else if (isSamsung) setInstallTab('samsung');
      else setInstallTab('android');
      setDirectInstallError(null);
    }
  }, [showInstallModal]);

  const getBrowserContext = () => {
    if (typeof window === 'undefined') {
      return { isIos: false, isInApp: false, isSamsung: false, isChromeAndroid: false };
    }
    const ua = window.navigator.userAgent.toLowerCase();
    
    const isIos = /iphone|ipad|ipod/.test(ua) || (ua.includes("mac") && 'ontouchend' in document);
    
    // Checks for WhatsApp, Instagram, Facebook, Telegram, Messenger, iOS Custom WebViews, GSA, etc.
    const isInApp = ua.includes('fban') || 
                    ua.includes('fbav') || 
                    ua.includes('instagram') || 
                    ua.includes('whatsapp') || 
                    ua.includes('trill') || 
                    ua.includes('telegram') || 
                    ua.includes('line/') || 
                    ua.includes('micromessenger') || 
                    ua.includes('gsa/') ||
                    ua.includes('webview') || 
                    ua.includes('wv') ||
                    (ua.includes('android') && ua.includes('safari') && !ua.includes('chrome') && !ua.includes('firefox') && !ua.includes('opera') && !ua.includes('samsungbrowser'));
                    
    const isSamsung = ua.includes('samsungbrowser');
    const isChromeAndroid = ua.includes('android') && ua.includes('chrome') && !isSamsung && !isInApp;
    
    return { isIos, isInApp, isSamsung, isChromeAndroid };
  };

  const isIosDevice = () => {
    return getBrowserContext().isIos;
  };

  const triggerDirectInstall = async () => {
    const promptEvent = deferredPrompt || getDeferredPrompt() as any;
    if (promptEvent) {
      setDirectInstallError(null);
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          clearDeferredPrompt();
          setDeferredPrompt(null);
          setShowInstallModal(false);
          showToast('Sırça Akademi cihazınıza kuruluyor! Uygulamalar menüsünü veya ana ekranı kontrol edin.', 'success');
        } else {
          clearDeferredPrompt();
          setDeferredPrompt(null);
        }
      } catch (err) {
        console.error('Prompt error inside modal', err);
        clearDeferredPrompt();
        setDeferredPrompt(null);
      }
    } else {
      setDirectInstallError(isXiaomiDevice ? 'redmi_prompt_missing' : 'general_prompt_missing');
    }
  };

  const handleInstallClick = async () => {
    const { isIos, isInApp } = getBrowserContext();
    
    if (isIos || isInApp) {
      setShowInstallModal(true);
      return;
    }

    const promptEvent = deferredPrompt || getDeferredPrompt() as any;
    if (promptEvent) {
      setDirectInstallError(null);
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          clearDeferredPrompt();
          setDeferredPrompt(null);
          showToast('Sırça Akademi indiriliyor ve kuruluyor! Uygulama listesini ve ana ekranınızı kontrol edin.', 'success');
        } else {
          clearDeferredPrompt(); // Once dismissed, it's consumed
          setDeferredPrompt(null);
        }
      } catch (err) {
        console.error('Prompt error', err);
        clearDeferredPrompt();
        setDeferredPrompt(null);
        showToast('İndirme başlatılamadı. Lütfen sayfayı yenileyip tekrar deneyin.', 'error');
      }
    } else {
      // Prompt event is not available (likely because it's already installed or unsupported).
      if (isStandalone) {
        showToast('Sırça Akademi zaten telefonunuzda yüklü ve ana ekranınızda çalışıyor!', 'success');
        return;
      }
      
      // Open the visual guide modal so the user gets detailed instructions, step-by-step guides, and can check if it is already installed.
      setShowInstallModal(true);
      setDirectInstallError(isXiaomiDevice ? 'redmi_prompt_missing' : 'general_prompt_missing');
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    try {
      const doc = window.document as any;
      const docEl = doc.documentElement as any;

      const requestFullScreen = docEl.requestFullscreen || docEl.mozRequestFullScreen || docEl.webkitRequestFullScreen || docEl.msRequestFullscreen;
      const cancelFullScreen = doc.exitFullscreen || doc.mozCancelFullScreen || doc.webkitExitFullscreen || doc.msExitFullscreen;

      if (!doc.fullscreenElement && !doc.mozFullScreenElement && !doc.webkitFullscreenElement && !doc.msFullscreenElement) {
        if (requestFullScreen) {
          requestFullScreen.call(docEl);
        } else {
          alert('Tarayıcınız tam ekran modunu desteklemiyor olabilir. Lütfen uygulamayı "Ana Ekrana Ekle" seçeneğiyle kullanın.');
        }
      } else {
        if (cancelFullScreen) {
          cancelFullScreen.call(doc);
        }
      }
    } catch (error) {
      console.error("Fullscreen error:", error);
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const copyShareLink = () => {
    const sharedLink = 'https://ais-pre-7huzxb2rixmjfnvr33ylio-500892340607.europe-west2.run.app';
    navigator.clipboard.writeText(sharedLink);
    setShowQRModal(true);
  };

  const bottomNavItems: Array<{
    id: string;
    label: string;
    icon: any;
    tag: 'courses' | 'wrong-answers' | 'kids-workshop' | 'visual-workshop' | 'admin' | 'vocab-workshop';
  }> = [
    {
      id: 'courses',
      label: 'Derslerim',
      icon: BookOpen,
      tag: 'courses'
    },
    {
      id: 'wrong-answers',
      label: 'Yanlışlarım',
      icon: XCircle,
      tag: 'wrong-answers'
    },
    {
      id: 'kids-workshop',
      label: 'Çocuk',
      icon: Puzzle,
      tag: 'kids-workshop'
    }
  ];

  if (userProfile?.role === 'admin') {
    bottomNavItems.push({
      id: 'visual-workshop',
      label: 'Görsel Atölye',
      icon: Sparkles,
      tag: 'visual-workshop'
    });
    bottomNavItems.push({
      id: 'admin',
      label: 'Yönetici',
      icon: Shield,
      tag: 'admin'
    });
  } else {
    bottomNavItems.push({
      id: 'vocab-workshop',
      label: 'Kelime Atölye',
      icon: Bookmark,
      tag: 'vocab-workshop'
    });
  }

  const tabStyles: Record<string, { active: string; iconActive: string }> = {
    'courses': {
      active: 'text-neutral-900 font-extrabold',
      iconActive: 'bg-neutral-100 text-neutral-900 border border-neutral-200/40 shadow-sm'
    },
    'wrong-answers': {
      active: 'text-red-600 font-extrabold',
      iconActive: 'bg-red-50 text-red-600 border border-red-100/40 shadow-sm'
    },
    'kids-workshop': {
      active: 'text-amber-700 font-extrabold',
      iconActive: 'bg-amber-100/70 text-amber-600 border border-amber-200/30 shadow-sm'
    },
    'visual-workshop': {
      active: 'text-indigo-700 font-extrabold',
      iconActive: 'bg-indigo-100/70 text-indigo-600 border border-indigo-200/30 shadow-sm'
    },
    'vocab-workshop': {
      active: 'text-emerald-700 font-extrabold',
      iconActive: 'bg-emerald-100/70 text-emerald-600 border border-emerald-200/30 shadow-sm'
    },
    'admin': {
      active: 'text-neutral-900 font-extrabold',
      iconActive: 'bg-neutral-900 text-white border border-neutral-800 shadow-md'
    }
  };

  return (
    <>
      <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isScrolled 
          ? 'bg-white/95 backdrop-blur-md shadow-md border-b border-neutral-200/80 py-1' 
          : 'bg-white border-b border-neutral-100 py-2'
      }`}>
        <div className="max-w-7xl mx-auto px-3 md:px-4 h-12 md:h-14 flex items-center justify-between gap-1 md:gap-4">
          {/* Logo */}
          <button 
            onClick={onHome}
            className="flex items-center space-x-1.5 md:space-x-2 cursor-pointer hover:opacity-80 transition-all duration-75 active:scale-95 text-left shrink-0"
          >
            <div className={`w-8 h-8 md:w-9 h-9 ${theme.bg} rounded-xl flex items-center justify-center text-white shrink-0 shadow-lg ${theme.shadow}`}>
              <BookOpen className="w-4 h-4 md:w-5 md:h-5" />
            </div>
            <span className="font-black text-sm md:text-xl tracking-widest text-neutral-900 uppercase whitespace-nowrap">
              SIRÇA <span className={`${theme.text} opacity-60`}>AKADEMİ</span>
            </span>
          </button>
          
          {/* Scrollable Tabs - Hidden on Mobile, Shown on Desktop */}
          <div className="hidden md:flex flex-1 items-center justify-center space-x-1.5 py-0.5 px-4">
            <button
              onClick={() => setActiveTab('courses')}
              className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                activeTab === 'courses' ? 'bg-neutral-100 text-neutral-900 font-bold' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 md:w-4 h-4" />
              <span>Derslerim</span>
            </button>
            
            <button
              onClick={() => setActiveTab('wrong-answers')}
              className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                activeTab === 'wrong-answers' ? 'bg-red-50 text-red-600 font-bold' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              <XCircle className="w-3.5 h-3.5 md:w-4 h-4" />
              <span>Yanlışlarım</span>
            </button>

            <button
              onClick={() => setActiveTab('kids-workshop')}
              className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                activeTab === 'kids-workshop' ? 'bg-amber-100 text-amber-700 font-bold' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              <Puzzle className="w-3.5 h-3.5 md:w-4 h-4" />
              <span>Çocuk Atölyesi</span>
            </button>

            {userProfile?.role === 'admin' ? (
              <button
                onClick={() => setActiveTab('visual-workshop')}
                className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                  activeTab === 'visual-workshop' ? 'bg-indigo-55 hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-100/50' : 'text-neutral-500 hover:text-neutral-950'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 md:w-4 h-4" />
                <span>Görsel & PDF Atölyesi</span>
              </button>
            ) : (
              <button
                onClick={() => setActiveTab('vocab-workshop')}
                className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                  activeTab === 'vocab-workshop' ? 'bg-emerald-50 text-emerald-700 font-bold border border-emerald-100/50' : 'text-neutral-500 hover:text-neutral-955'
                }`}
              >
                <Brain className="w-3.5 h-3.5 md:w-4 h-4 text-emerald-500" />
                <span>Kelime Atölyesi</span>
              </button>
            )}

            {userProfile?.role === 'admin' && (
              <div className="flex items-center space-x-1 shrink-0">
                <button
                  onClick={() => setActiveTab('admin')}
                  className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-1 ${
                    activeTab === 'admin' 
                      ? 'bg-neutral-900 text-white shadow-md' 
                      : 'bg-primary/10 text-primary hover:bg-primary/20'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5 md:w-4 h-4" />
                  <span>Panel</span>
                </button>
                <button
                  onClick={copyShareLink}
                  className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-full transition-all duration-75 active:scale-90"
                  title="Paylaşım Linkini Kopyala"
                >
                  <Link className="w-3.5 h-3.5 md:w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Global Actions - Redesigned with premium large touch targets on mobile */}
          <div className="flex items-center space-x-2 md:space-x-3 shrink-0">
            {!isStandalone && (
              <button
                onClick={handleInstallClick}
                className="hidden md:flex items-center justify-center px-4 py-1.5 rounded-xl bg-gradient-to-r from-orange-400 to-amber-500 hover:from-orange-500 hover:to-amber-600 text-white font-black text-sm uppercase tracking-widest transition-all shadow-md active:scale-95 group"
                title="Uygulamayı İndir"
              >
                <Download className="w-4 h-4 mr-2 group-hover:-translate-y-1 transition-transform" />
                <span>UYGULAMAYI İNDİR</span>
              </button>
            )}

            <button 
              onClick={async () => {
                const { clearLocalCacheButKeepAuth } = await import('../firebase');
                clearLocalCacheButKeepAuth();
                const { getGlobalContentVersion } = await import('../firebase');
                await getGlobalContentVersion(true);
                alert("Sırça Önbelleği temizlendi ve veriler otomatik eşitlendi!");
                window.location.reload();
              }}
              className="w-10 h-10 md:w-11 md:h-11 flex items-center justify-center bg-amber-50 border border-amber-200/60 hover:bg-amber-100 text-amber-500 transition-all duration-75 active:scale-90 rounded-2xl shadow-sm cursor-pointer"
              title="Sırça Verileri Eşitle (Önbelleği Yenile)"
            >
              <RefreshCw className="w-4 h-4 md:w-5 md:h-5" />
            </button>

            <button 
              onClick={() => setShowQRModal(true)}
              className="w-10 h-10 md:w-11 md:h-11 flex items-center justify-center bg-indigo-50/50 border border-indigo-100 hover:bg-indigo-50 text-indigo-600 transition-all duration-75 active:scale-90 rounded-2xl shadow-sm cursor-pointer"
              title="Karekod Paylaş"
            >
              <QrCode className="w-4 h-4 md:w-5 md:h-5" />
            </button>

            <button 
              onClick={toggleFullscreen}
              className="w-10 h-10 md:w-11 md:h-11 flex items-center justify-center bg-neutral-50 border border-neutral-200 hover:bg-neutral-100/85 text-neutral-500 transition-all duration-75 active:scale-90 rounded-2xl shadow-sm cursor-pointer"
              title={isFullscreen ? "Tam Ekrandan Çık" : "Tam Ekran Yap"}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4 md:w-5 md:h-5" /> : <Maximize2 className="w-4 h-4 md:w-5 md:h-5" />}
            </button>
            
            <div className="hidden lg:flex items-center space-x-2 px-2.5 py-1.5 bg-neutral-50 rounded-2xl border border-neutral-100">
              <div className="w-6 h-6 bg-white rounded-full flex items-center justify-center shadow-sm border border-neutral-100">
                <UserIcon className="w-3.5 h-3.5 text-neutral-400" />
              </div>
              <p className="text-[10px] font-semibold leading-none">{userProfile?.displayName}</p>
            </div>

            <button
              onClick={onLogout}
              className="w-10 h-10 md:w-11 md:h-11 flex items-center justify-center bg-neutral-50 hover:bg-red-50 hover:text-red-600 border border-neutral-200 hover:border-red-200 text-neutral-400 transition-all duration-75 active:scale-90 rounded-2xl ml-0.5 shadow-sm cursor-pointer"
              title="Çıkış Yap"
            >
              <LogOut className="w-4 h-4 md:w-5 md:h-5" />
            </button>
          </div>
        </div>
      </nav>

      {/* Dynamic Mobile Bottom Bar - Glassmorphic, Floating & Native feeling */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-neutral-200/70 flex justify-around items-center h-16 shadow-[0_-8px_30px_rgba(0,0,0,0.06)] px-2 pb-[env(safe-area-inset-bottom)] select-none">
        {bottomNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.tag;
          const currentStyles = tabStyles[item.id] || { active: '', iconActive: '' };
          
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.tag)}
              className="flex-grow flex flex-col items-center justify-center h-full active:scale-95 transition-all text-neutral-500 relative cursor-pointer"
            >
              {/* Active line indicator at top */}
              {isActive && (
                <motion.div 
                  layoutId="bottomNavIndicator"
                  className={`absolute top-0 h-[3px] w-8 rounded-b-full bg-neutral-900`}
                  transition={{ type: "spring", stiffness: 350, damping: 30 }}
                />
              )}
              {/* Icon layout block */}
              <div className={`p-2 rounded-2xl transition-all duration-200 flex items-center justify-center ${
                isActive 
                  ? currentStyles.iconActive + ' scale-108' 
                  : 'text-neutral-400 hover:text-neutral-700 hover:bg-neutral-50/50'
              }`}>
                <Icon className="w-5 h-5 transition-transform" />
              </div>
              {/* Micro-label below the icon */}
              <span className={`text-[9px] font-bold tracking-wider uppercase mt-1 leading-none transition-all duration-200 ${
                isActive ? currentStyles.active : 'text-neutral-400'
              }`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Mobile Download App Button (Below Navbar, if not standalone PWA install) */}
      {!isStandalone && (
        <div className="md:hidden px-3 pb-2 block w-full mt-16 max-w-7xl mx-auto">
          <button
            onClick={handleInstallClick}
            className="flex w-full items-center justify-center px-4 py-3 rounded-2xl bg-gradient-to-r from-orange-400 to-amber-500 hover:from-orange-500 hover:to-amber-600 text-white font-black text-xs uppercase tracking-widest transition-all shadow-md active:scale-95 group"
            title="Uygulamayı İndir"
          >
            <Download className="w-4 h-4 mr-2 group-hover:-translate-y-1 transition-transform animate-bounce" />
            <span>UYGULAMAYI İNDİR (ANA EKRANA EKLE)</span>
          </button>
        </div>
      )}

      {/* Install App Modal */}
      {showInstallModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3 overflow-hidden border border-neutral-100 shadow-sm">
                <img src="/icon.svg" alt="Sırça Akademi" className="w-full h-full object-cover" />
              </div>
              <h3 className="text-lg font-black text-neutral-900 mb-1">Uygulamayı Cihaza Yükle</h3>
              <p className="text-[11px] text-neutral-500 mb-3 px-2">
                Hızlı ve sınırsız bir mobil deneyim için uygulamayı ana ekranınıza ekleyin.
              </p>

              {/* Detected Environment Alert Banner */}
              <div className="mb-4 p-2 bg-indigo-50/70 border border-indigo-100/50 rounded-xl text-center">
                <span className="text-[10px] uppercase font-bold text-indigo-800 tracking-wider">
                  🎯 Tespit Edilen Sistem:{" "}
                  {installTab === 'inapp' && "💬 Uygulama İçi (WhatsApp/Instagram)"}
                  {installTab === 'ios' && "🍏 iPhone / iPad (Safari)"}
                  {installTab === 'samsung' && "📱 Samsung Tarayıcı (Galaxy)"}
                  {installTab === 'android' && "🤖 Android / Google Chrome"}
                </span>
              </div>

              {/* Direct Installation Action Button (Android / Samsung / Desktop PWA prompt) */}
              {!(installTab === 'ios' || installTab === 'inapp') && (
                <div className="mb-4 text-center">
                  <button
                    type="button"
                    onClick={triggerDirectInstall}
                    className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-black text-xs uppercase tracking-widest shadow-lg hover:shadow-teal-100/50 active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer group"
                  >
                    <Download className="w-5 h-5 animate-bounce group-hover:translate-y-0.5 transition-transform" />
                    <span>DİREKT TELEFONA KUR (HEMEN YÜKLE)</span>
                  </button>
                  <p className="text-[10px] text-emerald-600 font-bold mt-1.5 animate-pulse">
                    {(deferredPrompt || getDeferredPrompt()) 
                      ? "✨ Cihazınız hazır! Şimdi basın, direkt ana ekranınıza insin."
                      : "💡 Eğer telefonunuz destekliyorsa direkt kurmak için basın."}
                  </p>

                  {/* Xiaomi / Redmi specific or general prompt failure warning box */}
                  {directInstallError && (
                    <div className="mt-3 p-4 rounded-2xl bg-amber-50/90 border border-amber-200 text-neutral-800 text-left text-xs leading-relaxed shadow-sm animate-fade-in">
                      <div className="flex items-center gap-2 mb-2 text-amber-800 font-black">
                        <Sparkles className="w-4 h-4 text-amber-600 animate-pulse" />
                        <span>{isXiaomiDevice ? "Redmi / Xiaomi Cihazları İçin Önemli:" : "Otomatik Kurulum Kısıtlaması:"}</span>
                      </div>
                      <p className="mb-2.5 font-bold text-neutral-700">
                        {isXiaomiDevice 
                          ? "Telefonunuzdaki MIUI/HyperOS ve Google Chrome güvenlik duvarı politikaları veya uygulamanın zaten telefonunuzda kurulu olması nedeniyle doğrudan 'Yükle' penceresi açılamadı." 
                          : "Telefonunuzun güvenlik politikaları, tarayıcı kısıtlaması veya uygulamanın zaten telefonunuzda kurulu olması nedeniyle doğrudan 'Yükle' penceresi açılamadı."}
                      </p>

                      {/* Explicit Screenshot Proof Check */}
                      <div className="mb-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950 font-black text-[11px] leading-relaxed flex flex-col gap-1">
                        <span className="text-emerald-800 uppercase tracking-wider text-[10px] font-black">✨ ÖNEMLİ KONTROL (Zaten Yüklü Mü?):</span>
                        <span>Gönderdiğiniz ekran görüntüsündeki gibi telefonunuzda (uygulamalar menüsünde veya ana ekranınızda) zaten <strong className="text-emerald-800 underline">"Sırça Akademi"</strong> simgesi bulunuyorsa, uygulamayı yeniden indirmenize gerek yoktur! Doğrudan o simgeye dokunarak uygulamayı tıpkı telefona kurulu bir uygulama gibi kullanmaya başlayabilirsiniz.</span>
                      </div>

                      <div className="bg-white/80 p-3 rounded-xl border border-amber-100 font-bold text-neutral-800 text-[11px] space-y-2">
                        <p className="text-emerald-800 uppercase tracking-wider text-[10px] font-black">🚀 5 Saniyede Kesin Çözüm (Eğer Yüklü Değilse):</p>
                        <p className="flex gap-1.5 items-start">
                          <span className="flex-shrink-0 bg-emerald-500 text-white w-4.5 h-4.5 rounded-full flex items-center justify-center text-[10px]">1</span>
                          <span>Ekranın en üst sağındaki <strong className="text-emerald-700 underline font-black">Üç Nokta (⋮)</strong> menüsüne dokunun.</span>
                        </p>
                        <p className="flex gap-1.5 items-start">
                          <span className="flex-shrink-0 bg-emerald-500 text-white w-4.5 h-4.5 rounded-full flex items-center justify-center text-[10px]">2</span>
                          <span>Menü listesinde aşağı kaydırıp <strong className="text-emerald-700 underline font-black">"Uygulamayı Yükle"</strong> (veya <strong className="text-emerald-700 underline font-black">"Ana Ekrana Ekle"</strong>) butonuna basın.</span>
                        </p>
                      </div>
                      <p className="mt-2.5 text-[10.5px] text-amber-700 font-semibold leading-normal">
                        💡 <strong>İpucu:</strong> Eğer bu menü seçeneklerini göremiyorsanız, sayfanın en altındaki kırmızı <strong>SİSTEMİ VE ÖNBELLEĞİ YENİLE</strong> butonuna dokunup tekrar deneyin.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Navigation Tabs (Interactive/Horizontal Scroll) */}
              <div className="flex gap-1 overflow-x-auto pb-2 mb-4 scrollbar-none border-b border-neutral-100">
                <button
                  type="button"
                  onClick={() => setInstallTab('inapp')}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black tracking-tight whitespace-nowrap transition-colors select-none ${
                    installTab === 'inapp'
                      ? 'bg-amber-100/80 text-amber-800 border border-amber-205'
                      : 'bg-neutral-50 text-neutral-500 border border-neutral-100 hover:bg-neutral-100'
                  }`}
                >
                  💬 Uygulama İçi
                </button>
                <button
                  type="button"
                  onClick={() => setInstallTab('samsung')}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black tracking-tight whitespace-nowrap transition-colors select-none ${
                    installTab === 'samsung'
                      ? 'bg-blue-100/80 text-blue-800 border border-blue-205'
                      : 'bg-neutral-50 text-neutral-500 border border-neutral-100 hover:bg-neutral-100'
                  }`}
                >
                  📱 Samsung
                </button>
                <button
                  type="button"
                  onClick={() => setInstallTab('android')}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black tracking-tight whitespace-nowrap transition-colors select-none ${
                    installTab === 'android'
                      ? 'bg-emerald-100/80 text-emerald-800 border border-emerald-205'
                      : 'bg-neutral-50 text-neutral-500 border border-neutral-100 hover:bg-neutral-100'
                  }`}
                >
                  🤖 Android/Chrome
                </button>
                <button
                  type="button"
                  onClick={() => setInstallTab('ios')}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black tracking-tight whitespace-nowrap transition-colors select-none ${
                    installTab === 'ios'
                      ? 'bg-purple-100/80 text-purple-800 border border-purple-205'
                      : 'bg-neutral-50 text-neutral-500 border border-neutral-100 hover:bg-neutral-100'
                  }`}
                >
                  🍏 iOS Safari
                </button>
              </div>

              {/* Instruction Panel View */}
              <div className="min-h-[175px]">
                {installTab === 'inapp' && (
                  <div className="text-left text-neutral-700 text-xs mb-4 leading-relaxed bg-amber-50/50 p-4 rounded-2xl border border-amber-100">
                    <p className="mb-2 font-bold text-amber-800 text-center uppercase tracking-wider text-[11px]">
                      ⚠️ UYGULAMA İÇİ TARAYICI ENGELLİDİR
                    </p>
                    <p className="text-neutral-600 mb-3 text-[11px] text-center font-medium">
                      Şu an WhatsApp, Instagram veya Facebook içinden bağlandığınız için doğrudan kurulum engellenmektedir.
                    </p>
                    <ol className="list-decimal pl-4.5 space-y-2 text-[11.5px] font-semibold">
                      <li className="pl-0.5">
                        Ekranın en üst sağındaki <strong>üç noktaya (⋮ ya da •••)</strong> tıklayın.
                      </li>
                      <li className="pl-0.5">
                        Açılan menüde <strong>"Tarayıcıda Aç"</strong> (veya <strong>"Chrome ile Aç"</strong> / <strong>"Safari'de Aç"</strong>) seçeneğini seçin.
                      </li>
                      <li className="pl-0.5">
                        Gerçek tarayıcıya geçince buradaki <strong>"UYGULAMAYI İNDİR"</strong> düğmesiyle 1 saniyede indirebilirsiniz!
                      </li>
                    </ol>
                  </div>
                )}

                {installTab === 'samsung' && (
                  <div className="text-left text-neutral-700 text-xs mb-4 leading-relaxed bg-blue-50/40 p-4 rounded-2xl border border-blue-100/60">
                    <p className="mb-2 font-bold text-blue-900 text-center uppercase tracking-wider text-[11px]">
                      📱 SAMSUNG TELEFONLAR İÇİN REHBER
                    </p>
                    <p className="text-neutral-600 mb-3 text-[11px] text-center font-medium">
                      Samsung Internet veya Chrome üzerinden yüklemek oldukça basittir:
                    </p>
                    <ol className="list-decimal pl-4.5 space-y-2 text-[11.5px] font-semibold">
                      <li className="pl-0.5">
                        Alt sağ köşedeki <strong>üç çizgi (≡)</strong> menü butonuna tıklayın.
                      </li>
                      <li className="pl-0.5">
                        Açılan panelden <strong>"Sayfa ekle..."</strong> (Add page to) seçeneğini seçin.
                      </li>
                      <li className="pl-0.5">
                        Çıkan listeden <strong>"Ana ekran"</strong> (Home Screen) kısmını seçin ve "Ekle" düğmesine basın.
                      </li>
                      <li className="pl-0.5">
                        <span className="text-indigo-650">Alternatif Kolay Yol:</span> Üst adres çubuğunun yanındaki <strong>Aşağı Ok / Artı (+)</strong> simgesine tıklayarak da kurabilirsiniz.
                      </li>
                    </ol>
                    <div className="mt-3 pt-2.5 border-t border-blue-100 text-[10.5px] text-blue-900 font-semibold space-y-1">
                      <p className="font-bold">⚠️ Samsung / A51 Kullanıcıları İçin Çözüm:</p>
                      <p className="text-neutral-600">Eğer "Yükle" yerine sadece "Kısayol Oluştur" görüyorsanız, tarayıcıda eski bozuk simgeler önbelleğe alınmış olabilir. Lütfen aşağıdaki kırmızı <strong>SİSTEMİ VE ÖNBELLEĞİ YENİLE</strong> butonuna basıp sayfayı tazeledikten sonra tekrar deneyin. Ayrıca Google Play Hizmetleri'nin güncel olduğundan emin olun.</p>
                    </div>
                  </div>
                )}

                {installTab === 'android' && (
                  <div className="text-left text-neutral-700 text-xs mb-4 leading-relaxed bg-emerald-50/40 p-4 rounded-2xl border border-emerald-100/60">
                    <p className="mb-2 font-bold text-emerald-900 text-center uppercase tracking-wider text-[11px]">
                      🤖 GOOGLE CHROME & ANDROID REHBERİ
                    </p>
                    <p className="text-neutral-600 mb-3 text-[11px] text-center font-medium">
                      Android cihazlardaki Google Chrome veya Firefox tarayıcısı için:
                    </p>
                    <ol className="list-decimal pl-4.5 space-y-2 text-[11.5px] font-semibold">
                      <li className="pl-0.5">
                        Üst sağ bölümdeki <strong>üç nokta (⋮ veya ≡)</strong> menü simgesine basın.
                      </li>
                      <li className="pl-0.5">
                        Gelen menü listesinden <strong>"Uygulamayı Yükle"</strong> (Install App) veya <strong>"Ana Ekrana Ekle"</strong> deyin.
                      </li>
                      <li className="pl-0.5">
                        Ekrana gelen onay kutusunda <strong>"Yükle"</strong> butonuna basın ve kurulumu tamamlayın.
                      </li>
                    </ol>
                    <div className="mt-3 pt-2.5 border-t border-emerald-100 text-[10.5px] text-emerald-900 font-semibold space-y-1">
                      <p className="font-bold">⚠️ "Kısayol Oluştur" Hatası ve Siyah/Gri Simge Çözümü:</p>
                      <p className="text-neutral-600">Web sitesi simgesi yerine harf veya gri simge görüyorsanız, sistem simgelerini başarıyla düzelttik! Önce aşağıdaki kırmızı <strong>SİSTEMİ VE ÖNBELLEĞİ YENİLE</strong> butonuna basarak yeni ve parlak altın logomuzu tarayıcıya çektirin, tüm eski kalıntıları silin, ardından tekrar yüklemeyi deneyin.</p>
                    </div>
                  </div>
                )}

                {installTab === 'ios' && (
                  <div className="text-left text-neutral-700 text-xs mb-4 leading-relaxed bg-purple-50/40 p-4 rounded-2xl border border-purple-100/60">
                    <p className="mb-2 font-bold text-purple-900 text-center uppercase tracking-wider text-[11px]">
                      🍏 APPLE IPHONE / IPAD REHBERİ
                    </p>
                    <p className="text-neutral-600 mb-3 text-[11px] text-center font-medium">
                      iOS Safari tarayıcılarında PWA kurulumu için:
                    </p>
                    <ol className="list-decimal pl-4.5 space-y-2 text-[11.5px] font-semibold">
                      <li className="pl-0.5">
                        Safari ekranının altındaki <span className="inline-flex items-center justify-center bg-white border border-neutral-200 rounded px-1 shadow-xs mx-0.5">
                          <Share className="w-3.5 h-3.5 text-blue-500" />
                        </span> <strong>Paylaş</strong> simgesine dokunun.
                      </li>
                      <li className="pl-0.5">
                        Menü listesini aşağı kaydırıp <strong>"Ana Ekrana Ekle"</strong> (Add to Home Screen) satırını bulun.
                      </li>
                      <li className="pl-0.5">
                        Açılan küçük pencerenin sağ üstündeki <strong>"Ekle"</strong> seçeneğine tıklayarak indirmeyi tamamlayın.
                      </li>
                    </ol>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2.5 mt-2">
                <button
                  type="button"
                  onClick={() => setShowInstallModal(false)}
                  className="w-full py-3 rounded-2xl bg-neutral-900 hover:bg-neutral-800 text-white font-bold active:scale-95 transition-all text-xs uppercase tracking-widest shadow-md cursor-pointer select-none"
                >
                  Kapat ve Devam Et
                </button>

                <div className="pt-3.5 border-t border-neutral-100/80 text-center">
                  <p className="text-[10px] text-neutral-400 mb-2 leading-relaxed">
                    Eski tasarım/sürümü görüyorsanız veya indirirken sorun yaşıyorsanız:
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      if (window.confirm("Bütün uygulama önbelleği sıfırlanacak ve sayfa anında yenilenecektir. Onaylıyor musunuz?")) {
                        try {
                          if ('caches' in window) {
                            const keys = await caches.keys();
                            for (const key of keys) {
                              await caches.delete(key);
                            }
                          }
                          if ('serviceWorker' in navigator) {
                            const registrations = await navigator.serviceWorker.getRegistrations();
                            for (const registration of registrations) {
                              await registration.unregister();
                            }
                          }
                          window.location.reload();
                        } catch (e) {
                          window.location.reload();
                        }
                      }
                    }}
                    className="w-full py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 font-bold active:scale-95 transition-all text-[11px] border border-red-200/40 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 animate-spin-slow" />
                    SİSTEMİ VE ÖNBELLEĞİ YENİLE
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* QR Code Modal */}
      {showQRModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setShowQRModal(false)}>
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
            <div className="p-8 text-center flex flex-col items-center">
              <div className="w-16 h-16 bg-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-4 text-blue-600">
                <QrCode className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-neutral-900 mb-2">Paylaşım Karekodu</h3>
              <p className="text-emerald-600 font-bold text-sm mb-2 bg-emerald-50 px-3 py-1 rounded-full w-max mx-auto border border-emerald-100">
                ✓ Paylaşım linki kopyalandı!
              </p>
              <p className="text-neutral-500 text-sm mb-6 leading-relaxed">
                Aşağıdaki karekodu okutarak diğer cihazlardan da Sırça Akademi'ye kolayca erişebilirsiniz. Ekran görüntüsü alıp paylaşabilirsiniz.
              </p>
              
              <div className="bg-white p-4 rounded-3xl border border-neutral-100 shadow-[0_10px_40px_rgba(0,0,0,0.08)] mb-6 flex items-center justify-center bg-gradient-to-b from-white to-neutral-50">
                <QRCodeSVG value="https://ais-pre-7huzxb2rixmjfnvr33ylio-500892340607.europe-west2.run.app" size={200} level="H" includeMargin={true} className="rounded-xl overflow-hidden" />
              </div>

              <div className="flex w-full gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText("https://ais-pre-7huzxb2rixmjfnvr33ylio-500892340607.europe-west2.run.app");
                    alert('Linki kopyaladınız!');
                  }}
                  className="flex-1 py-4 rounded-2xl bg-blue-500 hover:bg-blue-600 text-white font-bold active:scale-95 transition-all text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Link className="w-4 h-4" /> Linki Kopyala
                </button>
                <button
                  onClick={() => setShowQRModal(false)}
                  className="flex-1 py-4 rounded-2xl bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold active:scale-95 transition-all text-sm cursor-pointer"
                >
                  Kapat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <motion.div
          initial={{ opacity: 0, y: 30, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] max-w-md w-[calc(100%-2rem)] px-5 py-4 rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.3)] flex items-center justify-between gap-4 backdrop-blur-md bg-neutral-900/95 text-neutral-100 border border-neutral-800 animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="flex items-center gap-3 flex-1">
            <Sparkles className="w-5 h-5 text-amber-400 shrink-0 animate-pulse" />
            <span className="text-xs font-bold leading-relaxed">
              {toast.message}
            </span>
          </div>
          <button 
            type="button"
            onClick={() => setToast(null)}
            className="text-neutral-400 hover:text-neutral-100 p-1 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            <XCircle className="w-5 h-5" />
          </button>
        </motion.div>
      )}
    </>
  );
}
