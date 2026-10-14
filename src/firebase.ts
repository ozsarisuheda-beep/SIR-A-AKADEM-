import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, collection, query, where, getDocs, onSnapshot, addDoc, updateDoc, deleteDoc, getDocFromServer, increment, serverTimestamp, writeBatch, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collectionGroup, Timestamp, orderBy, limit, arrayUnion } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { Question, GlobalVocabulary } from './types';

// Global Vocabulary Cache
let globalVocabCache: GlobalVocabulary[] = [];
let vocabUnsubscribe: any = null;

export const startGlobalVocabSync = () => {
  if (vocabUnsubscribe || isQuotaExceeded) return;
  const q = query(collection(db, 'global_vocabulary'), limit(10000));
  vocabUnsubscribe = onSnapshot(q, (snapshot) => {
    globalVocabCache = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GlobalVocabulary))
      .sort((a, b) => (typeof a.order === 'number' ? a.order : 999999) - (typeof b.order === 'number' ? b.order : 999999));
  }, (error) => {
    handleFirestoreError(error, OperationType.LIST, 'global_vocabulary');
  });
};

export const getRandomVocab = (count: number, courseId?: string, lessonId?: string) => {
  if (globalVocabCache.length === 0) return [];
  
  // Filter words by specific context
  let relevant = globalVocabCache.filter(v => v.showInTests);
  
  // If lessonId provided, try to find words specifically for this lesson
  let pool = relevant.filter(v => 
    (lessonId && v.lessonId === lessonId) || 
    (courseId && v.courseId === courseId && !v.lessonId)
  );

  // If we don't have enough specific words, add global words (those without courseId)
  if (pool.length < count) {
    const globalWords = relevant.filter(v => !v.courseId);
    pool = [...pool, ...globalWords];
  }

  const shuffled = [...pool].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count);
};

export async function fetchExistingCourseQuestions(courseId: string): Promise<any[]> {
  try {
    if (!courseId) return [];
    const lessonsRef = collection(db, 'courses', courseId, 'lessons');
    const lessonsSnap = await getDocs(lessonsRef);
    const lessonIds = lessonsSnap.docs.map(doc => doc.id);
    if (lessonIds.length === 0) return [];
    
    const allQuestionTexts: any[] = [];
    await Promise.all(lessonIds.map(async (lessonId) => {
      try {
        const qRef = collection(db, 'courses', courseId, 'lessons', lessonId, 'questions');
        const qSnap = await getDocs(qRef);
        qSnap.docs.forEach(docSnap => {
          const data = docSnap.data();
          if (data && data.text) {
            allQuestionTexts.push({ id: docSnap.id, ...data });
          }
        });
      } catch (innerErr) {
        console.warn(`Error fetching questions for lesson ${lessonId}:`, innerErr);
      }
    }));
    return allQuestionTexts;
  } catch (error) {
    console.error("fetchExistingCourseQuestions error:", error);
    return [];
  }
}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let firestoreDb: any;
try {
  firestoreDb = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  }, firebaseConfig.firestoreDatabaseId);
} catch (e1) {
  console.warn('[Firebase] initializeFirestore with persistentLocalCache failed, falling back to standard getFirestore:', e1);
  try {
    firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  } catch (e2) {
    console.warn('[Firebase] getFirestore with databaseId failed, falling back to default getFirestore:', e2);
    firestoreDb = getFirestore(app);
  }
}

export const db = firestoreDb;
export const googleProvider = new GoogleAuthProvider();

export let isQuotaExceeded = false;

// Debounce constants
let updateStudyTimeTimeout: any = null;
let saveTestStateTimeout: any = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null, shouldThrow: boolean = false) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous
    },
    operationType,
    path
  }
  const errString = JSON.stringify(errInfo);
  if (errInfo.error.includes('Quota limit exceeded') || errInfo.error.includes('Quota exceeded') || errInfo.error.includes('quota') || errInfo.error.includes('RESOURCE_EXHAUSTED') || errInfo.error.includes('429')) {
    console.warn('Firestore Quota Exceeded: ', errString);
    if (!isQuotaExceeded) {
    // isQuotaExceeded = true; // Disabled to remove obstacles
      window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: errInfo }));
    }
    // We do NOT return here to remove the quota obstacles as requested by user
    // return;
  }
  if (errInfo.error.includes('offline') || errInfo.error.includes('unavailable') || errInfo.error.includes('failed-precondition')) {
    console.warn('Firestore Connection Issue: ', errString);
    window.dispatchEvent(new CustomEvent('firestore-connection-error', { detail: errInfo }));
    return;
  }
  
  console.error('Firestore Error: ', errString);
  if (shouldThrow) {
    setTimeout(() => {
      throw new Error(errString);
    }, 0);
  }
}

