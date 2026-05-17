import React, { useState, useEffect } from 'react';
import { UserProfile } from '../types';
import { BookOpen, Shield, LogOut, User as UserIcon, Link, XCircle, Maximize2, Minimize2, Trophy, Puzzle } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import NotificationBell from './NotificationBell';

interface NavbarProps {
  userProfile: UserProfile | null;
  onLogout: () => void;
  activeTab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop';
  setActiveTab: (tab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop') => void;
  graduationBadgeCount?: number;
  onHome?: () => void;
  onNotificationClick: (notification: any) => void;
}

export default function Navbar({ userProfile, onLogout, activeTab, setActiveTab, graduationBadgeCount, onHome, onNotificationClick }: NavbarProps) {
  const { theme } = useTheme();
  const [isScrolled, setIsScrolled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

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
    alert('Uygulamanın genel paylaşım linki kopyalandı!');
  };

  return (
    <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
      isScrolled 
        ? 'bg-white/90 backdrop-blur-lg shadow-lg border-b border-neutral-200 py-1' 
        : 'bg-white border-b border-neutral-100 py-2'
    }`}>
      <div className="max-w-7xl mx-auto px-2 md:px-4 h-11 md:h-12 flex items-center gap-1 md:gap-4">
        {/* Logo */}
        <button 
          onClick={onHome}
          className="flex items-center space-x-1.5 md:space-x-2 cursor-pointer hover:opacity-80 transition-all duration-75 active:scale-95 text-left shrink-0"
        >
          <div className={`w-7 h-7 md:w-8 h-8 ${theme.bg} rounded-lg flex items-center justify-center text-white shrink-0 shadow-lg ${theme.shadow}`}>
            <BookOpen className="w-4 h-4 md:w-5 md:h-5" />
          </div>
          <span className="font-black text-sm md:text-xl tracking-widest text-neutral-900 uppercase whitespace-nowrap">
            SIRÇA <span className={`${theme.text} opacity-60`}>AKADEMİ</span>
          </span>
        </button>
        
        {/* Scrollable Tabs */}
        <div className="flex-1 flex items-center space-x-1 overflow-x-auto no-scrollbar py-0.5">
          <button
            onClick={() => setActiveTab('courses')}
            className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-[10px] md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
              activeTab === 'courses' ? 'bg-neutral-100 text-neutral-900' : 'text-neutral-500 hover:text-neutral-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 md:w-4 h-4" />
            <span className="hidden sm:inline">Derslerim</span>
          </button>
          
          <button
            onClick={() => setActiveTab('wrong-answers')}
            className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-[10px] md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
              activeTab === 'wrong-answers' ? 'bg-red-50 text-red-600' : 'text-neutral-500 hover:text-neutral-900'
            }`}
          >
            <XCircle className="w-3.5 h-3.5 md:w-4 h-4" />
            <span className="hidden sm:inline">Yanlışlarım</span>
          </button>

          {(userProfile?.role === 'admin' || userProfile?.hasKidsWorkshopAccess) && (
            <button
              onClick={() => setActiveTab('kids-workshop')}
              className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-[10px] md:text-sm font-medium transition-all duration-75 active:scale-95 flex items-center space-x-1 shrink-0 ${
                activeTab === 'kids-workshop' ? 'bg-amber-100 text-amber-700' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              <Puzzle className="w-3.5 h-3.5 md:w-4 h-4" />
              <span className="hidden sm:inline">Çocuk Atölyesi</span>
            </button>
          )}

          {userProfile?.role === 'admin' && (
            <div className="flex items-center space-x-1 shrink-0">
              <button
                onClick={() => setActiveTab('admin')}
                className={`px-2 py-1.5 md:px-4 md:py-2 rounded-full text-[10px] md:text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-1 ${
                  activeTab === 'admin' 
                    ? 'bg-neutral-900 text-white shadow-md' 
                    : 'bg-primary/10 text-primary hover:bg-primary/20'
                }`}
              >
                <Shield className="w-3.5 h-3.5 md:w-4 h-4" />
                <span className="hidden sm:inline">Panel</span>
              </button>
              <button
                onClick={copyShareLink}
                className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-full transition-all duration-75 active:scale-90"
              >
                <Link className="w-3.5 h-3.5 md:w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Global Actions */}
        <div className="flex items-center space-x-0.5 md:space-x-4 shrink-0">
          <NotificationBell 
            userProfile={userProfile} 
            activeTab={activeTab} 
            onNotificationClick={onNotificationClick}
          />

          <button 
            onClick={toggleFullscreen}
            className="w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-neutral-900 transition-all duration-75 active:scale-90 rounded-full hover:bg-neutral-100"
            title={isFullscreen ? "Tam Ekrandan Çık" : "Tam Ekran Yap"}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4 md:w-5 md:h-5" /> : <Maximize2 className="w-4 h-4 md:w-5 md:h-5" />}
          </button>
          
          <div className="hidden md:flex items-center space-x-2 px-2 py-1 bg-neutral-50 rounded-full border border-neutral-100">
            <div className="w-6 h-6 bg-white rounded-full flex items-center justify-center shadow-sm border border-neutral-100">
              <UserIcon className="w-3.5 h-3.5 text-neutral-400" />
            </div>
            <p className="text-[10px] font-semibold leading-none hidden lg:block">{userProfile?.displayName}</p>
          </div>

          <button
            onClick={onLogout}
            className="w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-red-500 transition-all duration-75 active:scale-90 rounded-full hover:bg-red-50"
            title="Çıkış Yap"
          >
            <LogOut className="w-4 h-4 md:w-5 md:h-5" />
          </button>
        </div>
      </div>
    </nav>
  );
}
