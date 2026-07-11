/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { auth, db, googleProvider, OperationType, handleFirestoreError, isQuotaExceeded, getContentVersions } from './firebase';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, collection, query, where, getDocs, orderBy, collectionGroup, Timestamp, limit } from 'firebase/firestore';
import { UserProfile, Course, Lesson, Question, AppNotification } from './types';
import { BookOpen, Shield, LogOut, User as UserIcon, CheckCircle, XCircle, ChevronRight, ChevronLeft, Play, Plus, Trash2, Upload, Users, Settings, Puzzle, RefreshCw, FileText, Printer, Download } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { handleBulkLessonExport, handleCompoundLessonExport } from './lib/exportUtils';

// Components
import Navbar from './components/Navbar';
import AdminPanel from './components/AdminPanel';
import CourseList from './components/CourseList';
import LessonView from './components/LessonView';
import AuthScreen from './components/AuthScreen';
import WrongAnswers from './components/WrongAnswers';
import KidsWorkshop from './components/KidsWorkshop';
import VisualWorkshop from './components/VisualWorkshop';
import VocabWorkshop from './components/VocabWorkshop';
import { ThemeProvider, useTheme } from './context/ThemeContext';

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

function AppContent() {
  const { theme, setThemeById, currentThemeId } = useTheme();
  const [showAutoInstallOverlay, setShowAutoInstallOverlay] = useState(false);
  const [isInstallReady, setIsInstallReady] = useState(false);
  const [installTimeoutPassed, setInstallTimeoutPassed] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('autoInstall') === '1') {
        setShowAutoInstallOverlay(true);
      }
    }
  }, []);

  useEffect(() => {
    if (!showAutoInstallOverlay) return;
    let timerId: any;
    let hasAttemptedAutoPrompt = false;
    
    const checkReady = async () => {
       let promptEvent = (window as any).deferredPWAInstallPrompt || (window as any).getDeferredPrompt?.();
       if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
           promptEvent = promptEvent.detail;
       }
       if (promptEvent && typeof promptEvent.prompt === 'function') {
           setIsInstallReady(true);
           if (!hasAttemptedAutoPrompt) {
               hasAttemptedAutoPrompt = true;
               try {
                   console.log('[AutoInstall] Attempting auto native install prompt...');
                   await promptEvent.prompt();
                   const { outcome } = await promptEvent.userChoice;
                   if (outcome === 'accepted') {
                      setShowAutoInstallOverlay(false);
                   }
               } catch (e) {
                   console.warn('[AutoInstall] Auto prompt blocked by browser, waiting for manual click.', e);
               }
           }
       }
    };
    checkReady();
    window.addEventListener('pwa-prompt-available', checkReady);
    const interval = setInterval(checkReady, 500);
    
    // Auto timeout if it doesn't get ready in 5 seconds
    timerId = setTimeout(() => {
       setInstallTimeoutPassed(true);
    }, 5000);
    
    return () => {
       window.removeEventListener('pwa-prompt-available', checkReady);
       clearInterval(interval);
       clearTimeout(timerId);
    }
  }, [showAutoInstallOverlay]);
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
            courseId: selectedLesson.courseId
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
    } catch (error) {
      console.error("Login error:", error);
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
      {showAutoInstallOverlay && (
        <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center p-6 bg-neutral-900/40 backdrop-blur-md animate-in fade-in duration-300">
           <div className="bg-white p-8 rounded-[2rem] shadow-2xl max-w-sm w-full text-center space-y-6 animate-in zoom-in-95 duration-500 border border-neutral-100">
              <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
                <div className="absolute inset-0 bg-orange-500/20 rounded-[22%] blur-xl animate-pulse" />
                <img src="/pwa-192x192.png" className="relative w-20 h-20 rounded-[22%] shadow-lg border border-orange-100 object-cover" alt="Sırça Akademi" />
              </div>
              <div>
                <h3 className="text-xl font-black text-neutral-900 leading-tight">Kuruluma Hazır</h3>
                <p className="text-xs text-neutral-500 font-bold mt-2 leading-relaxed px-4">
                  Sırça Akademi'yi ana ekranınıza yüklemek için aşağıdaki butona dokunun.
                </p>
              </div>
              <button
                onClick={async () => {
                   const promptEvent = (window as any).deferredPWAInstallPrompt || (window as any).getDeferredPrompt?.();
                   let ev = promptEvent;
                   if (ev && ev.detail && typeof ev.detail.prompt === 'function') ev = ev.detail;
                   
                   if (ev && typeof ev.prompt === 'function') {
                      try {
                        await ev.prompt();
                        const { outcome } = await ev.userChoice;
                        if (outcome === 'accepted') {
                           setShowAutoInstallOverlay(false);
                        }
                      } catch(e) {}
                   } else {
                      alert("Sırça Akademi zaten telefonunuzda yüklü olabilir veya tarayıcınız bu otomatik akışı henüz hazır hale getirmemiştir.\n\nEğer indirme akışını tekrar test etmek istiyorsanız:\n1. Telefonunuzdaki mevcut 'Sırça Akademi' uygulamasını (veya kısayolunu) tamamen silip kaldırın.\n2. Tarayıcınızı (Google Chrome) açıp sayfayı yenileyin.\n3. Tekrar 'Uygulamayı İndir' butonuna basın.\n\nAlternatif olarak, sağ üstteki üç noktadan (⋮) veya paylaş menüsünden 'Ana Ekrana Ekle' seçeneğiyle de dilediğiniz an manuel yükleme yapabilirsiniz.");
                   }
                }}
                className="w-full py-4 rounded-2xl font-black text-sm uppercase tracking-widest transition-all flex items-center justify-center gap-2 bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-[0_8px_20px_rgba(249,115,22,0.3)] hover:scale-[1.02] active:scale-95 cursor-pointer"
              >
                <Download className="w-5 h-5 animate-bounce" /> ŞİMDİ YÜKLE
              </button>
              <button onClick={() => setShowAutoInstallOverlay(false)} className="text-[11px] font-bold text-neutral-400 hover:text-neutral-600 uppercase tracking-widest mt-4">
                Kapat ve Tarayıcıda Devam Et
              </button>
           </div>
        </div>
      )}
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

                  <div className="bg-white p-8 rounded-3xl shadow-sm border border-neutral-100">
                    <h1 className="text-4xl font-bold tracking-tight mb-2 uppercase break-words">{selectedCourse.title}</h1>
                    {selectedCourse.description && (
                      <div className="mb-8 relative">
                        <p className={`text-neutral-500 whitespace-pre-wrap leading-relaxed ${!isCourseDescExpanded ? 'line-clamp-2' : ''}`}>
                          {selectedCourse.description}
                        </p>
                        {selectedCourse.description.length > 130 && (
                          <button 
                            onClick={() => setIsCourseDescExpanded(!isCourseDescExpanded)}
                            className="text-indigo-600 hover:text-indigo-700 font-bold text-sm mt-2 flex items-center transition-all active:scale-95"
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
                  course={selectedCourse} 
                  lesson={selectedLesson} 
                  userProfile={userProfile}
                  onBack={() => navigateToLesson(null)} 
                  onSelectLesson={navigateToLesson}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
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
  const [loading, setLoading] = useState(true);
  const [expandedLessons, setExpandedLessons] = useState<Record<string, boolean>>({});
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
    const fetchLessons = async () => {
      const cached = localStorage.getItem(`cache_lessons_${course.id}`);
      if (cached) {
        setLessons(JSON.parse(cached));
      }

      const isAdmin = userProfile?.role === 'admin';
      
      // Öğrenciler için versiyon tabanlı önbellek (Sınırsız süre geçerli, sadece güncelleme gelirse yenilenir)
      // Yöneticiler her açtığında anında güncel veriyi görür.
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
                          globalLocalVersion >= globalRemoteVersion;

      setLoading(true);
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

        const fetchedLessons = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson)).sort((a, b) => (a.order || 0) - (b.order || 0));
        setLessons(fetchedLessons);
        
        // Sürümleri senkronize et
        if (remoteVersion > 0) localStorage.setItem(localVersionKey, remoteVersion.toString());
        if (globalRemoteVersion > 0) localStorage.setItem(globalLocalVersionKey, globalRemoteVersion.toString());
      } catch (error) {
        console.error("Lesson fetch error:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchLessons();
  }, [course.id]);

  const visibleLessons = useMemo(() => {
    if (userProfile?.role === 'admin') return lessons;
    return lessons.filter(l => l.isPublic !== false || userAccess[l.id] === true);
  }, [lessons, userProfile?.role, userAccess]);

  const toggleExpand = (e: React.MouseEvent, lessonId: string) => {
    e.stopPropagation();
    setExpandedLessons(prev => ({
      ...prev,
      [lessonId]: !prev[lessonId]
    }));
  };

  const renderLessons = (parentId: string | null = null, depth = 0) => {
    const filteredLessons = visibleLessons.filter(l => (l.parentLessonId || null) === parentId);
    
    if (filteredLessons.length === 0) return null;

    return (
      <div className={`grid gap-4 ${depth > 0 ? 'mt-4' : ''}`}>
        {filteredLessons.map((lesson, idx) => {
          const hasChildren = visibleLessons.some(l => l.parentLessonId === lesson.id);
          const isExpanded = expandedLessons[lesson.id];

          return (
            <div key={lesson.id} style={{ marginLeft: `${depth * 1.5}rem` }}>
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.05 }}
                whileHover={{ x: 5, scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                onClick={(e) => {
                  if (hasChildren) {
                    toggleExpand(e, lesson.id);
                  } else {
                    onSelectLesson(lesson);
                  }
                }}
                className={`w-full flex items-center justify-between p-6 rounded-[2rem] transition-all text-left group border shadow-sm hover:shadow-xl hover:shadow-neutral-200/50 cursor-pointer ${
                  depth === 0 && hasChildren 
                    ? `${theme.bg} border-transparent ${theme.textColor}` 
                    : 'bg-white border-neutral-100 hover:bg-neutral-50'
                } ${depth > 0 ? 'py-4 px-6' : ''}`}
              >
                <div className="flex items-center flex-1">
                  <div className={`flex-shrink-0 rounded-xl flex items-center justify-center font-black transition-colors shadow-lg ${
                    depth === 0 && hasChildren ? `bg-white/20 ${theme.textColor}` : `${theme.bg} ${theme.textColor}`
                  } ${depth === 0 ? 'w-12 h-12 text-lg mr-5' : 'w-8 h-8 text-xs mr-4'}`}>
                    {depth === 0 ? idx + 1 : <Play className="w-3 h-3 fill-current" />}
                  </div>
                  <div className="flex-1">
                    <h3 className={`font-black tracking-tight uppercase transition-colors ${
                      depth === 0 && hasChildren ? theme.textColor : `text-neutral-900 group-hover:${theme.text}`
                    } ${depth === 0 ? 'text-lg' : 'text-sm'}`}>
                      {lesson.title}
                    </h3>
                    <p className={`text-[10px] font-bold tracking-wide mt-0.5 uppercase ${
                      depth === 0 && hasChildren ? 'opacity-70' : 'text-neutral-400'
                    }`}>
                      {hasChildren ? `${visibleLessons.filter(l => l.parentLessonId === lesson.id).length} Alt Konu (Açmak için tıklayın)` : 'Konuyu çalış ve testleri çöz'}
                    </p>
                  </div>
                </div>
                
                <div className="flex items-center space-x-2">
                  {hasChildren && (
                    <div className="flex items-center space-x-2">
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpand(e, lesson.id);
                        }}
                        className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-75 active:scale-90 ${
                          isExpanded ? `bg-black/20 ${theme.textColor}` : `bg-white/10 hover:bg-white/20 ${theme.textColor}`
                        }`}
                      >
                        <ChevronRight className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                      </button>
                    </div>
                  )}
                  {!hasChildren && (
                    <div className="flex items-center space-x-2">
                      <div className={`w-10 h-10 bg-neutral-50 rounded-full flex items-center justify-center group-hover:${theme.subColor} transition-colors`}>
                        <ChevronRight className={`w-5 h-5 text-neutral-300 group-hover:${theme.text} transition-colors`} />
                      </div>
                    </div>
                  )}
                </div>
              </motion.div>
              
              <AnimatePresence>
                {hasChildren && isExpanded && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div style={{ marginLeft: `${(depth + 1) * 1.5}rem` }} className="mt-4 mb-2">
                      <motion.button
                        whileHover={{ scale: 1.02, x: 5 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => onSelectLesson(lesson)}
                        className="w-full flex items-center justify-between p-4 bg-indigo-50 border border-indigo-100 rounded-2xl text-indigo-700 hover:bg-indigo-100 transition-all text-left shadow-sm"
                      >
                        <div className="flex items-center font-black text-xs uppercase tracking-widest text-indigo-800">
                          <Play className="w-4 h-4 mr-3 text-indigo-500" />
                          Ana Konu İçeriğini ve Testlerini Aç (Bu Klasör)
                        </div>
                        <ChevronRight className="w-4 h-4 text-indigo-400" />
                      </motion.button>
                    </div>
                    {renderLessons(lesson.id, depth + 1)}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    );
  };

  if (loading) return <div className="py-12 text-center text-neutral-400">Yükleniyor...</div>;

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
