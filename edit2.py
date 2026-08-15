import re

with open('src/components/UserAccessManager.tsx', 'r') as f:
    content = f.read()

# 1. Optimize fetchUsersAndSessions
old_fetch = """  const fetchUsersAndSessions = async () => {
    if (isQuotaExceeded) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const activeSessionsSnapshot = await getDocs(query(collection(db, 'active_sessions')));
      const sessions = activeSessionsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      sessions.sort((a: any, b: any) => {
        const timeA = a.lastActive?.toMillis?.() || 0;
        const timeB = b.lastActive?.toMillis?.() || 0;
        return timeB - timeA;
      });
      setActiveSessions(sessions);

      const usersSnapshot = await getDocs(query(collection(db, 'users'), limit(3000)));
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
  };"""

new_fetch = """  const fetchUsersAndSessions = async () => {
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
  };"""

content = content.replace(old_fetch, new_fetch)

# 2. Fix TableVirtuoso styles and properties
old_virtuoso = """      <div className="overflow-x-auto -mx-8 px-8 flex-1" style={{ minHeight: '600px' }}>
        <TableVirtuoso
          style={{ height: '650px', width: '100%', minWidth: '900px' }}"""

new_virtuoso = """      <div className="overflow-x-auto -mx-8 px-8 flex-1">
        <TableVirtuoso
          useWindowScroll
          style={{ width: '100%', minWidth: '900px' }}"""

content = content.replace(old_virtuoso, new_virtuoso)

# 3. Fix loading state UI
old_loading = """  if (loading) return <div className="py-12 text-center text-neutral-400">Kullanıcılar yükleniyor...</div>;"""

new_loading = """  if (loading) return (
    <div className="space-y-8 animate-pulse">
      <div className="bg-neutral-950 h-64 rounded-[2.5rem] border border-white/10 shadow-2xl"></div>
      <div className="bg-white h-96 rounded-[2.5rem] border border-neutral-100 shadow-sm"></div>
    </div>
  );"""

content = content.replace(old_loading, new_loading)

with open('src/components/UserAccessManager.tsx', 'w') as f:
    f.write(content)

