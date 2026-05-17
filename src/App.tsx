/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { auth, db, googleProvider, OperationType, handleFirestoreError, isQuotaExceeded, getContentVersions } from './firebase';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, collection, query, where, getDocs, orderBy, collectionGroup, Timestamp, limit } from 'firebase/firestore';
import { UserProfile, Course, Lesson, Question, AppNotification } from './types';
import { BookOpen, Shield, LogOut, User as UserIcon, CheckCircle, XCircle, ChevronRight, ChevronLeft, Play, Plus, Trash2, Upload, Users, Settings, Puzzle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Components
import Navbar from './components/Navbar';
import AdminPanel from './components/AdminPanel';
import CourseList from './components/CourseList';
import LessonView from './components/LessonView';
import AuthScreen from './components/AuthScreen';
import WrongAnswers from './components/WrongAnswers';
import KidsWorkshop from './components/KidsWorkshop';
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
  const [activeTab, setActiveTab] = useState<'courses' | 'admin' | 'wrong-answers' | 'kids-workshop'>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = (localStorage.getItem('activeTab') as any);
      return saved || 'courses';
    }
    return 'courses';
  });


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
    if (!user || isQuotaExceeded) return;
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
      localStorage.setItem('selectedCourse', JSON.stringify(selectedCourse));
    } else {
      localStorage.removeItem('selectedCourse');
    }
  }, [selectedCourse]);

  useEffect(() => {
    if (selectedLesson) {
      localStorage.setItem('selectedLesson', JSON.stringify(selectedLesson));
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
        } else if (['admin', 'wrong-answers', 'graduation-wall'].includes(state.view)) {
          setActiveTab(state.view);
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
  const navigateToTab = (tab: 'courses' | 'admin' | 'wrong-answers' | 'kids-workshop') => {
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


      <main className={`flex-grow pt-24 pb-12 ${activeTab === 'admin' ? 'w-full px-0 md:px-6 lg:px-8' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'}`}>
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
                    <h1 className="text-4xl font-bold tracking-tight mb-2">{selectedCourse.title}</h1>
                    <p className="text-neutral-500 mb-8">{selectedCourse.description}</p>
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
                          cached && 
                          localVersion >= remoteVersion && 
                          globalLocalVersion >= globalRemoteVersion;

      if (isCacheValid) {
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const q = query(collection(db, 'courses', course.id, 'lessons'), limit(300));
        const snapshot = await getDocs(q);
        const fetchedLessons = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson)).sort((a, b) => (a.order || 0) - (b.order || 0));
        setLessons(fetchedLessons);
        localStorage.setItem(`cache_lessons_${course.id}`, JSON.stringify(fetchedLessons));
        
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
                onClick={() => onSelectLesson(lesson)}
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
                      {hasChildren ? `${visibleLessons.filter(l => l.parentLessonId === lesson.id).length} Alt Konu` : 'Konuyu çalış ve testleri çöz'}
                    </p>
                  </div>
                </div>
                
                <div className="flex items-center space-x-2">
                  {hasChildren && (
                    <button 
                      onClick={(e) => toggleExpand(e, lesson.id)}
                      className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-75 active:scale-90 ${
                        isExpanded ? `bg-black/20 ${theme.textColor}` : `bg-white/10 hover:bg-white/20 ${theme.textColor}`
                      }`}
                    >
                      <ChevronRight className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                    </button>
                  )}
                  {!hasChildren && (
                    <div className={`w-10 h-10 bg-neutral-50 rounded-full flex items-center justify-center group-hover:${theme.subColor} transition-colors`}>
                      <ChevronRight className={`w-5 h-5 text-neutral-300 group-hover:${theme.text} transition-colors`} />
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
