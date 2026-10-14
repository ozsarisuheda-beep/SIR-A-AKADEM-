import React, { useState, useEffect, useRef } from 'react';
import { UserProfile } from '../types';
import { BookOpen, Shield, LogOut, User as UserIcon, Link, XCircle, Maximize2, Minimize2, Trophy, Puzzle, Download, Smartphone, Share, QrCode, RefreshCw, Sparkles, Brain, Bookmark, Bot } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { QRCodeSVG } from 'qrcode.react';
import { motion } from 'motion/react';

import { getDeferredPrompt, clearDeferredPrompt } from '../main';
import PWAInstallModal from './PWAInstallModal';
import { triggerDirectInstall, getActivePromptEvent } from '../lib/force-install';

interface NavbarProps {
  userProfile: UserProfile | null;
  onLogout: () => void;
  activeTab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop' | 'visual-workshop' | 'vocab-workshop';
  setActiveTab: (tab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop' | 'visual-workshop' | 'vocab-workshop') => void;
  graduationBadgeCount?: number;
  onHome?: () => void;
  onNotificationClick: (notification: any) => void;
  onOpenPWADebug?: () => void;
}

export default function Navbar({ userProfile, onLogout, activeTab, setActiveTab, graduationBadgeCount, onHome, onNotificationClick, onOpenPWADebug }: NavbarProps) {
  const { theme } = useTheme();
  const [isScrolled, setIsScrolled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showQRModal, setShowQRModal] = useState(false);
  const [showPWAInstallModal, setShowPWAInstallModal] = useState(false);
  const [shareUrlType, setShareUrlType] = useState<'netlify' | 'system'>('netlify');
  
  const netlifyUrl = 'https://sircaakademi.netlify.app/';
  const getSystemUrl = () => {
    if (typeof window === 'undefined') return 'https://ais-pre-7huzxb2rixmjfnvr33ylio-500892340607.europe-west2.run.app';
    const origin = window.location.origin;
    if (origin.includes('ais-dev-')) {
      return origin.replace('ais-dev-', 'ais-pre-');
    }
    return origin;
  };
  const systemUrl = getSystemUrl();
  const activeShareUrl = shareUrlType === 'netlify' ? netlifyUrl : systemUrl;
  const [installTab, setInstallTab] = useState<'inapp' | 'ios' | 'samsung' | 'android'>('android');
  const [isXiaomiDevice, setIsXiaomiDevice] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isPreparingInstall, setIsPreparingInstall] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'info') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const ua = window.navigator.userAgent.toLowerCase();
      setIsXiaomiDevice(/xiaomi|redmi|miui|poco/.test(ua));
    }
  }, []);

  
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  useEffect(() => {
    setIsStandalone(window.matchMedia('(display-mode: standalone)').matches);
    const handleAppInstalled = () => {
      setIsStandalone(true);
      showToast('Sırça Akademi başarıyla telefonunuza indirildi ve kuruldu! Ana ekrandaki logosuna tıklayarak girebilirsiniz.', 'success');
    };
    const showQrHandler = () => setShowQRModal(true);
    
    // Check global prompt immediately and poll to capture delayed prompts
    const initialPrompt = (window as any).deferredPWAInstallPrompt;
    setDeferredPrompt(initialPrompt);

    const pollInterval = setInterval(() => {
      const currentPrompt = (window as any).deferredPWAInstallPrompt;
      if (currentPrompt) {
        setDeferredPrompt((prev: any) => prev || currentPrompt);
      }
    }, 500);

    const handleBeforeInstallPrompt = (e: any) => {
      setDeferredPrompt(e.detail || e);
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
      clearInterval(pollInterval);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('pwa-prompt-available', handleCustomPromptAvailable);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('show-qr-modal', showQrHandler);
    };
  }, []);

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

  const handleInstallClick = async () => {
    const isIframe = typeof window !== 'undefined' && window.self !== window.top;
    if (isIframe) {
      // If running inside an iframe, open in a top-level tab to escape sandbox and auto-trigger install
      const targetUrl = systemUrl || 'https://ais-pre-7huzxb2rixmjfnvr33ylio-500892340607.europe-west2.run.app';
      const url = new URL(targetUrl);
      url.searchParams.set('autoInstall', '1');
      window.open(url.toString(), '_blank');
      return;
    }

    if (isPreparingInstall) return;

    let promptEvent = getActivePromptEvent();
    
    if (!promptEvent) {
      // Poll for up to 3000ms in 100ms intervals (rule 11-13)
      setIsPreparingInstall(true);
      let attempts = 0;
      const maxAttempts = 30; // 30 * 100ms = 3000ms

      await new Promise<void>((resolve) => {
        const checkInterval = setInterval(() => {
          attempts++;
          promptEvent = getActivePromptEvent();
          if (promptEvent || attempts >= maxAttempts) {
            clearInterval(checkInterval);
            resolve();
          }
        }, 100);
      });
      setIsPreparingInstall(false);
    }

    if (promptEvent) {
      // Direct Prompt Action (Rule 8): trigger it directly if available
      triggerDirectInstall(
        () => {
          showToast('Sırça Akademi başarıyla indiriliyor ve kuruluyor!', 'success');
        },
        () => {
          console.log('[Navbar PWA] Install prompt dismissed.');
        },
        () => {
          setShowPWAInstallModal(true);
        }
      );
    } else {
      // Otherwise, open the helper modal
      setShowPWAInstallModal(true);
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
    navigator.clipboard.writeText(netlifyUrl);
    setShareUrlType('netlify');
    setShowQRModal(true);
    showToast('Netlify paylaşım linki kopyalandı!', 'success');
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

  bottomNavItems.push({
    id: 'vocab-workshop',
    label: 'Kelime Defteri',
    icon: Bookmark,
    tag: 'vocab-workshop'
  });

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

            <button
              onClick={() => setActiveTab('vocab-workshop')}
              className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                activeTab === 'vocab-workshop' ? 'bg-emerald-50 text-emerald-700 font-bold border border-emerald-100/50' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              <Brain className="w-3.5 h-3.5 md:w-4 h-4 text-emerald-500" />
              <span>Kelime Defteri</span>
            </button>

            {userProfile?.role === 'admin' && (
              <button
                onClick={() => setActiveTab('visual-workshop')}
                className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-xs md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                  activeTab === 'visual-workshop' ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-100/50' : 'text-neutral-500 hover:text-neutral-950'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 md:w-4 h-4" />
                <span>Görsel & PDF Atölyesi</span>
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
                  onClick={onOpenPWADebug}
                  className="hidden sm:flex items-center space-x-1 px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/70 rounded-full text-xs font-black transition-all active:scale-95 cursor-pointer"
                  title="PWA İndirme Teşhis Yapay Zekası (Sadece Yönetici)"
                >
                  <Bot className="w-3.5 h-3.5 text-purple-600 animate-pulse" />
                  <span>PWA Teşhis YZ</span>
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
            {userProfile?.role === 'admin' && (
              <button 
                onClick={onOpenPWADebug}
                className="w-10 h-10 md:w-11 md:h-11 flex items-center justify-center bg-purple-50 border border-purple-200/70 hover:bg-purple-100 text-purple-600 transition-all duration-75 active:scale-90 rounded-2xl shadow-sm cursor-pointer"
                title="PWA İndirme Teşhis Yapay Zekası (Yönetici Özel)"
              >
                <Bot className="w-4 h-4 md:w-5 md:h-5" />
              </button>
            )}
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
              onClick={() => {
                setShareUrlType('netlify');
                setShowQRModal(true);
              }}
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
            disabled={isPreparingInstall}
            className={`flex w-full items-center justify-center px-4 py-3 rounded-2xl text-white font-black text-xs uppercase tracking-widest transition-all shadow-md active:scale-95 group ${
              isPreparingInstall 
                ? 'bg-amber-600 cursor-wait opacity-90' 
                : 'bg-gradient-to-r from-orange-400 to-amber-500 hover:from-orange-500 hover:to-amber-600 cursor-pointer'
            }`}
            title="Uygulamayı İndir"
          >
            {isPreparingInstall ? (
              <>
                <div className="w-4 h-4 mr-2 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>HAZIRLANIYOR...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4 mr-2 group-hover:-translate-y-1 transition-transform animate-bounce" />
                <span>UYGULAMAYI İNDİR (ANA EKRANA EKLE)</span>
              </>
            )}
          </button>
        </div>
      )}


      {showQRModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setShowQRModal(false)}>
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
            <div className="p-6 text-center flex flex-col items-center">
              <div className="w-16 h-16 bg-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-4 text-blue-600">
                <QrCode className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-neutral-900 mb-1">Paylaşım Karekodu</h3>
              <p className="text-neutral-500 text-xs mb-4 leading-relaxed">
                Diğer cihazlardan Sırça Akademi'ye kolayca erişmek için bir seçenek belirleyin ve karekodu okutun.
              </p>

              {/* Paylaşım Tipi Seçenekleri */}
              <div className="flex gap-1.5 p-1 bg-neutral-100 rounded-2xl mb-4 w-full border border-neutral-200/40">
                <button
                  type="button"
                  onClick={() => {
                    setShareUrlType('netlify');
                    navigator.clipboard.writeText(netlifyUrl);
                    showToast('Netlify linki kopyalandı!', 'success');
                  }}
                  className={`flex-1 py-2 px-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    shareUrlType === 'netlify'
                      ? 'bg-neutral-950 text-white shadow-sm scale-102'
                      : 'text-neutral-500 hover:text-neutral-800 hover:bg-white/40'
                  }`}
                >
                  Netlify (Ana Link)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShareUrlType('system');
                    navigator.clipboard.writeText(systemUrl);
                    showToast('Bulut Test linki kopyalandı!', 'success');
                  }}
                  className={`flex-1 py-2 px-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    shareUrlType === 'system'
                      ? 'bg-neutral-950 text-white shadow-sm scale-102'
                      : 'text-neutral-500 hover:text-neutral-800 hover:bg-white/40'
                  }`}
                >
                  Bulut Test (Eşitleme)
                </button>
              </div>

              <p className="text-emerald-600 font-bold text-xs mb-3 bg-emerald-50 px-3 py-1.5 rounded-full border border-emerald-100">
                ✓ {shareUrlType === 'netlify' ? 'Netlify' : 'Bulut Test'} Linki Kopyalandı!
              </p>
              
              <div className="bg-white p-4 rounded-3xl border border-neutral-100 shadow-[0_10px_40px_rgba(0,0,0,0.08)] mb-5 flex items-center justify-center bg-gradient-to-b from-white to-neutral-50">
                <QRCodeSVG value={activeShareUrl} size={180} level="H" includeMargin={true} className="rounded-xl overflow-hidden" />
              </div>

              <div className="flex w-full gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(activeShareUrl);
                    showToast('Seçilen link başarıyla kopyalandı!', 'success');
                  }}
                  className="flex-1 py-3.5 rounded-2xl bg-blue-500 hover:bg-blue-600 text-white font-bold active:scale-95 transition-all text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Link className="w-4 h-4" /> Linki Kopyala
                </button>
                <button
                  type="button"
                  onClick={() => setShowQRModal(false)}
                  className="flex-1 py-3.5 rounded-2xl bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold active:scale-95 transition-all text-xs cursor-pointer"
                >
                  Kapat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <PWAInstallModal
        isOpen={showPWAInstallModal}
        onClose={() => setShowPWAInstallModal(false)}
        onSuccess={() => {
          showToast('Sırça Akademi başarıyla kuruluyor!', 'success');
        }}
      />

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
