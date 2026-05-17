import React, { useState, useEffect, useMemo, useRef } from 'react';
import confetti from 'canvas-confetti';
import { db, handleFirestoreError, OperationType, updateUserProgress, updateStudyTime, getContentVersions, isQuotaExceeded } from '../firebase';
import { collection, getDocs, query, orderBy, limit, where, doc, onSnapshot, deleteDoc } from 'firebase/firestore';
import { Course, Lesson, Question, Vocabulary, Test } from '../types';
import { ChevronRight, Play, BookOpen, Book, HelpCircle, CheckCircle, XCircle, ArrowLeft, Brain, BrainCircuit, Languages, Sparkles, Gamepad2, ChevronLeft, RefreshCw, Clock, Maximize2, Palette, Trophy, AlertCircle, Info, Volume2, Smartphone, ShieldCheck, Cpu, FileUp, Loader2, Trash2, Edit3, X, Layers, Bot } from 'lucide-react';
import { motion, AnimatePresence, Reorder } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import TestPlayer from './TestPlayer';
import { useSession } from '../hooks/useSession';
import { useTheme, THEMES } from '../context/ThemeContext';
import { formatExamText as formatExamTextUtil } from '../lib/textUtils';
import { getYoutubeTranscript, generateQuestionsFromContent, extractTextFromImages, extractQuestionsFromImage, generateMaterialsFromContent } from '../services/geminiService';
import { EXAM_TYPES, QUESTION_STYLES, UPLOADER_MODELS, TRIAL_TYPES } from '../constants';
import { addDoc, writeBatch, serverTimestamp, getDoc, setDoc } from 'firebase/firestore';
import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import { SelfImprovementWorkshop } from './SelfImprovementWorkshop';

