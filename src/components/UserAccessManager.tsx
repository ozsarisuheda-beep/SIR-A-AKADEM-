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
      <div className="bg-white p-8 rounded-[2.5rem] border border-neutral-100 shadow-sm space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="w-12 h-12 bg-neutral-900 rounded-2xl flex items-center justify-center text-white">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-2xl font-bold">Kullanıcı Erişimi</h2>
            <p className="text-neutral-500 text-sm">Hangi kullanıcının hangi derslere girebileceğini belirleyin.</p>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input 
            placeholder="Kullanıcı ara..."
            className="pl-11 pr-4 py-3 bg-neutral-50 rounded-xl border-none focus:ring-2 focus:ring-neutral-900 text-sm w-full md:w-64"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      
      <div className="overflow-x-auto -mx-8 px-8 flex-1">
        <TableVirtuoso
          useWindowScroll
          style={{ width: '100%', minWidth: '900px' }}
          data={filteredUsers}
          components={{
            Table: ({ style, ...props }) => <table {...props} style={{ ...style, width: '100%', borderCollapse: 'collapse', textAlign: 'left' }} />,
            TableHead: React.forwardRef((props, ref) => <thead {...props} ref={ref} />),
            TableRow: (props) => <tr {...props} className="border-b border-neutral-50 hover:bg-neutral-50 transition-colors group" />,
          }}
          fixedHeaderContent={() => (
            <tr className="border-b border-neutral-100 bg-white shadow-sm z-10 relative">
              <th className="py-4 font-bold text-xs uppercase tracking-widest text-neutral-400">Kullanıcı</th>
              <th className="py-4 px-2 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">
                <div className="flex flex-col items-center space-y-2">
                  <span>AI</span>
                  <button onClick={grantAiAccessToAllUsers} className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors" title="Tüm kullanıcılara AI aç">TÜMÜNE AÇ</button>
                </div>
              </th>
              <th className="py-4 px-2 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">
                <div className="flex flex-col items-center space-y-2">
                  <span>SESLİ AI</span>
                  <button onClick={grantLiveAudioToAllUsers} className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors" title="Tüm kullanıcılara Sesli AI aç">TÜMÜNE AÇ</button>
                </div>
              </th>
              <th className="py-4 px-2 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">
                <div className="flex flex-col items-center space-y-2">
                  <span>HİKAYE AI</span>
                  <button onClick={grantAiStoryToAllUsers} className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors" title="Tüm kullanıcılara Hikaye AI aç">TÜMÜNE AÇ</button>
                </div>
              </th>
              {courses.map(course => (
                <th key={course.id} className="py-4 px-4 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center hidden lg:table-cell">
                  <div className="flex flex-col items-center space-y-2">
                    <span className="truncate max-w-[120px]">{course.title}</span>
                    <button 
                      onClick={() => grantCourseToAllUsers(course.id)}
                      className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors"
                      title="Tüm kullanıcılara bu dersi aç"
                    >
                      TÜMÜNE AÇ
                    </button>
                  </div>
                </th>
              ))}
              <th className="py-4 px-4 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">İşlemler</th>
            </tr>
          )}
          itemContent={(index, user) => (
            <>
                <td className="py-5 cursor-pointer" onClick={() => setSelectedUser(user)}>
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-neutral-100 rounded-full flex items-center justify-center text-neutral-400 group-hover:bg-neutral-900 group-hover:text-white transition-colors">
                      {user.displayName.charAt(0)}
                    </div>
                    <div>
                      <p className="font-bold text-sm flex items-center">
                        {user.displayName}
                        {user.role === 'admin' && <Shield className="w-3 h-3 ml-1.5 text-primary" />}
                      </p>
                      <p className="text-xs text-neutral-400">{user.email}</p>
                    </div>
                  </div>
                </td>
                <td className="py-5 px-2 text-center">
                  {user.role === 'admin' ? (
                    <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg" title="Yöneticiler her şeye erişebilir">
                      <Shield className="w-4 h-4" />
                    </div>
                  ) : (
                    <button 
                      onClick={() => toggleAiAccess(user)}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                        user.hasAiAccess 
                          ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' 
                          : 'bg-neutral-50 text-neutral-400 border border-neutral-100 hover:bg-neutral-100'
                      }`}
                      title={user.hasAiAccess ? "AI Erişimi Var" : "AI Erişimi Yok"}
                    >
                      <Sparkles className={`w-5 h-5 ${user.hasAiAccess ? 'animate-pulse' : ''}`} />
                    </button>
                  )}
                </td>
                <td className="py-5 px-2 text-center">
                  {user.role === 'admin' ? (
                    <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg">
                      <Shield className="w-4 h-4" />
                    </div>
                  ) : (
                    <button 
                      onClick={() => toggleLiveAudioAccess(user)}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                        user.hasLiveAudioAccess 
                          ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-500/20' 
                          : 'bg-neutral-50 text-neutral-400 border border-neutral-100 hover:bg-neutral-100'
                      }`}
                      title={user.hasLiveAudioAccess ? "Sesli Dialog Açık" : "Sesli Dialog Kapalı"}
                    >
                      <Mic className={`w-5 h-5 ${user.hasLiveAudioAccess ? 'animate-pulse' : ''}`} />
                    </button>
                  )}
                </td>
                <td className="py-5 px-2 text-center">
                  {user.role === 'admin' ? (
                    <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg">
                      <Shield className="w-4 h-4" />
                    </div>
                  ) : (
                    <button 
                      onClick={() => toggleAiStoryAccess(user)}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                        user.hasAiStoryAccess 
                          ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/20' 
                          : 'bg-neutral-50 text-neutral-400 border border-neutral-100 hover:bg-neutral-100'
                      }`}
                      title={user.hasAiStoryAccess ? "AI Hikaye Açık" : "AI Hikaye Kapalı"}
                    >
                      <Puzzle className={`w-5 h-5 ${user.hasAiStoryAccess ? 'animate-bounce' : ''}`} />
                    </button>
                  )}
                </td>
                {courses.map(course => {
                  const hasExplicitAccess = accessData[user.uid]?.[course.id] || false;
                  const isAdmin = user.role === 'admin';
                  const isPublic = course.isPublic;

                  return (
                    <td key={course.id} className="py-5 px-4 text-center hidden lg:table-cell">
                      {isAdmin ? (
                        <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg" title="Yöneticiler her şeye erişebilir">
                          <Shield className="w-4 h-4" />
                        </div>
                      ) : isPublic ? (
                        <div className="inline-flex items-center justify-center w-10 h-10 bg-emerald-500 text-white rounded-xl shadow-lg shadow-emerald-500/20" title="Bu ders herkese açık">
                          <CheckCircle className="w-5 h-5" />
                        </div>
                      ) : (
                        <button 
                          onClick={() => toggleAccess(user.uid, course.id, hasExplicitAccess)}
                          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                            hasExplicitAccess 
                              ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' 
                              : 'bg-rose-50 text-rose-400 border border-rose-100 hover:bg-rose-100'
                          }`}
                        >
                          {hasExplicitAccess ? <CheckCircle className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="py-5 px-4 text-center">
                  <div className="flex items-center justify-center space-x-2">
                    <button 
                      onClick={() => setSelectedUser(user)}
                      className="text-[10px] font-bold bg-neutral-100 text-neutral-600 hover:bg-neutral-900 hover:text-white px-3 py-2 rounded-xl transition-all flex items-center space-x-1"
                    >
                      <span>DERSLERİ YÖNET</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                    {user.role !== 'admin' && (
                      <button 
                        onClick={() => grantAllCoursesToUser(user.uid)}
                        className="text-[10px] font-bold bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white px-3 py-2 rounded-xl transition-all"
                      >
                        TÜMÜNÜ AÇ
                      </button>
                    )}
                  </div>
                </td>
            </>
          )}
        />
      </div>
      </div>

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

      
      {/* Individual Access Modal */}
      <AnimatePresence>
        {selectedUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedUser(null)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-[2.5rem] shadow-2xl overflow-hidden"
            >
              <div className="p-8 border-b border-neutral-100 flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <div className="w-12 h-12 bg-neutral-100 rounded-full flex items-center justify-center text-neutral-400 font-bold text-lg">
                    {selectedUser.displayName.charAt(0)}
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">{selectedUser.displayName}</h3>
                    <div className="flex items-center space-x-2">
                       <p className="text-neutral-500 text-sm">Ders Erişimlerini Yönet</p>
                       {selectedUser.role !== 'admin' && (
                         <div className="flex items-center space-x-2">
                           <button 
                             onClick={() => toggleAiAccess(selectedUser)}
                             className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${
                               selectedUser.hasAiAccess 
                                 ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' 
                                 : 'bg-neutral-100 text-neutral-400 hover:bg-neutral-200'
                             }`}
                           >
                             <Sparkles className="w-3 h-3" />
                             <span>TEST AI {selectedUser.hasAiAccess ? 'AÇIK' : 'KAPALI'}</span>
                           </button>
                           <button 
                             onClick={() => toggleSocialAiAccess(selectedUser)}
                             className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${
                               selectedUser.hasSocialAiAccess 
                                 ? 'bg-purple-600 text-white shadow-lg shadow-purple-500/20' 
                                 : 'bg-neutral-100 text-neutral-400 hover:bg-neutral-200'
                             }`}
                           >
                             <Sparkles className="w-3 h-3" />
                             <span>SOSYAL AI {selectedUser.hasSocialAiAccess ? 'AÇIK' : 'KAPALI'}</span>
                           </button>
                           <button 
                             onClick={() => toggleLiveAudioAccess(selectedUser)}
                             className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${
                               selectedUser.hasLiveAudioAccess 
                                 ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-500/20' 
                                 : 'bg-neutral-100 text-neutral-400 hover:bg-neutral-200'
                             }`}
                           >
                             <Mic className="w-3 h-3" />
                             <span>SESLİ AI {selectedUser.hasLiveAudioAccess ? 'AÇIK' : 'KAPALI'}</span>
                           </button>
                           <button 
                             onClick={() => toggleAiStoryAccess(selectedUser)}
                             className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${
                               selectedUser.hasAiStoryAccess 
                                 ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/20' 
                                 : 'bg-neutral-100 text-neutral-400 hover:bg-neutral-200'
                             }`}
                           >
                             <Puzzle className="w-3 h-3" />
                             <span>HİKAYE AI {selectedUser.hasAiStoryAccess ? 'AÇIK' : 'KAPALI'}</span>
                           </button>
                         </div>
                       )}
                    </div>
                  </div>
                </div>
                <button 
                  onClick={() => setSelectedUser(null)}
                  className="w-10 h-10 bg-neutral-50 rounded-full flex items-center justify-center text-neutral-400 hover:bg-neutral-100 transition-colors"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <div className="p-8 max-h-[60vh] overflow-y-auto space-y-4">
                {courses.map(course => {
                  const hasExplicitAccess = accessData[selectedUser.uid]?.[course.id] || false;
                  const isAdmin = selectedUser.role === 'admin';
                  const isPublic = course.isPublic;
                  const courseLessons = lessonsByCourse[course.id] || [];
                  const isExpanded = expandedCourses[course.id] || false;

                  return (
                    <div key={course.id} className="bg-neutral-50 rounded-2xl overflow-hidden transition-all">
                      <div 
                        className={`flex items-center justify-between p-4 cursor-pointer hover:bg-neutral-100 transition-colors ${isExpanded ? 'border-b border-neutral-200' : ''}`}
                        onClick={() => setExpandedCourses(prev => ({ ...prev, [course.id]: !prev[course.id] }))}
                      >
                        <div className="flex items-center space-x-3">
                          <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center text-neutral-400">
                            <Users className="w-5 h-5" />
                          </div>
                          <div>
                            <span className="font-bold text-sm block">{course.title}</span>
                            <span className="text-[10px] text-neutral-500 uppercase tracking-widest">
                              {courseLessons.length > 0 ? `${courseLessons.length} Alt Konu` : (isExpanded ? 'Yükleniyor...' : 'Konuları Görmek İçin Tıklayın')}
                            </span>
                          </div>
                        </div>
                        
                        <div className="flex items-center space-x-4">
                          {isAdmin ? (
                            <div className="flex items-center space-x-2 text-neutral-400 text-xs font-bold">
                              <Shield className="w-4 h-4" />
                              <span>TAM ERİŞİM</span>
                            </div>
                          ) : isPublic ? (
                            <div className="flex items-center space-x-2 text-emerald-600 text-[10px] font-black uppercase tracking-widest">
                              <CheckCircle className="w-4 h-4" />
                              <span>HERKESE AÇIK</span>
                            </div>
                          ) : (
                            <button 
                              onClick={(e) => { e.stopPropagation(); toggleAccess(selectedUser.uid, course.id, hasExplicitAccess); }}
                              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
                                hasExplicitAccess 
                                  ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' 
                                  : 'bg-white text-rose-400 border border-rose-100 hover:bg-rose-50'
                              }`}
                            >
                              {hasExplicitAccess ? 'ERİŞİM VAR' : 'ERİŞİM VER'}
                            </button>
                          )}
                          <ChevronRight className={`w-4 h-4 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                        </div>
                      </div>

                      {/* LESSONS LIST */}
                      <AnimatePresence>
                        {isExpanded && (
                          <motion.div 
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                          >
                            <div className="bg-white p-4 space-y-2 border-t border-neutral-100">
                              {courseLessons.length === 0 ? (
                                <p className="text-xs text-neutral-500 text-center py-2">Konu bulunmuyor.</p>
                              ) : (
                                courseLessons.map(lesson => {
                                  const hasLessonAccess = accessData[selectedUser.uid]?.[lesson.id] || false;
                                  const isLessonPublic = lesson.isPublic !== false; // Lessons are public by default unless explicitly false
                                  
                                  return (
                                    <div key={lesson.id} className="flex items-center justify-between p-3 rounded-xl bg-neutral-50 hover:bg-neutral-100 transition-colors group">
                                      <div className="flex items-center space-x-3 pl-2">
                                        <div className={`w-1.5 h-1.5 rounded-full ${isLessonPublic ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                                        <div>
                                          <p className="text-sm font-bold text-neutral-800">{lesson.title}</p>
                                          {!isLessonPublic && (
                                            <p className="text-[10px] text-rose-500 uppercase tracking-widest font-bold">Gizli Konu</p>
                                          )}
                                        </div>
                                      </div>

                                      {isAdmin ? (
                                        <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest">Admin</span>
                                      ) : isLessonPublic ? (
                                        <span className="text-[10px] text-emerald-600 font-bold uppercase tracking-widest px-2 py-1 bg-emerald-50 rounded-lg">Herkese Açık</span>
                                      ) : (
                                        <button 
                                          onClick={() => toggleAccess(selectedUser.uid, lesson.id, hasLessonAccess, true, course.id)}
                                          className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${
                                            hasLessonAccess 
                                              ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/20' 
                                              : 'bg-white text-rose-400 border border-rose-100'
                                          }`}
                                        >
                                          {hasLessonAccess ? 'Onaylı' : 'Erişim Ver'}
                                        </button>
                                      )}
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>

              <div className="p-8 bg-neutral-50 flex justify-end">
                <button 
                  onClick={() => setSelectedUser(null)}
                  className="px-8 py-3 bg-neutral-900 text-white rounded-xl font-bold text-sm hover:bg-neutral-800 transition-colors"
                >
                  Kapat
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
