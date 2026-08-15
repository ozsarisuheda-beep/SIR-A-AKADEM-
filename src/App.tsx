/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import { auth, db, googleProvider, OperationType, handleFirestoreError, isQuotaExceeded, getContentVersions } from './firebase';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, collection, query, where, getDocs, getDocsFromCache, getDocsFromServer, orderBy, collectionGroup, Timestamp, limit } from 'firebase/firestore';
import { UserProfile, Course, Lesson, Question, AppNotification } from './types';
import { BookOpen, Shield, LogOut, User as UserIcon, CheckCircle, XCircle, ChevronRight, ChevronLeft, ChevronDown, Play, Plus, Trash2, Upload, Users, Settings, Puzzle, RefreshCw, FileText, Printer, Download, Loader2, Folder, FolderOpen, Layers } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { handleBulkLessonExport, handleCompoundLessonExport } from './lib/exportUtils';

// Components
import Navbar from './components/Navbar';
import CourseList from './components/CourseList';
import AuthScreen from './components/AuthScreen';
import PWAInstallModal from './components/PWAInstallModal';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { triggerDirectInstall, getActivePromptEvent } from './lib/force-install';

// Lazy Loaded Components
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const LessonView = lazy(() => import('./components/LessonView'));
const WrongAnswers = lazy(() => import('./components/WrongAnswers'));
const KidsWorkshop = lazy(() => import('./components/KidsWorkshop'));
const VisualWorkshop = lazy(() => import('./components/VisualWorkshop'));
const VocabWorkshop = lazy(() => import('./components/VocabWorkshop'));

// Loading Fallback Component
const PageLoader = () => (
  <div className="flex flex-col items-center justify-center min-h-[50vh] text-blue-600">
    <Loader2 className="w-12 h-12 animate-spin mb-4" />
    <p className="text-sm font-bold uppercase tracking-widest text-slate-500">Yükleniyor...</p>
  </div>
);

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