export async function updateUserProgress(courseId: string, courseTitle: string, lessonId: string, lessonTitle: string) {
  if (isQuotaExceeded) return;
  const user = auth.currentUser;
  if (!user) return;

  // Session-based caching to avoid redundant updates in same session
  const cacheKey = `last_update_${lessonId}`;
  if (sessionStorage.getItem(cacheKey)) return;

  const progressRef = doc(db, 'user_progress', user.uid);
  try {
    await setDoc(progressRef, {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || 'İsimsiz Kullanıcı',
      lastCourseId: courseId,
      lastCourseTitle: courseTitle,
      lastLessonId: lessonId,
      lastLessonTitle: lessonTitle,
      lastAccessedAt: new Date().toISOString()
    }, { merge: true });
    sessionStorage.setItem(cacheKey, 'true');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `user_progress/${user.uid}`);
  }
}

// Metadata tracking for aggressive caching to save read quota
let memoryCachedVersions: { data: any, timestamp: number } | null = null;
let memoryCachedGlobalVersion: { version: number, timestamp: number } | null = null;

/**
 * DEEP OPTIMIZATION: Check global app version first.
 * If this hasn't changed, we don't even need to check lesson/course versions.
 * This saves 1 read for every app load/revisit.
 */
export const getGlobalContentVersion = async (force: boolean = false): Promise<number> => {
  if (isQuotaExceeded) return 0;
  
  const cacheKey = 'global_app_content_version';
  const cacheTimeKey = 'global_app_content_version_time';
  const now = Date.now();

  // 1. Memory Cache - Sadece oturum boyunca ve 5 dakika geçerli
  if (!force && memoryCachedGlobalVersion && (now - memoryCachedGlobalVersion.timestamp < 300000)) {
    return memoryCachedGlobalVersion.version;
  }

  // 2. Local Storage Cache - 5 minutes check interval for global version for students
  const cachedVersion = parseInt(localStorage.getItem(cacheKey) || '0');
  const cachedTime = parseInt(localStorage.getItem(cacheTimeKey) || '0');
  const CHECK_INTERVAL = 300000; // 5 minutes is extremely quota-friendly and guarantees updates propagate within minutes

  if (!force && cachedVersion > 0 && (now - cachedTime < CHECK_INTERVAL)) {
    memoryCachedGlobalVersion = { version: cachedVersion, timestamp: now };
    return cachedVersion;
  }

  try {
    const versionRef = doc(db, 'system_metadata', 'global_state');
    const snap = await getDoc(versionRef);
    if (snap.exists()) {
      const version = snap.data().last_update || 0;
      localStorage.setItem(cacheKey, version.toString()); // Çevrimdışı yükleme için sakla
      localStorage.setItem(cacheTimeKey, now.toString());
      memoryCachedGlobalVersion = { version, timestamp: now };
      return version;
    }
  } catch (error) {
    console.error("Error getting global version:", error);
  }
  return cachedVersion;
};

