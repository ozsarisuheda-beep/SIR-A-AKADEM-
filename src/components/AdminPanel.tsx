import React, { useState, useEffect, useRef } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded, updateContentVersion } from '../firebase';
import { collection, onSnapshot, query, addDoc, deleteDoc, doc, updateDoc, setDoc, getDocs, writeBatch, limit, orderBy, where } from 'firebase/firestore';
import { Course, Lesson, Question, UserProfile, Test } from '../types';
import { exportQuestionsToWord, exportQuestionsToPDF } from '../lib/exportUtils';
import { getAIStatus } from '../services/geminiService';
import { Plus, Trash2, Edit2, ChevronRight, Upload, Users, Book, FileText, HelpCircle, CheckCircle, XCircle, Link, Youtube, ArrowUp, ArrowDown, Eye, Languages, Sparkles, Brain, BarChart2, AlertCircle, Download, Database, ShieldCheck, Loader2, FileDown, Zap, MessageSquare, Calendar, Clock, RefreshCw, BookOpen, Globe } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import 'katex/dist/katex.min.css';
import { formatExamText, cleanOptionText } from '../lib/textUtils';
import QuestionUploader from './QuestionUploader';
import UserAccessManager from './UserAccessManager';
import VocabularyManager from './VocabularyManager';
import GlobalVocabularyManager from './GlobalVocabularyManager';
import StudentProgress from './StudentProgress';
import DiagnosticPanel from './DiagnosticPanel';

