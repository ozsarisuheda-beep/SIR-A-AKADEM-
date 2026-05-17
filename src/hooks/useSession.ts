import { useEffect } from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { doc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';

// Global cache to prevent fast navigation from spamming Firestore writes
let lastSessionWriteTime = 0;

export function useSession(courseId?: string, lessonId?: string, lessonTitle?: string) {
  useEffect(() => {
    const user = auth.currentUser;
    if (!user || !courseId) return;

    const sessionRef = doc(db, 'active_sessions', user.uid);
    let isInitialized = false;
    
    const now = Date.now();
    // Globally throttle active session writes to once every 2 minutes to save quota immensely
    if (now - lastSessionWriteTime > 120000) {
      lastSessionWriteTime = now;
      
      setDoc(sessionRef, {
        userId: user.uid,
        displayName: user.displayName || 'İsimsiz Kullanıcı',
        email: user.email,
        courseId,
        lessonId: lessonId || null,
        lessonTitle: lessonTitle || null,
        lastActive: serverTimestamp()
      }, { merge: true })
      .then(() => {
        isInitialized = true;
      })
      .catch((error) => {
        handleFirestoreError(error, OperationType.WRITE, `active_sessions/${user.uid}`);
      });
    } else {
      isInitialized = true;
    }

    const unsubscribe = onSnapshot(sessionRef, (snapshot) => {
      if (isInitialized && !snapshot.exists()) {
        // Kick logic
        lastSessionWriteTime = 0;
        window.location.href = '/'; 
      }
    }, (error) => {
      // Ignore offline errors silently to avoid crashing
    });

    return () => {
      unsubscribe();
    };
  }, [courseId, lessonId, lessonTitle]);
}