export const getContentVersions = async (force: boolean = false) => {
  if (isQuotaExceeded) return {};
  
  const cacheKey = 'global_content_versions_cache';
  const cacheTimeKey = 'global_content_versions_cache_time';
  const globalVersionKey = 'last_known_global_version';
  const now = Date.now();
  
  // High-level optimization: Check if global version has changed at all
  const remoteGlobalVersion = await getGlobalContentVersion(force);
  const localGlobalVersion = parseInt(localStorage.getItem(globalVersionKey) || '0');

  // If global version matches local, and we have cache, no need to fetch more metadata
  const isGlobalVersionSame = remoteGlobalVersion > 0 && remoteGlobalVersion === localGlobalVersion;
  
  // 1. Session Memory Cache
  if (!force && isGlobalVersionSame && memoryCachedVersions && (now - memoryCachedVersions.timestamp < 600000)) {
    return memoryCachedVersions.data;
  }

  // 2. Local Storage Cache
  const cachedData = localStorage.getItem(cacheKey);
  const cachedTime = localStorage.getItem(cacheTimeKey);
  
  const TWENTY_FOUR_HOURS = 86400000;
  const CACHE_STALE_TIME = force ? 0 : TWENTY_FOUR_HOURS; 

  if (!force && isGlobalVersionSame && cachedData && cachedTime && (now - parseInt(cachedTime) < CACHE_STALE_TIME)) {
    const data = JSON.parse(cachedData);
    memoryCachedVersions = { data, timestamp: now };
    return data;
  }

  // 3. Cloud Fetch
  const versionRef = doc(db, 'system_metadata', 'content_versions');
  try {
    const snap = await getDoc(versionRef);
    if (snap.exists()) {
      const data = snap.data();
      localStorage.setItem(cacheKey, JSON.stringify(data));
      localStorage.setItem(cacheTimeKey, now.toString());
      localStorage.setItem(globalVersionKey, remoteGlobalVersion.toString());
      memoryCachedVersions = { data, timestamp: now };
      return data;
    }
  } catch (error) {
    console.error("Error getting versions:", error);
  }
  return {};
};