// PDF.js worker setup
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.mjs`;

interface LessonViewProps {
  course: Course;
  lesson: Lesson;
  userProfile: any;
  onBack: () => void;
  onSelectLesson: (l: Lesson) => void;
}

export default function LessonView({ course, lesson, userProfile, onBack, onSelectLesson }: LessonViewProps) {
  useSession(course.id, lesson.id, lesson.title);
  const { theme, setThemeById, currentThemeId } = useTheme();
  const [questions, setQuestions] = useState<Question[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_questions_${lesson.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [tests, setTests] = useState<Test[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_tests_${lesson.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [vocabulary, setVocabulary] = useState<Vocabulary[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_vocab_${lesson.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [subLessons, setSubLessons] = useState<Lesson[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_sublessons_${lesson.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [flashcards, setFlashcards] = useState<any[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_flashcards_${lesson.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [mnemonics, setMnemonics] = useState<any[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_mnemonics_${lesson.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  
  // Personal Content Management State
  const [renamingCardId, setRenamingCardId] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState("");
  const [renamingMnemonicId, setRenamingMnemonicId] = useState<string | null>(null);
  const [newMnemonicTitle, setNewMnemonicTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPlayingTest, setIsPlayingTest] = useState(false);
  const [showGames, setShowGames] = useState(false);
  const [gameType, setGameType] = useState<'flashcards' | 'matching' | 'lego' | 'quiz' | 'okey' | 'batak' | 'ai_flashcards' | 'ai_mnemonics' | null>(null);
  const [celebration, setCelebration] = useState<{ text: string, visible: boolean }>({ text: '', visible: false });
  const [showHeader, setShowHeader] = useState(true);
  const [isHeaderShrunk, setIsHeaderShrunk] = useState(false);
  const [showStory, setShowStory] = useState(false);
  const [showSelfImprovementWorkshop, setShowSelfImprovementWorkshop] = useState(false);
  const [showQuickGenerate, setShowQuickGenerate] = useState(false);
  const [quickGenExamType, setQuickGenExamType] = useState('TYT');
  const [quickGenTrialType, setQuickGenTrialType] = useState('BRANCH');
  const [quickGenQuestionCount, setQuickGenQuestionCount] = useState(10);
  const [quickGenModelId, setQuickGenModelId] = useState(UPLOADER_MODELS[0].id);
  const [quickGenSubject, setQuickGenSubject] = useState(course.title);
  const [isQuickGenerating, setIsQuickGenerating] = useState(false);
  const [workshopCards, setWorkshopCards] = useState<{id: string, title: string, front: string, back: string, type: 'flashcard' | 'encrypted'}[] | undefined>(undefined);
  const [workshopStartIndex, setWorkshopStartIndex] = useState(0);
  const [storyTargetLang, setStoryTargetLang] = useState('tr');
  const [isTranslatingStory, setIsTranslatingStory] = useState(false);
  const [isStoryModeTranslated, setIsStoryModeTranslated] = useState(false);
  const [storyTranslationData, setStoryTranslationData] = useState<{[lang: string]: {[key: number]: string}}>({});
  const [translatedHeadings, setTranslatedHeadings] = useState<{[lang: string]: {[key: number]: string}}>({});
  const [speechRate, setSpeechRate] = useState(1);
  const [selectedText, setSelectedText] = useState('');
  const [selectionTranslation, setSelectionTranslation] = useState('');
  const [isTranslating, setIsTranslating] = useState(false);
  const [showSelectionPopup, setShowSelectionPopup] = useState(false);
  const lastSpeechRef = useRef<{ text: string, language: string } | null>(null);
  const [detectedLang, setDetectedLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('TR');
  const [popupPos, setPopupPos] = useState({ x: 0, y: 0 });
  const [isPortrait, setIsPortrait] = useState(typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false);
  const [isPlayingSpeech, setIsPlayingSpeech] = useState(false);
  const [storyOriginalLang, setStoryOriginalLang] = useState('en');

  // AI Generation State
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ type: 'info' | 'success' | 'error', message: string } | null>(null);
  const [aiConfig, setAiConfig] = useState<{
    count: number;
    examType: string;
    style: string;
    modelId: string;
    testTitle: string;
    genTypes: ('test' | 'flash' | 'mnemonic')[];
  }>({
    count: 5,
    examType: 'Genel',
    style: 'MIX',
    modelId: 'gemini-3-flash-preview',
    testTitle: '',
    genTypes: ['test']
  });
  const [aiProgress, setAiProgress] = useState<{ current: number, total: number } | null>(null);
  const [showAiConfig, setShowAiConfig] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualText, setManualText] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const checkAdmin = async () => {
      if (userProfile?.role === 'admin' || userProfile?.email === 'asirca21.donem@gmail.com') {
        setIsAdmin(true);
      } else if (userProfile?.uid) {
        try {
          const userDoc = await getDoc(doc(db, 'users', userProfile.uid));
          if (userDoc.exists() && userDoc.data().canUploadFiles) {
            setIsAdmin(true);
          }
        } catch (e) {
          console.warn("Admin check failed", e);
        }
      }
    };
    checkAdmin();
  }, [userProfile]);

  const handleGenerateAiQuestions = async (sourceText?: string, sourceImages?: string[]) => {
    if (!currentLesson.videoUrl && !sourceText && (!sourceImages || sourceImages.length === 0)) return;
    setIsGeneratingAI(true);
    setAiStatus({ type: 'info', message: sourceImages ? 'Görseller analiz ediliyor...' : (sourceText ? 'Metin analiz ediliyor...' : 'Video içeriği analiz ediliyor...') });
    
    try {
      let content = sourceText || "";
      
      // If no source text/images, fetch youtube transcript
      if (!content && (!sourceImages || sourceImages.length === 0)) {
        content = await getYoutubeTranscript(currentLesson.videoUrl!);
        if (!content || content.length < 50) throw new Error("Video altyazısı bulunamadı veya video içeriği çok kısa.");
      }

      setAiStatus({ type: 'info', message: 'İçerikler hazırlanıyor...' });
      
      let allGeneratedItems: any[] = [];
      const totalSteps = Math.ceil(aiConfig.count / 5);

      for (const type of aiConfig.genTypes) {
        if (type !== 'test') {
          setAiStatus({ type: 'info', message: `${type === 'flash' ? 'Flashcards' : 'Hafıza Şifreleri'} üretiliyor...` });
          const batch = await generateMaterialsFromContent(
            content,
            aiConfig.count,
            type === 'flash' ? 'flashcard' : 'mnemonic',
            aiConfig.modelId,
            { courseTitle: course.title, lessonTitle: currentLesson.title },
            sourceImages
          );
          if (batch && batch.length > 0) {
            allGeneratedItems = [...allGeneratedItems, ...batch.map((b: any) => ({ ...b, _genType: type }))];
          }
        } else if (sourceImages && sourceImages.length > 0) {
          setAiStatus({ type: 'info', message: 'Görsellerden soru üretiliyor...' });
          // Image generation logic
          const batchImages = sourceImages; // For now all or chunked similarly
          const batch = await extractQuestionsFromImage(batchImages[0], aiConfig.modelId);
          if (batch && batch.length > 0) {
            allGeneratedItems = [...allGeneratedItems, ...batch.map((b: any) => ({ ...b, _genType: 'test' }))];
          }
        } else {
          // Text/Transcript generation logic
          const BATCH_SIZE = 5;
          const charsPerBatch = Math.floor(content.length / totalSteps);
          let testsGenerated = 0;

          for (let i = 0; i < totalSteps; i++) {
            const countToGenerate = Math.min(BATCH_SIZE, aiConfig.count - testsGenerated);
            if (countToGenerate <= 0) break;

            const batchNum = i + 1;
            setAiProgress({ current: allGeneratedItems.length, total: aiConfig.genTypes.length * aiConfig.count });
            setAiStatus({ type: 'info', message: `Test Üretiliyor: Paket ${batchNum}/${totalSteps} işleniyor...` });
            
            const startChar = i * charsPerBatch;
            const endChar = (i === totalSteps - 1) ? content.length : (i + 1) * charsPerBatch + 1000;
            const currentChunk = content.substring(startChar, endChar);

            try {
              const batch = await generateQuestionsFromContent(
                currentChunk,
                countToGenerate,
                aiConfig.modelId,
                aiConfig.examType,
                {
                  courseTitle: course.title,
                  lessonTitle: currentLesson.title,
                  questionStyle: (() => { const s = QUESTION_STYLES.find(st => st.id === aiConfig.style); return s ? `${s.name} (${s.desc})` : undefined; })()
                }
              );

              if (batch && batch.length > 0) {
                const formattedBatch = batch.map((q: any) => ({ ...q, _genType: 'test' }));
                allGeneratedItems = [...allGeneratedItems, ...formattedBatch];
                testsGenerated += batch.length;
              }

              if (i < totalSteps - 1) {
                await new Promise(r => setTimeout(r, 2000));
              }
            } catch (batchErr: any) {
              console.error(`AI Batch ${batchNum} error:`, batchErr);
              const errMsg = batchErr.message?.toLowerCase() || "";
              
              if (errMsg.includes("kota doldu") || errMsg.includes("exceeded your current quota")) {
                throw new Error("GÜNLÜK KOTA DOLDU: Seçilen modelin ücretsiz günlük istek limiti tükendi.");
              }
              
              if (batchErr.message?.includes("429") || batchErr.message?.toLowerCase().includes("limit") || errMsg.includes("hız limiti")) {
                setAiStatus({ type: 'info', message: 'Hız limitine ulaşıldı. 15 saniye bekleniyor...' });
                await new Promise(r => setTimeout(r, 15000));
                i--; 
                continue;
              }
              if (testsGenerated > 0) break;
              else throw batchErr;
            }
          }
        }
      }

      if (allGeneratedItems.length === 0) {
        throw new Error("İçerik üretilemedi. Lütfen tekrar deneyin.");
      }

      setAiStatus({ type: 'info', message: `${allGeneratedItems.length} adet içerik kaydediliyor...` });

      const batchWriter = writeBatch(db);

      let testDocId: string | null = null;
      if (aiConfig.genTypes.includes('test')) {
        const testsColl = collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'tests');
        const testDoc = doc(testsColl);
        testDocId = testDoc.id;
        
        const suggestedTitle = aiConfig.testTitle.trim() || `AI: ${aiConfig.examType} (${new Date().toLocaleDateString('tr-TR')} ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })})`;

        batchWriter.set(testDoc, {
          title: suggestedTitle,
          order: tests.length,
          createdAt: serverTimestamp(),
          createdBy: userProfile?.uid || 'anonymous',
          isAI: true
        });
      }

      allGeneratedItems.forEach((item, idx) => {
        const type = item._genType || 'test';
        const collPath = type === 'test' ? 'questions' : (type === 'flash' ? 'flashcards' : 'mnemonics');
        const targetColl = collection(db, 'courses', course.id, 'lessons', currentLesson.id, collPath);
        const newDocRef = doc(targetColl);
        
        const { _genType, ...restItem } = item;
        
        const data: any = {
          ...restItem,
          courseId: course.id,
          lessonId: currentLesson.id,
          order: type === 'test' ? questions.length + idx : (type === 'flash' ? flashcards.length + idx : mnemonics.length + idx),
          createdAt: serverTimestamp(),
          createdBy: userProfile?.uid || 'anonymous',
          isAI: true
        };
        
        if (type === 'test') {
          data.testId = testDocId;
          if (data.text) data.text = formatExamTextUtil(data.text);
          if (data.options) data.options = data.options.map((o: string) => formatExamTextUtil(o));
          if (data.explanation) data.explanation = formatExamTextUtil(data.explanation);
        }
        
        batchWriter.set(newDocRef, data);
      });

      await batchWriter.commit();
      
      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 }
      });

      setAiStatus({ type: 'success', message: `${allGeneratedItems.length} adet içerik başarıyla oluşturuldu!` });
      setTimeout(() => setAiStatus(null), 5000);
      fetchContent(true);
    } catch (err: any) {
      console.error("AI Generation failed:", err);
      let errorMsg = err.message || "Beklenmedik bir hata oluştu.";
      setAiStatus({ type: 'error', message: errorMsg });
    } finally {
      setIsGeneratingAI(false);
      setAiProgress(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const imageFiles = files.filter(f => f.type.startsWith('image/'));
    const docFiles = files.filter(f => !f.type.startsWith('image/'));

    setIsExtracting(true);
    setAiStatus({ type: 'info', message: 'Dosya okunuyor...' });

    try {
      // Handle Images specifically for AI generation
      if (imageFiles.length > 0) {
        const base64Images: string[] = [];
        for (const file of imageFiles) {
          const base64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.readAsDataURL(file);
          });
          base64Images.push(base64);
        }
        await handleGenerateAiQuestions(undefined, base64Images);
        return;
      }

      if (docFiles.length > 0) {
        const file = docFiles[0];
        const fileType = file.name.split('.').pop()?.toLowerCase();
        let extractedText = '';

        if (fileType === 'pdf') {
          const arrayBuffer = await file.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdf = await loadingTask.promise;
          let fullText = '';
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            fullText += textContent.items.map((item: any) => item.str).join(' ') + '\n';
          }
          extractedText = fullText;
        } else if (fileType === 'docx') {
          const arrayBuffer = await file.arrayBuffer();
          const result = await mammoth.extractRawText({ arrayBuffer });
          extractedText = result.value;
        } else if (fileType === 'txt') {
          extractedText = await file.text();
        }

        if (extractedText.trim()) {
          await handleGenerateAiQuestions(extractedText);
        } else {
          throw new Error("Dosyadan metin çıkarılamadı.");
        }
      }
    } catch (err: any) {
      console.error("File processing error", err);
      setAiStatus({ type: 'error', message: `Dosya işlenirken hata: ${err.message}` });
    } finally {
      setIsExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteTest = async (testId: string, testTitle: string) => {
    if (!isAdmin) return;
    const confirmDelete = prompt(`"${testTitle}" testini ve içindeki tüm soruları SİLMEK istediğinizden emin misiniz? Onaylamak için "SİL" yazın:`);
    if (confirmDelete !== "SİL") return;

    try {
      setLoading(true);
      const batch = writeBatch(db);
      
      // 1. Mark questions for deletion
      const relevantQuestions = questions.filter(q => q.testId === testId);
      relevantQuestions.forEach(q => {
        batch.delete(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'questions', q.id));
      });

      // 2. Delete the test document
      batch.delete(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'tests', testId));

      await batch.commit();
      setAiStatus({ type: 'success', message: 'Test başarıyla silindi.' });
      setTimeout(() => setAiStatus(null), 3000);
      fetchContent(true);
    } catch (e: any) {
      console.error("Delete test error:", e);
      setAiStatus({ type: 'error', message: `Silme işlemi başarısız: ${e.message}` });
    } finally {
      setLoading(false);
    }
  };

  const handleQuickGenerate = async () => {
    if (isQuickGenerating) return;
    setIsQuickGenerating(true);
    setAiStatus({ type: 'info', message: 'Yapay Zeka deneme sorularını bağımsız olarak üretiyor...' });

    try {
      const generatedQuestions = await generateQuestionsFromContent(
        "", 
        Math.min(quickGenQuestionCount, 40), // max 40
        quickGenModelId,
        quickGenExamType,
        {
          courseTitle: quickGenSubject,
          lessonTitle: currentLesson.title,
          trialType: quickGenTrialType
        }
      );

      if (generatedQuestions && generatedQuestions.length > 0) {
        const batch = writeBatch(db);
        const testsCol = collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'tests');
        const questionsCol = collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'questions');
        const newTestRef = doc(testsCol);

        const examLabel = EXAM_TYPES.find(e => e.id === quickGenExamType)?.name || quickGenExamType;
        const trialLabel = TRIAL_TYPES.find(t => t.id === quickGenTrialType)?.name || quickGenTrialType;

        batch.set(newTestRef, {
          title: `AI Üretimi - ${examLabel} ${trialLabel} (${quickGenQuestionCount} Soru)`,
          createdAt: serverTimestamp(),
          isAI: true,
          createdBy: userProfile?.uid || 'system'
        });

        generatedQuestions.forEach(q => {
          const newDocRef = doc(questionsCol);
          batch.set(newDocRef, {
            ...q,
            testId: newTestRef.id,
            isAI: true,
            createdBy: userProfile?.uid || 'system',
            createdAt: serverTimestamp()
          });
        });

        await batch.commit();
        setAiStatus({ type: 'success', message: `${generatedQuestions.length} soru başarıyla üretildi!` });
        setShowQuickGenerate(false);
        fetchContent(true);
      } else {
        setAiStatus({ type: 'error', message: 'Soru üretilemedi. Lütfen tekrar deneyin.' });
      }
    } catch (error: any) {
      console.error("Quick generate error:", error);
      setAiStatus({ type: 'error', message: `Üretim sırasında hata oluştu: ${error.message}` });
    } finally {
      setIsQuickGenerating(false);
      setTimeout(() => setAiStatus(null), 3000);
    }
  };

  const handleStartTest = (testId: string) => {
    setSelectedTestId(testId);
    setIsPlayingTest(true);
  };

  const [renamingTestId, setRenamingTestId] = useState<string | null>(null);
  const [newTestTitle, setNewTestTitle] = useState("");

  const handleRenameTest = async (testId: string) => {
    if (!newTestTitle.trim()) {
      setRenamingTestId(null);
      return;
    }

    try {
      setLoading(true);
      await setDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'tests', testId), {
        title: newTestTitle.trim()
      }, { merge: true });
      
      setAiStatus({ type: 'success', message: 'Test adı güncellendi.' });
      setTimeout(() => setAiStatus(null), 3000);
      setRenamingTestId(null);
      setNewTestTitle("");
      fetchContent(true);
    } catch (e: any) {
      console.error("Rename test error:", e);
      setAiStatus({ type: 'error', message: `Güncelleme başarısız: ${e.message}` });
    } finally {
      setLoading(false);
    }
  };
  // Data splitting for workshops
  const systemTests = tests.filter(t => !t.isAI || !t.createdBy || t.createdBy === 'system' || (isAdmin && t.isAI && !t.createdBy));
  const personalTests = tests.filter(t => t.createdBy === userProfile?.uid);
  
  const systemFlashcards = flashcards.filter(f => !f.isAI || !f.createdBy || f.createdBy === 'system');
  const personalFlashcards = flashcards.filter(f => f.createdBy === userProfile?.uid);
  
  const systemMnemonics = mnemonics.filter(m => !m.isAI || !m.createdBy || m.createdBy === 'system');
  const personalMnemonics = mnemonics.filter(m => m.createdBy === userProfile?.uid);

  // Group helpers for Workshop items
  const groupedFlashcards = React.useMemo(() => {
    const groupsMap = new Map<string, typeof personalFlashcards>();
    let counter = 1;

    // First pass to find named decks and maintain order
    personalFlashcards.forEach(card => {
      let key = '';
      if ((card as any).deckName) {
        key = `name:${(card as any).deckName}`;
      } else if (card.createdAt) {
        let timeStr = '';
        if (typeof card.createdAt === 'string') {
           timeStr = card.createdAt;
        } else if ((card as any).createdAt?.seconds) {
           timeStr = new Date((card as any).createdAt.seconds * 1000).toISOString();
        }
        // Group by creation time roughly (same minute)
        if (timeStr) {
           const d = new Date(timeStr);
           key = `time:${d.getFullYear()}${d.getMonth()}${d.getDate()}${d.getHours()}${d.getMinutes()}`;
        } else {
           key = 'uncategorized';
        }
      } else {
        key = 'uncategorized';
      }

      if (!groupsMap.has(key)) {
        groupsMap.set(key, []);
      }
      groupsMap.get(key)!.push(card);
    });

    return Array.from(groupsMap.entries()).map(([key, items]) => {
      let displayName = '';
      if (key.startsWith('name:')) {
        displayName = key.replace('name:', '');
      } else {
        displayName = `${counter}. Deste`;
        counter++;
      }
      return { key, displayName, items };
    });
  }, [personalFlashcards]);

  const groupedMnemonics = React.useMemo(() => {
    const groupsMap = new Map<string, typeof personalMnemonics>();
    let counter = 1;

    personalMnemonics.forEach(m => {
      let key = '';
      if ((m as any).deckName) {
        key = `name:${(m as any).deckName}`;
      } else if (m.createdAt) {
        let timeStr = '';
        if (typeof m.createdAt === 'string') {
           timeStr = m.createdAt;
        } else if ((m as any).createdAt?.seconds) {
           timeStr = new Date((m as any).createdAt.seconds * 1000).toISOString();
        }
        if (timeStr) {
           const d = new Date(timeStr);
           key = `time:${d.getFullYear()}${d.getMonth()}${d.getDate()}${d.getHours()}${d.getMinutes()}`;
        } else {
           key = 'uncategorized';
        }
      } else {
        key = 'uncategorized';
      }

      if (!groupsMap.has(key)) {
        groupsMap.set(key, []);
      }
      groupsMap.get(key)!.push(m);
    });

    return Array.from(groupsMap.entries()).map(([key, items]) => {
      let displayName = '';
      if (key.startsWith('name:')) {
        displayName = key.replace('name:', '');
      } else {
        displayName = `${counter}. Şifre Seti`;
        counter++;
      }
      return { key, displayName, items };
    });
  }, [personalMnemonics]);

  const handleDeleteFlashcard = async (id: string, title: string) => {
    const confirmDelete = prompt(`"${title}" kartını silmek istediğinizden emin misiniz? Onaylamak için "SİL" yazın:`);
    if (confirmDelete !== "SİL") return;
    try {
      await deleteDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'flashcards', id));
      setAiStatus({ type: 'success', message: 'Kart silindi.' });
      setTimeout(() => setAiStatus(null), 3000);
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Silme başarısız: ${e.message}` });
    }
  };

  const [renamingFlashcardDeckKey, setRenamingFlashcardDeckKey] = useState<string | null>(null);
  const [newFlashcardDeckTitle, setNewFlashcardDeckTitle] = useState("");

  const handleRenameFlashcardDeck = async (key: string, items: typeof personalFlashcards) => {
    if (!newFlashcardDeckTitle.trim()) { setRenamingFlashcardDeckKey(null); return; }
    try {
      const batch = writeBatch(db);
      const newName = newFlashcardDeckTitle.trim();
      items.forEach(item => {
        const docRef = doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'flashcards', item.id);
        batch.set(docRef, { deckName: newName }, { merge: true });
      });
      await batch.commit();
      setAiStatus({ type: 'success', message: 'Set adlandırıldı.' });
      setTimeout(() => setAiStatus(null), 3000);
      setRenamingFlashcardDeckKey(null);
      setNewFlashcardDeckTitle("");
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Güncelleme başarısız: ${e.message}` });
    }
  };

  const handleDeleteFlashcardDeck = async (key: string, displayName: string, items: typeof personalFlashcards) => {
    const confirmDelete = prompt(`"${displayName}" setini ve içindeki ${items.length} kartı silmek istediğinizden emin misiniz? Onaylamak için "SİL" yazın:`);
    if (confirmDelete !== "SİL") return;
    try {
      const batch = writeBatch(db);
      items.forEach(item => {
        const docRef = doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'flashcards', item.id);
        batch.delete(docRef);
      });
      await batch.commit();
      setAiStatus({ type: 'success', message: 'Set silindi.' });
      setTimeout(() => setAiStatus(null), 3000);
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Silme başarısız: ${e.message}` });
    }
  };

  const [renamingMnemonicDeckKey, setRenamingMnemonicDeckKey] = useState<string | null>(null);
  const [newMnemonicDeckTitle, setNewMnemonicDeckTitle] = useState("");

  const handleRenameMnemonicDeck = async (key: string, items: typeof personalMnemonics) => {
    if (!newMnemonicDeckTitle.trim()) { setRenamingMnemonicDeckKey(null); return; }
    try {
      const batch = writeBatch(db);
      const newName = newMnemonicDeckTitle.trim();
      items.forEach(item => {
        const docRef = doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'mnemonics', item.id);
        batch.set(docRef, { deckName: newName }, { merge: true });
      });
      await batch.commit();
      setAiStatus({ type: 'success', message: 'Şifre seti adlandırıldı.' });
      setTimeout(() => setAiStatus(null), 3000);
      setRenamingMnemonicDeckKey(null);
      setNewMnemonicDeckTitle("");
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Güncelleme başarısız: ${e.message}` });
    }
  };

  const handleDeleteMnemonicDeck = async (key: string, displayName: string, items: typeof personalMnemonics) => {
    const confirmDelete = prompt(`"${displayName}" setini ve içindeki ${items.length} şifreyi silmek istediğinizden emin misiniz? Onaylamak için "SİL" yazın:`);
    if (confirmDelete !== "SİL") return;
    try {
      const batch = writeBatch(db);
      items.forEach(item => {
        const docRef = doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'mnemonics', item.id);
        batch.delete(docRef);
      });
      await batch.commit();
      setAiStatus({ type: 'success', message: 'Şifre seti silindi.' });
      setTimeout(() => setAiStatus(null), 3000);
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Silme başarısız: ${e.message}` });
    }
  };

  const handleRenameFlashcard = async (id: string) => {
    if (!newCardTitle.trim()) { setRenamingCardId(null); return; }
    try {
      await setDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'flashcards', id), {
        front: newCardTitle.trim()
      }, { merge: true });
      setAiStatus({ type: 'success', message: 'Kart güncellendi.' });
      setTimeout(() => setAiStatus(null), 3000);
      setRenamingCardId(null);
      setNewCardTitle("");
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Güncelleme başarısız: ${e.message}` });
    }
  };

  const handleDeleteMnemonic = async (id: string, term: string) => {
    const confirmDelete = prompt(`"${term}" şifresini silmek istediğinizden emin misiniz? Onaylamak için "SİL" yazın:`);
    if (confirmDelete !== "SİL") return;
    try {
      await deleteDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'mnemonics', id));
      setAiStatus({ type: 'success', message: 'Şifre silindi.' });
      setTimeout(() => setAiStatus(null), 3000);
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Silme başarısız: ${e.message}` });
    }
  };

  const handleRenameMnemonic = async (id: string) => {
    if (!newMnemonicTitle.trim()) { setRenamingMnemonicId(null); return; }
    try {
      await setDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'mnemonics', id), {
        term: newMnemonicTitle.trim()
      }, { merge: true });
      setAiStatus({ type: 'success', message: 'Şifre güncellendi.' });
      setTimeout(() => setAiStatus(null), 3000);
      setRenamingMnemonicId(null);
      setNewMnemonicTitle("");
      fetchContent(true);
    } catch (e: any) {
      setAiStatus({ type: 'error', message: `Güncelleme başarısız: ${e.message}` });
    }
  };
  const selectionTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const onSelectionChange = () => {
      // Clear any existing timer
      if (selectionTimeoutRef.current) {
        clearTimeout(selectionTimeoutRef.current);
        selectionTimeoutRef.current = null;
      }

      // Get current selection
      const selection = window.getSelection();
      const text = selection?.toString().trim();

      // If we have a meaningful selection and popup is not showing, start timer
      // Length > 2 is safer to avoid accidental triggers
      if (text && text.length > 2 && !showSelectionPopup) {
        selectionTimeoutRef.current = setTimeout(() => {
           // We pass null as it's not a direct event trigger but a timer one
           handleTextSelection(null);
        }, 2000);
      }
    };

    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      if (selectionTimeoutRef.current) clearTimeout(selectionTimeoutRef.current);
    };
  }, [showSelectionPopup]);

  useEffect(() => {
    const handleResize = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  // Orientation Lock for Okey
  useEffect(() => {
    const lockLandscape = async () => {
      try {
        if (gameType === 'okey' && window.innerWidth < 1024) { 
          if (screen.orientation && 'lock' in screen.orientation) {
            // @ts-ignore - lock might not be in all TS defs
            await screen.orientation.lock('landscape').catch(() => {});
          }
        } else if (gameType !== 'okey') {
          if (screen.orientation && 'unlock' in screen.orientation) {
            screen.orientation.unlock();
          }
        }
      } catch (err) {
        console.warn('Orientation lock failed:', err);
      }
    };

    lockLandscape();
    
    return () => {
      try {
        if (screen.orientation && 'unlock' in screen.orientation) {
           screen.orientation.unlock();
        }
      } catch (e) {}
    };
  }, [gameType]);

  const handleTextSelection = (e?: any) => {
    const selection = window.getSelection();
    const text = selection?.toString().trim();
    
    if (text && text.length > 1) {
      const range = selection?.getRangeAt(0);
      const rect = range?.getBoundingClientRect();
      
      if (rect) {
        // Selection detection was successful
        setSelectedText(text);
        setPopupPos({ 
          x: rect.left + rect.width / 2, 
          y: rect.top
        });
        setShowSelectionPopup(true);
        setSelectionTranslation('');
        setTargetLang('TR');
        translateSelection(text);
      }
    }
  };

  const handleContainerMouseUp = (e: React.MouseEvent | React.TouchEvent) => {
    // Only handle if it's a legitimate selection end
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 1) {
      handleTextSelection(e);
    }
  };

  const translateSelection = async (textToTranslate?: string) => {
    const text = textToTranslate || selectedText;
    if (!text) return;
    setIsTranslating(true);
    try {
      // First try identifying and translating to TR
      const response = await fetch(
        `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(text)}`
      );
      const data = await response.json();
      
      if (data && data[0]) {
        const fullTranslation = data[0].map((s: any) => s[0] || '').join('');
        if (!fullTranslation) {
          setSelectionTranslation("");
          return;
        }

        const detected = data[2] ? data[2].toLowerCase() : 'auto';
        setDetectedLang(detected.toUpperCase());

        // If detected language is Turkish, change target to English and re-translate
        if (detected === 'tr') {
          const enResponse = await fetch(
            `https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(text)}`
          );
          const enData = await enResponse.json();
          if (enData && enData[0]) {
            const enFullTrans = enData[0].map((s: any) => s[0] || '').join('');
            setSelectionTranslation(enFullTrans.replace(/<\/?[^>]+(>|$)/g, "").replace(/["']/g, '').trim());
            setTargetLang('EN');
            return;
          }
        }

        const cleanTranslation = fullTranslation
          .replace(/<\/?[^>]+(>|$)/g, "")
          .replace(/["']/g, '')
          .trim();
        setSelectionTranslation(cleanTranslation);
        setTargetLang('TR');
      } else {
        setSelectionTranslation("");
      }
    } catch (error) {
      console.error("Dictionary translation error:", error);
      setSelectionTranslation("");
    } finally {
      setIsTranslating(false);
    }
  };

  const addSelectionToVocab = async (target: 'system' | 'personal' = 'personal') => {
    if (!selectedText || !selectionTranslation) return;
    
    // MATHEMATICAL QUOTA OPTIMIZATION: Check for duplicates before write
    // This reduces redundant Firestore writes by 100% for existing data.
    const normalizedWord = selectedText.trim().toLowerCase();
    const isDuplicate = vocabulary.some(v => v.word.trim().toLowerCase() === normalizedWord);
    
    if (isDuplicate) {
      setCelebration({ text: "Bu kelime zaten var!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
      setShowSelectionPopup(false);
      return;
    }

    try {
      const { addDoc, collection, serverTimestamp } = await import('firebase/firestore');
      const wordData: any = {
        courseId: course.id,
        lessonId: currentLesson.id,
        word: selectedText,
        translation: selectionTranslation,
        category: target === 'personal' ? 'Kişisel' : 'Genel',
        order: vocabulary.length,
        createdAt: serverTimestamp(),
        isPersonal: target === 'personal'
      };
      
      const collPath = target === 'system' 
        ? collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'vocabulary')
        : collection(db, 'users', userProfile.uid, 'personal_vocabulary');

      const docRef = await addDoc(collPath, wordData);
      
      const newVocab = { id: docRef.id, ...wordData } as Vocabulary;
      setVocabulary(prev => [...prev, newVocab]);
      
      // Update cache
      const cached = JSON.parse(localStorage.getItem(`cache_vocab_${currentLesson.id}`) || '[]');
      localStorage.setItem(`cache_vocab_${currentLesson.id}`, JSON.stringify([...cached, newVocab]));

      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.8 },
        colors: target === 'system' ? ['#ef4444', '#ffffff'] : ['#a855f7', '#ffffff']
      });
      
      setShowSelectionPopup(false);
      setCelebration({ text: target === 'personal' ? "Mıknatısa Eklendi!" : "Sisteme Eklendi!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
    } catch (error) {
      const path = target === 'system' 
        ? `courses/${course.id}/lessons/${lesson.id}/vocabulary`
        : `users/${userProfile.uid}/personal_vocabulary`;
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const playSpeech = (text: string, language: string = 'en', forceRestart: boolean = false) => {
    const synth = window.speechSynthesis;

    // 1. GÜVENİLİR DURDURMA (TOGGLE)
    if (!forceRestart && (synth.speaking || isPlayingSpeech)) {
      synth.cancel();
      setIsPlayingSpeech(false);
      return;
    }
    
    // Konuşmaya başlamadan önce her şeyi temizle
    synth.cancel();
    lastSpeechRef.current = { text, language };

    // Metni temizle (Gereksiz karakterleri kaldır)
    // HTML etiketlerini ve markdown işaretlerini temizle
    const cleanText = text
      .replace(/<[^>]*>/g, '')
      .replace(/[#*`~_]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanText) return;

    const startSpeech = () => {
      // Kesin bir durdurma yapalım
      synth.cancel();

      const voices = synth.getVoices();
      
      const langMap: Record<string, string> = {
        'tr': 'tr-TR',
        'en': 'en-US',
        'de': 'de-DE',
        'fr': 'fr-FR',
        'es': 'es-ES'
      };
      
      const targetLang = language.toLowerCase();
      const langCode = langMap[targetLang] || (language.includes('-') ? language : 'en-US');
      const targetPrefix = langCode.split('-')[0].toLowerCase();
      
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = langCode; // Önce dili ayarla

      // DOĞAL SES SEÇİMİ KRİTERLERİ
      const findBestVoice = () => {
        if (!voices || voices.length === 0) return null;
        
        // Ses isimlerinde bu kelimeler geçenler genellikle daha "insansı"dır
        const qualityKeywords = ['google', 'natural', 'premium', 'neural', 'enhanced', 'online', 'yelda', 'cem', 'seda', 'dilara', 'tolga', 'görkem'];
        
        // Hedef dile (örneğin 'tr') ait olanları filtrele
        const langVoices = voices.filter(v => v.lang.toLowerCase().includes(targetPrefix));
        
        if (langVoices.length === 0) {
          // Eğer hedef dilde hiç ses yoksa, tarayıcı varsayılanını denesin ama aksan bozuk olabilir
          return null;
        }

        // Önce yüksek kaliteli olanları tara
        for (const keyword of qualityKeywords) {
          const found = langVoices.find(v => v.name.toLowerCase().includes(keyword));
          if (found) return found;
        }
        
        // Tam dil kodu eşleşmesi (tr-TR gibi)
        const exactMatch = langVoices.find(v => v.lang.toLowerCase() === langCode.toLowerCase());
        if (exactMatch) return exactMatch;

        // Son çare o dildeki ilk sesi al
        return langVoices[0];
      };

      const selectedVoice = findBestVoice();
      if (selectedVoice) {
        utterance.voice = selectedVoice;
        utterance.lang = selectedVoice.lang;
        
        // Google online sesleri için hız dengeleme
        const baseRate = selectedVoice.name.toLowerCase().includes('google') ? 0.88 : 0.95;
        utterance.rate = speechRate * baseRate;
      } else {
        utterance.lang = langCode;
        utterance.rate = speechRate * 0.95;
      }
      
      utterance.pitch = 1;
      utterance.volume = 1;

      utterance.onstart = () => setIsPlayingSpeech(true);
      utterance.onend = () => setIsPlayingSpeech(false);
      utterance.onerror = (e) => {
        console.error("SpeechSynthesisUtterance error:", e);
        setIsPlayingSpeech(false);
      };

      // Küçük bir zaman aşımı ile başlatmak bazı tarayıcılarda aksan sorununu çözer
      setTimeout(() => {
        synth.speak(utterance);
      }, 50);
    };

    if (synth.getVoices().length > 0) {
      startSpeech();
    } else {
      const handleVoicesChanged = () => {
        if (synth.getVoices().length > 0) {
          startSpeech();
          synth.removeEventListener('voiceschanged', handleVoicesChanged);
        }
      };
      synth.addEventListener('voiceschanged', handleVoicesChanged);
      // Fallback
      setTimeout(() => {
        if (!isPlayingSpeech && !synth.speaking) startSpeech();
      }, 600);
    }
  };

  const translateStory = async (targetLang: string, forceTranslate: boolean = false) => {
    if (!currentLesson.storyContent) return;
    
    // Toggle switch: if already translated to this EXACT lang and mode is on, turn mode off (unless forceTranslate)
    if (!forceTranslate && isStoryModeTranslated && storyTargetLang === targetLang) {
      setIsStoryModeTranslated(false);
      setExpandedSentences(new Set());
      return;
    }

    setIsTranslatingStory(true);
    try {
      const blocks = currentLesson.storyContent.split(/\n+/).filter(b => b.trim().length > 0);
      let globalIdx = 0;
      const currentLangTranslations = { ...(storyTranslationData[targetLang] || {}) };
      const currentHeadings = { ...(translatedHeadings[targetLang] || {}) };
      const newExpanded = new Set(expandedSentences);

      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        const block = blocks[bIdx];
        
        // Translate Headings
        if (block.startsWith('#')) {
          if (!currentHeadings[bIdx]) {
            const cleanHeading = block.replace(/^#+\s*/, '').replace(/[*_]/g, '');
            const response = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(cleanHeading)}`);
            const data = await response.json();
            if (data && data[0]) {
              const fullHeading = data[0].map((s: any) => s[0] || '').join('');
              currentHeadings[bIdx] = fullHeading.replace(/<\/?[^>]+(>|$)/g, "").replace(/["']/g, '').trim();
            }
          }
          continue;
        }

        const sentences = block.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);
        for (const sentence of sentences) {
          const idx = globalIdx++;
          newExpanded.add(idx); 
          
          if (currentLangTranslations[idx]) continue;
          
          let tl = targetLang;
          const checkResponse = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(sentence)}`);
          const checkData = await checkResponse.json();
          
          if (checkData && checkData[0]) {
            const detected = checkData[2] ? checkData[2].toLowerCase() : 'auto';
            let translation = checkData[0].map((s: any) => s[0] || '').join('');

            if (detected === tl && tl === 'en') {
               const flipResponse = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(sentence)}`);
               const flipData = await flipResponse.json();
               if (flipData && flipData[0]) translation = flipData[0].map((s: any) => s[0] || '').join('');
            } else if (detected === tl && tl === 'tr') {
               const flipResponse = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(sentence)}`);
               const flipData = await flipResponse.json();
               if (flipData && flipData[0]) translation = flipData[0].map((s: any) => s[0] || '').join('');
            }

            currentLangTranslations[idx] = translation.replace(/<\/?[^>]+(>|$)/g, "").replace(/["']/g, '').trim();
          }
        }
      }
      setStoryTranslationData(prev => ({ ...prev, [targetLang]: currentLangTranslations }));
      setTranslatedHeadings(prev => ({ ...prev, [targetLang]: currentHeadings }));
      setIsStoryModeTranslated(true);
      setExpandedSentences(newExpanded);
    } catch (error) {
      console.error("Story translation error:", error);
    } finally {
      setIsTranslatingStory(false);
    }
  };

  const translateSentenceByIdx = async (idx: number, text: string, targetLang: string) => {
    try {
      let sl = 'auto';
      let tl = targetLang;

      const checkResponse = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`);
      const checkData = await checkResponse.json();
      
      if (checkData && checkData[0]) {
        const detected = checkData[2] ? checkData[2].toLowerCase() : 'auto';
        let translation = checkData[0].map((s: any) => s[0] || '').join('');

        if (detected === tl && tl === 'en') {
           const flipResponse = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(text)}`);
           const flipData = await flipResponse.json();
           if (flipData && flipData[0]) translation = flipData[0].map((s: any) => s[0] || '').join('');
        } else if (detected === tl && tl === 'tr') {
           const flipResponse = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(text)}`);
           const flipData = await flipResponse.json();
           if (flipData && flipData[0]) translation = flipData[0].map((s: any) => s[0] || '').join('');
        }

        const trans = translation.replace(/<\/?[^>]+(>|$)/g, "").replace(/["']/g, '').trim();
        setStoryTranslationData(prev => ({ 
          ...prev, 
          [targetLang]: { ...(prev[targetLang] || {}), [idx]: trans } 
        }));
        
        setExpandedSentences(prev => {
          const next = new Set(prev);
          next.add(idx);
          return next;
        });
      }
    } catch (error) {
      console.error("Sentence translation error:", error);
    }
  };

  const [expandedSentences, setExpandedSentences] = useState<Set<number>>(new Set());
  const toggleSentence = (idx: number) => {
    // Metin seçimi varsa veya yeni bittiyse genişletme işlemini iptal et
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 1) return;

    // Küçük bir gecikme ekleyerek seçimin bitmesiyle tıklamanın karışmasını önle
    const newSet = new Set(expandedSentences);
    if (newSet.has(idx)) newSet.delete(idx);
    else newSet.add(idx);
    setExpandedSentences(newSet);
  };

  const testQuestions = useMemo(() => {
    if (selectedTestId === 'all') return questions;
    if (selectedTestId === 'mixed_trial') {
      return [...questions].sort(() => Math.random() - 0.5);
    }
    if (selectedTestId === 'orphaned') return questions.filter(q => !q.testId || !tests.find(t => t.id === q.testId));
    return questions.filter(q => q.testId === selectedTestId);
  }, [selectedTestId, questions, tests]);

  const [showColorPicker, setShowColorPicker] = useState(false);

  const tabsRef = React.useRef<HTMLDivElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const lastScrollYRef = React.useRef(0);

  const currentThemeConfig = theme;
  
  const [currentLesson, setCurrentLesson] = useState<Lesson>(lesson);

  // Subscribe to real-time updates for the current lesson document
  useEffect(() => {
    if (!course?.id || !lesson?.id || isQuotaExceeded) return;
    
    const lessonRef = doc(db, 'courses', course.id, 'lessons', lesson.id);
    const unsubscribe = onSnapshot(lessonRef, (snapshot) => {
      if (snapshot.exists()) {
        const updatedLesson = { id: snapshot.id, ...snapshot.data() } as Lesson;
        setCurrentLesson(updatedLesson);
      }
    }, (error) => {
      console.warn("Lesson real-time sync failed", error);
    });
    
    return () => unsubscribe();
  }, [course?.id, lesson?.id]);

  // Track progress and study time
  useEffect(() => {
    // Throttled progress update: Only update if it's a different lesson or more than 30 mins since last known update
    const lastUpdateKey = `last_progress_update_${currentLesson.id}`;
    const lastUpdate = localStorage.getItem(lastUpdateKey);
    const now = Date.now();
    
    if (!lastUpdate || (now - parseInt(lastUpdate)) > 30 * 60 * 1000) {
      updateUserProgress(course.id, course.title, currentLesson.id, currentLesson.title);
      localStorage.setItem(lastUpdateKey, now.toString());
    }

    let accumulatedTime = 0;
    const interval = setInterval(() => {
      accumulatedTime += 1;
      // Only save to Firebase every 5 minutes to save quota
      if (accumulatedTime >= 5) {
        updateStudyTime(accumulatedTime);
        accumulatedTime = 0;
      }
    }, 60000);

    return () => {
      clearInterval(interval);
      // Save remaining time on unmount
      if (accumulatedTime > 0) {
        updateStudyTime(accumulatedTime);
      }
    };
  }, [course.id, lesson.id]);

  // Language detection for story content
  useEffect(() => {
    if (currentLesson.storyContent) {
      const detectLang = async () => {
        try {
          const textToDetect = currentLesson.storyContent!.slice(0, 300);
          const response = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(textToDetect)}`);
          const data = await response.json();
          if (data && data[2]) {
            const detected = data[2].toLowerCase();
            setStoryOriginalLang(detected);
            console.log(`Story language detected: ${detected}`);
          }
        } catch (err) {
          console.error("Story language detection failed", err);
          setStoryOriginalLang('en'); // Default fallback
        }
      };
      detectLang();
    }
  }, [currentLesson.storyContent]);

  // Sync speech rate while playing
  useEffect(() => {
    if (isPlayingSpeech && lastSpeechRef.current) {
      // Small timeout to avoid rapid synthesis calls
      const timer = setTimeout(() => {
        playSpeech(lastSpeechRef.current!.text, lastSpeechRef.current!.language, true);
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [speechRate]);

  useEffect(() => {
    if (!showGames) return;
    const container = containerRef.current;
    if (!container) return;

    lastScrollYRef.current = container.scrollTop;

    const handleScroll = () => {
      const currentScrollY = container.scrollTop;
      const diff = currentScrollY - lastScrollYRef.current;
      
      // Much more sensitive hiding
      if (currentScrollY <= 10) {
        setShowHeader(true);
        setIsHeaderShrunk(false);
      } else if (diff > 1) {
        // Scrolling down even slightly - hide immediately
        setShowHeader(false);
        setIsHeaderShrunk(true);
      } else if (diff < -20) {
        // Scrolling up significantly - show
        setShowHeader(true);
        setIsHeaderShrunk(true);
      }
      
      lastScrollYRef.current = currentScrollY;
    };

    container.addEventListener('scroll', handleScroll);
    return () => container.removeEventListener('scroll', handleScroll);
  }, [showGames]);

  // Flashcards state
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  // Matching game state
  const [shuffledVocab, setShuffledVocab] = useState<any[]>([]);
  const [selectedMatch, setSelectedMatch] = useState<any>(null);
  const [matches, setMatches] = useState<string[]>([]);

  const [lastSyncTime, setLastSyncTime] = useState<string | null>(() => {
    return localStorage.getItem(`cache_time_${lesson.id}`);
  });

  const fetchContent = React.useCallback(async (forceHeader = false) => {
    // 1. Check metadata version first (Admins always bypass, students use 24h cache)
    const versions = await getContentVersions(forceHeader || userProfile?.role === 'admin');
    const lessonPathKey = `courses_${course.id}_lessons_${currentLesson.id}`.replace(/\//g, '_');
    const globalSyncKey = 'global_sync';
    
    const remoteVersion = versions[lessonPathKey] || 0;
    const globalRemoteVersion = versions[globalSyncKey] || 0;
    
    const localVersionKey = `cache_version_${currentLesson.id}`;
    const globalLocalVersionKey = `cache_global_version`;
    
    const localVersion = parseInt(localStorage.getItem(localVersionKey) || '0');
    const globalLocalVersion = parseInt(localStorage.getItem(globalLocalVersionKey) || '0');

    // If cache is fresh and versions match, skip reads
    // Check both lesson-specific version and global sync version
    // remoteVersion can be 0 (never updated by admin yet), which is fine.
    const hasData = questions.length > 0 || localStorage.getItem(`cache_questions_${currentLesson.id}`);
    
    const isCacheValid = !forceHeader && 
                        hasData &&
                        localVersion >= remoteVersion && 
                        globalLocalVersion >= globalRemoteVersion;

    if (isCacheValid) {
      // Even if cache is valid, we must ensure state is populated from localStorage if empty
      if (questions.length === 0) {
        const cachedQuestions = localStorage.getItem(`cache_questions_${currentLesson.id}`);
        if (cachedQuestions) setQuestions(JSON.parse(cachedQuestions));
      }
      if (tests.length === 0) {
        const cachedTests = localStorage.getItem(`cache_tests_${currentLesson.id}`);
        if (cachedTests) setTests(JSON.parse(cachedTests));
      }
      if (vocabulary.length === 0) {
        const cachedVocab = localStorage.getItem(`cache_vocab_${currentLesson.id}`);
        if (cachedVocab) setVocabulary(JSON.parse(cachedVocab));
      }
      if (subLessons.length === 0) {
        const cachedSubs = localStorage.getItem(`cache_sublessons_${currentLesson.id}`);
        if (cachedSubs) setSubLessons(JSON.parse(cachedSubs));
      }
      if (flashcards.length === 0) {
        const cachedFlash = localStorage.getItem(`cache_flashcards_${currentLesson.id}`);
        if (cachedFlash) setFlashcards(JSON.parse(cachedFlash));
      }
      if (mnemonics.length === 0) {
        const cachedMne = localStorage.getItem(`cache_mnemonics_${currentLesson.id}`);
        if (cachedMne) setMnemonics(JSON.parse(cachedMne));
      }
      setLoading(false);
      return;
    }

    setLoading(true);

    const fetchQuestions = async () => {
      try {
        const q = query(
          collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'questions'),
          limit(5000)
        );
        const snapshot = await getDocs(q);
        const fetchedQuestions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question));
        fetchedQuestions.sort((a, b) => (a.order || 0) - (b.order || 0));
        setQuestions(fetchedQuestions);
        localStorage.setItem(`cache_questions_${currentLesson.id}`, JSON.stringify(fetchedQuestions));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `courses/${course.id}/lessons/${currentLesson.id}/questions`);
      }
    };

    const fetchTests = async () => {
      try {
        const tq = query(collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'tests'), limit(200));
        const snapshot = await getDocs(tq);
        const fetchedTests = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Test)).sort((a, b) => (a.order || 0) - (b.order || 0));
        setTests(fetchedTests);
        localStorage.setItem(`cache_tests_${currentLesson.id}`, JSON.stringify(fetchedTests));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `courses/${course.id}/lessons/${currentLesson.id}/tests`);
      }
    };

    const fetchVocab = async () => {
      try {
        const vq = query(collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'vocabulary'), limit(5000));
        const snapshot = await getDocs(vq);
        const fetchedVocab = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Vocabulary));
        
        // Also fetch personal vocab for this lesson
        let personalVocab: any[] = [];
        if (userProfile?.uid) {
          try {
            const pvq = query(
              collection(db, 'users', userProfile.uid, 'personal_vocabulary'), 
              where('lessonId', '==', currentLesson.id),
              limit(500)
            );
            const pSnapshot = await getDocs(pvq);
            personalVocab = pSnapshot.docs.map(doc => ({ id: doc.id, isPersonal: true, ...doc.data() }));
          } catch (e) {
            console.warn("Personal vocab fetch failed", e);
          }
        }
        
        const combinedVocab = [...fetchedVocab, ...personalVocab];
        setVocabulary(combinedVocab);
        localStorage.setItem(`cache_vocab_${currentLesson.id}`, JSON.stringify(combinedVocab));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `courses/${course.id}/lessons/${currentLesson.id}/vocabulary`);
      }
    };

    const fetchSubLessons = async () => {
      try {
        const sq = query(collection(db, 'courses', course.id, 'lessons'), where('parentLessonId', '==', currentLesson.id));
        const snapshot = await getDocs(sq);
        let filtered = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson)).sort((a, b) => (a.order || 0) - (b.order || 0));
        if (userProfile?.role !== 'admin') filtered = filtered.filter(l => l.isPublic !== false);
        setSubLessons(filtered);
        localStorage.setItem(`cache_sublessons_${currentLesson.id}`, JSON.stringify(filtered));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `courses/${course.id}/lessons`);
      }
    };

    const fetchFlashcards = async () => {
      try {
        const snapshot = await getDocs(query(collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'flashcards'), limit(100)));
        const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).sort((a: any, b: any) => (a.order || 0) - (b.order || 0));
        setFlashcards(fetched);
        localStorage.setItem(`cache_flashcards_${currentLesson.id}`, JSON.stringify(fetched));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `courses/${course.id}/lessons/${currentLesson.id}/flashcards`);
      }
    };

    const fetchMnemonics = async () => {
      try {
        const snapshot = await getDocs(query(collection(db, 'courses', course.id, 'lessons', currentLesson.id, 'mnemonics'), limit(100)));
        const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).sort((a: any, b: any) => (a.order || 0) - (b.order || 0));
        setMnemonics(fetched);
        localStorage.setItem(`cache_mnemonics_${currentLesson.id}`, JSON.stringify(fetched));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `courses/${course.id}/lessons/${currentLesson.id}/mnemonics`);
      }
    };

    await Promise.all([
      fetchQuestions(),
      fetchTests(),
      fetchVocab(),
      fetchSubLessons(),
      fetchFlashcards(),
      fetchMnemonics()
    ]);
    
    const now = Date.now().toString();
    localStorage.setItem(localVersionKey, remoteVersion > 0 ? remoteVersion.toString() : now);
    localStorage.setItem(globalLocalVersionKey, globalRemoteVersion > 0 ? globalRemoteVersion.toString() : now);
    localStorage.setItem(`cache_time_${currentLesson.id}`, now);
    setLastSyncTime(now);
    setLoading(false);
  }, [course.id, currentLesson.id, userProfile?.role]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setLoading(false);
    }, 5000);

    fetchContent();

    return () => {
      clearTimeout(timeout);
    };
  }, [fetchContent]);

  // Gelişmiş Oyun Durumları (HTML projesinden alınanlar)
  // Helper to clean text and format Roman numerals using utility
  const formatExamText = (text: string) => formatExamTextUtil(text);

  const [learnedWords, setLearnedWords] = useState<Set<string>>(new Set());
  const [quizScore, setQuizScore] = useState(0);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizOptions, setQuizOptions] = useState<any[]>([]);
  const [quizSelectedAnswer, setQuizSelectedAnswer] = useState<string | null>(null);
  const [quizIsCorrect, setQuizIsCorrect] = useState<boolean | null>(null);
  const [quizShowResult, setQuizShowResult] = useState(false);
  
  // Eşleştirme Oyunu İleri Durumu
  const [matchingEn, setMatchingEn] = useState<any[]>([]);
  const [matchingTr, setMatchingTr] = useState<any[]>([]);
  const [selectedEn, setSelectedEn] = useState<any>(null);
  const [selectedTr, setSelectedTr] = useState<any>(null);
  const [matchingMatches, setMatchingMatches] = useState<string[]>([]);
  const [matchingScore, setMatchingScore] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [revealedWords, setRevealedWords] = useState<Set<string>>(new Set());

  // Okey & Batak State
  const [okeyRack, setOkeyRack] = useState<any[]>([]);
  const [okeyTarget, setOkeyTarget] = useState<any>(null);
  const [okeyOptions, setOkeyOptions] = useState<any[]>([]);
  const [okeyStatus, setOkeyStatus] = useState<'waiting' | 'quiz' | 'drawing'>('waiting');
  const [draggedTileIndex, setDraggedTileIndex] = useState<number | null>(null);
  const [okeyOpenedSets, setOkeyOpenedSets] = useState<any[][]>([]);
  const [okeyBotSets, setOkeyBotSets] = useState<any[][][]>([[], [], []]);
  const [okeyIndicator, setOkeyIndicator] = useState<any>(null);
  const [okeyTurn, setOkeyTurn] = useState(0);
  const [okeyDiscards, setOkeyDiscards] = useState<any[][]>([[], [], [], []]);
  const [okeyCenterCount, setOkeyCenterCount] = useState(101);
  const [recentlyDrawnTile, setRecentlyDrawnTile] = useState<number | null>(null);
  const [okeyTimeLeft, setOkeyTimeLeft] = useState(30);
  const [okeyChips, setOkeyChips] = useState(3750);
  const [okeyMode, setOkeyMode] = useState<'normal' | 'folding' | 'pairs'>('normal');

  // Okey Sorting Helpers
  const sortOkeySequences = () => {
    const sorted = [...okeyRack].sort((a, b) => {
      if (a.color !== b.color) return a.color.localeCompare(b.color);
      return a.value - b.value;
    });
    setOkeyRack(sorted);
    setRecentlyDrawnTile(null);
  };

  const sortOkeyPairs = () => {
    const sorted = [...okeyRack].sort((a, b) => {
      if (a.value !== b.value) return a.value - b.value;
      return a.color.localeCompare(b.color);
    });
    setOkeyRack(sorted);
    setRecentlyDrawnTile(null);
  };
  
  const [batakHand, setBatakHand] = useState<any[]>([]);
  const [batakTable, setBatakTable] = useState<any[]>([]);
  const [batakTarget, setBatakTarget] = useState<any>(null);
  const [batakOptions, setBatakOptions] = useState<any[]>([]);
  const [batakStatus, setBatakStatus] = useState<'waiting' | 'quiz' | 'playing'>('waiting');
  const [batakKoz, setBatakKoz] = useState<string>('♠');
  const [batakScores, setBatakScores] = useState({ user: 0, ai1: 0, ai2: 0, ai3: 0 });
  const [batakTurn, setBatakTurn] = useState<number>(0); // 0: User, 1-3: AI

  // Okey Logic Helpers
  const checkOkeySets = (rack: any[]) => {
    // Advanced Per detection for 101
    const perler: any[][] = [];
    
    // Sort rack to find perler easily
    const sorted = [...rack].sort((a,b) => a.value - b.value);
    
    // 1. Same value, unique colors
    const values = [...new Set(rack.map(t => t.value))];
    values.forEach(v => {
      const sameVal = rack.filter(t => t.value === v);
      // Unique colors
      const uniqueColors: any[] = [];
      const seen = new Set();
      sameVal.forEach(t => {
        if (!seen.has(t.color)) {
          seen.add(t.color);
          uniqueColors.push(t);
        }
      });
      if (uniqueColors.length >= 3) perler.push(uniqueColors);
    });

    // 2. Sequential same color
    const colors = ['text-neutral-900', 'text-red-500', 'text-blue-500', 'text-amber-500'];
    colors.forEach(c => {
      const sameColor = rack.filter(t => t.color === c).sort((a,b) => a.value - b.value);
      let currentPer: any[] = [];
      for (let i = 0; i < sameColor.length; i++) {
        if (currentPer.length === 0 || sameColor[i].value === currentPer[currentPer.length-1].value + 1) {
          currentPer.push(sameColor[i]);
        } else {
          if (currentPer.length >= 3) perler.push([...currentPer]);
          currentPer = [sameColor[i]];
        }
      }
      if (currentPer.length >= 3) perler.push([...currentPer]);
    });

    return perler;
  };

  const calculateOkeyScore = (sets: any[][]) => {
    return sets.flat().reduce((acc, curr) => acc + curr.value, 0);
  };

  const swapTiles = (idx1: number, idx2: number) => {
    const newRack = [...okeyRack];
    const temp = newRack[idx1];
    newRack[idx1] = newRack[idx2];
    newRack[idx2] = temp;
    setOkeyRack(newRack);
    setRecentlyDrawnTile(null);
  };

  const simulateOkeyAI = () => {
    if (okeyTurn === 0 || okeyStatus !== 'waiting' || gameType !== 'okey') return;
    
    setTimeout(() => {
      // AI draws
      setOkeyCenterCount(prev => prev - 1);
      
      // AI throws (randomly for now, but visible)
      const colors = ['text-neutral-900', 'text-red-500', 'text-blue-500', 'text-amber-500'];
      const thrownTile = { value: Math.floor(Math.random() * 13) + 1, color: colors[Math.floor(Math.random() * colors.length)] };
      
      setOkeyDiscards(prev => {
        const next = [...prev];
        next[okeyTurn] = [...next[okeyTurn], thrownTile];
        return next;
      });
      
      // Chance to open sets
      if (Math.random() > 0.8) {
        const dummySet = Array.from({ length: 3 }, () => ({
          value: Math.floor(Math.random() * 13) + 1,
          color: colors[Math.floor(Math.random() * colors.length)]
        }));
        setOkeyBotSets(prev => {
          const next = [...prev];
          next[okeyTurn - 1] = [...next[okeyTurn - 1], dummySet];
          return next;
        });
      }

      setOkeyTurn(prev => (prev + 1) % 4);
    }, 1500);
  };

  useEffect(() => {
    if (gameType === 'okey' && okeyTurn !== 0 && okeyStatus === 'waiting') {
      simulateOkeyAI();
    }
  }, [okeyTurn, okeyStatus, gameType]);

  useEffect(() => {
    let timer: any;
    if (gameType === 'okey' && okeyTurn === 0 && okeyTimeLeft > 0) {
      timer = setInterval(() => {
        setOkeyTimeLeft(prev => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [gameType, okeyTurn, okeyTimeLeft]);

  useEffect(() => {
    if (gameType === 'okey' && okeyTimeLeft === 0 && okeyTurn === 0) {
      if (okeyRack.length >= 22) {
        const newRack = [...okeyRack];
        const thrownTile = newRack.pop();
        setOkeyRack(newRack);
        setRecentlyDrawnTile(null);
        setOkeyDiscards(prev => {
          const next = [...prev];
          next[0] = [...next[0], thrownTile];
          return next;
        });
        setOkeyTurn(1);
        setOkeyTimeLeft(30);
      }
    }
  }, [okeyTimeLeft, okeyTurn, gameType, okeyRack]);

  // Batak Logic Helpers
  const getBatakCardValue = (card: any) => {
    const valMap: any = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14 };
    return valMap[card.value];
  };

  const simulateBatakAI = () => {
    if (batakTurn === 0 || batakTable.length >= 4) return;
    
    // Simple AI: Play random valid card
    const suits = ['♠', '♥', '♦', '♣'];
    const values = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
    const leadCard = batakTable[0];
    let aiCard;
    
    if (leadCard) {
      aiCard = { suit: leadCard.suit, value: values[Math.floor(Math.random() * values.length)] };
    } else {
      aiCard = { suit: suits[Math.floor(Math.random() * suits.length)], value: values[Math.floor(Math.random() * values.length)] };
    }
    
    setTimeout(() => {
      setBatakTable(prev => [...prev, { ...aiCard, player: batakTurn }]);
      setBatakTurn(prev => (prev + 1) % 4);
    }, 600);
  };

  useEffect(() => {
    if (batakTurn !== 0 && batakStatus === 'waiting' && batakTable.length < 4) {
      simulateBatakAI();
    } else if (batakTable.length === 4) {
      // Determine winner
      setTimeout(() => {
        const leadSuit = batakTable[0].suit;
        let winnerIdx = 0;
        let bestVal = -1;
        
        batakTable.forEach((c, i) => {
          let power = getBatakCardValue(c);
          if (c.suit === batakKoz) power += 100;
          else if (c.suit !== leadSuit) power = 0;
          
          if (power > bestVal) {
            bestVal = power;
            winnerIdx = i;
          }
        });
        
        const winner = batakTable[winnerIdx].player || 0;
        if (winner === 0) {
          setBatakScores(prev => ({ ...prev, user: prev.user + 1 }));
          confetti({ particleCount: 30, spread: 50, colors: ['#ffd700'] });
        }
        
        setBatakTable([]);
        setBatakTurn(winner);
      }, 2000);
    }
  }, [batakTurn, batakTable, batakStatus]);

  useEffect(() => {
    if (gameType === 'okey' && vocabulary.length > 0) {
      // Initialize Okey 101 Rack (21 tiles)
      const colors = ['text-neutral-900', 'text-red-500', 'text-blue-500', 'text-amber-500'];
      const rack = Array.from({ length: 21 }, (_, i) => ({
        id: Math.random().toString(36).substr(2, 9) + i,
        value: Math.floor(Math.random() * 13) + 1,
        color: colors[Math.floor(Math.random() * colors.length)]
      })).sort((a, b) => a.value - b.value);
      setOkeyRack(rack);
      setOkeyIndicator({
        value: Math.floor(Math.random() * 13) + 1,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
      setOkeyOpenedSets([]);
      setOkeyBotSets([[], [], []]);
      setOkeyDiscards([[], [], [], []]);
      setOkeyTurn(0);
      setOkeyCenterCount(101);
      setOkeyStatus('waiting');
    } else if (gameType === 'batak' && vocabulary.length > 0) {
      // Initialize Batak Hand (13 cards)
      const suits = ['♠', '♥', '♦', '♣'];
      const values = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
      const hand = Array.from({ length: 13 }, () => ({
        suit: suits[Math.floor(Math.random() * suits.length)],
        value: values[Math.floor(Math.random() * values.length)]
      }));
      setBatakHand(hand);
      setBatakStatus('waiting');
    } else if (gameType === 'matching' && vocabulary.length > 0) {
      const filtered = selectedCategory 
        ? vocabulary.filter(v => v.category === selectedCategory)
        : vocabulary;
      const en = [...filtered].sort(() => Math.random() - 0.5);
      const tr = [...filtered].sort(() => Math.random() - 0.5);
      setMatchingEn(en);
      setMatchingTr(tr);
      setMatchingMatches([]);
      setMatchingScore(0);
      setSelectedEn(null);
      setSelectedTr(null);
    } else if (gameType === 'quiz' && vocabulary.length > 0) {
      const filtered = selectedCategory 
        ? vocabulary.filter(v => v.category === selectedCategory)
        : vocabulary;
      setQuizIndex(0);
      setQuizScore(0);
      setQuizShowResult(false);
      setQuizSelectedAnswer(null);
      setQuizIsCorrect(null);
      
      const loadFilteredQuiz = (index: number) => {
        if (filtered.length === 0) return;
        const currentQ = filtered[index];
        const others = filtered.filter(v => v.id !== currentQ.id).sort(() => Math.random() - 0.5).slice(0, 3);
        const options = [{ text: currentQ.translation, isCorrect: true, id: currentQ.id }, ...others.map(o => ({ text: o.translation, isCorrect: false, id: o.id }))].sort(() => Math.random() - 0.5);
        setQuizOptions(options);
        setQuizSelectedAnswer(null);
        setQuizIsCorrect(null);
      };
      
      loadFilteredQuiz(0);
    } else if (gameType === 'lego' && vocabulary.length > 0) {
      const filtered = selectedCategory 
        ? vocabulary.filter(v => v.category === selectedCategory)
        : vocabulary;
      const initialLego = filtered.map(v => {
        const isSentence = v.word.includes(' ');
        const parts = isSentence ? v.word.split(' ') : v.word.split('');
        return {
          id: v.id,
          scrambled: [...parts].sort(() => Math.random() - 0.5),
          userWord: '',
          usedIndices: [],
          isSentence
        };
      });
      setShuffledVocab(initialLego);
      setCurrentCardIndex(0);
    }
  }, [gameType, vocabulary]);

  const loadQuizQuestion = (index: number) => {
    if (vocabulary.length === 0) return;
    const currentQ = vocabulary[index];
    
    // Generate 3 wrong options
    const others = vocabulary
      .filter(v => v.id !== currentQ.id)
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);
      
    const options = [
      { text: currentQ.translation, isCorrect: true, id: currentQ.id },
      ...others.map(o => ({ text: o.translation, isCorrect: false, id: o.id }))
    ].sort(() => Math.random() - 0.5);
    
    setQuizOptions(options);
    setQuizSelectedAnswer(null);
    setQuizIsCorrect(null);
  };

  const handleQuizAnswer = (option: any) => {
    if (quizSelectedAnswer) return;
    setQuizSelectedAnswer(option.text);
    setQuizIsCorrect(option.isCorrect);
    
    if (option.isCorrect) {
      setQuizScore(prev => prev + 10);
      
      // Celebration Logic
      const teamId = currentThemeId;
      let text = "Mükemmel!";
      
      switch(teamId) {
        case 'fb': text = "Şampiyon Fenerbahçe"; break;
        case 'gs': text = "Şampiyon Cimbom"; break;
        case 'bjk': text = "Şampiyon Beşiktaş"; break;
        case 'ts': text = "Şampiyon Trabzonspor"; break;
      }
      
      setCelebration({ text, visible: true });
      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 },
        colors: teamId === 'fb' ? ['#002d72', '#fedd00'] :
                teamId === 'gs' ? ['#cc0000', '#ffcc00'] :
                teamId === 'bjk' ? ['#000000', '#ffffff'] :
                teamId === 'ts' ? ['#7D0022', '#60A5FA'] :
                ['#26ccff', '#a25afd', '#ff5e7e', '#88ff5a', '#fcff42', '#ffa62d', '#ff36ff']
      });
      
      setTimeout(() => setCelebration(prev => ({ ...prev, visible: false })), 3000);
    } else {
      setCelebration({ text: "Şampiyon Cimbom", visible: true });
      setTimeout(() => setCelebration(prev => ({ ...prev, visible: false })), 3000);
    }
  };

  const getYoutubeId = (url: string) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
  };

  if (isPlayingTest) {
    return (
      <TestPlayer 
        questions={testQuestions} 
        onClose={() => { setIsPlayingTest(false); setSelectedTestId(null); }} 
        courseTitle={course.title}
        lessonTitle={currentLesson.title}
        testTitle={selectedTestId === 'all' ? 'Tüm Sorular' : (selectedTestId === 'orphaned' ? 'Genel Test' : tests.find(t => t.id === selectedTestId)?.title)}
        courseId={course.id}
        lessonId={currentLesson.id}
        testId={selectedTestId || undefined}
        userProfile={userProfile}
        onQuestionAdded={(newQ: Question) => {
          setQuestions(prev => {
            const newQuestions = [...prev, newQ];
            newQuestions.sort((a, b) => (a.order || 0) - (b.order || 0));
            localStorage.setItem(`cache_questions_${currentLesson.id}`, JSON.stringify(newQuestions));
            return newQuestions;
          });
        }}
      />
    );
  }

  const videoId = currentLesson.videoUrl ? getYoutubeId(currentLesson.videoUrl) : null;

  return (
    <>
      {/* Celebration Messaging */}
      <AnimatePresence>
        {celebration.visible && (
          <motion.div
            initial={{ opacity: 0, scale: 0.5, y: 50 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.5, y: -50 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[300] pointer-events-none w-full flex justify-center px-4"
          >
            <div className={`${theme.bg} text-white px-8 py-4 rounded-3xl shadow-2xl border-4 border-white/20 font-black text-lg md:text-2xl uppercase tracking-tighter text-center max-w-sm`}>
              {celebration.text}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-12 relative">
      <div className="sticky top-11 md:top-12 z-40 pb-4 bg-neutral-50/80 backdrop-blur-sm -mx-4 px-4 sm:mx-0 sm:px-0 flex items-center justify-between">
        <button 
          onClick={onBack}
          className={`flex items-center ${theme.bg} ${theme.textColor} px-6 py-3 rounded-2xl hover:brightness-110 transition-all font-black text-xs uppercase tracking-widest shadow-xl ${theme.shadow} active:scale-95 group`}
        >
          <ChevronLeft className="w-4 h-4 mr-2" />
          Konu Listesine Dön
        </button>

        <div className="flex items-center space-x-2">
          {lastSyncTime && (
            <span className="hidden md:block text-[9px] font-bold text-neutral-400 uppercase tracking-tighter">
              Son Güncelleme: {new Date(parseInt(lastSyncTime)).toLocaleString('tr-TR')}
            </span>
          )}
          {userProfile?.role === 'admin' && (
            <button 
              onClick={() => fetchContent(true)}
              disabled={loading}
              className="flex items-center bg-white border border-neutral-100 text-neutral-600 px-4 py-3 rounded-2xl hover:bg-neutral-50 transition-all font-black text-[10px] uppercase tracking-widest shadow-sm active:scale-95 group disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-2 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Güncelleniyor...' : 'Verileri Yenile'}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-8 space-y-10">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white p-10 md:p-16 rounded-[3rem] border border-neutral-100 shadow-sm overflow-hidden"
          >
            <div className="inline-flex items-center space-x-2 bg-blue-50 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest text-blue-600 mb-8">
              <BookOpen className="w-3 h-3" />
              <span>Konu Anlatımı</span>
            </div>
            <h1 className="text-4xl md:text-6xl font-black tracking-tighter mb-10 leading-none text-neutral-900 uppercase">{currentLesson.title}</h1>
            
            {currentLesson.imageUrl && (
              <div className="mb-12 rounded-[2.5rem] overflow-hidden shadow-2xl border-4 border-neutral-900">
                <img 
                  src={currentLesson.imageUrl} 
                  alt={currentLesson.title} 
                  className="w-full h-auto"
                  referrerPolicy="no-referrer"
                />
              </div>
            )}

            {videoId && (
              <div className="mb-12 rounded-3xl overflow-hidden shadow-2xl bg-black aspect-video border-4 border-neutral-900">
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
            )}

            {(videoId || isAdmin) && userProfile?.hasAiAccess && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="mb-12 p-8 bg-gradient-to-br from-indigo-50 to-blue-50 rounded-[2.5rem] border-2 border-indigo-100 shadow-inner relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-200/20 blur-3xl rounded-full -mr-16 -mt-16" />
                
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
                  <div className="flex items-center space-x-4">
                    <div className="w-12 h-12 bg-indigo-600 text-white rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-200">
                      <Sparkles className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-xl font-black text-indigo-900 uppercase tracking-tighter">AI İle Soru Üret</h3>
                      <p className="text-indigo-600/70 text-xs font-bold uppercase tracking-widest mt-0.5">Video içeriğinden otomatik test oluştur</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {isAdmin && (
                      <>
                        <div className="flex-1 sm:flex-none">
                          <input 
                            type="file" 
                            ref={fileInputRef}
                            onChange={handleFileChange}
                            accept=".pdf,.docx,.txt,image/*"
                            multiple
                            className="hidden"
                          />
                          <button 
                            onClick={() => {
                              setShowManualInput(false);
                              fileInputRef.current?.click();
                            }}
                            disabled={isExtracting || isGeneratingAI}
                            className="w-full flex items-center justify-center space-x-2 px-6 py-4 bg-white hover:bg-neutral-50 text-indigo-700 border-2 border-indigo-100 rounded-2xl font-black text-xs uppercase tracking-widest shadow-sm transition-all active:scale-95 disabled:opacity-50"
                            title="PDF, Word veya Görsel Yükle"
                          >
                            {isExtracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                            <span>Dosyadan Oku</span>
                          </button>
                        </div>
                        <div className="flex-1 sm:flex-none">
                          <button 
                            onClick={() => setShowManualInput(!showManualInput)}
                            disabled={isExtracting || isGeneratingAI}
                            className={`w-full flex items-center justify-center space-x-2 px-6 py-4 ${showManualInput ? 'bg-indigo-600 text-white' : 'bg-white text-indigo-700 border-2 border-indigo-100'} rounded-2xl font-black text-xs uppercase tracking-widest shadow-sm transition-all active:scale-95 disabled:opacity-50`}
                            title="Metni Buraya Yapıştır"
                          >
                            <Edit3 className="w-4 h-4" />
                            <span>Metin Yapıştır</span>
                          </button>
                        </div>
                      </>
                    )}

                    {!isGeneratingAI && !aiStatus && !showAiConfig && !showManualInput && (
                      <>
                        <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
                          <button 
                            onClick={() => fileInputRef.current?.click()}
                            className="flex-1 sm:flex-none border-2 border-indigo-100 bg-white text-indigo-600 px-8 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-50 active:scale-95 transition-all flex items-center justify-center space-x-2 shadow-sm"
                          >
                            <FileUp className="w-4 h-4" />
                            <span>Dosyadan Oku</span>
                          </button>

                          <button 
                            onClick={() => setShowManualInput(true)}
                            className="flex-1 sm:flex-none border-2 border-indigo-100 bg-white text-indigo-600 px-8 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-50 active:scale-95 transition-all flex items-center justify-center space-x-2 shadow-sm"
                          >
                            <Edit3 className="w-4 h-4" />
                            <span>Metin Yapıştır</span>
                          </button>

                          <button 
                            onClick={() => setShowAiConfig(true)}
                            className="flex-1 sm:flex-none bg-indigo-600 text-white px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl shadow-indigo-200 hover:brightness-110 active:scale-95 transition-all"
                          >
                            {videoId ? 'Video Analizi Yap' : 'AI Üretim Başlat'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                  {showManualInput && !isGeneratingAI && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="mt-6 space-y-4"
                    >
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                          <Book className="w-3 h-3 mr-1.5" /> Metin İçeriği
                        </label>
                        <textarea 
                          value={manualText}
                          onChange={(e) => setManualText(e.target.value)}
                          placeholder="Buraya soruların üretileceği metni yapıştırın..."
                          className="w-full h-40 bg-white border border-indigo-100 p-4 rounded-2xl font-medium text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm resize-none"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button 
                          onClick={() => setShowAiConfig(true)}
                          disabled={!manualText.trim()}
                          className="bg-indigo-600 text-white px-8 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-indigo-100 hover:bg-indigo-700 active:scale-95 transition-all disabled:opacity-50"
                        >
                          Yapılandır ve Başlat
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {showAiConfig && !isGeneratingAI && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-8 space-y-6 bg-white/50 p-6 rounded-3xl border border-white/50"
                  >
                    <div className="space-y-4">
                      {/* Generation Type Selection */}
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                          <Layers className="w-3 h-3 mr-1.5" /> Üretim Türü
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { id: 'test', name: 'Test/Soru', icon: HelpCircle },
                            { id: 'flash', name: 'Flashcard', icon: Layers },
                            { id: 'mnemonic', name: 'Şifreli Öğrenme', icon: Cpu }
                          ].map(t => (
                            <button
                              key={t.id}
                              onClick={() => setAiConfig(prev => ({
                                ...prev, 
                                genTypes: prev.genTypes.includes(t.id as any) 
                                  ? prev.genTypes.filter(g => g !== t.id)
                                  : [...prev.genTypes, t.id as any]
                              }))}
                              className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${
                                aiConfig.genTypes.includes(t.id as any)
                                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-md transform scale-105' 
                                  : 'border-indigo-100 bg-white text-indigo-400 hover:border-indigo-200'
                              }`}
                            >
                              <t.icon className={`w-5 h-5 mb-1 ${aiConfig.genTypes.includes(t.id as any) ? 'animate-pulse' : ''}`} />
                              <span className="text-[9px] font-black uppercase tracking-tighter">{t.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {aiConfig.genTypes.includes('test') && (
                        <div className="space-y-2">
                          <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                            <Edit3 className="w-3 h-3 mr-1.5" /> Test Başlığı (Opsiyonel)
                          </label>
                          <input 
                            type="text"
                            value={aiConfig.testTitle}
                            onChange={(e) => setAiConfig({...aiConfig, testTitle: e.target.value})}
                            placeholder="Boş bırakılırsa otomatik isimlendirilir..."
                            className="w-full bg-white border border-indigo-100 p-3 rounded-xl font-bold text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                          <HelpCircle className="w-3 h-3 mr-1.5" /> Soru/Kart Sayısı
                        </label>
                        <select 
                          value={aiConfig.count}
                          onChange={(e) => setAiConfig({...aiConfig, count: parseInt(e.target.value)})}
                          className="w-full bg-white border border-indigo-100 p-3 rounded-xl font-bold text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm"
                        >
                          {[5, 10, 15, 20, 30].map(v => <option key={v} value={v}>{v} Adet</option>)}
                        </select>
                      </div>

                      {aiConfig.genTypes.includes('test') && (
                        <>
                          <div className="space-y-2">
                            <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                              <ShieldCheck className="w-3 h-3 mr-1.5" /> Sınav Formatı
                            </label>
                            <select 
                              value={aiConfig.examType}
                              onChange={(e) => setAiConfig({...aiConfig, examType: e.target.value})}
                              className="w-full bg-white border border-indigo-100 p-3 rounded-xl font-bold text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm"
                            >
                              {EXAM_TYPES.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                              <Palette className="w-3 h-3 mr-1.5" /> Soru Tarzı
                            </label>
                            <select 
                              value={aiConfig.style}
                              onChange={(e) => setAiConfig({...aiConfig, style: e.target.value})}
                              className="w-full bg-white border border-indigo-100 p-3 rounded-xl font-bold text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm"
                            >
                              {QUESTION_STYLES.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                          </div>
                        </>
                      )}

                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                          <Cpu className="w-3 h-3 mr-1.5" /> AI Modeli
                        </label>
                        <select 
                          value={aiConfig.modelId}
                          onChange={(e) => setAiConfig({...aiConfig, modelId: e.target.value})}
                          className="w-full bg-white border border-indigo-100 p-3 rounded-xl font-bold text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm"
                        >
                          {UPLOADER_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end space-x-3 pt-4 border-t border-indigo-100">
                      <button 
                        onClick={() => {
                          setShowAiConfig(false);
                          setManualText("");
                          setShowManualInput(false);
                        }}
                        className="px-6 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest text-indigo-600 hover:bg-white/50 transition-all"
                      >
                        Vazgeç
                      </button>
                      <button 
                        onClick={() => {
                          handleGenerateAiQuestions(manualText.trim() || undefined);
                          setManualText("");
                          setShowManualInput(false);
                        }}
                        className="bg-indigo-600 text-white px-10 py-4 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-indigo-100 hover:bg-indigo-700 active:scale-95 transition-all"
                      >
                        Üretimi Başlat
                      </button>
                    </div>
                  </motion.div>
                )}

                {isGeneratingAI && (
                  <div className="mt-8 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <RefreshCw className="w-5 h-5 text-indigo-600 animate-spin" />
                        <span className="text-sm font-black text-indigo-900 uppercase tracking-tighter">
                          {aiStatus?.message || 'İşleniyor...'}
                        </span>
                      </div>
                      {aiProgress && (
                        <span className="text-[10px] font-black text-indigo-600">
                          {aiProgress.current} / {aiProgress.total} SORU
                        </span>
                      )}
                    </div>
                    <div className="h-3 bg-white rounded-full overflow-hidden border border-indigo-100">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: aiProgress ? `${(aiProgress.current / aiProgress.total) * 100}%` : '20%' }}
                        className="h-full bg-indigo-600"
                      />
                    </div>
                  </div>
                )}

                {aiStatus?.type === 'success' && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-8 p-4 bg-emerald-100 border border-emerald-200 rounded-2xl flex items-center space-x-3"
                  >
                    <CheckCircle className="w-5 h-5 text-emerald-600" />
                    <span className="text-xs font-bold text-emerald-800">{aiStatus.message}</span>
                  </motion.div>
                )}
                
                {aiStatus?.type === 'error' && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-8 p-4 bg-red-100 border border-red-200 rounded-2xl flex items-center justify-between"
                  >
                    <div className="flex items-center space-x-3">
                      <AlertCircle className="w-5 h-5 text-red-600" />
                      <span className="text-xs font-bold text-red-800">{aiStatus.message}</span>
                    </div>
                    <button onClick={() => setAiStatus(null)} className="text-red-600 hover:text-red-700">
                      <XCircle className="w-5 h-5" />
                    </button>
                  </motion.div>
                )}
              </motion.div>
            )}

            <div className="prose prose-neutral prose-lg max-w-none prose-headings:font-black prose-headings:tracking-tighter prose-p:leading-relaxed prose-p:text-neutral-600 prose-strong:text-neutral-900 text-justify hyphens-auto" style={{ textAlignLast: 'left' }}>
              <ReactMarkdown components={safeMarkdownComponents} rehypePlugins={[rehypeRaw]}>{currentLesson.content || (subLessons.length > 0 ? '' : 'Bu konu için henüz içerik eklenmemiş.')}</ReactMarkdown>
            </div>

            {subLessons.length > 0 && (
              <div className={`${currentLesson.content ? 'pt-10' : 'pt-4'} space-y-6`}>
                <div className="flex items-center space-x-3 mb-4">
                  <div className="h-px flex-1 bg-neutral-100" />
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-[0.3em]">
                    {currentLesson.content ? 'Alt Konular' : 'Bu Konunun İçeriği'}
                  </span>
                  <div className="h-px flex-1 bg-neutral-100" />
                </div>
                <div className="grid gap-4">
                  {subLessons.map((sub, idx) => (
                    <motion.button
                      key={sub.id}
                      whileHover={{ x: 10 }}
                      onClick={() => onSelectLesson(sub)}
                      className="flex items-center justify-between p-6 bg-neutral-50 hover:bg-white rounded-3xl border border-transparent hover:border-neutral-200 transition-all text-left group shadow-sm hover:shadow-xl hover:shadow-neutral-200/50"
                    >
                      <div className="flex items-center">
                        <div className={`w-10 h-10 bg-neutral-900 text-white rounded-xl flex items-center justify-center font-black text-xs mr-4 group-hover:${theme.bg} transition-colors`}>
                          {idx + 1}
                        </div>
                        <span className={`font-black text-sm uppercase tracking-tight text-neutral-900 group-hover:${theme.text} transition-colors`}>{sub.title}</span>
                      </div>
                      <ChevronRight className={`w-4 h-4 text-neutral-300 group-hover:${theme.text} transition-all`} />
                    </motion.button>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </div>

        <div className="lg:col-span-4 space-y-8 sticky top-24 h-fit">
          {/* Story Card */}
          <AnimatePresence>
            {currentLesson.storyContent && (
              <motion.div 
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                className="bg-purple-600 text-white p-10 rounded-[3rem] shadow-2xl shadow-purple-500/20 overflow-hidden border border-white/10 relative group"
              >
                <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 blur-3xl rounded-full -mr-16 -mt-16" />
                
                <div className="relative z-10">
                  <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mb-8 border border-white/20">
                    <BookOpen className="w-8 h-8 text-white" />
                  </div>
                  <h3 className="text-3xl font-black tracking-tighter mb-4 uppercase">Hikaye Atölyesi</h3>
                  <p className="text-purple-100 text-sm mb-10 leading-relaxed font-bold tracking-wide">
                    Bu konu için bir hikaye hazırlandı! Hikayeyi okuyarak öğrendiğin kelimeleri pekiştirebilirsin.
                  </p>
                  
                  <button 
                    onClick={() => setShowStory(true)}
                    className="w-full flex items-center justify-center space-x-4 bg-white text-purple-600 py-5 rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-neutral-100 transition-all shadow-xl active:scale-95 group"
                  >
                    <Play className="w-5 h-5 group-hover:scale-110 transition-transform fill-current" />
                    <span>Hikayeyi Başlat</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-neutral-950 text-white p-10 rounded-[3rem] shadow-2xl shadow-blue-500/10 overflow-hidden border border-white/5"
          >
            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-600/20 blur-3xl rounded-full -mr-16 -mt-16" />
            
            <div className="relative z-10">
              <div className="w-16 h-16 bg-white/10 rounded-2xl flex items-center justify-center mb-8 border border-white/10">
                <HelpCircle className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-3xl font-black tracking-tighter mb-4 uppercase">İnteraktif Testler</h3>
              <p className="text-neutral-400 text-sm mb-10 leading-relaxed font-bold tracking-wide">
                {systemTests.length > 0 ? (
                  <>Bu konuyla ilgili <span className="text-white">{systemTests.length}</span> adet test bulunuyor. Kendini test etmeye hazır mısın?</>
                ) : (
                  <>Bu konuyla ilgili testlere şu an ulaşılamıyor olabilir.</>
                )}
              </p>
              
              <div className="space-y-4">
                {/* Individual Tests */}
                
                <div className="flex items-center justify-between mb-4 px-2">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-400">MEVCUT TESTLER</h4>
                  <span className="text-[10px] font-black text-neutral-500">{systemTests.length + (questions.filter(q => !q.testId).length > 0 ? 1 : 0)} TEST</span>
                </div>

                {questions.length > 0 && (
                  <button 
                    onClick={() => {
                      setSelectedTestId('mixed_trial');
                      setIsPlayingTest(true);
                      confetti({
                        particleCount: 100,
                        spread: 70,
                        origin: { y: 0.6 },
                        colors: ['#3b82f6', '#22c55e', '#eab308']
                      });
                    }}
                    className="w-full flex items-center justify-between bg-gradient-to-r from-indigo-600 via-purple-600 to-blue-600 text-white p-5 rounded-2xl font-black text-sm uppercase tracking-widest transition-all group border border-white/10 shadow-xl active:scale-95 mb-2 h-16 relative overflow-hidden"
                  >
                    <div className="absolute top-0 right-0 w-24 h-24 bg-white/10 blur-xl rounded-full -mr-12 -mt-12" />
                    <div className="flex items-center space-x-4 relative z-10">
                      <div className="p-2 bg-white/20 rounded-xl backdrop-blur-md">
                        <RefreshCw className="w-4 h-4 text-white group-hover:rotate-180 transition-transform duration-700" />
                      </div>
                      <div className="text-left">
                        <span className="block text-xs uppercase">Karma Test</span>
                        <span className="text-[8px] opacity-70 font-bold tracking-widest uppercase">Soru havuzunu karıştır</span>
                      </div>
                    </div>
                    <div className="bg-white/20 px-2 py-0.5 rounded-lg text-[8px] font-black backdrop-blur-md uppercase">
                      OTOMATİK
                    </div>
                  </button>
                )}

                {(questions.some(q => !q.testId) || questions.some(q => q.testId && !tests.find(t => t.id === q.testId))) && (
                  <button 
                    onClick={() => {
                      setSelectedTestId('orphaned');
                      setIsPlayingTest(true);
                    }}
                    className="w-full flex items-center justify-between bg-amber-500 hover:bg-amber-600 text-white p-5 rounded-2xl font-black text-sm uppercase tracking-widest transition-all group border border-amber-400 shadow-md active:scale-95"
                  >
                    <div className="flex items-center space-x-4">
                      <AlertCircle className="w-4 h-4 group-hover:scale-110 transition-transform text-white" />
                      <div className="text-left">
                        <span className="block text-xs uppercase">Genel Test</span>
                        <span className="text-[8px] opacity-70 font-bold tracking-widest uppercase">Atanmamış sorular</span>
                      </div>
                    </div>
                    <span className="text-[10px] font-black bg-white/20 px-2 py-0.5 rounded-lg backdrop-blur-md">
                      {questions.filter(q => !q.testId || !tests.find(t => t.id === q.testId)).length}
                    </span>
                  </button>
                )}

                {systemTests.map((test) => (
                  <div key={test.id} className="relative group">
                    <div 
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedTestId(test.id);
                        setIsPlayingTest(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTestId(test.id);
                          setIsPlayingTest(true);
                        }
                      }}
                      className="w-full cursor-pointer flex items-center justify-between bg-white/5 hover:bg-blue-600 text-white p-5 rounded-2xl font-black text-sm uppercase tracking-widest transition-all group border border-white/10 hover:border-blue-500 active:scale-95"
                    >
                      <div className="flex items-center space-x-4">
                        <div className="p-2 bg-white/5 rounded-xl group-hover:bg-white/20 transition-all">
                          <Play className="w-4 h-4 fill-current group-hover:scale-110 transition-transform" />
                        </div>
                        <div className="text-left">
                          {renamingTestId === test.id ? (
                            <div className="flex items-center space-x-2" onClick={(e) => e.stopPropagation()}>
                              <input 
                                autoFocus
                                value={newTestTitle}
                                onChange={(e) => setNewTestTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleRenameTest(test.id);
                                  if (e.key === 'Escape') setRenamingTestId(null);
                                }}
                                className="bg-white/10 border border-white/20 rounded-md px-2 py-1 text-xs text-white focus:outline-none"
                              />
                            </div>
                          ) : (
                            <>
                              <span className="block text-xs uppercase">{test.title}</span>
                              <span className="text-[8px] opacity-40 font-bold uppercase tracking-widest">Etkileşimli Sınav</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center space-x-4">
                        <div className="text-right">
                          <span className="text-[10px] opacity-50 font-black uppercase">{questions.filter(q => q.testId === test.id).length} Soru</span>
                        </div>
                        
                        {isAdmin && (
                          <div className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                            {renamingTestId === test.id ? (
                              <>
                                <button 
                                  onClick={() => handleRenameTest(test.id)}
                                  className="p-1.5 hover:bg-emerald-500 rounded-lg transition-colors"
                                >
                                  <CheckCircle className="w-3.5 h-3.5" />
                                </button>
                                <button 
                                  onClick={() => setRenamingTestId(null)}
                                  className="p-1.5 hover:bg-red-500 rounded-lg transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button 
                                  onClick={() => {
                                    setRenamingTestId(test.id);
                                    setNewTestTitle(test.title);
                                  }}
                                  className="p-1.5 hover:bg-amber-500 rounded-lg transition-colors"
                                  title="Yeniden Adlandır"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button 
                                  onClick={() => handleDeleteTest(test.id, test.title)}
                                  className="p-1.5 hover:bg-red-600 rounded-lg transition-colors"
                                  title="Testi Sil"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              
              {systemTests.length === 0 && questions.filter(q => !q.testId).length === 0 && (
                <div className="mt-6 flex flex-col items-center justify-center space-y-2 text-neutral-600 font-black text-[10px] uppercase tracking-widest text-center">
                  <div className="flex items-center space-x-2">
                    <XCircle className="w-3 h-3" />
                    <span>Şu an aktif test bulunmuyor</span>
                  </div>
                </div>
              )}

              {/* Kendini Kendin Geliştir Atölyesi Reference (Simplified) */}
              {(personalTests.length > 0 || personalFlashcards.length > 0 || personalMnemonics.length > 0) && (
                <div className="mt-8 pt-6 border-t border-white/5">
                  <div className="bg-emerald-500/10 rounded-2xl p-4 border border-emerald-500/20 text-center">
                    <p className="text-[9px] font-black text-emerald-400 uppercase tracking-widest mb-2">Sana Özel İçeriklerin Var!</p>
                    <button 
                      onClick={() => {
                         const el = document.getElementById('personal-workshop');
                         el?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="text-[10px] font-black text-white hover:text-emerald-400 transition-colors uppercase flex items-center justify-center mx-auto"
                    >
                      Aşşağıya Göz At <ChevronRight className="w-3 h-3 ml-1" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>

          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-neutral-900 text-white p-10 rounded-[3rem] shadow-2xl shadow-emerald-500/10 overflow-hidden border border-white/5"
          >
            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-600/20 blur-3xl rounded-full -mr-16 -mt-16" />
            
            <div className="relative z-10">
              <div className="w-16 h-16 bg-white/10 rounded-2xl flex items-center justify-center mb-8 border border-white/10">
                <Brain className="w-8 h-8 text-emerald-400" />
              </div>
              <h3 className="text-3xl font-black tracking-tighter mb-4 uppercase">Kelime Atölyesi</h3>
              <p className="text-neutral-400 text-sm mb-10 leading-relaxed font-bold tracking-wide">
                {vocabulary.length > 0 ? (
                  <>Bu konuyla ilgili <span className="text-white">{vocabulary.length}</span> adet kelime kartı bulunuyor. Eğlenerek öğren!</>
                ) : (
                  <>Bu konuyla ilgili kelimelere şu an ulaşılamıyor olabilir.</>
                )}
              </p>
              
              <button 
                onClick={() => setShowGames(true)}
                disabled={vocabulary.length === 0}
                className="w-full flex items-center justify-center space-x-4 bg-emerald-600 text-white py-5 rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-emerald-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed group shadow-xl shadow-emerald-600/20 active:scale-95"
              >
                <Gamepad2 className="w-5 h-5 group-hover:scale-110 transition-transform" />
                <span>Oyunları Başlat</span>
              </button>

              {vocabulary.length === 0 && (
                <div className="mt-6 flex flex-col items-center justify-center space-y-2 text-red-400 font-black text-[10px] uppercase tracking-widest text-center">
                  <div className="flex items-center space-x-2">
                    <XCircle className="w-3 h-3" />
                    <span>Henüz kelime bulunmuyor</span>
                  </div>
                  <p className="opacity-70 font-bold normal-case text-[9px]">Kota dolduğunda kelimeler görünmeyebilir.</p>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      </div>

      {/* KENDİNİ KENDİN GELİŞTİR ATÖLYESİ - Dedicated Section (Full Width at Bottom) */}
      {(personalTests.length > 0 || personalFlashcards.length > 0 || personalMnemonics.length > 0 || isAdmin) && (
        <motion.div 
          id="personal-workshop"
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="bg-neutral-900 text-white rounded-[4rem] p-8 md:p-14 border border-white/10 overflow-hidden relative"
        >
          <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-emerald-500/5 blur-[150px] rounded-full -mr-60 -mt-60" />
          <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-indigo-500/5 blur-[150px] rounded-full -ml-60 -mb-60" />

          <div className="relative z-10">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-8 mb-16 px-4">
              <div className="flex items-center space-x-6">
                <div className="w-16 h-16 bg-gradient-to-br from-emerald-500/20 to-emerald-500/5 rounded-3xl flex items-center justify-center border border-emerald-500/20 shadow-2xl shadow-emerald-500/20">
                  <Sparkles className="w-9 h-9 text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-4xl md:text-5xl font-black uppercase tracking-tighter">Kendini Kendin Geliştir</h3>
                  <div className="flex items-center space-x-3 mt-2">
                    <span className="text-emerald-500 font-black text-[12px] uppercase tracking-[0.3em]">AI Laboratuvarı</span>
                    <div className="h-1 w-1 bg-neutral-600 rounded-full" />
                    <span className="text-neutral-500 font-bold text-[10px] uppercase tracking-widest">Sana Özel Çalışma Alanı</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center space-x-4">
                <div className="bg-white/5 px-6 py-3 rounded-2xl border border-white/10 backdrop-blur-md">
                   <span className="text-xs font-black text-neutral-400 uppercase tracking-widest block">TOPLAM İÇERİK</span>
                   <span className="text-xl font-black text-white">{personalTests.length + personalFlashcards.length + personalMnemonics.length} ÜRETİM</span>
                </div>
              </div>
            </div>

            <div className="mb-10 w-full">
              <div className="flex items-center justify-between p-8 bg-neutral-900 rounded-[3rem] border border-white/5 space-x-6">
                <div className="flex items-center space-x-6">
                  <div className="w-16 h-16 bg-neutral-800 rounded-3xl flex items-center justify-center border border-neutral-700">
                      <Sparkles className="w-8 h-8 text-indigo-400" />
                  </div>
                  <div>
                      <h2 className="text-2xl font-black tracking-tighter uppercase text-white">Kendini Kendin Geliştir Atölyesi</h2>
                      <p className="text-neutral-400 text-xs font-bold uppercase tracking-widest">Sana Özel Kart Sistemleri ve Kaynaksız AI Test Üretimi</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowQuickGenerate(!showQuickGenerate)}
                  className={`px-6 py-3 rounded-2xl font-black text-xs uppercase tracking-widest transition-all shadow-xl active:scale-95 border ${showQuickGenerate ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' : 'bg-white/5 text-white/90 border-white/10 hover:bg-white/10'}`}
                >
                  {showQuickGenerate ? 'Üretimi İptal Et' : 'AI İle Hızlı Soru Üret'}
                </button>
              </div>

              <AnimatePresence>
                {showQuickGenerate && (
                  <motion.div
                    initial={{ opacity: 0, height: 0, marginTop: 0 }}
                    animate={{ opacity: 1, height: 'auto', marginTop: 24 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="bg-neutral-800/50 border border-white/10 rounded-[2rem] p-8 space-y-6 backdrop-blur-sm">
                      <div className="flex items-center space-x-3 mb-2">
                        <div className="w-8 h-8 bg-amber-500/20 rounded-xl flex items-center justify-center">
                          <Bot className="w-4 h-4 text-amber-400" />
                        </div>
                        <h4 className="text-white font-black uppercase tracking-widest text-sm">Hızlı Soru Üretim Modülü</h4>
                      </div>
                      <p className="text-neutral-400 text-xs font-medium max-w-2xl leading-relaxed">
                        Bu özellik sayesinde herhangi bir kaynak/metin yüklemenize gerek kalmadan, yapay zeka seçtiğiniz alanda sıfırdan sizin için özel <b>Akademik/ÖSYM Formatında</b> sorular ve uzun okuma parçaları üretecektir. Öğrenmek için test çözün. (Tavsiye: Türkçe Paragraf, Sözel Mantık, Sayısal Mantık)
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-6 pt-4">
                        <div className="space-y-2">
                          <label className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest ml-2">Yapay Zeka Modeli</label>
                          <select 
                            value={quickGenModelId}
                            onChange={(e) => setQuickGenModelId(e.target.value)}
                            disabled={isQuickGenerating}
                            className="w-full bg-neutral-900 border border-white/10 text-white p-4 rounded-2xl focus:outline-none focus:border-amber-500 transition-colors font-bold text-xs"
                          >
                            {UPLOADER_MODELS.map(m => (
                              <option key={m.id} value={m.id}>{m.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest ml-2">Ders/Branş</label>
                          <input 
                            type="text"
                            value={quickGenSubject}
                            onChange={(e) => setQuickGenSubject(e.target.value)}
                            disabled={isQuickGenerating}
                            placeholder="Örn: Türkçe, Matematik..."
                            className="w-full bg-neutral-900 border border-white/10 text-white p-4 rounded-2xl focus:outline-none focus:border-amber-500 transition-colors font-bold text-xs"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest ml-2">Sınav Formatı</label>
                          <select 
                            value={quickGenExamType}
                            onChange={(e) => setQuickGenExamType(e.target.value)}
                            disabled={isQuickGenerating}
                            className="w-full bg-neutral-900 border border-white/10 text-white p-4 rounded-2xl focus:outline-none focus:border-amber-500 transition-colors font-bold text-xs"
                          >
                            {EXAM_TYPES.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest ml-2">Deneme Tipi</label>
                          <select 
                            value={quickGenTrialType}
                            onChange={(e) => setQuickGenTrialType(e.target.value)}
                            disabled={isQuickGenerating}
                            className="w-full bg-neutral-900 border border-white/10 text-white p-4 rounded-2xl focus:outline-none focus:border-amber-500 transition-colors font-bold text-xs"
                          >
                            {TRIAL_TYPES.filter(t => t.id !== 'STANDARD').map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest ml-2">Soru Sayısı: {quickGenQuestionCount}</label>
                          <input 
                            type="range" 
                            min="1" 
                            max="40" 
                            value={quickGenQuestionCount}
                            onChange={(e) => setQuickGenQuestionCount(parseInt(e.target.value))}
                            disabled={isQuickGenerating}
                            className="w-full h-2 bg-neutral-700 rounded-lg appearance-none cursor-pointer mt-4 accent-amber-500"
                          />
                        </div>
                      </div>

                      <div className="pt-4 flex justify-end">
                        <button
                          onClick={handleQuickGenerate}
                          disabled={isQuickGenerating}
                          className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-white font-black text-xs px-8 py-4 rounded-2xl uppercase tracking-[0.2em] transition-all shadow-xl shadow-amber-500/20 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-2"
                        >
                          {isQuickGenerating ? (
                            <>
                              <div className="w-4 h-4 rounded-full border-2 border-white/20 border-t-white animate-spin" />
                              <span>ÜRETİLİYOR...</span>
                            </>
                          ) : (
                            <>
                              <Bot className="w-4 h-4" />
                              <span>{quickGenQuestionCount} SORU ÜRET</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
              {/* Personal Tests */}
              <div className="bg-white/[0.02] border border-white/5 rounded-[3rem] p-8 space-y-6">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-indigo-500/10 rounded-xl flex items-center justify-center border border-indigo-500/20">
                      <HelpCircle className="w-5 h-5 text-indigo-400" />
                    </div>
                    <h4 className="text-[12px] font-black uppercase tracking-[0.2em] text-indigo-100">Özel Testlerim</h4>
                  </div>
                  <span className="text-[10px] font-black bg-indigo-500/20 text-indigo-400 px-2 py-0.5 rounded-lg">{personalTests.length}</span>
                </div>
                <div className="space-y-3 max-h-[350px] overflow-y-auto no-scrollbar pr-2">
                  {personalTests.length === 0 ? (
                    <div className="bg-white/[0.01] rounded-3xl p-8 border border-dashed border-white/5 text-center flex flex-col items-center justify-center space-y-3">
                      <div className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center">
                        <XCircle className="w-6 h-6 text-neutral-700" />
                      </div>
                      <p className="text-[10px] font-bold text-neutral-600 uppercase tracking-widest">Test bulunamadı</p>
                    </div>
                  ) : (
                    personalTests.map(test => (
                      <div key={test.id} className="group bg-white/5 hover:bg-white/10 border border-white/5 hover:border-indigo-500/30 rounded-2xl p-4 transition-all flex items-center justify-between">
                        <button onClick={() => handleStartTest(test.id)} className="flex-1 text-left min-w-0 pr-4">
                          {renamingTestId === test.id ? (
                              <input
                                type="text"
                                value={newTestTitle}
                                onChange={(e) => setNewTestTitle(e.target.value)}
                                className="bg-neutral-800 text-white px-2 py-1 rounded border border-emerald-500 text-[10px] font-bold uppercase w-full focus:outline-none"
                                autoFocus
                                onClick={(e) => e.stopPropagation()}
                              />
                            ) : (
                              <span className="block text-[11px] font-black uppercase truncate text-white/90 group-hover:text-white transition-colors">{test.title}</span>
                            )}
                        </button>
                        <div className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          {renamingTestId === test.id ? (
                            <button onClick={() => handleRenameTest(test.id)} className="p-1 px-2 bg-emerald-600 text-[9px] font-black rounded-lg">TAMAM</button>
                          ) : (
                            <>
                              <button onClick={() => { setRenamingTestId(test.id); setNewTestTitle(test.title); }} className="p-1.5 hover:bg-amber-500/20 text-amber-400 rounded-lg transition-colors"><Edit3 className="w-3.5 h-3.5" /></button>
                              <button onClick={() => handleDeleteTest(test.id, test.title)} className="p-1.5 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Personal Flashcards */}
              <div className="bg-white/[0.02] border border-white/5 rounded-[3rem] p-8 space-y-6">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center border border-blue-500/20">
                      <Layers className="w-5 h-5 text-blue-400" />
                    </div>
                    <h4 className="text-[12px] font-black uppercase tracking-[0.2em] text-blue-100">Ders Kartlarım</h4>
                  </div>
                  <span className="text-[10px] font-black bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-lg">{personalFlashcards.length}</span>
                </div>
                <div className="space-y-4 max-h-[350px] overflow-y-auto no-scrollbar pr-2">
                  {personalFlashcards.length === 0 ? (
                    <div className="bg-white/[0.01] rounded-3xl p-8 border border-dashed border-white/5 text-center flex flex-col items-center justify-center space-y-3">
                      <div className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center">
                        <XCircle className="w-6 h-6 text-neutral-700" />
                      </div>
                      <p className="text-[10px] font-bold text-neutral-600 uppercase tracking-widest">Kart bulunamadı</p>
                    </div>
                  ) : (
                    <div className="contents">
                      <div className="space-y-4">
                        {groupedFlashcards.map((group, groupIdx) => (
                          <div key={group.key} className="bg-white/5 border border-white/10 rounded-2xl p-4">
                            <div className="flex items-center justify-between mb-3 group/header">
                              <div className="flex-1 min-w-0 pr-2">
                                {renamingFlashcardDeckKey === group.key ? (
                                  <input
                                    type="text"
                                    value={newFlashcardDeckTitle}
                                    onChange={(e) => setNewFlashcardDeckTitle(e.target.value)}
                                    className="bg-neutral-800 text-white px-2 py-1 rounded border border-indigo-500 text-[10px] font-bold uppercase w-full focus:outline-none"
                                    autoFocus
                                  />
                                ) : (
                                  <span className="block text-[11px] font-black uppercase tracking-widest text-white/90 truncate">{group.displayName}</span>
                                )}
                              </div>
                              <div className="flex items-center space-x-2">
                                <span className="text-[10px] font-black text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-md">{group.items.length} Kart</span>
                                <div className="flex items-center space-x-1 opacity-0 group-hover/header:opacity-100 transition-opacity">
                                  {renamingFlashcardDeckKey === group.key ? (
                                    <button onClick={() => handleRenameFlashcardDeck(group.key, group.items)} className="p-1 bg-emerald-600 text-[8px] font-black rounded text-white">OK</button>
                                  ) : (
                                    <>
                                      <button onClick={(e) => { e.stopPropagation(); setRenamingFlashcardDeckKey(group.key); setNewFlashcardDeckTitle(group.displayName); }} className="p-1 hover:bg-amber-500/20 text-amber-400 rounded transition-colors"><Edit3 className="w-3.5 h-3.5" /></button>
                                      <button onClick={(e) => { e.stopPropagation(); handleDeleteFlashcardDeck(group.key, group.displayName, group.items); }} className="p-1 hover:bg-red-500/20 text-red-500 rounded transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <button 
                              onClick={() => {
                                const wCards = group.items.map(c => ({ id: c.id, title: '(Soru Kartı)', front: c.front || (c as any).question || (c as any).Soru || (c as any).title || '', back: c.back || (c as any).explanation || (c as any).description || (c as any).Cevap || '', type: 'flashcard' as const }));
                                setWorkshopCards(wCards);
                                setWorkshopStartIndex(0);
                                setShowSelfImprovementWorkshop(true);
                              }}
                              className="w-full bg-indigo-600 text-white py-3 rounded-xl font-black text-[11px] uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-md active:scale-95 flex items-center justify-center space-x-2"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>Bu Seti Çalış</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Personal Mnemonics */}
              <div className="bg-white/[0.02] border border-white/5 rounded-[3rem] p-8 space-y-6">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-amber-500/10 rounded-xl flex items-center justify-center border border-amber-500/20">
                      <BrainCircuit className="w-5 h-5 text-amber-400" />
                    </div>
                    <h4 className="text-[12px] font-black uppercase tracking-[0.2em] text-amber-100">Şifreli Kartlarım</h4>
                  </div>
                  <span className="text-[10px] font-black bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded-lg">{personalMnemonics.length}</span>
                </div>
                <div className="space-y-4 max-h-[350px] overflow-y-auto no-scrollbar pr-2">
                  {personalMnemonics.length === 0 ? (
                    <div className="bg-white/[0.01] rounded-3xl p-8 border border-dashed border-white/5 text-center flex flex-col items-center justify-center space-y-3">
                      <div className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center">
                        <XCircle className="w-6 h-6 text-neutral-700" />
                      </div>
                      <p className="text-[10px] font-bold text-neutral-600 uppercase tracking-widest">Şifre bulunamadı</p>
                    </div>
                  ) : (
                    <div className="contents">
                      <div className="space-y-4">
                        {groupedMnemonics.map((group) => (
                          <div key={group.key} className="bg-white/5 border border-white/10 rounded-2xl p-4">
                            <div className="flex items-center justify-between mb-3 group/header">
                              <div className="flex-1 min-w-0 pr-2">
                                {renamingMnemonicDeckKey === group.key ? (
                                  <input
                                    type="text"
                                    value={newMnemonicDeckTitle}
                                    onChange={(e) => setNewMnemonicDeckTitle(e.target.value)}
                                    className="bg-neutral-800 text-white px-2 py-1 rounded border border-amber-500 text-[10px] font-bold uppercase w-full focus:outline-none"
                                    autoFocus
                                  />
                                ) : (
                                  <span className="block text-[11px] font-black uppercase tracking-widest text-white/90 truncate">{group.displayName}</span>
                                )}
                              </div>
                              <div className="flex items-center space-x-2">
                                <span className="text-[10px] font-black text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md">{group.items.length} Şifre</span>
                                <div className="flex items-center space-x-1 opacity-0 group-hover/header:opacity-100 transition-opacity">
                                  {renamingMnemonicDeckKey === group.key ? (
                                    <button onClick={() => handleRenameMnemonicDeck(group.key, group.items)} className="p-1 bg-emerald-600 text-[8px] font-black rounded text-white">OK</button>
                                  ) : (
                                    <>
                                      <button onClick={(e) => { e.stopPropagation(); setRenamingMnemonicDeckKey(group.key); setNewMnemonicDeckTitle(group.displayName); }} className="p-1 hover:bg-amber-500/20 text-amber-400 rounded transition-colors"><Edit3 className="w-3.5 h-3.5" /></button>
                                      <button onClick={(e) => { e.stopPropagation(); handleDeleteMnemonicDeck(group.key, group.displayName, group.items); }} className="p-1 hover:bg-red-500/20 text-red-500 rounded transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <button 
                              onClick={() => {
                                const wCards = group.items.map(m => ({ id: m.id, title: m.title || 'Şifreli Kod', front: m.code || m.term || 'Anahtar', back: m.description || m.back || m.front || '', type: 'encrypted' as const }));
                                setWorkshopCards(wCards);
                                setWorkshopStartIndex(0);
                                setShowSelfImprovementWorkshop(true);
                              }}
                              className="w-full bg-amber-600 text-white py-3 rounded-xl font-black text-[11px] uppercase tracking-widest hover:bg-amber-700 transition-all shadow-md active:scale-95 flex items-center justify-center space-x-2"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>Bu Seti Çalış</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      )}

        {/* Story Modal */}
      <AnimatePresence>
        {showStory && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-white overflow-hidden">
            <motion.div 
              initial={{ opacity: 0, scale: 1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1 }}
              className="w-full h-full flex flex-col"
            >
              <div className="h-full overflow-y-auto relative no-scrollbar flex flex-col bg-neutral-50">
                {/* Story Header */}
                <div className={`sticky top-0 z-50 transition-all duration-300 bg-purple-600 text-white p-4 h-16 md:h-20 flex items-center shadow-lg border-b border-white/10`}>
                  <button 
                    onClick={() => setShowStory(false)}
                    className="bg-white/10 hover:bg-white/20 text-white p-2 rounded-xl transition-all flex items-center space-x-1 shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                    <span className="hidden sm:inline font-black text-xs uppercase tracking-tighter">KAPAT</span>
                  </button>

                  <div className="flex-1 flex flex-col items-center text-center px-2 min-w-0">
                    <h2 className="text-[12px] md:text-[20px] font-black tracking-tight leading-none uppercase truncate w-full">
                       {currentLesson.storyTitle?.replace(/[#*]/g, '') || 'HİKAYE ATÖLYESİ'}
                    </h2>
                  </div>

                  <div className="flex items-center space-x-1.5 md:space-x-3 shrink-0">
                    {/* Speech Rate Selector */}
                    <div className="flex items-center bg-white/10 rounded-xl px-1 py-0.5 md:px-2 md:py-1 space-x-1 border border-white/10">
                       <Clock className="w-3 h-3 text-purple-200 hidden xs:block" />
                       <select 
                        value={speechRate}
                        onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                        className="bg-transparent text-[8px] md:text-[10px] font-black uppercase text-white focus:outline-none cursor-pointer p-0.5"
                      >
                        <option value="0.5" className="text-neutral-900">0.5x</option>
                        <option value="0.75" className="text-neutral-900">0.75x</option>
                        <option value="1" className="text-neutral-900">1.0x</option>
                        <option value="1.25" className="text-neutral-900">1.25x</option>
                        <option value="1.5" className="text-neutral-900">1.5x</option>
                        <option value="1.75" className="text-neutral-900">1.75x</option>
                        <option value="2" className="text-neutral-900">2.0x</option>
                      </select>
                    </div>

                    {/* Story Language Target Selector */}
                    <div className="flex items-center bg-white/10 rounded-xl px-1 py-0.5 md:px-2 md:py-1 space-x-0.5 md:space-x-1 border border-white/10 group/btn">
                      <select 
                        value={storyTargetLang}
                        onChange={(e) => {
                          const newLang = e.target.value;
                          setStoryTargetLang(newLang);
                          translateStory(newLang, true);
                        }}
                        className="bg-transparent text-[8px] md:text-[10px] font-black uppercase text-white focus:outline-none cursor-pointer p-0.5"
                      >
                        <option value="tr" className="text-neutral-900 font-sans">TR</option>
                        <option value="en" className="text-neutral-900 font-sans">EN</option>
                        <option value="de" className="text-neutral-900 font-sans">DE</option>
                        <option value="fr" className="text-neutral-900 font-sans">FR</option>
                        <option value="es" className="text-neutral-900 font-sans">ES</option>
                      </select>
                      <button 
                        onClick={() => translateStory(storyTargetLang)}
                        disabled={isTranslatingStory}
                        className={`p-1 md:p-2 rounded-lg transition-all flex items-center space-x-1 ${isStoryModeTranslated ? 'bg-white/30 text-white' : 'hover:bg-white/10'}`}
                        title={isStoryModeTranslated ? "Orijinale Dön" : "Tümünü Çevir"}
                      >
                        {isTranslatingStory ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />}
                        <span className="hidden md:inline text-[9px] font-black uppercase tracking-tighter text-white transition-colors">
                          {isTranslatingStory ? 'Çevriliyor...' : isStoryModeTranslated ? 'Orijinal Metin' : 'Tümünü Çevir'}
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center space-x-1 md:space-x-2">
                       <button 
                        onClick={() => {
                          if (isStoryModeTranslated) {
                            // Reconstruct the translated story for full reading
                            const blocks = (currentLesson.storyContent || '').split(/\n+/);
                            let gIdx = 0;
                            const fullTranslatedText = blocks.map((block, bIdx) => {
                              const trimmed = block.trim();
                              if (!trimmed) return '';
                              if (trimmed.startsWith('#')) {
                                return (translatedHeadings[storyTargetLang] && translatedHeadings[storyTargetLang][bIdx]) || trimmed.replace(/^#+\s*/, '');
                              }
                              const sentences = trimmed.split(/(?<=[.!?])\s+/);
                              return sentences.map(() => {
                                const idx = gIdx++;
                                const staticT = (currentLesson.storyTranslation || '').split(/(?<=[.!?])\s+/)[idx] || '';
                                const dynT = (storyTranslationData[storyTargetLang] && storyTranslationData[storyTargetLang][idx]) || '';
                                return dynT || staticT;
                              }).join(' ');
                            }).join('\n\n');
                            playSpeech(fullTranslatedText, storyTargetLang);
                          } else {
                            playSpeech(currentLesson.storyContent || '', storyOriginalLang);
                          }
                        }}
                        disabled={isTranslatingStory}
                        className={`p-2 md:p-3 rounded-full transition-all active:scale-95 disabled:opacity-50 ${isPlayingSpeech ? 'bg-purple-500 text-white shadow-lg' : 'bg-white/10 hover:bg-white/20 text-white'}`}
                        title={isStoryModeTranslated ? `${storyTargetLang.toUpperCase()} Oku` : "İngilizce Oku"}
                      >
                        <Volume2 className={`w-4 h-4 md:w-5 md:h-5 ${isPlayingSpeech ? 'animate-pulse' : ''}`} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Story Content */}
                <div className="max-w-4xl mx-auto py-12 px-6 md:px-0 flex-grow">
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-white p-10 md:p-16 rounded-[3rem] shadow-xl border border-neutral-100 relative group overflow-hidden"
                  >
                    <div className="flex items-center justify-between mb-8 pb-4 border-b border-neutral-100">
                       <div className="flex flex-col space-y-1">
                         <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest flex items-center">
                           <Info className="w-3 h-3 mr-2" />
                           Cümlelere tıklayarak çeviriyi görebilirsin
                         </span>
                         <span className="text-[10px] font-black text-purple-600 uppercase tracking-widest flex items-center">
                           <Sparkles className="w-3 h-3 mr-2" />
                           Kelimeleri seç ve kelime kartıyla kelime atolyesine gönder
                         </span>
                         <span className="text-[8px] font-black text-emerald-500 uppercase tracking-widest flex items-center bg-emerald-50 self-start px-2 py-0.5 rounded-full border border-emerald-100 mt-1">
                           <ShieldCheck className="w-2.5 h-2.5 mr-1" />
                           Kota Koruyucu Mod Aktif (Cihaz İçi Hafıza)
                         </span>
                       </div>
                       <div className="flex space-x-2">
                         <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
                         <span className="w-2 h-2 rounded-full bg-purple-300" />
                         <span className="w-2 h-2 rounded-full bg-purple-100" />
                       </div>
                    </div>

                    <div 
                      className="prose prose-neutral prose-xl max-w-none text-neutral-800 font-medium leading-relaxed select-text"
                      onMouseUp={handleContainerMouseUp}
                      onTouchEnd={handleContainerMouseUp}
                    >
                      {(() => {
                        const content = currentLesson.storyContent || '';
                        const blocks = content.split(/\n+/);
                        let sentenceGlobalIdx = 0;
                        
                        return blocks.map((block, bIdx) => {
                          const trimmedBlock = block.trim();
                          if (!trimmedBlock) return null;
                          
                          const isHeading = trimmedBlock.startsWith('#');
                          
                          if (isHeading) {
                            const originalHeading = trimmedBlock.replace(/^#+\s*/, '').replace(/[*_]/g, '');
                            const displayHeading = (isStoryModeTranslated && translatedHeadings[storyTargetLang] && translatedHeadings[storyTargetLang][bIdx]) 
                              ? translatedHeadings[storyTargetLang][bIdx] 
                              : originalHeading;
                            const level = (trimmedBlock.match(/^#+/) || ['#'])[0].length;
                            
                            return (
                              <h3 
                                key={`h-${bIdx}`} 
                                className={`font-black text-neutral-900 mt-10 mb-6 uppercase tracking-tighter border-l-4 border-purple-600 pl-4 ${
                                  level === 1 ? 'text-3xl md:text-4xl' : level === 2 ? 'text-2xl md:text-3xl' : 'text-xl md:text-2xl'
                                }`}
                              >
                                {displayHeading}
                              </h3>
                            );
                          }

                          const sentences = trimmedBlock.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);
                          
                          if (sentences.length === 0) return null;

                          return (
                            <p key={`p-${bIdx}`} className="mb-8 block text-justify hyphens-auto story-paragraph" style={{ textAlignLast: 'left' }}>
                              {sentences.map((sentence) => {
                                const currentIdx = sentenceGlobalIdx++;
                                const translationSentences = (currentLesson.storyTranslation || '').split(/(?<=[.!?])\s+/);
                                const staticTranslation = translationSentences[currentIdx] || '';
                                const dynamicTranslation = (storyTranslationData[storyTargetLang] && storyTranslationData[storyTargetLang][currentIdx]) || '';
                                const translation = dynamicTranslation || staticTranslation;
                                
                                const isExpanded = expandedSentences.has(currentIdx);
                                const cleanSentence = sentence.replace(/[#*]/g, '').trim();

                                const mainText = (isStoryModeTranslated && translation) ? translation : cleanSentence;
                                const subText = (isStoryModeTranslated && translation) ? cleanSentence : translation;

                                return (
                                  <span 
                                    key={currentIdx} 
                                    className={`inline transition-all duration-300 rounded-lg cursor-pointer ${isExpanded ? 'bg-purple-100/50 text-purple-900 font-bold px-[2px]' : 'hover:bg-neutral-50 px-[2px] mx-[1px]'}`}
                                    onClick={() => toggleSentence(currentIdx)}
                                  >
                                    <span className="relative group/sentence inline">
                                        <span 
                                          className="relative break-words"
                                          dangerouslySetInnerHTML={{ __html: formatExamText(mainText) }}
                                        />
                                        <span className="inline-flex space-x-0.5 ml-1 opacity-0 group-hover/sentence:opacity-100 transition-all align-middle select-none">
                                          <button 
                                            onClick={(e) => { e.stopPropagation(); playSpeech(isStoryModeTranslated ? mainText : sentence, isStoryModeTranslated ? storyTargetLang : storyOriginalLang); }}
                                            className="p-1 text-purple-400 hover:text-purple-600 transition-all pointer-events-auto"
                                          >
                                            <Volume2 className="w-3 h-3" />
                                          </button>
                                          <button 
                                            onClick={(e) => { e.stopPropagation(); translateSentenceByIdx(currentIdx, sentence, storyTargetLang); }}
                                            className="p-1 text-purple-300 hover:text-purple-500 transition-all"
                                            title="Cümleyi Çevir"
                                          >
                                            <Languages className="w-3 h-3" />
                                          </button>
                                        </span>
                                        
                                        <AnimatePresence>
                                          {isExpanded && subText && (
                                            <motion.div 
                                              initial={{ height: 0, opacity: 0 }}
                                              animate={{ height: 'auto', opacity: 1 }}
                                              exit={{ height: 0, opacity: 0 }}
                                              className="block w-full overflow-hidden"
                                            >
                                              <span 
                                                className={`block text-sm md:text-base font-bold my-4 py-3 px-5 rounded-2xl border-l-4 shadow-sm italic text-left ${
                                                  isStoryModeTranslated 
                                                    ? 'text-neutral-600 bg-neutral-50 border-neutral-300' 
                                                    : 'text-purple-600 bg-purple-50/50 border-purple-400'
                                                }`}
                                                dangerouslySetInnerHTML={{ __html: formatExamText(subText.replace(/[#*]/g, '')) }}
                                              />
                                            </motion.div>
                                          )}
                                        </AnimatePresence>
                                    </span>
                                  </span>
                                );
                              })}
                            </p>
                          );
                        });
                      })()}
                    </div>

                    <div className="mt-12 flex justify-center">
                        <span className="text-[10px] font-black text-neutral-300 uppercase tracking-widest border border-neutral-100 px-4 py-2 rounded-full">
                          Hikaye Modu • {currentLesson.storyTitle || 'Ders Hikayesi'}
                        </span>
                    </div>
                  </motion.div>
                </div>

                {/* Selection Popup */}
                <AnimatePresence>
                  {showSelectionPopup && (
                    <>
                      {/* Global Backdrop */}
                      <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setShowSelectionPopup(false)}
                        className="fixed inset-0 bg-neutral-900/60 backdrop-blur-md z-[2999]"
                      />

                      {/* Centered Modal Wrapper */}
                      <div className="fixed inset-0 flex items-end md:items-center justify-center z-[3000] md:p-4 pointer-events-none">
                        <motion.div
                          initial={{ opacity: 0, scale: 0.9, y: 100 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.9, y: 100 }}
                          className="w-full h-[95vh] md:h-auto md:max-w-xl pointer-events-auto"
                        >
                            <div className="bg-white w-full h-full md:rounded-[2.5rem] rounded-t-[3rem] shadow-[0_40px_80px_-15px_rgba(0,0,0,0.4)] border border-purple-100 p-6 md:p-10 ring-1 ring-black/5 relative overflow-hidden flex flex-col">
                              {/* Inner Accent */}
                              <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-purple-500 via-pink-500 to-purple-600 shrink-0" />
                              
                              <div className="overflow-y-auto no-scrollbar pt-2 flex-1">
                                {/* Dictionary Header */}
                                <div className="flex items-center justify-between mb-8 pb-4 border-b border-purple-50 sticky top-0 bg-white z-30">
                                  <div className="flex items-center space-x-3">
                                    <div className="bg-purple-600 p-2.5 rounded-xl shadow-lg shadow-purple-200">
                                      <Languages className="w-5 h-5 text-white" />
                                    </div>
                                    <div className="flex flex-col">
                                      <span className="text-[10px] font-black uppercase tracking-[0.3em] text-neutral-400 font-sans leading-none mb-1">PROFESYONEL ANALİZ</span>
                                      <span className="text-[14px] font-black uppercase text-purple-600 font-sans leading-none">AKILLI SÖZLÜK</span>
                                    </div>
                                  </div>
                                  <button 
                                    onClick={() => setShowSelectionPopup(false)}
                                    className="p-3 bg-neutral-100 hover:bg-neutral-200 rounded-2xl transition-all group flex items-center space-x-2"
                                  >
                                    <span className="hidden xs:inline text-[10px] font-black text-neutral-500 uppercase tracking-tighter">KAPAT</span>
                                    <XCircle className="w-5 h-5 text-neutral-400 group-hover:text-neutral-600" />
                                  </button>
                                </div>

                              <div className="space-y-8 flex-1 flex flex-col pt-4">
                                <div className="text-center shrink-0">
                                  <div className="flex items-center justify-center space-x-6 mb-8">
                                     <div className="flex flex-col items-center">
                                        <span className="text-[10px] font-black text-neutral-300 mb-2 uppercase tracking-[0.2em]">KAYNAK</span>
                                        <button 
                                          onClick={() => playSpeech(selectedText, detectedLang === 'auto' ? 'en' : detectedLang)}
                                          className="text-[12px] font-black uppercase text-purple-700 bg-purple-100/50 px-4 py-2 rounded-xl border border-purple-200 shadow-sm min-w-[55px] transition-all text-center flex items-center space-x-2 hover:bg-purple-200 active:scale-95"
                                        >
                                          <span>{detectedLang === 'auto' ? '...' : detectedLang}</span>
                                          <Volume2 className="w-3.5 h-3.5" />
                                        </button>
                                     </div>
                                     <div className="flex flex-col items-center justify-center pt-5">
                                       <div className="flex space-x-1.5">
                                         <div className="w-1.5 h-1.5 rounded-full bg-neutral-100" />
                                         <div className="w-2.5 h-2.5 rounded-full bg-purple-500 animate-pulse" />
                                         <div className="w-1.5 h-1.5 rounded-full bg-neutral-100" />
                                       </div>
                                     </div>
                                     <div className="flex flex-col items-center">
                                        <span className="text-[10px] font-black text-neutral-300 mb-2 uppercase tracking-[0.2em]">HEDEF</span>
                                        <button 
                                          onClick={() => playSpeech(selectionTranslation, targetLang)}
                                          className="text-[12px] font-black uppercase text-purple-700 bg-purple-100/50 px-4 py-2 rounded-xl border border-purple-200 shadow-sm min-w-[55px] text-center flex items-center space-x-2 hover:bg-purple-200 active:scale-95"
                                        >
                                          <span>{targetLang}</span>
                                          <Volume2 className="w-3.5 h-3.5" />
                                        </button>
                                     </div>
                                  </div>
                                  <div className="relative inline-block w-full">
                                    <p className={`${selectedText.length > 80 ? 'text-lg' : selectedText.length > 40 ? 'text-xl' : 'text-3xl'} font-black text-purple-900 leading-[1.3] tracking-tighter break-words px-4 pb-4`}>
                                      "{selectedText}"
                                    </p>
                                    <div className="w-20 h-1.5 bg-purple-100 rounded-full opacity-50 mx-auto mt-2" />
                                  </div>
                                </div>
                                
                                <div className="flex-1 flex flex-col justify-center min-h-[180px] py-4">
                                  <div className="bg-neutral-50/70 p-6 md:p-10 rounded-[4rem] border border-neutral-100/50 flex flex-col items-stretch relative group/input shadow-inner">
                                    <span className="text-[11px] font-black uppercase tracking-[0.4em] text-neutral-400 block mb-8 text-center font-sans">ANLAM KARŞILIĞI</span>
                                    {isTranslating ? (
                                      <div className="flex flex-col items-center justify-center py-14 space-y-5">
                                        <RefreshCw className="w-12 h-12 text-purple-500 animate-spin" />
                                        <span className="text-xs font-black text-purple-400 uppercase tracking-[0.3em] animate-pulse font-sans">SÜPER ZEKA ANALİZ EDİYOR...</span>
                                      </div>
                                    ) : (
                                      <div className="relative flex flex-col">
                                        <textarea 
                                          rows={Math.min(8, Math.max(4, selectionTranslation.split('\n').length + (selectionTranslation.length > 60 ? 3 : 2)))}
                                          style={{ minHeight: '160px' }}
                                          value={selectionTranslation}
                                          onChange={(e) => setSelectionTranslation(e.target.value)}
                                          placeholder="Elle giriş yap veya düzelt..."
                                          className={`w-full bg-white border-2 border-purple-100/50 rounded-[3rem] px-10 py-8 pr-16 ${selectionTranslation.length > 120 ? 'text-sm' : selectionTranslation.length > 60 ? 'text-lg' : 'text-2xl'} font-black text-purple-600 focus:outline-none focus:border-purple-500 focus:ring-8 focus:ring-purple-500/10 transition-all text-center shadow-2xl placeholder:text-neutral-200 placeholder:italic placeholder:font-medium resize-none overflow-y-auto no-scrollbar font-sans leading-relaxed`}
                                        />
                                        <button 
                                          onClick={() => translateSelection()}
                                          className="absolute right-6 top-8 p-5 bg-purple-50 text-purple-400 hover:text-purple-600 hover:bg-purple-100 rounded-[1.5rem] transition-all shadow-md active:scale-90 z-20"
                                          title="Yeniden Çevir"
                                        >
                                          <RefreshCw className="w-7 h-7" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-col gap-5 pt-4 shrink-0 pb-6">
                                  <button 
                                    onClick={() => addSelectionToVocab('personal')}
                                    disabled={!selectionTranslation || isTranslating}
                                    className="w-full py-7 bg-gradient-to-r from-purple-600 to-purple-700 text-white rounded-[2.5rem] font-black text-sm uppercase tracking-[0.2em] transition-all disabled:opacity-50 hover:shadow-2xl hover:shadow-purple-500/40 hover:-translate-y-1 active:scale-95 flex items-center justify-center space-x-4 shadow-xl"
                                  >
                                    <Sparkles className="w-7 h-7 text-purple-200" />
                                    <span>Mıknatısla (Kişisel)</span>
                                  </button>
                                  
                                  <button 
                                    onClick={() => addSelectionToVocab('system')}
                                    disabled={!selectionTranslation || isTranslating}
                                    className="w-full py-7 bg-neutral-900 text-white rounded-[2.5rem] font-black text-sm uppercase tracking-[0.2em] transition-all disabled:opacity-50 hover:bg-black active:scale-95 flex items-center justify-center space-x-4 border-b-8 border-black shadow-lg"
                                  >
                                    <Gamepad2 className="w-7 h-7 text-neutral-400" />
                                    <span>Sisteme Ekle (Sınıf)</span>
                                  </button>
                                </div>

                                <div className="flex items-center justify-center pt-6 pb-2 border-t border-neutral-100">
                                  <div className="flex items-center space-x-2 grayscale opacity-30 group/footer">
                                    <Smartphone className="w-4 h-4 text-neutral-400" />
                                    <p className="text-[10px] font-black text-neutral-400 tracking-tighter uppercase">Cloud Translation Infrastructure</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      </div>
                    </>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Games Modal */}
      <AnimatePresence>
        {showSelfImprovementWorkshop && <SelfImprovementWorkshop 
          onClose={() => {
            setShowSelfImprovementWorkshop(false);
            setWorkshopCards(undefined);
            setWorkshopStartIndex(0);
          }} 
          initialCards={workshopCards} 
          startIndex={workshopStartIndex} 
          onDeleteCard={async (id) => {
            try {
              const { doc, deleteDoc } = await import('firebase/firestore');
              const item = workshopCards?.find(c => c.id === id);
              if (!item) return;
              
              if (item.type === 'flashcard') {
                await deleteDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'flashcards', id));
                setFlashcards(prev => prev.filter(c => c.id !== id));
                localStorage.setItem(`cache_flashcards_${currentLesson.id}`, JSON.stringify(flashcards.filter(c => c.id !== id)));
              } else {
                await deleteDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id, 'mnemonics', id));
                setMnemonics(prev => prev.filter(m => m.id !== id));
                localStorage.setItem(`cache_mnemonics_${currentLesson.id}`, JSON.stringify(mnemonics.filter(m => m.id !== id)));
              }
              setWorkshopCards(prev => prev?.filter(c => c.id !== id));
            } catch (err) {
              const path = `courses/${course.id}/lessons/${currentLesson.id}/${workshopCards?.find(c => c.id === id)?.type === 'flashcard' ? 'flashcards' : 'mnemonics'}`;
              handleFirestoreError(err, OperationType.DELETE, path);
            }
          }}
        />}
      
      {showGames && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-neutral-100 overflow-hidden">
            <motion.div 
              initial={{ opacity: 0, scale: 1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1 }}
              className="bg-white w-full h-full overflow-hidden flex flex-col"
            >
              <div ref={containerRef} className="h-full overflow-y-auto relative no-scrollbar flex flex-col">
                {/* Professional Header - Three Bar Layout (09.20 Standard) */}
                <div className={`sticky top-0 z-50 transition-transform duration-300 ${!showHeader ? '-translate-y-full' : 'translate-y-0'}`}>
                  {/* Brand Bar (Dynamic Color) */}
                  <div 
                    className={`transition-all duration-300 ${theme.bg} text-white select-none px-4 flex items-center overflow-hidden ${
                    isHeaderShrunk ? 'h-0 opacity-0' : 'py-3 md:py-4 h-16 md:h-24'
                  }`}>
                    {/* Back Button */}
                    <button 
                      onClick={() => { setShowGames(false); setGameType(null); }}
                      className="bg-white/10 hover:bg-white/20 text-white p-1.5 md:p-2 rounded-xl transition-all flex items-center space-x-1 z-20"
                    >
                      <ArrowLeft className="w-4 h-4 md:w-5 md:h-5" />
                      <span className="hidden sm:inline font-black text-[10px] md:text-xs uppercase">GERİ</span>
                    </button>

                    {/* Centered Brand Title */}
                    <div className="flex-1 flex flex-col items-center text-center px-1">
                      <h1 className="text-[12px] md:text-[22px] font-black tracking-tighter leading-none uppercase">
                         SIRÇA AKADEMİ
                      </h1>
                      <p className="text-[10px] md:text-[16px] font-black tracking-tighter uppercase mt-1 opacity-90">
                        KOMİSERİM PAEMİSYON
                      </p>
                    </div>

                    <div className="flex items-center space-x-1 z-20">
                      {/* Fullscreen Toggle */}
                      <button 
                        onClick={() => {
                          if (!document.fullscreenElement) document.documentElement.requestFullscreen();
                          else if (document.exitFullscreen) document.exitFullscreen();
                        }}
                        className="bg-white/10 hover:bg-white/20 text-white p-1.5 rounded-md transition-all active:scale-95"
                      >
                        <Maximize2 className="w-3 h-3 md:w-4 md:h-4" />
                      </button>

                      {/* Color Picker Toggle */}
                      <button 
                        onClick={() => setShowColorPicker(!showColorPicker)}
                        className="bg-white/10 hover:bg-white/20 text-white p-1.5 rounded-md transition-all active:scale-95"
                      >
                        <Palette className="w-3 h-3 md:w-4 md:h-4" />
                      </button>
                    </div>

                    {/* Color Picker Popover */}
                    <AnimatePresence>
                      {showColorPicker && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute top-full right-4 mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-4 z-[60] min-w-[200px]"
                        >
                          <div className="flex flex-col space-y-4">
                            <div>
                              <div className="flex items-center space-x-2 mb-3 pl-1">
                                <Palette className="w-3 h-3 text-neutral-400" />
                                <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">Düz Renkler</span>
                              </div>
                              <div className="grid grid-cols-4 gap-2">
                                {THEMES.filter(t => !['gs', 'fb', 'bjk', 'ts'].includes(t.id)).map((t) => (
                                  <button
                                    key={t.id}
                                    onClick={() => {
                                      setThemeById(t.id);
                                      setShowColorPicker(false);
                                    }}
                                    className={`w-8 h-8 rounded-full ${t.class} border-2 ${currentThemeId === t.id ? 'border-neutral-900 scale-110 shadow-lg' : 'border-neutral-100 hover:scale-105'} transition-all`}
                                  />
                                ))}
                              </div>
                            </div>
                            
                            <div className="pt-4 border-t border-neutral-100">
                              <div className="flex items-center space-x-2 mb-3 pl-1">
                                <Trophy className="w-3 h-3 text-neutral-400" />
                                <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">Takım Temaları</span>
                              </div>
                              <div className="grid grid-cols-4 gap-2">
                                {THEMES.filter(t => ['gs', 'fb', 'bjk', 'ts'].includes(t.id)).map((t) => (
                                  <button
                                    key={t.id}
                                    onClick={() => {
                                      setThemeById(t.id);
                                      setShowColorPicker(false);
                                    }}
                                    className={`group relative w-8 h-8 rounded-full overflow-hidden border-2 ${currentThemeId === t.id ? 'border-neutral-900 scale-110 shadow-lg' : 'border-neutral-100 hover:scale-105'} transition-all`}
                                    title={t.name}
                                  >
                                    <div className="absolute inset-0 flex">
                                      <div className={`flex-1 ${t.class}`} />
                                      <div className={`flex-1 ${t.subColor}`} />
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Navigation Bar (Title/Context) */}
                  <div 
                    className={`transition-all duration-300 ${theme.bg} flex items-center px-4 relative ${
                      isHeaderShrunk ? 'h-10 md:h-12' : 'h-12 md:h-16 shadow-lg'
                    }`}
                  >
                    <div className="flex-1 text-center">
                      <h2 className={`font-black tracking-tight uppercase transition-all ${theme.textColor} ${
                        isHeaderShrunk ? 'text-xs' : 'text-sm md:text-base'
                      }`}>
                         KELİME ATÖLYESİ
                      </h2>
                    </div>
                  </div>

                  {/* Secondary Info Band / Tabs */}
                  <div className={`transition-all duration-300 ${isHeaderShrunk ? 'opacity-0 h-0 overflow-hidden pointer-events-none' : theme.subColor} border-b border-black/5 py-2 px-4 shadow-sm flex flex-col md:flex-row items-center gap-3 md:justify-between`}>
                    <div className="flex overflow-x-auto no-scrollbar gap-2 w-full md:w-auto">
                      {[
                        { id: 'matching', label: 'Hızlı Oyun', icon: Gamepad2 },
                        { id: 'quiz', label: 'Mini Test', icon: HelpCircle },
                        { id: 'okey', label: 'Okey', icon: Maximize2 },
                        { id: 'batak', label: 'Batak', icon: BookOpen },
                        { id: 'flashcards', label: 'Kelime Listesi', icon: RefreshCw },
                        { id: 'lego', label: 'Lego Dizme', icon: Sparkles }
                      ].map(mode => (
                        <button
                          key={mode.id}
                          onClick={() => {
                            setGameType(mode.id as any);
                            if (mode.id === 'matching') { setMatchingScore(0); setMatchingMatches([]); }
                            if (mode.id === 'quiz') { setQuizScore(0); setQuizIndex(0); loadQuizQuestion(0); }
                          }}
                          className={`flex items-center space-x-2 px-6 py-2.5 rounded-full whitespace-nowrap font-black text-[11px] uppercase tracking-tighter transition-all active:scale-95 shadow-sm border ${
                            gameType === mode.id 
                              ? 'bg-[#cc0000] text-white border-[#cc0000] shadow-md' 
                              : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-900'
                          }`}
                        >
                          <mode.icon className={`w-3.5 h-3.5 ${gameType === mode.id ? 'text-white' : 'text-neutral-400'}`} />
                          <span>{mode.label}</span>
                        </button>
                      ))}
                    </div>

                    <div className="flex overflow-x-auto no-scrollbar gap-2 w-full md:w-auto md:border-l md:border-black/5 md:pl-4">
                      {/* Category Filters */}
                      {[...new Set(vocabulary.map(v => v.category).filter(Boolean))].map((cat: string) => (
                        <button
                          key={cat}
                          onClick={() => setSelectedCategory(selectedCategory === cat ? null : cat)}
                          className={`px-6 py-2.5 rounded-full whitespace-nowrap font-black text-[11px] uppercase tracking-tighter transition-all active:scale-95 border ${
                            selectedCategory === cat 
                              ? 'bg-blue-600 text-white border-blue-600 shadow-md' 
                              : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-900'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="transition-all duration-300 max-w-4xl mx-auto py-8 px-4 md:px-0 flex-grow flex flex-col space-y-4">
                  <div className="h-full flex flex-col">
                    {/* Game Content Area */}
                    {!gameType ? (
                      <div className="flex flex-col items-center justify-center p-12 text-center space-y-6">
                        <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center">
                          <Brain className="w-10 h-10" />
                        </div>
                        <div>
                          <h4 className="text-2xl font-black tracking-tighter uppercase mb-2">Atölyeye Hoş Geldin!</h4>
                          <p className="text-neutral-500 font-bold uppercase tracking-widest text-xs leading-relaxed">
                            Burası senin kelime atölyen. Yukarıdaki sekmelerden bir oyun modu seçip ardından üniteler arası geçiş yaparak çalışmaya başlayabilirsin.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="h-full">
                        {(() => {
                          const currentVocab = selectedCategory 
                            ? vocabulary.filter(v => v.category === selectedCategory)
                            : vocabulary;
                          
                          if (currentVocab.length === 0) {
                            return (
                              <div className="flex flex-col items-center justify-center p-20 text-center space-y-4">
                                <div className="p-4 bg-red-50 text-red-500 rounded-2xl">
                                  <XCircle className="w-8 h-8" />
                                </div>
                                <p className="text-neutral-400 font-bold uppercase text-[10px] tracking-[0.2em]">Bu ünitede kelime bulunamadı.</p>
                              </div>
                            );
                          }

                          const safeIndex = currentCardIndex % currentVocab.length;

                          return (
                            <div className="h-full">
                              {/* 1. FLASHCARDS MODE (Vertical Scrollable List with Flip Effect) */}
                              {gameType === 'flashcards' && (
                                <div className="flex flex-col items-center space-y-4 py-4 max-w-2xl mx-auto w-full">
                                  {currentVocab.map((item, idx) => {
                                    const flipped = revealedWords.has(item.id);
                                    return (
                                      <div key={item.id} className="w-full perspective-1000">
                                        <motion.div 
                                          className="relative w-full h-[180px] md:h-[280px] cursor-pointer"
                                          animate={{ rotateY: flipped ? 180 : 0 }}
                                          transition={{ type: "spring", stiffness: 260, damping: 20 }}
                                          style={{ transformStyle: "preserve-3d" }}
                                          onClick={() => {
                                            const newRevealed = new Set(revealedWords);
                                            if (newRevealed.has(item.id)) newRevealed.delete(item.id);
                                            else newRevealed.add(item.id);
                                            setRevealedWords(newRevealed);
                                          }}
                                        >
                                          {/* FRONT SIDE (English) */}
                                          <div 
                                            className="absolute inset-0 bg-white rounded-3xl shadow-sm border border-neutral-100 flex flex-col items-center justify-center text-center p-4 md:p-6"
                                            style={{ backfaceVisibility: "hidden" }}
                                          >
                                            <h3 className="text-xl md:text-3xl font-black text-[#1e293b] uppercase tracking-tighter leading-tight">
                                              {item.word}", EN
                                            </h3>
                                            <p className="text-neutral-400 font-bold uppercase text-[9px] md:text-[10px] tracking-widest mt-2 md:mt-4">
                                              ({idx + 1} / {currentVocab.length})
                                            </p>
                                          </div>

                                          {/* BACK SIDE (Translation + Learned Button) */}
                                          <div 
                                            className="absolute inset-0 bg-white rounded-3xl shadow-sm border border-neutral-100 flex flex-col items-center justify-center text-center overflow-hidden"
                                            style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
                                          >
                                            <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-6">
                                              <p className="text-[#059669] font-black text-lg md:text-2xl uppercase tracking-tight leading-tight">
                                                {item.translation}
                                              </p>
                                            </div>
                                            
                                            <button 
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                const wordId = item.id;
                                                const newLearned = new Set(learnedWords);
                                                if (newLearned.has(wordId)) newLearned.delete(wordId);
                                                else newLearned.add(wordId);
                                                setLearnedWords(newLearned);
                                                
                                                if (!newLearned.has(wordId)) return;
                                                confetti({
                                                  particleCount: 20,
                                                  spread: 40,
                                                  origin: { y: 0.8 },
                                                  colors: ['#10b981', '#ffffff']
                                                });
                                              }}
                                              className={`w-full py-3 md:py-6 font-black uppercase text-xs md:text-base tracking-widest transition-all flex items-center justify-center space-x-2 ${
                                                learnedWords.has(item.id) 
                                                  ? 'bg-[#00c853] text-white' 
                                                  : 'bg-[#10b981] text-white hover:bg-[#059669]'
                                              }`}
                                            >
                                              <span>{learnedWords.has(item.id) ? 'ÖĞRENDİN!' : 'ÖĞRENDİM'}</span>
                                              <CheckCircle className="w-4 h-4 md:w-5 md:h-5" />
                                            </button>
                                          </div>
                                        </motion.div>
                                      </div>
                                    );
                                  })}
                                  
                                  <div className="py-10 text-center">
                                    <p className="text-neutral-300 font-bold uppercase text-[9px] tracking-widest italic">Tüm kelimeler listelendi</p>
                                  </div>
                                </div>
                              )}

                              {/* 2. MATCHING MODE */}
                              {/* AI FLASHCARDS MODE */}
                              {gameType === 'ai_flashcards' && (
                                <div className="flex flex-col items-center space-y-4 py-4 max-w-2xl mx-auto w-full">
                                  {flashcards.length === 0 ? (
                                    <div className="text-center py-20 text-neutral-400 font-bold uppercase text-[10px] tracking-widest bg-white/50 rounded-3xl border-2 border-dashed border-indigo-100 w-full">
                                      Henüz bu konu için AI Flashcard üretilmedi.
                                    </div>
                                  ) : (
                                    flashcards.map((item, idx) => {
                                      const flipped = revealedWords.has(item.id);
                                      return (
                                        <div key={item.id} className="w-full perspective-1000">
                                          <motion.div 
                                            className="relative w-full h-[180px] md:h-[280px] cursor-pointer"
                                            animate={{ rotateY: flipped ? 180 : 0 }}
                                            transition={{ type: "spring", stiffness: 260, damping: 20 }}
                                            style={{ transformStyle: "preserve-3d" }}
                                            onClick={() => {
                                              const newRevealed = new Set(revealedWords);
                                              if (newRevealed.has(item.id)) newRevealed.delete(item.id);
                                              else newRevealed.add(item.id);
                                              setRevealedWords(newRevealed);
                                            }}
                                          >
                                            {/* FRONT */}
                                            <div className="absolute inset-0 bg-white rounded-3xl shadow-sm border border-indigo-50 flex flex-col items-center justify-center text-center p-6" style={{ backfaceVisibility: "hidden" }}>
                                              <span className="absolute top-4 left-6 text-[10px] font-black text-indigo-400 uppercase tracking-widest">Soru / Kavram</span>
                                              <h3 className="text-lg md:text-2xl font-black text-indigo-900 leading-tight px-4">{item.front}</h3>
                                              <p className="text-neutral-400 font-bold uppercase text-[10px] tracking-widest absolute bottom-4 right-6">{idx + 1} / {flashcards.length}</p>
                                            </div>
                                            {/* BACK */}
                                            <div className="absolute inset-0 bg-indigo-600 rounded-3xl shadow-sm border border-indigo-500 flex flex-col items-center justify-center text-center p-6 text-white" style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
                                              <span className="absolute top-4 left-6 text-[10px] font-black text-indigo-200 uppercase tracking-widest">Cevap / Açıklama</span>
                                              <p className="text-base md:text-xl font-bold leading-relaxed">{item.back}</p>
                                            </div>
                                          </motion.div>
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                              )}

                              {/* AI MNEMONICS MODE */}
                              {gameType === 'ai_mnemonics' && (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-4 max-w-4xl mx-auto w-full">
                                  {mnemonics.length === 0 ? (
                                    <div className="col-span-full text-center py-20 text-neutral-400 font-bold uppercase text-[10px] tracking-widest bg-white/50 rounded-3xl border-2 border-dashed border-indigo-100 w-full">
                                      Henüz bu konu için Hafıza Şifresi üretilmedi.
                                    </div>
                                  ) : (
                                    mnemonics.map((item, idx) => (
                                      <motion.div 
                                        key={item.id}
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: idx * 0.1 }}
                                        className="bg-white rounded-3xl p-6 border border-amber-100 shadow-sm relative overflow-hidden group"
                                      >
                                        <div className="absolute -right-4 -top-4 w-16 h-16 bg-amber-50 rounded-full group-hover:scale-150 transition-all duration-500" />
                                        <span className="inline-block px-3 py-1 bg-amber-100 text-amber-700 rounded-full text-[9px] font-black uppercase tracking-widest mb-4 relative z-10">Hafıza Şifresi</span>
                                        <h4 className="text-lg font-black text-neutral-900 mb-2 relative z-10">{item.title}</h4>
                                        <div className="bg-amber-50 p-3 rounded-2xl mb-3 border border-amber-100 relative z-10">
                                          <p className="text-amber-800 font-black text-xl italic tracking-tight">{item.code}</p>
                                        </div>
                                        <p className="text-neutral-500 text-sm font-medium leading-relaxed relative z-10">{item.description}</p>
                                      </motion.div>
                                    ))
                                  )}
                                </div>
                              )}

                              {gameType === 'matching' && (
                                <div className="fixed inset-0 z-[100] bg-white flex flex-col animate-in fade-in zoom-in duration-300 overflow-hidden">
                                  {/* Header */}
                                  <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100 bg-white/80 backdrop-blur-md z-10">
                                     <button 
                                       onClick={() => { setGameType(null); setShowGames(false); }}
                                       className="p-2 bg-neutral-100 hover:bg-neutral-200 rounded-xl transition-all"
                                     >
                                       <ArrowLeft className="w-5 h-5 text-neutral-600" />
                                     </button>
                                     <div className="flex flex-col items-center">
                                       <span className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-400 mb-0.5">KELİME EŞLEŞTİRME</span>
                                       <div className="flex items-center space-x-2">
                                         <span className="text-sm font-black text-neutral-900">{matchingScore} PUAN</span>
                                       </div>
                                     </div>
                                     <div className="w-10 h-10 flex items-center justify-center bg-blue-50 text-blue-600 rounded-xl font-black text-xs">
                                       {currentVocab.length - matchingMatches.length}
                                     </div>
                                  </div>

                                  <div className="flex-1 overflow-y-auto p-4 md:p-8 no-scrollbar pb-24">
                                    <div className="max-w-4xl mx-auto grid grid-cols-2 gap-3 md:gap-6">
                                    <div className="flex flex-col gap-3">
                                      {matchingEn.map(v => {
                                        const isMatched = matchingMatches.includes(v.id);
                                        const isSelected = selectedEn?.id === v.id;
                                        return (
                                          <button
                                            key={`en-${v.id}`}
                                            disabled={isMatched}
                                            onClick={() => setSelectedEn({ id: v.id, text: v.word })}
                                            className={`p-3 md:p-5 rounded-xl md:rounded-2xl font-black text-xs md:text-base uppercase text-left transition-all min-h-[50px] md:min-h-[80px] flex items-center border-2 shadow-sm ${
                                              isMatched ? 'opacity-0 pointer-events-none' :
                                              isSelected ? `${theme.bg} text-white border-transparent shadow-xl scale-[1.02]` : 
                                              'bg-white border-[#f1f5f9] text-[#1e293b] hover:border-neutral-300 active:scale-95'
                                            }`}
                                          >
                                            <span className="leading-tight">{v.word}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    
                                    <div className="flex flex-col gap-3">
                                      {matchingTr.map(v => {
                                        const isMatched = matchingMatches.includes(v.id);
                                        const isSelected = selectedTr?.id === v.id;
                                        return (
                                          <button
                                            key={`tr-${v.id}`}
                                            disabled={isMatched}
                                            onClick={() => {
                                              if (!selectedEn) return;
                                              if (selectedEn.id === v.id) {
                                                const newMatches = [...matchingMatches, v.id];
                                                setMatchingMatches(newMatches);
                                                setMatchingScore(prev => prev + 10);
                                                setSelectedEn(null);
                                                setSelectedTr(null);

                                                // Confetti and Celebration for Matching Match
                                                const teamId = currentThemeId;
                                                confetti({
                                                  particleCount: 30,
                                                  spread: 50,
                                                  origin: { y: 0.7 },
                                                  colors: teamId === 'fb' ? ['#002d72', '#fedd00'] :
                                                          teamId === 'gs' ? ['#cc0000', '#ffcc00'] :
                                                          teamId === 'bjk' ? ['#000000', '#ffffff'] :
                                                          teamId === 'ts' ? ['#7D0022', '#60A5FA'] :
                                                          undefined
                                                });
                                              } else {
                                                setSelectedTr({ id: v.id });
                                                setTimeout(() => setSelectedTr(null), 500);
                                              }
                                            }}
                                            className={`p-3 md:p-5 rounded-xl md:rounded-2xl font-bold text-[11px] md:text-sm text-left transition-all min-h-[50px] md:min-h-[80px] flex items-center border-2 shadow-sm leading-tight ${
                                              isMatched ? 'opacity-0 pointer-events-none' :
                                              isSelected ? 'bg-red-500 text-white border-red-500 scale-95 shadow-inner' : 
                                              'bg-white border-[#f1f5f9] text-[#475569] hover:border-neutral-300 active:scale-95'
                                            }`}
                                          >
                                            <span className="flex-1">{v.translation}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              </div>
                              )}

                              {/* 3. QUIZ MODE */}
                              {gameType === 'quiz' && !quizShowResult && (
                                <div className="fixed inset-0 z-[100] bg-white flex flex-col animate-in fade-in duration-500 overflow-hidden">
                                  {/* Header */}
                                  <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100 bg-white shadow-sm z-10 transition-all">
                                     <button 
                                       onClick={() => { setGameType(null); setShowGames(false); }}
                                       className="p-2 bg-neutral-100 hover:bg-neutral-200 rounded-xl transition-all"
                                     >
                                       <ArrowLeft className="w-5 h-5 text-neutral-600" />
                                     </button>
                                     <div className="flex flex-col items-center">
                                       <span className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-400 mb-0.5">MİNİ TEST</span>
                                       <div className="flex items-center space-x-2">
                                         <span className="text-sm font-black text-neutral-900">{quizScore} PUAN</span>
                                       </div>
                                     </div>
                                     <div className="text-xs font-black text-neutral-400">
                                       {quizIndex + 1} / {currentVocab.length}
                                     </div>
                                  </div>

                                  <div className="flex-1 overflow-y-auto p-6 md:p-12 flex flex-col items-center justify-center space-y-12 no-scrollbar">
                                    <h2 className="text-3xl md:text-5xl font-black text-center tracking-tighter text-[#1e293b] leading-tight px-4">
                                      {currentVocab[quizIndex % currentVocab.length]?.word}
                                    </h2>
                                    
                                    <div className="grid grid-cols-1 gap-3 w-full px-4">
                                      {quizOptions.map((opt, i) => {
                                        const isSelected = quizSelectedAnswer === opt.text;
                                        const showCorrect = quizSelectedAnswer && opt.isCorrect;
                                        const showWrong = isSelected && !opt.isCorrect;
                                        
                                        return (
                                          <button
                                            key={i}
                                            disabled={!!quizSelectedAnswer}
                                            onClick={() => handleQuizAnswer(opt)}
                                            className={`p-5 rounded-2xl md:rounded-[2rem] font-bold text-sm md:text-lg text-center transition-all border-2 shadow-sm active:scale-[0.98] ${
                                              showCorrect ? 'bg-emerald-500 text-white border-emerald-500 shadow-lg' :
                                              showWrong ? 'bg-red-500 text-white border-red-500 animate-shake' :
                                              isSelected ? 'bg-neutral-900 text-white border-neutral-900' :
                                              'bg-white border-[#f1f5f9] text-[#1e293b] hover:border-neutral-300'
                                            }`}
                                          >
                                            <span dangerouslySetInnerHTML={{ __html: formatExamText(opt.text) }} />
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  <div className="px-4 pb-10">
                                    {quizSelectedAnswer ? (
                                      <motion.button 
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        onClick={() => {
                                          if (quizIndex < currentVocab.length - 1) {
                                            setQuizIndex(prev => prev + 1);
                                            loadQuizQuestion(quizIndex + 1);
                                          } else {
                                            setQuizShowResult(true);
                                          }
                                        }}
                                        className="w-full py-5 bg-[#cbd5e1] text-[#475569] rounded-2xl font-black uppercase tracking-widest text-sm shadow-sm transition-all hover:brightness-95"
                                      >
                                        {quizIndex === currentVocab.length - 1 ? 'Testi Bitir' : 'Sıradaki Soru'}
                                      </motion.button>
                                    ) : (
                                       <div className="h-[60px]" /> /* Placeholder to keep layout stable */
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* 4. LEGO MODE */}
                              {gameType === 'lego' && (
                                <div className="fixed inset-0 z-[100] bg-neutral-50 flex flex-col animate-in fade-in zoom-in duration-300 overflow-hidden">
                                  {/* Header */}
                                  <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200 bg-white shadow-sm z-10 transition-all">
                                     <button 
                                       onClick={() => { setGameType(null); setShowGames(false); }}
                                       className="p-2 bg-neutral-100 hover:bg-neutral-200 rounded-xl transition-all"
                                     >
                                       <ArrowLeft className="w-5 h-5 text-neutral-600" />
                                     </button>
                                     <div className="flex flex-col items-center">
                                       <span className="text-[9px] font-black uppercase tracking-[0.2em] text-neutral-400 mb-0.5">LEGO DİZME</span>
                                       <span className="text-xs font-black text-neutral-900">{currentCardIndex + 1} / {currentVocab.length}</span>
                                     </div>
                                     <div className="w-10" />
                                  </div>

                                  <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center space-y-12 py-8 no-scrollbar">
                                  <div className="text-center space-y-4">
                                    <div className="text-[10px] font-black uppercase tracking-[0.3em] text-neutral-400">Türkçe Karşılığı</div>
                                    <div className="text-4xl font-black tracking-tighter text-neutral-900 uppercase">
                                      {currentVocab[currentCardIndex % currentVocab.length]?.translation}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap justify-center gap-3 min-h-[80px]">
                                    {(currentVocab[currentCardIndex % currentVocab.length]?.word || '').split('').map((char: string, i: number) => {
                                      const isFilled = (shuffledVocab[currentCardIndex % currentVocab.length]?.userWord || '').length > i;
                                      return (
                                        <div key={i} className={`w-12 h-16 rounded-xl flex items-center justify-center text-2xl font-black uppercase transition-all ${
                                          isFilled ? 'bg-neutral-900 text-white border-b-4 border-neutral-700' : 'bg-neutral-100 border-b-4 border-neutral-300 text-neutral-300'
                                        }`}>
                                          {isFilled ? (shuffledVocab[currentCardIndex % currentVocab.length]?.userWord || '')[i] : '?'}
                                        </div>
                                      );
                                    })}
                                  </div>

                                  <div className="flex flex-wrap justify-center gap-3">
                                    {(shuffledVocab[currentCardIndex % currentVocab.length]?.scrambled || []).map((char: string, i: number) => {
                                      const isUsed = (shuffledVocab[currentCardIndex % currentVocab.length]?.usedIndices || []).includes(i);
                                      return (
                                        <button
                                          key={i}
                                          disabled={isUsed}
                                          onClick={() => {
                                            const current = shuffledVocab[currentCardIndex % currentVocab.length] || { userWord: '', usedIndices: [], isSentence: false };
                                            const newUserWord = current.userWord + char;
                                            const newUsedIndices = [...current.usedIndices, i];
                                            
                                            const newShuffled = [...shuffledVocab];
                                            newShuffled[currentCardIndex % currentVocab.length] = { ...current, userWord: newUserWord, usedIndices: newUsedIndices };
                                            setShuffledVocab(newShuffled);

                                            if (newUserWord === currentVocab[currentCardIndex % currentVocab.length].word) {
                                              setTimeout(() => {
                                                if (currentCardIndex < currentVocab.length - 1) {
                                                  setCurrentCardIndex(currentCardIndex + 1);
                                                } else {
                                                  setGameType(null);
                                                }
                                              }, 1000);
                                            } else if (newUsedIndices.length === (current.scrambled?.length || 0)) {
                                              setTimeout(() => {
                                                const resetShuffled = [...shuffledVocab];
                                                resetShuffled[currentCardIndex % currentVocab.length] = { ...current, userWord: '', usedIndices: [] };
                                                setShuffledVocab(resetShuffled);
                                              }, 1000);
                                            }
                                          }}
                                          className={`w-14 h-14 rounded-xl flex items-center justify-center text-xl font-black uppercase transition-all ${
                                            isUsed ? 'bg-neutral-100 text-neutral-200 border-neutral-100' : 'bg-white border-2 border-neutral-200 text-neutral-900 hover:border-neutral-900 hover:-translate-y-1 shadow-sm'
                                          }`}
                                        >
                                          {char}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  <button 
                                    onClick={() => {
                                      const current = currentVocab[currentCardIndex % currentVocab.length];
                                      const parts = current.word.split('');
                                      const resetShuffled = [...shuffledVocab];
                                      resetShuffled[currentCardIndex % currentVocab.length] = { 
                                        userWord: '', 
                                        usedIndices: [], 
                                        scrambled: [...parts].sort(() => Math.random() - 0.5),
                                        isSentence: false
                                      };
                                      setShuffledVocab(resetShuffled);
                                    }}
                                    className="text-[10px] font-black uppercase tracking-widest text-neutral-400 hover:text-neutral-900 transition-all flex items-center space-x-2"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>Sıfırla</span>
                                  </button>
                                 </div>
                                </div>
                              )}

                               {/* 5. VOCABULARY OKEY */}
                               {gameType === 'okey' && (
                                <div className="fixed inset-0 z-[100] bg-[#064e3b] flex flex-col animate-in fade-in zoom-in duration-500 overflow-hidden">
                                  {/* Table Cloth Background Texture */}
                                  <div className="absolute inset-0 opacity-[0.03] pointer-events-none bg-[url('https://www.transparenttextures.com/patterns/felt.png')]" />
                                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.1)_0%,transparent_100%)] pointer-events-none" />

                                  {/* Orientation Warning for Mobile Portrait */}
                                  <AnimatePresence>
                                    {isPortrait && window.innerWidth < 1024 && (
                                      <motion.div 
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        className="fixed inset-0 z-[200] bg-neutral-900 flex flex-col items-center justify-center p-8 text-center space-y-8"
                                      >
                                        <motion.div 
                                          animate={{ rotate: 90 }}
                                          transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
                                          className="w-32 h-32 bg-white/5 rounded-[2.5rem] flex items-center justify-center border-4 border-white/10 shadow-[0_0_50px_rgba(255,255,255,0.05)]"
                                        >
                                          <Smartphone className="w-16 h-16 text-amber-400" />
                                        </motion.div>
                                        <div className="space-y-4 max-w-xs">
                                          <h3 className="text-3xl font-black text-white uppercase tracking-tighter leading-none">EKRANI DÖNDÜR</h3>
                                          <p className="text-white/40 font-bold uppercase text-[10px] tracking-widest leading-relaxed">
                                            Okey masasında yerini almak için telefonunu yatay konuma getirmelisin.
                                          </p>
                                        </div>
                                        <div className="flex flex-col space-y-3 w-full max-w-[240px]">
                                          <button 
                                            onClick={() => {
                                              if (document.documentElement.requestFullscreen) {
                                                document.documentElement.requestFullscreen().catch(() => {});
                                              }
                                              if (screen.orientation && 'lock' in screen.orientation) {
                                                // @ts-ignore
                                                screen.orientation.lock('landscape').catch(() => {});
                                              }
                                            }}
                                            className="w-full bg-amber-500 text-black py-5 rounded-2xl font-black text-xs uppercase tracking-widest shadow-2xl shadow-amber-500/20 active:scale-95 transition-all border-b-4 border-amber-700"
                                          >
                                            OTOMATİK DÖNDÜR
                                          </button>
                                          <button 
                                            onClick={() => { setShowGames(false); setGameType(null); }}
                                            className="w-full bg-white/5 text-white/40 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-white/10 transition-all"
                                          >
                                            OYUNDAN ÇIK
                                          </button>
                                        </div>
                                        <p className="text-[9px] font-black text-amber-500/50 uppercase tracking-[0.3em] font-mono">SIRÇA AKADEMİ OKEY V1.0</p>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>

                                  {/* MINI STATUS BAR - TOP */}
                                  <div className="flex justify-between items-center px-6 py-2 bg-black/40 backdrop-blur-xl border-b border-white/10 z-10">
                                     <div className="flex items-center space-x-4">
                                       <button 
                                         onClick={() => { setGameType(null); setShowGames(false); }}
                                         className="p-2 bg-white/5 hover:bg-white/10 rounded-xl transition-all"
                                       >
                                         <ArrowLeft className="w-5 h-5 text-white" />
                                       </button>
                                       <div className="flex flex-col">
                                         <span className="text-emerald-400 font-black text-[8px] uppercase tracking-[0.25em]">PROFESYONEL MASA</span>
                                         <span className="text-amber-400 font-black text-sm">{okeyChips.toLocaleString()} ₺</span>
                                       </div>
                                     </div>

                                     <div className="flex items-center space-x-8">
                                       <div className="flex flex-col items-center">
                                         <span className="text-white/30 text-[7px] font-black uppercase tracking-widest">SÜRE</span>
                                         <span className={`text-lg font-black tabular-nums ${okeyTimeLeft < 10 ? 'text-red-500' : 'text-white'}`}>{okeyTimeLeft}s</span>
                                       </div>
                                       <button 
                                         onClick={() => {
                                           const colors = ['text-neutral-900', 'text-red-500', 'text-blue-500', 'text-amber-500'];
                                           const rack = Array.from({ length: 21 }, () => ({
                                             value: Math.floor(Math.random() * 13) + 1,
                                             color: colors[Math.floor(Math.random() * colors.length)]
                                           }));
                                           setOkeyRack(rack);
                                           setOkeyIndicator({
                                             value: Math.floor(Math.random() * 13) + 1,
                                             color: colors[Math.floor(Math.random() * colors.length)]
                                           });
                                           setOkeyOpenedSets([]);
                                           setOkeyBotSets([[], [], []]);
                                           setOkeyDiscards([[], [], [], []]);
                                           setOkeyTurn(0);
                                           setOkeyCenterCount(101);
                                           setOkeyStatus('waiting');
                                           setRecentlyDrawnTile(null);
                                           setOkeyTimeLeft(30);
                                         }}
                                         className="p-1.5 bg-white/5 hover:bg-white/20 rounded-lg transition-all"
                                       >
                                         <RefreshCw className="w-4 h-4 text-white/40" />
                                       </button>
                                     </div>
                                  </div>

                                  {/* THE TABLE AREA - FLEX GROW TO FILL CENTER */}
                                  <div className="flex-1 min-h-[160px] relative flex items-center justify-center p-2 md:p-4 bg-emerald-950/90 shadow-[inset_0_0_80px_rgba(0,0,0,0.8)] overflow-hidden border-t-2 border-emerald-900/50">
                                       {/* Table Felt Glow & Patterns */}
                                       <div className="absolute inset-0 bg-[radial-gradient(circle,rgba(16,185,129,0.25)_0%,transparent_75%)]" />
                                       <div className="absolute inset-0 flex items-center justify-center opacity-[0.02]">
                                         <span className="text-[10vw] font-black text-white pointer-events-none select-none tracking-tighter">SIRÇA</span>
                                       </div>

                                       {/* PLAYER POSITIONS */}
                                       {/* BOT 2 (TOP) */}
                                       <div className="absolute top-2 sm:top-4 left-1/2 -translate-x-1/2 flex flex-col items-center">
                                         <div className="relative">
                                           <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full border-2 p-0.5 transition-all duration-700 ${okeyTurn === 2 ? 'border-amber-400 scale-110 shadow-[0_0_20px_rgba(245,158,11,0.6)]' : 'border-white/10'}`}>
                                             <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=Yilmaz" className="w-full h-full rounded-full bg-black/40" alt="Yılmaz O." />
                                           </div>
                                         </div>
                                         <div className="flex gap-0.5 sm:gap-1 h-4 sm:h-6 mt-1 scale-[0.6] sm:scale-[0.8] origin-top opacity-80">
                                           {okeyBotSets[1]?.slice(0, 2).map((set, si) => (
                                             <div key={si} className="flex -space-x-1">
                                               {set.slice(0, 3).map((t: any, ti: number) => (
                                                 <div key={ti} className="w-4 h-6 bg-[#fefce8] rounded-[2px] flex items-center justify-center shadow-lg border-b-[2px] border-neutral-300">
                                                 </div>
                                               ))}
                                             </div>
                                           ))}
                                         </div>
                                       </div>

                                       {/* BOT 1 (LEFT) */}
                                       <div className="absolute top-1/2 left-2 sm:left-4 -translate-y-1/2 flex flex-col items-center">
                                         <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full border-2 p-0.5 transition-all duration-700 ${okeyTurn === 1 ? 'border-amber-400 scale-110 shadow-[0_0_20px_rgba(245,158,11,0.6)]' : 'border-white/10'}`}>
                                           <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=Mahmut" className="w-full h-full rounded-full bg-black/40" alt="Mahmut Y." />
                                         </div>
                                       </div>

                                       {/* BOT 3 (RIGHT) */}
                                       <div className="absolute top-1/2 right-2 sm:right-4 -translate-y-1/2 flex flex-col items-center">
                                         <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full border-2 p-0.5 transition-all duration-700 ${okeyTurn === 3 ? 'border-amber-400 scale-110 shadow-[0_0_20px_rgba(245,158,11,0.6)]' : 'border-white/10'}`}>
                                           <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=Emre" className="w-full h-full rounded-full bg-black/40" alt="Emre K." />
                                         </div>
                                       </div>

                                       {/* CENTER DECK AREA */}
                                       <div className="bg-emerald-900/60 p-4 md:p-6 rounded-[2rem] border border-white/10 flex flex-col items-center justify-center space-y-4 shadow-[inset_0_0_40px_rgba(0,0,0,0.5)]">
                                          <div className="flex items-center space-x-6 md:space-x-10">
                                            {/* Draw Pile */}
                                            <div className="relative group">
                                              <div className="absolute -top-1.5 -left-1.5 w-10 h-14 bg-[#3a261a] rounded-xl shadow-2xl" />
                                              <button 
                                                disabled={okeyTurn !== 0 || okeyStatus !== 'waiting' || okeyRack.length >= 22}
                                                onClick={() => {
                                                  const target = currentVocab[Math.floor(Math.random() * currentVocab.length)];
                                                  const others = currentVocab.filter(v => v.id !== target.id).sort(() => Math.random() - 0.5).slice(0, 3);
                                                  const options = [{ text: target.translation, isCorrect: true }, ...others.map(o => ({ text: o.translation, isCorrect: false }))].sort(() => Math.random() - 0.5);
                                                  setOkeyTarget(target);
                                                  setOkeyOptions(options);
                                                  setOkeyStatus('quiz');
                                                }}
                                                className="w-10 h-14 bg-[#fefce8] rounded-xl border-b-[4px] border-neutral-300 flex flex-col items-center justify-center text-neutral-900 relative z-10 active:scale-95 transition-all hover:-translate-y-1 shadow-2xl disabled:opacity-50"
                                              >
                                                <span className="text-[10px] font-black opacity-40 select-none tracking-widest leading-none">101</span>
                                                <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-amber-500 px-1.5 py-0.5 rounded-md text-[8px] font-black text-black shadow-xl">{okeyCenterCount}</div>
                                              </button>
                                            </div>

                                            {/* Indicator (Gösterge) */}
                                            <div className="relative">
                                              <div className="w-10 h-14 bg-[#fefce8] rounded-xl border-b-[2px] border-neutral-300 flex items-center justify-center relative z-20 shadow-2xl overflow-hidden">
                                                 <span className={`text-xl font-black ${okeyIndicator?.color}`}>{okeyIndicator?.value}</span>
                                              </div>
                                            </div>
                                          </div>
                                          
                                          {/* Turn Message */}
                                          <div className={`px-4 py-1.5 rounded-full transition-all border whitespace-nowrap ${okeyTurn === 0 ? 'bg-amber-500 text-black border-white shadow-[0_0_20px_rgba(245,158,11,0.5)]' : 'bg-black/60 text-white/40 border-white/10'}`}>
                                             <span className="text-[8px] font-black uppercase tracking-[0.2em]">{okeyTurn === 0 ? 'HAMLE SIRASI SİZDE' : 'SIRANI BEKLE'}</span>
                                          </div>
                                       </div>

                                       <AnimatePresence>
                                          {okeyStatus === 'quiz' && okeyTarget && (
                                            <motion.div 
                                              initial={{ opacity: 0, scale: 0.9 }}
                                              animate={{ opacity: 1, scale: 1 }}
                                              exit={{ opacity: 0, scale: 0.9 }}
                                              className="absolute z-50 bg-white p-4 md:p-6 rounded-[2rem] shadow-2xl flex flex-col items-center max-w-[280px] text-center border-4 border-amber-500"
                                            >
                                              <span className="text-amber-600 font-black text-[10px] uppercase tracking-widest mb-1">TAŞ ÇEKMEK İÇİN:</span>
                                              <h4 className="text-xl font-black uppercase text-neutral-900 mb-4">{okeyTarget.word}</h4>
                                              <div className="grid grid-cols-2 gap-2 w-full">
                                                {okeyOptions.map((opt, i) => (
                                                  <button
                                                    key={i}
                                                    onClick={() => {
                                                      if (opt.isCorrect) {
                                                        const colors = ['text-neutral-900', 'text-red-500', 'text-blue-500', 'text-amber-500'];
                                                        const drawnTile = { value: Math.floor(Math.random() * 13) + 1, color: colors[Math.floor(Math.random() * colors.length)] };
                                                        setOkeyRack(prev => [...prev, drawnTile]);
                                                        setRecentlyDrawnTile(okeyRack.length);
                                                        setOkeyCenterCount(prev => Math.max(0, prev - 1));
                                                        setOkeyStatus('waiting');
                                                        setMatchingScore(prev => prev + 50);
                                                        confetti({ particleCount: 20, colors: ['#10b981'] });
                                                      } else {
                                                        setCelebration({ text: "Yanlış Cevap!", visible: true });
                                                        setTimeout(() => setCelebration({ text: "", visible: false }), 2000);
                                                        setOkeyStatus('waiting');
                                                      }
                                                    }}
                                                    className="bg-neutral-100 hover:bg-neutral-200 p-2 rounded-xl text-neutral-700 font-bold text-[10px] uppercase transition-all"
                                                  >
                                                    {opt.text}
                                                  </button>
                                                ))}
                                              </div>
                                            </motion.div>
                                          )}
                                       </AnimatePresence>

                                       {/* USER DISCARD PILE */}
                                       {okeyDiscards[0].length > 0 && (
                                         <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-10 h-14 bg-[#fefce8] rounded-xl border-b-[3px] border-neutral-300 flex items-center justify-center shadow-2xl animate-in zoom-in duration-500 ring-4 ring-black/20">
                                           <span className={`text-xl font-black ${okeyDiscards[0][okeyDiscards[0].length-1].color}`}>{okeyDiscards[0][okeyDiscards[0].length-1].value}</span>
                                         </div>
                                       )}
                                  </div>

                                  {/* RACK & CONTROLS SECTION - FIXED AT BOTTOM */}
                                  <div className="shrink-0 bg-[#4e342e] p-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-4 md:pb-[max(1.5rem,env(safe-area-inset-bottom))] border-t-4 border-[#3e2723] shadow-[0_-10px_40px_rgba(0,0,0,0.5)] z-20">
                                     <div className="max-w-5xl mx-auto space-y-3 md:space-y-4">
                                        {/* Sort & Action Controls */}
                                        <div className="flex items-center justify-between pb-2 border-b border-white/5">
                                           <div className="flex gap-2">
                                              <button onClick={sortOkeySequences} className="px-3 py-1.5 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30 text-[9px] font-black uppercase tracking-widest hover:bg-blue-600 hover:text-white transition-all active:scale-95">123 SIRALA</button>
                                              <button onClick={sortOkeyPairs} className="px-3 py-1.5 rounded-xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 text-[9px] font-black uppercase tracking-widest hover:bg-emerald-600 hover:text-white transition-all active:scale-95">ÇİFT SIRALA</button>
                                           </div>
                                           
                                           <div className="flex gap-3">
                                              <button 
                                                disabled={okeyTurn !== 0 || okeyStatus !== 'waiting' || okeyRack.length < 22}
                                                onClick={() => {
                                                  const newRack = [...okeyRack];
                                                  const thrownTile = newRack.pop();
                                                  setOkeyRack(newRack);
                                                  setRecentlyDrawnTile(null);
                                                  setOkeyDiscards(prev => {
                                                    const next = [...prev];
                                                    next[0] = [...next[0], thrownTile];
                                                    return next;
                                                  });
                                                  setOkeyTurn(1);
                                                  setOkeyTimeLeft(30);
                                                }}
                                                className="bg-red-600 text-white px-6 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest shadow-lg active:scale-95 transition-all disabled:opacity-30 border-b-4 border-red-800"
                                              >
                                                TAŞI AT
                                              </button>
                                              <button 
                                                disabled={okeyTurn !== 0 || okeyStatus !== 'waiting'}
                                                onClick={() => {
                                                  const perler = checkOkeySets(okeyRack);
                                                  if (perler.length > 0) {
                                                    const score = calculateOkeyScore(perler);
                                                    if (score >= 101 || okeyOpenedSets.length > 0) {
                                                      const setFlattened = perler.flat();
                                                      let newRack = [...okeyRack];
                                                      setFlattened.forEach(target => {
                                                        const idx = newRack.findIndex(t => t.value === target.value && t.color === target.color);
                                                        if (idx > -1) newRack.splice(idx, 1);
                                                      });
                                                      setOkeyRack(newRack);
                                                      setOkeyOpenedSets(prev => [...prev, ...perler]);
                                                      setMatchingScore(prev => prev + 250);
                                                      confetti({ particleCount: 60, spread: 80, origin: { y: 0.8 }, colors: ['#10b981', '#f59e0b', '#ffffff'] });
                                                    } else {
                                                      setCelebration({ text: "101 Puan Lazım!", visible: true });
                                                      setTimeout(() => setCelebration({ text: "", visible: false }), 2000);
                                                    }
                                                  }
                                                }}
                                                className="bg-emerald-600 text-white px-6 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest shadow-lg active:scale-95 transition-all disabled:opacity-30 border-b-4 border-emerald-800"
                                              >
                                                101 AÇ / EKLE
                                              </button>
                                           </div>
                                        </div>

                                        {/* Rack Grid */}
                                        <div className="flex flex-col space-y-2">
                                          {/* Opened Sets Area (Minimal) */}
                                          {okeyOpenedSets.length > 0 && (
                                            <div className="flex gap-2 overflow-x-auto no-scrollbar">
                                               {okeyOpenedSets.map((set, si) => (
                                                 <div key={si} className="flex -space-x-1 shrink-0 bg-black/20 p-1 rounded-lg">
                                                   {set.map((t, ti) => (
                                                     <div key={ti} className="w-4 h-6 bg-[#fefce8] rounded flex items-center justify-center shadow-md border-b-[2px] border-neutral-300">
                                                       <span className={`text-[10px] font-black ${t.color}`}>{t.value}</span>
                                                     </div>
                                                   ))}
                                                 </div>
                                               ))}
                                               <div className="ml-auto bg-emerald-900/60 px-3 py-1 rounded-lg border border-emerald-500/30">
                                                 <span className="text-[8px] font-black text-emerald-400">PUAN: {calculateOkeyScore(okeyOpenedSets)}</span>
                                               </div>
                                            </div>
                                          )}

                                          {/* User Tiles Rack */}
                                          <div className="flex-1 p-2 bg-[#3e2723] rounded-lg border-t border-[#5d4037] shadow-inner min-h-[7rem] flex items-center justify-center">
                                            <Reorder.Group 
                                              axis="x" 
                                              values={okeyRack} 
                                              onReorder={setOkeyRack} 
                                              className="grid grid-cols-11 grid-rows-2 gap-1 w-full"
                                            >
                                              {okeyRack.map((tile: any) => {
                                                const perler = checkOkeySets(okeyRack);
                                                const isPartOfSet = perler.some((set: any) => set.some((t: any) => t.id === tile.id));
                                                return (
                                                  <Reorder.Item key={tile.id} value={tile} className="cursor-grab active:cursor-grabbing w-full">
                                                    <div className={`w-full aspect-[1/1.5] rounded-sm shadow-[0_2px_0_rgba(0,0,0,0.4)] flex flex-col items-center justify-center border-t border-white/30 border-b-2 border-r border-l border-[#b5a687] transition-all relative ${isPartOfSet ? 'bg-blue-50' : 'bg-[#fffefb]'}`}>
                                                      <span className={`text-[8px] sm:text-[10px] md:text-sm font-black drop-shadow-sm ${tile.color}`}>{tile.value}</span>
                                                      {isPartOfSet && <div className="absolute top-0.5 right-0.5 w-1 h-1 bg-blue-600 rounded-full shadow-sm" />}
                                                    </div>
                                                  </Reorder.Item>
                                                );
                                              })}
                                            </Reorder.Group>
                                          </div>
                                        </div>
                                     </div>
                                  </div>
                                </div>
                              )}


                              {/* 6. VOCABULARY BATAK */}
                              {gameType === 'batak' && (
                                <div className="fixed inset-0 z-[100] bg-emerald-900 flex flex-col animate-in fade-in zoom-in duration-300 overflow-hidden">
                                   {/* Table Cloth Background Texture */}
                                   <div className="absolute inset-0 opacity-[0.03] pointer-events-none bg-[url('https://www.transparenttextures.com/patterns/felt.png')]" />
                                   
                                   {/* Header */}
                                   <div className="flex items-center justify-between px-6 py-4 border-b border-white/5 bg-black/40 backdrop-blur-md z-10">
                                      <button 
                                        onClick={() => { setGameType(null); setShowGames(false); }}
                                        className="p-2 bg-white/5 hover:bg-white/10 rounded-xl transition-all"
                                      >
                                        <ArrowLeft className="w-5 h-5 text-white" />
                                      </button>
                                      <div className="flex flex-col items-center">
                                        <span className="text-[8px] font-black uppercase tracking-[0.25em] text-emerald-400 mb-0.5">PRO BATAK MASASI</span>
                                        <span className="text-white font-black text-xs">SKOR: {batakScores.user}</span>
                                      </div>
                                      <div className="text-white/40 font-black text-[10px]">EL: {14 - batakHand.length}/13</div>
                                   </div>

                                   <div className="flex-1 relative flex flex-col items-center justify-center p-4">
                                      {/* The Table */}
                                   <div className="aspect-square w-full max-w-[320px] mx-auto bg-emerald-800 rounded-full border-[12px] border-emerald-900 shadow-2xl relative flex items-center justify-center p-12">
                                      <div className="absolute inset-0 bg-[radial-gradient(circle,rgba(255,255,255,0.1)_0%,transparent_70%)]" />
                                      
                                      {/* Players Positions */}
                                      <div className="absolute -top-10 left-1/2 -translate-x-1/2 text-white font-black text-[10px] uppercase bg-black/20 px-3 py-1 rounded-full border border-white/10">Bot 2</div>
                                      <div className="absolute top-1/2 -left-12 -translate-y-1/2 -rotate-90 text-white font-black text-[10px] uppercase bg-black/20 px-3 py-1 rounded-full border border-white/10">Bot 1</div>
                                      <div className="absolute top-1/2 -right-12 -translate-y-1/2 rotate-90 text-white font-black text-[10px] uppercase bg-black/20 px-3 py-1 rounded-full border border-white/10">Bot 3</div>
                                      <div className="absolute -bottom-10 left-1/2 -translate-x-1/2 text-white font-black text-[10px] uppercase bg-emerald-500 px-3 py-1 rounded-full border border-white/20 animate-pulse">Sıra Sende</div>

                                      <AnimatePresence>
                                        {batakTable.map((card, i) => {
                                          const isUser = card.player === 0 || !card.player;
                                          const posStyle = card.player === 1 ? 'left-4' : card.player === 2 ? 'top-4' : card.player === 3 ? 'right-4' : 'bottom-4';
                                          return (
                                            <motion.div 
                                              key={i}
                                              initial={{ scale: 0, opacity: 0 }}
                                              animate={{ scale: 1, opacity: 1, rotate: (card.player || 0) * 90 }}
                                              className={`w-12 h-16 md:w-16 md:h-24 bg-white rounded-lg shadow-xl border border-neutral-200 flex flex-col items-center justify-between p-2 absolute ${posStyle}`}
                                            >
                                              <span className={`text-[10px] md:text-xs font-black ${['♥','♦'].includes(card.suit) ? 'text-red-500' : 'text-neutral-900'}`}>{card.suit}</span>
                                              <span className="text-xs md:text-base font-black text-neutral-900">{card.value}</span>
                                            </motion.div>
                                          );
                                        })}
                                      </AnimatePresence>
                                      {batakTable.length === 0 && <span className="text-emerald-400/30 font-black uppercase text-[10px] tracking-widest text-center">Batak Masası<br/>Koz: {batakKoz}</span>}
                                   </div>

                                   <div className="flex justify-between items-center px-4">
                                      <div className="flex space-x-4">
                                         <div className="text-white">
                                            <p className="text-[10px] font-black uppercase opacity-50">Sen</p>
                                            <p className="text-lg font-black">{batakScores.user}</p>
                                         </div>
                                         <div className="text-white opacity-40">
                                            <p className="text-[10px] font-black uppercase">Botlar</p>
                                            <p className="text-lg font-black">{batakScores.ai1 + batakScores.ai2 + batakScores.ai3}</p>
                                         </div>
                                      </div>
                                      <div className="text-emerald-400 font-black text-[10px] uppercase bg-black/20 px-3 py-1 rounded-full">
                                         El: {14 - batakHand.length}/13
                                      </div>
                                   </div>

                                   {/* Gating Quiz */}
                                   <AnimatePresence>
                                      {batakStatus === 'quiz' && batakTarget && (
                                        <motion.div 
                                          initial={{ opacity: 0, scale: 0.95 }}
                                          animate={{ opacity: 1, scale: 1 }}
                                          exit={{ opacity: 0, scale: 0.95 }}
                                          className="absolute z-50 bg-white p-4 md:p-6 rounded-[2rem] shadow-2xl border-4 border-emerald-500 space-y-4 max-w-[90vw]"
                                        >
                                          <div className="text-center">
                                            <p className="text-[10px] font-black text-emerald-600 uppercase">Kart Atmak İçin Anlamını Seç:</p>
                                            <h5 className="font-black text-neutral-900 uppercase">{batakTarget.word}</h5>
                                          </div>
                                          <div className="grid grid-cols-2 gap-2">
                                            {batakOptions.map((opt, i) => (
                                              <button 
                                                key={i}
                                                onClick={() => {
                                                  if (opt.isCorrect) {
                                                    setBatakStatus('playing');
                                                    confetti({ particleCount: 15, colors: ['#10b981'] });
                                                  } else {
                                                    setBatakStatus('waiting');
                                                    setBatakTarget(null);
                                                    setCelebration({ text: "Yanlış Hamle!", visible: true });
                                                    setTimeout(() => setCelebration({ text: "", visible: false }), 2000);
                                                  }
                                                }}
                                                className="p-3 bg-neutral-50 rounded-xl font-bold text-[10px] uppercase border border-neutral-200 hover:border-emerald-500 transition-all"
                                              >
                                                {opt.text}
                                              </button>
                                            ))}
                                          </div>
                                        </motion.div>
                                      )}
                                   </AnimatePresence>

                                   {/* The Hand */}
                                   <div className="flex flex-wrap justify-center gap-1 mt-auto pb-[max(1.5rem,env(safe-area-inset-bottom))] px-2">
                                      {batakHand.map((card, i) => (
                                        <motion.button 
                                          key={i}
                                          whileHover={{ y: -15, scale: 1.1 }}
                                          onClick={() => {
                                            if (batakStatus === 'playing') {
                                              setBatakTable([...batakTable, card]);
                                              setBatakHand(batakHand.filter((_, idx) => idx !== i));
                                              setBatakStatus('waiting');
                                              setBatakTarget(null);
                                              setMatchingScore(prev => prev + 100);
                                              if (batakTable.length >= 3) {
                                                setTimeout(() => setBatakTable([]), 1500);
                                              }
                                            } else if (batakStatus === 'waiting') {
                                              const target = currentVocab[Math.floor(Math.random() * currentVocab.length)];
                                              const others = currentVocab.filter(v => v.id !== target.id).sort(() => Math.random() - 0.5).slice(0, 3);
                                              const options = [{ text: target.translation, isCorrect: true }, ...others.map(o => ({ text: o.translation, isCorrect: false }))].sort(() => Math.random() - 0.5);
                                              setBatakTarget(target);
                                              setBatakOptions(options);
                                              setBatakStatus('quiz');
                                            }
                                          }}
                                          className={`w-11 h-16 md:w-16 md:h-24 bg-white rounded-lg shadow-md border flex flex-col items-center justify-between p-1.5 transition-all ${
                                            batakStatus === 'playing' ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-neutral-200'
                                          }`}
                                        >
                                          <span className={`text-[8px] md:text-[10px] font-black ${['♥','♦'].includes(card.suit) ? 'text-red-500' : 'text-neutral-900'}`}>{card.suit}</span>
                                          <span className="text-sm md:text-lg font-black text-neutral-900">{card.value}</span>
                                          <span className={`text-[8px] md:text-[10px] font-black self-end ${['♥','♦'].includes(card.suit) ? 'text-red-500' : 'text-neutral-900'}`}>{card.suit}</span>
                                        </motion.button>
                                      ))}
                                   </div>
                                </div>
                              </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
    </>
  );
}
