import React, { useState, useEffect } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded } from '../firebase';
import { collection, onSnapshot, query, doc, setDoc, deleteDoc, getDocs, orderBy, limit } from 'firebase/firestore';
import { Course, UserProfile } from '../types';
import { Users, CheckCircle, XCircle, Shield, Search, ChevronRight, Monitor, LogOut, Sparkles, Mic, Puzzle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { TableVirtuoso } from 'react-virtuoso';

interface UserAccessManagerProps {
  courses: Course[];
}

export default function UserAccessManager({ courses }: UserAccessManagerProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [accessData, setAccessData] = useState<Record<string, Record<string, boolean>>>({});
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);
  const [lessonsByCourse, setLessonsByCourse] = useState<Record<string, any[]>>({});
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});

  const fetchUsersAndSessions = async () => {
    if (isQuotaExceeded) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [activeSessionsSnapshot, usersSnapshot] = await Promise.all([
        getDocs(query(collection(db, 'active_sessions'))),
        getDocs(query(collection(db, 'users'), limit(3000)))
      ]);

      const sessions = activeSessionsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      sessions.sort((a: any, b: any) => {
        const timeA = a.lastActive?.toMillis?.() || 0;
        const timeB = b.lastActive?.toMillis?.() || 0;
        return timeB - timeA;
      });
      setActiveSessions(sessions);

      setUsers(usersSnapshot.docs.map(doc => {
        const data = doc.data() as UserProfile;
        return {
          ...data,
          displayName: data.displayName || 'İsimsiz Kullanıcı',
          email: data.email || 'E-posta Yok'
        };
      }));
    } catch (error) {
      console.warn("Could not fetch users or sessions. Quota may be exceeded.", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsersAndSessions();
  }, []);

  useEffect(() => {
    if (selectedUser && !isQuotaExceeded) {
      const fetchAccess = async () => {
        try {
          const accessQ = query(collection(db, 'users', selectedUser.uid, 'access'));
          const snapshot = await getDocs(accessQ);
          const userMap: Record<string, boolean> = {};
          snapshot.docs.forEach(doc => {
            userMap[doc.id] = doc.data().granted;
          });
          setAccessData(prev => ({
            ...prev,
            [selectedUser.uid]: userMap
          }));
        } catch (error) {
          console.warn("Could not fetch user access data. Quota may be exceeded.", error);
        }
      };
      fetchAccess();
    }
  }, [selectedUser]);

  // Fetch lessons for a specific course only when needed
  const fetchLessonsForCourse = async (courseId: string) => {
    if (lessonsByCourse[courseId] || isQuotaExceeded) return;
    try {
      const q = query(collection(db, 'courses', courseId, 'lessons'), orderBy('order', 'asc'), limit(200));
      const snapshot = await getDocs(q);
      const lessons = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setLessonsByCourse(prev => ({
        ...prev,
        [courseId]: lessons
      }));
    } catch (error) {
      console.warn(`Could not fetch lessons for course ${courseId}.`);
    }
  };

  useEffect(() => {
    // Only fetch lessons for the expanded courses in the modal
    const expandedList = Object.entries(expandedCourses).filter(([_, expanded]) => expanded).map(([id]) => id);
    expandedList.forEach(courseId => {
      fetchLessonsForCourse(courseId);
    });
  }, [expandedCourses]);

  const toggleAccess = async (userId: string, targetId: string, currentStatus: boolean, isLesson = false, courseId?: string) => {
    try {
      const accessRef = doc(db, 'users', userId, 'access', targetId);
      await setDoc(accessRef, {
        userId,
        courseId: isLesson ? courseId : targetId,
        targetId,
        isLesson,
        granted: !currentStatus
      });
      
      setAccessData(prev => ({
        ...prev,
        [userId]: {
          ...(prev[userId] || {}),
          [targetId]: !currentStatus
        }
      }));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}/access/${targetId}`);
    }
  };

  const grantAllCoursesToUser = async (userId: string) => {
    if (!confirm('Bu kullanıcıya tüm dersler için erişim vermek istediğinize emin misiniz?')) return;
    
    try {
      const promises = courses.map(course => {
        const accessRef = doc(db, 'users', userId, 'access', course.id);
        return setDoc(accessRef, { userId, courseId: course.id, granted: true });
      });
      
      await Promise.all(promises);
      
      const newMap: Record<string, boolean> = {};
      courses.forEach(c => newMap[c.id] = true);
      
      setAccessData(prev => ({
        ...prev,
        [userId]: newMap
      }));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}/bulk-access`);
    }
  };

  const grantAiAccessToAllUsers = async () => {
    if (!confirm('Tüm kullanıcılara AI erişimi vermek istediğinize emin misiniz?')) return;
    try {
      const promises = users.map(user => {
        if (user.role === 'admin' || user.hasAiAccess) return Promise.resolve();
        const userRef = doc(db, 'users', user.uid);
        return setDoc(userRef, { hasAiAccess: true }, { merge: true });
      });
      await Promise.all(promises);
      setUsers(prev => prev.map(u => u.role === 'admin' ? u : { ...u, hasAiAccess: true }));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'users/bulk/ai-access');
    }
  };

  const grantLiveAudioToAllUsers = async () => {
    if (!confirm('Tüm kullanıcılara Sesli AI erişimi vermek istediğinize emin misiniz?')) return;
    try {
      const promises = users.map(user => {
        if (user.role === 'admin' || user.hasLiveAudioAccess) return Promise.resolve();
        const userRef = doc(db, 'users', user.uid);
        return setDoc(userRef, { hasLiveAudioAccess: true }, { merge: true });
      });
      await Promise.all(promises);
      setUsers(prev => prev.map(u => u.role === 'admin' ? u : { ...u, hasLiveAudioAccess: true }));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'users/bulk/live-audio-access');
    }
  };

  const grantAiStoryToAllUsers = async () => {
    if (!confirm('Tüm kullanıcılara AI Hikaye erişimi vermek istediğinize emin misiniz?')) return;
    try {
      const promises = users.map(user => {
        if (user.role === 'admin' || user.hasAiStoryAccess) return Promise.resolve();
        const userRef = doc(db, 'users', user.uid);
        return setDoc(userRef, { hasAiStoryAccess: true }, { merge: true });
      });
      await Promise.all(promises);
      setUsers(prev => prev.map(u => u.role === 'admin' ? u : { ...u, hasAiStoryAccess: true }));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'users/bulk/ai-story-access');
    }
  };

  const grantCourseToAllUsers = async (courseId: string) => {
    if (!confirm('Tüm kullanıcılara bu ders için erişim vermek istediğinize emin misiniz?')) return;

    try {
      const promises = users.filter(u => u.role !== 'admin').map(user => {
        const accessRef = doc(db, 'users', user.uid, 'access', courseId);
        return setDoc(accessRef, { userId: user.uid, courseId, granted: true });
      });

      await Promise.all(promises);

      setAccessData(prev => {
        const next = { ...prev };
        users.forEach(user => {
          if (!next[user.uid]) next[user.uid] = {};
          next[user.uid][courseId] = true;
        });
        return next;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${courseId}/bulk-access`);
    }
  };

  const kickUser = async (userId: string) => {
    if (!confirm('Bu kullanıcıyı dersten atmak istediğinize emin misiniz?')) return;
    try {
      await deleteDoc(doc(db, 'active_sessions', userId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `active_sessions/${userId}`);
    }
  };

  const toggleAiAccess = async (user: UserProfile) => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const newStatus = !user.hasAiAccess;
      await setDoc(userRef, { hasAiAccess: newStatus }, { merge: true });
      
      setUsers(prev => prev.map(u => u.uid === user.uid ? { ...u, hasAiAccess: newStatus } : u));
      if (selectedUser?.uid === user.uid) {
        setSelectedUser({ ...selectedUser, hasAiAccess: newStatus });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/ai-access`);
    }
  };

  const toggleSocialAiAccess = async (user: UserProfile) => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const newStatus = !user.hasSocialAiAccess;
      await setDoc(userRef, { hasSocialAiAccess: newStatus }, { merge: true });
      
      setUsers(prev => prev.map(u => u.uid === user.uid ? { ...u, hasSocialAiAccess: newStatus } : u));
      if (selectedUser?.uid === user.uid) {
        setSelectedUser({ ...selectedUser, hasSocialAiAccess: newStatus });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/social-ai-access`);
    }
  };

  const toggleLiveAudioAccess = async (user: UserProfile) => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const newStatus = !user.hasLiveAudioAccess;
      await setDoc(userRef, { hasLiveAudioAccess: newStatus }, { merge: true });
      
      setUsers(prev => prev.map(u => u.uid === user.uid ? { ...u, hasLiveAudioAccess: newStatus } : u));
      if (selectedUser?.uid === user.uid) {
        setSelectedUser({ ...selectedUser, hasLiveAudioAccess: newStatus });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/live-audio-access`);
    }
  };

  const toggleAiStoryAccess = async (user: UserProfile) => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const newStatus = !user.hasAiStoryAccess;
      await setDoc(userRef, { hasAiStoryAccess: newStatus }, { merge: true });
      
      setUsers(prev => prev.map(u => u.uid === user.uid ? { ...u, hasAiStoryAccess: newStatus } : u));
      if (selectedUser?.uid === user.uid) {
        setSelectedUser({ ...selectedUser, hasAiStoryAccess: newStatus });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/ai-story-access`);
    }
  };

  const filteredUsers = users.filter(u => {
    const name = u.displayName || 'İsimsiz Kullanıcı';
    const email = u.email || 'E-posta Yok';
    return name.toLowerCase().includes(searchTerm.toLowerCase()) || 
           email.toLowerCase().includes(searchTerm.toLowerCase());
  });

  if (loading) return (
    <div className="space-y-8 animate-pulse">
      <div className="bg-neutral-950 h-64 rounded-[2.5rem] border border-white/10 shadow-2xl"></div>
      <div className="bg-white h-96 rounded-[2.5rem] border border-neutral-100 shadow-sm"></div>
    </div>
  );

  return (
    <div className="space-y-8">
      {/* Active Sessions Section */}
      <div className="bg-neutral-950 p-8 rounded-[2.5rem] border border-white/10 shadow-2xl overflow-hidden relative">
        <div className="absolute top-0 right-0 w-64 h-64 bg-blue-600/10 blur-3xl rounded-full -mr-32 -mt-32" />
        
        <div className="relative z-10 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center text-blue-400 border border-white/10">
                <Monitor className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-white">Aktif Kullanıcılar</h2>
                <p className="text-neutral-400 text-sm">Şu an derste olan ve çalışan kullanıcıları görün.</p>
              </div>
            </div>
            <div className="flex items-center space-x-3">
              <button 
                onClick={fetchUsersAndSessions}
                className="bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-2"
                disabled={loading}
              >
                Yenile
              </button>
              <div className="bg-blue-600/20 text-blue-400 px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest border border-blue-600/20">
                {activeSessions.length} AKTİF
              </div>
            </div>
          </div>

          {activeSessions.length === 0 ? (
            <div className="py-12 text-center text-neutral-500 bg-white/5 rounded-3xl border border-dashed border-white/10 text-[10px] font-black uppercase tracking-widest">
              Şu an aktif kullanıcı bulunmuyor.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeSessions.map(session => {
                const course = courses.find(c => c.id === session.courseId);
                const lastActive = session.lastActive?.toDate?.();
                const timeStr = lastActive ? lastActive.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '...';
                
                return (
                  <div key={session.id} className="bg-white/5 p-5 rounded-3xl border border-white/10 flex items-center justify-between group hover:bg-white/10 transition-all">
                    <div className="flex items-center space-x-3 overflow-hidden">
                      <div className="w-10 h-10 bg-blue-600 rounded-full flex items-center justify-center text-white font-bold shrink-0">
                        {session.displayName?.charAt(0) || '?'}
                      </div>
                      <div className="overflow-hidden">
                        <p className="text-sm font-bold text-white truncate">{session.displayName}</p>
                        <div className="flex flex-col">
                          <p className="text-[10px] text-blue-400 uppercase tracking-tight truncate">
                            {course?.title || 'Bilinmeyen Ders'}
                          </p>
                          {session.lessonTitle && (
                            <p className="text-[9px] text-neutral-500 uppercase tracking-tight truncate">
                              {session.lessonTitle}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end space-y-2 shrink-0 ml-4">
                      <div className="text-[9px] font-black text-neutral-500 uppercase tracking-widest">
                        {timeStr}
                      </div>
                      <button 
                        onClick={() => kickUser(session.id)}
                        className="p-2.5 bg-red-600/20 text-red-400 rounded-xl hover:bg-red-600 hover:text-white transition-all opacity-100 md:opacity-0 md:group-hover:opacity-100"
                        title="Dersten At"
                      >
                        <LogOut className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