export const updateContentVersion = async (path: string) => {
  if (isQuotaExceeded) return;
  const versionRef = doc(db, 'system_metadata', 'content_versions');
  const globalRef = doc(db, 'system_metadata', 'global_state');
  const now = Date.now();
  
  try {
    const batch = writeBatch(db);
    batch.set(versionRef, { [path.replace(/\//g, '_')]: now }, { merge: true });
    batch.set(globalRef, { last_update: now }, { merge: true });
    await batch.commit();
    
    // Clear own memory cache to see updates
    memoryCachedVersions = null;
    memoryCachedGlobalVersion = null;
  } catch (error) {
    console.error("Error updating version:", error);
  }
};

export const clearLocalCacheButKeepAuth = () => {
  memoryCachedVersions = null;
  memoryCachedGlobalVersion = null;
  
  if (typeof localStorage !== 'undefined') {
    // Clear all versioning keys in localStorage
    localStorage.removeItem('global_app_content_version');
    localStorage.removeItem('global_app_content_version_time');
    localStorage.removeItem('last_known_global_version');
    localStorage.removeItem('global_content_versions_cache');
    localStorage.removeItem('global_content_versions_cache_time');
    
    // Clean caches for lessons, tests, vocabs, flashcards, mnemonics
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (
          key.startsWith('cache_version_') || 
          key.startsWith('cache_global_') ||
          key.startsWith('cache_questions_') ||
          key.startsWith('cache_tests_') ||
          key.startsWith('cache_vocab_') ||
          key.startsWith('cache_sublessons_') ||
          key.startsWith('cache_flashcards_') ||
          key.startsWith('cache_mnemonics_') ||
          key.startsWith('cache_time_') ||
          key.startsWith('cache_lessons_') ||
          key.startsWith('sirca_saved_podcasts') ||
          key.startsWith('kendin_gelistir_cards')
        )) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
    } catch (e) {
      console.warn("Error cleaning localStorage:", e);
    }
  }
};

/**
 * WRITE BUFFERING SYSTEM with PERSISTENCE
 * Manages write operations in localStorage first, then batches them to Firebase.
 */
class FirebaseWriteBuffer {
  private bufferKey = 'firebase_write_buffer';
  private maxBufferSize = 20;
  private syncTimeout: any = null;
  private isSyncing = false;

  constructor() {
    // Initial check for leftovers from previous sessions
    if (typeof window !== 'undefined') {
      setTimeout(() => this.flush(), 5000);
    }
  }

  private getBuffer(): any[] {
    const data = localStorage.getItem(this.bufferKey);
    return data ? JSON.parse(data) : [];
  }

  private setBuffer(buffer: any[]) {
    localStorage.setItem(this.bufferKey, JSON.stringify(buffer));
  }

  async add(item: { type: 'wrong_answer' | 'result' | 'study_time', data: any }) {
    const buffer = this.getBuffer();
    buffer.push(item);
    this.setBuffer(buffer);
    
    if (buffer.length >= this.maxBufferSize) {
      await this.flush();
      return;
    }

    if (this.syncTimeout) clearTimeout(this.syncTimeout);
    this.syncTimeout = setTimeout(() => this.flush(), 30000);
  }

  async flush() {
    if (this.isSyncing || isQuotaExceeded) return;
    
    const buffer = this.getBuffer();
    if (buffer.length === 0) return;
    
    if (this.syncTimeout) clearTimeout(this.syncTimeout);
    this.isSyncing = true;

    const currentBatch = [...buffer];
    // Keep items in storage until successfully committed
    
    try {
      const batch = writeBatch(db);
      const user = auth.currentUser;
      if (!user) {
        this.isSyncing = false;
        return;
      }

      currentBatch.forEach(item => {
        if (item.type === 'wrong_answer') {
          const { compositeId, courseId, lessonId, testId, lessonTitle, question } = item.data;
          const parentRef = doc(db, 'user_wrong_answers', compositeId);
          batch.set(parentRef, {
            userId: user.uid,
            courseId,
            lessonId,
            testId: testId || null,
            lessonTitle,
            updatedAt: new Date().toISOString()
          }, { merge: true });

          const qRef = doc(collection(parentRef, 'questions'), question.id);
          batch.set(qRef, {
            ...question,
            savedAt: new Date().toISOString()
          });
        } else if (item.type === 'result') {
          const { courseId, courseTitle, lessonId, lessonTitle, totalQuestions, correctCount, testId, testTitle, score } = item.data;
          const resultRef = doc(collection(db, 'user_test_results'));
          batch.set(resultRef, {
            userId: user.uid,
            courseId, courseTitle, lessonId, lessonTitle,
            testId, testTitle, totalQuestions, correctCount,
            incorrectCount: totalQuestions - correctCount,
            score, completedAt: new Date().toISOString()
          });
        }
      });

      await batch.commit();
      
      // Successfully committed, clear confirmed items from buffer
      const nowBuffer = this.getBuffer();
      // Remove the items we just synced (in case more were added during sync)
      const filteredBuffer = nowBuffer.filter(item => 
        !currentBatch.some(batchItem => 
          JSON.stringify(batchItem) === JSON.stringify(item)
        )
      );
      this.setBuffer(filteredBuffer);
      
      console.log(`Synced ${currentBatch.length} buffered operations to Firebase.`);
    } catch (error) {
      console.error("Buffer sync failed:", error);
    } finally {
      this.isSyncing = false;
    }
  }
}

export const writeBuffer = new FirebaseWriteBuffer();

export async function updateStudyTime(minutes: number) {
  if (isQuotaExceeded) return;
  const user = auth.currentUser;
  if (!user || minutes <= 0) return;

  // EXTREMELY AGGRESSIVE: Aggregated buffer in localStorage. 
  const now = Date.now();
  const lastSyncKey = `study_time_last_sync_${user.uid}`;
  const bufferKey = `study_time_buffer_${user.uid}`;
  
  const lastSync = parseInt(localStorage.getItem(lastSyncKey) || '0');
  const currentBuffer = parseInt(localStorage.getItem(bufferKey) || '0') + minutes;
  
  localStorage.setItem(bufferKey, currentBuffer.toString());

  const ONE_HOUR = 3600000;
  // Only sync if 1 hour has passed AND buffer is at least 15 mins now
  if (now - lastSync < ONE_HOUR && currentBuffer < 15) {
    return;
  }

  // Cloud sync
  const today = new Date().toISOString().split('T')[0];
  const activityRef = doc(db, 'user_activity', `${user.uid}_${today}`);
  const progressRef = doc(db, 'user_progress', user.uid);

  try {
    const batch = writeBatch(db);
    batch.set(activityRef, { userId: user.uid, date: today, studyTimeMinutes: increment(currentBuffer) }, { merge: true });
    batch.set(progressRef, { totalStudyTimeMinutes: increment(currentBuffer) }, { merge: true });
    await batch.commit();
    
    localStorage.setItem(bufferKey, '0');
    localStorage.setItem(lastSyncKey, now.toString());
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `user_activity/${user.uid}_${today}`);
  }
}

export async function saveTestResult(courseId: string, courseTitle: string, lessonId: string, lessonTitle: string, totalQuestions: number, correctCount: number, testId?: string, testTitle?: string) {
  if (isQuotaExceeded) return;
  const user = auth.currentUser;
  if (!user) return;

  const score = Math.round((correctCount / totalQuestions) * 100);

  // Use Write Buffer for results
  writeBuffer.add({
    type: 'result',
    data: {
      courseId, courseTitle, lessonId, lessonTitle,
      totalQuestions, correctCount, testId, testTitle, score
    }
  });
}

export async function saveWrongAnswers(courseId: string, lessonId: string, lessonTitle: string, questions: Question[], testId?: string) {
  if (isQuotaExceeded) return;
  const user = auth.currentUser;
  if (!user || questions.length === 0) return;

  const stateId = testId ? `${lessonId}_${testId}` : lessonId;
  const compositeId = `${user.uid}_${stateId}`;

  // Buffering each wrong answer individually for extreme granularity and batching
  questions.forEach(q => {
    if (!q.id) return;
    writeBuffer.add({
      type: 'wrong_answer',
      data: {
        compositeId, courseId, lessonId, testId, lessonTitle, question: q
      }
    });
  });
}

// Global cache to track last sync to avoid redundant writes
const lastSyncTime: Record<string, number> = {};

export async function saveTestState(lessonId: string, answers: Record<number, number>, testId?: string, isImmediate: boolean = false) {
  if (isQuotaExceeded) return;
  const user = auth.currentUser;
  if (!user) return;
  
  const stateId = testId ? `${lessonId}_${testId}` : lessonId;
  const compositeId = `${user.uid}_${stateId}`;
  
  // 1. ALWAYS save to localStorage immediately for performance and durability without requests
  const localKey = `test_state_${compositeId}`;
  localStorage.setItem(localKey, JSON.stringify({
    answers,
    updatedAt: new Date().toISOString()
  }));

  // Clear existing timeout if any
  if (saveTestStateTimeout) {
    clearTimeout(saveTestStateTimeout);
    saveTestStateTimeout = null;
  }

  // 2. Immediate cloud sync if isImmediate is true (on finish/close/reset)
  if (isImmediate) {
    try {
      const docRef = doc(db, 'user_test_states', compositeId);
      await setDoc(docRef, {
        userId: user.uid,
        lessonId,
        testId: testId || null,
        answers,
        updatedAt: new Date().toISOString()
      });
      lastSyncTime[compositeId] = Date.now();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `user_test_states/${compositeId}`);
    }
    return;
  }

  // 3. Debounce and throttle Firebase sync to protect quota
  // We use a 10-second debounce. If the user keeps answering, we postpone the write.
  // This guarantees that when they pause for 10 seconds, or on the trailing edge of their session,
  // we save the exact and complete answers list to Firestore securely.
  const DEBOUNCE_DELAY = 10000; // 10 seconds is extremely quota-friendly and safe

  saveTestStateTimeout = setTimeout(async () => {
    try {
      const docRef = doc(db, 'user_test_states', compositeId);
      await setDoc(docRef, {
        userId: user.uid,
        lessonId,
        testId: testId || null,
        answers,
        updatedAt: new Date().toISOString()
      });
      lastSyncTime[compositeId] = Date.now();
    } catch (error) {
      console.warn("Background test state sync failed:", error);
    }
  }, DEBOUNCE_DELAY);
}