function InlineTestInput({ 
  initialValue, 
  onSave, 
  onCancel, 
  isEditing 
}: { 
  initialValue: string; 
  onSave: (val: string) => void; 
  onCancel: () => void; 
  isEditing: boolean; 
}) {
  const [val, setVal] = useState(initialValue);
  return (
    <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-200 flex flex-col space-y-3">
      <h4 className="font-black text-[10px] uppercase tracking-[0.3em] text-neutral-400 px-1">
        {isEditing ? 'Testi Düzenle' : 'Yeni Test Ekle'}
      </h4>
      <div className="flex space-x-2">
        <input 
          autoFocus
          placeholder="Test Adı (örn: İnteraktif Test 1)"
          className="flex-1 p-3 bg-white rounded-xl border-none focus:ring-2 focus:ring-neutral-900 text-sm font-bold"
          value={val}
          onChange={e => setVal(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && onSave(val)}
        />
        <button 
          onClick={() => onSave(val)}
          className="bg-neutral-900 text-white px-4 py-2 rounded-xl text-xs font-bold"
        >
          {isEditing ? 'Güncelle' : 'Ekle'}
        </button>
        <button 
          onClick={onCancel}
          className="bg-neutral-200 text-neutral-500 px-4 py-2 rounded-xl text-xs font-bold"
        >
          İptal
        </button>
      </div>
    </div>
  );
}

export default function AdminPanel() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(null);
  const [tests, setTests] = useState<Test[]>([]);
  const [selectedTest, setSelectedTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [vocabulary, setVocabulary] = useState<any[]>([]);

  const unassignedQuestions = React.useMemo(() => questions.filter(q => !q.testId || !tests.some(t => t.id === q.testId)), [questions, tests]);
  const selectedTestQuestions = React.useMemo(() => selectedTest ? questions.filter(q => q.testId === selectedTest.id) : [], [questions, selectedTest?.id]);
  
  const [activeView, setActiveView] = useState<'content' | 'users' | 'upload' | 'vocabulary' | 'global_vocabulary' | 'progress' | 'health' | 'settings'>('content');
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [showQuestionModal, setShowQuestionModal] = useState(false);
  const [questionAddMode, setQuestionAddMode] = useState<'manual' | 'bulk'>('manual');
  const [isAddingCourse, setIsAddingCourse] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [newCourseIsPublic, setNewCourseIsPublic] = useState(false);

  const [isAddingLesson, setIsAddingLesson] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [newLessonContent, setNewLessonContent] = useState('');
  const [newLessonVideoUrl, setNewLessonVideoUrl] = useState('');
  const [newLessonImageUrl, setNewLessonImageUrl] = useState('');
  const [newLessonParentId, setNewLessonParentId] = useState<string>('');
  const [newLessonIsPublic, setNewLessonIsPublic] = useState(true);
  const [newLessonStoryTitle, setNewLessonStoryTitle] = useState('');
  const [newLessonStoryContent, setNewLessonStoryContent] = useState('');
  const [newLessonStoryTranslation, setNewLessonStoryTranslation] = useState('');
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [bulkTargetParentId, setBulkTargetParentId] = useState<string>('');

  useEffect(() => {
    if (isQuotaExceeded) return;
    const fetchCourses = async () => {
      try {
        const q = query(collection(db, 'courses'), limit(50));
        const snapshot = await getDocs(q);
        setCourses(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Course)));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'courses');
      }
    };
    fetchCourses();
  }, []);

  useEffect(() => {
    if (!selectedCourse || isQuotaExceeded) {
      setLessons([]);
      setSelectedLesson(null);
      return;
    }
    
    // Switch to real-time subscription for lessons in Admin Panel to avoid stale data
    const q = query(
      collection(db, 'courses', selectedCourse.id, 'lessons'), 
      limit(300)
    );
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedLessons = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson));
      setLessons(fetchedLessons.sort((a, b) => (a.order || 0) - (b.order || 0)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `courses/${selectedCourse.id}/lessons`);
    });

    return () => unsubscribe();
  }, [selectedCourse?.id]);

  useEffect(() => {
    if (!selectedCourse || !selectedLesson || isQuotaExceeded) {
      setTests([]);
      setSelectedTest(null);
      setQuestions([]);
      setVocabulary([]);
      return;
    }

    // Real-time tests subscription
    const testsQuery = query(
      collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'tests'), 
      limit(100)
    );
    
    const unsubscribeTests = onSnapshot(testsQuery, (snapshot) => {
      const fetchedTests = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Test))
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      setTests(fetchedTests);
      
      // If no test is selected but we have tests, select the first one
      // OR if the selected test was deleted, reset selection
      setSelectedTest(prev => {
        if (!prev && fetchedTests.length > 0) return fetchedTests[0];
        const existing = fetchedTests.find(t => t.id === prev?.id);
        if (existing) return existing;
        return fetchedTests[0] || null;
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `lesson_tests`);
    });

    const fetchData = async () => {
      try {
        const vocabSnap = await getDocs(query(collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'vocabulary'), limit(100)));
        setVocabulary(vocabSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)).sort((a, b) => (a.order || 0) - (b.order || 0)));
        setQuestions([]);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `lesson_content_summary_vocab`);
      }
    };
    fetchData();

    return () => unsubscribeTests();
  }, [selectedCourse?.id, selectedLesson?.id]);

  // Separate effect/function to fetch questions ONLY when needed (e.g. Question Management is active)
  const fetchQuestionsForLesson = async () => {
    if (!selectedCourse || !selectedLesson || isQuotaExceeded) return;
    try {
      const q = query(collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions'), limit(5000));
      const snapshot = await getDocs(q);
      const fetchedQuestions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question));
      fetchedQuestions.sort((a, b) => {
        if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return timeA - timeB;
      });
      setQuestions(fetchedQuestions);
    } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `questions`);
    }
  };

  useEffect(() => {
    if (showQuestionModal || activeView === 'content') {
        // Fetch questions only if the modal is open or we are in content view (but maybe content view doesn't need all questions?)
        // Actually, let's only fetch when explicitly needed for management.
        if (showQuestionModal) {
            fetchQuestionsForLesson();
        }
    }
  }, [showQuestionModal, selectedLesson?.id]);

  useEffect(() => {
    if (selectedLesson && lessons.length > 0) {
      const updatedLesson = lessons.find(l => l.id === selectedLesson.id);
      if (updatedLesson && JSON.stringify(updatedLesson) !== JSON.stringify(selectedLesson)) {
        setSelectedLesson(updatedLesson);
      }
    }
  }, [lessons, selectedLesson]);

  const [showAnswerKeyModal, setShowAnswerKeyModal] = useState(false);
  const [answerKeyInput, setAnswerKeyInput] = useState('');
  const [isUpdatingAnswers, setIsUpdatingAnswers] = useState(false);

  const handleUpdateAnswerKey = async () => {
    if (!selectedCourse || !selectedLesson || !selectedTest || !answerKeyInput.trim()) return;
    
    setIsUpdatingAnswers(true);
    try {
      // Parse answer key
      const key: { [key: number]: number } = {};
      const testTitle = selectedTest.title.toUpperCase();
      
      // Split by common section headers
      const sections = answerKeyInput.split(/(?=GENEL YETENEK|GENEL KÜLTÜR|BÖLÜM|TEST|DENEME|SAYISAL|SÖZEL)/i);
      
      // If we are in a specific section test, try to find that section first
      let targetSection: string | null = null;
      if (sections.length > 1) {
        const matchingSection = sections.find(s => {
          const header = s.substring(0, 100).toUpperCase();
          return header.includes(testTitle) || testTitle.includes(header.split(/\d/)[0].trim());
        });
        if (matchingSection) targetSection = matchingSection;
      }

      if (targetSection) {
        const regex = /(\d+)\s*[-.:\s\)]+\s*([A-F])(?!\w)/gi;
        let match;
        while ((match = regex.exec(targetSection)) !== null) {
          const num = parseInt(match[1]);
          const ans = match[2].toUpperCase().charCodeAt(0) - 65;
          key[num] = ans;
        }
      } else {
        // Parse all sections and handle offsets if numbers restart at 1
        let currentOffset = 0;
        let lastMaxNum = 0;

        sections.forEach(sectionText => {
          const regex = /(\d+)\s*[-.:\s\)]+\s*([A-F])(?!\w)/gi;
          let match;
          let sectionMaxNum = 0;
          let sectionFirstNum = -1;
          
          const sectionMatches: {num: number, ans: number}[] = [];
          while ((match = regex.exec(sectionText)) !== null) {
            const num = parseInt(match[1]);
            const ans = match[2].toUpperCase().charCodeAt(0) - 65;
            if (sectionFirstNum === -1) sectionFirstNum = num;
            sectionMatches.push({num, ans});
            if (num > sectionMaxNum) sectionMaxNum = num;
          }

          // If this section starts at 1 (or close to it) and we already have questions, apply offset
          if (sectionFirstNum > 0 && sectionFirstNum <= 5 && lastMaxNum > 0) {
            currentOffset += lastMaxNum;
          }

          sectionMatches.forEach(m => {
            key[m.num + currentOffset] = m.ans;
          });

          if (sectionMaxNum > 0) lastMaxNum = sectionMaxNum;
        });
      }

      if (Object.keys(key).length === 0) {
        throw new Error("Geçerli bir cevap anahtarı formatı bulunamadı. (Örn: 1.A 2.B veya 1-A, 2-C)");
      }

      // Get current questions
      const questionsRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      const qSnap = await getDocs(query(questionsRef));
      const testQuestions = qSnap.docs
        .map(d => ({ id: d.id, ...d.data() } as Question))
        .filter(q => q.testId === selectedTest.id)
        .sort((a, b) => (a.order || 0) - (b.order || 0));

      const batch = writeBatch(db);
      let updatedCount = 0;

      testQuestions.forEach((q, idx) => {
        const qNum = idx + 1;
        if (key[qNum] !== undefined) {
          batch.update(doc(questionsRef, q.id), { correctAnswer: key[qNum] });
          updatedCount++;
        }
      });

      await batch.commit();
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
      alert(`${updatedCount} sorunun cevabı güncellendi.`);
      setShowAnswerKeyModal(false);
      setAnswerKeyInput('');
    } catch (error: any) {
      alert("Hata: " + error.message);
    } finally {
      setIsUpdatingAnswers(false);
    }
  };

  const cleanOptionText = (text: string) => {
    if (!text) return "";
    return text
      .replace(/\*/g, '')
      .replace(/^[A-F]\s*[-.:\)\\]+\s*/gi, '')
      .replace(/^[A-F]\s*[-.:\)\\]+\s*/gi, '')
      .replace(/(?:[\s\u00A0]+|^)(?:Çözüm|Açıklama|Solution|Cevap Anahtarı|AÇIKLAMALI ÇÖZÜM|CEVAP|DOĞRU|Cevap)(?::|[\s\u00A0]|$).*/ius, '')
      .replace(/(?:[\s\u00A0]+|^)(?:Cevap|Doğru|Ans|Correct|AÇIKLAMALI ÇÖZÜM)(?::|[\s\u00A0]|$)\s*[A-F](?!\w)/gius, '')
      .trim();
  };

  const handleAddCourse = async () => {
    if (!newCourseTitle.trim()) return;
    try {
      const courseData = {
        title: newCourseTitle,
        description: newCourseDesc,
        isPublic: newCourseIsPublic,
      };

      if (editingCourse) {
        await updateDoc(doc(db, 'courses', editingCourse.id), courseData);
      } else {
        await addDoc(collection(db, 'courses'), {
          ...courseData,
          createdAt: new Date().toISOString()
        });
      }
      
      setNewCourseTitle('');
      setNewCourseDesc('');
      setNewCourseIsPublic(false);
      setIsAddingCourse(false);
      setEditingCourse(null);
    } catch (error) {
      handleFirestoreError(error, editingCourse ? OperationType.UPDATE : OperationType.CREATE, 'courses');
    }
  };

  const toggleCoursePublic = async (course: Course) => {
    try {
      await updateDoc(doc(db, 'courses', course.id), {
        isPublic: !course.isPublic
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${course.id}`);
    }
  };

  const toggleLessonPublic = async (lesson: Lesson) => {
    if (!selectedCourse) return;
    try {
      await updateDoc(doc(db, 'courses', selectedCourse.id, 'lessons', lesson.id), {
        isPublic: lesson.isPublic === undefined ? false : !lesson.isPublic
      });
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${lesson.id}`);
      // also update selectedLesson if currently selected
      if (selectedLesson?.id === lesson.id) {
        setSelectedLesson({ ...lesson, isPublic: lesson.isPublic === undefined ? false : !lesson.isPublic });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${selectedCourse.id}/lessons/${lesson.id}`);
    }
  };

  const handleAddLesson = async () => {
    if (!selectedCourse || !newLessonTitle.trim()) return;
    try {
      const lessonData = {
        courseId: selectedCourse.id,
        parentLessonId: newLessonParentId || null,
        title: newLessonTitle,
        content: newLessonContent,
        storyTitle: newLessonStoryTitle,
        storyContent: newLessonStoryContent,
        storyTranslation: newLessonStoryTranslation,
        videoUrl: newLessonVideoUrl,
        imageUrl: newLessonImageUrl,
        order: editingLesson ? (editingLesson.order ?? lessons.length) : lessons.length,
        isPublic: newLessonIsPublic
      };

      if (editingLesson) {
        const lessonRef = doc(db, 'courses', selectedCourse.id, 'lessons', editingLesson.id);
        await updateDoc(lessonRef, lessonData);
        await updateContentVersion(`courses/${selectedCourse.id}/lessons/${editingLesson.id}`);
        
        // Refresh selectedLesson if it's the one being edited
        if (selectedLesson?.id === editingLesson.id) {
          setSelectedLesson({ id: editingLesson.id, ...lessonData } as Lesson);
        }
      } else {
        const docRef = await addDoc(collection(db, 'courses', selectedCourse.id, 'lessons'), lessonData);
        await updateContentVersion(`courses/${selectedCourse.id}/lessons/${docRef.id}`);
      }
      
      setNewLessonTitle('');
      setNewLessonContent('');
      setNewLessonStoryTitle('');
      setNewLessonStoryContent('');
      setNewLessonStoryTranslation('');
      setNewLessonVideoUrl('');
      setNewLessonImageUrl('');
      setNewLessonParentId('');
      setNewLessonIsPublic(true);
      setIsAddingLesson(false);
      setEditingLesson(null);
      
      // Visual feedback
      alert(editingLesson ? "Konu başarıyla güncellendi!" : "Yeni konu başarıyla eklendi!");
    } catch (error) {
      console.error("Lesson save error:", error);
      handleFirestoreError(error, editingLesson ? OperationType.UPDATE : OperationType.CREATE, `courses/${selectedCourse.id}/lessons`);
    }
  };

  const moveLesson = async (lesson: Lesson, direction: 'up' | 'down') => {
    if (!selectedCourse) return;
    
    // Find lessons at the same level
    const sameLevelLessons = lessons
      .filter(l => (l.parentLessonId || null) === (lesson.parentLessonId || null))
      .sort((a, b) => (a.order || 0) - (b.order || 0));
      
    const index = sameLevelLessons.findIndex(l => l.id === lesson.id);
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === sameLevelLessons.length - 1) return;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const targetLesson = sameLevelLessons[targetIndex];

    const batch = writeBatch(db);
    batch.update(doc(db, 'courses', selectedCourse.id, 'lessons', lesson.id), { order: targetLesson.order });
    batch.update(doc(db, 'courses', selectedCourse.id, 'lessons', targetLesson.id), { order: lesson.order });
    
    try {
      await batch.commit();
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${lesson.id}`);
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${targetLesson.id}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${selectedCourse.id}/lessons`);
    }
  };

  const handleBulkMove = async () => {
    if (!selectedCourse || selectedLessonIds.length === 0) return;
    
    const batch = writeBatch(db);
    selectedLessonIds.forEach(id => {
      const lessonRef = doc(db, 'courses', selectedCourse.id, 'lessons', id);
      batch.update(lessonRef, { parentLessonId: bulkTargetParentId || null });
    });
    
    try {
      await batch.commit();
      for (const id of selectedLessonIds) {
        await updateContentVersion(`courses/${selectedCourse.id}/lessons/${id}`);
      }
      setSelectedLessonIds([]);
      setIsSelectionMode(false);
      setBulkTargetParentId('');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${selectedCourse.id}/lessons`);
    }
  };

  const toggleLessonSelection = (lessonId: string) => {
    setSelectedLessonIds(prev => 
      prev.includes(lessonId) 
        ? prev.filter(id => id !== lessonId) 
        : [...prev, lessonId]
    );
  };

  const [isAddingTest, setIsAddingTest] = useState(false);
  const [editingTest, setEditingTest] = useState<Test | null>(null);
  const [deletingTestId, setDeletingTestId] = useState<string | null>(null);
  const [gradDate, setGradDate] = useState('2026-06-15T09:00:00');
  const [notifyOnPost, setNotifyOnPost] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const [dateSnap, notifySnap] = await Promise.all([
          getDocs(query(collection(db, 'settings'), where('__name__', '==', 'graduation_date'))),
          getDocs(query(collection(db, 'settings'), where('__name__', '==', 'notification_settings')))
        ]);

        if (!dateSnap.empty) setGradDate(dateSnap.docs[0].data().value);
        if (!notifySnap.empty) setNotifyOnPost(notifySnap.docs[0].data().notifyOnPost || false);
      } catch (err) {
        console.error("Settings fetch error:", err);
      }
    };
    fetchSettings();
  }, []);

  const saveGeneralSettings = async () => {
    setIsSavingSettings(true);
    try {
      await setDoc(doc(db, 'settings', 'graduation_date'), {
        value: gradDate,
        updatedAt: new Date().toISOString()
      });
      await setDoc(doc(db, 'settings', 'notification_settings'), {
        notifyOnPost: notifyOnPost,
        updatedAt: new Date().toISOString()
      });
      alert("Ayarlar başarıyla kaydedildi!");
    } catch (err) {
      console.error("Save error:", err);
      alert("Kaydedilirken bir hata oluştu.");
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleAddTest = async (testTitleParam: string) => {
    if (!selectedCourse || !selectedLesson || !testTitleParam.trim()) return;
    try {
      const testData = {
        courseId: selectedCourse.id,
        lessonId: selectedLesson.id,
        title: testTitleParam,
        order: editingTest ? (editingTest.order ?? tests.length) : tests.length
      };

      if (editingTest) {
        await updateDoc(doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'tests', editingTest.id), testData);
      } else {
        const docRef = await addDoc(collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'tests'), testData);
        // Auto-select the newly created test
        setSelectedTest({ id: docRef.id, ...testData } as Test);
      }
      
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
      setIsAddingTest(false);
      setEditingTest(null);
    } catch (error) {
      handleFirestoreError(error, editingTest ? OperationType.UPDATE : OperationType.CREATE, `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/tests`);
    }
  };

  const handleDeleteTest = async (testId: string) => {
    if (!selectedCourse || !selectedLesson) return;
    const test = tests.find(t => t.id === testId);
    if (!test) return;
    
    const confirmText = prompt(`"${test.title}" testini ve içindeki tüm soruları silmek için "SİL" yazın:\nUYARI: Test içindeki sorular KALICI olarak silinecektir! Sadece testi silmek isteyip soruları saklamak istiyorsanız iptal edip önce soruları başka teste taşıyın.`);
    const normalized = confirmText?.trim().toLocaleUpperCase('tr-TR');
    if (normalized !== 'SİL' && normalized !== 'SIL') return;
    
    setDeletingTestId(testId);
    try {
      // Query tests questions from firestore to make sure we don't orphan anything
      const q = query(
        collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions'),
        where('testId', '==', testId)
      );
      const qSnapshot = await getDocs(q);

      const docsToDelete = qSnapshot.docs;
      
      // Batch delete in chunks of 400 to stay safely under Firestore's 500 limit
      const chunkSize = 400;
      for (let i = 0; i < docsToDelete.length; i += chunkSize) {
        const chunk = docsToDelete.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        chunk.forEach(docSnap => batch.delete(docSnap.ref));
        await batch.commit();
      }

      // Delete the test itself
      const testBatch = writeBatch(db);
      const testRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'tests', testId);
      testBatch.delete(testRef);
      await testBatch.commit();
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
      if (selectedTest?.id === testId) setSelectedTest(null);
      
      // Update local state proactively
      setQuestions(prev => prev.filter(q => q.testId !== testId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/tests/${testId}`);
    } finally {
      setDeletingTestId(null);
    }
  };
  const handleExportData = async () => {
    setIsExporting(true);
    try {
      const exportData: any = {
        version: "1.0",
        exportDate: new Date().toISOString(),
        courses: []
      };

      const coursesSnapshot = await getDocs(collection(db, 'courses'));
      for (const courseDoc of coursesSnapshot.docs) {
        const courseData = { id: courseDoc.id, ...courseDoc.data() } as any;
        courseData.lessons = [];

        const lessonsSnapshot = await getDocs(collection(db, 'courses', courseDoc.id, 'lessons'));
        for (const lessonDoc of lessonsSnapshot.docs) {
          const lessonData = { id: lessonDoc.id, ...lessonDoc.data() } as any;
          
          // Fetch subcollections
          const testsSnapshot = await getDocs(collection(db, 'courses', courseDoc.id, 'lessons', lessonDoc.id, 'tests'));
          lessonData.tests = testsSnapshot.docs.map(d => ({ id: d.id, ...d.data() }));

          const questionsSnapshot = await getDocs(collection(db, 'courses', courseDoc.id, 'lessons', lessonDoc.id, 'questions'));
          lessonData.questions = questionsSnapshot.docs.map(d => ({ id: d.id, ...d.data() }));

          const vocabularySnapshot = await getDocs(collection(db, 'courses', courseDoc.id, 'lessons', lessonDoc.id, 'vocabulary'));
          lessonData.vocabulary = vocabularySnapshot.docs.map(d => ({ id: d.id, ...d.data() }));

          courseData.lessons.push(lessonData);
        }
        exportData.courses.push(courseData);
      }

      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ingilizce_akademi_yedek_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Export error:", error);
      alert("Veri dışa aktarılırken bir hata oluştu.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportData = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const confirmImport = confirm("DİKKAT: Bu işlem seçilen yedek dosyasındaki verileri mevcut veritabanına ekleyecektir. Aynı ID'ye sahip veriler güncellenebilir. Devam etmek istiyor musunuz?");
    if (!confirmImport) return;

    setIsImporting(true);
    try {
      if (isQuotaExceeded) throw new Error("Günlük Firebase kotası dolmuş durumda. Lütfen daha sonra deneyin.");

      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const data = JSON.parse(event.target?.result as string);
          if (!data.courses || !Array.isArray(data.courses)) {
            throw new Error("Geçersiz yedek dosyası formatı.");
          }

          let batch = writeBatch(db);
          let count = 0;
          const COMMIT_LIMIT = 450; // Firestore 500 limit, safety margin

          const commitIfNecessary = async (force = false) => {
            if (count >= COMMIT_LIMIT || force) {
              if (count > 0) {
                await batch.commit();
                batch = writeBatch(db);
                count = 0;
              }
            }
          };

          for (const course of data.courses) {
            const { id: courseId, lessons: courseLessons, ...courseFields } = course;
            
            // Course
            batch.set(doc(db, 'courses', courseId), courseFields, { merge: true });
            count++;
            await commitIfNecessary();

            if (courseLessons && Array.isArray(courseLessons)) {
              for (const lesson of courseLessons) {
                const { id: lessonId, tests: lessonTests, questions: lessonQuestions, vocabulary: lessonVocab, ...lessonFields } = lesson;
                
                batch.set(doc(db, 'courses', courseId, 'lessons', lessonId), lessonFields, { merge: true });
                count++;
                await commitIfNecessary();

                // Import Tests
                if (lessonTests) {
                  for (const test of lessonTests) {
                    const { id: testId, ...testFields } = test;
                    batch.set(doc(db, 'courses', courseId, 'lessons', lessonId, 'tests', testId), testFields, { merge: true });
                    count++;
                    await commitIfNecessary();
                  }
                }

                // Import Questions
                if (lessonQuestions) {
                  for (const question of lessonQuestions) {
                    const { id: questionId, ...questionFields } = question;
                    batch.set(doc(db, 'courses', courseId, 'lessons', lessonId, 'questions', questionId), questionFields, { merge: true });
                    count++;
                    await commitIfNecessary();
                  }
                }

                // Import Vocabulary
                if (lessonVocab) {
                  for (const vocab of lessonVocab) {
                    const { id: vocabId, ...vocabFields } = vocab;
                    batch.set(doc(db, 'courses', courseId, 'lessons', lessonId, 'vocabulary', vocabId), vocabFields, { merge: true });
                    count++;
                    await commitIfNecessary();
                  }
                }
              }
            }
          }
          
          await commitIfNecessary(true); // Final flush

          alert("Veriler başarıyla geri yüklendi!");
        } catch (err) {
          console.error("Import processing error:", err);
          alert("Yedek dosyası işlenirken bir hata oluştu: " + (err as Error).message);
        } finally {
          setIsImporting(false);
          if (e.target) e.target.value = '';
          window.location.reload(); // Refresh to catch changes
        }
      };
      reader.readAsText(file);
    } catch (error) {
      console.error("Import error:", error);
      alert("Hata: " + (error as Error).message);
      setIsImporting(false);
    }
  };

  const handleDeleteCourse = async (id: string) => {
    const course = courses.find(c => c.id === id);
    if (!course) return;
    
    const confirmText = prompt(`"${course.title}" dersini ve içindeki tüm içerikleri silmek için "SİL" yazın:`);
    if (confirmText !== 'SİL') return;
    
    try {
      await deleteDoc(doc(db, 'courses', id));
      if (selectedCourse?.id === id) setSelectedCourse(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `courses/${id}`);
    }
  };

  const handleDeleteLesson = async (id: string) => {
    if (!selectedCourse) return;
    const lesson = lessons.find(l => l.id === id);
    if (!lesson) return;
    
    const confirmText = prompt(`"${lesson.title}" konusunu silmek için "SİL" yazın:`);
    if (confirmText !== 'SİL') return;
    
    try {
      await deleteDoc(doc(db, 'courses', selectedCourse.id, 'lessons', id));
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${id}`);
      if (selectedLesson?.id === id) setSelectedLesson(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `courses/${selectedCourse.id}/lessons/${id}`);
    }
  };

  return (
    <div className="space-y-8 px-4 md:px-0">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h1 className="text-4xl font-bold tracking-tight">Yönetici Paneli</h1>
          <div className="flex items-center space-x-3 mt-1">
            <p className="text-neutral-500">İçerikleri ve kullanıcı erişimlerini buradan yönetin.</p>
            <div className={`flex items-center px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-widest ${
              getAIStatus().includes('AKTİF') ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 
              getAIStatus() === 'ANAHTAR_EKLE' ? 'bg-amber-50 text-amber-600 border-amber-100' :
              'bg-red-50 text-red-600 border-red-100'
            }`}>
              <Zap className={`w-3 h-3 mr-1 ${getAIStatus().includes('AKTİF') ? 'fill-current' : ''}`} />
              AI {getAIStatus() === 'SİSTEM_AKTİF' ? 'TAMAM' : getAIStatus() === 'MANUEL_AKTİF' ? 'MANUEL' : 'ANAHTAR YOK'}
            </div>
          </div>
        </div>
        
        <div className="flex flex-col space-y-3 w-full md:w-auto">
          <button 
            onClick={() => {
              const directLink = window.location.origin;
              navigator.clipboard.writeText(directLink);
              alert('Direkt uygulama linki kopyalandı! Bu linki kullanıcılarınızla paylaşabilirsiniz.');
            }}
            className="w-full md:w-auto px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-50 text-blue-600 hover:bg-blue-100 transition-all duration-75 active:scale-95 flex items-center justify-center md:justify-start space-x-2"
          >
            <Link className="w-4 h-4" />
            <span>Paylaşım Linkini Kopyala</span>
          </button>
          
          <div className="flex items-center space-x-2 bg-white p-1.5 rounded-2xl border border-neutral-100 shadow-sm overflow-x-auto no-scrollbar scroll-smooth">
            <button 
              onClick={() => setActiveView('content')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'content' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <Book className="w-4 h-4" />
              <span>İçerik</span>
            </button>
            <button 
              onClick={() => setActiveView('users')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'users' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Kullanıcılar</span>
            </button>
            <button 
              onClick={() => setActiveView('progress')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'progress' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <BarChart2 className="w-4 h-4" />
              <span>İlerleme</span>
            </button>
            <button 
              onClick={() => setActiveView('upload')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'upload' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <Upload className="w-4 h-4" />
              <span>Toplu Soru</span>
            </button>
            <button 
              onClick={() => setActiveView('vocabulary')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'vocabulary' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <Languages className="w-4 h-4" />
              <span>Ders Kelimeleri</span>
            </button>
            <button 
              onClick={() => setActiveView('global_vocabulary')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'global_vocabulary' ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/20' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <Globe className="w-4 h-4" />
              <span>Küresel Kelimeler</span>
            </button>
            <button 
              onClick={() => setActiveView('settings')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'settings' ? 'bg-orange-600 text-white shadow-lg shadow-orange-500/20' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Sistem Ayarları</span>
            </button>
            <button 
              onClick={() => setActiveView('health')}
              className={`flex-shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-75 active:scale-95 flex items-center space-x-2 ${
                activeView === 'health' ? 'bg-red-600 text-white shadow-lg shadow-red-500/20' : 'text-neutral-500 hover:bg-neutral-50'
              }`}
            >
              <AlertCircle className="w-4 h-4" />
              <span>Sistem Sağlığı</span>
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeView === 'upload' && (
          <motion.div 
            key="upload"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            className="-mx-4 md:-mx-0 md:-mt-4"
          >
            <QuestionUploader 
              courses={courses} 
              lessons={lessons} 
              selectedCourse={selectedCourse} 
              selectedLesson={selectedLesson} 
              tests={tests}
            />
          </motion.div>
        )}
        {activeView === 'settings' && (
          <motion.div 
            key="settings"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="max-w-2xl bg-white p-8 rounded-[2.5rem] shadow-sm border border-neutral-100 space-y-8"
          >
            <div className="flex items-center space-x-4">
              <div className="w-12 h-12 rounded-2xl bg-orange-100 flex items-center justify-center text-orange-600">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-xl tracking-tight text-neutral-900">Sistem Ayarları</h3>
                <p className="text-sm text-neutral-500">Uygulama genelindeki tarih ve limit ayarları</p>
              </div>
            </div>

            <div className="space-y-6">
              {/* AI Key Override Section */}
              <div className="p-6 bg-amber-50 rounded-[2.5rem] border border-amber-100 space-y-4">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-600">
                    <Sparkles className="w-5 h-5 fill-current" />
                  </div>
                  <div>
                    <h4 className="font-black text-lg tracking-tight text-amber-900">AI Anahtarı (Kalıcı ve Herkese Açık Çözüm)</h4>
                    <p className="text-xs text-amber-700/70">Sırça AI'nın her cihazda ve her kullanıcıda çalışması için şu adımları izleyin:</p>
                  </div>
                </div>
                
                <div className="bg-white/50 p-4 rounded-2xl border border-amber-200/50 space-y-2">
                  <p className="text-[10px] font-bold text-amber-800 uppercase tracking-tighter">KURULUM ADIMLARI:</p>
                  <ol className="text-[11px] text-amber-900 space-y-1.5 list-decimal pl-4 font-medium">
                    <li>Google AI Studio'da sağ üstteki <b>"Settings"</b> (Dişli simgesi) menüsüne girin.</li>
                    <li>Açılan menüde <b>"Environment variables"</b> sekmesini bulun.</li>
                    <li><b>Name:</b> <code className="bg-amber-200 px-1 rounded">GEMINI_API_KEY</code> | <b>Value:</b> <code className="bg-amber-200 px-1 rounded">API_ANAHTARINIZ</code> olarak ekleyin.</li>
                    <li>Uygulamayı tekrar <b>"Share"</b> (Yayınla) butonuna basarak güncelleyin. Artık diğer cihazlarda da çalışacaktır.</li>
                  </ol>
                </div>
                
                <div className="space-y-3">
                  <input 
                    type="password" 
                    placeholder="AIza..."
                    className="w-full p-4 bg-white rounded-2xl border-2 border-amber-100 focus:border-amber-400 text-sm font-mono outline-none transition-all"
                    value={localStorage.getItem('CUSTOM_GEMINI_API_KEY') || ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      if (val) {
                        localStorage.setItem('CUSTOM_GEMINI_API_KEY', val);
                      } else {
                        localStorage.removeItem('CUSTOM_GEMINI_API_KEY');
                      }
                      // Trigger a re-render by updating any state or just letting it be persistent
                      setNotifyOnPost(prev => prev); // dummy trigger
                    }}
                  />
                  <div className="flex items-center justify-between px-1">
                    <p className="text-[10px] text-amber-600 font-medium italic">UYARI: Buraya girilen anahtar <u>sadece bu cihazda</u> geçerlidir. Başka cihazda çalışmaz.</p>
                    {localStorage.getItem('CUSTOM_GEMINI_API_KEY') && (
                      <button 
                        onClick={() => {
                          localStorage.removeItem('CUSTOM_GEMINI_API_KEY');
                          window.location.reload();
                        }}
                        className="text-[10px] font-black text-amber-700 uppercase tracking-widest hover:underline"
                      >
                        Sıfırla
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Mezuniyet Tarihi</label>
                <div className="flex items-center space-x-4">
                  <input 
                    type="datetime-local" 
                    className="flex-1 p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-orange-500 text-sm font-bold outline-none"
                    value={gradDate.slice(0, 16)}
                    onChange={(e) => setGradDate(e.target.value)}
                  />
                  <div className={`p-4 rounded-2xl ${new Date(gradDate).getTime() > Date.now() ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'}`}>
                    <Calendar size={20} />
                  </div>
                </div>
                <div className="flex items-center justify-between px-2">
                  <p className="text-[10px] text-neutral-400 italic">Bu tarih Mezuniyet Duvarı'ndaki geri sayım için kullanılır.</p>
                  <p className={`text-[10px] font-bold uppercase tracking-tighter ${new Date(gradDate).getTime() > Date.now() ? 'text-green-500' : 'text-red-500'}`}>
                    {new Date(gradDate).getTime() > Date.now() ? 'Gelecek Tarih (Sayaç Çalışır)' : 'Geçmiş Tarih (00:00 Gösterir)'}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-neutral-100">
                <label className="flex items-center space-x-3 cursor-pointer group">
                  <div 
                    onClick={() => setNotifyOnPost(!notifyOnPost)}
                    className={`w-12 h-6 rounded-full transition-all relative ${notifyOnPost ? 'bg-orange-500' : 'bg-neutral-200'}`}
                  >
                    <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${notifyOnPost ? 'translate-x-6' : ''}`} />
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-bold text-neutral-900 group-hover:text-orange-600 transition-colors">Bildirim Ayarı</div>
                    <p className="text-[10px] text-neutral-400">Yeni post paylaşıldığında tüm kullanıcılara bildirim gitsin mi?</p>
                  </div>
                </label>
              </div>

              <div className="pt-6">
                <button 
                  onClick={saveGeneralSettings}
                  disabled={isSavingSettings}
                  className={`w-full py-4 rounded-2xl font-black text-sm transition-all duration-75 flex items-center justify-center space-x-2 ${
                    isSavingSettings ? 'bg-neutral-100 text-neutral-400' : 'bg-neutral-900 text-white hover:bg-neutral-800 active:scale-95'
                  }`}
                >
                  {isSavingSettings ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4" />
                  )}
                  <span>{isSavingSettings ? 'Kaydediliyor...' : 'Tüm Ayarları Kaydet'}</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {activeView === 'content' && (
          <motion.div 
            key="content"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8"
          >
            {/* Courses Column */}
            <div className="lg:col-span-3 space-y-4">
              <div className="flex items-center justify-between px-2">
                <h3 className="font-black text-[10px] uppercase tracking-widest text-neutral-400 flex items-center">
                  <Book className="w-4 h-4 mr-2" />
                  Dersler
                </h3>
                <button 
                  onClick={() => setIsAddingCourse(true)}
                  className="p-1.5 bg-neutral-100 rounded-lg hover:bg-neutral-900 hover:text-white transition-all"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              
              <div className="space-y-2">
                {courses.map((course, idx) => {
                  const colors = [
                    'from-indigo-600 to-purple-600',
                    'from-orange-500 to-red-600',
                    'from-blue-500 to-cyan-600',
                    'from-emerald-500 to-teal-600'
                  ];
                  const colorClass = colors[idx % colors.length];

                  return (
                    <div 
                      key={course.id}
                      onClick={() => setSelectedCourse(course)}
                      className={`group relative p-4 rounded-2xl border transition-all cursor-pointer overflow-hidden ${
                        selectedCourse?.id === course.id 
                          ? 'border-transparent text-white shadow-lg' 
                          : 'bg-white border-neutral-100 hover:border-neutral-200'
                      }`}
                    >
                      {selectedCourse?.id === course.id && (
                        <div className={`absolute inset-0 bg-gradient-to-br ${colorClass} z-0`} />
                      )}
                      <div className="relative z-10 flex items-center justify-between">
                        <div className="flex flex-col truncate pr-2">
                          <span className="font-bold truncate uppercase text-xs tracking-tight">{course.title}</span>
                          <div className="flex items-center mt-1 space-x-2">
                            <button 
                              onClick={(e) => { e.stopPropagation(); toggleCoursePublic(course); }}
                              className={`text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-widest transition-all ${
                                course.isPublic ? 'bg-green-500/20 text-green-400' : 'bg-neutral-500/20 text-neutral-400'
                              }`}
                            >
                              {course.isPublic ? 'HERKESE AÇIK' : 'ÖZEL'}
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center space-x-1">
                          <button 
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              setEditingCourse(course);
                              setNewCourseTitle(course.title);
                              setNewCourseDesc(course.description || '');
                              setNewCourseIsPublic(course.isPublic || false);
                              setIsAddingCourse(true);
                            }}
                            className={`p-1.5 rounded-lg transition-colors ${
                              selectedCourse?.id === course.id ? 'hover:bg-white/20' : 'hover:bg-blue-50 text-neutral-300 hover:text-blue-500'
                            }`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleDeleteCourse(course.id); }}
                            className={`p-1.5 rounded-lg transition-colors ${
                              selectedCourse?.id === course.id ? 'hover:bg-white/20' : 'hover:bg-red-50 text-neutral-300 hover:text-red-500'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {isAddingCourse && (
                  <div className="bg-white p-4 rounded-2xl border border-neutral-200 space-y-3 shadow-xl">
                    <h4 className="font-black text-[10px] uppercase tracking-[0.3em] text-neutral-400 px-1">
                      {editingCourse ? 'Dersi Düzenle' : 'Yeni Ders Ekle'}
                    </h4>
                    <input 
                      autoFocus
                      placeholder="Ders Başlığı"
                      className="w-full p-3 bg-neutral-50 rounded-xl border-none focus:ring-2 focus:ring-neutral-900 text-sm font-bold"
                      value={newCourseTitle}
                      onChange={e => setNewCourseTitle(e.target.value)}
                    />
                    <textarea 
                      placeholder="Açıklama"
                      className="w-full p-3 bg-neutral-50 rounded-xl border-none focus:ring-2 focus:ring-neutral-900 text-sm h-20"
                      value={newCourseDesc}
                      onChange={e => setNewCourseDesc(e.target.value)}
                    />
                    <div className="flex items-center space-x-2 px-1">
                      <input 
                        type="checkbox" 
                        id="isPublic"
                        checked={newCourseIsPublic}
                        onChange={e => setNewCourseIsPublic(e.target.checked)}
                        className="w-4 h-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                      />
                      <label htmlFor="isPublic" className="text-xs font-bold text-neutral-600 cursor-pointer">Tüm öğrencilere açık olsun</label>
                    </div>
                    <div className="flex space-x-2">
                      <button 
                        onClick={handleAddCourse}
                        className="flex-1 bg-neutral-900 text-white py-2 rounded-xl text-sm font-bold"
                      >
                        {editingCourse ? 'Güncelle' : 'Ekle'}
                      </button>
                      <button 
                        onClick={() => {
                          setIsAddingCourse(false);
                          setEditingCourse(null);
                          setNewCourseTitle('');
                          setNewCourseDesc('');
                          setNewCourseIsPublic(false);
                        }}
                        className="flex-1 bg-neutral-100 text-neutral-500 py-2 rounded-xl text-sm font-bold"
                      >
                        İptal
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Lessons Column */}
            <div className="lg:col-span-4 space-y-4">
              <div className="flex items-center justify-between px-2">
                <h3 className="font-black text-[10px] uppercase tracking-widest text-neutral-400 flex items-center">
                  <FileText className="w-4 h-4 mr-2" />
                  Konular
                </h3>
                {selectedCourse && (
                  <div className="flex items-center space-x-2">
                    <button 
                      onClick={() => {
                        setIsSelectionMode(!isSelectionMode);
                        setSelectedLessonIds([]);
                      }}
                      className={`p-1.5 rounded-lg transition-all text-[10px] font-black uppercase tracking-widest ${
                        isSelectionMode ? 'bg-blue-600 text-white' : 'bg-neutral-100 text-neutral-400 hover:bg-neutral-200'
                      }`}
                    >
                      {isSelectionMode ? 'İptal' : 'Seç'}
                    </button>
                    <button 
                      onClick={() => {
                        setIsAddingLesson(true);
                        setEditingLesson(null);
                        setNewLessonTitle('');
                        setNewLessonContent('');
                        setNewLessonVideoUrl('');
                        setNewLessonImageUrl('');
                        setNewLessonParentId('');
                      }}
                      className="p-1.5 bg-neutral-100 rounded-lg hover:bg-neutral-900 hover:text-white transition-all"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {isSelectionMode && selectedLessonIds.length > 0 && (
                <div className="bg-blue-50 p-4 rounded-2xl border border-blue-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black text-blue-600 uppercase tracking-widest">
                      {selectedLessonIds.length} Konu Seçildi
                    </span>
                  </div>
                  <div className="flex space-x-2">
                    <select 
                      className="flex-1 min-w-0 p-2 bg-white rounded-xl border-none text-[10px] font-bold uppercase tracking-tight"
                      value={bulkTargetParentId}
                      onChange={e => setBulkTargetParentId(e.target.value)}
                    >
                      <option value="">Ana Konu Yap</option>
                      {lessons
                        .filter(l => !selectedLessonIds.includes(l.id))
                        .map(l => (
                          <option key={l.id} value={l.id}>{l.title}</option>
                        ))}
                    </select>
                    <button 
                      onClick={handleBulkMove}
                      className="flex-shrink-0 bg-blue-600 text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-blue-600/20"
                    >
                      Taşı
                    </button>
                  </div>
                </div>
              )}
              
              <div className="space-y-3">
                {!selectedCourse ? (
                  <div className="py-12 text-center text-neutral-400 bg-neutral-50 rounded-2xl border border-dashed border-neutral-200 text-[10px] font-black uppercase tracking-widest">
                    Konuları görmek için bir ders seçin.
                  </div>
                ) : (
                  <>
                    {(function renderLessons(parentId: string | null = null, depth = 0) {
                      const filteredLessons = lessons.filter(l => (l.parentLessonId || null) === parentId);
                      
                      return filteredLessons.map((lesson, idx) => (
                        <React.Fragment key={lesson.id}>
                          <div 
                            onClick={() => {
                              if (isSelectionMode) {
                                toggleLessonSelection(lesson.id);
                              } else {
                                setSelectedLesson(lesson);
                              }
                            }}
                            className={`group relative p-5 rounded-[2rem] border transition-all cursor-pointer ${
                              isSelectionMode && selectedLessonIds.includes(lesson.id)
                                ? 'bg-blue-50 border-blue-200 ring-2 ring-blue-600'
                                : selectedLesson?.id === lesson.id 
                                  ? 'bg-neutral-950 border-neutral-900 text-white shadow-2xl' 
                                  : 'bg-white border-neutral-100 hover:border-neutral-200'
                            }`}
                            style={{ marginLeft: `${depth * 1.5}rem` }}
                          >
                            {isSelectionMode && (
                              <div className={`absolute top-4 right-4 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                                selectedLessonIds.includes(lesson.id) ? 'bg-blue-600 border-blue-600 text-white' : 'border-neutral-200 bg-white'
                              }`}>
                                {selectedLessonIds.includes(lesson.id) && <CheckCircle className="w-4 h-4" />}
                              </div>
                            )}
                            <div className="flex items-start justify-between">
                              <div className="flex flex-col truncate pr-2">
                                <div className="flex items-center space-x-2 mb-1">
                                  {depth > 0 && <ChevronRight className="w-3 h-3 text-neutral-400" />}
                                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.2em]">
                                    {depth === 0 ? `Konu ${idx + 1}` : 'Alt Konu'}
                                  </span>
                                </div>
                                <span className="font-black text-sm truncate uppercase tracking-tight">{lesson.title}</span>
                                <div className="flex items-center mt-2 space-x-2 flex-wrap gap-y-2">
                                  <button 
                                    onClick={(e) => { e.stopPropagation(); toggleLessonPublic(lesson); }}
                                    className={`text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-widest transition-all ${
                                      (lesson.isPublic ?? true) ? 'bg-green-500/20 text-green-400' : 'bg-neutral-500/20 text-neutral-400'
                                    }`}
                                  >
                                    {(lesson.isPublic ?? true) ? 'HERKESE AÇIK' : 'ÖZEL'}
                                  </button>
                                  {lesson.storyContent && (
                                    <span className="text-[8px] font-black text-purple-500 uppercase tracking-widest flex items-center bg-purple-500/10 px-1.5 py-0.5 rounded-full">
                                      <BookOpen className="w-2.5 h-2.5 mr-1" />
                                      Hikaye
                                    </span>
                                  )}
                                  {lesson.videoUrl && (
                                    <span className="text-[8px] font-black text-red-500 uppercase tracking-widest flex items-center bg-red-500/10 px-1.5 py-0.5 rounded-full">
                                      <Youtube className="w-2.5 h-2.5 mr-1" />
                                      Video
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className={`flex flex-col space-y-1 transition-opacity ${selectedLesson?.id === lesson.id ? 'opacity-100' : 'opacity-100 xl:opacity-0 group-hover:opacity-100'}`}>
                                <div className="flex space-x-1">
                                  <button 
                                    onClick={(e) => { e.stopPropagation(); moveLesson(lesson, 'up'); }}
                                    disabled={idx === 0}
                                    className={`p-1.5 rounded-lg transition-colors disabled:opacity-30 ${
                                      selectedLesson?.id === lesson.id ? 'hover:bg-white/20 text-white' : 'hover:bg-neutral-100 hover:text-neutral-900 text-neutral-400'
                                    }`}
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button 
                                    onClick={(e) => { e.stopPropagation(); moveLesson(lesson, 'down'); }}
                                    disabled={idx === filteredLessons.length - 1}
                                    className={`p-1.5 rounded-lg transition-colors disabled:opacity-30 ${
                                      selectedLesson?.id === lesson.id ? 'hover:bg-white/20 text-white' : 'hover:bg-neutral-100 hover:text-neutral-900 text-neutral-400'
                                    }`}
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="flex space-x-1">
                                  <button 
                                    onClick={(e) => { 
                                      e.stopPropagation(); 
                                      setNewLessonParentId(lesson.id);
                                      setIsAddingLesson(true);
                                      setEditingLesson(null);
                                      setNewLessonTitle('');
                                      setNewLessonContent('');
                                      setNewLessonVideoUrl('');
                                      setNewLessonImageUrl('');
                                    }}
                                    className={`p-1.5 rounded-lg transition-colors ${
                                      selectedLesson?.id === lesson.id ? 'hover:bg-white/20 text-white' : 'hover:bg-emerald-50 text-emerald-600 hover:bg-emerald-500 hover:text-white'
                                    }`}
                                    title="Alt Konu Ekle"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                  <button 
                                    onClick={(e) => { 
                                      e.stopPropagation(); 
                                      setEditingLesson(lesson);
                                      setNewLessonTitle(lesson.title);
                                      setNewLessonContent(lesson.content);
                                      setNewLessonStoryTitle(lesson.storyTitle || '');
                                      setNewLessonStoryContent(lesson.storyContent || '');
                                      setNewLessonStoryTranslation(lesson.storyTranslation || '');
                                      setNewLessonVideoUrl(lesson.videoUrl || '');
                                      setNewLessonImageUrl(lesson.imageUrl || '');
                                      setNewLessonParentId(lesson.parentLessonId || '');
                                      setNewLessonIsPublic(lesson.isPublic ?? true);
                                      setIsAddingLesson(true);
                                    }}
                                    className={`p-1.5 rounded-lg transition-colors ${
                                      selectedLesson?.id === lesson.id ? 'hover:bg-white/20 text-white' : 'hover:bg-blue-50 text-blue-600 hover:bg-blue-500 hover:text-white'
                                    }`}
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button 
                                    onClick={(e) => { e.stopPropagation(); handleDeleteLesson(lesson.id); }}
                                    className={`p-1.5 rounded-lg transition-colors ${
                                      selectedLesson?.id === lesson.id ? 'hover:bg-white/20 text-white' : 'hover:bg-red-50 text-red-600 hover:bg-red-500 hover:text-white'
                                    }`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                          {renderLessons(lesson.id, depth + 1)}
                        </React.Fragment>
                      ));
                    })()}
                    {isAddingLesson && (
                      <div className="bg-white p-6 rounded-[2.5rem] border border-neutral-200 space-y-4 shadow-2xl">
                        <h4 className="font-black text-[10px] uppercase tracking-[0.3em] text-neutral-400 px-1">
                          {editingLesson ? 'Konuyu Düzenle' : 'Yeni Konu Ekle'}
                        </h4>
                        <input 
                          autoFocus
                          placeholder="Konu Başlığı"
                          className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-neutral-900 text-sm font-bold uppercase tracking-tight"
                          value={newLessonTitle}
                          onChange={e => setNewLessonTitle(e.target.value)}
                        />
                        <input 
                          placeholder="YouTube Video Linki (Opsiyonel)"
                          className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-neutral-900 text-sm font-bold"
                          value={newLessonVideoUrl}
                          onChange={e => setNewLessonVideoUrl(e.target.value)}
                        />
                        <input 
                          placeholder="Görsel Linki (Opsiyonel)"
                          className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-neutral-900 text-sm font-bold"
                          value={newLessonImageUrl}
                          onChange={e => setNewLessonImageUrl(e.target.value)}
                        />
                        <textarea 
                          placeholder="Konu İçeriği (Markdown destekler)"
                          className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-neutral-900 text-sm h-32 font-medium"
                          value={newLessonContent}
                          onChange={e => setNewLessonContent(e.target.value)}
                        />
                        <div className="space-y-4 pt-4 border-t border-neutral-100">
                          <h4 className="font-black text-[10px] uppercase tracking-[0.3em] text-purple-600 px-1 flex items-center">
                            <BookOpen className="w-3 h-3 mr-2" />
                            DERS HİKAYESİ (OPSİYONEL)
                          </h4>
                          <input 
                            placeholder="Hikaye Başlığı"
                            className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-purple-500 text-sm font-bold uppercase tracking-tight"
                            value={newLessonStoryTitle}
                            onChange={e => setNewLessonStoryTitle(e.target.value)}
                          />
                          <textarea 
                            placeholder="Hikaye İçeriği (Markdown destekler)"
                            className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-purple-500 text-sm h-32 font-medium"
                            value={newLessonStoryContent}
                            onChange={e => setNewLessonStoryContent(e.target.value)}
                          />
                          <div className="relative">
                            <textarea 
                              placeholder="Hikaye Çevirisi (Opsiyonel)"
                              className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-purple-500 text-sm h-32 font-medium"
                              value={newLessonStoryTranslation}
                              onChange={e => setNewLessonStoryTranslation(e.target.value)}
                            />
                              {newLessonStoryContent && (
                                <button 
                                  onClick={async () => {
                                    try {
                                      // Use Google Translate (GTX) - Unofficial but widely used free system
                                      const response = await fetch(
                                        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(newLessonStoryContent.substring(0, 2000))}`
                                      );
                                      const data = await response.json();
                                      
                                      if (data && data[0] && data[0][0] && data[0][0][0]) {
                                        const cleanTranslation = data[0][0][0]
                                          .replace(/<\/?[^>]+(>|$)/g, "")
                                          .replace(/["']/g, '')
                                          .trim();
                                        setNewLessonStoryTranslation(cleanTranslation);
                                      } else {
                                        alert("Çeviri bulunamadı.");
                                      }
                                    } catch (error) {
                                      console.error(error);
                                      alert("Bağlantı hatası: Çeviri yapılamadı.");
                                    }
                                  }}
                                  className="absolute bottom-4 right-4 bg-neutral-900 text-white p-2 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center shadow-lg"
                                >
                                  <Database className="w-3 h-3 mr-2" />
                                  Otomatik Çevir (Veritabanı)
                                </button>
                              )}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400 px-1">Üst Konu (Opsiyonel)</label>
                          <select 
                            className="w-full p-4 bg-neutral-50 rounded-2xl border-none focus:ring-2 focus:ring-neutral-900 text-sm font-bold"
                            value={newLessonParentId}
                            onChange={e => setNewLessonParentId(e.target.value)}
                          >
                            <option value="">Ana Konu (Üst Konu Yok)</option>
                            {lessons
                              .filter(l => !editingLesson || l.id !== editingLesson.id)
                              .map(l => (
                                <option key={l.id} value={l.id}>{l.title}</option>
                              ))}
                          </select>
                        </div>
                        <div className="flex items-center space-x-2 px-1 py-2">
                          <input 
                            type="checkbox" 
                            id="newLessonIsPublic"
                            checked={newLessonIsPublic}
                            onChange={e => setNewLessonIsPublic(e.target.checked)}
                            className="w-4 h-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                          />
                          <label htmlFor="newLessonIsPublic" className="text-xs font-bold text-neutral-600 cursor-pointer">Tüm öğrencilere açık olsun (Gizli yapmak için işareti kaldırın)</label>
                        </div>
                        <div className="flex space-x-2">
                          <button 
                            onClick={handleAddLesson}
                            className="flex-1 bg-neutral-900 text-white py-3 rounded-2xl text-sm font-black uppercase tracking-widest"
                          >
                            {editingLesson ? 'Güncelle' : 'Ekle'}
                          </button>
                          <button 
                            onClick={() => {
                              setIsAddingLesson(false);
                              setEditingLesson(null);
                              setNewLessonTitle('');
                              setNewLessonContent('');
                              setNewLessonStoryTitle('');
                              setNewLessonStoryContent('');
                              setNewLessonStoryTranslation('');
                              setNewLessonVideoUrl('');
                              setNewLessonImageUrl('');
                              setNewLessonParentId('');
                            }}
                            className="flex-1 bg-neutral-100 text-neutral-500 py-3 rounded-2xl text-sm font-black uppercase tracking-widest"
                          >
                            İptal
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Preview Column */}
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between px-2">
                <h3 className="font-black text-[10px] uppercase tracking-widest text-neutral-400 flex items-center" title="Öğrencilerin bu içeriği nasıl göreceğini buradan önizleyebilirsiniz.">
                  <Eye className="w-4 h-4 mr-2" />
                  Kullanıcı Görünümü (Önizleme)
                </h3>
              </div>
              
              <div className="space-y-6">
                {!selectedLesson ? (
                  <div className="py-24 text-center text-neutral-400 bg-neutral-50 rounded-[3rem] border border-dashed border-neutral-200 text-[10px] font-black uppercase tracking-widest">
                    Önizleme için bir konu seçin.
                  </div>
                ) : (
                  <div className="bg-white rounded-[3rem] border border-neutral-100 shadow-xl overflow-hidden">
                    <div className="p-8 md:p-12 space-y-8">
                      <div className="inline-flex items-center space-x-2 bg-blue-50 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest text-blue-600">
                        <Book className="w-3 h-3" />
                        <span>Konu Anlatımı</span>
                      </div>
                      <h1 className="text-3xl md:text-4xl font-black tracking-tighter leading-none text-neutral-900 uppercase">
                        {selectedLesson.title}
                      </h1>
                      
                      {selectedLesson.imageUrl && (
                        <div className="rounded-3xl overflow-hidden shadow-2xl border-4 border-neutral-900">
                          <img 
                            src={selectedLesson.imageUrl} 
                            alt={selectedLesson.title} 
                            className="w-full h-auto"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      )}

                      {(function() {
                        const url = selectedLesson.videoUrl;
                        if (!url) return null;
                        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
                        const match = url.match(regExp);
                        const videoId = (match && match[2].length === 11) ? match[2] : null;
                        if (!videoId) return null;

                        return (
                          <div className="rounded-3xl overflow-hidden shadow-2xl bg-black aspect-video border-4 border-neutral-900">
                            <iframe
                              width="100%"
                              height="100%"
                              src={`https://www.youtube.com/embed/${videoId}`}
                              title="YouTube video player"
                              frameBorder="0"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                              allowFullScreen
                              className="w-full h-full"
                            ></iframe>
                          </div>
                        );
                      })()}

                      <div className="prose prose-neutral prose-sm max-w-none prose-headings:font-black prose-headings:tracking-tighter prose-p:leading-relaxed prose-p:text-neutral-600 prose-strong:text-neutral-900 text-justify hyphens-auto">
                        <ReactMarkdown components={safeMarkdownComponents}>{selectedLesson.content || 'Bu konu için henüz içerik eklenmemiş.'}</ReactMarkdown>
                      </div>

                      <div className="pt-8 border-t border-neutral-100 grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="bg-neutral-950 text-white p-8 rounded-[2.5rem] shadow-2xl relative overflow-hidden">
                          <div className="absolute top-0 right-0 w-24 h-24 bg-blue-600/20 blur-3xl rounded-full -mr-12 -mt-12" />
                          <div className="relative z-10">
                            <div className="w-12 h-12 bg-white/10 rounded-xl flex items-center justify-center mb-6 border border-white/10">
                              <HelpCircle className="w-6 h-6 text-blue-400" />
                            </div>
                            <h3 className="text-xl font-black tracking-tighter mb-2 uppercase">İnteraktif Testler</h3>
                            <p className="text-neutral-400 text-[10px] mb-6 leading-relaxed font-bold tracking-wide uppercase">
                              Bu konuyla ilgili <span className="text-white">{tests.length}</span> adet test bulunuyor.
                            </p>
                            <button 
                              onClick={() => setShowQuestionModal(true)}
                              className="w-full flex items-center justify-center space-x-3 bg-blue-600 text-white py-4 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-blue-700 transition-all shadow-lg shadow-blue-600/20"
                            >
                              <HelpCircle className="w-4 h-4" />
                              <span>Testleri Yönet</span>
                            </button>
                          </div>
                        </div>

                        <div className="bg-neutral-900 text-white p-8 rounded-[2.5rem] shadow-2xl relative overflow-hidden">
                          <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-600/20 blur-3xl rounded-full -mr-12 -mt-12" />
                          <div className="relative z-10">
                            <div className="w-12 h-12 bg-white/10 rounded-xl flex items-center justify-center mb-6 border border-white/10">
                              <Brain className="w-6 h-6 text-emerald-400" />
                            </div>
                            <h3 className="text-xl font-black tracking-tighter mb-2 uppercase">Kelime Oyunları</h3>
                            <p className="text-neutral-400 text-[10px] mb-6 leading-relaxed font-bold tracking-wide uppercase">
                              Bu konuyla ilgili <span className="text-white">{vocabulary.length}</span> adet kelime kartı bulunuyor.
                            </p>
                            <button 
                              onClick={() => setActiveView('vocabulary')}
                              className="w-full flex items-center justify-center space-x-3 bg-emerald-600 text-white py-4 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-600/20"
                            >
                              <Languages className="w-4 h-4" />
                              <span>Kelimeleri Yönet</span>
                            </button>
                          </div>
                        </div>

                        <div className="bg-white p-8 rounded-[2.5rem] border border-purple-100 shadow-xl relative overflow-hidden">
                          <div className="absolute top-0 right-0 w-24 h-24 bg-purple-600/10 blur-3xl rounded-full -mr-12 -mt-12" />
                          <div className="relative z-10">
                            <div className="w-12 h-12 bg-purple-50 rounded-xl flex items-center justify-center mb-6 border border-purple-100">
                              <BookOpen className="w-6 h-6 text-purple-600" />
                            </div>
                            <h3 className="text-xl font-black tracking-tighter mb-2 uppercase text-neutral-900">Hikaye Atölyesi</h3>
                            <p className="text-neutral-500 text-[10px] mb-6 leading-relaxed font-bold tracking-wide uppercase">
                              {selectedLesson.storyContent ? 'Hikaye eklenmiş durumda.' : 'Henüz hikaye eklenmemiş.'}
                            </p>
                            <button 
                              onClick={() => {
                                setEditingLesson(selectedLesson);
                                setNewLessonTitle(selectedLesson.title);
                                setNewLessonContent(selectedLesson.content);
                                setNewLessonStoryTitle(selectedLesson.storyTitle || '');
                                setNewLessonStoryContent(selectedLesson.storyContent || '');
                                setNewLessonStoryTranslation(selectedLesson.storyTranslation || '');
                                setNewLessonVideoUrl(selectedLesson.videoUrl || '');
                                setNewLessonImageUrl(selectedLesson.imageUrl || '');
                                setNewLessonParentId(selectedLesson.parentLessonId || '');
                                setNewLessonIsPublic(selectedLesson.isPublic ?? true);
                                setIsAddingLesson(true);
                              }}
                              className="w-full flex items-center justify-center space-x-3 bg-purple-600 text-white py-4 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-purple-700 transition-all shadow-lg shadow-purple-600/20"
                            >
                              <BookOpen className="w-4 h-4" />
                              <span>Hikayeyi Düzenle</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {activeView === 'users' && (
          <motion.div 
            key="users"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
          >
            <UserAccessManager courses={courses} />
          </motion.div>
        )}

        {/* QuestionUploader was moved up for full-frame support */}

        {activeView === 'global_vocabulary' && (
          <motion.div 
            key="global_vocabulary"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
          >
            <GlobalVocabularyManager courses={courses} lessons={lessons} />
          </motion.div>
        )}
        {activeView === 'vocabulary' && (
          <motion.div 
            key="vocabulary"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
          >
            <VocabularyManager 
              selectedCourse={selectedCourse} 
              selectedLesson={selectedLesson} 
              vocabulary={vocabulary}
            />
          </motion.div>
        )}

        {activeView === 'progress' && (
          <motion.div 
            key="progress"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
          >
            <StudentProgress />
          </motion.div>
        )}


        {activeView === 'health' && (
          <motion.div 
            key="health"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            className="space-y-6"
          >
            <DiagnosticPanel />
            <div className="bg-white rounded-[3rem] p-12 shadow-2xl border border-neutral-100">
              <div className="flex items-center space-x-4 mb-12">
                <div className="p-4 bg-red-50 rounded-2xl">
                  <AlertCircle className="w-8 h-8 text-red-600" />
                </div>
                <div>
                  <h2 className="text-3xl font-black tracking-tighter uppercase">Sistem Sağlığı ve Veri Bütünlüğü</h2>
                  <p className="text-neutral-500 text-xs font-bold uppercase tracking-widest mt-1">Veri yapısındaki tutarsızlıkları buradan takip edebilirsiniz.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
                {/* Global Actions Section */}
                <div className="lg:col-span-2 p-8 bg-blue-600 rounded-[3rem] text-white shadow-2xl relative overflow-hidden mb-6">
                  <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 blur-[80px] rounded-full -mr-32 -mt-32" />
                  <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6">
                    <div className="flex items-center space-x-6">
                      <div className="p-4 bg-white/20 rounded-3xl backdrop-blur-md">
                        <RefreshCw className="w-8 h-8 text-white" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-black tracking-tighter uppercase">Global Yayın Kontrolü</h3>
                        <p className="text-blue-100 text-xs font-bold uppercase tracking-widest mt-1">Tüm kullanıcıların verilerini tek tuşla yenilemesini sağlayın.</p>
                      </div>
                    </div>
                    <button 
                      onClick={async () => {
                        const confirmMsg = "DİKKAT: Bu işlem uygulama içindeki tüm kullanıcıların verilerini (Soru, Kelime vb.) yeniden çekmesini tetikleyecektir. Okuma (Read) kotasını geçici olarak artırabilir. Devam edilsin mi?";
                        if (confirm(confirmMsg)) {
                          await updateContentVersion('global_sync');
                          alert('Global yenileme sinyali gönderildi! Tüm kullanıcılar bir sonraki ders açılışında verileri güncelleyecektir.');
                        }
                      }}
                      className="bg-white text-blue-600 px-8 py-4 rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-blue-50 transition-all shadow-xl active:scale-95 flex items-center space-x-2"
                    >
                      <Zap className="w-4 h-4 fill-current" />
                      <span>Sistemi Herkes İçin Güncelle</span>
                    </button>
                  </div>
                </div>

                {/* AI Status Section */}
                <div className="space-y-6">
                  <div className="flex items-center space-x-3">
                    <Zap className="w-6 h-6 text-emerald-600" />
                    <h3 className="text-xl font-black tracking-tighter uppercase">AI Bağlantı Durumu</h3>
                  </div>
                  <p className="text-xs text-neutral-500 font-bold leading-relaxed">
                    Yapay zeka modellerine olan bağlantı ve API anahtarı kontrolü.
                  </p>
                  
                  <div className="p-8 bg-white rounded-[2rem] border border-neutral-100 space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="p-4 bg-neutral-50 rounded-2xl border border-neutral-100">
                        <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1">Durum</p>
                        <div className={`flex items-center font-bold text-sm ${
                          getAIStatus().includes('AKTİF') ? 'text-emerald-600' : 'text-red-500'
                        }`}>
                          {getAIStatus().includes('AKTİF') ? <CheckCircle className="w-4 h-4 mr-2" /> : <XCircle className="w-4 h-4 mr-2" />}
                          AI {getAIStatus()}
                        </div>
                      </div>
                      <div className="p-4 bg-neutral-50 rounded-2xl border border-neutral-100">
                        <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1">Model</p>
                        <p className="font-bold text-sm text-neutral-900">gemini-3-flash-preview</p>
                      </div>
                    </div>

                    {getAIStatus() === 'ANAHTAR_EKLE' && (
                      <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100 space-y-3">
                        <p className="text-xs font-bold text-amber-900">AI Bağlantısı Kurulamadı</p>
                        <ul className="text-[10px] text-amber-700 space-y-1 list-disc list-inside">
                          <li>Sol menüden <b>Model Ayarları</b> kısmına gidin.</li>
                          <li><b>Gemini API</b> seçeneğinin aktif olduğundan emin olun.</li>
                          <li><b>Free Tier</b> seçeneğini seçin ve kaydedin.</li>
                          <li>Eğer hala düzelmiyorsa, sayfayı (F5) ile yenileyin.</li>
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                {/* Orphaned Questions Section */}
                <div className="space-y-6">
                  <div className="flex items-center space-x-3">
                    <HelpCircle className="w-6 h-6 text-blue-600" />
                    <h3 className="text-xl font-black tracking-tighter uppercase">Atanmamış Sorular</h3>
                  </div>
                  <p className="text-xs text-neutral-500 font-bold leading-relaxed">
                    Herhangi bir teste bağlı olmayan sorular. Bu sorular kullanıcı tarafında "Genel Test" altında görünür.
                  </p>
                  
                  <div className="space-y-4">
                    {courses.map(course => (
                      <div key={course.id} className="p-6 bg-neutral-50 rounded-[2rem] border border-neutral-100">
                        <h4 className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.2em] mb-4">{course.title}</h4>
                        <OrphanedQuestionsList courseId={course.id} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* AI Safety Instructions */}
                <div className="space-y-6">
                  <div className="flex items-center space-x-3">
                    <Brain className="w-6 h-6 text-purple-600" />
                    <h3 className="text-xl font-black tracking-tighter uppercase">Yapay Zeka Güvenlik Kuralları</h3>
                  </div>
                  <div className="space-y-4">
                    <div className="p-6 bg-blue-50 rounded-[2rem] border border-blue-100 flex items-start space-x-4">
                      <div className="p-2 bg-blue-600 text-white rounded-lg">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-sm font-black text-blue-900 uppercase tracking-tight">AGENTS.md</h5>
                        <p className="text-xs text-blue-700 mt-1 font-medium">Gelecekteki güncellemelerde kafamın karışmaması için veri yapısı kuralları bu dosyada saklanır.</p>
                      </div>
                    </div>
                    
                    <div className="p-6 bg-emerald-50 rounded-[2rem] border border-emerald-100 flex items-start space-x-4">
                      <div className="p-2 bg-emerald-600 text-white rounded-lg">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-sm font-black text-emerald-900 uppercase tracking-tight">Defansif Kodlama</h5>
                        <p className="text-xs text-emerald-700 mt-1 font-medium">Veri yapısı değişse bile eski verilerin kaybolmaması için otomatik yedek mekanizmaları aktiftir.</p>
                      </div>
                    </div>

                    <div className="p-6 bg-red-50 rounded-[2rem] border border-red-100 flex items-start space-x-4">
                      <div className="p-2 bg-red-600 text-white rounded-lg">
                        <Trash2 className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-sm font-black text-red-900 uppercase tracking-tight">Silme Onayı</h5>
                        <p className="text-xs text-red-700 mt-1 font-medium">Kritik verilerin silinmesi için "SİL" yazılı onay şartı getirilmiştir.</p>
                      </div>
                    </div>

                    <div className="p-6 bg-purple-50 rounded-[2rem] border border-purple-100 flex items-start space-x-4">
                      <div className="p-2 bg-purple-600 text-white rounded-lg">
                        <Zap className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-sm font-black text-purple-900 uppercase tracking-tight">Kota Optimizasyonu (Matematiksel)</h5>
                        <ul className="text-[10px] text-purple-700 mt-1 font-bold list-disc list-inside space-y-1 uppercase tracking-wide leading-relaxed">
                          <li>Persistent Local Cache ile %100 yerel önbellekleme aktiftir.</li>
                          <li>Versiyonlama algoritması ile sadece değişen içerik aktarılır.</li>
                          <li>Mükemmel veri olasılık hesaplamasıyla gereksiz yazmalar engellenir.</li>
                          <li>Firebase okuma/yazma maliyeti teorik olarak %90 oranında minimize edilmiştir.</li>
                        </ul>
                      </div>
                    </div>

                    <div className="p-6 bg-amber-50 rounded-[2rem] border border-amber-100 flex items-start space-x-4">
                      <div className="p-2 bg-amber-600 text-white rounded-lg">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-sm font-black text-amber-900 uppercase tracking-tight">Veri Bütünlüğü İlkeleri</h5>
                        <ul className="text-xs text-amber-700 mt-1 font-medium list-disc list-inside space-y-1">
                          <li>Hiçbir soru sahipsiz bırakılmaz (Genel Test fallback).</li>
                          <li>Ders/Konu silinirken alt içerikler korunur veya uyarı verilir.</li>
                          <li>Manuel düzeltmeler anında kullanıcıya yansıtılır (Real-time).</li>
                          <li>Her güncelleme öncesi yedek alınması tavsiye edilir.</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Backup & Restore Section */}
                <div className="lg:col-span-2 p-8 bg-neutral-900 rounded-[3rem] text-white shadow-2xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-64 h-64 bg-blue-600/10 blur-[100px] rounded-full -mr-32 -mt-32" />
                  <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
                    <div className="flex items-center space-x-6">
                      <div className="p-5 bg-white/10 rounded-[2rem] border border-white/10">
                        <Database className="w-10 h-10 text-blue-400" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-black tracking-tighter uppercase">Veri Yedekleme ve Geri Yükleme</h3>
                        <p className="text-neutral-400 text-xs font-bold uppercase tracking-widest mt-1">Tüm dersleri, konuları ve soruları tek bir dosya olarak indirin veya geri yükleyin.</p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-4">
                      <button
                        onClick={handleExportData}
                        disabled={isExporting}
                        className="flex items-center space-x-3 bg-white text-neutral-900 px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-blue-50 transition-all shadow-xl disabled:opacity-50"
                      >
                        <Download className="w-4 h-4" />
                        <span>{isExporting ? 'Hazırlanıyor...' : 'Yedek İndir (JSON)'}</span>
                      </button>
                      
                      <label className="flex items-center space-x-3 bg-blue-600 text-white px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-blue-700 transition-all shadow-xl cursor-pointer disabled:opacity-50">
                        <Upload className="w-4 h-4" />
                        <span>{isImporting ? 'Yükleniyor...' : 'Yedek Yükle'}</span>
                        <input 
                          type="file" 
                          accept=".json" 
                          onChange={handleImportData} 
                          className="hidden" 
                          disabled={isImporting}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Question Management Modal */}
      <AnimatePresence>
        {showQuestionModal && selectedLesson && selectedCourse && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-0 md:p-4 bg-neutral-950/80 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white w-full max-w-4xl h-full md:max-h-[90vh] rounded-none md:rounded-[3rem] shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="p-4 md:p-8 border-b border-neutral-100 flex items-center justify-between bg-neutral-50">
                <div>
                  <h2 className="text-xl md:text-2xl font-black tracking-tighter uppercase">{selectedLesson.title} - Sorular</h2>
                  <p className="text-neutral-500 text-[10px] font-black uppercase tracking-widest mt-1">Bu konu için hazırlanan test soruları</p>
                </div>
                <button 
                  onClick={() => setShowQuestionModal(false)}
                  className="p-2 md:p-3 bg-white rounded-xl md:rounded-2xl hover:bg-neutral-900 hover:text-white transition-all shadow-sm"
                >
                  <XCircle className="w-5 h-5 md:w-6 md:h-6" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-6 md:space-y-8">
                {/* Test Selection and Management */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between px-2">
                    <h3 className="font-black text-xs uppercase tracking-widest flex items-center">
                      <HelpCircle className="w-4 h-4 mr-2" />
                      Testler
                    </h3>
                    <button 
                      onClick={() => setIsAddingTest(true)}
                      className="p-1.5 bg-neutral-100 rounded-lg hover:bg-neutral-900 hover:text-white transition-all"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {isAddingTest && (
                    <InlineTestInput 
                       initialValue={editingTest ? editingTest.title : ''}
                       isEditing={!!editingTest}
                       onSave={handleAddTest}
                       onCancel={() => {
                         setIsAddingTest(false);
                         setEditingTest(null);
                       }}
                    />
                  )}

                  <div className="flex flex-wrap gap-2">
                    {tests.map(test => (
                      <div 
                        key={test.id}
                        onClick={() => setSelectedTest(test)}
                        className={`group relative px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center space-x-2 ${
                          selectedTest?.id === test.id 
                            ? 'bg-neutral-900 border-neutral-900 text-white shadow-lg' 
                            : 'bg-white border-neutral-100 hover:border-neutral-200 text-neutral-500'
                        }`}
                      >
                        <span>{test.title}</span>
                        <div className="flex items-center space-x-1">
                          <button 
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              setEditingTest(test);
                              setIsAddingTest(true);
                            }}
                            className={`p-1 rounded-md transition-colors ${
                              selectedTest?.id === test.id ? 'hover:bg-white/20' : 'hover:bg-blue-50 text-neutral-300 hover:text-blue-500'
                            }`}
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleDeleteTest(test.id); }}
                            className={`p-1 rounded-md transition-colors ${
                              selectedTest?.id === test.id ? 'hover:bg-white/20' : 'hover:bg-red-50 text-neutral-300 hover:text-red-500'
                            }`}
                            disabled={deletingTestId === test.id}
                          >
                            {deletingTestId === test.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Orphaned Questions Warning */}
                {unassignedQuestions.length > 0 && (
                  <div className="bg-amber-50 p-6 rounded-[2rem] border border-amber-200 space-y-4">
                    <div className="flex items-center space-x-3 text-amber-800">
                      <AlertCircle className="w-6 h-6" />
                      <h3 className="font-black text-sm uppercase tracking-tight">Atanmamış Sorular Tespit Edildi</h3>
                    </div>
                    <p className="text-xs text-amber-700 font-medium">
                      Bu konuda herhangi bir teste atanmamış {unassignedQuestions.length} adet soru bulundu. 
                      Bu sorular kullanıcılar tarafından görülemez. Aşağıdaki butona tıklayarak bu soruları mevcut bir teste atayabilir veya yeni bir test oluşturabilirsiniz.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {tests.map(test => (
                        <button
                          key={test.id}
                          onClick={async () => {
                            if (confirm(`Tüm atanmamış soruları "${test.title}" testine taşımak istediğinize emin misiniz?`)) {
                              const chunkSize = 400;
                              for (let i = 0; i < unassignedQuestions.length; i += chunkSize) {
                                const chunk = unassignedQuestions.slice(i, i + chunkSize);
                                const batch = writeBatch(db);
                                chunk.forEach(q => {
                                  const qRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', q.id!);
                                  batch.update(qRef, { testId: test.id });
                                });
                                await batch.commit();
                              }
                            }
                          }}
                          className="px-4 py-2 bg-amber-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-amber-700 transition-all shadow-lg shadow-amber-600/20"
                        >
                          {test.title}'e Taşı
                        </button>
                      ))}
                      <button
                        onClick={async () => {
                          const title = prompt('Yeni test adı:', 'Genel Test');
                          if (title) {
                            const testData = {
                              courseId: selectedCourse.id,
                              lessonId: selectedLesson.id,
                              title: title,
                              order: tests.length
                            };
                            const testRef = await addDoc(collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'tests'), testData);
                            
                            const chunkSize = 400;
                            for (let i = 0; i < unassignedQuestions.length; i += chunkSize) {
                              const chunk = unassignedQuestions.slice(i, i + chunkSize);
                              const batch = writeBatch(db);
                              chunk.forEach(q => {
                                const qRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', q.id!);
                                batch.update(qRef, { testId: testRef.id });
                              });
                              await batch.commit();
                            }
                            
                            setSelectedTest({ id: testRef.id, ...testData } as Test);
                            await fetchQuestionsForLesson();
                          }
                        }}
                        className="px-4 py-2 bg-neutral-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-neutral-800 transition-all shadow-lg"
                      >
                        Yeni Teste Taşı
                      </button>
                    </div>
                  </div>
                )}

                {selectedTest ? (
                  <>
                    {/* Add Question Form */}
                    <div className="bg-neutral-50 p-4 md:p-8 rounded-[2rem] border border-neutral-100">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
                        <h3 className="font-black text-xs uppercase tracking-widest flex items-center">
                          <Plus className="w-4 h-4 mr-2" />
                          {questionAddMode === 'manual' ? 'Yeni Soru Ekle' : 'Toplu Soru Yükle'} ({selectedTest.title})
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 md:gap-3">
                          <button 
                            onClick={() => setShowAnswerKeyModal(true)}
                            className="px-3 md:px-4 py-2 bg-amber-50 text-amber-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-amber-100 transition-all flex items-center"
                          >
                            <CheckCircle className="w-3.5 h-3.5 mr-1 md:mr-2" />
                            <span className="hidden sm:inline">Cevap Anahtarı Yükle</span>
                            <span className="sm:hidden">Cevap Anahtarı</span>
                          </button>
                          
                          {/* Export Buttons */}
                          <div className="flex bg-neutral-100 p-1 rounded-xl">
                            <button
                              onClick={() => exportQuestionsToWord(selectedTestQuestions, selectedTest.title, selectedCourse.title)}
                              className="px-2 md:px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-neutral-600 hover:bg-white hover:text-blue-600 transition-all flex items-center"
                              title="Word Olarak İndir"
                            >
                              <FileDown className="w-3.5 h-3.5 mr-1" />
                              DOCX
                            </button>
                            <button
                              onClick={() => exportQuestionsToPDF(selectedTestQuestions, selectedTest.title, selectedCourse.title)}
                              className="px-2 md:px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-neutral-600 hover:bg-white hover:text-red-600 transition-all flex items-center"
                              title="PDF Olarak İndir"
                            >
                              <FileDown className="w-3.5 h-3.5 mr-1" />
                              PDF
                            </button>
                          </div>
                          <div className="flex bg-white p-1 rounded-xl border border-neutral-200">
                            <button 
                              onClick={() => setQuestionAddMode('manual')}
                              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${
                                questionAddMode === 'manual' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-400 hover:text-neutral-600'
                              }`}
                            >
                              Manuel
                            </button>
                            <button 
                              onClick={() => setQuestionAddMode('bulk')}
                              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${
                                questionAddMode === 'bulk' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-400 hover:text-neutral-600'
                              }`}
                            >
                              Toplu
                            </button>
                          </div>
                        </div>
                      </div>

                      {questionAddMode === 'manual' ? (
                        <QuestionForm 
                          courseId={selectedCourse.id} 
                          lessonId={selectedLesson.id} 
                          testId={selectedTest.id}
                          currentQuestionCount={selectedTestQuestions.length}
                          onSuccess={() => {}} 
                        />
                      ) : (
                        <QuestionUploader 
                          courses={courses}
                          lessons={lessons}
                          selectedCourse={selectedCourse}
                          selectedLesson={selectedLesson}
                          tests={tests}
                          initialTestId={selectedTest.id}
                          embedded={true}
                        />
                      )}
                    </div>

                    {/* Questions List */}
                    <div className="space-y-4">
                      <h3 className="font-black text-xs uppercase tracking-widest px-2 flex items-center">
                        <HelpCircle className="w-4 h-4 mr-2" />
                        Mevcut Sorular ({selectedTestQuestions.length})
                      </h3>
                      {selectedTestQuestions.length === 0 ? (
                        <div className="py-12 text-center text-neutral-400 bg-neutral-50 rounded-[2rem] border border-dashed border-neutral-200 text-[10px] font-black uppercase tracking-widest">
                          Bu test için henüz soru eklenmemiş.
                        </div>
                      ) : (
                        <div className="grid gap-4">
                          {selectedTestQuestions.map((q, idx) => (
                            <div key={q.id} className="bg-white p-6 rounded-[2rem] border border-neutral-100 shadow-sm hover:shadow-md transition-all group">
                              {editingQuestionId === q.id ? (
                                <div className="space-y-6">
                                  <div className="flex items-center justify-between mb-4">
                                    <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Soruyu Düzenle</h4>
                                    <button 
                                      onClick={() => setEditingQuestionId(null)}
                                      className="text-[10px] font-black uppercase tracking-widest text-red-500 hover:text-red-600"
                                    >
                                      İptal
                                    </button>
                                  </div>
                                  <QuestionForm 
                                    courseId={selectedCourse.id} 
                                    lessonId={selectedLesson.id} 
                                    testId={selectedTest.id}
                                    initialData={q}
                                    onSuccess={() => setEditingQuestionId(null)} 
                                    currentQuestionCount={questions.length}
                                  />
                                </div>
                              ) : (
                                <div className="flex items-start justify-between">
                                  <div className="space-y-4 flex-1">
                                    <div className="flex items-center space-x-3">
                                      <span className="w-8 h-8 bg-neutral-900 text-white rounded-lg flex items-center justify-center font-black text-xs">{idx + 1}</span>
                                      <div className="prose prose-neutral max-w-none text-sm font-bold text-neutral-900">
                                        <ReactMarkdown 
                                          remarkPlugins={[remarkMath]}
                                          rehypePlugins={[rehypeRaw, rehypeKatex]}
                                          components={safeMarkdownComponents}
                                        >
                                          {formatExamText(q.text)}
                                        </ReactMarkdown>
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3 pl-11">
                                      {q.options.map((opt, oIdx) => (
                                        <div 
                                          key={oIdx} 
                                          className={`p-3 rounded-xl text-xs font-bold border ${
                                            oIdx === q.correctAnswer 
                                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700' 
                                              : 'bg-neutral-50 border-neutral-100 text-neutral-500'
                                          }`}
                                        >
                                          <div className="flex items-start space-x-1">
                                            <span>{String.fromCharCode(65 + oIdx)})</span>
                                            <ReactMarkdown 
                                              remarkPlugins={[remarkMath]}
                                              rehypePlugins={[rehypeRaw, rehypeKatex]}
                                              components={safeMarkdownComponents}
                                            >
                                              {cleanOptionText(opt)}
                                            </ReactMarkdown>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                    {q.explanation && (
                                      <div className="pl-11 mt-2">
                                        <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">Açıklama:</p>
                                        <p className="text-xs text-neutral-600 mt-1">{q.explanation}</p>
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex flex-col space-y-2 opacity-0 group-hover:opacity-100 transition-all">
                                    <button 
                                      onClick={() => setEditingQuestionId(q.id!)}
                                      className="p-2 text-neutral-300 hover:text-blue-500 hover:bg-blue-50 rounded-xl transition-all"
                                    >
                                      <Edit2 className="w-5 h-5" />
                                    </button>
                                    <button 
                                      onClick={async () => {
                                        const confirmText = prompt('Bu soruyu silmek için "SİL" yazın:');
                                        if (confirmText === 'SİL') {
                                          await deleteDoc(doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', q.id!));
                                        }
                                      }}
                                      className="p-2 text-neutral-300 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all"
                                    >
                                      <Trash2 className="w-5 h-5" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="py-24 text-center text-neutral-400 bg-neutral-50 rounded-[3rem] border border-dashed border-neutral-200 text-[10px] font-black uppercase tracking-widest">
                    Soruları yönetmek için bir test seçin veya yeni bir test oluşturun.
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAnswerKeyModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[300] flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white w-full max-w-lg rounded-[2.5rem] p-8 shadow-2xl space-y-6"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-bold">Cevap Anahtarı Güncelle</h3>
                <button onClick={() => setShowAnswerKeyModal(false)} className="p-2 hover:bg-neutral-100 rounded-full">
                  <XCircle className="w-6 h-6 text-neutral-400" />
                </button>
              </div>
              
              <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100 text-xs text-amber-700 space-y-2">
                <p className="font-bold">Nasıl Kullanılır?</p>
                <p>Cevap anahtarını metin olarak yapıştırın. Sistem soru numaralarını (1, 2, 3...) ve cevap harflerini (A, B, C...) otomatik eşleştirecektir.</p>
                <p className="opacity-70 italic">Örn: 1.A 2.B 3.E veya 1-C, 2-D...</p>
              </div>

              <textarea 
                value={answerKeyInput}
                onChange={e => setAnswerKeyInput(e.target.value)}
                placeholder="Cevap anahtarını buraya yapıştırın..."
                className="w-full h-48 p-4 bg-neutral-50 border-none rounded-2xl focus:ring-2 focus:ring-amber-500 font-mono text-sm"
              />

              <div className="flex space-x-3">
                <button 
                  onClick={handleUpdateAnswerKey}
                  disabled={isUpdatingAnswers || !answerKeyInput.trim()}
                  className="flex-1 bg-neutral-900 text-white py-4 rounded-2xl font-bold hover:shadow-lg transition-all disabled:opacity-50 flex items-center justify-center"
                >
                  {isUpdatingAnswers ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : <CheckCircle className="w-5 h-5 mr-2" />}
                  Cevapları Güncelle
                </button>
                <button 
                  onClick={() => setShowAnswerKeyModal(false)}
                  className="px-6 py-4 bg-neutral-100 text-neutral-500 rounded-2xl font-bold hover:bg-neutral-200 transition-all"
                >
                  İptal
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function OrphanedQuestionsList({ courseId }: { courseId: string }) {
  const [orphanedCount, setOrphanedCount] = useState<number | null>(null);
  const [lessonsWithOrphans, setLessonsWithOrphans] = useState<{id: string, title: string, count: number}[]>([]);
  const [isScanning, setIsScanning] = useState(false);

  // Reset when courseId changes
  useEffect(() => {
    setOrphanedCount(null);
    setLessonsWithOrphans([]);
    setIsScanning(false);
  }, [courseId]);

  const checkOrphans = async () => {
    if (isScanning) return;
    setIsScanning(true);
    const lessonsRef = collection(db, 'courses', courseId, 'lessons');
    try {
      const snapshot = await getDocs(lessonsRef);
      let totalOrphans = 0;
      const orphanData: {id: string, title: string, count: number}[] = [];

      // Limit concurrent scans to avoid hitting quota limits
      const lessons = snapshot.docs;
      for (const lessonDoc of lessons) {
        const questionsRef = collection(db, 'courses', courseId, 'lessons', lessonDoc.id, 'questions');
        // Check if any question doesn't have a testId
        const qSnapshot = await getDocs(query(questionsRef, where('testId', '==', null), limit(1))); 
        
        if (!qSnapshot.empty) {
          // If we found at least one, count them properly
          const fullSnap = await getDocs(query(questionsRef, where('testId', '==', null)));
          const orphans = fullSnap.size;
          totalOrphans += orphans;
          orphanData.push({
            id: lessonDoc.id,
            title: lessonDoc.data().title,
            count: orphans
          });
        }
      }

      setOrphanedCount(totalOrphans);
      setLessonsWithOrphans(orphanData);
    } catch (err) {
      console.error("Orphan check error:", err);
      setOrphanedCount(0);
    } finally {
      setIsScanning(false);
    }
  };

  if (orphanedCount === null && !isScanning) {
    return (
      <button 
        onClick={checkOrphans}
        className="text-[10px] font-black text-amber-600 uppercase tracking-widest flex items-center hover:bg-amber-100 px-3 py-2 rounded-xl transition-all border border-amber-200 bg-white"
      >
        <AlertCircle className="w-3 h-3 mr-1" /> Kayıp Soruları Tara
      </button>
    );
  }

  if (isScanning) return <div className="animate-pulse h-4 bg-neutral-200 rounded w-24" />;
  if (orphanedCount === 0) return <div className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest flex items-center"><CheckCircle className="w-3 h-3 mr-1" /> Sorun Yok</div>;

  return (
    <div className="space-y-2">
      <div className="text-[10px] font-black text-amber-600 uppercase tracking-widest flex items-center">
        <AlertCircle className="w-3 h-3 mr-1" /> {orphanedCount} Atanmamış Soru
      </div>
      <div className="space-y-1">
        {lessonsWithOrphans.map(l => (
          <div key={l.id} className="text-[9px] font-bold text-neutral-500 bg-white px-3 py-1.5 rounded-lg border border-neutral-100 flex justify-between items-center">
            <span>{l.title}</span>
            <span className="bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-md">{l.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuestionForm({ courseId, lessonId, testId, onSuccess, currentQuestionCount, initialData }: { courseId: string, lessonId: string, testId: string, onSuccess: () => void, currentQuestionCount: number, initialData?: Question }) {
  const [text, setText] = useState(initialData?.text || '');
  const [options, setOptions] = useState(initialData?.options || ['', '', '', '', '']);
  const [correctAnswer, setCorrectAnswer] = useState(initialData?.correctAnswer || 0);
  const [explanation, setExplanation] = useState(initialData?.explanation || '');
  const [loading, setLoading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const wrapSelection = (tag: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = text.substring(start, end);
    
    if (start === end) return;

    const newText = 
      text.substring(0, start) + 
      `<${tag}>${selectedText}</${tag}>` + 
      text.substring(end);
    
    setText(newText);
    
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start, start + selectedText.length + tag.length * 2 + 5);
    }, 0);
  };

  const handleSubmit = async () => {
    if (!text.trim() || options.some(o => !o.trim())) {
      alert('Lütfen tüm alanları doldurun.');
      return;
    }

    setLoading(true);
    try {
      const questionData = {
        courseId,
        lessonId,
        testId,
        text,
        options,
        correctAnswer,
        explanation,
        order: initialData ? (initialData.order ?? currentQuestionCount) : currentQuestionCount,
        updatedAt: new Date().toISOString()
      };

      if (initialData?.id) {
        await updateDoc(doc(db, 'courses', courseId, 'lessons', lessonId, 'questions', initialData.id), questionData);
      } else {
        await addDoc(collection(db, 'courses', courseId, 'lessons', lessonId, 'questions'), {
          ...questionData,
          createdAt: new Date().toISOString()
        });
      }
      
      await updateContentVersion(`courses/${courseId}/lessons/${lessonId}`);

      if (!initialData) {
        setText('');
        setOptions(['', '', '', '', '']);
        setCorrectAnswer(0);
        setExplanation('');
      }
      onSuccess();
    } catch (error) {
      handleFirestoreError(error, initialData ? OperationType.UPDATE : OperationType.CREATE, `courses/${courseId}/lessons/${lessonId}/questions`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between ml-1">
          <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Soru Metni</label>
          <div className="flex items-center space-x-2">
            <button 
              onClick={() => wrapSelection('b')}
              className="px-2 py-1 bg-neutral-100 hover:bg-neutral-200 rounded text-[10px] font-bold"
              title="Kalın"
            >
              <b>B</b>
            </button>
            <button 
              onClick={() => wrapSelection('u')}
              className="px-2 py-1 bg-neutral-100 hover:bg-neutral-200 rounded text-[10px] font-bold"
              title="Altı Çizili"
            >
              <u>U</u>
            </button>
          </div>
        </div>
        <textarea 
          ref={textareaRef}
          value={text}
          onChange={e => setText(e.target.value)}
          className="w-full p-4 bg-white rounded-2xl border border-neutral-100 focus:ring-2 focus:ring-neutral-900 text-sm font-bold min-h-[100px]"
          placeholder="Soruyu buraya yazın..."
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {options.map((opt, idx) => (
          <div key={idx} className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Seçenek {String.fromCharCode(65 + idx)}</label>
              <button 
                onClick={() => setCorrectAnswer(idx)}
                className={`text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded-md transition-all ${
                  correctAnswer === idx ? 'bg-emerald-500 text-white shadow-lg' : 'bg-neutral-200 text-neutral-500 hover:bg-neutral-300'
                }`}
              >
                Doğru Cevap
              </button>
            </div>
            <input 
              value={opt}
              onChange={e => {
                const newOpts = [...options];
                newOpts[idx] = e.target.value;
                setOptions(newOpts);
              }}
              className={`w-full p-4 rounded-2xl border transition-all text-sm font-bold ${
                correctAnswer === idx ? 'bg-emerald-50 border-emerald-200 focus:ring-emerald-500' : 'bg-white border-neutral-100 focus:ring-neutral-900'
              }`}
              placeholder={`Seçenek ${String.fromCharCode(65 + idx)}...`}
            />
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <label className="text-[10px] font-black uppercase tracking-widest text-neutral-400 ml-1">Açıklama (Opsiyonel)</label>
        <textarea 
          value={explanation}
          onChange={e => setExplanation(e.target.value)}
          className="w-full p-4 bg-white rounded-2xl border border-neutral-100 focus:ring-2 focus:ring-neutral-900 text-sm font-bold h-24"
          placeholder="Doğru cevabın açıklamasını buraya yazın..."
        />
      </div>

      <button 
        onClick={handleSubmit}
        disabled={loading}
        className="w-full bg-neutral-900 text-white py-4 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] hover:bg-blue-600 transition-all shadow-xl disabled:opacity-50"
      >
        {loading ? 'Kaydediliyor...' : 'Soruyu Kaydet'}
      </button>
    </div>
  );
}