function AppContent() {
  const { theme, setThemeById, currentThemeId } = useTheme();
  const [showPWAInstallModal, setShowPWAInstallModal] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [graduationBadgeCount, setGraduationBadgeCount] = useState(0);
  const [lastGraduationReadAt, setLastGraduationReadAt] = useState<number>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('lastGraduationReadAt');
      return saved ? parseInt(saved) : Date.now();
    }
    return Date.now();
  });
  const [activeTab, setActiveTab] = useState<'courses' | 'admin' | 'wrong-answers' | 'kids-workshop' | 'visual-workshop' | 'vocab-workshop'>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = (localStorage.getItem('activeTab') as any);
      return saved || 'courses';
    }
    return 'courses';
  });

  const [isCourseDescExpanded, setIsCourseDescExpanded] = useState(false);

  useEffect(() => {
    if (userProfile && userProfile.role !== 'admin' && activeTab === 'visual-workshop') {
      setActiveTab('courses');
    }
  }, [userProfile, activeTab]);

  // Pull to Refresh state definitions for multi-device instant sync
  const [startY, setStartY] = useState<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      // Do not allow pull to refresh if Sırça Test Player is active or body scroll is locked
      if ((window as any).isSircaTestPlayerActive || document.body.style.overflow === 'hidden') {
        setStartY(null);
        return;
      }
      // Trigger only at the top of page scroll
      if (window.scrollY === 0) {
        setStartY(e.touches[0].clientY);
      } else {
        setStartY(null);
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if ((window as any).isSircaTestPlayerActive || document.body.style.overflow === 'hidden') {
        return;
      }
      if (startY === null || isSyncing) return;
      const currentY = e.touches[0].clientY;
      const distance = currentY - startY;
      
      if (distance > 0) {
        // Dragging downwards
        setPullDistance(Math.min(distance * 0.4, 120)); // Soft resistance index
      }
    };

    const handleTouchEnd = async () => {
      if (startY === null || isSyncing) return;
      
      if (pullDistance > 75) {
        setIsSyncing(true);
        setPullDistance(80); // Keep loading bar pinned
        
        try {
          const { clearLocalCacheButKeepAuth } = await import('./firebase');
          clearLocalCacheButKeepAuth();
          
          const { getGlobalContentVersion } = await import('./firebase');
          await getGlobalContentVersion(true); // Force parameter makes it check Firestore immediately
          
          setTimeout(() => {
            window.location.reload();
          }, 1000);
        } catch (error) {
          console.error("Manual refresh gesture error:", error);
          setIsSyncing(false);
          setPullDistance(0);
        }
      } else {
        setPullDistance(0);
      }
      setStartY(null);
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [startY, pullDistance, isSyncing]);


  // Auto check for updates on PWA when app gains focus or visibility state changes to visible
  useEffect(() => {
    const handleUpdateCheck = async () => {
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          if (registration) {
            await registration.update();
            console.log('[SW] Update check completed.');
          }
        } catch (err) {
          console.warn('[SW update check failed]', err);
        }
      }
    };

    // Check once state loaded
    handleUpdateCheck();

    // Setup an interval to check every 15 minutes to guarantee background updates
    const intervalId = setInterval(() => {
      handleUpdateCheck();
    }, 15 * 60 * 1000);

    // Check when user switches back to tab or unlocks tablet
    const visibilityHandler = () => {
      if (document.visibilityState === 'visible') {
        handleUpdateCheck();
      }
    };
    
    document.addEventListener('visibilitychange', visibilityHandler);
    window.addEventListener('focus', handleUpdateCheck);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', visibilityHandler);
      window.removeEventListener('focus', handleUpdateCheck);
    };
  }, []);

  useEffect(() => {
    if (userProfile?.colorPalette && userProfile.colorPalette !== currentThemeId) {
      setThemeById(userProfile.colorPalette);
    }
  }, [userProfile?.colorPalette]);

  // Save theme to Firestore when changed manually with a small debounce to save quota
  useEffect(() => {
    if (user && userProfile && currentThemeId && userProfile.colorPalette !== currentThemeId) {
      const timer = setTimeout(async () => {
        try {
          await setDoc(doc(db, 'users', user.uid), { colorPalette: currentThemeId }, { merge: true });
          // Update local profile to stay in sync and prevent further triggers
          setUserProfile(prev => prev ? { ...prev, colorPalette: currentThemeId } : null);
        } catch (error) {
          console.error("Error saving theme preference:", error);
        }
      }, 2000); // 2 second debounce
      
      return () => clearTimeout(timer);
    }
  }, [currentThemeId, user?.uid]); // Watch theme and user ID change

  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(20)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AppNotification));
      setNotifications(docs);
    }, (error) => {
      console.warn("Notifications sync failed", error);
    });
    return () => unsubscribe();
  }, [user]);

  const [selectedCourse, setSelectedCourse] = useState<Course | null>(() => {
    if (typeof localStorage !== 'undefined') {
      try {
        const saved = localStorage.getItem('selectedCourse');
        return saved ? JSON.parse(saved) : null;
      } catch (e) {
        console.warn("Course parse error", e);
        return null;
      }
    }
    return null;
  });

  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(() => {
    if (typeof localStorage !== 'undefined') {
      try {
        const saved = localStorage.getItem('selectedLesson');
        return saved ? JSON.parse(saved) : null;
      } catch (e) {
        console.warn("Lesson parse error", e);
        return null;
      }
    }
    return null;
  });
  const [selectedTestIdForLesson, setSelectedTestIdForLesson] = useState<string | null>(null);
  // Persist states & Sync with History API for Hardware Back Button
  useEffect(() => {
    localStorage.setItem('activeTab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    if (selectedCourse) {
      try {
        localStorage.setItem('selectedCourse', JSON.stringify(selectedCourse));
      } catch (e) {
        console.warn('Failed to save selectedCourse to localStorage. Quota exceeded?', e);
        try {
          localStorage.setItem('selectedCourse', JSON.stringify({
            id: selectedCourse.id,
            title: selectedCourse.title,
            description: selectedCourse.description
          }));
        } catch (e2) {}
      }
    } else {
      localStorage.removeItem('selectedCourse');
    }
  }, [selectedCourse]);

  useEffect(() => {
    if (selectedLesson) {
      try {
        localStorage.setItem('selectedLesson', JSON.stringify(selectedLesson));
      } catch (e) {
        console.warn('Failed to save selectedLesson to localStorage. Quota exceeded?', e);
        try {
          // Fallback to storing just the bare minimum to prevent quota issues if it's bloated with questions
          localStorage.setItem('selectedLesson', JSON.stringify({
            id: selectedLesson.id,
            title: selectedLesson.title,
            courseId: selectedLesson.courseId,
            isShortcut: selectedLesson.isShortcut,
            shortcutTo: selectedLesson.shortcutTo
          }));
        } catch (e2) {
          console.warn('Even fallback save failed', e2);
        }
      }
    } else {
      localStorage.removeItem('selectedLesson');
    }
  }, [selectedLesson]);

  // INITIALIZE HISTORY
  useEffect(() => {
    if (window.history.state === null) {
      window.history.replaceState({ depth: 0, view: 'root' }, '');
    }
  }, []);

  // HANDLE HARDWARE BACK BUTTON
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state;
      
      // If we have a view state, sync to it
      if (state && state.view) {
        if (state.view === 'root') {
          setSelectedLesson(null);
          setSelectedCourse(null);
          setActiveTab('courses');
        } else if (state.view === 'course') {
          setSelectedLesson(null);
        } else if (state.view === 'lesson') {
          // Stay in lesson
        } else if (['admin', 'wrong-answers', 'graduation-wall', 'visual-workshop'].includes(state.view)) {
          setActiveTab(state.view as any);
          setSelectedLesson(null);
          setSelectedCourse(null);
        }
      } else {
        // Fallback for empty history state (hardware back button on some browsers)
        if (selectedLesson) {
          setSelectedLesson(null);
        } else if (selectedCourse) {
          setSelectedCourse(null);
        } else if (activeTab !== 'courses') {
          setActiveTab('courses');
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [selectedLesson, selectedCourse, activeTab]);

  // NAVIGATION WRAPPERS
  const navigateToTab = (tab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop' | 'visual-workshop' | 'vocab-workshop') => {
    if (activeTab !== tab) {
      const depth = (window.history.state?.depth || 0) + 1;
      window.history.pushState({ depth, view: tab }, '');
      setActiveTab(tab);
      if (tab !== 'courses') {
        setSelectedCourse(null);
        setSelectedLesson(null);
      }
    }
  };

  const navigateToCourse = (course: Course | null) => {
    if (course) {
      window.history.pushState({ depth: (window.history.state?.depth || 0) + 1, view: 'course' }, '');
      setSelectedCourse(course);
      setIsCourseDescExpanded(false);
    } else {
      setSelectedCourse(null);
      // Try to go back in history to keep it clean, but we've already updated state for reliability
      if (window.history.length > 1) {
        try {
          window.history.back();
        } catch (e) {
          console.warn("History back failed", e);
        }
      }
    }
  };


  const navigateToLesson = (lesson: Lesson | null) => {
    if (lesson) {
      window.history.pushState({ depth: (window.history.state?.depth || 0) + 1, view: 'lesson' }, '');
      setSelectedLesson(lesson);
    } else {
      setSelectedLesson(null);
      // Try to go back in history to keep it clean, but we've already updated state for reliability
      if (window.history.length > 1) {
        try {
          window.history.back();
        } catch (e) {
          console.warn("History back failed", e);
        }
      }
    }
  };

  const handleResetNavigation = () => {
    if (selectedLesson || selectedCourse || activeTab !== 'courses') {
      // Go back to root in one step if possible, or just clear state
      // For simplicity, we just clear and let the user decide if they want to clear history
      setSelectedCourse(null);
      setSelectedLesson(null);
      setActiveTab('courses');
      window.history.pushState({ depth: window.history.state?.depth + 1, view: 'root' }, '');
    }
  };

  const handleNotificationClick = async (notification: any) => {
    try {
      const { relatedId, courseId, lessonId } = notification;

      // If we have course context in notification, try to navigate there
      if (courseId) {
        // Find course data if possible or just navigate with ID
        // For simplicity, we'll just set the courseId context
        const courseDoc = await getDoc(doc(db, 'courses', courseId));
        if (courseDoc.exists()) {
          setSelectedCourse({ id: courseDoc.id, ...courseDoc.data() } as Course);
        }
      }

      // If we have full path, use it directly
      if (courseId && lessonId && relatedId) {
        const docRef = doc(db, 'courses', courseId, 'lessons', lessonId, 'questions', relatedId);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          // Question found, but discussion view is removed. 
          // You might want to navigate to the lesson instead or just alert.
          alert("Soru bulundu. Konu üzerinden incelenebilir.");
          return;
        }
      }

      // Fallback: search by id using collectionGroup
      const qRef = query(collectionGroup(db, 'questions'), where('id', '==', relatedId));
      const qSnap = await getDocs(qRef);
      
      if (!qSnap.empty) {
        alert("Soru bulundu. Konu üzerinden incelenebilir.");
      } else {
        alert("Soru bulunamadı. Silinmiş olabilir.");
      }
    } catch (error) {
      console.error("Error fetching question for notification:", error);
    }
  };

  const [firestoreStatus, setFirestoreStatus] = useState<{type: 'quota' | 'connection', msg: string} | null>(null);

  useEffect(() => {
    const handleQuota = (e: any) => {
      // Silenced quota warning per user request to allow cached test solving without interruption modal
      console.warn('Firestore Quota Exceeded - Silencing modal for cached usage');
    };
    const handleConnection = (e: any) => {
      setFirestoreStatus({ type: 'connection', msg: 'Veritabanı bağlantısı kurulamıyor. İnternet bağlantınızı kontrol edin veya tarayıcıyı yenileyin.' });
    };

    window.addEventListener('firestore-quota-exceeded', handleQuota);
    window.addEventListener('firestore-connection-error', handleConnection);
    
    // Check initial global state
    if (isQuotaExceeded) {
      handleQuota(null);
    }
    
    return () => {
      window.removeEventListener('firestore-quota-exceeded', handleQuota);
      window.removeEventListener('firestore-connection-error', handleConnection);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        try {
          const isAdmin = currentUser.email?.toLowerCase() === "asirca21.donem@gmail.com";
          
          let userDoc;
          try {
            userDoc = await Promise.race([
              getDoc(doc(db, 'users', currentUser.uid)),
              new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))
            ]) as any;
          } catch (e) {
            console.warn("Firestore fetch failed (Quota or Connection)", e);
          }
          
          if (userDoc && userDoc.exists && userDoc.exists()) {
            const data = userDoc.data() as UserProfile;
            // Force admin role if email matches but role is 'user'
            if (isAdmin && (data.role !== 'admin' || !data.hasAiAccess || !data.hasLiveAudioAccess)) {
              const updatedData = { 
                ...data, 
                role: 'admin' as const, 
                hasAiAccess: true, 
                hasLiveAudioAccess: true 
              };
              Promise.race([
                setDoc(doc(db, 'users', currentUser.uid), updatedData, { merge: true }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))
              ]).catch(() => {});
              setUserProfile(updatedData);
            } else {
              setUserProfile(data);
            }
          } else {
            // Create profile
            const newProfile: UserProfile = {
              uid: currentUser.uid,
              email: currentUser.email || '',
              displayName: currentUser.displayName || 'Kullanıcı',
              role: isAdmin ? 'admin' : 'user',
              hasAiAccess: isAdmin ? true : false,
              hasLiveAudioAccess: isAdmin ? true : false
            };
            Promise.race([
              setDoc(doc(db, 'users', currentUser.uid), newProfile),
              new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))
            ]).catch(() => {});
            setUserProfile(newProfile);
          }
          
          if (isAdmin) {
            setActiveTab('admin');
          }
        } catch (error: any) {
          if (error?.message?.includes('Quota') || String(error).includes('Quota') || error?.message?.includes('offline')) {
            console.warn("Firestore access hindered (Quota or Offline)! Falling back to local auth profile.");
            const isAdmin = currentUser.email?.toLowerCase() === "asirca21.donem@gmail.com";
            setUserProfile({
              uid: currentUser.uid,
              email: currentUser.email || '',
              displayName: currentUser.displayName || 'Kullanıcı',
              role: isAdmin ? 'admin' : 'user',
              hasAiAccess: isAdmin ? true : false,
              hasLiveAudioAccess: isAdmin ? true : false
            });
            if (isAdmin) {
              setActiveTab('admin');
            }
          } else {
            try {
              handleFirestoreError(error, OperationType.GET, `users/${currentUser.uid}`);
            } catch (err) {
              console.error(err);
            }
          }
        }
      } else {
        setUserProfile(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: any) {
      console.error("Login error:", error);
      if (error?.code === 'auth/popup-blocked') {
        throw new Error("Tarayıcınız güvenlik sebebiyle açılır pencereyi engelledi. Lütfen Chrome tarayıcısında pop-up izni verin veya varsayılan Chrome tarayıcısında açın.");
      } else if (error?.code === 'auth/popup-closed-by-user') {
        throw new Error("Giriş penceresi kapatıldı. Lütfen tekrar deneyin.");
      } else if (error?.code === 'auth/unauthorized-domain') {
        throw new Error("Bu adres henüz Firebase panelinde yetkilendirilmemiş.");
      } else {
        throw error;
      }
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setSelectedCourse(null);
      setSelectedLesson(null);
      setActiveTab('courses');
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
          className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full"
        />
      </div>
    );
  }



  if (!user) {
    return <AuthScreen onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 font-sans">
      <PWAInstallModal
        isOpen={showPWAInstallModal}
        onClose={() => setShowPWAInstallModal(false)}
      />
      {/* Pull To Refresh Loader Visual Block */}
      {pullDistance > 0 && (
        <div 
          style={{ height: `${pullDistance}px` }}
          className="fixed top-0 left-0 right-0 z-[9999] bg-gradient-to-b from-amber-500/10 to-transparent flex items-center justify-center overflow-hidden transition-all duration-75 pointer-events-none"
        >
          <div className="bg-white border border-amber-200 shadow-2xl px-5 py-2.5 rounded-full flex items-center space-x-2.5 backdrop-blur-md">
            <RefreshCw className={`w-3.5 h-3.5 text-amber-600 ${isSyncing ? 'animate-spin' : ''}`} style={{ transform: isSyncing ? undefined : `rotate(${pullDistance * 3.5}deg)` }} />
            <span className="text-[9px] font-black text-neutral-800 uppercase tracking-widest leading-none select-none">
              {isSyncing ? 'Sırça Önbelleği Eşitleniyor...' : 'Eşitlemek İçin Kaydır'}
            </span>
          </div>
        </div>
      )}

      <Navbar 
        userProfile={userProfile} 
        onLogout={handleLogout} 
        activeTab={activeTab} 
        setActiveTab={navigateToTab} 
        graduationBadgeCount={graduationBadgeCount}
        onHome={handleResetNavigation}
        onNotificationClick={handleNotificationClick}
      />

      <AnimatePresence>
        {firestoreStatus && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] flex items-center justify-center p-6 bg-black/60 backdrop-blur-md"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-white rounded-[4rem] p-10 max-w-md w-full shadow-2xl border border-neutral-100 text-center space-y-8"
            >
              <div className={`w-20 h-20 mx-auto rounded-[2rem] flex items-center justify-center ${firestoreStatus.type === 'quota' ? 'bg-orange-100 text-orange-600' : 'bg-red-100 text-red-600'}`}>
                {firestoreStatus.type === 'quota' ? <Shield className="w-10 h-10" /> : <XCircle className="w-10 h-10" />}
              </div>
              <div className="space-y-3">
                <h3 className="text-2xl font-black text-neutral-900 leading-tight uppercase tracking-tight">
                  {firestoreStatus.type === 'quota' ? 'KOTA SINIRINA ULAŞILDI' : 'BAĞLANTI HATASI'}
                </h3>
                <p className="text-neutral-500 text-sm font-medium leading-relaxed">
                  {firestoreStatus.msg}
                </p>
              </div>
              <div className="flex flex-col space-y-4">
                <button 
                  onClick={() => window.location.reload()}
                  className="w-full py-5 bg-neutral-900 text-white rounded-3xl font-black text-xs uppercase tracking-widest hover:bg-neutral-800 transition-all shadow-xl shadow-neutral-200 active:scale-95"
                >
                  Sistemi Yenile
                </button>
                <button 
                   onClick={() => setFirestoreStatus(null)}
                   className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest hover:text-neutral-600"
                >
                  Uyarıyı Kapat (Sadece Görüntüle)
                </button>
                {firestoreStatus.type === 'quota' && (
                  <div className="pt-4 border-t border-neutral-100">
                    <p className="text-[9px] text-neutral-400 font-bold uppercase tracking-widest leading-normal">
                      Ücretsiz Google Cloud Firestore kotası günlük limitine ulaştı. 
                      <br/>Veriler yarın sabah TR saati ile (00:00-03:00) sıfırlanacaktır.
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>


      <main className={`flex-grow pt-24 pb-24 md:pb-12 ${activeTab === 'admin' ? 'w-full px-0 md:px-6 lg:px-8' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'}`}>
        <Suspense fallback={<PageLoader />}>
          <AnimatePresence mode="wait">
            {activeTab === 'admin' && userProfile?.role === 'admin' ? (
              <motion.div
                key="admin"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <AdminPanel />
              </motion.div>
            ) : activeTab === 'wrong-answers' ? (
              <motion.div
                key="wrong-answers"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <WrongAnswers userProfile={userProfile} />
              </motion.div>
            ) : activeTab === 'kids-workshop' ? (
              <motion.div
                key="kids-workshop"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <KidsWorkshop userProfile={userProfile} onBack={() => navigateToTab('courses')} />
              </motion.div>
            ) : activeTab === 'vocab-workshop' ? (
              <motion.div
                key="vocab-workshop"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <VocabWorkshop userProfile={userProfile} onBack={() => navigateToTab('courses')} />
              </motion.div>
            ) : (activeTab === 'visual-workshop' && userProfile?.role === 'admin') ? (
              <motion.div
                key="visual-workshop"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="w-full"
              >
                <VisualWorkshop userProfile={userProfile} />
              </motion.div>
            ) : (
              <motion.div
                key="courses"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                {!selectedCourse ? (
                  <CourseList onSelectCourse={navigateToCourse} />
                ) : !selectedLesson ? (
                  <div className="space-y-6 relative">
                    <div className="sticky top-11 md:top-12 z-40 pb-4 bg-neutral-50 flex items-center space-x-2">
                      <button 
                        onClick={() => navigateToCourse(null)}
                        className={`flex items-center ${theme.bg} ${theme.textColor} px-4 py-3 md:px-6 md:py-3 rounded-2xl hover:brightness-110 transition-all font-black text-[10px] md:text-xs uppercase tracking-widest shadow-xl ${theme.shadow} active:scale-95`}
                      >
                        <ChevronLeft className="w-4 h-4 mr-1 md:mr-2" />
                        Geri
                      </button>
                    </div>

                    <div className="bg-white p-3.5 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl shadow-sm border border-neutral-100 overflow-hidden">
                      <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight mb-2 uppercase break-words">{selectedCourse.title}</h1>
                      {selectedCourse.description && (
                        <div className="mb-6 sm:mb-8 relative">
                          <p className={`text-xs sm:text-sm md:text-base text-neutral-500 whitespace-pre-wrap leading-relaxed ${!isCourseDescExpanded ? 'line-clamp-2' : ''}`}>
                            {selectedCourse.description}
                          </p>
                          {selectedCourse.description.length > 130 && (
                            <button 
                              onClick={() => setIsCourseDescExpanded(!isCourseDescExpanded)}
                              className="text-indigo-600 hover:text-indigo-700 font-bold text-xs sm:text-sm mt-2 flex items-center transition-all active:scale-95"
                            >
                              {isCourseDescExpanded ? 'Gizle' : 'Devamını gör'}
                            </button>
                          )}
                        </div>
                      )}
                      <LessonList course={selectedCourse} onSelectLesson={navigateToLesson} userProfile={userProfile} />
                    </div>
                  </div>
                ) : (
                  <LessonView 
                    key={selectedLesson.id}
                    course={selectedCourse} 
                    lesson={selectedLesson} 
                    userProfile={userProfile}
                    onBack={() => {
                      setSelectedTestIdForLesson(null);
                      navigateToLesson(null);
                    }} 
                    onSelectLesson={navigateToLesson}
                    initialTestId={selectedTestIdForLesson || undefined}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </Suspense>
      </main>
    </div>
  );
}

function LessonList({ course, onSelectLesson, userProfile }: { course: Course, onSelectLesson: (l: Lesson) => void, userProfile: UserProfile | null }) {
  const { theme } = useTheme();
  const [lessons, setLessons] = useState<Lesson[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_lessons_${course.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [shortcutSubLessons, setShortcutSubLessons] = useState<Record<string, Lesson[]>>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_shortcuts_${course.id}`);
      return saved ? JSON.parse(saved) : {};
    }
    return {};
  });
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof localStorage !== 'undefined') {
      return !localStorage.getItem(`cache_lessons_${course.id}`);
    }
    return true;
  });
  const [expandedLessons, setExpandedLessons] = useState<Record<string, boolean>>({});
  const [expandingLessons, setExpandingLessons] = useState<Record<string, boolean>>({});
  const [exportingLessonId, setExportingLessonId] = useState<string | null>(null);
  const [userAccess, setUserAccess] = useState<Record<string, boolean>>(() => {
    if (typeof localStorage !== 'undefined' && userProfile) {
      const saved = localStorage.getItem(`cache_user_access_${userProfile.uid}`);
      return saved ? JSON.parse(saved) : {};
    }
    return {};
  });

  useEffect(() => {
    if (!userProfile || isQuotaExceeded) return;
    const accessQ = query(collection(db, 'users', userProfile.uid, 'access'), limit(100));
    const unsubscribeAccess = onSnapshot(accessQ, (snapshot) => {
      const map: Record<string, boolean> = {};
      snapshot.docs.forEach(doc => {
        map[doc.id] = doc.data().granted;
      });
      setUserAccess(map);
      localStorage.setItem(`cache_user_access_${userProfile.uid}`, JSON.stringify(map));
    }, (error) => {
      console.warn("Failed to fetch access due to Firebase error/quota", error);
    });
    return () => unsubscribeAccess();
  }, [userProfile?.uid]);

  useEffect(() => {
    let isMounted = true;

    const fetchLessons = async () => {
      const cached = localStorage.getItem(`cache_lessons_${course.id}`);
      if (cached && lessons.length === 0) {
        setLessons(JSON.parse(cached));
        setLoading(false);
      }

      const isAdmin = userProfile?.role === 'admin';
      
      // Versiyon kontrolü ve önbellek geçerliliği
      const versions = await getContentVersions(isAdmin);
      
      const coursePathKey = `courses_${course.id}`.replace(/\//g, '_');
      const globalSyncKey = 'global_sync';
      
      const remoteVersion = versions[coursePathKey] || 0;
      const globalRemoteVersion = versions[globalSyncKey] || 0;
      
      const localVersionKey = `cache_version_course_${course.id}`;
      const globalLocalVersionKey = `cache_global_version`;
      
      const localVersion = parseInt(localStorage.getItem(localVersionKey) || '0');
      const globalLocalVersion = parseInt(localStorage.getItem(globalLocalVersionKey) || '0');

      const isCacheValid = !isAdmin && 
                          localVersion > 0 &&
                          localVersion >= remoteVersion && 
                          globalLocalVersion >= globalRemoteVersion &&
                          !!cached;

      if (!cached) {
        setLoading(true);
      }

      try {
        const q = query(collection(db, 'courses', course.id, 'lessons'), limit(300));
        
        let snapshot;
        const { getDocsFromCache, getDocsFromServer, getDocs } = await import('firebase/firestore');
        try {
          if (isCacheValid) {
            try {
              snapshot = await getDocsFromCache(q);
              if (snapshot.empty) snapshot = await getDocsFromServer(q);
            } catch (e) {
              snapshot = await getDocsFromServer(q);
            }
          } else {
            snapshot = await getDocsFromServer(q);
          }
        } catch (e) {
          snapshot = await getDocs(q); // ultimate fallback
        }

        if (!isMounted) return;

        const fetchedLessons = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson)).sort((a, b) => (a.order || 0) - (b.order || 0));
        setLessons(fetchedLessons);
        localStorage.setItem(`cache_lessons_${course.id}`, JSON.stringify(fetchedLessons));
        setLoading(false); // UI hemen açılır, kullanıcı beklemez

        // Sürümleri senkronize et
        if (remoteVersion > 0) localStorage.setItem(localVersionKey, remoteVersion.toString());
        if (globalRemoteVersion > 0) localStorage.setItem(globalLocalVersionKey, globalRemoteVersion.toString());

        // Kısayol (shortcut) olan derslerin alt konularını arka planda paralel çek
        const shortcutLessons = fetchedLessons.filter(l => l.isShortcut && l.shortcutTo?.courseId && l.shortcutTo?.lessonId);
        if (shortcutLessons.length > 0) {
          const shortcutMap: Record<string, Lesson[]> = { ...shortcutSubLessons };
          
          const fetchSingleShortcut = async (l: Lesson) => {
            if (!l.shortcutTo?.courseId || !l.shortcutTo?.lessonId) return;
            try {
              let realCourseId = l.shortcutTo.courseId;
              let realLessonId = l.shortcutTo.lessonId;

              // Çift katmanlı kısayol çözücü (Dereferencing)
              try {
                const targetDocSnap = await getDoc(doc(db, 'courses', realCourseId, 'lessons', realLessonId));
                if (targetDocSnap.exists()) {
                  const targetData = targetDocSnap.data();
                  if (targetData.isShortcut && targetData.shortcutTo?.courseId && targetData.shortcutTo?.lessonId) {
                    realCourseId = targetData.shortcutTo.courseId;
                    realLessonId = targetData.shortcutTo.lessonId;
                  }
                }
              } catch (e) {}

              // 1. Önce kaynak kursun alt derslerini çek
              let sChildren: Lesson[] = [];
              try {
                const sq = query(
                  collection(db, 'courses', realCourseId, 'lessons'),
                  where('parentLessonId', '==', realLessonId)
                );
                const sSnap = await getDocs(sq);
                sChildren = sSnap.docs.map(d => ({
                  id: d.id,
                  ...d.data(),
                  isShortcut: true,
                  shortcutTo: { courseId: realCourseId, lessonId: d.id }
                } as Lesson));
              } catch(e) {}

              // 2. Fallback: Eğer boşsa kaynak kurstaki tüm dersleri çekip filtrele
              if (sChildren.length === 0) {
                try {
                  const allSrcSnap = await getDocs(collection(db, 'courses', realCourseId, 'lessons'));
                  sChildren = allSrcSnap.docs
                    .map(d => ({ id: d.id, ...d.data() } as Lesson))
                    .filter(d => d.parentLessonId === realLessonId || d.parentLessonId === l.id)
                    .map(d => ({
                      ...d,
                      isShortcut: true,
                      shortcutTo: { courseId: realCourseId, lessonId: d.id }
                    } as Lesson));
                } catch(e) {}
              }

              // 3. Fallback: Hedef kursta bu dersin parentLessonId'si ile eklenmiş alt dersler var mı?
              if (sChildren.length === 0) {
                const localChildren = fetchedLessons.filter(fl => fl.parentLessonId === l.id || fl.parentLessonId === realLessonId);
                if (localChildren.length > 0) {
                  sChildren = localChildren;
                }
              }

              sChildren = sChildren.sort((a, b) => (a.order || 0) - (b.order || 0));
              
              if (!isAdmin) {
                sChildren = sChildren.filter(c => c.isPublic !== false);
              }
              
              if (sChildren.length > 0) {
                shortcutMap[l.id] = sChildren;
                if (isMounted) {
                  setShortcutSubLessons(prev => {
                    const next = { ...prev, [l.id]: sChildren };
                    try { localStorage.setItem(`cache_shortcuts_${course.id}`, JSON.stringify(next)); } catch (e) {}
                    return next;
                  });
                }
                // Derin alt kısayolları da paralel tara
                const subShortcuts = sChildren.filter(c => c.isShortcut && c.shortcutTo);
                if (subShortcuts.length > 0) {
                  await Promise.all(subShortcuts.map(sc => fetchSingleShortcut(sc)));
                }
              }
            } catch (err) {
              console.warn("Background shortcut fetch error:", err);
            }
          };

          await Promise.all(shortcutLessons.map(sl => fetchSingleShortcut(sl)));
          if (isMounted) {
            setShortcutSubLessons(shortcutMap);
            try { localStorage.setItem(`cache_shortcuts_${course.id}`, JSON.stringify(shortcutMap)); } catch (e) {}
          }
        }
      } catch (error) {
        console.error("Lesson fetch error:", error);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchLessons();
    return () => { isMounted = false; };
  }, [course.id]);

  const visibleLessons = useMemo(() => {
    if (userProfile?.role === 'admin') return lessons;
    return lessons.filter(l => l.isPublic !== false || userAccess[l.id] === true);
  }, [lessons, userProfile?.role, userAccess]);

  const getChildLessons = (lesson: Lesson): Lesson[] => {
    if (lesson.isShortcut && lesson.shortcutTo?.courseId && lesson.shortcutTo?.lessonId) {
      const fromShortcut = shortcutSubLessons[lesson.id];
      if (fromShortcut && fromShortcut.length > 0) return fromShortcut;
    }
    return visibleLessons.filter(l => l.parentLessonId === lesson.id);
  };

  const toggleExpand = async (e: React.MouseEvent, lesson: Lesson) => {
    e.stopPropagation();
    const lessonId = lesson.id;

    // Eğer kısayol dersiyse ve alt konular henüz yüklenmemiş veya boşsa Firestore'dan anında taze çek
    if (lesson.isShortcut && lesson.shortcutTo?.courseId && lesson.shortcutTo?.lessonId && (!shortcutSubLessons[lessonId] || shortcutSubLessons[lessonId].length === 0)) {
      setExpandingLessons(prev => ({ ...prev, [lessonId]: true }));
      try {
        const { getDocs, getDoc } = await import('firebase/firestore');
        let realCourseId = lesson.shortcutTo.courseId;
        let realLessonId = lesson.shortcutTo.lessonId;

        try {
          const targetDocSnap = await getDoc(doc(db, 'courses', realCourseId, 'lessons', realLessonId));
          if (targetDocSnap.exists()) {
            const targetData = targetDocSnap.data();
            if (targetData.isShortcut && targetData.shortcutTo?.courseId && targetData.shortcutTo?.lessonId) {
              realCourseId = targetData.shortcutTo.courseId;
              realLessonId = targetData.shortcutTo.lessonId;
            }
          }
        } catch (e) {}

        let sChildren: Lesson[] = [];
        try {
          const sq = query(
            collection(db, 'courses', realCourseId, 'lessons'),
            where('parentLessonId', '==', realLessonId)
          );
          const sSnap = await getDocs(sq);
          sChildren = sSnap.docs.map(d => ({
            id: d.id,
            ...d.data(),
            isShortcut: true,
            shortcutTo: { courseId: realCourseId, lessonId: d.id }
          } as Lesson));
        } catch(e) {}

        if (sChildren.length === 0) {
          try {
            const allSrcSnap = await getDocs(collection(db, 'courses', realCourseId, 'lessons'));
            sChildren = allSrcSnap.docs
              .map(d => ({ id: d.id, ...d.data() } as Lesson))
              .filter(d => d.parentLessonId === realLessonId || d.parentLessonId === lesson.id)
              .map(d => ({
                ...d,
                isShortcut: true,
                shortcutTo: { courseId: realCourseId, lessonId: d.id }
              } as Lesson));
          } catch(e) {}
        }

        if (sChildren.length === 0) {
          const localChildren = visibleLessons.filter(fl => fl.parentLessonId === lesson.id || fl.parentLessonId === realLessonId);
          if (localChildren.length > 0) {
            sChildren = localChildren;
          }
        }

        sChildren = sChildren.sort((a, b) => (a.order || 0) - (b.order || 0));
        
        if (userProfile?.role !== 'admin') {
          sChildren = sChildren.filter(c => c.isPublic !== false);
        }
        
        if (sChildren.length > 0) {
          setShortcutSubLessons(prev => {
            const next = { ...prev, [lessonId]: sChildren };
            try {
              localStorage.setItem(`cache_shortcuts_${course.id}`, JSON.stringify(next));
            } catch (e) {}
            return next;
          });
          setExpandedLessons(prev => ({ ...prev, [lessonId]: true }));
        } else {
          // Alt konusu gerçekten olmayan yaprak ders, doğrudan detayına git
          onSelectLesson(lesson);
        }
      } catch (err) {
        console.warn("Shortcut expand on demand error:", err);
        onSelectLesson(lesson);
      } finally {
        setExpandingLessons(prev => ({ ...prev, [lessonId]: false }));
      }
      return;
    }

    const childLessons = getChildLessons(lesson);
    if (childLessons.length === 0) {
      onSelectLesson(lesson);
      return;
    }

    setExpandedLessons(prev => ({
      ...prev,
      [lessonId]: !prev[lessonId]
    }));
  };

  const renderLessons = (parentId: string | null = null, depth = 0, explicitLessons: Lesson[] | null = null): React.ReactNode => {
    const filteredLessons = explicitLessons || visibleLessons.filter(l => (l.parentLessonId || null) === parentId);
    
    if (filteredLessons.length === 0) return null;

    return (
      <div className={`grid ${depth === 0 ? 'gap-3.5 sm:gap-4' : 'gap-2.5 sm:gap-3'}`}>
        {filteredLessons.map((lesson, idx) => {
          const childLessons = getChildLessons(lesson);
          const isShortcutUnloaded = lesson.isShortcut && shortcutSubLessons[lesson.id] === undefined;
          const hasChildren = childLessons.length > 0 || isShortcutUnloaded;
          const isExpanded = !!expandedLessons[lesson.id];
          const isExpanding = !!expandingLessons[lesson.id];

          return (
            <div key={lesson.id} className="w-full">
              <motion.div
                whileHover={{ scale: 1.003 }}
                whileTap={{ scale: 0.99 }}
                onClick={(e) => {
                  if (hasChildren || lesson.isShortcut) {
                    toggleExpand(e, lesson);
                  } else {
                    onSelectLesson(lesson);
                  }
                }}
                className={`w-full flex items-center justify-between transition-all text-left group cursor-pointer select-none ${
                  depth === 0
                    ? 'p-3.5 sm:p-5 md:p-6 bg-white hover:bg-neutral-50 rounded-2xl sm:rounded-[2rem] border border-neutral-100 shadow-xs hover:shadow-lg'
                    : depth === 1
                      ? 'p-3 sm:p-4 md:p-5 bg-white hover:bg-neutral-50 rounded-xl sm:rounded-2xl border border-neutral-100 shadow-2xs hover:shadow-md'
                      : 'p-2.5 sm:p-3.5 md:p-4 bg-white hover:bg-neutral-50 rounded-lg sm:rounded-xl border border-neutral-100 shadow-2xs hover:shadow-sm'
                }`}
              >
                <div className="flex items-center min-w-0 flex-1 pr-2">
                  <div className={`flex items-center justify-center font-black flex-shrink-0 transition-colors shadow-2xs ${
                    depth === 0
                      ? `w-9 h-9 sm:w-12 sm:h-12 ${theme.bg} ${theme.textColor} rounded-xl sm:rounded-2xl text-xs sm:text-base mr-3 sm:mr-4`
                      : depth === 1
                        ? `w-8 h-8 sm:w-10 sm:h-10 bg-neutral-100 text-neutral-700 group-hover:${theme.bg} group-hover:${theme.textColor} rounded-lg sm:rounded-xl text-xs sm:text-sm mr-2.5 sm:mr-3.5`
                        : `w-7 h-7 sm:w-8 sm:h-8 bg-slate-100 text-slate-700 group-hover:${theme.bg} group-hover:${theme.textColor} rounded-md sm:rounded-lg text-[10px] sm:text-xs mr-2 sm:mr-3`
                  }`}>
                    {idx + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className={`font-black uppercase tracking-tight text-neutral-900 group-hover:${theme.text} transition-colors break-words leading-snug ${
                      depth === 0
                        ? 'text-xs sm:text-sm md:text-base'
                        : depth === 1
                          ? 'text-xs sm:text-sm'
                          : 'text-[11px] sm:text-xs font-bold'
                    }`}>
                      {lesson.title}
                    </h3>
                    <p className="text-[10px] sm:text-xs text-neutral-400 font-semibold mt-0.5 leading-tight">
                      {childLessons.length > 0 
                        ? `${childLessons.length} Alt Konu • Testler ve İçerik` 
                        : (lesson.isShortcut ? 'Kısayol Konusu • Testler ve İçerik' : 'Konuyu çalış ve testleri çöz')}
                    </p>
                  </div>
                </div>
                
                <div className={`flex items-center justify-center rounded-full bg-neutral-50 group-hover:${theme.subColor} text-neutral-400 group-hover:${theme.text} transition-colors flex-shrink-0 ml-1 ${
                  depth === 0 ? 'w-8 h-8 sm:w-10 sm:h-10' : 'w-7 h-7 sm:w-8 sm:h-8'
                }`}>
                  {isExpanding ? (
                    <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-amber-500" />
                  ) : hasChildren ? (
                    <ChevronDown className={`w-4 h-4 sm:w-5 sm:h-5 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
                  ) : (
                    <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
                  )}
                </div>
              </motion.div>
              
              <AnimatePresence>
                {hasChildren && isExpanded && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="ml-1.5 sm:ml-4 pl-2 sm:pl-3.5 py-2 my-2 border-l-2 border-dashed border-neutral-200 space-y-2.5">
                      {/* Ana konunun doğrudan kendi anlatımı / testleri */}
                      <motion.button
                        whileHover={{ scale: 1.005 }}
                        whileTap={{ scale: 0.99 }}
                        onClick={() => onSelectLesson(lesson)}
                        className="w-full flex items-center justify-between p-3 sm:p-4 bg-neutral-50 hover:bg-neutral-100 rounded-xl sm:rounded-2xl border border-neutral-200/70 transition-all text-left group shadow-2xs"
                      >
                        <div className="flex items-center min-w-0 flex-1 pr-2">
                          <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl flex items-center justify-center font-black text-xs mr-2.5 sm:mr-3.5 ${theme.bg} ${theme.textColor} shadow-2xs flex-shrink-0`}>
                            <BookOpen className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4 className="font-black text-[11px] sm:text-xs uppercase tracking-tight text-neutral-800 break-words leading-tight">
                              {lesson.title} — Genel Konu ve Testleri
                            </h4>
                            <p className="text-[10px] sm:text-[11px] text-neutral-400 font-medium">Genel konu anlatımı ve testler</p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-neutral-400 flex-shrink-0 ml-1" />
                      </motion.button>

                      {/* Özyinelemeli (Recursive) Alt Konular */}
                      {renderLessons(lesson.id, depth + 1, childLessons)}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    );
  };

  if (loading && lessons.length === 0) {
    return (
      <div className="grid gap-3.5 sm:gap-4 animate-pulse">
        {[1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="w-full flex items-center justify-between p-3.5 sm:p-5 md:p-6 bg-white rounded-2xl sm:rounded-[2rem] border border-neutral-100 shadow-xs">
            <div className="flex items-center min-w-0 flex-1 pr-2">
              <div className="w-9 h-9 sm:w-12 sm:h-12 bg-neutral-200 rounded-xl sm:rounded-2xl mr-3 sm:mr-4 flex-shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 sm:h-5 bg-neutral-200 rounded-md w-3/4" />
                <div className="h-3 bg-neutral-100 rounded-md w-1/2" />
              </div>
            </div>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-neutral-100 flex-shrink-0" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {lessons.length === 0 ? (
        <div className="py-20 text-center text-neutral-400 bg-neutral-50 rounded-[3rem] border-2 border-dashed border-neutral-100">
          <p className="font-black uppercase tracking-[0.3em] text-[10px]">Bu derste henüz konu bulunmuyor.</p>
        </div>
      ) : (
        renderLessons()
      )}
    </div>
  );
}