export async function getTestState(lessonId: string, testId?: string) {
  const user = auth.currentUser;
  if (!user) return null;
  const stateId = testId ? `${lessonId}_${testId}` : lessonId;
  const compositeId = `${user.uid}_${stateId}`;
  
  // Check localStorage first (Most recent)
  const localKey = `test_state_${compositeId}`;
  const localData = localStorage.getItem(localKey);
  let localState = null;
  if (localData) {
    try {
      localState = JSON.parse(localData);
    } catch (e) {}
  }

  // If we have local state, return it immediately to avoid cloud read if possible
  if (localState && localState.answers) {
    const data = localState.answers as Record<string, number>;
    const numericAnswers: Record<number, number> = {};
    Object.entries(data).forEach(([key, value]) => {
      numericAnswers[parseInt(key)] = value;
    });
    // In background, we could sync with cloud, but for now let's trust local
    return numericAnswers;
  }

  // Fallback to cloud if no local state
  const docRef = doc(db, 'user_test_states', compositeId);
  try {
    const snap = await getDoc(docRef);
    if (snap.exists() && snap.data().answers) {
      const data = snap.data().answers as Record<string, number>;
      const numericAnswers: Record<number, number> = {};
      Object.entries(data).forEach(([key, value]) => {
        numericAnswers[parseInt(key)] = value;
      });
      
      // Save cloud state to local for next time
      localStorage.setItem(localKey, JSON.stringify({
        answers: numericAnswers,
        updatedAt: snap.data().updatedAt
      }));
      
      return numericAnswers;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `user_test_states/${compositeId}`);
    return null;
  }
}

