import React, { useState, useEffect } from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { collection, onSnapshot, query, doc, getDoc, getDocs } from 'firebase/firestore';
import { Course } from '../types';
import { Book, ChevronRight, Lock, Youtube, Sparkles, PlayCircle, Instagram, Send, QrCode } from 'lucide-react';
import { motion } from 'motion/react';

interface CourseListProps {
  onSelectCourse: (course: Course) => void;
}

export default function CourseList({ onSelectCourse }: CourseListProps) {
  const [courses, setCourses] = useState<Course[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('cache_courses');
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [loading, setLoading] = useState(true);
  const [accessMap, setAccessMap] = useState<Record<string, boolean>>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('cache_access_map');
      return saved ? JSON.parse(saved) : {};
    }
    return {};
  });

  useEffect(() => {
    // Fetch user access (Keeping this live as it's small and important for permissions)
    let unsubscribeAccess = () => {};
    if (auth.currentUser) {
      const accessQ = query(collection(db, 'users', auth.currentUser.uid, 'access'));
      unsubscribeAccess = onSnapshot(accessQ, (snapshot) => {
        const map: Record<string, boolean> = {};
        snapshot.docs.forEach(doc => {
          map[doc.id] = doc.data().granted;
        });
        setAccessMap(map);
        localStorage.setItem('cache_access_map', JSON.stringify(map));
      }, (error) => {
        console.warn("Failed to fetch access due to Firebase error/quota", error);
      });
    }

    const fetchCourses = async () => {
      // 30 minute cache for courses
      const cacheTimeKey = 'cache_courses_time';
      const cacheTime = localStorage.getItem(cacheTimeKey);
      const isFresh = cacheTime && (Date.now() - parseInt(cacheTime) < 30 * 60 * 1000);

      setLoading(true);
      try {
        const q = query(collection(db, 'courses'));
        let snapshot;
        const { getDocsFromCache, getDocsFromServer, getDocs } = await import('firebase/firestore');
        try {
            if (isFresh) {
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
        
        let fetchedCourses = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Course));
        fetchedCourses.sort((a, b) => ((a as any).order || 0) - ((b as any).order || 0));
        
        setCourses(fetchedCourses);
        localStorage.setItem(cacheTimeKey, Date.now().toString());
      } catch (error) {
        console.warn("Fetching courses failed", error);
        handleFirestoreError(error, OperationType.LIST, 'courses');
      } finally {
        setLoading(false);
      }
    };

    fetchCourses();

    return () => {
      unsubscribeAccess();
    };
  }, []);

  if (loading) return <div className="py-20 text-center text-neutral-400">Dersler yükleniyor...</div>;

  return (
    <div className="space-y-16 pb-20">
      {/* Hero Section - Premium Dark Look */}
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden bg-neutral-950 rounded-[3rem] p-10 md:p-16 text-white shadow-2xl border border-white/5"
      >
        <div className="absolute top-0 right-0 w-1/2 h-full bg-gradient-to-l from-blue-600/10 to-transparent blur-[120px]" />
        <div className="relative z-10">
          <div className="inline-flex items-center space-x-2 bg-white/5 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-[0.3em] text-blue-400 mb-8 border border-white/5">
            <Sparkles className="w-3 h-3" />
            <span>Akademi Paneli</span>
          </div>
          <h1 className="text-4xl md:text-7xl font-black tracking-widest mb-6 leading-none">
            SIRÇA <span className="opacity-50">AKADEMİ</span><br />
            <span className="text-neutral-500 text-2xl md:text-4xl font-bold italic opacity-80 tracking-tight">KOMİSERİM PAEMİSYON</span>
          </h1>
          
          <div className="flex flex-wrap items-center gap-3 md:gap-6 mt-10">
            <a 
              href="https://youtube.com/@komiserimpaemisyon?si=8HsDpooY-ZPCEk0F" 
              target="_blank" 
              rel="noopener noreferrer"
              className="group flex items-center space-x-2 md:space-x-3 bg-red-600 hover:bg-red-700 px-5 md:px-8 py-3 md:py-4 rounded-2xl transition-all font-black text-[10px] md:text-sm shadow-xl shadow-red-600/20 active:scale-95"
            >
              <Youtube className="w-4 h-4 md:w-6 md:h-6" />
              <span>YOUTUBE</span>
            </a>
            
            <a 
              href="https://t.me/komiserimpaemisyon" 
              target="_blank" 
              rel="noopener noreferrer"
              className="group flex items-center space-x-2 md:space-x-3 bg-sky-500 hover:bg-sky-600 px-5 md:px-8 py-3 md:py-4 rounded-2xl transition-all font-black text-[10px] md:text-sm shadow-xl shadow-sky-500/20 active:scale-95"
            >
              <Send className="w-4 h-4 md:w-6 md:h-6" />
              <span>TELEGRAM</span>
            </a>

            <a 
              href="https://instagram.com/komiserimpaemisyon" 
              target="_blank" 
              rel="noopener noreferrer"
              className="group flex items-center space-x-2 md:space-x-3 bg-gradient-to-tr from-yellow-400 via-red-500 to-purple-600 hover:opacity-90 px-5 md:px-8 py-3 md:py-4 rounded-2xl transition-all font-black text-[10px] md:text-sm shadow-xl shadow-pink-500/20 active:scale-95"
            >
              <Instagram className="w-4 h-4 md:w-6 md:h-6" />
              <span>INSTAGRAM</span>
            </a>

            <button 
              onClick={() => {
                const event = new CustomEvent('show-qr-modal');
                window.dispatchEvent(event);
              }}
              className="group flex items-center space-x-2 md:space-x-3 bg-white/10 hover:bg-white/20 px-5 md:px-8 py-3 md:py-4 rounded-2xl transition-all font-black text-[10px] md:text-sm border border-white/10 shadow-xl active:scale-95"
            >
              <QrCode className="w-4 h-4 md:w-6 md:h-6" />
              <span>KAREKOD İLE PAYLAŞ</span>
            </button>
          </div>

          <div className="flex items-center space-x-3 text-neutral-400 text-xs font-bold tracking-wide mt-8">
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
            <span>GÜNCEL EĞİTİM İÇERİKLERİ</span>
          </div>
        </div>
      </motion.div>

      <div className="space-y-10">
        <div className="flex items-center justify-between px-2">
          <div>
            <h2 className="text-3xl font-black tracking-tighter text-neutral-900 uppercase">Eğitim Programı</h2>
            <div className="h-1.5 w-20 bg-blue-600 rounded-full mt-2" />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-8">
          {courses.length === 0 ? (
            <div className="col-span-full py-32 text-center bg-white rounded-[3rem] border-2 border-dashed border-neutral-100">
              <p className="text-neutral-400 font-black uppercase tracking-[0.3em] text-[10px]">Henüz ders eklenmemiş.</p>
            </div>
          ) : (
            courses.map((course, index) => {
              const hasAccess = accessMap[course.id] || false;
              const isAdmin = auth.currentUser?.email === "asirca21.donem@gmail.com";
              const canEnter = hasAccess || isAdmin || course.isPublic;

              // Vibrant color patterns inspired by the user's image
              const colors = [
                'from-indigo-600 to-purple-600 shadow-purple-500/30',
                'from-orange-500 to-red-600 shadow-orange-500/30',
                'from-blue-500 to-cyan-600 shadow-blue-500/30',
                'from-emerald-500 to-teal-600 shadow-emerald-500/30',
                'from-rose-600 to-pink-600 shadow-rose-500/30',
                'from-cyan-500 to-blue-600 shadow-cyan-500/30',
                'from-amber-500 to-orange-600 shadow-amber-500/30',
                'from-violet-600 to-indigo-700 shadow-violet-500/30'
              ];
              const colorClass = colors[index % colors.length];

              return (
                <motion.div
                  key={course.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                  whileHover={canEnter ? { y: -10, scale: 1.03 } : {}}
                  whileTap={canEnter ? { scale: 0.95 } : {}}
                  className={`group relative aspect-[4/5] rounded-[2.5rem] overflow-hidden transition-all duration-500 ${
                    canEnter ? 'cursor-pointer shadow-2xl' : 'opacity-60 grayscale-[0.5]'
                  }`}
                  onClick={() => canEnter && onSelectCourse(course)}
                >
                  {/* Background Gradient */}
                  <div className={`absolute inset-0 bg-gradient-to-br ${canEnter ? colorClass : 'from-neutral-300 to-neutral-400'} transition-all duration-500`} />
                  
                  {/* Glass Overlay for depth */}
                  <div className="absolute inset-0 bg-black/5 group-hover:bg-transparent transition-colors" />

                  {/* Content */}
                  <div className="absolute inset-0 p-6 md:p-8 flex flex-col items-center justify-center text-center">
                    <div className={`mb-6 transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-6 ${
                      canEnter ? 'text-white' : 'text-neutral-100'
                    }`}>
                      <Book className="w-16 h-16 md:w-20 md:h-20 drop-shadow-2xl" />
                    </div>
                    
                    <h3 className="text-lg md:text-xl font-black text-white leading-tight uppercase tracking-tight mb-2 drop-shadow-md">
                      {course.title}
                    </h3>

                    {course.isPublic && (
                      <div className="bg-white/20 backdrop-blur-md px-3 py-1 rounded-full flex items-center space-x-1 border border-white/10">
                        <Sparkles className="w-3 h-3 text-yellow-400" />
                        <span className="text-[8px] font-black text-white uppercase tracking-widest">HERKESE AÇIK</span>
                      </div>
                    )}

                    {!canEnter && !course.isPublic && (
                      <div className="mt-4 bg-black/20 backdrop-blur-md px-4 py-1.5 rounded-full flex items-center space-x-2 border border-white/10">
                        <Lock className="w-3 h-3 text-white" />
                        <span className="text-[9px] font-black text-white uppercase tracking-widest">Kilitli</span>
                      </div>
                    )}
                  </div>

                  {/* Bottom Action Bar */}
                  {canEnter && (
                    <div className="absolute bottom-0 left-0 right-0 p-4 translate-y-full group-hover:translate-y-0 transition-transform duration-500 bg-black/20 backdrop-blur-lg border-t border-white/10">
                      <div className="flex items-center justify-center space-x-2 text-white font-black text-[10px] uppercase tracking-[0.2em]">
                        <span>Eğitime Başla</span>
                        <ChevronRight className="w-4 h-4" />
                      </div>
                    </div>
                  )}
                </motion.div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
