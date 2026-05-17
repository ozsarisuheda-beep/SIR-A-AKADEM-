import React from 'react';
import { BookOpen, Youtube, Instagram, ArrowRight, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';

interface AuthScreenProps {
  onLogin: () => void;
}

export default function AuthScreen({ onLogin }: AuthScreenProps) {
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const handleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      await onLogin();
    } catch (err: any) {
      if (err.code === 'auth/unauthorized-domain') {
        setError('Bu adres (domain) henüz Firebase panelinde yetkilendirilmemiş. Lütfen yöneticiye bildirin.');
      } else if (err.code === 'auth/popup-blocked') {
        setError('Tarayıcınız güvenlik sebebiyle açılır pencereyi engelledi. Lütfen Safari/Chrome ayarlarından Pop-up\'lara izin verin veya linki normal Safari tarayıcısında açın.');
      } else {
        setError('Giriş yapılırken bir hata oluştu: ' + (err.message || 'Bilinmeyen hata'));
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
        <div className="relative mb-10 group">
          <div className="absolute -inset-1 bg-gradient-to-r from-blue-600 to-purple-600 rounded-3xl blur opacity-25 group-hover:opacity-50 transition duration-1000 group-hover:duration-200"></div>
          <div className="relative w-20 h-20 bg-neutral-900 rounded-3xl flex items-center justify-center text-white mx-auto shadow-2xl animate-float">
            <BookOpen className="w-10 h-10" />
          </div>
        </div>

        <h1 className="text-4xl md:text-5xl font-black tracking-widest mb-4 text-white flex gap-x-2 items-center justify-center drop-shadow-sm flex-wrap w-full text-center">
          <span>SIRÇA</span>
          <span className="opacity-80">AKADEMİ</span>
        </h1>
        
        <p className="text-neutral-400 mb-12 text-sm leading-relaxed font-medium">
          Geleceğin komiserleri için tasarlanmış, <br />
          <span className="text-white">en gelişmiş eğitim deneyimi.</span>
        </p>
        
        {error && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="mb-8 p-4 bg-red-500/10 text-red-200 text-xs rounded-2xl border border-red-500/20 font-medium"
          >
            {error}
          </motion.div>
        )}

        {/* Login Button */}
        <button
          onClick={handleLogin}
          disabled={loading}
          className="w-full relative group overflow-hidden bg-white py-5 px-8 rounded-2xl transition-all active:scale-[0.98] disabled:opacity-50"
        >
          <div className="absolute inset-0 bg-gradient-to-r from-blue-600 to-purple-600 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
          <div className="relative flex items-center justify-center space-x-3">
            {loading ? (
              <div className="w-5 h-5 border-2 border-neutral-300 border-t-neutral-900 rounded-full animate-spin" />
            ) : (
              <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="Google" />
            )}
            <span className="font-bold text-neutral-900 group-hover:text-white transition-colors">
              {loading ? 'Hazırlanıyor...' : 'Google ile Hemen Başla'}
            </span>
            {!loading && <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-white group-hover:translate-x-1 transition-all" />}
          </div>
        </button>

        {/* Social Links */}
        <div className="mt-12 pt-8 border-t border-white/5 flex items-center justify-center space-x-10">
          <a 
            href="https://youtube.com/@komiserimpaemisyon?si=8HsDpooY-ZPCEk0F" 
            target="_blank" 
            rel="noopener noreferrer"
            className="group flex flex-col items-center space-y-2"
          >
            <div className="p-3 rounded-2xl bg-white/5 group-hover:bg-red-600/10 transition-all duration-300">
              <Youtube className="w-6 h-6 text-neutral-500 group-hover:text-red-500 transition-colors" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-600 group-hover:text-neutral-400 transition-colors">YouTube</span>
          </a>
          <a 
            href="https://www.instagram.com/komiserimpaemisyon?igsh=MWJkNGpweTY0YWo4cw==" 
            target="_blank" 
            rel="noopener noreferrer"
            className="group flex flex-col items-center space-y-2"
          >
            <div className="p-3 rounded-2xl bg-white/5 group-hover:bg-pink-600/10 transition-all duration-300">
              <Instagram className="w-6 h-6 text-neutral-500 group-hover:text-pink-500 transition-colors" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-600 group-hover:text-neutral-400 transition-colors">Instagram</span>
          </a>
        </div>
        
        <p className="mt-10 text-[9px] font-bold text-neutral-600 uppercase tracking-widest">
          © 2026 SIRÇA AKADEMİ • TÜM HAKLARI SAKLIDIR
        </p>
      </motion.div>
    </div>
  );
}