export async function deleteWrongAnswer(lessonId: string, questionId: string) {
  const user = auth.currentUser;
  if (!user) return;
  const compositeId = `${user.uid}_${lessonId}`;
  try {
    await deleteDoc(doc(db, 'user_wrong_answers', compositeId, 'questions', questionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `user_wrong_answers/${compositeId}/questions/${questionId}`);
  }
}

export async function saveQuestionChatMessage(courseId: string, lessonId: string, questionId: string, role: 'user' | 'model', text: string, modelId?: string, imageUrls?: string[]) {
  if (isQuotaExceeded) return null;
  const user = auth.currentUser;
  if (!user) return null;

  const chatDocRef = doc(db, 'courses', courseId, 'lessons', lessonId, 'questions', questionId, 'user_chats', user.uid);
  
  const newMessage = {
    id: Math.random().toString(36).substring(7),
    role,
    text,
    modelId: modelId || null,
    imageUrls: imageUrls || null,
    createdAt: new Date().toISOString()
  };

  try {
    await setDoc(chatDocRef, {
      messages: arrayUnion(newMessage)
    }, { merge: true });
    return newMessage.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `courses/${courseId}/lessons/${lessonId}/questions/${questionId}/user_chats/${user.uid}`);
    return null;
  }
}

export async function deleteQuestionChatMessage(courseId: string, lessonId: string, questionId: string, messageId: string) {
  const user = auth.currentUser;
  if (!user) return;

  const chatDocRef = doc(db, 'courses', courseId, 'lessons', lessonId, 'questions', questionId, 'user_chats', user.uid);
  try {
    const snap = await getDoc(chatDocRef);
    if (snap.exists()) {
      const messages = snap.data().messages || [];
      const updatedMessages = messages.filter((m: any) => m.id !== messageId);
      await updateDoc(chatDocRef, { messages: updatedMessages });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `messages/${messageId}`);
    throw error;
  }
}

export async function pinAIResponse(courseId: string, lessonId: string, questionId: string, response: string, modelId?: string) {
  if (isQuotaExceeded) return;
  const questionRef = doc(db, 'courses', courseId, 'lessons', lessonId, 'questions', questionId);
  try {
    await updateDoc(questionRef, {
      pinnedAIResponse: response,
      pinnedAIModelId: modelId || null
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courses/${courseId}/lessons/${lessonId}/questions/${questionId}`);
  }
}

export async function saveQuestionStatsBatch(stats: { questionId: string, isCorrect: boolean, metadata: { courseId: string, lessonTitle: string, text: string } }[]) {
  // Feature disabled to save quota
  return;
}

export async function updateQuestionStats(questionId: string, isCorrect: boolean, metadata: { courseId: string, lessonTitle: string, text: string }) {
  // Feature disabled to save quota
  return;
}

export async function updateCourseAnalyticsSummary(courseId: string) {
  // Feature disabled to save quota
  return;
}

// testConnection is removed to save read quota
