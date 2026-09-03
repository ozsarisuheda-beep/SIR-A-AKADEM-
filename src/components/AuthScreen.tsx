import React from 'react';
import { BookOpen, Youtube, Instagram, ArrowRight, Sparkles, Download } from 'lucide-react';
import { motion } from 'motion/react';
import { triggerDirectInstall, getActivePromptEvent } from '../lib/force-install';

interface AuthScreenProps {
  onLogin: () => void;
}

export default function AuthScreen({ onLogin }: AuthScreenProps) {
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [isStandalone, setIsStandalone] = React.useState(false);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsStandalone(
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as any).standalone === true ||
        document.referrer.includes('android-app://')
      );
    }
  }, []);

  const handleInstallPWA = async () => {
    let promptEvent = getActivePromptEvent();
    if (promptEvent && typeof promptEvent.prompt === 'function') {
      triggerDirectInstall(
        () => console.log('[AuthScreen] PWA installed'),
        () => console.log('[AuthScreen] PWA cancelled'),
        () => window.dispatchEvent(new CustomEvent('open-pwa-install-modal'))
      );
    } else {
      window.dispatchEvent(new CustomEvent('open-pwa-install-modal'));
    }
  };

  const handleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      // Call onLogin immediately to preserve user gesture context on mobile browsers
      await onLogin();
    } catch (err: any) {
      const errMsg = err?.message || err?.code || String(err);
      if (errMsg.includes('unauthorized-domain') || err?.code === 'auth/unauthorized-domain') {
        setError('Bu adres (domain) henüz Firebase panelinde yetkilendirilmemiş. Lütfen yöneticiye bildirin.');
      } else if (errMsg.includes('popup-blocked') || err?.code === 'auth/popup-blocked') {
        setError('Tarayıcınız güvenlik sebebiyle açılır pencereyi engelledi. Lütfen Chrome/Samsung Internet ayarlarından Pop-up\'lara izin verin.');
      } else if (errMsg.includes('popup-closed-by-user') || err?.code === 'auth/popup-closed-by-user') {
        setError('Giriş penceresi kapatıldı. Lütfen Google ile Giriş butonuna tekrar dokunun.');
      } else {
        setError(errMsg.replace('Firebase: ', ''));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen mesh-gradient flex items-center justify-center p-6 relative overflow-hidden">
      {/* Decorative elements for atmosphere */}
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-500/10 rounded-full blur-[120px]" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-500/10 rounded-full blur-[120px]" />

      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
        className="max-w-md w-full glass-card p-12 rounded-[3rem] relative z-10"
      >
        {/* Animated Badge */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.4 }}
          className="inline-flex items-center space-x-2 bg-white/10 px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-[0.2em] text-blue-400 mb-8 border border-white/5"
        >
          <Sparkles className="w-3 h-3" />
          <span>Yeni Nesil Eğitim Platformu</span>
        </motion.div>

        {/* Logo Section */}
        <div className="relative mb-6 sm:mb-10 group flex justify-center">
          <div className="absolute -inset-1 bg-gradient-to-r from-blue-600 to-purple-600 rounded-3xl blur opacity-25 group-hover:opacity-50 transition duration-1000 group-hover:duration-200"></div>
          <div className="relative w-16 h-16 sm:w-20 sm:h-20 bg-neutral-900 rounded-2xl sm:rounded-3xl flex items-center justify-center text-white shadow-2xl animate-float border border-white/10" style={{ backgroundColor: '#171717', color: '#ffffff' }}>
            <BookOpen className="w-8 h-8 sm:w-10 sm:h-10 text-blue-400" />
          </div>
        </div>

        <h1 className="text-3xl sm:text-5xl font-black tracking-widest mb-3 sm:mb-4 text-white flex gap-x-2 items-center justify-center drop-shadow-sm flex-wrap w-full text-center" style={{ color: '#ffffff' }}>
          <span>SIRÇA</span>
          <span className="opacity-80">AKADEMİ</span>
        </h1>
        
        <p className="text-neutral-400 mb-6 sm:mb-10 text-xs sm:text-sm leading-relaxed font-medium" style={{ color: '#94a3b8' }}>
          Geleceğin komiserleri için tasarlanmış, <br />
          <span className="text-white font-semibold" style={{ color: '#ffffff' }}>en gelişmiş eğitim deneyimi.</span>
        </p>
        
        {error && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="mb-6 p-4 bg-red-500/10 text-red-200 text-xs rounded-2xl border border-red-500/20 font-medium text-center"
            style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#fca5a5', borderColor: 'rgba(239, 68, 68, 0.2)' }}
          >
            {error}
          </motion.div>
        )}

        {/* Login Button */}
        <button
          onClick={handleLogin}
          disabled={loading}
          className="w-full relative group overflow-hidden py-4 sm:py-5 px-6 sm:px-8 rounded-2xl transition-all active:scale-[0.98] disabled:opacity-50 shadow-xl cursor-pointer"
          style={{ backgroundColor: '#ffffff', color: '#0f172a' }}
        >
          <div className="absolute inset-0 bg-gradient-to-r from-blue-600 to-purple-600 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
          <div className="relative flex items-center justify-center space-x-3">
            {loading ? (
              <div className="w-5 h-5 border-2 border-neutral-300 border-t-neutral-900 rounded-full animate-spin" />
            ) : (
              <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="Google" />
            )}
            <span className="font-bold text-neutral-900 group-hover:text-white transition-colors text-sm sm:text-base" style={{ color: '#0f172a' }}>
              {loading ? 'Hazırlanıyor...' : 'Google ile Hemen Başla'}
            </span>
            {!loading && <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-white group-hover:translate-x-1 transition-all" style={{ color: '#64748b' }} />}
          </div>
        </button>

        {!isStandalone && (
          <button
            onClick={handleInstallPWA}
            className="w-full mt-3 py-3.5 px-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-extrabold text-xs uppercase tracking-wider transition-all flex items-center justify-center space-x-2 cursor-pointer shadow-sm active:scale-[0.98]"
          >
            <Download className="w-4 h-4 text-amber-400" />
            <span>Uygulamayı Cihaza Yükle (PWA)</span>
          </button>
        )}

        {/* Social Links */}
        <div className="mt-8 sm:mt-12 pt-6 sm:pt-8 border-t border-white/10 flex items-center justify-center space-x-8 sm:space-x-10" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
          <a 
            href="https://youtube.com/@komiserimpaemisyon?si=8HsDpooY-ZPCEk0F" 
            target="_blank" 
            rel="noopener noreferrer"
            className="group flex flex-col items-center space-y-2 no-underline"
            style={{ textDecoration: 'none', color: '#94a3b8' }}
          >
            <div className="p-3 rounded-2xl bg-white/5 group-hover:bg-red-600/10 transition-all duration-300 border border-white/5" style={{ backgroundColor: 'rgba(255,255,255,0.05)' }}>
              <Youtube className="w-5 h-5 sm:w-6 sm:h-6 text-neutral-400 group-hover:text-red-500 transition-colors" style={{ color: '#94a3b8' }} />
            </div>
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-400 group-hover:text-white transition-colors" style={{ color: '#94a3b8' }}>YouTube</span>
          </a>
          <a 
            href="https://www.instagram.com/komiserimpaemisyon?igsh=MWJkNGpweTY0YWo4cw==" 
            target="_blank" 
            rel="noopener noreferrer"
            className="group flex flex-col items-center space-y-2 no-underline"
            style={{ textDecoration: 'none', color: '#94a3b8' }}
          >
            <div className="p-3 rounded-2xl bg-white/5 group-hover:bg-pink-600/10 transition-all duration-300 border border-white/5" style={{ backgroundColor: 'rgba(255,255,255,0.05)' }}>
              <Instagram className="w-5 h-5 sm:w-6 sm:h-6 text-neutral-400 group-hover:text-pink-500 transition-colors" style={{ color: '#94a3b8' }} />
            </div>
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-400 group-hover:text-white transition-colors" style={{ color: '#94a3b8' }}>Instagram</span>
          </a>
        </div>
        
        <p className="mt-8 sm:mt-10 text-[9px] font-bold text-neutral-500 uppercase tracking-widest text-center" style={{ color: '#64748b' }}>
          © 2026 SIRÇA AKADEMİ • TÜM HAKLARI SAKLIDIR
        </p>
      </motion.div>
    </div>
  );
}
