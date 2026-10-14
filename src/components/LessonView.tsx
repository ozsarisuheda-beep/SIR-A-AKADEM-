import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import confetti from 'canvas-confetti';
import { db, auth, handleFirestoreError, OperationType, updateUserProgress, updateStudyTime, getContentVersions, isQuotaExceeded, updateContentVersion, fetchExistingCourseQuestions } from '../firebase';
import { collection, collectionGroup, getDocs, getDocsFromCache, getDocsFromServer, query, orderBy, limit, where, doc, updateDoc, onSnapshot, deleteDoc } from 'firebase/firestore';
import { Course, Lesson, Question, Vocabulary, Test } from '../types';
import { ChevronRight, Play, BookOpen, Book, HelpCircle, CheckCircle, XCircle, ArrowLeft, Brain, BrainCircuit, Languages, Sparkles, Gamepad2, ChevronLeft, RefreshCw, Clock, Maximize2, Palette, Trophy, AlertCircle, Info, Volume2, Headphones, Smartphone, ShieldCheck, Cpu, FileUp, Loader2, Trash2, Edit3, X, Layers, Bot, User, ChevronDown, ChevronUp, Scan, ScanText, Presentation, Lock } from 'lucide-react';
import { motion, AnimatePresence, Reorder } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import TestPlayer from './TestPlayer';
import { useSession } from '../hooks/useSession';
import { useTheme, THEMES } from '../context/ThemeContext';
import { formatExamText as formatExamTextUtil } from '../lib/textUtils';
import { getYoutubeTranscript, generateQuestionsFromContent, extractTextFromImages, extractQuestionsFromImage, generateMaterialsFromContent, generateQuestionsFromImages, translateAndDetectLanguage } from '../services/geminiService';
import { EXAM_TYPES, QUESTION_STYLES, UPLOADER_MODELS, TRIAL_TYPES } from '../constants';
import { addDoc, writeBatch, serverTimestamp, getDoc, setDoc } from 'firebase/firestore';
import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import { SelfImprovementWorkshop } from './SelfImprovementWorkshop';
import { LessonSlideshow } from './LessonSlideshow';

// PDF.js worker setup
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.mjs`;

const GRAMMAR_SYMBOLS: { [key: string]: string } = {
  "Fiil": "🏃 Fiil",
  "İsim": "🏷️ İsim",
  "Phrasal Verb": "🔄 Phrasal Verb",
  "Sıfat Tamlaması": "✨ Sıfat Tamlaması",
  "İsim Tamlaması": "📝 İsim Tamlaması",
  "Cümle": "💬 Cümle",
  "Sıfat": "🎨 Sıfat",
  "Zarf": "⚡ Zarf",
  "Kişisel": "👤 Kişisel",
  "Genel": "📚 Genel"
};

const GRAMMAR_STYLES: { [key: string]: string } = {
  "Fiil": "bg-emerald-50 text-emerald-600 border border-emerald-100",
  "İsim": "bg-blue-50 text-blue-600 border border-blue-100",
  "Phrasal Verb": "bg-purple-50 text-purple-600 border border-purple-100",
  "Sıfat Tamlaması": "bg-amber-50 text-amber-600 border border-amber-100",
  "İsim Tamlaması": "bg-pink-50 text-pink-600 border border-pink-100",
  "Cümle": "bg-sky-50 text-sky-600 border border-sky-100",
  "Sıfat": "bg-rose-50 text-rose-600 border border-rose-100",
  "Zarf": "bg-violet-50 text-violet-600 border border-violet-100",
  "Kişisel": "bg-neutral-50 text-neutral-600 border border-neutral-100",
  "Genel": "bg-neutral-50 text-neutral-600 border border-neutral-100"
};

const GRAMMAR_EMOJIS: { [key: string]: string } = {
  "Fiil": "🏃",
  "İsim": "🏷️",
  "Phrasal Verb": "🔄",
  "Sıfat Tamlaması": "✨",
  "İsim Tamlaması": "📝",
  "Cümle": "💬",
  "Sıfat": "🎨",
  "Zarf": "⚡",
  "Kişisel": "👤",
  "Genel": "📚"
};

const getGrammarCategoryStyles = (cat: string) => {
  if (!cat) return "bg-neutral-50 text-neutral-600 border border-neutral-100";
  const normalized = cat.trim().toLowerCase();
  if (normalized === 'verb' || normalized === 'fiil') return GRAMMAR_STYLES['Fiil'];
  if (normalized === 'noun' || normalized === 'isim') return GRAMMAR_STYLES['İsim'];
  if (normalized.includes('phrasal') || normalized.includes('phresal')) return GRAMMAR_STYLES['Phrasal Verb'];
  if (normalized.includes('sıfat tamlaması') || normalized.includes('adjective phrase')) return GRAMMAR_STYLES['Sıfat Tamlaması'];
  if (normalized.includes('isim tamlaması') || normalized.includes('noun phrase')) return GRAMMAR_STYLES['İsim Tamlaması'];
  if (normalized === 'sentence' || normalized === 'cümle') return GRAMMAR_STYLES['Cümle'];
  if (normalized === 'adjective' || normalized === 'sıfat') return GRAMMAR_STYLES['Sıfat'];
  if (normalized === 'adverb' || normalized === 'zarf') return GRAMMAR_STYLES['Zarf'];
  if (normalized === 'word' || normalized === 'kelime') return "bg-blue-50 text-blue-600 border border-blue-100";
  return GRAMMAR_STYLES[cat] || "bg-neutral-50 text-neutral-600 border border-neutral-100";
};

const getGrammarCategoryEmoji = (cat: string) => {
  if (!cat) return "👤";
  const normalized = cat.trim().toLowerCase();
  if (normalized === 'verb' || normalized === 'fiil') return "🏃";
  if (normalized === 'noun' || normalized === 'isim') return "🏷️";
  if (normalized.includes('phrasal') || normalized.includes('phresal')) return "🔄";
  if (normalized.includes('sıfat tamlaması') || normalized.includes('adjective phrase')) return "✨";
  if (normalized.includes('isim tamlaması') || normalized.includes('noun phrase')) return "📝";
  if (normalized === 'sentence' || normalized === 'cümle') return "💬";
  if (normalized === 'adjective' || normalized === 'sıfat') return "🎨";
  if (normalized === 'adverb' || normalized === 'zarf') return "⚡";
  if (normalized === 'word' || normalized === 'kelime') return "🏷️";
  return GRAMMAR_EMOJIS[cat] || "👤";
};

const getGrammarCategorySymbol = (cat: string) => {
  if (!cat) return "👤 Kişisel";
  const normalized = cat.trim().toLowerCase();
  if (normalized === 'verb' || normalized === 'fiil') return "🏃 Fiil";
  if (normalized === 'noun' || normalized === 'isim') return "🏷️ İsim";
  if (normalized.includes('phrasal') || normalized.includes('phresal')) return "🔄 Phrasal Verb";
  if (normalized.includes('sıfat tamlaması') || normalized.includes('adjective phrase')) return "✨ Sıfat Tamlaması";
  if (normalized.includes('isim tamlaması') || normalized.includes('noun phrase')) return "📝 İsim Tamlaması";
  if (normalized === 'sentence' || normalized === 'cümle') return "💬 Cümle";
  if (normalized === 'adjective' || normalized === 'sıfat') return "🎨 Sıfat";
  if (normalized === 'adverb' || normalized === 'zarf') return "⚡ Zarf";
  if (normalized === 'word' || normalized === 'kelime') return "🏷️ Kelime";
  return GRAMMAR_SYMBOLS[cat] || `👤 ${cat}`;
};

interface LessonViewProps {
  course: Course;
  lesson: Lesson;
  userProfile: any;
  onBack: () => void;
  onSelectLesson: (l: Lesson) => void;
  initialTestId?: string;
}

export interface ParsedExample {
  en: string;
  tr: string | null;
  note?: string | null;
}

export function parseExample(exampleStr?: string): ParsedExample {
  if (!exampleStr) return { en: '', tr: null, note: null };
  const str = exampleStr.trim();
  
  let en = '';
  let tr: string | null = null;
  let note: string | null = null;
  
  // Extract brackets note: [Öğreti Notu: ...]
  let temp = str;
  const bracketMatch = temp.match(/\[([^\]]+)\]$/);
  if (bracketMatch) {
    note = bracketMatch[1].trim();
    temp = temp.replace(/\[[^\]]+\]$/, '').trim();
  }
  
  // Pattern 1: English (Turkish) or English(Turkish)
  const parenMatch = temp.match(/(.*?)\(([^)]+)\)\s*$/);
  if (parenMatch) {
    en = parenMatch[1].trim();
    tr = parenMatch[2].trim();
  } else if (temp.includes(' / ')) {
    // Pattern 2: English / Turkish
    const parts = temp.split(' / ');
    en = parts[0].trim();
    tr = parts[1].trim();
  } else if (temp.includes(' - ')) {
    // Pattern 3: English - Turkish
    const parts = temp.split(' - ');
    if (parts.length === 2 && parts[0].length > 3 && parts[1].length > 3) {
      en = parts[0].trim();
      tr = parts[1].trim();
    } else {
      en = temp;
    }
  } else if (temp.includes(' : ')) {
    // Pattern 4: English : Turkish
    const parts = temp.split(' : ');
    if (parts.length === 2 && parts[0].length > 3 && parts[1].length > 3) {
      en = parts[0].trim();
      tr = parts[1].trim();
    } else {
      en = temp;
    }
  } else {
    en = temp;
  }
  
  return {
    en,
    tr,
    note
  };
}

export default function LessonView({ course, lesson, userProfile, onBack, onSelectLesson, initialTestId }: LessonViewProps) {
  const [currentLesson, setCurrentLesson] = useState<Lesson>(lesson);

  const isShortcut = !!((currentLesson?.isShortcut && currentLesson?.shortcutTo) || (lesson?.isShortcut && lesson?.shortcutTo));
  const activeCourseId = isShortcut ? (currentLesson?.shortcutTo?.courseId || lesson?.shortcutTo!.courseId) : course.id;
  const activeLessonId = isShortcut ? (currentLesson?.shortcutTo?.lessonId || lesson?.shortcutTo!.lessonId) : lesson.id;

  const isFetchingRef = useRef(false);
  const lastFetchedLessonIdRef = useRef<string | null>(null);

  useSession(course.id, lesson.id, lesson.title);
  const { theme, setThemeById, currentThemeId } = useTheme();

  const [questions, setQuestions] = useState<Question[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_questions_${activeLessonId}`) || localStorage.getItem(`cache_questions_${lesson.id}`);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [tests, setTests] = useState<Test[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_tests_${activeLessonId}`) || localStorage.getItem(`cache_tests_${lesson.id}`) || (lesson.shortcutTo?.lessonId ? localStorage.getItem(`cache_tests_${lesson.shortcutTo.lessonId}`) : null);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [selectedTestId, setSelectedTestId] = useState<string | null>(initialTestId || null);
  const [vocabulary, setVocabulary] = useState<Vocabulary[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_vocab_${activeLessonId}`) || localStorage.getItem(`cache_vocab_${lesson.id}`) || (lesson.shortcutTo?.lessonId ? localStorage.getItem(`cache_vocab_${lesson.shortcutTo.lessonId}`) : null);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [subLessons, setSubLessons] = useState<Lesson[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_sublessons_${activeLessonId}`) || localStorage.getItem(`cache_sublessons_${lesson.id}`) || (lesson.shortcutTo?.lessonId ? localStorage.getItem(`cache_sublessons_${lesson.shortcutTo.lessonId}`) : null);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [flashcards, setFlashcards] = useState<any[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_flashcards_${activeLessonId}`) || localStorage.getItem(`cache_flashcards_${lesson.id}`) || (lesson.shortcutTo?.lessonId ? localStorage.getItem(`cache_flashcards_${lesson.shortcutTo.lessonId}`) : null);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [mnemonics, setMnemonics] = useState<any[]>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`cache_mnemonics_${activeLessonId}`) || localStorage.getItem(`cache_mnemonics_${lesson.id}`) || (lesson.shortcutTo?.lessonId ? localStorage.getItem(`cache_mnemonics_${lesson.shortcutTo.lessonId}`) : null);
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  
  // Personal Content Management State
  const [renamingCardId, setRenamingCardId] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState("");
  const [renamingMnemonicId, setRenamingMnemonicId] = useState<string | null>(null);
  const [newMnemonicTitle, setNewMnemonicTitle] = useState("");
  const [loading, setLoading] = useState(() => {
    if (typeof localStorage !== 'undefined') {
      const savedTests = localStorage.getItem(`cache_tests_${activeLessonId}`) || localStorage.getItem(`cache_tests_${lesson.id}`);
      const savedQs = localStorage.getItem(`cache_questions_${activeLessonId}`) || localStorage.getItem(`cache_questions_${lesson.id}`);
      if (savedTests || savedQs) return false;
    }
    return true;
  });
  const [isPlayingTest, setIsPlayingTest] = useState(!!initialTestId);
  const [isPlayingSlideshow, setIsPlayingSlideshow] = useState(false);
  const [showGames, setShowGames] = useState(false);
  const [workshopSource, setWorkshopSource] = useState<'admin' | 'personal' | null>(null);
  
  // Custom Notebook states
  const [personalNotebooks, setPersonalNotebooks] = useState<{ id: string; name: string }[]>([]);
  const [selectedNotebookId, setSelectedNotebookId] = useState<string>('default');
  const [selectedAdminNotebookId, setSelectedAdminNotebookId] = useState<string>('default');
  const [showAddNotebookModal, setShowAddNotebookModal] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState("");
  const [isTranslatingWord, setIsTranslatingWord] = useState(false);

  const [customWord, setCustomWord] = useState("");
  const [customTranslation, setCustomTranslation] = useState("");
  const [customCategory, setCustomCategory] = useState("Kişisel");
  const [customExample, setCustomExample] = useState("");
  const [isSavingWord, setIsSavingWord] = useState(false);
  const [gameType, setGameType] = useState<'flashcards' | 'matching' | 'lego' | 'quiz' | 'batak' | 'ai_flashcards' | 'ai_mnemonics' | 'okey' | 'slideshow' | null>(null);
  const [batakHand, setBatakHand] = useState<any[]>([]);
  const [okeyRack, setOkeyRack] = useState<any[]>([]);
  const [okeyIndicator, setOkeyIndicator] = useState<any>(null);
  const [okeyOpenedSets, setOkeyOpenedSets] = useState<any[]>([]);
  const [okeyBotSets, setOkeyBotSets] = useState<any[]>([]);
  const [okeyDiscards, setOkeyDiscards] = useState<any[]>([]);
  const [okeyTurn, setOkeyTurn] = useState<number>(0);
  const [okeyCenterCount, setOkeyCenterCount] = useState<number>(0);
  const [okeyStatus, setOkeyStatus] = useState<string>('');
  const [celebration, setCelebration] = useState<{ text: string, visible: boolean }>({ text: '', visible: false });
  const [showHeader, setShowHeader] = useState(true);
  const [isHeaderShrunk, setIsHeaderShrunk] = useState(false);
  const [showStory, setShowStory] = useState(false);
  const [showSelfImprovementWorkshop, setShowSelfImprovementWorkshop] = useState(false);
  const [workshopDefaultTab, setWorkshopDefaultTab] = useState<'cards' | 'podcast' | 'chat'>('cards');
  const [activePodcastToLoad, setActivePodcastToLoad] = useState<any>(null);
  const [showQuickGenerate, setShowQuickGenerate] = useState(false);
  const [quickGenExamType, setQuickGenExamType] = useState('TYT');
  const [quickGenTrialType, setQuickGenTrialType] = useState('BRANCH');
  const [quickGenQuestionCount, setQuickGenQuestionCount] = useState(10);
  const [quickGenModelId, setQuickGenModelId] = useState(UPLOADER_MODELS[0].id);
  const [quickGenSubject, setQuickGenSubject] = useState(course.title);
  const [isQuickGenerating, setIsQuickGenerating] = useState(false);

  // Dedicated AI Topic Summary (Konu Özeti) Modal States
  const [showAiSummaryModal, setShowAiSummaryModal] = useState(false);
  const [summaryPdfFile, setSummaryPdfFile] = useState<File | null>(null);
  const [summaryPastedText, setSummaryPastedText] = useState("");
  const [summaryExamType, setSummaryExamType] = useState("PAEM");
  const [summaryCardCount, setSummaryCardCount] = useState(0);
  const [summaryModelId, setSummaryModelId] = useState(UPLOADER_MODELS[0].id);
  const [summaryUseOcr, setSummaryUseOcr] = useState(false);
  const [summaryNanobanaStyle, setSummaryNanobanaStyle] = useState(true);
  const [isSummaryProcessing, setIsSummaryProcessing] = useState(false);
  const [summaryProgressText, setSummaryProgressText] = useState("");
  const summaryFileInputRef = useRef<HTMLInputElement>(null);

  const [workshopCards, setWorkshopCards] = useState<{id: string, title: string, front: string, back: string, type: 'flashcard' | 'encrypted' | 'story'}[] | undefined>(undefined);
  const [workshopStartIndex, setWorkshopStartIndex] = useState(0);
  const [storyTargetLang, setStoryTargetLang] = useState('tr');
  const [isTranslatingStory, setIsTranslatingStory] = useState(false);
  const [isStoryModeTranslated, setIsStoryModeTranslated] = useState(false);
  const [storyTranslationData, setStoryTranslationData] = useState<{[lang: string]: {[key: number]: string}}>({});
  const [translatedHeadings, setTranslatedHeadings] = useState<{[lang: string]: {[key: number]: string}}>({});
  const [speechRate, setSpeechRate] = useState(1);
  const [selectedText, setSelectedText] = useState('');
  const [selectionTranslation, setSelectionTranslation] = useState('');
  const [selectionExample, setSelectionExample] = useState('');
  const [selectionIsGeneratingExample, setSelectionIsGeneratingExample] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [showSelectionPopup, setShowSelectionPopup] = useState(false);
  const lastSpeechRef = useRef<{ text: string, language: string } | null>(null);
  const [detectedLang, setDetectedLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('TR');
  const [popupPos, setPopupPos] = useState({ x: 0, y: 0 });
  const [isPortrait, setIsPortrait] = useState(typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false);
  const [isPlayingSpeech, setIsPlayingSpeech] = useState(false);
  const [storyOriginalLang, setStoryOriginalLang] = useState('en');

  // Example Translation states
  const [vocabExampleTranslations, setVocabExampleTranslations] = useState<{[vocabId: string]: string}>({});
  const [translatingVocabs, setTranslatingVocabs] = useState<{[vocabId: string]: boolean}>({});

  const translateVocabExample = async (vocabId: string, englishText: string) => {
    if (!hasAiAccess || !englishText || vocabExampleTranslations[vocabId] || translatingVocabs[vocabId]) return;
    
    setTranslatingVocabs(prev => ({ ...prev, [vocabId]: true }));
    try {
      const res = await translateAndDetectLanguage(englishText);
      if (res && res.translation) {
        setVocabExampleTranslations(prev => ({
          ...prev,
          [vocabId]: res.translation
        }));
      }
    } catch (err) {
      console.error("translateVocabExample error:", err);
    } finally {
      setTranslatingVocabs(prev => ({ ...prev, [vocabId]: false }));
    }
  };

  // AI Generation State
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ type: 'info' | 'success' | 'error', message: string } | null>(null);
  const [aiConfig, setAiConfig] = useState<{
    count: number;
    examType: string;
    style: string;
    modelId: string;
    testTitle: string;
    genTypes: ('test' | 'flash' | 'mnemonic' | 'summary' | 'pdf' | 'pptx' | 'visual')[];
    customInstructions?: string;
  }>({
    count: 5,
    examType: 'Genel',
    style: 'MIX',
    modelId: 'gemini-3-flash-preview',
    testTitle: '',
    genTypes: ['test'],
    customInstructions: ''
  });
  const [aiProgress, setAiProgress] = useState<{ current: number, total: number } | null>(null);
  const [aiPartialResults, setAiPartialResults] = useState<{
    items: any[];
    sourceText?: string;
    sourceImages?: string[];
    currentStep: number;
    totalSteps: number;
    examType: string;
    style: string;
    testTitle: string;
    genTypes: ('test' | 'flash' | 'mnemonic' | 'summary' | 'pdf' | 'pptx' | 'visual')[];
    slidesGeneratedThisTurn: boolean;
    freshSlides: any[];
  } | null>(null);
  const [showAiConfig, setShowAiConfig] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualText, setManualText] = useState("");
  const [useVisionAI, setUseVisionAI] = useState(false);
  const [isTabletMode, setIsTabletMode] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const hasAiAccess = useMemo(() => {
    if (isAdmin) return true;
    if (currentLesson?.disableStudentAi) return false;
    return userProfile?.hasAiAccess === true;
  }, [isAdmin, userProfile?.hasAiAccess, currentLesson?.disableStudentAi]);
  const [courseSummaries, setCourseSummaries] = useState<any[]>([]);
  const [showOtherSummariesModal, setShowOtherSummariesModal] = useState(false);
  const [isLoadingOtherSummary, setIsLoadingOtherSummary] = useState(false);
  const [activeExternalSummary, setActiveExternalSummary] = useState<{
    test: any;
    questions: Question[];
  } | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [savedPodcasts, setSavedPodcasts] = useState<any[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Load local saved podcasts
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('sirca_saved_podcasts');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setSavedPodcasts(parsed);
          
          // Sync orphan local podcasts to firestore
          if (userProfile?.uid && parsed.length > 0) {
            import('firebase/firestore').then(({ doc, setDoc }) => {
              parsed.forEach((pod: any) => {
                if (pod.id) setDoc(doc(db, 'users', userProfile.uid, 'podcasts', pod.id), pod, { merge: true }).catch(()=>{});
              });
            });
          }
        } catch(e) {}
      }
    }

    if (userProfile?.uid) {
      const pQuery = query(collection(db, 'users', userProfile.uid, 'podcasts'), limit(50));
      const unsubscribe = onSnapshot(pQuery, (snapshot) => {
        const cloudPods = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        
        // Merge with local storage cache to keep items safe from transient or cloud empty state overrides
        let localPods: any[] = [];
        try {
          const cached = localStorage.getItem('sirca_saved_podcasts');
          if (cached) {
            localPods = JSON.parse(cached);
          }
        } catch(e) {}

        const combinedMap = new Map<string, any>();
        localPods.forEach(p => { if (p && p.id) combinedMap.set(p.id, p); });
        cloudPods.forEach(p => { if (p && p.id) combinedMap.set(p.id, p); });

        const finalizedPods = Array.from(combinedMap.values());
        
        // Manually sort in memory so we don't rely on Firestore index for string dates
        finalizedPods.sort((a: any, b: any) => {
           // since 'id' is generated via Date.now().toString() in SelfImprovementWorkshop
           return parseInt(b.id) - parseInt(a.id);
        });
        
        setSavedPodcasts(finalizedPods);
        if (typeof window !== 'undefined' && finalizedPods.length > 0) {
           localStorage.setItem('sirca_saved_podcasts', JSON.stringify(finalizedPods));
        }
      }, (err) => {
        console.error("Podcasts snapshot error:", err);
      });
      return () => unsubscribe();
    }
  }, [userProfile?.uid]);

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

  useEffect(() => {
    if (userProfile?.uid) {
      const fetchNotebooks = async () => {
        try {
          const { getDocs, collection } = await import('firebase/firestore');
          const snapshot = await getDocs(collection(db, 'users', userProfile.uid, 'personal_notebooks'));
          const fetched = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as any));
          
          const hasDefault = fetched.some(f => f.id === 'default' || f.name.toLowerCase() === 'genel defter');
          const list = hasDefault ? fetched : [{ id: 'default', name: 'Genel Defter' }, ...fetched];
          setPersonalNotebooks(list);
        } catch (e) {
          console.error("Personal notebooks fetch error:", e);
          setPersonalNotebooks([{ id: 'default', name: 'Genel Defter' }]);
        }
      };
      fetchNotebooks();
    } else {
      setPersonalNotebooks([{ id: 'default', name: 'Genel Defter' }]);
    }
  }, [userProfile?.uid]);

  const detectGrammarCategory = (word: string, translation: string, sourceLang: string): string => {
    const wClean = word.trim().toLowerCase();
    const tClean = translation.trim().toLowerCase();
    
    // 1. Sentence/Phrase Check (Cümle)
    const wordCount = wClean.split(/\s+/).length;
    const transWordCount = tClean.split(/\s+/).length;
    
    if (
      wordCount > 3 || 
      transWordCount > 3 || 
      /[.!?]/.test(wClean) ||
      /\b(is|are|was|were|have|has|had|will|can|should|could|must|would)\b/.test(wClean) ||
      /(mı|mi|mu|mü|dir|dir|yordu|iyor|ecek|acak|meli|malı|tı|ti)\b/.test(tClean)
    ) {
      return "Cümle";
    }
    
    // 2. Phrasal Verb (Deyimsel Fiil)
    if ((sourceLang === 'en' && wordCount >= 2 && wordCount <= 3) || (sourceLang === 'tr' && transWordCount >= 2 && transWordCount <= 3)) {
      const engExpr = sourceLang === 'en' ? wClean : tClean;
      const firstWord = engExpr.split(/\s+/)[0];
      const particles = ["up", "down", "out", "in", "off", "on", "away", "back", "over", "into", "through", "about", "after", "by", "along", "ahead", "with", "for", "to"];
      const commonVerbs = ["get", "take", "make", "go", "come", "look", "turn", "set", "break", "run", "cut", "give", "put", "bring", "call", "carry", "keep", "hold", "pick", "show", "play", "catch", "stand", "fall", "layout", "deal", "fill", "point", "check", "wash", "pay", "pass"];
      
      const parts = engExpr.split(/\s+/);
      const endsWithParticle = particles.includes(parts[parts.length - 1]);
      const startsWithVerb = commonVerbs.includes(firstWord) || (firstWord.startsWith('to') && commonVerbs.includes(parts[1]));
      
      if (endsWithParticle || startsWithVerb) {
        return "Phrasal Verb";
      }
    }

    // 3. Verb (Fiil)
    if (
      wClean.startsWith('to ') || 
      tClean.endsWith('mak') || 
      tClean.endsWith('mek') ||
      tClean.endsWith('mak.') ||
      tClean.endsWith('mek.')
    ) {
      return "Fiil";
    }

    // 4. Adjective Phrase (Sıfat Tamlaması)
    if (wordCount === 2 || transWordCount === 2) {
      const engExpr = sourceLang === 'en' ? wClean : tClean;
      const trExpr = sourceLang === 'tr' ? wClean : tClean;
      const firstEng = engExpr.split(/\s+/)[0];
      const firstTr = trExpr.split(/\s+/)[0];
      
      const adjectivesEng = ["good", "bad", "big", "small", "tall", "short", "hot", "cold", "hard", "easy", "new", "old", "fast", "slow", "happy", "sad", "dark", "heavy", "light", "young", "clear", "fresh", "clean", "dirty", "cheap", "expensive", "rich", "poor", "strong", "weak", "beautiful", "handsome", "large", "red", "blue", "green", "white", "black", "yellow"];
      const adjectivesTr = ["güzel", "büyük", "küçük", "zor", "kolay", "hızlı", "yavaş", "genç", "yaşlı", "yeni", "eski", "mutlu", "üzgün", "sıcak", "soğuk", "kırmızı", "mavi", "yeşil", "beyaz", "siyah", "sarı", "temiz", "kirli", "ucuz", "pahalı", "zengin", "fakir", "güçlü", "zayıf"];

      const isEngAdj = firstEng.endsWith('ful') || firstEng.endsWith('less') || firstEng.endsWith('ish') || firstEng.endsWith('ous') || firstEng.endsWith('ive') || firstEng.endsWith('able') || firstEng.endsWith('ible') || adjectivesEng.includes(firstEng);
      const isTrAdj = adjectivesTr.includes(firstTr) || firstTr.endsWith('li') || firstTr.endsWith('lık') || firstTr.endsWith('ci');

      if (isEngAdj || isTrAdj) {
        return "Sıfat Tamlaması";
      }
    }

    // 5. Noun Phrase (İsim Tamlaması)
    if (wordCount >= 2 || transWordCount >= 2) {
      return "İsim Tamlaması";
    }

    // 6. Adverb (Zarf)
    if (wordCount === 1) {
      const engWord = sourceLang === 'en' ? wClean : tClean;
      const trWord = sourceLang === 'tr' ? wClean : tClean;
      const commonAdverbs = ["never", "always", "sometimes", "often", "very", "too", "here", "there", "now", "then", "soon", "already", "still", "well"];
      if (engWord.endsWith('ly') || commonAdverbs.includes(engWord) || trWord === "asla" || trWord === "her zaman" || trWord === "bazen" || trWord === "sık sık" || trWord === "hiç") {
        return "Zarf";
      }
    }

    // 7. Adjective (Sıfat)
    if (wordCount === 1) {
      const engWord = sourceLang === 'en' ? wClean : tClean;
      const trWord = sourceLang === 'tr' ? wClean : tClean;
      const adjectivesEng = ["good", "bad", "big", "small", "tall", "short", "hot", "cold", "hard", "easy", "new", "old", "fast", "slow", "happy", "sad", "dark", "heavy", "light", "young", "clear", "fresh", "clean", "dirty", "cheap", "expensive", "rich", "poor", "strong", "weak", "beautiful", "handsome", "large", "red", "blue", "green", "white", "black", "yellow"];
      const adjectivesTr = ["güzel", "büyük", "küçük", "zor", "kolay", "hızlı", "yavaş", "genç", "yaşlı", "yeni", "eski", "mutlu", "üzgün", "sıcak", "soğuk", "kırmızı", "mavi", "yeşil", "beyaz", "siyah", "sarı", "temiz", "kirli", "ucuz", "pahalı", "zengin", "fakir", "güçlü", "zayıf"];

      if (engWord.endsWith('ful') || engWord.endsWith('less') || engWord.endsWith('ish') || engWord.endsWith('ous') || engWord.endsWith('ive') || engWord.endsWith('able') || engWord.endsWith('ible') || adjectivesEng.includes(engWord) || adjectivesTr.includes(trWord)) {
        return "Sıfat";
      }
    }

    // 8. Noun (İsim)
    return "İsim";
  };

  const generateSmartExample = (word: string, category: string): string => {
    const w = word.trim();
    const wLower = w.toLowerCase();
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

    switch (category) {
      case "Fiil":
        const cleanVerb = wLower.startsWith('to ') ? w.substring(3).trim() : w;
        return `She decided to ${cleanVerb} the task as soon as possible.`;
      case "İsim":
        return `The ${wLower} plays a crucial role in our daily operations.`;
      case "Sıfat":
        return `It is a very ${wLower} concept for everyone in the group to understand.`;
      case "Zarf":
        return `He carried out the entire investigation extremely ${wLower}.`;
      case "Phrasal Verb":
        return `We need to ${wLower} before making a final decision.`;
      case "Cümle":
        return cap(w);
      case "Sıfat Tamlaması":
        return `We must analyze this ${wLower} thoroughly before proceeding.`;
      case "İsim Tamlaması":
        return `The dynamic aspect of the ${wLower} remains highly influential.`;
      default:
        return `How can we use the word "${wLower}" in a real sentence?`;
    }
  };

  const getExampleFromDictDataForCategory = (data: any, cat: string): string => {
    if (!data || !Array.isArray(data) || !data[0]) return '';
    
    const targetPosList: string[] = [];
    if (cat === 'Fiil') targetPosList.push('verb');
    else if (cat === 'İsim') targetPosList.push('noun');
    else if (cat === 'Sıfat') targetPosList.push('adjective');
    else if (cat === 'Zarf') targetPosList.push('adverb');

    if (targetPosList.length > 0) {
      const meanings = data[0].meanings || [];
      const matchedMeaning = meanings.find((m: any) => 
        targetPosList.includes((m.partOfSpeech || '').toLowerCase())
      );
      if (matchedMeaning) {
        for (const def of matchedMeaning.definitions || []) {
          if (def.example) {
            return def.example.charAt(0).toUpperCase() + def.example.slice(1);
          }
        }
      }
    }
    return '';
  };

  const fetchExampleAndCategory = async (englishWord: string, fallbackCategory: string): Promise<{ example: string; category: string; rawData: any }> => {
    try {
      const cleanWord = englishWord.trim().toLowerCase().replace(/^(to\s+)/i, '');
      if (cleanWord.split(/\s+/).length <= 2) {
        const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`);
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr) && arr[0]) {
            let foundExample = '';
            let dictCategory = fallbackCategory;

            // Map fallbackCategory to dictionary parts of speech
            const targetPosList: string[] = [];
            if (fallbackCategory === 'Fiil') targetPosList.push('verb');
            else if (fallbackCategory === 'İsim') targetPosList.push('noun');
            else if (fallbackCategory === 'Sıfat') targetPosList.push('adjective');
            else if (fallbackCategory === 'Zarf') targetPosList.push('adverb');

            // Find matching part of speech meaning
            let matchedMeaning = null;
            if (targetPosList.length > 0) {
              matchedMeaning = (arr[0].meanings || []).find((m: any) => 
                targetPosList.includes((m.partOfSpeech || '').toLowerCase())
              );
            }

            if (matchedMeaning) {
              const pos = (matchedMeaning.partOfSpeech || '').toLowerCase();
              if (pos === 'verb') dictCategory = 'Fiil';
              else if (pos === 'noun') dictCategory = 'İsim';
              else if (pos === 'adjective') dictCategory = 'Sıfat';
              else if (pos === 'adverb') dictCategory = 'Zarf';

              for (const def of matchedMeaning.definitions || []) {
                if (def.example) {
                  foundExample = def.example;
                  break;
                }
              }
            } else {
              // Fail-safe: if no exact POS match, check if the fallbackCategory is Verb/Noun and keep it
              // while taking the first definition's example from the dictionary as context
              const meanings = arr[0].meanings || [];
              for (const meaning of meanings) {
                for (const def of meaning.definitions || []) {
                  if (def.example) {
                    foundExample = def.example;
                    break;
                  }
                }
                if (foundExample) break;
              }

              const textCategories = ["Fiil", "İsim", "Sıfat", "Zarf", "Phrasal Verb", "Cümle", "Sıfat Tamlaması", "İsim Tamlaması"];
              if (fallbackCategory === 'Kelime' || fallbackCategory === 'Diğer' || fallbackCategory === 'Kişisel') {
                const firstMeaning = meanings[0];
                if (firstMeaning) {
                  const pos = (firstMeaning.partOfSpeech || '').toLowerCase();
                  if (pos === 'verb') dictCategory = 'Fiil';
                  else if (pos === 'noun') dictCategory = 'İsim';
                  else if (pos === 'adjective') dictCategory = 'Sıfat';
                  else if (pos === 'adverb') dictCategory = 'Zarf';
                }
              }
            }

            return {
              example: foundExample ? (foundExample.charAt(0).toUpperCase() + foundExample.slice(1)) : '',
              category: dictCategory,
              rawData: arr
            };
          }
        }
      }
    } catch (e) {
      console.warn("api.dictionaryapi.dev fetch error:", e);
    }
    return { example: '', category: fallbackCategory, rawData: null };
  };

  const generateSmartExampleWithTeaching = async (word: string, category: string, translation: string, dictionaryData?: any): Promise<string> => {
    const w = word.trim();
    const wLower = w.toLowerCase();
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    
    // 1. Get english example
    let enExample = '';
    if (dictionaryData) {
      enExample = getExampleFromDictDataForCategory(dictionaryData, category);
    }
    if (!enExample) {
      // Fallback generator
      switch (category) {
        case "Fiil":
          const cleanVerb = wLower.startsWith('to ') ? wLower.substring(3).trim() : wLower;
          enExample = `She decided to ${cleanVerb} the task as soon as possible.`;
          break;
        case "İsim":
          enExample = `The ${wLower} plays a crucial role in our daily operations.`;
          break;
        case "Sıfat":
          enExample = `It is a very ${wLower} concept for everyone in the group to understand.`;
          break;
        case "Zarf":
          enExample = `He carried out the entire investigation extremely ${wLower}.`;
          break;
        case "Phrasal Verb":
          enExample = `We need to ${wLower} before making a final decision.`;
          break;
        case "Cümle":
          enExample = cap(word);
          break;
        case "Sıfat Tamlaması":
          enExample = `We must analyze this ${wLower} thoroughly before proceeding.`;
          break;
        case "İsim Tamlaması":
          enExample = `The dynamic aspect of the ${wLower} remains highly influential.`;
          break;
        default:
          enExample = `How can we use the word "${wLower}" in a real sentence?`;
          break;
      }
    }
    
    // 2. Fetch Translation of that English sentence using Translate API (GTX)
    let trExample = '';
    try {
      const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(enExample)}`;
      const res = await fetch(transUrl);
      const data = await res.json();
      if (data && data[0]) {
        trExample = data[0].map((s: any) => s[0] || '').join('').trim();
      }
    } catch (e) {
      console.error("Error translating example:", e);
    }
    if (!trExample) {
      trExample = "Örnek cümlenin Türkçe çevirisine şu an ulaşılamıyor.";
    }
    
    // 3. Generate "Öğreti Notu" (Instructional note) using dictionaryData or standard template
    let phoneticStr = '';
    let synonymsStr = '';
    
    if (dictionaryData && Array.isArray(dictionaryData) && dictionaryData[0]) {
      const item = dictionaryData[0];
      phoneticStr = item.phonetic || (item.phonetics && item.phonetics.find((p: any) => p.text)?.text) || '';
      
      const synonymsSet = new Set<string>();
      if (item.meanings) {
        for (const m of item.meanings) {
          if (m.synonyms) {
            m.synonyms.forEach((syn: string) => {
              if (synonymsSet.size < 3) synonymsSet.add(syn);
            });
          }
        }
      }
      if (synonymsSet.size > 0) {
        synonymsStr = Array.from(synonymsSet).join(', ');
      }
    }
    
    let note = '';
    if (category === 'Cümle') {
      note = `Çeviri Analizi: "${w}" yapısı Türkçe karşılığı ile eşleştirilmiştir. Cümle bazlı pratikler için mükemmeldir.`;
    } else {
      const phoneticPart = phoneticStr ? ` Okunuş: ${phoneticStr} |` : '';
      const synonymPart = synonymsStr ? ` Eş Anlamlılar: ${synonymsStr} |` : '';
      const categoryLabel = category.toUpperCase();
      note = `Dilbilgisi Rehberi: [${wLower}] kelimesi bu cümlede bir ${categoryLabel} olarak yer alır.${phoneticPart}${synonymPart} Anlamı: "${translation}".`;
    }
    
    return `${enExample} / ${trExample} [Öğreti Notu: ${note}]`;
  };

  // Real-time translation as the user writes, with 650ms debounce
  useEffect(() => {
    if (!customWord.trim()) {
      setCustomTranslation("");
      setCustomCategory("Kişisel");
      setCustomExample("");
      return;
    }

    const timer = setTimeout(async () => {
      setIsTranslatingWord(true);
      try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(customWord.trim())}`;
        const response = await fetch(url);
        const data = await response.json();
        
        if (data && data[0]) {
          const detected = (data[2] || 'en').toLowerCase();
          let translationText = data[0].map((s: any) => s[0] || '').join('');
          
          let sourceLang = detected;
          let targetLang = 'tr';

          if (detected === 'tr') {
            const flipUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(customWord.trim())}`;
            const flipResponse = await fetch(flipUrl);
            const flipData = await flipResponse.json();
            if (flipData && flipData[0]) {
              translationText = flipData[0].map((s: any) => s[0] || '').join('');
            }
            sourceLang = 'tr';
            targetLang = 'en';
          } else {
            sourceLang = 'en';
            targetLang = 'tr';
          }

          const cleanedTranslation = translationText.replace(/<\/?[^>]+(>|$)/g, "").trim();
          setCustomTranslation(cleanedTranslation);

          // Auto-detect grammar category
          const detectedCat = detectGrammarCategory(customWord.trim(), cleanedTranslation, sourceLang);
          setCustomCategory(detectedCat);

          // Fetch dictionary example and generate educational note using our teaching model
          const englishWord = sourceLang === 'en' ? customWord.trim() : cleanedTranslation;
          const dictRes = await fetchExampleAndCategory(englishWord, detectedCat);
          const finalExample = await generateSmartExampleWithTeaching(
            englishWord,
            detectedCat,
            cleanedTranslation,
            dictRes.rawData
          );
          setCustomExample(finalExample);
        }
      } catch (e: any) {
        console.error("Auto translate error in LessonView:", e);
      } finally {
        setIsTranslatingWord(false);
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [customWord]);

  const addNewNotebook = async (name: string) => {
    if (!name.trim() || !userProfile?.uid) return;
    try {
      const { addDoc, collection, serverTimestamp } = await import('firebase/firestore');
      const data = {
        name: name.trim(),
        createdAt: serverTimestamp()
      };
      const docRef = await addDoc(collection(db, 'users', userProfile.uid, 'personal_notebooks'), data);
      const newBook = { id: docRef.id, name: name.trim() };
      setPersonalNotebooks(prev => [...prev, newBook]);
      setSelectedNotebookId(docRef.id);
      setCelebration({ text: "Defter başarıyla oluşturuldu!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
    } catch (e) {
      console.error("addNewNotebook failed", e);
    }
  };

  const deleteNotebook = async (id: string) => {
    if (id === 'default') {
      alert("Varsayılan defter silinemez.");
      return;
    }
    if (!window.confirm("Bu defteri silmek istediğinize emin misiniz? Defterin içindeki kelimeler silinmez, Genel Defter'e aktarılır.")) return;
    try {
      const { doc, deleteDoc, writeBatch, collection, getDocs, query, where } = await import('firebase/firestore');
      
      const batch = writeBatch(db);
      const pSnapshot = await getDocs(query(
        collection(db, 'users', userProfile.uid, 'personal_vocabulary'), 
        where('notebookId', '==', id)
      ));
      
      pSnapshot.docs.forEach((docSnap) => {
        batch.update(docSnap.ref, { notebookId: 'default', notebookName: 'Genel Defter' });
      });
      await batch.commit();

      await deleteDoc(doc(db, 'users', userProfile.uid, 'personal_notebooks', id));
      
      setPersonalNotebooks(prev => prev.filter(b => b.id !== id));
      setVocabulary(p => p.map(vocab => {
        if (vocab.isPersonal && vocab.notebookId === id) {
          return { ...vocab, notebookId: 'default', notebookName: 'Genel Defter' };
        }
        return vocab;
      }));
      
      if (selectedNotebookId === id) {
        setSelectedNotebookId('default');
      }
      setCelebration({ text: "Defter silindi, kelimeler Genel Defter'e aktarıldı.", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2500);
    } catch (e) {
      console.error("deleteNotebook failed", e);
    }
  };

  const renameNotebook = async (id: string, newName: string) => {
    if (!newName.trim() || !userProfile?.uid) return;
    if (id === 'default') {
      alert("Varsayılan defterin adı değiştirilemez.");
      return;
    }
    try {
      const { doc, updateDoc, writeBatch, collection, getDocs, query, where } = await import('firebase/firestore');
      
      // Update notebook document
      await updateDoc(doc(db, 'users', userProfile.uid, 'personal_notebooks', id), {
        name: newName.trim()
      });

      // Update vocabularies inside that notebook in Firestore via batch
      const batch = writeBatch(db);
      const pSnapshot = await getDocs(query(
        collection(db, 'users', userProfile.uid, 'personal_vocabulary'), 
        where('notebookId', '==', id)
      ));
      
      pSnapshot.docs.forEach((docSnap) => {
        batch.update(docSnap.ref, { notebookName: newName.trim() });
      });
      await batch.commit();

      // Update state
      setPersonalNotebooks(prev => prev.map(b => b.id === id ? { ...b, name: newName.trim() } : b));
      setVocabulary(p => p.map(vocab => {
        if (vocab.isPersonal && vocab.notebookId === id) {
          return { ...vocab, notebookName: newName.trim() };
        }
        return vocab;
      }));

      setCelebration({ text: "Defter adı güncellendi!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
    } catch (e) {
      console.error("renameNotebook failed", e);
      alert("Defter adı güncellenirken bir hata oluştu: " + e);
    }
  };

  const saveGeneratedQuestionsToFirebase = async (
    allGeneratedItems: any[], 
    freshSlides: any[], 
    slidesGeneratedThisTurn: boolean
  ) => {
    const batchWriter = writeBatch(db);
    let testDocId: string | null = null;
    let summaryDocId: string | null = null;
    let slideshowDocId: string | null = null;

    const presentationTitle = aiConfig.testTitle.trim() || `${currentLesson.title} Slayt Sunumu`;

    if (slidesGeneratedThisTurn && freshSlides.length > 0) {
      setAiStatus({ type: 'info', message: 'Sunum şeması ders içeriğine işleniyor...' });
      
      const docRef = doc(db, 'courses', course.id, 'lessons', currentLesson.id);
      await updateDoc(docRef, { 
        slides: freshSlides,
        slidesTitle: presentationTitle
      });

      const testsColl = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'tests');
      const testDoc = doc(testsColl);
      slideshowDocId = testDoc.id;

      batchWriter.set(testDoc, {
        title: presentationTitle,
        order: tests.length,
        createdAt: serverTimestamp(),
        createdBy: userProfile?.uid || 'anonymous',
        isAI: true,
        isSlideshow: true,
        slides: freshSlides
      });
    }

    if (allGeneratedItems.length > 0) {
      setAiStatus({ type: 'info', message: `${allGeneratedItems.length} adet içerik kaydediliyor...` });

      if (aiConfig.genTypes.includes('test')) {
        const testsColl = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'tests');
        const testDoc = doc(testsColl);
        testDocId = testDoc.id;
        
        const suggestedTitle = aiConfig.testTitle.trim() || `${aiConfig.examType} Tarama Sınavı (${new Date().toLocaleDateString('tr-TR')} ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })})`;

        batchWriter.set(testDoc, {
          title: suggestedTitle,
          order: tests.length + (slideshowDocId ? 1 : 0),
          createdAt: serverTimestamp(),
          createdBy: userProfile?.uid || 'anonymous',
          isAI: true
        });
      }

      if (aiConfig.genTypes.includes('summary')) {
        const testsColl = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'tests');
        const testDoc = doc(testsColl);
        summaryDocId = testDoc.id;
        
        const suggestedTitle = aiConfig.testTitle.trim() || `${aiConfig.examType} Konu Özeti (Nokta Atışı Bilgiler) (${new Date().toLocaleDateString('tr-TR')} ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })})`;

        batchWriter.set(testDoc, {
          title: suggestedTitle,
          order: tests.length + (slideshowDocId ? 1 : 0) + (testDocId ? 1 : 0),
          createdAt: serverTimestamp(),
          createdBy: userProfile?.uid || 'anonymous',
          isAI: true,
          isSummary: true
        });
      }

      allGeneratedItems.forEach((item, idx) => {
        const type = item._genType || 'test';
        const collPath = (type === 'test' || type === 'summary') ? 'questions' : (type === 'flash' ? 'flashcards' : 'mnemonics');
        const targetColl = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, collPath);
        const newDocRef = doc(targetColl);
        
        const { _genType, ...restItem } = item;
        
        const data: any = {
          ...restItem,
          courseId: course.id,
          lessonId: currentLesson.id,
          order: (type === 'test' || type === 'summary') ? questions.length + idx : (type === 'flash' ? flashcards.length + idx : mnemonics.length + idx),
          createdAt: serverTimestamp(),
          createdBy: userProfile?.uid || 'anonymous',
          isAI: true
        };
        
        if (type === 'test') {
          data.testId = testDocId;
          if (data.text) data.text = formatExamTextUtil(data.text);
          if (data.options) data.options = data.options.map((o: string) => formatExamTextUtil(o));
          if (data.explanation) data.explanation = formatExamTextUtil(data.explanation);
        } else if (type === 'summary') {
          data.testId = summaryDocId;
          data.isSummary = true;
          if (data.text) data.text = formatExamTextUtil(data.text);
          if (data.explanation) data.explanation = formatExamTextUtil(data.explanation);
        }
        
        batchWriter.set(newDocRef, data);
      });
    }

    await batchWriter.commit();

    await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
    
    try {
      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 }
      });
    } catch (conErr) {
      console.warn("Confetti failed:", conErr);
    }

    const succMsg = slidesGeneratedThisTurn 
      ? 'Ders şeması, PDF, PPTX ve şematik içerikler başarıyla üretildi!'
      : `${allGeneratedItems.length} adet içerik başarıyla oluşturuldu!`;

    setAiStatus({ type: 'success', message: succMsg });
    setTimeout(() => setAiStatus(null), 5050);
    
    if (slidesGeneratedThisTurn && slideshowDocId) {
      setSelectedTestId(slideshowDocId);
      setIsPlayingSlideshow(true);
    }

    setAiPartialResults(null);
    fetchContent(true);
  };

  const handleGenerateAiQuestions = async (sourceText?: string, sourceImages?: string[], resumePayload?: any) => {
    if (!hasAiAccess) {
      alert("Ders içerisinde yapay zeka ile soru üretmek yönetici iznine tabidir. Yönetici izin vermediğinde yapay zeka kullanılamaz.");
      return;
    }

    if (!currentLesson.videoUrl && !sourceText && (!sourceImages || sourceImages.length === 0) && !resumePayload) return;
    setIsGeneratingAI(true);
    setAiStatus({ type: 'info', message: sourceImages ? 'Görseller analiz ediliyor...' : (sourceText ? 'Metin analiz ediliyor...' : 'Video içeriği analiz ediliyor...') });
    
    if (!resumePayload) {
      setAiPartialResults(null);
    }

    try {
      let content = resumePayload ? (resumePayload.sourceText || "") : (sourceText || "");
      
      // If no source text/images, fetch youtube transcript
      if (!content && (!sourceImages || sourceImages.length === 0) && !resumePayload) {
        content = await getYoutubeTranscript(currentLesson.videoUrl!);
        if (!content || content.length < 50) throw new Error("Video altyazısı bulunamadı veya video içeriği çok kısa.");
      }

      setAiStatus({ type: 'info', message: 'İçerikler hazırlanıyor...' });
      
      let allGeneratedItems: any[] = resumePayload ? [...resumePayload.items] : [];
      let existingQuestions: string[] = [];
      try {
        existingQuestions = await fetchExistingCourseQuestions(course.id);
      } catch (exErr) {
        console.warn("fetchExistingCourseQuestions failed:", exErr);
      }
      const BATCH_SIZE = 5;
      const isAutoCount = !aiConfig.count || aiConfig.count <= 0;
      const totalSteps = resumePayload ? resumePayload.totalSteps : (isAutoCount ? 1 : Math.ceil(aiConfig.count / BATCH_SIZE));
      let slidesGeneratedThisTurn = resumePayload ? resumePayload.slidesGeneratedThisTurn : false;
      let freshSlides: any[] = resumePayload ? resumePayload.freshSlides : [];
      const startStep = resumePayload ? resumePayload.currentStep : 0;

      for (const type of aiConfig.genTypes) {
        let itemsGenerated = resumePayload ? allGeneratedItems.filter(it => it._genType === type).length : 0;
        
        if (type === 'pdf' || type === 'pptx' || type === 'visual') {
          if (!slidesGeneratedThisTurn) {
            setAiStatus({ type: 'info', message: 'Kapsamlı Slayt & Konu Anlatım şeması hazırlanıyor...' });
            
            const slideCount = aiConfig.count || 6;
            const res = await fetch("/api/gemini/generate-slides", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ 
                text: content, 
                count: slideCount,
                examType: aiConfig.examType,
                style: aiConfig.style,
                customInstructions: aiConfig.customInstructions,
                testTitle: aiConfig.testTitle,
                model: aiConfig.modelId
              })
            });
            
            if (!res.ok) {
              const textResponse = await res.text();
              console.error("Non-ok response from generate-slides:", textResponse);
              if (textResponse.trim().startsWith("<!doctype") || textResponse.trim().startsWith("<html")) {
                throw new Error("Sunucudan geçersiz HTML yanıtı döndü. Lütfen sayfayı yenileyip tekrar deneyin veya sunucunun hazır olmasını bekleyin.");
              } else {
                let parsedErr;
                try { parsedErr = JSON.parse(textResponse); } catch(x) {}
                throw new Error(parsedErr?.error || parsedErr?.details || "Yapay zeka slayt/konu anlatımı modellemesi başarısız oldu.");
              }
            }
            
            const textResponse = await res.text();
            let data: any;
            try {
              data = JSON.parse(textResponse);
            } catch (jsonErr) {
              console.error("Failed to parse JSON response:", textResponse);
              if (textResponse.trim().startsWith("<!doctype") || textResponse.trim().startsWith("<html")) {
                throw new Error("Sunucudan geçersiz HTML yanıtı döndü. Lütfen sayfayı yenileyip tekrar deneyin veya sunucunun hazır olmasını bekleyin.");
              } else {
                throw new Error("Yapay zekadan geçersiz veri formatı döndü: " + textResponse.substring(0, 100));
              }
            }
            if (data.slides && data.slides.length > 0) {
              freshSlides = data.slides.map((s: any, idx: number) => {
                let bullets = s.bullets || s.points || s.content || s.items || [];
                if (typeof bullets === 'string') {
                  bullets = [bullets];
                }
                const imagePromptStr = s.imagePrompt || s.image_prompt || s.prompt || "";
                return {
                  id: `slide_${Date.now()}_${idx}`,
                  title: s.title || s.slideTitle || s.heading || "Konu Anlatımı",
                  bullets: Array.isArray(bullets) ? bullets.filter((b: any) => b !== null && b !== undefined).map(String) : [],
                  imagePrompt: typeof imagePromptStr === 'string' ? imagePromptStr : ""
                };
              });
              slidesGeneratedThisTurn = true;
            }
          }
          
          if (type === 'visual' && freshSlides.length > 0) {
            setAiStatus({ type: 'info', message: 'Nanobana 2 akademisyen çizeri görsel diyagramları tasarlıyor...' });
            for (let i = 0; i < freshSlides.length; i++) {
              if (freshSlides[i].imageUrl) continue;
              
              setAiStatus({ type: 'info', message: `Şematik Görsel (${i+1}/${freshSlides.length}) üretiliyor...` });
              try {
                const promptContext = `SLAYT BAŞLIĞI: "${freshSlides[i].title}". 
SLAYT İÇERİĞİ/MADDELERİ:
${freshSlides[i].bullets.map((b: any) => `- ${b}`).join("\n")}

TALİMAT: Yukarıdaki slayt içeriğine TAM UYUMLU, bu konu anlatımındaki bilgileri şematize eden, akademik düzeyde görsel bir bilgi kartı / zihin haritası / slayt şablonu çizimi üret. Görselde konuyla alakalı simgeler, şematik gösterimler ve temiz tipografi bulunmalıdır.
ÖZEL DETAY: ${freshSlides[i].imagePrompt || 'Konu ile doğrudan ilişkili akademik çizim.'}`;

                const imgRes = await fetch("/api/gemini/generate-image", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    prompt: promptContext,
                    aspectRatio: "4:3"
                  })
                });
                if (imgRes.ok) {
                  const imgText = await imgRes.text();
                  try {
                    const imgData = JSON.parse(imgText);
                    if (imgData.imageUrl) {
                      freshSlides[i].imageUrl = imgData.imageUrl;
                    }
                  } catch (e) {
                    console.error("Failed to parse image response JSON:", imgText);
                  }
                }
              } catch (imgErr) {
                console.error(`Slide ${i} image generation failed, skipping...`, imgErr);
              }
              await new Promise(r => setTimeout(r, 1500));
            }
          }
          continue;
        }
        
        if (sourceImages && sourceImages.length > 0 && type === 'test') {
          setAiStatus({ type: 'info', message: 'Görsellerden soru üretiliyor...' });
          
          const IMG_BATCH_SIZE = 4;
          const imgBatches = [];
          for (let i = 0; i < sourceImages.length; i += IMG_BATCH_SIZE) {
            imgBatches.push(sourceImages.slice(i, i + IMG_BATCH_SIZE));
          }
          const questionsPerBatch = Math.ceil(aiConfig.count / imgBatches.length);
          
          for (let i = startStep; i < imgBatches.length; i++) {
             setAiStatus({ type: 'info', message: `Görsel Paketi ${i + 1}/${imgBatches.length} işleniyor...` });
             try {
                const batch = await generateQuestionsFromImages(
                   imgBatches[i], 
                   questionsPerBatch, 
                   aiConfig.modelId, 
                   aiConfig.examType,
                   {
                     courseTitle: course.title,
                     lessonTitle: currentLesson.title,
                     questionStyle: (() => { const s = QUESTION_STYLES.find(st => st.id === aiConfig.style); return s ? `${s.name} (${s.desc})` : undefined; })()
                   }
                );
                if (batch && batch.length > 0) {
                  allGeneratedItems = [...allGeneratedItems, ...batch.map((b: any) => ({ ...b, _genType: 'test' }))];
                  itemsGenerated += batch.length;
                }
                if (i < imgBatches.length - 1) {
                  await new Promise(r => setTimeout(r, 4500));
                }
             } catch (err: any) {
                console.error(`AI Image Batch ${i + 1} error:`, err);
                const errMsg = err.message?.toLowerCase() || '';
                
                if (errMsg.includes("kota doldu") || errMsg.includes("exceeded your current quota") || errMsg.includes("limit") || errMsg.includes("quota") || errMsg.includes("429")) {
                  setAiPartialResults({
                    items: allGeneratedItems,
                    sourceText: content,
                    sourceImages,
                    currentStep: i,
                    totalSteps: imgBatches.length,
                    examType: aiConfig.examType,
                    style: aiConfig.style,
                    testTitle: aiConfig.testTitle,
                    genTypes: aiConfig.genTypes,
                    slidesGeneratedThisTurn,
                    freshSlides
                  });
                  throw new Error("GÜNLÜK KOTA DOLDU: Seçilen modelin ücretsiz günlük istek limiti tükendi.");
                }

                if (errMsg.includes("429") || errMsg.includes("limit")) {
                  setAiStatus({ type: 'info', message: 'Hız limitine ulaşıldı. 15 saniye bekleniyor...' });
                  await new Promise(r => setTimeout(r, 15000));
                  i--; 
                  continue;
                }
             }
          }
        } else {
          // Chunked text/transcript generation logic
          const charsPerBatch = Math.floor(content.length / totalSteps);
          
          for (let i = startStep; i < totalSteps; i++) {
            const countToGenerate = isAutoCount ? 0 : Math.min(BATCH_SIZE, aiConfig.count - itemsGenerated);
            if (!isAutoCount && countToGenerate <= 0) break;

            const batchNum = i + 1;
            setAiProgress({ current: allGeneratedItems.length, total: isAutoCount ? (allGeneratedItems.length || 1) : (aiConfig.genTypes.length * aiConfig.count) });
            setAiStatus({ type: 'info', message: isAutoCount ? `${type.toUpperCase()} Üretiliyor: İçerik analiz ediliyor ve yetecek kadar üretiliyor...` : `${type.toUpperCase()} Üretiliyor: Paket ${batchNum}/${totalSteps} işleniyor...` });
            
            const startChar = i * charsPerBatch;
            const endChar = (i === totalSteps - 1) ? content.length : (i + 1) * charsPerBatch + 1000;
            const currentChunk = content.substring(startChar, endChar);

            try {
              let batch = [];
              if (type === 'test') {
                 batch = await generateQuestionsFromContent(
                   currentChunk,
                   countToGenerate,
                   aiConfig.modelId,
                   aiConfig.examType,
                   {
                     courseTitle: course.title,
                     lessonTitle: currentLesson.title,
                     questionStyle: (() => { const s = QUESTION_STYLES.find(st => st.id === aiConfig.style); return s ? `${s.name} (${s.desc})` : undefined; })(),
                     existingSharedQuestions: existingQuestions
                   }
                 );
              } else {
                 batch = await generateMaterialsFromContent(
                   currentChunk,
                   countToGenerate,
                   type === 'flash' ? 'flashcard' : (type === 'summary' ? 'summary' : 'mnemonic'),
                   aiConfig.modelId,
                   { courseTitle: course.title, lessonTitle: currentLesson.title, examType: aiConfig.examType },
                   sourceImages
                 );
              }

              if (batch && batch.length > 0) {
                const formattedBatch = batch.map((q: any, bIdx: number) => {
                  if (type === 'summary') {
                    return {
                      text: q.title ? `### ${q.title}\n\n${q.content}` : q.content,
                      explanation: q.tip || "",
                      isSummary: true,
                      options: [],
                      correctAnswer: -1,
                      _genType: 'summary',
                      order: bIdx
                    };
                  }
                  return { ...q, _genType: type };
                });
                allGeneratedItems = [...allGeneratedItems, ...formattedBatch];
                itemsGenerated += batch.length;
                if (isAutoCount) break;
              }

              if (i < totalSteps - 1) {
                // RPM / Quota protection: 4.5s delay to stay < 15 RPM natively
                await new Promise(r => setTimeout(r, 4500));
              }
            } catch (batchErr: any) {
              console.error(`AI Batch ${batchNum} error:`, batchErr);
              const errMsg = batchErr.message?.toLowerCase() || String(batchErr).toLowerCase();
              
              if (errMsg.includes("kota doldu") || errMsg.includes("exceeded your current quota") || errMsg.includes("limit") || errMsg.includes("quota") || errMsg.includes("exhausted") || errMsg.includes("429")) {
                setAiPartialResults({
                  items: allGeneratedItems,
                  sourceText: content,
                  sourceImages,
                  currentStep: i,
                  totalSteps,
                  examType: aiConfig.examType,
                  style: aiConfig.style,
                  testTitle: aiConfig.testTitle,
                  genTypes: aiConfig.genTypes,
                  slidesGeneratedThisTurn,
                  freshSlides
                });
                throw new Error("GÜNLÜK KOTA DOLDU: Seçilen modelin ücretsiz günlük istek limiti tükendi.");
              }
              
              if (errMsg.includes("429") || errMsg.includes("limit") || errMsg.includes("hız limiti")) {
                setAiStatus({ type: 'info', message: 'Hız limitine ulaşıldı. 15 saniye bekleniyor...' });
                await new Promise(r => setTimeout(r, 15000));
                i--; // Retry this chunk
                continue;
              }
              
              // Skip failed chunk instead of halting entirely
              setAiStatus({ type: 'info', message: `Paket ${batchNum} oluşturulamadı. Geçiliyor...` });
              await new Promise(r => setTimeout(r, 2000));
            }
          }
        }
      }

      if (allGeneratedItems.length === 0 && !slidesGeneratedThisTurn) {
        throw new Error("İçerik üretilemedi. Lütfen tekrar deneyin.");
      }

      await saveGeneratedQuestionsToFirebase(allGeneratedItems, freshSlides, slidesGeneratedThisTurn);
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
    if (!hasAiAccess) {
      alert("Dosyadan yapay zeka ile içerik üretmek yönetici iznine tabidir. Yönetici izin vermediğinde ders içerisinde yapay zeka kullanılamaz.");
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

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
          
          if (useVisionAI) {
            setAiStatus({ type: 'info', message: 'Profesyonel OCR: Sayfalar yüksek çözünürlükte okutuluyor...' });
            const allBase64Images: string[] = [];
            for (let i = 1; i <= pdf.numPages; i++) {
              setAiStatus({ type: 'info', message: `Sayfa ${i}/${pdf.numPages} OCR için hazırlanıyor...` });
              const page = await pdf.getPage(i);
              const viewport = page.getViewport({ scale: isTabletMode ? 1.8 : 2.5 }); 
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              canvas.height = viewport.height;
              canvas.width = viewport.width;
              await page.render({ canvasContext: context!, viewport: viewport }).promise;
              const base64Image = canvas.toDataURL('image/jpeg', 0.85); 
              allBase64Images.push(base64Image);
            }
            await handleGenerateAiQuestions(undefined, allBase64Images);
            return;
          } else {
            for (let i = 1; i <= pdf.numPages; i++) {
              const page = await pdf.getPage(i);
              const textContent = await page.getTextContent();
              fullText += textContent.items.map((item: any) => item.str).join(' ') + '\n';
            }
            extractedText = fullText;
          }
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

  const handleCreateAiSummary = async () => {
    if (!hasAiAccess) {
      alert("Yapay zeka ile konu özeti oluşturmak yönetici iznine tabidir. Yönetici izin vermediğinde bu özellik kullanılamaz.");
      return;
    }

    if (!summaryPdfFile && !summaryPastedText.trim()) {
      alert("Lütfen bir PDF/belge dosyası seçin veya konu anlatım metnini yapıştırın.");
      return;
    }

    setIsSummaryProcessing(true);
    setSummaryProgressText("Kaynak içerik hazırlanıyor...");

    try {
      let rawText = "";
      let pdfImages: string[] = [];

      if (summaryPdfFile) {
        const fileType = summaryPdfFile.name.split('.').pop()?.toLowerCase();
        
        if (fileType === 'pdf') {
          const arrayBuffer = await summaryPdfFile.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdf = await loadingTask.promise;
          let fullText = '';
          
          const shouldRunOcrDirectly = summaryUseOcr;
          
          if (!shouldRunOcrDirectly) {
            setSummaryProgressText("PDF sayfaları taranıyor ve metin çözümleniyor...");
            for (let i = 1; i <= pdf.numPages; i++) {
              const page = await pdf.getPage(i);
              const textContent = await page.getTextContent();
              fullText += textContent.items.map((item: any) => item.str).join(' ') + '\n';
            }
          }

          // Eğer OCR açık ise VEYA taranmış/resimli PDF nedeniyle metin bulunamadıysa (< 50 karakter)
          if (shouldRunOcrDirectly || fullText.trim().length < 50) {
            setSummaryProgressText(fullText.trim().length < 50 && !shouldRunOcrDirectly
              ? "PDF taranmış belge/görsel olarak tespit edildi. Akıllı AI OCR vizyon taraması başlatılıyor..."
              : "Yüksek çözünürlüklü Yapay Zeka OCR ile sayfalar taranıyor...");
            
            const maxPages = Math.min(pdf.numPages, 30);
            for (let i = 1; i <= maxPages; i++) {
              setSummaryProgressText(`Sayfa ${i}/${maxPages} OCR için yüksek çözünürlükte taranıyor...`);
              const page = await pdf.getPage(i);
              const viewport = page.getViewport({ scale: isTabletMode ? 1.8 : 2.0 });
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              canvas.height = viewport.height;
              canvas.width = viewport.width;
              await page.render({ canvasContext: context!, viewport: viewport }).promise;
              const base64Image = canvas.toDataURL('image/jpeg', 0.85);
              pdfImages.push(base64Image);
            }
          }
          rawText = fullText;
        } else if (fileType === 'docx') {
          const arrayBuffer = await summaryPdfFile.arrayBuffer();
          const result = await mammoth.extractRawText({ arrayBuffer });
          rawText = result.value;
        } else {
          rawText = await summaryPdfFile.text();
        }
      } else {
        rawText = summaryPastedText.trim();
      }

      if (pdfImages.length === 0 && (!rawText || rawText.trim().length < 20)) {
        throw new Error("Yüklenen içerikten yeterli konu metni veya sayfa görüntüsü çıkarılamadı. Lütfen geçerli bir metin veya PDF sağlayın.");
      }

      setSummaryProgressText(summaryCardCount === 0
        ? (pdfImages.length > 0 
            ? `OCR ile taranan ${pdfImages.length} sayfa Yapay Zeka analizine gönderiliyor, yetecek kadar nokta atışı kart hazırlanıyor...` 
            : "Yüklenen belgenin tüm sayfaları analiz ediliyor, yetecek kadar nokta atışı kart hazırlanıyor...")
        : `Gemini ${summaryModelId.includes('pro') ? '3.1 Pro' : '3 Flash'} sınav analizini yapıyor ve ${summaryCardCount} adet özet kartı hazırlıyor...`);

      const batch = await generateMaterialsFromContent(
        rawText,
        summaryCardCount,
        'summary',
        summaryModelId,
        {
          courseTitle: course.title,
          lessonTitle: currentLesson.title,
          examType: summaryExamType,
          isNanobanaStyle: summaryNanobanaStyle
        },
        pdfImages.length > 0 ? pdfImages : undefined
      );

      if (!batch || batch.length === 0) {
        throw new Error("Yapay zeka özet kartı üretemedi. Lütfen tekrar deneyin.");
      }

      setSummaryProgressText(`${batch.length} adet zengin konu notu Firestore'a kaydediliyor...`);

      const batchWriter = writeBatch(db);
      const testsColl = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'tests');
      const testDoc = doc(testsColl);
      const summaryDocId = testDoc.id;

      const suggestedTitle = `${summaryExamType} Konu Özeti & Sınav Notları (${new Date().toLocaleDateString('tr-TR')})`;

      const testData: any = {
        title: suggestedTitle,
        order: tests.length,
        createdAt: serverTimestamp(),
        createdBy: userProfile?.uid || 'system',
        isAI: true,
        isSummary: true,
        isPublic: true,
        isPersonal: false,
        courseId: course.id,
        lessonId: currentLesson.id,
        lessonTitle: currentLesson.title
      };
      batchWriter.set(testDoc, testData);

      // Ayrıca kurs genelinde tüm derslerden ve kullanıcılardan anında erişim için topic_summaries kataloğuna kaydet
      const courseSummaryDoc = doc(collection(db, 'courses', course.id, 'topic_summaries'), summaryDocId);
      batchWriter.set(courseSummaryDoc, {
        id: summaryDocId,
        testId: summaryDocId,
        title: suggestedTitle,
        courseId: course.id,
        lessonId: currentLesson.id,
        lessonTitle: currentLesson.title,
        questionCount: batch.length,
        createdAt: serverTimestamp(),
        createdBy: userProfile?.uid || 'system',
        isSummary: true,
        isPublic: true,
        isPersonal: false
      });

      const targetColl = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'questions');
      const newQuestionsList: Question[] = [];

      batch.forEach((q: any, idx: number) => {
        const newDocRef = doc(targetColl);
        const qData: any = {
          text: q.title ? `### ${q.title}\n\n${q.content}` : q.content,
          explanation: q.tip || "",
          options: [],
          correctAnswer: -1,
          isSummary: true,
          isPublic: true,
          isPersonal: false,
          testId: summaryDocId,
          courseId: course.id,
          lessonId: currentLesson.id,
          order: questions.length + idx,
          createdAt: serverTimestamp(),
          createdBy: userProfile?.uid || 'system',
          isAI: true
        };
        batchWriter.set(newDocRef, qData);
        newQuestionsList.push({ ...qData, id: newDocRef.id });
      });

      await batchWriter.commit();
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
      fetchCourseSummaries();

      // Update local state
      const createdTest: Test = { ...testData, id: summaryDocId, courseId: course.id, lessonId: currentLesson.id };
      setTests(prev => [...prev, createdTest]);
      setQuestions(prev => [...prev, ...newQuestionsList]);

      setShowAiSummaryModal(false);
      setSummaryPdfFile(null);
      setSummaryPastedText("");
      setCelebration({
        text: summaryCardCount === 0 
          ? `PDF başarıyla çözümlendi! İçeriğe tam yetecek ${batch.length} adet nokta atışı konu özeti kartı oluşturuldu.`
          : `Konu Özeti ve Sınav Notları (${batch.length} Kart) Başarıyla Oluşturuldu!`,
        visible: true
      });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2500);

      // Automatically launch test player in summary mode
      setSelectedTestId(summaryDocId);
      setIsPlayingTest(true);
    } catch (err: any) {
      console.error("Summary creation error:", err);
      alert("Konu özeti oluşturulurken hata: " + err.message);
    } finally {
      setIsSummaryProcessing(false);
      setSummaryProgressText("");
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
      let existingQuestions: string[] = [];
      try {
        existingQuestions = await fetchExistingCourseQuestions(course.id);
      } catch (exErr) {
        console.warn("fetchExistingCourseQuestions failed:", exErr);
      }

      let generatedQuestions: any[] = [];
      const BATCH_SIZE = 10;
      const totalSteps = Math.ceil(quickGenQuestionCount / BATCH_SIZE);
      
      for (let i = 0; i < totalSteps; i++) {
         const countToGenerate = Math.min(BATCH_SIZE, quickGenQuestionCount - generatedQuestions.length);
         if (countToGenerate <= 0) break;
         
         setAiStatus({ type: 'info', message: `Yapay Zeka Soruları Üretiyor: Paket ${i + 1}/${totalSteps} işleniyor...` });
         
         try {
           const batch = await generateQuestionsFromContent(
             "",
             countToGenerate,
             quickGenModelId,
             quickGenExamType,
             {
               courseTitle: quickGenSubject,
               lessonTitle: currentLesson.title,
               trialType: quickGenTrialType,
               existingSharedQuestions: existingQuestions
             }
           );
           
           if (batch && batch.length > 0) {
              generatedQuestions = [...generatedQuestions, ...batch];
           }
           
           if (i < totalSteps - 1) {
             await new Promise(r => setTimeout(r, 4500));
           }
         } catch (batchErr: any) {
           console.error(`AI QuickGen Batch ${i + 1} error:`, batchErr);
           const errMsg = batchErr.message?.toLowerCase() || '';
           if (errMsg.includes("kota doldu") || errMsg.includes("exceeded your current quota")) {
             throw new Error("GÜNLÜK KOTA DOLDU: Seçilen modelin ücretsiz günlük istek limiti tükendi.");
           }
           if (errMsg.includes("429") || errMsg.includes("limit") || errMsg.includes("hız limiti")) {
             setAiStatus({ type: 'info', message: 'Hız limitine ulaşıldı. 15 saniye bekleniyor...' });
             await new Promise(r => setTimeout(r, 15000));
             i--; 
             continue;
           }
           // skip chunk on unknown error
           setAiStatus({ type: 'info', message: `Paket ${i + 1} atlanıyor...` });
           await new Promise(r => setTimeout(r, 2000));
         }
      }

      if (generatedQuestions && generatedQuestions.length > 0) {
        setAiStatus({ type: 'info', message: `${generatedQuestions.length} soru veritabanına kaydediliyor...` });
        const batch = writeBatch(db);
        const testsCol = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'tests');
        const questionsCol = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'questions');
        const newTestRef = doc(testsCol);

        const examLabel = EXAM_TYPES.find(e => e.id === quickGenExamType)?.name || quickGenExamType;
        const trialLabel = TRIAL_TYPES.find(t => t.id === quickGenTrialType)?.name || quickGenTrialType;

        batch.set(newTestRef, {
          title: `${examLabel} Tarama Testi - ${trialLabel} (${generatedQuestions.length} Soru)`,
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
      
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
  const systemTests = tests.filter(t => 
    isAdmin || 
    t.isPersonal !== true || 
    t.isPublic !== false || 
    t.createdBy === 'system' || 
    !t.createdBy || 
    t.createdBy !== userProfile?.uid
  );
  const personalTests = tests.filter(t => t.createdBy === userProfile?.uid && t.isPersonal === true);
  
  const systemFlashcards = flashcards.filter(f => isAdmin || (!f.isPersonal && f.isPublic !== false) || f.createdBy === 'system' || f.createdBy === userProfile?.uid);
  const personalFlashcards = flashcards.filter(f => 
    f.createdBy === userProfile?.uid || 
    !f.createdBy || 
    f.createdBy === 'system' || 
    f.createdBy === 'anonymous'
  );
  
  const systemMnemonics = mnemonics.filter(m => isAdmin || (!m.isPersonal && m.isPublic !== false) || m.createdBy === 'system' || m.createdBy === userProfile?.uid);
  const personalMnemonics = mnemonics.filter(m => 
    m.createdBy === userProfile?.uid || 
    !m.createdBy || 
    m.createdBy === 'system' || 
    m.createdBy === 'anonymous'
  );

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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
      await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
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
        setSelectionExample('');
        setSelectionIsGeneratingExample(false);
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
    setSelectionExample('');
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

        let finalWordEn = '';
        let finalTranslationTr = '';

        // If detected language is Turkish, change target to English and re-translate
        if (detected === 'tr') {
          const enResponse = await fetch(
            `https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(text)}`
          );
          const enData = await enResponse.json();
          if (enData && enData[0]) {
            const enFullTrans = enData[0].map((s: any) => s[0] || '').join('');
            const cleanEn = enFullTrans.replace(/<\/?[^>]+(>|$)/g, "").replace(/["']/g, '').trim();
            setSelectionTranslation(cleanEn);
            setTargetLang('EN');
            
            finalWordEn = cleanEn;
            finalTranslationTr = text.trim();
          }
        } else {
          const cleanTranslation = fullTranslation
            .replace(/<\/?[^>]+(>|$)/g, "")
            .replace(/["']/g, '')
            .trim();
          setSelectionTranslation(cleanTranslation);
          setTargetLang('TR');
          
          finalWordEn = text.trim();
          finalTranslationTr = cleanTranslation;
        }

        if (finalWordEn && finalTranslationTr) {
          const detectedCat = detectGrammarCategory(finalWordEn, finalTranslationTr, 'en');
          setSelectionIsGeneratingExample(true);
          fetchExampleAndCategory(finalWordEn, detectedCat).then(async (dictRes) => {
            const finalExample = await generateSmartExampleWithTeaching(
              finalWordEn,
              detectedCat,
              finalTranslationTr,
              dictRes.rawData
            );
            setSelectionExample(finalExample);
          }).catch(err => {
            console.error("Error generating selection model example:", err);
          }).finally(() => {
            setSelectionIsGeneratingExample(false);
          });
        }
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
    const isDuplicate = target === 'personal'
      ? vocabulary.some(v => v.word.trim().toLowerCase() === normalizedWord && v.isPersonal && (v.notebookId === selectedNotebookId || (selectedNotebookId === 'default' && (!v.notebookId || v.notebookId === 'default'))))
      : vocabulary.some(v => v.word.trim().toLowerCase() === normalizedWord && !v.isPersonal);
    
    if (isDuplicate) {
      setCelebration({ text: "Bu kelime zaten var!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
      setShowSelectionPopup(false);
      return;
    }

    try {
      const { addDoc, collection, serverTimestamp } = await import('firebase/firestore');
      const notebookObj = target === 'personal'
        ? (personalNotebooks.find(b => b.id === selectedNotebookId) || { id: 'default', name: 'Genel Defter' })
        : null;

      // Generate teaching model example
      let finalExample = selectionExample;
      if (!finalExample) {
        const detectedCat = detectGrammarCategory(selectedText.trim(), selectionTranslation, 'en');
        const dictRes = await fetchExampleAndCategory(selectedText.trim(), detectedCat);
        finalExample = await generateSmartExampleWithTeaching(
          selectedText.trim(),
          detectedCat,
          selectionTranslation,
          dictRes.rawData
        );
      }

      const wordData: any = {
        courseId: course.id,
        lessonId: currentLesson.id,
        word: selectedText,
        translation: selectionTranslation,
        category: target === 'personal' ? 'Kişisel' : 'Genel',
        example: finalExample,
        order: vocabulary.length,
        createdAt: serverTimestamp(),
        isPersonal: target === 'personal',
        ...(notebookObj ? { notebookId: notebookObj.id, notebookName: notebookObj.name } : {})
      };
      
      const collPath = target === 'system' 
        ? collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'vocabulary')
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

  const addManualPersonalWord = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!customWord.trim() || !customTranslation.trim()) return;

    const normalizedWord = customWord.trim().toLowerCase();
    const isDuplicate = vocabulary.some(v => v.word.trim().toLowerCase() === normalizedWord && v.isPersonal && (v.notebookId === selectedNotebookId || (selectedNotebookId === 'default' && (!v.notebookId || v.notebookId === 'default'))));
    
    if (isDuplicate) {
      setCelebration({ text: "Bu kelime zaten var!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
      return;
    }

    setIsSavingWord(true);
    try {
      const { addDoc, collection, serverTimestamp } = await import('firebase/firestore');
      const notebookObj = personalNotebooks.find(b => b.id === selectedNotebookId) || { id: 'default', name: 'Genel Defter' };
      const wordData: any = {
        courseId: course.id,
        lessonId: currentLesson.id,
        word: customWord.trim(),
        translation: customTranslation.trim(),
        category: customCategory.trim() || 'Kişisel',
        example: customExample.trim(),
        order: vocabulary.length,
        createdAt: serverTimestamp(),
        isPersonal: true,
        notebookId: notebookObj.id,
        notebookName: notebookObj.name
      };
      
      const collPath = collection(db, 'users', userProfile.uid, 'personal_vocabulary');
      const docRef = await addDoc(collPath, wordData);
      
      const newVocab = { id: docRef.id, ...wordData } as Vocabulary;
      setVocabulary(prev => [...prev, newVocab]);
      
      // Update cache
      const cached = JSON.parse(localStorage.getItem(`cache_vocab_${currentLesson.id}`) || '[]');
      localStorage.setItem(`cache_vocab_${currentLesson.id}`, JSON.stringify([...cached, newVocab]));

      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.8 },
        colors: ['#6366f1', '#a855f7', '#ffffff']
      });
      
      setCustomWord("");
      setCustomTranslation("");
      setCustomCategory("Kişisel");
      setCustomExample("");
      setCelebration({ text: "Kelime başarıyla eklendi!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${userProfile.uid}/personal_vocabulary`);
    } finally {
      setIsSavingWord(false);
    }
  };

  const deletePersonalWord = async (id: string) => {
    if (!window.confirm("Bu kelimeyi silmek istediğinize emin misiniz?")) return;
    try {
      const { doc, deleteDoc } = await import('firebase/firestore');
      await deleteDoc(doc(db, 'users', userProfile.uid, 'personal_vocabulary', id));
      
      setVocabulary(prev => prev.filter(v => v.id !== id));
      
      // Update cache
      const cached = JSON.parse(localStorage.getItem(`cache_vocab_${currentLesson.id}`) || '[]');
      localStorage.setItem(`cache_vocab_${currentLesson.id}`, JSON.stringify(cached.filter((v: any) => v.id !== id)));
      
      setCelebration({ text: "Kelime silindi!", visible: true });
      setTimeout(() => setCelebration({ text: '', visible: false }), 1500);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${userProfile.uid}/personal_vocabulary/${id}`);
    }
  };

  const autoDetectLanguage = (text: string): 'en' | 'tr' => {
    const clean = text.trim().toLowerCase();
    if (!clean) return 'en';
    const turkishChars = /[ğüşöçıİĞÜŞÖÇ]/;
    if (turkishChars.test(clean)) return 'tr';
    
    const turkishCommon = /\b(ve|bir|bu|ile|da|de|için|ne|o|çok|her|gibi|ya|daha|kendi|olan|olarak|şimdi|ama|ancak|çünkü|ise|böyle|şu|mi|mı|mu|mü)\b/i;
    if (turkishCommon.test(clean)) return 'tr';

    const englishCommon = /\b(the|and|a|of|to|in|is|you|that|it|he|was|for|on|are|as|with|his|they|i|at|be|this|have|from|or|by|one|had|but|not|what|all|were|we|when|your|can|said|there|use|an|each|which|she|do|how|their|if|will|up)\b/i;
    if (englishCommon.test(clean)) return 'en';

    const matchedTurkishUnique = (clean.match(/[ığüşöç]/g) || []).length;
    const matchedEnglishUnique = (clean.match(/[qwvx]/g) || []).length;
    if (matchedTurkishUnique > matchedEnglishUnique) return 'tr';
    return 'en';
  };

  const handleAutoTranslate = async () => {
    if (!customWord.trim()) {
      alert("Lütfen önce bir kelime, deyim veya cümle yazın.");
      return;
    }
    setIsTranslatingWord(true);
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(customWord.trim())}`;
      const response = await fetch(url);
      const data = await response.json();
      
      if (data && data[0]) {
        const detected = (data[2] || 'en').toLowerCase();
        let translationText = data[0].map((s: any) => s[0] || '').join('');
        
        let sourceLang = detected;
        let targetLang = 'tr';

        if (detected === 'tr') {
          const flipUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(customWord.trim())}`;
          const flipResponse = await fetch(flipUrl);
          const flipData = await flipResponse.json();
          if (flipData && flipData[0]) {
            translationText = flipData[0].map((s: any) => s[0] || '').join('');
          }
          sourceLang = 'tr';
          targetLang = 'en';
        } else {
          sourceLang = 'en';
          targetLang = 'tr';
        }

        const cleanedTranslation = translationText.replace(/<\/?[^>]+(>|$)/g, "").trim();
        setCustomTranslation(cleanedTranslation);
        
        const detectedCat = detectGrammarCategory(customWord.trim(), cleanedTranslation, sourceLang);
        setCustomCategory(detectedCat);

        // Fetch dictionary example and generate educational note using our teaching model
        const englishWord = sourceLang === 'en' ? customWord.trim() : cleanedTranslation;
        const dictRes = await fetchExampleAndCategory(englishWord, detectedCat);
        const finalExample = await generateSmartExampleWithTeaching(
          englishWord,
          detectedCat,
          cleanedTranslation,
          dictRes.rawData
        );
        setCustomExample(finalExample);

        setCelebration({ text: `Çeviri Başarılı! (${sourceLang.toUpperCase()} ➔ ${targetLang.toUpperCase()})`, visible: true });
        setTimeout(() => setCelebration({ text: '', visible: false }), 2000);
      }
    } catch (e: any) {
      console.error(e);
      alert("Otomatik çeviri başarısız oldu: " + (e.message || e));
    } finally {
      setIsTranslatingWord(false);
    }
  };

  const playSpeech = (text: string, language: string = 'en', forceRestart: boolean = false) => {
    const synth = window.speechSynthesis;

    // Detect language if it is set to 'en' but looks Turkish
    let resolvedLang = language;
    if (language === 'en' || language === 'auto') {
      resolvedLang = autoDetectLanguage(text);
    }

    // 1. GÜVENİLİR DURDURMA (TOGGLE)
    if (!forceRestart && (synth.speaking || isPlayingSpeech)) {
      synth.cancel();
      setIsPlayingSpeech(false);
      return;
    }
    
    // Konuşmaya başlamadan önce her şeyi temizle
    synth.cancel();
    lastSpeechRef.current = { text, language: resolvedLang };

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
      
      const targetLang = resolvedLang.toLowerCase();
      const langCode = langMap[targetLang] || (resolvedLang.includes('-') ? resolvedLang : 'en-US');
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
    
    // Check if test is a branch exam
    const activeTest = tests.find(t => t.id === selectedTestId);
    if (activeTest?.isBranchExam && activeTest.questions && activeTest.questions.length > 0) {
      return activeTest.questions;
    }
    
    const matched = questions.filter(q => q.testId === selectedTestId);
    // If no questions explicitly matched testId but we have questions in pool and only 1 test or fallback needed
    if (matched.length === 0 && questions.length > 0) {
      if (tests.length === 1 || selectedTestId === 'orphaned' || !activeTest?.id) {
        return questions;
      }
      const unassigned = questions.filter(q => !q.testId);
      if (unassigned.length > 0) return unassigned;
    }
    return matched;
  }, [selectedTestId, questions, tests]);

  const [showColorPicker, setShowColorPicker] = useState(false);

  const tabsRef = React.useRef<HTMLDivElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const lastScrollYRef = React.useRef(0);

  const currentThemeConfig = theme;
  
  const [isContentCollapsed, setIsContentCollapsed] = useState(true);

  useEffect(() => {
    setIsContentCollapsed(true);
    setCurrentLesson(prev => {
      if (prev.id === lesson.id) {
        return {
          ...lesson,
          ...prev,
          title: lesson.title || prev.title,
          isShortcut: lesson.isShortcut || prev.isShortcut,
          shortcutTo: lesson.shortcutTo || prev.shortcutTo
        };
      }
      return lesson;
    });
  }, [lesson.id]);

  const filteredPodcasts = useMemo(() => {
    return savedPodcasts.filter(pod => pod.lessonId === currentLesson.id);
  }, [savedPodcasts, currentLesson.id]);

  // Subscribe to real-time updates for the active lesson document
  useEffect(() => {
    if (!activeCourseId || !activeLessonId || isQuotaExceeded) return;
    
    const lessonRef = doc(db, 'courses', activeCourseId, 'lessons', activeLessonId);
    const unsubscribe = onSnapshot(lessonRef, (snapshot) => {
      if (snapshot.exists()) {
        const realData = snapshot.data();
        setCurrentLesson(prev => {
          if (
            prev.content === realData.content &&
            prev.title === (realData.title || prev.title) &&
            prev.videoUrl === realData.videoUrl &&
            prev.imageUrl === realData.imageUrl &&
            prev.parentLessonId === realData.parentLessonId
          ) {
            return prev;
          }
          return { 
            ...prev,
            ...realData,
            id: lesson.id, 
            title: lesson.title || realData.title || prev.title,
            isShortcut: lesson.isShortcut || prev.isShortcut || realData.isShortcut,
            shortcutTo: lesson.shortcutTo || prev.shortcutTo || realData.shortcutTo
          } as Lesson;
        });
      }
    }, (error) => {
      console.warn("Lesson real-time sync failed", error);
    });
    
    return () => unsubscribe();
  }, [activeCourseId, activeLessonId, lesson.id, isQuotaExceeded]);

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
    if (isFetchingRef.current && !forceHeader) return;
    isFetchingRef.current = true;
    try {
      // 1. Check metadata version first (Admins always bypass, students use 24h cache)
      const versions = await getContentVersions(forceHeader || userProfile?.role === 'admin');
      const lessonPathKey = `courses_${activeCourseId}_lessons_${activeLessonId}`.replace(/\//g, '_');
      const globalSyncKey = 'global_sync';
      
      const remoteVersion = versions[lessonPathKey] || 0;
      const globalRemoteVersion = versions[globalSyncKey] || 0;
      
      const localVersionKey = `cache_version_${activeLessonId}`;
      const globalLocalVersionKey = `cache_global_version`;
      
      const localVersion = parseInt(localStorage.getItem(localVersionKey) || '0');
      const globalLocalVersion = parseInt(localStorage.getItem(globalLocalVersionKey) || '0');

      // Mathematically minimize quota: if versions match, force reading from Firestore's IndexedDB cache
      const isVersionMatch = !forceHeader && 
                          localVersion > 0 && 
                          localVersion >= remoteVersion && 
                          globalLocalVersion >= globalRemoteVersion;

      if (!isVersionMatch && (!tests || tests.length === 0) && (!questions || questions.length === 0)) {
        setLoading(true);
      }

      const helperFetch = async (q: any, isVersionMatch: boolean) => {
          let snapshot;
          try {
              if (isVersionMatch) {
                  try {
                      snapshot = await getDocsFromCache(q);
                      if (!snapshot || snapshot.empty) {
                          snapshot = await getDocsFromServer(q);
                      }
                  } catch (cacheErr) {
                      snapshot = await getDocsFromServer(q);
                  }
              } else {
                  snapshot = await getDocsFromServer(q);
              }
          } catch (serverErr) {
              // Ultimate fallback to offline cache if network fails
              snapshot = await getDocs(q);
          }
          return snapshot;
      };

      // 1. First resolve true target lesson and course if this is a shortcut or copied lesson
      let targetCId = (currentLesson?.isShortcut && currentLesson?.shortcutTo?.courseId) || (lesson?.isShortcut && lesson?.shortcutTo?.courseId) || course.id;
      let targetLId = (currentLesson?.isShortcut && currentLesson?.shortcutTo?.lessonId) || (lesson?.isShortcut && lesson?.shortcutTo?.lessonId) || lesson.id;
      let resolvedParentLessonId = currentLesson.parentLessonId || lesson.parentLessonId;

      try {
        let loop = 0;
        let finalData: any = null;

        while (loop < 5) {
          const realRef = doc(db, 'courses', targetCId, 'lessons', targetLId);
          const realSnap = await getDoc(realRef);
          if (realSnap.exists()) {
            const rData = realSnap.data();
            finalData = rData;
            if (rData.parentLessonId) {
              resolvedParentLessonId = rData.parentLessonId;
            }
            if (rData.isShortcut && rData.shortcutTo?.courseId && rData.shortcutTo?.lessonId) {
              targetCId = rData.shortcutTo.courseId;
              targetLId = rData.shortcutTo.lessonId;
              loop++;
              continue;
            }
            break;
          } else {
            break;
          }
        }

        if (finalData) {
          setCurrentLesson(prev => {
            if (
              prev.content === finalData.content &&
              prev.title === (finalData.title || prev.title) &&
              prev.videoUrl === finalData.videoUrl &&
              prev.imageUrl === finalData.imageUrl &&
              prev.parentLessonId === (finalData.parentLessonId || prev.parentLessonId) &&
              prev.shortcutTo?.courseId === targetCId &&
              prev.shortcutTo?.lessonId === targetLId
            ) {
              return prev;
            }
            return {
              ...prev,
              ...finalData,
              id: lesson.id,
              title: lesson.title || finalData.title || prev.title,
              isShortcut: (targetCId !== course.id || targetLId !== lesson.id) || finalData.isShortcut,
              shortcutTo: { courseId: targetCId, lessonId: targetLId }
            } as Lesson;
          });
        }
      } catch (err) {
        console.warn("fetchRealLessonData failed:", err);
      }

      const fetchQuestions = async () => {
        try {
          const q = query(
            collection(db, 'courses', targetCId, 'lessons', targetLId, 'questions'),
            limit(5000)
          );
          const snapshot = await helperFetch(q, isVersionMatch);
          let fetchedQuestions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question));

          // Fallback 1: If 0 questions directly on targetLId, check sublessons in parallel
          if (fetchedQuestions.length === 0) {
            try {
              const sq = query(collection(db, 'courses', targetCId, 'lessons'), where('parentLessonId', '==', targetLId));
              const subSnap = await helperFetch(sq, isVersionMatch);
              const subLessonIds = subSnap.docs.map(d => d.id);
              if (subLessonIds.length > 0) {
                const subResults = await Promise.all(
                  subLessonIds.map(async (subId) => {
                    try {
                      const subQq = query(collection(db, 'courses', targetCId, 'lessons', subId, 'questions'), limit(1000));
                      const subQSnap = await helperFetch(subQq, isVersionMatch);
                      return subQSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question));
                    } catch {
                      return [];
                    }
                  })
                );
                const allSubQuestions = subResults.flat();
                if (allSubQuestions.length > 0) {
                  fetchedQuestions = allSubQuestions;
                }
              }
            } catch (subErr) {
              console.warn("Sublesson questions fallback failed", subErr);
            }
          }

          // Fallback 2: If still 0 questions and targetLId has a parentLessonId, check parent lesson's questions
          const parentIdToCheck = resolvedParentLessonId || currentLesson.parentLessonId || lesson.parentLessonId;
          if (fetchedQuestions.length === 0 && parentIdToCheck) {
            try {
              const pq = query(collection(db, 'courses', targetCId, 'lessons', parentIdToCheck, 'questions'), limit(5000));
              const pSnap = await helperFetch(pq, isVersionMatch);
              if (!pSnap.empty) {
                fetchedQuestions = pSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question));
              }
            } catch (pe) {
              console.warn("Parent questions fallback failed", pe);
            }
          }

          // Fallback 3: If still 0 and target is different from local lesson, check local course's questions
          if (fetchedQuestions.length === 0 && (targetCId !== course.id || targetLId !== lesson.id)) {
            try {
              const localQ = query(collection(db, 'courses', course.id, 'lessons', lesson.id, 'questions'), limit(5000));
              const lSnap = await helperFetch(localQ, isVersionMatch);
              if (!lSnap.empty) {
                fetchedQuestions = lSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question));
              }
            } catch (le) {}
          }

          // Fallback 4: If still 0 and local lesson has a parent, check local parent questions
          if (fetchedQuestions.length === 0 && lesson.parentLessonId) {
            try {
              const localPQ = query(collection(db, 'courses', course.id, 'lessons', lesson.parentLessonId, 'questions'), limit(5000));
              const lpSnap = await helperFetch(localPQ, isVersionMatch);
              if (!lpSnap.empty) {
                fetchedQuestions = lpSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question));
              }
            } catch (lpe) {}
          }

          fetchedQuestions.sort((a, b) => (a.order || 0) - (b.order || 0));
          setQuestions(fetchedQuestions);
          try { 
            localStorage.setItem(`cache_questions_${currentLesson.id}`, JSON.stringify(fetchedQuestions));
            localStorage.setItem(`cache_questions_${targetLId}`, JSON.stringify(fetchedQuestions));
            localStorage.setItem(`cache_questions_${lesson.id}`, JSON.stringify(fetchedQuestions));
          } catch (e) { console.warn('Cache quota exceeded'); }
          return fetchedQuestions;
        } catch (err) {
          console.error("fetchQuestions completely failed:", err);
          return [];
        }
      };

      const fetchTests = async (currentFetchedQs?: Question[]) => {
        try {
          const tq = query(collection(db, 'courses', targetCId, 'lessons', targetLId, 'tests'), limit(200));
          const snapshot = await helperFetch(tq, isVersionMatch);
          let fetchedTests = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Test)).sort((a, b) => (a.order || 0) - (b.order || 0));
          
          // If no tests directly under this lesson, check if sublessons have tests in parallel
          if (fetchedTests.length === 0) {
            try {
              const sq = query(collection(db, 'courses', targetCId, 'lessons'), where('parentLessonId', '==', targetLId));
              const subSnap = await helperFetch(sq, isVersionMatch);
              const subLessonIds = subSnap.docs.map(d => d.id);
              
              if (subLessonIds.length > 0) {
                const subResults = await Promise.all(
                  subLessonIds.map(async (subId) => {
                    try {
                      const subTq = query(collection(db, 'courses', targetCId, 'lessons', subId, 'tests'), limit(100));
                      const subQq = query(collection(db, 'courses', targetCId, 'lessons', subId, 'questions'), limit(1000));
                      const [subTSnap, subQSnap] = await Promise.all([
                        helperFetch(subTq, isVersionMatch),
                        helperFetch(subQq, isVersionMatch)
                      ]);
                      const subT = subTSnap.docs.map(d => ({ id: d.id, ...d.data() } as Test));
                      const subQ = subQSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question));
                      return { subT, subQ };
                    } catch {
                      return { subT: [], subQ: [] };
                    }
                  })
                );

                const allSubTests = subResults.flatMap(r => r.subT);
                const allSubQuestions = subResults.flatMap(r => r.subQ);
                
                if (allSubTests.length > 0) {
                  fetchedTests = allSubTests.sort((a, b) => (a.order || 0) - (b.order || 0));
                }
                if (allSubQuestions.length > 0) {
                  setQuestions(prev => {
                    const existingIds = new Set(prev.map(q => q.id));
                    const newQs = allSubQuestions.filter(q => !existingIds.has(q.id));
                    return [...prev, ...newQs];
                  });
                }
              }
            } catch (subErr) {
              console.warn("Sublesson test fallback failed", subErr);
            }
          }

          // Fallback 2: If still 0 tests and this is a sublesson (has parentLessonId), check parent lesson's tests
          const parentIdToCheck = resolvedParentLessonId || currentLesson.parentLessonId || lesson.parentLessonId;
          if (fetchedTests.length === 0 && parentIdToCheck) {
            try {
              const ptq = query(collection(db, 'courses', targetCId, 'lessons', parentIdToCheck, 'tests'), limit(100));
              const ptSnap = await helperFetch(ptq, isVersionMatch);
              if (!ptSnap.empty) {
                fetchedTests = ptSnap.docs.map(d => ({ id: d.id, ...d.data() } as Test)).sort((a, b) => (a.order || 0) - (b.order || 0));
              }
            } catch (pe) {
              console.warn("Parent test fallback failed", pe);
            }
          }

          // Fallback 3: If still 0 and target is different from local lesson, check local course's tests
          if (fetchedTests.length === 0 && (targetCId !== course.id || targetLId !== lesson.id)) {
            try {
              const localT = query(collection(db, 'courses', course.id, 'lessons', lesson.id, 'tests'), limit(100));
              const lSnap = await helperFetch(localT, isVersionMatch);
              if (!lSnap.empty) {
                fetchedTests = lSnap.docs.map(d => ({ id: d.id, ...d.data() } as Test)).sort((a, b) => (a.order || 0) - (b.order || 0));
              }
            } catch (le) {}
          }

          // Fallback 4: If still 0 tests but questions exist, synthesize test representations so user can click them
          const poolQuestions = (currentFetchedQs && currentFetchedQs.length > 0) ? currentFetchedQs : questions;
          if (fetchedTests.length === 0 && poolQuestions.length > 0) {
            const distinctTestIds = Array.from(new Set(poolQuestions.map(q => q.testId).filter(Boolean))) as string[];
            if (distinctTestIds.length > 0) {
              fetchedTests = distinctTestIds.map((tid, idx) => ({
                id: tid,
                title: `Test ${idx + 1}`,
                courseId: targetCId,
                lessonId: targetLId,
                order: idx,
                isPublic: true,
                isPersonal: false,
                createdBy: 'system',
                createdAt: new Date().toISOString()
              } as Test));
            } else {
              // All questions are general (no testId)
              fetchedTests = [{
                id: 'orphaned',
                title: 'Genel Konu Testi',
                courseId: targetCId,
                lessonId: targetLId,
                order: 0,
                isPublic: true,
                isPersonal: false,
                createdBy: 'system',
                createdAt: new Date().toISOString()
              } as Test];
            }
          }

          if (fetchedTests.length > 0) {
            setTests(fetchedTests);
            try { 
              localStorage.setItem(`cache_tests_${currentLesson.id}`, JSON.stringify(fetchedTests));
              localStorage.setItem(`cache_tests_${targetLId}`, JSON.stringify(fetchedTests));
              localStorage.setItem(`cache_tests_${lesson.id}`, JSON.stringify(fetchedTests));
            } catch (e) { console.warn('Cache quota exceeded'); }
          }
          return fetchedTests;
        } catch (err) {
          console.error("fetchTests failed", err);
          return [];
        }
      };

      const fetchVocab = async () => {
        try {
          const vq = query(collection(db, 'courses', targetCId, 'lessons', targetLId, 'vocabulary'), limit(5000));
          const snapshot = await helperFetch(vq, isVersionMatch);
          const fetchedVocab = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Vocabulary));
          
          let globalVocab: any[] = [];
          try {
            const gq = query(collection(db, 'global_vocabulary'), limit(2000));
            const gSnapshot = await helperFetch(gq, false);
            globalVocab = gSnapshot.docs
              .map(docSnap => ({ id: docSnap.id, isPersonal: false, ...docSnap.data() }))
              .filter((v: any) => {
                const courseMatch = !v.courseId || v.courseId === course.id || v.courseId === targetCId;
                const lessonMatch = !v.lessonId || v.lessonId === currentLesson.id || v.lessonId === targetLId;
                return courseMatch && lessonMatch && (v.showInWorkshop !== false);
              });
          } catch (ge) {
            console.error("fetch global_vocabulary failed", ge);
          }

          let personalVocab: any[] = [];
          if (userProfile?.uid) {
            try {
              const pvq = query(
                collection(db, 'users', userProfile.uid, 'personal_vocabulary'), 
                where('lessonId', '==', currentLesson.id),
                limit(500)
              );
              const pSnapshot = await helperFetch(pvq, isVersionMatch);
              personalVocab = pSnapshot.docs.map(doc => ({ id: doc.id, isPersonal: true, ...doc.data() }));
            } catch (e) {}
          }
          
          const combinedAdmin = [...fetchedVocab, ...globalVocab];
          const seenKeys = new Set();
          const dedupedAdmin = combinedAdmin.filter(v => {
            const w = v.word?.trim().toLowerCase();
            const t = v.translation?.trim().toLowerCase();
            if (!w) return false;
            const key = `${w}_${t}`;
            if (seenKeys.has(key)) return false;
            seenKeys.add(key);
            return true;
          });

          const combinedVocab = [...dedupedAdmin, ...personalVocab];
          setVocabulary(combinedVocab);
          try { 
            localStorage.setItem(`cache_vocab_${currentLesson.id}`, JSON.stringify(combinedVocab));
            localStorage.setItem(`cache_vocab_${targetLId}`, JSON.stringify(combinedVocab));
            localStorage.setItem(`cache_vocab_${lesson.id}`, JSON.stringify(combinedVocab));
          } catch (e) { console.warn('Cache quota exceeded'); }
        } catch (err) {
          console.error("fetchVocab failed", err);
        }
      };

      const fetchSubLessons = async () => {
        try {
          let sq = query(collection(db, 'courses', targetCId, 'lessons'), where('parentLessonId', '==', targetLId));
          let snapshot = await helperFetch(sq, isVersionMatch);
          let docs = snapshot.docs;
          
          // Fallback: If 0 docs and target is different from local lesson, check local course's sublessons
          if (docs.length === 0 && (targetCId !== course.id || targetLId !== lesson.id)) {
            try {
              const localSq = query(collection(db, 'courses', course.id, 'lessons'), where('parentLessonId', '==', lesson.id));
              const localSnap = await helperFetch(localSq, isVersionMatch);
              if (localSnap && !localSnap.empty) {
                docs = localSnap.docs;
              }
            } catch(e) {}
          }

          let filtered = docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson)).sort((a, b) => (a.order || 0) - (b.order || 0));
          if (isShortcut || targetCId !== course.id || targetLId !== lesson.id) {
            filtered = filtered.map(l => ({
              ...l,
              isShortcut: true,
              shortcutTo: (l.isShortcut && l.shortcutTo) ? l.shortcutTo : { courseId: targetCId, lessonId: l.id }
            }));
          }
          if (userProfile?.role !== 'admin') filtered = filtered.filter(l => l.isPublic !== false);
          setSubLessons(filtered);
          try { 
            localStorage.setItem(`cache_sublessons_${currentLesson.id}`, JSON.stringify(filtered));
            localStorage.setItem(`cache_sublessons_${targetLId}`, JSON.stringify(filtered));
            localStorage.setItem(`cache_sublessons_${lesson.id}`, JSON.stringify(filtered));
          } catch (e) { console.warn('Cache quota exceeded'); }
        } catch (err) {
          console.error("fetchSubLessons failed", err);
        }
      };

      const fetchFlashcards = async () => {
        try {
          const fq = query(collection(db, 'courses', targetCId, 'lessons', targetLId, 'flashcards'), limit(100));
          const snapshot = await helperFetch(fq, isVersionMatch);
          const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).sort((a: any, b: any) => (a.order || 0) - (b.order || 0));
          
          // Merge with local storage cache to prevent empty cloud state from deleting locally generated items
          let localCards: any[] = [];
          try {
            const cached = localStorage.getItem(`cache_flashcards_${currentLesson.id}`) || localStorage.getItem(`cache_flashcards_${targetLId}`);
            if (cached) {
              localCards = JSON.parse(cached);
            }
          } catch(e) {}

          const combinedMap = new Map<string, any>();
          localCards.forEach(c => { if (c && c.id) combinedMap.set(c.id, c); });
          fetched.forEach(c => { if (c && c.id) combinedMap.set(c.id, c); });

          const finalized = Array.from(combinedMap.values());
          setFlashcards(finalized);
          try { 
            localStorage.setItem(`cache_flashcards_${currentLesson.id}`, JSON.stringify(finalized));
            localStorage.setItem(`cache_flashcards_${targetLId}`, JSON.stringify(finalized));
            localStorage.setItem(`cache_flashcards_${lesson.id}`, JSON.stringify(finalized));
          } catch (e) { console.warn('Cache quota exceeded'); }
        } catch (err) {
          console.error("fetchFlashcards failed", err);
        }
      };

      const fetchMnemonics = async () => {
        try {
          const mq = query(collection(db, 'courses', targetCId, 'lessons', targetLId, 'mnemonics'), limit(100));
          const snapshot = await helperFetch(mq, isVersionMatch);
          const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).sort((a: any, b: any) => (a.order || 0) - (b.order || 0));
          
          // Merge with local storage cache to prevent empty cloud state from deleting locally generated items
          let localMnemonics: any[] = [];
          try {
            const cached = localStorage.getItem(`cache_mnemonics_${currentLesson.id}`) || localStorage.getItem(`cache_mnemonics_${targetLId}`);
            if (cached) {
              localMnemonics = JSON.parse(cached);
            }
          } catch(e) {}

          const combinedMap = new Map<string, any>();
          localMnemonics.forEach(c => { if (c && c.id) combinedMap.set(c.id, c); });
          fetched.forEach(c => { if (c && c.id) combinedMap.set(c.id, c); });

          const finalized = Array.from(combinedMap.values());
          setMnemonics(finalized);
          try { 
            localStorage.setItem(`cache_mnemonics_${currentLesson.id}`, JSON.stringify(finalized));
            localStorage.setItem(`cache_mnemonics_${targetLId}`, JSON.stringify(finalized));
            localStorage.setItem(`cache_mnemonics_${lesson.id}`, JSON.stringify(finalized));
          } catch (e) { console.warn('Cache quota exceeded'); }
        } catch (err) {
          console.error("fetchMnemonics failed", err);
        }
      };

      // Run parallel queries on the resolved target lesson
      const fetchedQs = await fetchQuestions();
      await Promise.all([
        fetchTests(fetchedQs),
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
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, [course.id, activeCourseId, activeLessonId, currentLesson.id, lesson.id, userProfile?.role]);

  useEffect(() => {
    fetchContent();
  }, [lesson.id, activeLessonId, activeCourseId]);

  // Kursun Tüm Konu Özetlerini Yükleme (Diğer Derslerin Özetlerini de Görebilme)
  const fetchCourseSummaries = useCallback(async () => {
    if (!course?.id) return;
    try {
      const summariesMap = new Map<string, any>();

      // 1. Kurs altındaki topic_summaries kataloğunu kontrol et
      try {
        const catSnap = await getDocs(collection(db, 'courses', course.id, 'topic_summaries'));
        catSnap.docs.forEach(docSnap => {
          const data = docSnap.data();
          summariesMap.set(docSnap.id, { id: docSnap.id, testId: docSnap.id, courseId: course.id, ...data });
        });
      } catch (e) {
        console.warn("topic_summaries fetch warning", e);
      }

      // 2. Kursun tüm derslerini tara ve isSummary olan testleri topla
      try {
        const lessonsSnap = await getDocs(collection(db, 'courses', course.id, 'lessons'));
        const allLessonDocs = lessonsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Lesson));

        await Promise.all(allLessonDocs.map(async (les) => {
          try {
            const testsSnap = await getDocs(query(
              collection(db, 'courses', course.id, 'lessons', les.id, 'tests'),
              where('isSummary', '==', true)
            ));
            testsSnap.docs.forEach(tDoc => {
              const tData = tDoc.data();
              if (!summariesMap.has(tDoc.id)) {
                summariesMap.set(tDoc.id, {
                  id: tDoc.id,
                  testId: tDoc.id,
                  title: tData.title || `${les.title} Konu Özeti`,
                  courseId: course.id,
                  lessonId: les.id,
                  lessonTitle: les.title,
                  isSummary: true,
                  isPublic: true,
                  createdAt: tData.createdAt
                });
              }
            });
          } catch (err) {}
        }));
      } catch (le) {
        console.warn("Lessons fetch for summaries warning", le);
      }

      // 3. Global collectionGroup('topic_summaries') ile diğer kursların da özetlerini kapsa
      try {
        const globalSummarySnap = await getDocs(collectionGroup(db, 'topic_summaries'));
        globalSummarySnap.docs.forEach(docSnap => {
          const data = docSnap.data();
          if (!summariesMap.has(docSnap.id)) {
            summariesMap.set(docSnap.id, { id: docSnap.id, testId: docSnap.id, ...data });
          }
        });
      } catch (ge) {
        // gracefully ignore if collection group query requires composite index
      }

      const list = Array.from(summariesMap.values());
      setCourseSummaries(list);
    } catch (err) {
      console.error("Error loading course summaries:", err);
    }
  }, [course?.id]);

  useEffect(() => {
    fetchCourseSummaries();
  }, [fetchCourseSummaries]);

  const handleOpenSummary = async (summaryItem: any) => {
    // Eğer şu anki derse aitse doğrudan oynat
    if (summaryItem.lessonId === currentLesson.id || summaryItem.lessonId === activeLessonId) {
      setActiveExternalSummary(null);
      setSelectedTestId(summaryItem.testId || summaryItem.id);
      setIsPlayingTest(true);
      setShowOtherSummariesModal(false);
      return;
    }

    // Diğer derse aitse o dersin sorularını çekip harici özet olarak oynatıcıyı aç
    setIsLoadingOtherSummary(true);
    setAiStatus({ type: 'info', message: `"${summaryItem.lessonTitle || 'Ders'}" konu özeti yükleniyor...` });
    try {
      const targetCourseId = summaryItem.courseId || course.id;
      const targetLessonId = summaryItem.lessonId;
      const targetTestId = summaryItem.testId || summaryItem.id;

      let otherQuestions: Question[] = [];
      try {
        const qSnap = await getDocs(query(
          collection(db, 'courses', targetCourseId, 'lessons', targetLessonId, 'questions'),
          where('testId', '==', targetTestId)
        ));
        otherQuestions = qSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question));
      } catch (e) {
        console.warn("Target lesson questions query failed", e);
      }

      if (otherQuestions.length === 0) {
        const allQSnap = await getDocs(query(
          collection(db, 'courses', targetCourseId, 'lessons', targetLessonId, 'questions'),
          where('isSummary', '==', true)
        ));
        otherQuestions = allQSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question));
      }

      if (otherQuestions.length === 0) {
        alert("Bu derse ait konu özeti kartları henüz bulunamadı.");
        return;
      }

      otherQuestions.sort((a, b) => (a.order || 0) - (b.order || 0));

      setActiveExternalSummary({
        test: {
          id: targetTestId,
          title: summaryItem.title || `${summaryItem.lessonTitle || 'Ders'} Konu Özeti`,
          lessonTitle: summaryItem.lessonTitle || 'Konu Özeti',
          courseTitle: course.title,
          isSummary: true
        },
        questions: otherQuestions
      });
      setSelectedTestId(targetTestId);
      setIsPlayingTest(true);
      setShowOtherSummariesModal(false);
    } catch (err: any) {
      console.error("Failed to load other lesson summary:", err);
      alert("Konu özeti yüklenirken hata oluştu: " + (err.message || String(err)));
    } finally {
      setIsLoadingOtherSummary(false);
      setAiStatus(null);
    }
  };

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
  const [quizShowHint, setQuizShowHint] = useState(false);
  
  // Eşleştirme Oyunu İleri Durumu
  const [matchingEn, setMatchingEn] = useState<any[]>([]);
  const [matchingTr, setMatchingTr] = useState<any[]>([]);
  const [selectedEn, setSelectedEn] = useState<any>(null);
  const [selectedTr, setSelectedTr] = useState<any>(null);
  const [matchingMatches, setMatchingMatches] = useState<string[]>([]);
  const [matchingScore, setMatchingScore] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [revealedWords, setRevealedWords] = useState<Set<string>>(new Set());
  const [matchingPool, setMatchingPool] = useState<any[]>([]);
  const [matchingCurrentOffset, setMatchingCurrentOffset] = useState<number>(0);
  const [matchingFinished, setMatchingFinished] = useState<boolean>(false);

  const loadMatchingBatch = (pool: any[], offset: number) => {
    const nextFive = pool.slice(offset, offset + 5);
    const en = [...nextFive].sort(() => Math.random() - 0.5);
    const tr = [...nextFive].sort(() => Math.random() - 0.5);
    setMatchingEn(en);
    setMatchingTr(tr);
    setMatchingMatches([]);
    setMatchingCurrentOffset(offset);
  };

  // Batak State
  const [batakTable, setBatakTable] = useState<any[]>([]);
  const [batakTarget, setBatakTarget] = useState<any>(null);
  const [batakOptions, setBatakOptions] = useState<any[]>([]);
  const [batakStatus, setBatakStatus] = useState<'waiting' | 'quiz' | 'playing'>('waiting');
  const [batakKoz, setBatakKoz] = useState<string>('♠');
  const [batakScores, setBatakScores] = useState({ user: 0, ai1: 0, ai2: 0, ai3: 0 });
  const [batakTurn, setBatakTurn] = useState<number>(0); // 0: User, 1-3: AI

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

  const adminNotebooks = useMemo(() => {
    const adminWords = vocabulary.filter(v => !v.isPersonal);
    const notebooksMap = new Map<string, string>();
    notebooksMap.set('default', 'Sırça Akademi Atölyesi');
    
    adminWords.forEach(w => {
      if (w.notebookName && w.notebookId) {
        notebooksMap.set(w.notebookId, w.notebookName);
      } else if (w.notebookName) {
        const generatedId = w.notebookName.trim().toLowerCase().replace(/[^a-z0-9]/g, '_') || 'default';
        notebooksMap.set(generatedId, w.notebookName);
      }
    });

    return Array.from(notebooksMap.entries()).map(([id, name]) => ({ id, name }));
  }, [vocabulary]);

  const currentSourceVocab = useMemo(() => {
    if (workshopSource === 'admin') {
      const adminWords = vocabulary.filter(v => !v.isPersonal);
      if (selectedAdminNotebookId === 'all') {
        return adminWords;
      }
      return adminWords.filter(v => {
        const wordNotebookId = v.notebookId || (v.notebookName ? v.notebookName.trim().toLowerCase().replace(/[^a-z0-9]/g, '_') : 'default');
        return wordNotebookId === selectedAdminNotebookId || (selectedAdminNotebookId === 'default' && (!v.notebookId && !v.notebookName));
      });
    } else if (workshopSource === 'personal') {
      if (selectedNotebookId === 'all') {
        return vocabulary.filter(v => v.isPersonal);
      }
      return vocabulary.filter(v => v.isPersonal && (v.notebookId === selectedNotebookId || (selectedNotebookId === 'default' && (!v.notebookId || v.notebookId === 'default'))));
    }
    return vocabulary;
  }, [vocabulary, workshopSource, selectedNotebookId, selectedAdminNotebookId]);

  useEffect(() => {
    setGameType(null);
    setSelectedCategory(null);
  }, [workshopSource]);

  useEffect(() => {
    if (gameType === 'okey' && currentSourceVocab.length > 0) {
      // Initialize Okey 101 Rack (21 tiles)
      const colors = ['text-neutral-900', 'text-red-500', 'text-blue-500', 'text-amber-500'];
      let rack: any[] = Array.from({ length: 21 }, (_, i) => ({
        id: Math.random().toString(36).substr(2, 9) + i,
        value: Math.floor(Math.random() * 13) + 1,
        color: colors[Math.floor(Math.random() * colors.length)]
      })).sort((a, b) => a.value - b.value);
      
      // Pad to exactly 22 slots for the grid drag & drop
      while (rack.length < 22) {
        rack.push({ id: 'empty-' + Math.random().toString(36).substr(2, 9), isEmpty: true });
      }
      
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
    } else if (gameType === 'batak' && currentSourceVocab.length > 0) {
      // Initialize Batak Hand (13 cards)
      const suits = ['♠', '♥', '♦', '♣'];
      const values = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
      const hand = Array.from({ length: 13 }, () => ({
        suit: suits[Math.floor(Math.random() * suits.length)],
        value: values[Math.floor(Math.random() * values.length)]
      }));
      setBatakHand(hand);
      setBatakStatus('waiting');
    } else if (gameType === 'matching' && currentSourceVocab.length > 0) {
      const filtered = selectedCategory 
        ? currentSourceVocab.filter(v => v.category === selectedCategory)
        : currentSourceVocab;
      const pool = [...filtered].sort(() => Math.random() - 0.5);
      setMatchingPool(pool);
      setMatchingScore(0);
      setSelectedEn(null);
      setSelectedTr(null);
      setMatchingFinished(false);
      loadMatchingBatch(pool, 0);
    } else if (gameType === 'quiz' && currentSourceVocab.length > 0) {
      const filtered = selectedCategory 
        ? currentSourceVocab.filter(v => v.category === selectedCategory)
        : currentSourceVocab;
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
    } else if (gameType === 'lego' && currentSourceVocab.length > 0) {
      const filtered = selectedCategory 
        ? currentSourceVocab.filter(v => v.category === selectedCategory)
        : currentSourceVocab;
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
  }, [gameType, currentSourceVocab]);

  const loadQuizQuestion = (index: number) => {
    if (currentSourceVocab.length === 0) return;
    const currentQ = currentSourceVocab[index];
    
    // Generate 3 wrong options
    const others = currentSourceVocab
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
    setQuizShowHint(false);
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

  if (isPlayingSlideshow) {
    return (
      <div className="fixed inset-0 bg-neutral-950 z-[1000] flex flex-col overflow-hidden animate-[fadeIn_0.2s_ease-out]">
        <div className="bg-neutral-900 border-b border-neutral-800 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <button 
              onClick={() => { setIsPlayingSlideshow(false); setSelectedTestId(null); }}
              className="p-2 text-neutral-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-xl transition-all cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-white font-black text-sm md:text-base uppercase tracking-tight leading-none">
                {tests.find(t => t.id === selectedTestId)?.title || "Konu Slaytı & AI Sanatı"}
              </h1>
              <p className="text-[10px] text-neutral-500 font-bold uppercase tracking-wider mt-1.5">
                Sırça Akademi • İnteraktif Konu Materyali
              </p>
            </div>
          </div>
          <button
            onClick={() => { setIsPlayingSlideshow(false); setSelectedTestId(null); }}
            className="px-4 py-2 bg-white/5 hover:bg-[#cc0000] text-neutral-400 hover:text-white rounded-xl transition-all font-black text-xs uppercase tracking-widest cursor-pointer"
          >
            Kapat
          </button>
        </div>
        <div className="flex-1 bg-neutral-950 p-4 md:p-6 overflow-y-auto flex flex-col justify-start">
          <div className="max-w-4xl mx-auto w-full h-full flex flex-col">
            <LessonSlideshow 
              courseId={course.id}
              lessonId={currentLesson.id}
              lessonTitle={currentLesson.title}
              lessonContent={currentLesson.content || ""}
              isAdmin={isAdmin}
              onClose={() => { setIsPlayingSlideshow(false); setSelectedTestId(null); }}
              testId={selectedTestId || undefined}
            />
          </div>
        </div>
      </div>
    );
  }

  if (isPlayingTest) {
    const isExternal = !!activeExternalSummary;
    const activeTest = isExternal ? activeExternalSummary.test : tests.find(t => t.id === selectedTestId);
    const questionsToPlay = isExternal ? activeExternalSummary.questions : testQuestions;
    return (
      <TestPlayer 
        questions={questionsToPlay} 
        onClose={() => { 
          setIsPlayingTest(false); 
          setSelectedTestId(null); 
          setActiveExternalSummary(null);
        }} 
        courseTitle={course.title}
        lessonTitle={activeTest?.lessonTitle || currentLesson.title}
        testTitle={selectedTestId === 'all' ? 'Tüm Sorular' : (selectedTestId === 'orphaned' ? 'Genel Test' : activeTest?.title)}
        courseId={activeTest?.courseId || course.id}
        lessonId={activeTest?.lessonId || currentLesson.id}
        testId={selectedTestId || undefined}
        userProfile={userProfile}
        hasAiAccess={hasAiAccess}
        isBranchExam={!!activeTest?.isBranchExam}
        onQuestionAdded={(newQ: Question) => {
          setQuestions(prev => {
            const newQuestions = [...prev, newQ];
            newQuestions.sort((a, b) => (a.order || 0) - (b.order || 0));
            try { localStorage.setItem(`cache_questions_${currentLesson.id}`, JSON.stringify(newQuestions)); } catch (e) { console.warn('Cache quota exceeded'); }
            return newQuestions;
          });
        }}
        onQuestionUpdated={(updatedQ: Question) => {
          setQuestions(prev => {
            const newQuestions = prev.map(q => q.id === updatedQ.id ? updatedQ : q);
            try { localStorage.setItem(`cache_questions_${currentLesson.id}`, JSON.stringify(newQuestions)); } catch (e) { console.warn('Cache quota exceeded'); }
            return newQuestions;
          });
        }}
        onQuestionDeleted={(deletedQuestionId: string) => {
          setQuestions(prev => {
            const newQuestions = prev.filter(q => q.id !== deletedQuestionId);
            try { localStorage.setItem(`cache_questions_${currentLesson.id}`, JSON.stringify(newQuestions)); } catch (e) { console.warn('Cache quota exceeded'); }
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
            <>
              <button 
                onClick={async () => {
                  try {
                    const newLock = !(currentLesson as any).disableStudentAi;
                    await updateDoc(doc(db, 'courses', course.id, 'lessons', currentLesson.id), {
                      disableStudentAi: newLock
                    });
                    setCurrentLesson((prev: any) => ({ ...prev, disableStudentAi: newLock }));
                    alert(`Bu derste öğrenci yapay zeka kullanımı ${newLock ? 'KİLİTLENDİ (Kapalı)' : 'İZİN VERİLDİ (Açık)'}.`);
                  } catch (err: any) {
                    alert("Ayar güncellenirken hata: " + err.message);
                  }
                }}
                className={`flex items-center px-3.5 py-2.5 rounded-2xl transition-all font-black text-[10px] uppercase tracking-wider shadow-sm active:scale-95 border cursor-pointer ${
                  (currentLesson as any).disableStudentAi
                    ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                }`}
                title="Öğrencilerin bu ders içerisinde yapay zeka (Sırça AI, soru üretimi, podcast vb.) kullanmasını aç/kapat"
              >
                {(currentLesson as any).disableStudentAi ? (
                  <>
                    <Lock className="w-3.5 h-3.5 mr-1.5 text-rose-600" />
                    <span>Öğrenci AI: Kilitli</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                    <span>Öğrenci AI: Açık</span>
                  </>
                )}
              </button>
              <button 
                onClick={() => fetchContent(true)}
                disabled={loading}
                className="flex items-center bg-white border border-neutral-100 text-neutral-600 px-4 py-2.5 rounded-2xl hover:bg-neutral-50 transition-all font-black text-[10px] uppercase tracking-widest shadow-sm active:scale-95 group disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-2 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Güncelleniyor...' : 'Verileri Yenile'}
              </button>
            </>
          )}
          {!isAdmin && (currentLesson as any)?.disableStudentAi && (
            <div className="flex items-center px-3 py-2 bg-neutral-100 border border-neutral-200 text-neutral-500 rounded-2xl text-[10px] font-bold uppercase tracking-wider" title="Bu derste yapay zeka yönetici tarafından kilitlenmiştir">
              <Lock className="w-3.5 h-3.5 mr-1.5 text-neutral-400" />
              <span>Yapay Zeka Kilitli</span>
            </div>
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
            <h1 className="text-4xl md:text-6xl font-black tracking-tighter mb-8 leading-none text-neutral-900 uppercase">{currentLesson.title}</h1>
            
            {/* Konu Özeti & Sırça Notlar Hero Card */}
            {(() => {
              const summaryTest = systemTests.find(t => (t as any).isSummary);
              const summaryQuestionsCount = summaryTest ? questions.filter(q => q.testId === summaryTest.id).length : 0;
              const otherSummaries = courseSummaries.filter(s => s.lessonId !== currentLesson.id && s.lessonId !== activeLessonId);

              if (summaryTest) {
                return (
                  <div className="mb-10 bg-gradient-to-r from-emerald-950 via-teal-950 to-indigo-950 p-6 md:p-8 rounded-[2.5rem] border-2 border-emerald-500/40 text-white shadow-2xl relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 opacity-10 scale-150 rotate-12 pointer-events-none text-emerald-400 group-hover:scale-175 transition-transform duration-700">
                      <BookOpen className="w-28 h-28" />
                    </div>
                    <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                      <div className="space-y-2 max-w-xl">
                        <div className="inline-flex items-center space-x-2 bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 px-3.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-300 animate-pulse" />
                          <span>Sırça Notlar & Konu Özeti Hazır</span>
                        </div>
                        <h3 className="text-2xl md:text-3xl font-black tracking-tight text-white">{summaryTest.title || 'Nokta Atışı Konu Özeti & Sınav Notları'}</h3>
                        <p className="text-xs md:text-sm text-emerald-100/80 leading-relaxed font-medium">
                          🎯 {summaryQuestionsCount > 0 ? `${summaryQuestionsCount} Adet Nokta Atışı Bilgi Kartı` : 'Sınavda Çıkacak Maddeler'}, kritik tuzaklar, hafıza kodları ve <span className="text-amber-300 font-bold">Deniz & Mert Hoca Podcasti</span> bu ünite için hazırlandı.
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto shrink-0">
                        <button
                          onClick={() => {
                            setSelectedTestId(summaryTest.id);
                            setIsPlayingTest(true);
                          }}
                          className="w-full sm:w-auto px-6 py-4 bg-gradient-to-r from-emerald-400 via-teal-400 to-indigo-300 text-neutral-950 hover:brightness-110 rounded-2xl font-black text-xs uppercase tracking-wider shadow-xl flex items-center justify-center space-x-2.5 transition-all active:scale-95 cursor-pointer"
                        >
                          <BookOpen className="w-4 h-4 text-neutral-950" />
                          <span>Konu Özetini Oku & Dinle</span>
                        </button>
                        {otherSummaries.length > 0 && (
                          <button
                            onClick={() => setShowOtherSummariesModal(true)}
                            className="w-full sm:w-auto px-4 py-4 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 rounded-2xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                            title="Kursun diğer derslerine ait konu özetlerini gör"
                          >
                            <Layers className="w-4 h-4 text-emerald-300" />
                            <span>Diğer Dersler ({otherSummaries.length})</span>
                          </button>
                        )}
                        {hasAiAccess && (
                          <button
                            onClick={() => {
                              setShowAiSummaryModal(true);
                            }}
                            className="w-full sm:w-auto px-4 py-4 bg-white/10 hover:bg-white/20 text-white rounded-2xl font-bold text-xs uppercase tracking-wider border border-white/15 transition-all flex items-center justify-center space-x-1.5 cursor-pointer"
                            title="Yeni PDF veya Metin ile Konu Özeti Ekle/Yenile"
                          >
                            <FileUp className="w-4 h-4" />
                            <span className="text-[10px]">PDF Ekle</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              } else {
                // Bu derste henüz özet yok; diğer derslerin özetlerini göster
                const availableSummaries = courseSummaries;
                return (
                  <div className="mb-10 bg-gradient-to-r from-indigo-950 via-purple-950 to-neutral-900 p-6 md:p-8 rounded-[2.5rem] border-2 border-indigo-700/50 text-white shadow-xl relative overflow-hidden">
                    <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                      <div className="space-y-2 max-w-xl">
                        <div className="inline-flex items-center space-x-1.5 bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-300 animate-pulse" />
                          <span>Konu Özeti Modülü</span>
                        </div>
                        <h3 className="text-xl md:text-2xl font-black tracking-tight">
                          {availableSummaries.length > 0
                            ? `Kursun Diğer Derslerinde ${availableSummaries.length} Konu Özeti Hazır`
                            : "Bu ders için henüz Konu Özeti eklenmedi"}
                        </h3>
                        <p className="text-xs text-indigo-200/80 leading-relaxed font-medium">
                          {availableSummaries.length > 0
                            ? "Bu derse ait özet hazırlanırken, yöneticinin diğer derslerde oluşturduğu konu özetlerini hemen inceleyebilir, slayt ve podcast olarak dinleyebilirsiniz:"
                            : "Yönetici elindeki PDF veya ders notunu yüklediğinde; renkli başlıklar, sınavda çıkacak maddeler ve sesli podcast bu derste hazır olacaktır."}
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto shrink-0">
                        {availableSummaries.length > 0 && (
                          <button
                            onClick={() => setShowOtherSummariesModal(true)}
                            className="w-full sm:w-auto px-6 py-4 bg-gradient-to-r from-emerald-500 to-teal-600 text-white hover:brightness-110 rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center space-x-2 transition-all active:scale-95 shrink-0 cursor-pointer"
                          >
                            <BookOpen className="w-4 h-4" />
                            <span>Tüm Konu Özetlerini Gör ({availableSummaries.length})</span>
                          </button>
                        )}
                        {hasAiAccess && (
                          <button
                            onClick={() => {
                              setShowAiSummaryModal(true);
                            }}
                            className="w-full sm:w-auto px-6 py-4 bg-gradient-to-r from-indigo-500 to-purple-600 text-white hover:brightness-110 rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center space-x-2 transition-all active:scale-95 shrink-0 cursor-pointer"
                          >
                            <FileUp className="w-4 h-4" />
                            <span>PDF Yükle & Konu Özeti Çıkar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {availableSummaries.length > 0 && (
                      <div className="relative z-10 mt-6 pt-5 border-t border-indigo-700/40">
                        <div className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Hemen İnceleyebileceğiniz Konu Özetleri:</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {availableSummaries.slice(0, 4).map((s) => (
                            <button
                              key={s.id || s.testId}
                              onClick={() => handleOpenSummary(s)}
                              disabled={isLoadingOtherSummary}
                              className="px-3.5 py-2.5 rounded-xl bg-indigo-900/60 hover:bg-indigo-800 text-indigo-100 border border-indigo-500/30 text-xs font-bold flex items-center gap-2 transition-all active:scale-95 cursor-pointer shadow-sm hover:border-emerald-400/50"
                            >
                              <BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span className="truncate max-w-[200px]">{s.lessonTitle || s.title}</span>
                              <span className="text-[9px] bg-indigo-950 px-1.5 py-0.5 rounded text-indigo-300">
                                {s.questionCount ? `${s.questionCount} Kart` : 'Özet'}
                              </span>
                            </button>
                          ))}
                          {availableSummaries.length > 4 && (
                            <button
                              onClick={() => setShowOtherSummariesModal(true)}
                              className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-all cursor-pointer border border-white/10"
                            >
                              +{availableSummaries.length - 4} diğer özet
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }
            })()}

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
                        
                        <div className="mt-4 flex flex-wrap items-center gap-4 border-t pt-4 border-neutral-100">
                           <label className="flex items-center space-x-2 cursor-pointer group relative">
                             <span className="text-[10px] md:text-sm font-bold text-neutral-500 group-hover:text-neutral-800 transition-colors flex items-center">
                               Profesyonel OCR (Zorlu/Resimli PDF)
                               <div className="ml-1 relative group/tooltip">
                                 <HelpCircle className="w-3.5 h-3.5 text-blue-500" />
                                 <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-64 p-3 bg-neutral-900 text-white text-[10px] rounded-lg opacity-0 invisible group-hover/tooltip:opacity-100 group-hover/tooltip:visible transition-all z-10 pointer-events-none shadow-xl border border-white/10 leading-relaxed font-normal">
                                   <div className="font-bold text-amber-500 mb-1">DİKKAT: Nasıl Okutmalıyım?</div>
                                   <span className="text-emerald-400 font-bold">Kapalıyken:</span> Normal Word veya Metin PDF belgelerini yüklediğinizde ücretsiz ve anında okunur.<br/><br/>
                                   <span className="text-red-400 font-bold">Açıkken:</span> Görüntü tabanlı veya kilitli PDF dosyaları için Yapay Zekanın Profesyonel Optik Tanıma (OCR) motoru devreye girer. Maliyetlidir ancak çok başarılıdır. Matematik soru resimleri veya kitap taramaları için mutlaka açın.
                                 </div>
                               </div>
                             </span>
                             <div className={`w-10 h-5 rounded-full transition-colors relative shadow-inner ${useVisionAI ? 'bg-blue-600' : 'bg-neutral-200'}`}>
                               <input 
                                 type="checkbox" 
                                 className="hidden" 
                                 checked={useVisionAI}
                                 onChange={() => setUseVisionAI(!useVisionAI)}
                               />
                               <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${useVisionAI ? 'translate-x-5' : ''} shadow-sm`} />
                             </div>
                           </label>
                           <label className="flex items-center space-x-2 cursor-pointer group">
                             <span className="text-[10px] md:text-xs font-bold text-neutral-400 group-hover:text-neutral-600 transition-colors">Tablet Upload (Büyük)</span>
                             <div className={`w-10 h-5 rounded-full transition-colors relative ${isTabletMode ? 'bg-amber-600' : 'bg-neutral-200'}`}>
                               <input 
                                 type="checkbox" 
                                 className="hidden" 
                                 checked={isTabletMode}
                                 onChange={() => setIsTabletMode(!isTabletMode)}
                               />
                               <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${isTabletMode ? 'translate-x-5' : ''} shadow-sm`} />
                             </div>
                           </label>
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
                      {aiPartialResults && (
                        <div className="bg-amber-50 border-2 border-amber-200/60 p-5 rounded-2xl space-y-3 shadow-sm">
                          <div className="flex items-start space-x-3">
                            <Bot className="w-5 h-5 text-amber-600 animate-pulse mt-0.5" />
                            <div className="space-y-1">
                              <h4 className="text-xs font-black text-amber-900 uppercase tracking-tight">Yarım Kalan Soru / Materyal Üretimi Tespit Edildi!</h4>
                              <p className="text-[11px] font-bold text-amber-800 leading-relaxed">
                                Daha önce kota sınırlarına takıldığı için yarıda kalan <strong>{aiPartialResults.items.length} soruluk/materyallik</strong> bir çalışmanız mevcut. 
                                Aşağıdan daha hızlı veya farklı bir AI Modeli (örneğin <strong>Gemini 3.1 Flash</strong>) seçerek bu çalışmayı kaldığı yerden devam ettirebilir veya sıfırdan yeni bir üretim başlatabilirsiniz.
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 pt-2">
                            <button
                              type="button"
                              onClick={() => {
                                handleGenerateAiQuestions(undefined, undefined, aiPartialResults);
                              }}
                              className="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all"
                            >
                              Kaldığı Yerden Devam Et ({aiPartialResults.items.length} Soru Kaydedildi)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAiPartialResults(null);
                              }}
                              className="border border-amber-300 text-amber-700 hover:bg-amber-100 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all"
                            >
                              Çalışmayı Temizle & Yeni Başlat
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Generation Type Selection */}
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                          <Layers className="w-3 h-3 mr-1.5" /> Üretim Türü
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {[
                            { id: 'test', name: 'Test/Soru', icon: HelpCircle },
                            { id: 'summary', name: 'Konu Özeti', icon: BookOpen },
                            { id: 'flash', name: 'Flashcard', icon: Layers },
                            { id: 'mnemonic', name: 'Şifreli Öğrenme', icon: Cpu }
                          ].map(t => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setAiConfig(prev => ({
                                  ...prev, 
                                  genTypes: prev.genTypes.includes(t.id as any) 
                                    ? prev.genTypes.filter(g => g !== t.id)
                                    : [...prev.genTypes, t.id as any]
                                }));
                              }}
                              className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all min-h-[70px] ${
                                aiConfig.genTypes.includes(t.id as any)
                                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-md transform scale-105' 
                                  : 'border-indigo-100 bg-white text-indigo-400 hover:border-indigo-200'
                              }`}
                            >
                              <t.icon className={`w-5 h-5 mb-1 ${aiConfig.genTypes.includes(t.id as any) ? 'animate-pulse text-indigo-600' : ''}`} />
                              <span className="text-[9px] font-black uppercase tracking-tighter text-center">{t.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {(aiConfig.genTypes.includes('test') || aiConfig.genTypes.includes('summary') || aiConfig.genTypes.includes('pdf') || aiConfig.genTypes.includes('pptx') || aiConfig.genTypes.includes('visual')) && (
                        <div className="space-y-2">
                          <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                            <Edit3 className="w-3 h-3 mr-1.5" /> {
                              (aiConfig.genTypes.includes('pdf') || aiConfig.genTypes.includes('pptx') || aiConfig.genTypes.includes('visual')) 
                                ? 'Belge / Slayt / Görsel veya Üretim Grubu Başlığı (Opsiyonel)' 
                                : (aiConfig.genTypes.includes('summary'))
                                  ? 'Konu Anlatım / Test Başlığı (Opsiyonel)'
                                  : 'Test Başlığı (Opsiyonel)'
                            }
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
                          <HelpCircle className="w-3 h-3 mr-1.5" /> Soru/Kart veya Slayt Sayısı
                        </label>
                        <select 
                          value={aiConfig.count}
                          onChange={(e) => setAiConfig({...aiConfig, count: parseInt(e.target.value)})}
                          className="w-full bg-white border border-indigo-100 p-3 rounded-xl font-bold text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm"
                        >
                          <option value={0}>🤖 Otomatik (İçeriğe Göre Yetecek Kadar)</option>
                          {[1, 2, 3, 4, 5, 10, 15, 20, 30, 50, 100, 150].map(v => <option key={v} value={v}>{v} Adet</option>)}
                        </select>
                      </div>

                      {(aiConfig.genTypes.includes('test') || aiConfig.genTypes.includes('pdf') || aiConfig.genTypes.includes('pptx') || aiConfig.genTypes.includes('visual')) && (
                        <>
                          <div className="space-y-2">
                            <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center">
                              <ShieldCheck className="w-3 h-3 mr-1.5" /> Sınav / Hedef Formatı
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
                              <Palette className="w-3 h-3 mr-1.5" /> Anlatım & Soru Tarzı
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
                          onChange={(e) => {
                            const val = e.target.value;
                            setAiConfig(prev => ({
                              ...prev,
                              modelId: val,
                              genTypes: val === 'gemini-3.1-flash-image' ? ['visual'] : prev.genTypes
                            }));
                          }}
                          className="w-full bg-white border border-indigo-100 p-3 rounded-xl font-bold text-sm focus:ring-2 ring-indigo-500 outline-none shadow-sm"
                        >
                          {UPLOADER_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </div>

                      {/* Custom Directives / Commands */}
                      <div className="col-span-full space-y-2">
                        <label className="text-[10px] font-black text-indigo-900 uppercase tracking-widest flex items-center justify-between">
                          <span className="flex items-center"><Bot className="w-3 h-3 mr-1.5" /> Üretim Talimatları / Özel Komutlar</span>
                          <span className="text-[8px] text-indigo-500 font-bold tracking-tight">İçeriğin kalitesini artırın ve özelleştirin</span>
                        </label>
                        <textarea
                          value={aiConfig.customInstructions || ''}
                          onChange={(e) => setAiConfig({...aiConfig, customInstructions: e.target.value})}
                          placeholder="Örn: 'Romen rakamlı öncülleri kalınlaştır (<b> etiketiyle)', 'Önemli kısımları vurgula', 'Açıklamalarda hangi tarz sorular çıkabileceğine ve püf noktalara odaklan', 'Dili basitleştir'..."
                          className="w-full h-16 bg-white border border-indigo-100 p-3 rounded-xl font-semibold text-xs focus:ring-2 ring-indigo-500 outline-none shadow-sm resize-none placeholder:text-indigo-300"
                        />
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

            <div className="relative">
              <div 
                className={`prose prose-neutral prose-lg max-w-none prose-headings:font-black prose-headings:tracking-tighter prose-p:leading-relaxed prose-p:text-neutral-600 prose-strong:text-neutral-900 text-justify hyphens-auto transition-all duration-300 ${
                  isContentCollapsed ? 'line-clamp-2 overflow-hidden max-h-[3.8rem]' : ''
                }`} 
                style={{ textAlignLast: 'left' }}
              >
                <ReactMarkdown components={safeMarkdownComponents} rehypePlugins={[rehypeRaw]}>{currentLesson.content || (subLessons.length > 0 ? 'Bu ana başlık altında alt konular bulunmaktadır. Çalışmak istediğiniz konuyu ve testleri aşağıdan seçebilirsiniz.' : 'Bu konu için henüz içerik eklenmemiş.')}</ReactMarkdown>
              </div>

              {isContentCollapsed && currentLesson.content && currentLesson.content.length > 100 && (
                <div className="absolute bottom-0 left-0 right-0 h-8 bg-gradient-to-t from-white to-transparent pointer-events-none" />
              )}

              {currentLesson.content && currentLesson.content.length > 150 && (
                <div className="mt-2.5 flex justify-start">
                  <button
                    onClick={() => setIsContentCollapsed(!isContentCollapsed)}
                    className="text-xs font-black uppercase tracking-widest text-blue-600 hover:text-blue-700 flex items-center gap-1 bg-blue-50/50 px-3.5 py-1.5 rounded-xl hover:bg-blue-50 transition-all active:scale-95 border border-blue-100/50"
                  >
                    {isContentCollapsed ? (
                      <>
                        <span>Devamını Gör</span>
                        <ChevronDown className="w-3.5 h-3.5 animate-bounce" />
                      </>
                    ) : (
                      <>
                        <span>Daha Az Gör</span>
                        <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              )}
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
                {(systemTests.length > 0 || questions.length > 0) ? (
                  <>Bu konuyla ilgili <span className="text-white">{systemTests.length + (questions.filter(q => !q.testId || !tests.find(t => t.id === q.testId)).length > 0 ? 1 : 0)}</span> adet test bulunuyor. Kendini test etmeye hazır mısın?</>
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

                {systemTests.map((test) => {
                  const isSlideshow = (test as any).isSlideshow;
                  const isSummaryTest = (test as any).isSummary;
                  return (
                    <div key={test.id} className="relative group">
                      <div 
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedTestId(test.id);
                          if (isSlideshow) {
                            setIsPlayingSlideshow(true);
                          } else {
                            setIsPlayingTest(true);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedTestId(test.id);
                            if (isSlideshow) {
                              setIsPlayingSlideshow(true);
                            } else {
                              setIsPlayingTest(true);
                            }
                          }
                        }}
                        className={`w-full cursor-pointer flex items-center justify-between ${
                          isSummaryTest 
                            ? 'bg-gradient-to-r from-emerald-950/60 via-teal-950/40 to-neutral-900 border-emerald-500/40 hover:border-emerald-400 hover:from-emerald-900/80 hover:to-teal-900/80' 
                            : isSlideshow 
                            ? 'bg-white/5 hover:bg-indigo-600 hover:border-indigo-500 border-white/10' 
                            : test.isBranchExam 
                            ? 'bg-white/5 hover:bg-purple-600 hover:border-purple-500 border-white/10' 
                            : 'bg-white/5 hover:bg-blue-600 hover:border-blue-500 border-white/10'
                        } text-white p-5 rounded-2xl font-black text-sm uppercase tracking-widest transition-all group border active:scale-95`}
                      >
                        <div className="flex items-center space-x-4">
                          <div className={`p-2 rounded-xl transition-all ${isSummaryTest ? 'bg-emerald-500/20 text-emerald-300 group-hover:bg-emerald-400 group-hover:text-neutral-950' : 'bg-white/5 group-hover:bg-white/20'}`}>
                            {isSummaryTest ? (
                              <BookOpen className="w-4 h-4 group-hover:scale-110 transition-transform" />
                            ) : isSlideshow ? (
                              <Layers className="w-4 h-4 text-indigo-400 group-hover:text-white group-hover:scale-110 transition-transform" />
                            ) : (
                              <Play className="w-4 h-4 fill-current group-hover:scale-110 transition-transform" />
                            )}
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
                                <span className={`text-[8px] font-bold uppercase tracking-widest ${isSummaryTest ? 'text-emerald-400' : 'opacity-40'}`}>
                                  {isSummaryTest ? '📖 NOKTA ATIŞI KONU ÖZETİ & DERS NOTU (PODCASTLİ)' : isSlideshow ? 'SLAYT SUNUMU & INTERAKTIF NOT' : (test.isBranchExam ? '🔥 KİŞİSEL BRANŞ DENEMESİ (YANLIŞLAR)' : 'Etkileşimli Sınav')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center space-x-4">
                          <div className="text-right">
                            <span className={`text-[10px] font-black uppercase ${isSummaryTest ? 'text-emerald-300' : 'opacity-50'}`}>
                              {isSummaryTest 
                                ? `${(questions.filter(q => q.testId === test.id).length || 0)} KONU NOTU` 
                                : isSlideshow 
                                ? `${(test as any).slides?.length || 0} SLAYT / GÖRSEL` 
                                : (test.isBranchExam ? `${test.questions?.length || 0} Soru` : `${(questions.filter(q => q.testId === test.id).length || (tests.length === 1 && questions.length > 0 ? questions.length : 0))} Soru`)
                              }
                            </span>
                          </div>
                          
                          {(isAdmin || test.createdBy === userProfile?.uid) && (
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
                  );
                })}
              </div>
              
              {systemTests.length === 0 && questions.filter(q => !q.testId).length === 0 && personalFlashcards.length === 0 && personalMnemonics.length === 0 && (
                <div className="mt-6 flex flex-col items-center justify-center space-y-2 text-neutral-600 font-black text-[10px] uppercase tracking-widest text-center">
                  <div className="flex items-center space-x-2">
                    <XCircle className="w-3 h-3" />
                    <span>Şu an aktif içerik bulunmuyor</span>
                  </div>
                </div>
              )}

              {personalFlashcards.length > 0 && (
                  <div className="relative group">
                    <div 
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setWorkshopDefaultTab('cards');
                        setWorkshopCards(personalFlashcards.map(f => ({ 
                          id: f.id, 
                          title: f.word || f.front || '(Soru Kartı)', 
                          front: f.front || f.word || (f as any).question || (f as any).Soru || (f as any).title || '', 
                          back: f.back || f.answer || (f as any).explanation || (f as any).description || (f as any).Cevap || '', 
                          type: 'flashcard' 
                        })));
                        setShowSelfImprovementWorkshop(true);
                      }}
                      className="w-full cursor-pointer flex items-center justify-between bg-white/5 hover:bg-emerald-600 text-white p-5 rounded-2xl font-black text-sm uppercase tracking-widest transition-all group border border-white/10 hover:border-emerald-500 active:scale-95"
                    >
                      <div className="flex items-center space-x-4">
                        <div className="p-2 bg-white/5 rounded-xl group-hover:bg-white/20 transition-all">
                          <Layers className="w-4 h-4 text-emerald-400 group-hover:text-white group-hover:scale-110 transition-transform" />
                        </div>
                        <div className="text-left">
                          <span className="block text-xs uppercase">Sana Özel Flashkartlar</span>
                          <span className="text-[8px] opacity-40 font-bold uppercase tracking-widest">Atölye (Yapay Zeka)</span>
                        </div>
                      </div>
                      <span className="text-[10px] opacity-50 font-black uppercase text-right">{personalFlashcards.length} KART</span>
                    </div>
                  </div>
              )}

              {personalMnemonics.length > 0 && (
                  <div className="relative group">
                    <div 
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setWorkshopDefaultTab('cards');
                        setWorkshopCards(personalMnemonics.map(m => ({ 
                          id: m.id, 
                          title: m.title || m.term || 'Hafıza Şifresi', 
                          front: m.code || m.term || m.front || m.title || '', 
                          back: m.description || m.mnemonics || m.back || m.content || '', 
                          type: 'encrypted' 
                        })));
                        setShowSelfImprovementWorkshop(true);
                      }}
                      className="w-full cursor-pointer flex items-center justify-between bg-white/5 hover:bg-amber-600 text-white p-5 rounded-2xl font-black text-sm uppercase tracking-widest transition-all group border border-white/10 hover:border-amber-500 active:scale-95"
                    >
                      <div className="flex items-center space-x-4">
                        <div className="p-2 bg-white/5 rounded-xl group-hover:bg-white/20 transition-all">
                          <BrainCircuit className="w-4 h-4 text-amber-400 group-hover:text-white group-hover:scale-110 transition-transform" />
                        </div>
                        <div className="text-left">
                          <span className="block text-xs uppercase">Sana Özel Zihin Kartları</span>
                          <span className="text-[8px] opacity-40 font-bold uppercase tracking-widest">Şifreli Öğrenme (Yapay Zeka)</span>
                        </div>
                      </div>
                      <span className="text-[10px] opacity-50 font-black uppercase text-right">{personalMnemonics.length} KART</span>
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

            <div className="mb-10 w-full text-left">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between p-6 sm:p-8 bg-neutral-900 rounded-[2.5rem] md:rounded-[3rem] border border-white/5 gap-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-6">
                  <div className="w-16 h-16 bg-neutral-800 rounded-3xl flex items-center justify-center border border-neutral-700 shrink-0">
                      <Sparkles className="w-8 h-8 text-indigo-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                      <h2 className="text-xl sm:text-2xl font-black tracking-tighter uppercase text-white leading-tight">Kendini Kendin Geliştir Atölyesi</h2>
                      <p className="text-neutral-400 text-xs font-bold uppercase tracking-widest mt-1">Sana Özel Kart Sistemleri ve Kaynaksız AI Test Üretimi</p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0 w-full lg:w-auto">
                  <button 
                    onClick={() => {
                      if (!hasAiAccess) {
                        alert("Bu ders içerisinde Yapay Zeka kullanımı yönetici tarafından kilitlenmiştir veya erişim izniniz bulunmamaktadır. Lütfen yönetici ile iletişime geçiniz.");
                        return;
                      }
                      setWorkshopDefaultTab('chat');
                      setShowSelfImprovementWorkshop(true);
                    }}
                    className={`w-full lg:w-auto px-6 py-4 lg:py-3 rounded-2xl font-black text-xs uppercase tracking-widest transition-all shadow-xl active:scale-95 flex items-center justify-center gap-2 border cursor-pointer ${
                      hasAiAccess 
                        ? 'bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white border-violet-500/30' 
                        : 'bg-neutral-800 text-neutral-400 border-neutral-700 hover:bg-neutral-750'
                    }`}
                    title={hasAiAccess ? "Sırça AI & Soru Üret" : "Yapay Zeka Kilitli (Yönetici İzni Gerekli)"}
                  >
                    {hasAiAccess ? (
                      <>
                        <Sparkles className="w-4 h-4 animate-pulse shrink-0 text-amber-300" />
                        <span>💬 Sırça AI & Soru Üret</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4 shrink-0 text-neutral-400" />
                        <span>Sırça AI (Kilitli)</span>
                      </>
                    )}
                  </button>

                  <button 
                    onClick={() => {
                      if (!hasAiAccess) {
                        alert("Yapay zeka podcast üretimi için yönetici izni gereklidir.");
                        return;
                      }
                      setWorkshopDefaultTab('podcast');
                      setShowSelfImprovementWorkshop(true);
                    }}
                    className={`w-full lg:w-auto px-6 py-4 lg:py-3 rounded-2xl font-black text-xs uppercase tracking-widest transition-all shadow-xl active:scale-95 flex items-center justify-center gap-2 border cursor-pointer ${
                      hasAiAccess 
                        ? 'bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-500/30' 
                        : 'bg-neutral-800 text-neutral-400 border-neutral-700 hover:bg-neutral-750'
                    }`}
                    title={hasAiAccess ? "AI Podcast & Sesli Not Atölyesi" : "Yapay Zeka Kilitli (Yönetici İzni Gerekli)"}
                  >
                    {hasAiAccess ? (
                      <>
                        <Headphones className="w-4 h-4 animate-pulse shrink-0" />
                        <span>🎙️ AI Podcast Atölyesi</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4 shrink-0 text-neutral-400" />
                        <span>Podcast Atölyesi (Kilitli)</span>
                      </>
                    )}
                  </button>

                  <button 
                    onClick={() => {
                      if (!hasAiAccess) {
                        alert("Bu derste Yapay Zeka ile hızlı soru üretimi için yönetici izni gereklidir.");
                        return;
                      }
                      setShowQuickGenerate(!showQuickGenerate);
                    }}
                    className={`w-full lg:w-auto px-6 py-4 lg:py-3 rounded-2xl font-black text-xs uppercase tracking-widest transition-all shadow-xl active:scale-95 border cursor-pointer ${
                      !hasAiAccess
                        ? 'bg-neutral-800 text-neutral-400 border-neutral-700 hover:bg-neutral-750'
                        : showQuickGenerate 
                        ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' 
                        : 'bg-white/5 text-white/90 border-white/10 hover:bg-white/10'
                    }`}
                    title={hasAiAccess ? "AI İle Hızlı Soru Üret" : "Yapay Zeka Kilitli (Yönetici İzni Gerekli)"}
                  >
                    {!hasAiAccess ? (
                      <span className="flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-neutral-400" />
                        <span>Hızlı Soru Üret (Kilitli)</span>
                      </span>
                    ) : (
                      showQuickGenerate ? 'Üretimi İptal Et' : 'AI İle Hızlı Soru Üret'
                    )}
                  </button>
                </div>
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
                            max="150" 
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
                                const wCards = group.items.map(c => ({ 
                                  id: c.id, 
                                  title: c.word || c.front || '(Soru Kartı)', 
                                  front: c.front || c.word || (c as any).question || (c as any).Soru || (c as any).title || '', 
                                  back: c.back || c.answer || (c as any).explanation || (c as any).description || (c as any).Cevap || '', 
                                  type: 'flashcard' as const 
                                }));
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
                                const wCards = group.items.map(m => ({ 
                                  id: m.id, 
                                  title: m.title || m.term || 'Hafıza Şifresi', 
                                  front: m.code || m.term || m.front || m.title || '', 
                                  back: m.description || m.mnemonics || m.back || m.content || '', 
                                  type: 'encrypted' as const 
                                }));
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

              {/* Saved Podcasts */}
              <div className="bg-white/[0.02] border border-white/5 rounded-[3rem] p-8 space-y-6">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-purple-500/10 rounded-xl flex items-center justify-center border border-purple-500/20">
                      <Headphones className="w-5 h-5 text-purple-400" />
                    </div>
                    <h4 className="text-[12px] font-black uppercase tracking-[0.2em] text-purple-100">Kayıtlı Podcastlerim</h4>
                  </div>
                  <span className="text-[10px] font-black bg-purple-500/20 text-purple-400 px-2 py-0.5 rounded-lg">{filteredPodcasts.length}</span>
                </div>
                <div className="space-y-4 max-h-[350px] overflow-y-auto no-scrollbar pr-2">
                  {filteredPodcasts.length === 0 ? (
                    <div className="bg-white/[0.01] rounded-3xl p-8 border border-dashed border-white/5 text-center flex flex-col items-center justify-center space-y-3">
                      <div className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center">
                        <XCircle className="w-6 h-6 text-neutral-700" />
                      </div>
                      <p className="text-[10px] font-bold text-neutral-600 uppercase tracking-widest">Podcast bulunamadı</p>
                    </div>
                  ) : (
                    <div className="contents">
                      <div className="space-y-4">
                        {filteredPodcasts.map((podcast, idx) => (
                          <div key={podcast.id || idx} className="bg-white/5 border border-white/10 rounded-2xl p-4 cursor-pointer hover:bg-white/10 transition-colors"
                            onClick={() => {
                              setActivePodcastToLoad(podcast);
                              setWorkshopDefaultTab('podcast');
                              setShowSelfImprovementWorkshop(true);
                            }}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[10px] font-black text-purple-400 uppercase tracking-wider">{podcast.speakerCount} Kişi (Podcast)</span>
                            </div>
                            <h5 className="text-[13px] font-bold text-white mb-2 leading-tight">{podcast.title || 'İsimsiz Podcast'}</h5>
                            <span className="text-[9px] text-neutral-400 font-mono">{podcast.createdAt}</span>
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
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-white overflow-hidden">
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

                                  {selectionIsGeneratingExample && (
                                    <div className="mt-4 p-4 rounded-2xl bg-indigo-50/50 border border-indigo-100/50 text-center text-[10px] text-indigo-500 font-black tracking-widest uppercase animate-pulse flex items-center justify-center gap-1.5">
                                      <Sparkles className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                                      <span>Akıllı Öğreti Notu Hazırlanıyor...</span>
                                    </div>
                                  )}

                                  {selectionExample && !selectionIsGeneratingExample && (() => {
                                    const parsed = parseExample(selectionExample);
                                    return (
                                      <div className="mt-4 p-4 rounded-2xl bg-indigo-50 border border-indigo-100 text-left space-y-2">
                                        <div className="flex items-center gap-1.5 text-[9px] font-black text-indigo-600 uppercase tracking-widest">
                                          <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                                          <span>AKILLI ÖĞRETİ SİSTEMİ ÖNİZLEME</span>
                                        </div>
                                        {parsed.en && (
                                          <div className="flex items-start gap-2 justify-between">
                                            <p className="text-xs text-neutral-800 italic font-bold flex-1">
                                              "{parsed.en}"
                                            </p>
                                            <button
                                              onClick={(e) => { e.stopPropagation(); playSpeech(parsed.en, 'en', true); }}
                                              className="p-1.5 rounded-lg bg-white hover:bg-neutral-100 text-neutral-500 hover:text-indigo-600 border border-neutral-100/60 shadow-sm flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                              title="Cümleyi Seslendir"
                                            >
                                              <Volume2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        )}
                                        {parsed.tr && (
                                          <p className="text-xs text-indigo-800 font-semibold mt-1">
                                            Türkçe Çeviri: {parsed.tr}
                                          </p>
                                        )}
                                        {parsed.note && (
                                          <div className="p-2.5 rounded-xl bg-indigo-600/10 border border-indigo-600/20 text-[10px] text-indigo-700 font-bold leading-relaxed flex items-start gap-1.5">
                                            <span className="shrink-0">💡</span>
                                            <span>{parsed.note}</span>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}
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
          uid={userProfile?.uid}
          isAdmin={isAdmin}
          hasAiAccess={hasAiAccess}
          onClose={() => {
            setShowSelfImprovementWorkshop(false);
            setWorkshopCards(undefined);
            setWorkshopStartIndex(0);
            setActivePodcastToLoad(null);
            
            // Reload local podcasts back to state when modal closes
            try {
              const savedPods = localStorage.getItem('sirca_saved_podcasts');
              if (savedPods) {
                 const parsed = JSON.parse(savedPods);
                 setSavedPodcasts(parsed);
              }
            } catch(e) {}
          }} 
          initialCards={workshopCards} 
          startIndex={workshopStartIndex} 
          defaultTab={workshopDefaultTab}
          activePodcastToLoad={activePodcastToLoad}
          lessonContext={{
            id: activeLessonId,
            courseId: activeCourseId,
            title: currentLesson.title,
            content: currentLesson.content || "",
            vocabulary: (vocabulary || []).map(v => ({ word: v.word || '', meaning: v.translation || '' }))
          }}
          onCardsGenerated={async (newCards) => {
            try {
              const { doc, setDoc } = await import('firebase/firestore');
              const flashcardsRef = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'flashcards');
              const mnemonicsRef = collection(db, 'courses', activeCourseId, 'lessons', activeLessonId, 'mnemonics');
              
              const newFlashcards = [];
              const newMnemonics = [];

              for (const card of newCards) {
                const isMnemonic = card.type === 'encrypted';
                const targetRef = isMnemonic ? mnemonicsRef : flashcardsRef;
                const docRef = doc(targetRef, card.id);
                
                let data: any = {
                  id: card.id,
                  createdAt: new Date().toISOString(),
                  createdBy: auth.currentUser?.uid || userProfile?.uid || 'anonymous'
                };

                if (isMnemonic) {
                  data = {
                    ...data,
                    title: card.title || 'Şifre',
                    code: card.front,
                    description: card.back
                  };
                  newMnemonics.push(data);
                } else {
                  data = {
                    ...data,
                    type: 'flashcard',
                    word: card.front,
                    answer: card.back
                  };
                  newFlashcards.push(data);
                }

                await setDoc(docRef, data);
              }

              if (newFlashcards.length > 0) {
                setFlashcards(prev => {
                  const updated = [...prev, ...newFlashcards];
                  localStorage.setItem(`cache_flashcards_${currentLesson.id}`, JSON.stringify(updated));
                  return updated;
                });
              }
              
              if (newMnemonics.length > 0) {
                setMnemonics(prev => {
                  const updated = [...prev, ...newMnemonics];
                  localStorage.setItem(`cache_mnemonics_${currentLesson.id}`, JSON.stringify(updated));
                  return updated;
                });
              }

              // update local workshop cards state if we are currently viewing it
              setWorkshopCards(prev => {
                if (!prev) return prev;
                return [...prev, ...newCards];
              });
              await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
            } catch (err) {
              console.error("Error saving newly generated cards to firebase:", err);
            }
          }}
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
              await updateContentVersion(`courses/${course.id}/lessons/${currentLesson.id}`);
            } catch (err) {
              const path = `courses/${course.id}/lessons/${currentLesson.id}/${workshopCards?.find(c => c.id === id)?.type === 'flashcard' ? 'flashcards' : 'mnemonics'}`;
              handleFirestoreError(err, OperationType.DELETE, path);
            }
          }}
          onTestGenerated={(testId) => {
            fetchContent(true);
            if (testId) {
              setShowSelfImprovementWorkshop(false);
              setWorkshopCards(undefined);
              setWorkshopStartIndex(0);
              setActivePodcastToLoad(null);
              handleStartTest(testId);
            }
          }}
        />
      }
      </AnimatePresence>
      
      {/* Games Modal */}
      <AnimatePresence>
        {showGames && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-neutral-50 overflow-hidden">
            <motion.div 
              initial={{ opacity: 0, scale: 1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1 }}
              className="bg-white w-full h-full overflow-hidden flex flex-col"
            >
              <div 
                ref={containerRef} 
                className={`h-full w-full max-w-full overflow-x-hidden overflow-y-auto relative no-scrollbar flex flex-col transition-colors duration-300 ${
                  gameType !== null ? 'bg-neutral-50' : 'bg-white'
                }`}
              >
                {/* Professional Header - Three Bar Layout (09.20 Standard) */}
                <div className={`sticky top-0 z-50 transition-transform duration-300 ${!showHeader ? '-translate-y-full' : 'translate-y-0'}`}>
                  {/* Brand Bar (Dynamic Color) */}
                  <div 
                    className={`transition-all duration-300 ${theme.bg} text-white select-none px-4 flex items-center overflow-hidden ${
                      (isHeaderShrunk || gameType !== null) ? 'h-0 opacity-0 py-0' : 'py-3 md:py-4 h-16 md:h-24'
                    }`}
                  >
                    {/* Back Button */}
                    <button 
                      onClick={() => {
                        if (workshopSource !== null) {
                          setWorkshopSource(null);
                          setGameType(null);
                        } else {
                          setShowGames(false);
                          setGameType(null);
                        }
                      }}
                      className="bg-white/10 hover:bg-white/20 text-white p-1.5 md:p-2 rounded-xl transition-all flex items-center space-x-1 z-20"
                    >
                      <ArrowLeft className="w-4 h-4 md:w-5 md:h-5" />
                      <span className="hidden sm:inline font-black text-[10px] md:text-xs uppercase">GERİ</span>
                    </button>

                    {/* Centered Brand Title */}
                    <div className="flex-1 flex flex-col items-center text-center px-1">
                      <h1 className="text-sm sm:text-base md:text-2xl font-black tracking-tight leading-none uppercase">
                         SIRÇA AKADEMİ
                      </h1>
                      <p className="text-[9px] sm:text-[10px] md:text-sm font-black tracking-wider uppercase mt-1 opacity-90">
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
                    className={`transition-all duration-300 ${theme.bg} flex items-center px-4 relative overflow-hidden ${
                      (isHeaderShrunk || gameType !== null) ? 'h-0 opacity-0 py-0' : 'h-12 md:h-16 shadow-lg'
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
                  {workshopSource !== null && (
                    <div className={`transition-all duration-300 ${isHeaderShrunk ? 'opacity-0 h-0 overflow-hidden pointer-events-none' : theme.subColor} border-b border-black/5 py-1.5 px-3 md:px-6 shadow-sm flex flex-col w-full max-w-full overflow-hidden gap-1.5`}>
                      <div className="flex overflow-x-auto no-scrollbar gap-2 w-full items-center flex-nowrap shrink-0 py-1 snap-x scroll-smooth">
                        <div className="flex bg-black/5 p-1 rounded-full border border-black/5 mr-1 shrink-0 snap-start">
                          <button
                            onClick={() => setWorkshopSource('admin')}
                            className={`px-4 py-1.5 rounded-full font-black text-[10px] uppercase tracking-tighter transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                              workshopSource === 'admin' 
                                ? 'bg-neutral-900 text-white shadow-md' 
                                : 'text-neutral-500 hover:text-neutral-950'
                            }`}
                          >
                            SIRÇA AKADEMİ ({vocabulary.filter(v => !v.isPersonal).length})
                          </button>
                          <button
                            onClick={() => setWorkshopSource('personal')}
                            className={`px-4 py-1.5 rounded-full font-black text-[10px] uppercase tracking-tighter transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                              workshopSource === 'personal' 
                                ? 'bg-neutral-900 text-white shadow-md' 
                                : 'text-neutral-500 hover:text-neutral-950'
                            }`}
                          >
                            Bireysel ({vocabulary.filter(v => v.isPersonal).length})
                          </button>
                        </div>

                        {gameType !== null && (
                          <button
                            onClick={() => {
                              setGameType(null);
                            }}
                            className="flex items-center space-x-1.5 px-4 py-2.5 rounded-full whitespace-nowrap font-black text-[11px] uppercase tracking-tighter bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-900 shadow-md transition-all active:scale-95 cursor-pointer mr-1 shrink-0 snap-start"
                          >
                            <ArrowLeft className="w-3.5 h-3.5 text-white" />
                            <span>Geri</span>
                          </button>
                        )}
                        {[
                          { id: 'matching', label: 'Hızlı Oyun', icon: Gamepad2 },
                          { id: 'quiz', label: 'Mini Test', icon: HelpCircle },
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
                            className={`flex items-center space-x-2 px-6 py-2.5 rounded-full whitespace-nowrap font-black text-[11px] uppercase tracking-tighter transition-all active:scale-95 shadow-sm border shrink-0 snap-start ${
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

                      {/* Only render category filters bar if there are categories available inside current content */}
                      {[...new Set(currentSourceVocab.map(v => v.category).filter(Boolean))].length > 0 && (
                        <div className="flex overflow-x-auto no-scrollbar gap-2 w-full items-center flex-nowrap shrink-0 border-t border-black/5 pt-1.5 pb-0.5 snap-x scroll-smooth animate-[fadeIn_0.2s_ease-out]">
                          {/* Category Filters */}
                          {[...new Set(currentSourceVocab.map(v => v.category).filter(Boolean))].map((cat: string) => (
                            <button
                              key={cat}
                              onClick={() => setSelectedCategory(selectedCategory === cat ? null : cat)}
                              className={`px-5 py-2 rounded-full whitespace-nowrap font-black text-[10px] md:text-[11px] uppercase tracking-tighter transition-all active:scale-95 border shrink-0 snap-start ${
                                selectedCategory === cat 
                                  ? 'bg-blue-600 text-white border-blue-600 shadow-md' 
                                  : 'bg-white text-neutral-500 border-neutral-200 hover:border-neutral-950'
                              }`}
                            >
                              {GRAMMAR_SYMBOLS[cat] || `👤 ${cat}`}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="transition-all duration-300 max-w-4xl mx-auto py-8 px-4 sm:px-6 md:px-8 flex-grow flex flex-col space-y-4 w-full">
                  <div className="h-full flex flex-col">
                    {/* Game Content Area */}
                    {workshopSource === null ? (
                      <div className="flex flex-col items-center justify-center p-6 md:p-12 space-y-8 max-w-4xl mx-auto w-full">
                        <div className="text-center space-y-3">
                          <div className="w-20 h-20 bg-emerald-500/10 text-emerald-600 rounded-[2rem] flex items-center justify-center mx-auto shadow-inner">
                            <Brain className="w-10 h-10" />
                          </div>
                          <h4 className="text-2xl md:text-3xl font-black tracking-tight text-neutral-800 uppercase">KELİME ATÖLYESİ SEÇİMİ</h4>
                          <p className="text-neutral-500 font-bold uppercase tracking-widest text-[10px] md:text-xs">
                            Lütfen çalışmak istediğiniz kelime havuzunu seçin
                          </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full mt-4">
                          {/* YÖNETİCİ KELİME ATÖLYESİ */}
                          <button
                            onClick={() => {
                              setWorkshopSource('admin');
                            }}
                            className="bg-white border-4 border-neutral-100 hover:border-emerald-500 p-8 rounded-[2.5em] text-left transition-all hover:shadow-xl hover:scale-[1.02] active:scale-95 group flex flex-col justify-between min-h-[220px] relative overflow-hidden cursor-pointer"
                          >
                            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 blur-3xl rounded-full -mr-16 -mt-16" />
                            <div className="flex items-start justify-between w-full">
                              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center border-2 border-emerald-100 group-hover:scale-110 transition-transform">
                                <ShieldCheck className="w-6 h-6" />
                              </div>
                              <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full uppercase tracking-wider">
                                {vocabulary.filter(v => !v.isPersonal).length} KELİME
                              </span>
                            </div>
                            <div className="mt-6">
                              <h5 className="text-lg font-black text-neutral-850 uppercase tracking-tight mb-2 group-hover:text-emerald-600 transition-colors">SIRÇA AKADEMİ ATÖLYESİ</h5>
                              <p className="text-neutral-400 text-xs font-semibold leading-relaxed">
                                Sistem ve öğretmenleriniz tarafından hazırlanan resmi, müfredata uygun kelime kartları.
                              </p>
                            </div>
                          </button>

                          {/* BİREYSEL KELİME ATÖLYESİ */}
                          <button
                            onClick={() => {
                              setWorkshopSource('personal');
                            }}
                            className="bg-white border-4 border-neutral-100 hover:border-indigo-500 p-8 rounded-[2.5em] text-left transition-all hover:shadow-xl hover:scale-[1.02] active:scale-95 group flex flex-col justify-between min-h-[220px] relative overflow-hidden cursor-pointer"
                          >
                            <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/5 blur-3xl rounded-full -mr-16 -mt-16" />
                            <div className="flex items-start justify-between w-full">
                              <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center border-2 border-indigo-100 group-hover:scale-110 transition-transform">
                                <User className="w-6 h-6" />
                              </div>
                              <span className="text-[10px] font-black bg-indigo-100 text-indigo-800 px-3 py-1 rounded-full uppercase tracking-wider">
                                {vocabulary.filter(v => v.isPersonal).length} KELİME
                              </span>
                            </div>
                            <div className="mt-6">
                              <h5 className="text-lg font-black text-neutral-850 uppercase tracking-tight mb-2 group-hover:text-indigo-600 transition-colors">BİREYSEL ATÖLYE</h5>
                              <p className="text-neutral-400 text-xs font-semibold leading-relaxed">
                                Hikayelerden, videolardan veya manuel olarak kelime listenize eklediğiniz kişisel kelimeleriniz.
                              </p>
                            </div>
                          </button>
                        </div>
                      </div>
                    ) : !gameType ? (
                      workshopSource === 'personal' ? (
                        <div className="space-y-8 animate-[fadeIn_0.5s_ease-out]">
                          {/* Welcome Header */}
                          <div className="bg-white rounded-[2rem] border border-neutral-150 p-6 md:p-8 shadow-sm flex flex-col md:flex-row items-center justify-between gap-6">
                            <div className="flex items-center space-x-4">
                              <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center border-2 border-indigo-100 shrink-0">
                                <User className="w-7 h-7" />
                              </div>
                              <div>
                                <h4 className="text-xl font-black tracking-tight text-neutral-800 uppercase mb-1">BİREYSEL KELİME ATÖLYESİ</h4>
                                <p className="text-neutral-500 font-bold uppercase tracking-widest text-[9px] md:text-[10px]">
                                  Kişisel kelime her şeydir! Kelime Defterlerinizi yönetin ve otomatik akıllı seslendirmeyi keşfedin!
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Defter Seçici / Yönetici */}
                          <div className="bg-white rounded-[2rem] border border-neutral-150 p-6 md:p-8 shadow-sm">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                              <div>
                                <h5 className="font-extrabold text-[#1e293b] text-base uppercase tracking-tight flex items-center">
                                  <Layers className="w-5 h-5 text-indigo-500 mr-2" />
                                  KİŞİSEL KELİME DEFTERLERİ
                                </h5>
                                <p className="text-neutral-400 text-[10px] font-bold uppercase tracking-wider mt-0.5">
                                  Seçtiğiniz defterdeki kelimelerle yukarıdaki oyunları çalışabilirsiniz.
                                </p>
                              </div>
                              <button
                                onClick={() => {
                                  const name = prompt("Yeni kelime defterinizin adı ne olsun?");
                                  if (name && name.trim()) {
                                    addNewNotebook(name);
                                  }
                                }}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-wider py-2.5 px-4 rounded-xl shadow-md transition-all flex items-center justify-center cursor-pointer hover:scale-105 active:scale-95"
                              >
                                <Sparkles className="w-4 h-4 mr-1.5" />
                                YENİ DEFTER EKLE
                              </button>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                              {personalNotebooks.map((notebook) => {
                                const wordCount = vocabulary.filter(v => v.isPersonal && (v.notebookId === notebook.id || (notebook.id === 'default' && (!v.notebookId || v.notebookId === 'default')))).length;
                                const isSelected = selectedNotebookId === notebook.id;
                                
                                return (
                                  <div
                                    key={notebook.id}
                                    onClick={() => setSelectedNotebookId(notebook.id)}
                                    className={`relative p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between min-h-[110px] group ${
                                      isSelected
                                        ? 'border-indigo-600 bg-indigo-50/50 shadow-md ring-2 ring-indigo-600/20'
                                        : 'border-neutral-150 bg-neutral-50/50 hover:bg-white hover:border-indigo-300 hover:shadow-sm'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between">
                                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                        isSelected ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-600'
                                      }`}>
                                        <Book className="w-4 h-4" />
                                      </div>
                                      {notebook.id !== 'default' && (
                                        <div className="flex items-center space-x-1" onClick={(e) => e.stopPropagation()}>
                                          <button
                                            onClick={() => {
                                              const name = prompt("Defterin yeni adı ne olsun?", notebook.name);
                                              if (name && name.trim() && name.trim() !== notebook.name) {
                                                renameNotebook(notebook.id, name);
                                              }
                                            }}
                                            className="w-6 h-6 rounded-md bg-neutral-100 hover:bg-neutral-200 text-neutral-400 hover:text-indigo-600 flex items-center justify-center transition-colors"
                                            title="Yeniden Adlandır"
                                          >
                                            <Edit3 className="w-3 h-3" />
                                          </button>
                                          <button
                                            onClick={() => {
                                              deleteNotebook(notebook.id);
                                            }}
                                            className="w-6 h-6 rounded-md bg-neutral-100 hover:bg-red-50 text-neutral-400 hover:text-red-500 flex items-center justify-center transition-colors"
                                            title="Sil"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                    <div className="mt-3">
                                      <p className="font-extrabold text-sm uppercase tracking-tight text-neutral-800 line-clamp-1 group-hover:text-indigo-600 transition-colors">
                                        {notebook.name}
                                      </p>
                                      <p className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-0.5">
                                        {wordCount} KELİME
                                      </p>
                                    </div>
                                  </div>
                                );
                              })}
                              
                              <div
                                onClick={() => setSelectedNotebookId('all')}
                                className={`relative p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between min-h-[110px] group ${
                                  selectedNotebookId === 'all'
                                    ? 'border-indigo-600 bg-indigo-50/50 shadow-md ring-2 ring-indigo-600/20'
                                    : 'border-neutral-150 bg-neutral-50/50 hover:bg-white hover:border-indigo-300 hover:shadow-sm'
                                }`}
                              >
                                <div className="flex items-start justify-between">
                                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                    selectedNotebookId === 'all' ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-600'
                                  }`}>
                                    <Layers className="w-4 h-4" />
                                  </div>
                                </div>
                                <div className="mt-3">
                                  <p className="font-extrabold text-sm uppercase tracking-tight text-neutral-800 line-clamp-1 group-hover:text-indigo-600 transition-colors">
                                    HEPSİ (TÜMÜ)
                                  </p>
                                  <p className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-0.5">
                                    {vocabulary.filter(v => v.isPersonal).length} KELİME
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Add manual word form */}
                          <div className="bg-white rounded-[2rem] border-4 border-dashed border-indigo-200 hover:border-indigo-400 p-6 shadow-sm transition-colors duration-300">
                            <div className="flex items-center justify-between mb-4">
                              <h5 className="font-extrabold text-[#1e293b] text-sm uppercase tracking-tight flex items-center">
                                <Sparkles className="w-4 h-4 text-indigo-500 mr-2 animate-pulse" />
                                KELİME EKLE
                              </h5>
                              <span className="text-[9px] font-black bg-indigo-50 text-indigo-600 px-3 py-1 rounded-full uppercase tracking-wider">
                                Aktif Defter: {(personalNotebooks.find(b => b.id === selectedNotebookId) || { name: "Genel Defter" }).name}
                              </span>
                            </div>
                            
                            <form onSubmit={addManualPersonalWord} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                              <div className="space-y-1.5 col-span-1">
                                <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest flex items-center justify-between">
                                  <span>KELİME VEYA CÜMLE</span>
                                  <button
                                    type="button"
                                    onClick={handleAutoTranslate}
                                    disabled={isTranslatingWord || !customWord.trim()}
                                    className="text-[9px] font-black text-indigo-600 hover:text-indigo-800 uppercase flex items-center underline ml-2 cursor-pointer disabled:text-neutral-400"
                                  >
                                    {isTranslatingWord ? (
                                      <>
                                        <Loader2 className="w-3 h-3 animate-spin mr-1" />
                                        Çevriliyor...
                                      </>
                                    ) : (
                                      <>
                                        <Languages className="w-3 h-3 mr-1" />
                                        SIRÇA TRANSLATE İLE ÇEVİR
                                      </>
                                    )}
                                  </button>
                                </label>
                                <input
                                  type="text"
                                  placeholder="İngilizce veya Türkçe yazın..."
                                  value={customWord}
                                  onChange={(e) => setCustomWord(e.target.value)}
                                  className="w-full bg-neutral-50 border-2 border-neutral-100 hover:border-neutral-300 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-neutral-800 font-bold transition-all outline-none"
                                  required
                                />
                              </div>
                              
                              <div className="space-y-1.5 col-span-1">
                                <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">KARŞILIĞI (ÇEVİRİSİ)</label>
                                <input
                                  type="text"
                                  placeholder="Otomatik çevirebilir veya kendiniz yazabilirsiniz..."
                                  value={customTranslation}
                                  onChange={(e) => setCustomTranslation(e.target.value)}
                                  className="w-full bg-neutral-50 border-2 border-neutral-100 hover:border-neutral-300 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-neutral-800 font-bold transition-all outline-none"
                                  required
                                />
                              </div>

                              <div className="col-span-1 flex gap-2">
                                <div className="space-y-1.5 flex-1 font-sans">
                                  <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">KATEGORİ (OPSİYONEL)</label>
                                  <input
                                    type="text"
                                    placeholder="Örn: Fiil, Sıfat, Kişisel"
                                    value={customCategory}
                                    onChange={(e) => setCustomCategory(e.target.value)}
                                    className="w-full bg-neutral-50 border-2 border-neutral-100 hover:border-neutral-300 focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-neutral-800 font-bold transition-all outline-none"
                                  />
                                </div>
                                <button
                                  type="submit"
                                  disabled={isSavingWord || !customWord.trim() || !customTranslation.trim()}
                                  className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-neutral-200 text-white font-black text-[10px] md:text-xs uppercase tracking-tight py-2.5 px-5 rounded-xl transition-all cursor-pointer h-[42px] flex items-center justify-center shrink-0 min-w-[100px] shadow-md hover:shadow-lg hover:scale-105 active:scale-95"
                                >
                                  {isSavingWord ? <Loader2 className="w-4 h-4 animate-spin" /> : "EKLE"}
                                </button>
                              </div>
                            </form>

                            {customExample && (() => {
                              const parsed = parseExample(customExample);
                              return (
                                <div className="mt-4 p-4 rounded-2xl bg-indigo-50 border border-indigo-100 text-left space-y-2">
                                  <div className="flex items-center gap-1.5 text-[9px] font-black text-indigo-600 uppercase tracking-widest">
                                    <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                                    <span>AKILLI ÖĞRETİ SİSTEMİ ÖNİZLEME</span>
                                  </div>
                                  {parsed.en && (
                                    <div className="flex items-start gap-2 justify-between">
                                      <p className="text-xs text-neutral-800 italic font-bold flex-1">
                                        "{parsed.en}"
                                      </p>
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); playSpeech(parsed.en, 'en', true); }}
                                        className="p-1.5 rounded-lg bg-white hover:bg-neutral-100 text-neutral-500 hover:text-indigo-600 border border-neutral-100/60 shadow-sm flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                        title="Cümleyi Seslendir"
                                      >
                                        <Volume2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                  {parsed.tr && (
                                    <p className="text-xs text-indigo-800 font-semibold mt-1">
                                      Türkçe Çeviri: {parsed.tr}
                                    </p>
                                  )}
                                  {parsed.note && (
                                    <div className="p-2.5 rounded-xl bg-indigo-600/10 border border-indigo-600/20 text-[10px] text-indigo-700 font-bold leading-relaxed flex items-start gap-1.5">
                                      <span className="shrink-0">💡</span>
                                      <span>{parsed.note}</span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>

                          {/* Personal word list with scroll and delete */}
                          <div className="bg-white rounded-[2rem] border border-neutral-150 p-6 md:p-8 shadow-sm">
                            <h5 className="font-extrabold text-[#1e293b] text-sm uppercase tracking-tight mb-4 flex items-center justify-between">
                              <span>MEVCUT KELİMELER ({selectedNotebookId === 'all' ? 'TÜMÜ' : (personalNotebooks.find(b => b.id === selectedNotebookId) || { name: 'Genel Defter' }).name})</span>
                              <span className="text-[10px] font-black bg-indigo-50 text-indigo-600 px-3 py-1 rounded-full">
                                TOPLAM: {currentSourceVocab.length} KELİME
                              </span>
                            </h5>

                            {currentSourceVocab.length === 0 ? (
                              <div className="p-10 text-center text-neutral-400 font-bold uppercase text-[11px] border-2 border-dashed border-neutral-100 rounded-2xl">
                                Bu defterde henüz kayıtlı kelime bulunmamaktadır. Yukarıdaki formu kullanarak hemen ilk kelimenizi tanımlayın!
                              </div>
                            ) : (
                              <div className="max-h-[450px] overflow-y-auto no-scrollbar divide-y divide-neutral-100 space-y-3">
                                {currentSourceVocab.map((v) => {
                                  const wordLang = autoDetectLanguage(v.word);
                                  const transLang = autoDetectLanguage(v.translation);
                                  return (
                                    <div key={v.id} className="flex items-center justify-between p-4 bg-neutral-50 hover:bg-neutral-100 rounded-2xl border border-neutral-100 transition-colors group">
                                      <div className="flex items-center space-x-3 flex-1 min-w-0">
                                        <div className="flex flex-col space-y-1">
                                          <button 
                                            onClick={() => playSpeech(v.word, wordLang, true)}
                                            className="w-7 h-7 rounded-lg bg-indigo-50 hover:bg-indigo-105 text-indigo-600 flex items-center justify-center transition-all cursor-pointer shrink-0"
                                            title={`Telaffuz et (${wordLang.toUpperCase()})`}
                                          >
                                            <Volume2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center space-x-2">
                                            <p className="font-black text-sm text-neutral-800 uppercase tracking-tight truncate flex items-center gap-1.5">
                                              <span>{v.word}</span>
                                              <span className="text-xs shrink-0 select-none animate-pulse" title={v.category || "Kişisel"}>{GRAMMAR_EMOJIS[v.category || "Kişisel"] || "👤"}</span>
                                            </p>
                                            <span className="text-[8px] font-bold bg-neutral-200 text-neutral-600 px-1 py-0.2 rounded uppercase shrink-0">
                                              {wordLang}
                                            </span>
                                          </div>
                                          <div className="flex items-center space-x-2 mt-0.5">
                                            <p className="text-xs text-indigo-600 font-extrabold uppercase tracking-tight truncate">
                                              {v.translation}
                                            </p>
                                            <span className="text-[8px] font-bold bg-indigo-100 text-indigo-600 px-1 py-0.2 rounded uppercase shrink-0">
                                              {transLang}
                                            </span>
                                            <button 
                                              onClick={() => playSpeech(v.translation, transLang, true)}
                                              className="w-5 h-5 rounded hover:bg-indigo-150 text-indigo-500 flex items-center justify-center transition-all cursor-pointer shrink-0"
                                              title={`Telaffuz et (${transLang.toUpperCase()})`}
                                            >
                                              <Volume2 className="w-2.5 h-2.5" />
                                            </button>
                                          </div>

                                          {v.example && (() => {
                                            const parsed = parseExample(v.example);
                                            return (
                                              <div className="mt-2 pt-1.5 border-t border-neutral-100/50 space-y-1">
                                                {parsed.en && (
                                                  <div className="flex items-start gap-1.5 justify-between">
                                                    <p className="text-[11px] text-neutral-600 italic font-semibold leading-relaxed flex-1">
                                                      "{parsed.en}"
                                                    </p>
                                                    <button
                                                      onClick={(e) => { e.stopPropagation(); playSpeech(parsed.en, 'en', true); }}
                                                      className="p-1 rounded bg-neutral-200/50 hover:bg-indigo-100 hover:text-indigo-600 text-neutral-550 transition-colors cursor-pointer shrink-0"
                                                      title="Cümleyi Seslendir"
                                                    >
                                                      <Volume2 className="w-3 h-3" />
                                                    </button>
                                                  </div>
                                                )}
                                                {parsed.tr && (
                                                  <p className="text-[11px] text-emerald-600 font-medium leading-relaxed mt-0.5">
                                                    Anlamı: {parsed.tr}
                                                  </p>
                                                )}
                                                {parsed.note && (
                                                  <div className="p-2 rounded-xl bg-indigo-50 border border-indigo-105 text-[9px] text-indigo-600 font-bold leading-relaxed flex items-start gap-1 mt-1">
                                                    <span className="shrink-0">💡</span>
                                                    <span>{parsed.note}</span>
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })()}
                                        </div>
                                      </div>

                                      <div className="flex items-center space-x-3">
                                        {v.notebookName && (
                                          <span className="text-[9px] font-black bg-indigo-50 text-indigo-600 px-2 py-1 rounded-lg uppercase tracking-wider hidden sm:inline-block">
                                            📁 {v.notebookName}
                                          </span>
                                        )}
                                        <span className={`text-[9px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wider hidden sm:inline-block ${GRAMMAR_STYLES[v.category || "Kişisel"] || "bg-neutral-50 text-neutral-600 border border-neutral-100"}`}>
                                          {GRAMMAR_SYMBOLS[v.category || "Kişisel"] || `👤 ${v.category || "Kişisel"}`}
                                        </span>
                                        <button
                                          onClick={() => deletePersonalWord(v.id)}
                                          className="w-8 h-8 rounded-xl bg-red-50 text-red-500 hover:bg-red-100 flex items-center justify-center transition-all cursor-pointer shadow-sm active:scale-95 border border-red-100"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-8 animate-[fadeIn_0.5s_ease-out]">
                          {/* Welcome Header */}
                          <div className="bg-white rounded-[2rem] border border-neutral-150 p-6 md:p-8 shadow-sm flex flex-col md:flex-row items-center justify-between gap-6">
                            <div className="flex items-center space-x-4">
                              <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center border-2 border-emerald-100 shrink-0">
                                <ShieldCheck className="w-7 h-7" />
                              </div>
                              <div>
                                <h4 className="text-xl font-black tracking-tight text-neutral-800 uppercase mb-1">SIRÇA AKADEMİ ATÖLYESİ</h4>
                                <p className="text-neutral-500 font-bold uppercase tracking-widest text-[9px] md:text-[10px]">
                                  Sistem ve öğretmenleriniz tarafından hazırlanan resmi, müfredata uygun çalışma defterleri!
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Defter Seçici */}
                          <div className="bg-white rounded-[2rem] border border-neutral-150 p-6 md:p-8 shadow-sm">
                            <div className="mb-6">
                              <h5 className="font-extrabold text-[#1e293b] text-base uppercase tracking-tight flex items-center">
                                <Layers className="w-5 h-5 text-emerald-500 mr-2" />
                                MEVCUT AKADEMİ DEFTERLERİ
                              </h5>
                              <p className="text-neutral-400 text-[10px] font-bold uppercase tracking-wider mt-0.5">
                                Seçtiğiniz akademisyen defterindeki kelimelerle yukarıdaki oyunları çalışabilirsiniz.
                              </p>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                              {adminNotebooks.map((notebook) => {
                                const wordCount = vocabulary.filter(v => !v.isPersonal && (v.notebookId === notebook.id || (notebook.id === 'default' && (!v.notebookId || v.notebookId === 'default')))).length;
                                const isSelected = selectedAdminNotebookId === notebook.id;
                                
                                return (
                                  <div
                                    key={notebook.id}
                                    onClick={() => setSelectedAdminNotebookId(notebook.id)}
                                    className={`relative p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between min-h-[110px] group ${
                                      isSelected
                                        ? 'border-emerald-600 bg-emerald-50/50 shadow-md ring-2 ring-emerald-600/20'
                                        : 'border-neutral-150 bg-neutral-50/50 hover:bg-white hover:border-emerald-300 hover:shadow-sm'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between">
                                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                        isSelected ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-600'
                                      }`}>
                                        <BookOpen className="w-4 h-4" />
                                      </div>
                                    </div>
                                    <div className="mt-3">
                                      <p className="font-extrabold text-sm uppercase tracking-tight text-neutral-800 line-clamp-1 group-hover:text-emerald-600 transition-colors">
                                        {notebook.name}
                                      </p>
                                      <p className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-0.5">
                                        {wordCount} KELİME
                                      </p>
                                    </div>
                                  </div>
                                );
                              })}
                              
                              <div
                                onClick={() => setSelectedAdminNotebookId('all')}
                                className={`relative p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between min-h-[110px] group ${
                                  selectedAdminNotebookId === 'all'
                                    ? 'border-emerald-600 bg-emerald-50/50 shadow-md ring-2 ring-emerald-600/20'
                                    : 'border-neutral-150 bg-neutral-50/50 hover:bg-white hover:border-emerald-300 hover:shadow-sm'
                                }`}
                              >
                                <div className="flex items-start justify-between">
                                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                    selectedAdminNotebookId === 'all' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-600'
                                  }`}>
                                    <Layers className="w-4 h-4" />
                                  </div>
                                </div>
                                <div className="mt-3">
                                  <p className="font-extrabold text-sm uppercase tracking-tight text-neutral-800 line-clamp-1 group-hover:text-emerald-600 transition-colors">
                                    HEPSİ (TÜMÜ)
                                  </p>
                                  <p className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-0.5">
                                    {vocabulary.filter(v => !v.isPersonal).length} KELİME
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Akademi Word List */}
                          <div className="bg-white rounded-[2rem] border border-neutral-150 p-6 md:p-8 shadow-sm">
                            <h5 className="font-extrabold text-[#1e293b] text-sm uppercase tracking-tight mb-4 flex items-center justify-between">
                              <span>MEVCUT KELİMELER ({(adminNotebooks.find(b => b.id === selectedAdminNotebookId) || { name: 'Sırça Akademi Atölyesi' }).name})</span>
                              <span className="text-[10px] font-black bg-emerald-50 text-emerald-600 px-3 py-1 rounded-full">
                                TOPLAM: {currentSourceVocab.length} KELİME
                              </span>
                            </h5>

                            {currentSourceVocab.length === 0 ? (
                              <div className="p-10 text-center text-neutral-400 font-bold uppercase text-[11px] border-2 border-dashed border-neutral-100 rounded-2xl">
                                Bu defterde henüz kayıtlı kelime bulunmamaktadır.
                              </div>
                            ) : (
                              <div className="max-h-[450px] overflow-y-auto no-scrollbar divide-y divide-neutral-100 space-y-3">
                                {currentSourceVocab.map((v) => {
                                  const wordLang = autoDetectLanguage(v.word);
                                  const transLang = autoDetectLanguage(v.translation);
                                  return (
                                    <div key={v.id} className="flex items-center justify-between p-4 bg-neutral-50 hover:bg-neutral-100 rounded-2xl border border-neutral-100 transition-colors group">
                                      <div className="flex items-center space-x-3 flex-1 min-w-0">
                                        <div className="flex flex-col space-y-1">
                                          <button 
                                            onClick={() => playSpeech(v.word, wordLang, true)}
                                            className="w-7 h-7 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-600 flex items-center justify-center transition-all cursor-pointer shrink-0"
                                            title={`Telaffuz et (${wordLang.toUpperCase()})`}
                                          >
                                            <Volume2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center space-x-2">
                                            <p className="font-black text-sm text-neutral-800 uppercase tracking-tight truncate flex items-center gap-1.5">
                                              <span>{v.word}</span>
                                              <span className="text-xs shrink-0 select-none animate-pulse" title={v.category || "Genel"}>
                                                {getGrammarCategoryEmoji(v.category || "Genel")}
                                              </span>
                                            </p>
                                            <span className="text-[8px] font-bold bg-neutral-200 text-neutral-600 px-1 py-0.2 rounded uppercase shrink-0">
                                              {wordLang}
                                            </span>
                                          </div>
                                          <div className="flex items-center space-x-2 mt-0.5">
                                            <p className="text-xs text-emerald-600 font-extrabold uppercase tracking-tight truncate">
                                              {v.translation}
                                            </p>
                                            <span className="text-[8px] font-bold bg-emerald-100 text-emerald-600 px-1 py-0.2 rounded uppercase shrink-0">
                                              {transLang}
                                            </span>
                                            <button 
                                              onClick={() => playSpeech(v.translation, transLang, true)}
                                              className="w-5 h-5 rounded hover:bg-emerald-50 text-emerald-500 flex items-center justify-center transition-all cursor-pointer shrink-0"
                                              title={`Telaffuz et (${transLang.toUpperCase()})`}
                                            >
                                              <Volume2 className="w-2.5 h-2.5" />
                                            </button>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center space-x-3">
                                        {v.notebookName && (
                                          <span className="text-[9px] font-black bg-emerald-50 text-emerald-600 px-2 py-1 rounded-lg uppercase tracking-wider hidden sm:inline-block">
                                            📁 {v.notebookName}
                                          </span>
                                        )}
                                        <span className={`text-[9px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wider hidden sm:inline-block ${getGrammarCategoryStyles(v.category || "Genel")}`}>
                                          {getGrammarCategorySymbol(v.category || "Genel")}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="h-full">
                        {(() => {
                          const currentVocab = selectedCategory 
                            ? currentSourceVocab.filter(v => v.category === selectedCategory)
                            : currentSourceVocab;
                          
                          if (currentVocab.length === 0 && gameType !== 'slideshow') {
                            return (
                              <div className="flex flex-col items-center justify-center p-20 text-center space-y-4">
                                <div className="p-4 bg-red-50 text-red-500 rounded-2xl">
                                  <XCircle className="w-8 h-8" />
                                </div>
                                <p className="text-neutral-400 font-bold uppercase text-[10px] tracking-[0.2em]">Bu ünitede kelime bulunamadı.</p>
                              </div>
                            );
                          }

                          const safeIndex = currentVocab.length > 0 ? (currentCardIndex % currentVocab.length) : 0;

                          return (
                            <div className="h-full">
                              {/* 1. FLASHCARDS MODE (Vertical Scrollable List with Flip Effect) */}
                              {gameType === 'flashcards' && (
                                <div className="flex flex-col items-center space-y-4 py-4 max-w-2xl mx-auto w-full">
                                  {currentVocab.map((item, idx) => {
                                    const flipped = revealedWords.has(item.id);
                                    const parsed = item.example ? parseExample(item.example) : null;

                                    if (flipped && parsed && !parsed.tr && !vocabExampleTranslations[item.id] && !translatingVocabs[item.id]) {
                                      translateVocabExample(item.id, parsed.en);
                                    }

                                    return (
                                      <div key={item.id} className="w-full perspective-1000">
                                        <motion.div 
                                          className="relative w-full h-[220px] md:h-[300px] cursor-pointer"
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
                                            <h3 className="text-xl md:text-3xl font-black text-[#1e293b] uppercase tracking-tighter leading-tight flex flex-col items-center gap-2">
                                              <span>{item.word}</span>
                                              {item.category && (
                                                <span className="text-[9px] md:text-[10px] bg-neutral-150 text-neutral-600 px-3 py-1 rounded-full font-black uppercase tracking-wider">
                                                  {item.category}
                                                </span>
                                              )}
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
                                            <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-6 w-full">
                                              <p className="text-[#059669] font-black text-lg md:text-2xl uppercase tracking-tight leading-tight mb-2">
                                                {item.translation}
                                              </p>

                                              {/* Divider and Examples (Instructional) */}
                                              {parsed && (
                                                <div className="mt-2 pt-2 border-t border-neutral-100 flex flex-col items-center w-full">
                                                  {/* English sentence */}
                                                  <div className="flex items-center justify-center gap-1.5 max-w-sm px-4">
                                                    <p className="text-xs md:text-sm font-semibold text-neutral-700 italic leading-snug">
                                                      "{parsed.en}"
                                                    </p>
                                                    <button
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        playSpeech(parsed.en, 'en', true);
                                                      }}
                                                      className="p-1 rounded bg-neutral-100 hover:bg-neutral-205 text-neutral-450 hover:text-indigo-600 transition-colors cursor-pointer shrink-0"
                                                      title="Cümleyi Seslendir"
                                                    >
                                                      <Volume2 className="w-3.5 h-3.5" />
                                                    </button>
                                                  </div>
                                                  
                                                  {/* Turkish translation of sentence */}
                                                  {parsed.tr ? (
                                                    <p className="text-[10px] md:text-xs text-[#059669] font-semibold max-w-sm px-4 mt-1">
                                                      ({parsed.tr})
                                                    </p>
                                                  ) : translatingVocabs[item.id] ? (
                                                    <p className="text-[9px] text-indigo-400 animate-pulse mt-1">
                                                      Sırça AI Çeviriyor...
                                                    </p>
                                                  ) : vocabExampleTranslations[item.id] ? (
                                                    <p className="text-[10px] md:text-xs text-indigo-600 font-medium max-w-sm px-4 mt-1 flex items-center justify-center gap-1">
                                                      <span>({vocabExampleTranslations[item.id]})</span>
                                                      <span className="text-[8px] bg-indigo-50 text-indigo-600 px-1 rounded font-bold uppercase tracking-widest select-none shrink-0">AI</span>
                                                    </p>
                                                  ) : (
                                                    <button 
                                                      onClick={(e) => { 
                                                        e.stopPropagation(); 
                                                        translateVocabExample(item.id, parsed.en); 
                                                      }} 
                                                      className="text-[9px] font-black text-indigo-500 hover:text-indigo-700 underline mt-1 cursor-pointer"
                                                    >
                                                      Sırça AI ile Çevir
                                                    </button>
                                                  )}

                                                  {/* Educational / Teaching note */}
                                                  {parsed.note && (
                                                    <div className="mt-2 mx-4 p-2 rounded-xl bg-indigo-50 border border-indigo-100 text-[9px] md:text-[10px] text-indigo-600 font-bold leading-relaxed flex items-start text-left gap-1 max-w-[280px]">
                                                      <span className="shrink-0">💡</span>
                                                      <span>{parsed.note}</span>
                                                    </div>
                                                  )}
                                                </div>
                                              )}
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
                                              className={`w-full py-3 md:py-4 font-black uppercase text-xs md:text-sm tracking-widest transition-all flex items-center justify-center space-x-2 shrink-0 ${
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
                                         <div className="text-xs font-mono bg-amber-50/50 p-3 rounded-2xl border border-amber-100/50 text-amber-900 font-bold mb-3 relative z-10 font-mono">
                                           {item.code}
                                         </div>
                                         <p className="text-neutral-500 text-xs font-medium leading-relaxed relative z-10">
                                           {item.description || item.mnemonics}
                                         </p>
                                       </motion.div>
                                     ))
                                   )}
                                 </div>
                               )}

                               {gameType === 'matching' && (
                                 <div className="flex flex-col space-y-6 py-4 w-full max-w-2xl mx-auto select-none">
                                   {/* Title & Stats */}
                                   <div className="flex items-center justify-between pb-4 border-b border-neutral-150">
                                     <div className="flex items-center space-x-2">
                                       <span className="text-2xl" role="img" aria-label="brain">🧠</span>
                                       <span className="text-xl md:text-2xl font-black text-[#1e293b] tracking-tight">Kelime Eşleştirme</span>
                                     </div>
                                     <span className="text-emerald-600 font-extrabold text-sm md:text-base">{matchingScore} PUAN</span>
                                   </div>
                                   
                                   <div className="flex items-center justify-between text-xs font-mono font-bold text-neutral-500">
                                     <span>Kalan Kelime: {Math.max(0, matchingPool.length - (matchingCurrentOffset + matchingMatches.length))}</span>
                                     {matchingPool.length > 0 && (
                                       <span>Kısım: {Math.floor(matchingCurrentOffset / 5) + 1} / {Math.ceil(matchingPool.length / 5)}</span>
                                     )}
                                   </div>

                                   {matchingFinished ? (
                                     <div className="flex flex-col items-center justify-center py-16 text-center bg-emerald-50/50 rounded-3xl border-2 border-dashed border-emerald-200/60 p-8 space-y-5">
                                       <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center text-3xl">🏆</div>
                                       <h3 className="text-xl font-black text-emerald-950 tracking-tight uppercase">Mükemmel Başarı!</h3>
                                       <p className="text-emerald-800 text-xs font-bold uppercase tracking-wider max-w-sm leading-relaxed">
                                         Tebrikler! Tüm kelimeleri 5'erli gruplar halinde başarıyla eşleştirerek oyunu tamamladınız!
                                       </p>
                                       <button
                                         onClick={() => {
                                           const pool = [...matchingPool].sort(() => Math.random() - 0.5);
                                           setMatchingPool(pool);
                                           setMatchingScore(0);
                                           setSelectedEn(null);
                                           setSelectedTr(null);
                                           setMatchingFinished(false);
                                           loadMatchingBatch(pool, 0);
                                         }}
                                         className={`px-8 py-3 rounded-2xl font-black text-xs uppercase text-white cursor-pointer hover:shadow-lg hover:scale-105 active:scale-95 transition-all shadow-md ${theme.bg}`}
                                       >
                                         Yeniden Başla
                                       </button>
                                     </div>
                                   ) : (
                                     <div className="grid grid-cols-2 gap-3 md:gap-5">
                                       {/* Left (English) Column */}
                                       <div className="flex flex-col gap-3">
                                         {matchingEn.map(v => {
                                           const isMatched = matchingMatches.includes(v.id);
                                           const isSelected = selectedEn?.id === v.id;
                                           return (
                                             <button
                                               key={`en-${v.id}`}
                                               disabled={isMatched}
                                               onClick={() => setSelectedEn({ id: v.id, text: v.word })}
                                               className={`p-4 rounded-2xl font-black text-xs md:text-sm uppercase text-left transition-all min-h-[60px] flex items-center border-[3px] shadow-sm cursor-pointer ${
                                                 isMatched ? 'opacity-0 pointer-events-none' :
                                                 isSelected ? `${theme.bg} text-white border-transparent shadow-md scale-[1.02]` : 
                                                 'bg-white border-neutral-150 text-[#1e293b] hover:border-neutral-400 active:scale-95'
                                               }`}
                                             >
                                               <span className="leading-tight">{v.word}</span>
                                             </button>
                                           );
                                         })}
                                       </div>
                                       
                                       {/* Right (Turkish) Column */}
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

                                                   if (newMatches.length === matchingEn.length) {
                                                     const nextOffset = matchingCurrentOffset + 5;
                                                     if (nextOffset < matchingPool.length) {
                                                       setTimeout(() => {
                                                         loadMatchingBatch(matchingPool, nextOffset);
                                                       }, 1200);
                                                     } else {
                                                       setTimeout(() => {
                                                         setMatchingFinished(true);
                                                       }, 1200);
                                                     }
                                                   }
                                                 } else {
                                                   setSelectedTr({ id: v.id });
                                                   setTimeout(() => setSelectedTr(null), 500);
                                                 }
                                               }}
                                               className={`p-4 rounded-2xl font-bold text-[11px] md:text-sm text-left transition-all min-h-[60px] flex items-center border-[3px] shadow-sm leading-tight cursor-pointer ${
                                                 isMatched ? 'opacity-0 pointer-events-none' :
                                                 isSelected ? 'bg-red-500 text-white border-red-500 scale-95 shadow-inner' : 
                                                 'bg-white border-neutral-150 text-[#475569] hover:border-neutral-400 active:scale-95'
                                               }`}
                                             >
                                               <span className="flex-1">{v.translation}</span>
                                             </button>
                                           );
                                         })}
                                       </div>
                                     </div>
                                   )}
                                 </div>
                               )}

                              {/* 3. QUIZ MODE */}
                              {gameType === 'quiz' && !quizShowResult && (() => {
                                const currentItem = currentVocab[quizIndex % currentVocab.length];
                                const parsed = currentItem?.example ? parseExample(currentItem.example) : null;

                                return (
                                  <div className="flex flex-col space-y-6 py-4 w-full max-w-xl mx-auto select-none">
                                    {/* Stats Row */}
                                    <div className="flex items-center justify-between pb-4 border-b border-neutral-150">
                                      <span className="text-sm font-black text-[#1e293b]">Soru: {quizIndex + 1} / {currentVocab.length}</span>
                                      <span className="text-emerald-600 font-black text-sm md:text-base">{quizScore} PUAN</span>
                                    </div>

                                    {/* Large Question Word */}
                                    <div className="py-8 text-center bg-white rounded-3xl border border-neutral-100 shadow-sm p-6 relative">
                                      <h2 className="text-3xl md:text-5xl font-black tracking-tighter text-[#1e293b] leading-tight">
                                        {currentItem?.word}
                                      </h2>
                                      
                                      {!quizSelectedAnswer && parsed && (
                                        <div className="mt-4">
                                          <button 
                                            onClick={() => setQuizShowHint(prev => !prev)}
                                            className="text-[10px] font-black text-indigo-500 hover:text-indigo-700 uppercase tracking-wider flex items-center justify-center gap-1 mx-auto bg-indigo-50 px-3 py-1.5 rounded-full cursor-pointer transition-all hover:bg-indigo-100"
                                          >
                                            <Sparkles className="w-3 h-3 text-indigo-500" />
                                            <span>{quizShowHint ? 'İpucunu Gizle' : 'Cümle İçi İpucu Göster'}</span>
                                          </button>
                                          
                                          {quizShowHint && (
                                            <motion.div 
                                              initial={{ opacity: 0, y: 5 }}
                                              animate={{ opacity: 1, y: 0 }}
                                              className="mt-3 p-3 bg-neutral-50 rounded-2xl border border-neutral-100 text-xs md:text-sm text-neutral-600 italic leading-relaxed px-4 select-text flex items-center justify-center gap-1.5"
                                            >
                                              <span>"{parsed.en}"</span>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  playSpeech(parsed.en, 'en', true);
                                                }}
                                                className="p-1 rounded bg-white hover:bg-neutral-100 text-neutral-500 hover:text-indigo-600 border border-neutral-100/60 shadow-sm transition-colors cursor-pointer shrink-0"
                                                title="Cümleyi Seslendir"
                                              >
                                                <Volume2 className="w-3.5 h-3.5" />
                                              </button>
                                            </motion.div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                    
                                    {/* Explanation / Example card shown after answering */}
                                    {quizSelectedAnswer && currentItem && (
                                      <motion.div 
                                        initial={{ opacity: 0, y: -10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="p-5 bg-neutral-50 border border-neutral-150 rounded-3xl text-center space-y-2 select-text"
                                      >
                                        <p className="text-[10px] font-black tracking-widest text-indigo-500 uppercase">EĞİTİCİ NOT / DETAYLI ÇÖZÜM</p>
                                        
                                        <div className="flex flex-col items-center">
                                          <p className="text-[#0f172a] font-black text-xl">
                                            {currentItem.word} = <span className="text-[#059669] font-extrabold">{currentItem.translation}</span>
                                          </p>
                                          {currentItem.category && (
                                            <span className="text-[9px] font-black uppercase tracking-wider bg-neutral-150 text-neutral-600 px-3 py-1 rounded-full mt-1.5">
                                              {currentItem.category}
                                            </span>
                                          )}
                                        </div>

                                        {parsed && (
                                          <div className="pt-3 border-t border-dashed border-neutral-200 mt-2">
                                            <p className="text-[10px] font-black tracking-wider text-neutral-400 uppercase mb-1">CÜMLE İÇİNDE KULLANIMI:</p>
                                            <div className="flex items-center justify-center gap-1.5 px-4 leading-relaxed">
                                              <p className="text-xs md:text-sm font-semibold italic text-neutral-850">
                                                "{parsed.en}"
                                              </p>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  playSpeech(parsed.en, 'en', true);
                                                }}
                                                className="p-1 rounded bg-neutral-100 hover:bg-neutral-205 text-neutral-500 hover:text-indigo-600 transition-colors cursor-pointer shrink-0"
                                                title="Cümleyi Seslendir"
                                              >
                                                <Volume2 className="w-3.5 h-3.5" />
                                              </button>
                                            </div>

                                            {/* Trigger auto background translate for Quiz too */}
                                            {(() => {
                                              if (!parsed.tr && !vocabExampleTranslations[currentItem.id] && !translatingVocabs[currentItem.id]) {
                                                translateVocabExample(currentItem.id, parsed.en);
                                              }
                                              return null;
                                            })()}

                                            {parsed.tr ? (
                                              <p className="text-[11px] md:text-xs text-neutral-500 font-bold max-w-sm mx-auto mt-1 leading-snug">
                                                ({parsed.tr})
                                              </p>
                                            ) : translatingVocabs[currentItem.id] ? (
                                              <p className="text-[9px] text-indigo-400 animate-pulse mt-1">
                                                Sırça AI Çeviriyor...
                                              </p>
                                            ) : vocabExampleTranslations[currentItem.id] ? (
                                              <p className="text-[11px] md:text-xs text-indigo-600 font-bold max-w-sm mx-auto mt-1 leading-snug flex items-center justify-center gap-1.5">
                                                <span>({vocabExampleTranslations[currentItem.id]})</span>
                                                <span className="text-[8px] bg-indigo-50 text-indigo-600 px-1 rounded font-black uppercase tracking-widest select-none shrink-0 border border-indigo-100">AI</span>
                                              </p>
                                            ) : (
                                              <button 
                                                onClick={() => translateVocabExample(currentItem.id, parsed.en)} 
                                                className="text-[10px] font-black text-indigo-500 hover:text-indigo-700 underline mt-1 cursor-pointer"
                                              >
                                                Sırça AI ile Çevir
                                              </button>
                                            )}
                                          </div>
                                        )}
                                      </motion.div>
                                    )}

                                    {/* Choices Grid */}
                                    <div className="grid grid-cols-1 gap-3 w-full">
                                      {quizOptions.map((opt, i) => {
                                        const isSelected = quizSelectedAnswer === opt.text;
                                        const showCorrect = quizSelectedAnswer && opt.isCorrect;
                                        const showWrong = isSelected && !opt.isCorrect;
                                        
                                        return (
                                          <button
                                            key={i}
                                            disabled={!!quizSelectedAnswer}
                                            onClick={() => handleQuizAnswer(opt)}
                                            className={`p-4 rounded-2xl font-bold text-sm md:text-md text-left transition-all border-2 border-transparent shadow-sm cursor-pointer active:scale-[0.98] ${
                                              showCorrect ? 'bg-[#10b981] text-white border-transparent shadow-lg' :
                                              showWrong ? 'bg-red-500 text-white border-transparent animate-shake' :
                                              isSelected ? 'bg-neutral-900 text-white border-transparent' :
                                              'bg-white border-neutral-100 text-[#1e293b] hover:border-neutral-300'
                                            }`}
                                          >
                                            <span dangerouslySetInnerHTML={{ __html: formatExamText(opt.text) }} />
                                          </button>
                                        );
                                      })}
                                    </div>

                                    {/* Next Action Button */}
                                    <div className="pt-4">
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
                                          className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black uppercase tracking-widest text-xs md:text-sm shadow-md transition-all cursor-pointer"
                                        >
                                          {quizIndex === currentVocab.length - 1 ? 'Testi Bitir' : 'Sıradaki Soru'}
                                        </motion.button>
                                      ) : (
                                         <div className="h-[48px]" /> /* Placeholder to keep layout stable */
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}

                              {gameType === 'quiz' && quizShowResult && (
                                <div className="flex flex-col space-y-6 py-6 w-full max-w-md mx-auto rounded-3xl bg-white border border-neutral-150 p-6 shadow-xl text-center select-none">
                                  <div className="w-20 h-20 bg-indigo-50 text-indigo-600 rounded-3xl flex items-center justify-center mx-auto mb-2">
                                    <Trophy className="w-10 h-10" />
                                  </div>
                                  <div>
                                    <h3 className="text-2xl font-black tracking-tighter text-[#1e293b] uppercase mb-1">MİNİ TEST TAMAMLANDI</h3>
                                    <p className="text-neutral-400 font-bold uppercase text-[10px] tracking-widest">
                                      Tebrikler, tüm soruları yanıtladın!
                                    </p>
                                  </div>

                                  <div className="grid grid-cols-2 gap-4 py-4">
                                    <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
                                      <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-1">Doğru Sayısı</p>
                                      <p className="text-2xl font-black text-emerald-600">{quizScore / 10} / {currentVocab.length}</p>
                                    </div>
                                    <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
                                      <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-1">Toplam Puan</p>
                                      <p className="text-2xl font-black text-neutral-900">{quizScore}</p>
                                    </div>
                                  </div>

                                  <div className="flex flex-col space-y-3 pt-2">
                                    <button 
                                      onClick={() => {
                                        setQuizScore(0);
                                        setQuizIndex(0);
                                        setQuizShowResult(false);
                                        loadQuizQuestion(0);
                                      }}
                                      className="py-4 bg-indigo-600 hover:bg-indigo-700 text-white font-black uppercase text-xs tracking-widest rounded-2xl transition-all cursor-pointer shadow-md active:scale-95 animate-pulse"
                                    >
                                      Testi Yeniden Başlat
                                    </button>
                                    <button 
                                      onClick={() => {
                                        setGameType(null);
                                        setQuizShowResult(false);
                                      }}
                                      className="py-4 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-black uppercase text-xs tracking-widest rounded-2xl transition-all cursor-pointer active:scale-95"
                                    >
                                      Atölye Menüsüne Dön
                                    </button>
                                  </div>
                                </div>
                              )}

                              {/* 4. LEGO MODE */}
                              {gameType === 'lego' && (
                                <div className="flex flex-col space-y-6 py-4 w-full max-w-xl mx-auto select-none">
                                  {/* Stats Row */}
                                  <div className="flex items-center justify-between pb-4 border-b border-neutral-100">
                                    <span className="text-sm font-black text-neutral-800 uppercase tracking-tight">Lego Dizme</span>
                                    <span className="text-zinc-500 font-bold text-xs">{currentCardIndex + 1} / {currentVocab.length}</span>
                                  </div>

                                  <div className="flex flex-col items-center justify-center space-y-8 py-4 bg-white rounded-3xl border border-neutral-150 p-6 shadow-sm">
                                    <div className="text-center space-y-2">
                                      <div className="text-[10px] font-black uppercase tracking-[0.3em] text-neutral-400">Türkçe Karşılığı</div>
                                      <div className="text-3xl font-black tracking-tighter text-neutral-900 uppercase">
                                        {currentVocab[currentCardIndex % currentVocab.length]?.translation}
                                      </div>
                                    </div>

                                    {/* Unchecked Empty Slots */}
                                    <div className="flex flex-wrap justify-center gap-2 min-h-[70px]">
                                      {(currentVocab[currentCardIndex % currentVocab.length]?.word || '').split('').map((char: string, i: number) => {
                                        const isFilled = (shuffledVocab[currentCardIndex % currentVocab.length]?.userWord || '').length > i;
                                        return (
                                          <div key={i} className={`w-10 h-14 rounded-xl flex items-center justify-center text-xl font-black uppercase transition-all ${
                                            isFilled ? 'bg-neutral-900 text-white border-b-4 border-neutral-700' : 'bg-neutral-100 border-b-4 border-neutral-300 text-neutral-300'
                                          }`}>
                                            {isFilled ? (shuffledVocab[currentCardIndex % currentVocab.length]?.userWord || '')[i] : '?'}
                                          </div>
                                        );
                                      })}
                                    </div>

                                    {/* Letters Bricks */}
                                    <div className="flex flex-wrap justify-center gap-2">
                                      {(shuffledVocab[currentCardIndex % currentVocab.length]?.scrambled || []).map((char: string, i: number) => {
                                        const isUsed = (shuffledVocab[currentCardIndex % currentVocab.length]?.usedIndices || []).includes(i);
                                        return (
                                          <button
                                            key={i}
                                            disabled={isUsed}
                                            onClick={() => {
                                              const current = shuffledVocab[currentCardIndex % currentVocab.length] || { userWord: '', usedIndices: [], scrambled: [], isSentence: false };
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
                                            className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-black uppercase transition-all cursor-pointer ${
                                              isUsed ? 'bg-neutral-100 text-neutral-200 border-neutral-100 pointer-events-none' : 'bg-white border-2 border-neutral-200 text-neutral-900 hover:border-neutral-900 hover:-translate-y-1 shadow-sm'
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
                                      className="text-[10px] uppercase font-black tracking-widest text-neutral-400 hover:text-neutral-900 transition-all flex items-center space-x-2 cursor-pointer pt-4"
                                    >
                                      <RefreshCw className="w-3 h-3" />
                                      <span>Sıfırla</span>
                                    </button>
                                  </div>
                                </div>
                              )}

                              {/* 5. VOCABULARY BATAK */}
                              {gameType === 'batak' && (
                                <div className="flex flex-col space-y-6 py-4 w-full max-w-xl mx-auto rounded-3xl overflow-hidden bg-gradient-to-br from-emerald-950 via-emerald-900 to-[#022c22] border border-emerald-800 text-white relative shadow-2xl p-6 select-none">
                                   {/* Table Cloth Background Texture */}
                                   <div className="absolute inset-0 opacity-[0.03] pointer-events-none bg-[url('https://www.transparenttextures.com/patterns/felt.png')]" />

                                   {/* Batak Header */}
                                   <div className="flex items-center justify-between pb-4 border-b border-white/10 z-10">
                                      <div className="flex flex-col">
                                        <span className="text-[10px] font-black uppercase tracking-[0.25em] text-emerald-400 mb-0.5">PRO BATAK MASASI</span>
                                        <div className="flex items-center space-x-2">
                                          <span className="text-white font-black text-sm">SKOR: {batakScores.user}</span>
                                        </div>
                                      </div>
                                      <div className="text-emerald-400 font-mono font-black text-[10px]">EL: {14 - batakHand.length}/13</div>
                                   </div>

                                   <div className="relative flex flex-col items-center justify-center py-6 min-h-[300px]">
                                      {/* The Table */}
                                      <div className="aspect-square w-full max-w-[260px] mx-auto bg-emerald-800/85 rounded-full border-[8px] border-emerald-950/80 shadow-xl relative flex items-center justify-center p-8">
                                         <div className="absolute inset-0 bg-[radial-gradient(circle,rgba(255,255,255,0.1)_0%,transparent_70%)]" />
                                         
                                         {/* Players Positions */}
                                         <div className="absolute -top-10 left-1/2 -translate-x-1/2 text-white font-black text-[9px] uppercase bg-black/40 px-2 py-0.5 rounded-full border border-white/10">Bot 2</div>
                                         <div className="absolute top-1/2 -left-12 -translate-y-1/2 -rotate-90 text-white font-black text-[9px] uppercase bg-black/40 px-2 py-0.5 rounded-full border border-white/10">Bot 1</div>
                                         <div className="absolute top-1/2 -right-12 -translate-y-1/2 rotate-90 text-white font-black text-[9px] uppercase bg-black/40 px-2 py-0.5 rounded-full border border-white/10">Bot 3</div>
                                         <div className="absolute -bottom-10 left-1/2 -translate-x-1/2 text-white font-black text-[9px] uppercase bg-emerald-600 px-2.5 py-0.5 rounded-full border border-white/20 animate-pulse">Sıra Sende</div>

                                         <AnimatePresence>
                                           {batakTable.map((card, i) => {
                                             const isUser = card.player === 0 || !card.player;
                                             const posStyle = card.player === 1 ? 'left-3' : card.player === 2 ? 'top-3' : card.player === 3 ? 'right-3' : 'bottom-3';
                                             return (
                                               <motion.div 
                                                 key={i}
                                                 initial={{ scale: 0, opacity: 0 }}
                                                 animate={{ scale: 1, opacity: 1, rotate: (card.player || 0) * 90 }}
                                                 className={`w-11 h-15 bg-white rounded-lg shadow-lg border border-neutral-200 flex flex-col items-center justify-between p-1.5 absolute ${posStyle}`}
                                               >
                                                 <span className={`text-[10px] font-black ${['♥','♦'].includes(card.suit) ? 'text-red-500' : 'text-neutral-900'}`}>{card.suit}</span>
                                                 <span className="text-sm font-black text-neutral-900">{card.value}</span>
                                               </motion.div>
                                             );
                                           })}
                                         </AnimatePresence>
                                         {batakTable.length === 0 && <span className="text-emerald-400/40 font-black uppercase text-[9px] tracking-widest text-center">Batak Masası<br/>Koz: {batakKoz}</span>}
                                      </div>

                                      {/* Gating Quiz */}
                                      <AnimatePresence>
                                         {batakStatus === 'quiz' && batakTarget && (
                                           <motion.div 
                                             initial={{ opacity: 0, scale: 0.95 }}
                                             animate={{ opacity: 1, scale: 1 }}
                                             exit={{ opacity: 0, scale: 0.95 }}
                                             className="absolute z-50 bg-white p-4 rounded-2xl shadow-2xl border-4 border-emerald-500 space-y-3 max-w-[90%]"
                                           >
                                             <div className="text-center">
                                               <p className="text-[10px] font-black text-emerald-600 uppercase">Kart Atmak İçin Anlamını Seç:</p>
                                               <h5 className="font-extrabold text-[#111827] uppercase text-sm">{batakTarget.word}</h5>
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
                                                   className="p-2.5 bg-neutral-50 rounded-xl font-bold text-[10px] uppercase border border-neutral-200 hover:border-emerald-500 text-neutral-900 hover:bg-emerald-50 transition-all cursor-pointer"
                                                 >
                                                   {opt.text}
                                                 </button>
                                               ))}
                                             </div>
                                           </motion.div>
                                         )}
                                      </AnimatePresence>
                                   </div>

                                   {/* Score Footer */}
                                   <div className="flex justify-between items-center px-2">
                                      <div className="flex space-x-4">
                                         <div>
                                            <p className="text-[9px] font-black uppercase opacity-65">Sen</p>
                                            <p className="text-md font-black">{batakScores.user}</p>
                                         </div>
                                         <span className="opacity-30 border-l border-white/50 h-5 self-center" />
                                         <div className="opacity-70">
                                            <p className="text-[9px] font-black uppercase">Botlar</p>
                                            <p className="text-md font-black">{batakScores.ai1 + batakScores.ai2 + batakScores.ai3}</p>
                                         </div>
                                      </div>
                                   </div>

                                   {/* The Hand */}
                                   <div className="flex flex-wrap justify-center gap-1.5 pt-4 border-t border-white/10">
                                      {batakHand.map((card, i) => (
                                        <motion.button 
                                          key={i}
                                          whileHover={{ y: -8, scale: 1.05 }}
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
                                          className={`w-10 h-15 bg-white rounded-lg shadow-md border flex flex-col items-center justify-between p-1.5 transition-all text-neutral-900 cursor-pointer ${
                                            batakStatus === 'playing' ? 'border-emerald-500 ring-4 ring-emerald-500/30' : 'border-neutral-200'
                                          }`}
                                        >
                                          <span className={`text-[9px] font-black ${['♥','♦'].includes(card.suit) ? 'text-red-500' : 'text-neutral-900'}`}>{card.suit}</span>
                                          <span className="text-sm font-black">{card.value}</span>
                                        </motion.button>
                                      ))}
                                    </div>
                                 </div>
                               )}

                               {gameType === 'slideshow' && (
                                 <div className="bg-neutral-900 border border-neutral-800 rounded-3xl p-1 overflow-hidden h-full flex flex-col relative min-h-[500px]">
                                   <LessonSlideshow 
                                     courseId={course.id}
                                     lessonId={currentLesson.id}
                                     lessonTitle={currentLesson.title}
                                     lessonContent={currentLesson.content || ""}
                                     isAdmin={isAdmin}
                                     onClose={() => setGameType(null)}
                                     testId={selectedTestId || undefined}
                                   />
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

      {/* Sırça AI Konu Özeti & PDF Yükleme Modalı */}
      <AnimatePresence>
        {showAiSummaryModal && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !isSummaryProcessing && setShowAiSummaryModal(false)}
              className="fixed inset-0 bg-neutral-950/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-neutral-900 border border-neutral-700/80 rounded-[2.5rem] shadow-2xl p-6 md:p-8 text-white z-10 my-8 overflow-hidden"
            >
              {/* Background gradient ambient */}
              <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 blur-3xl rounded-full -mr-20 -mt-20 pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-64 h-64 bg-indigo-500/10 blur-3xl rounded-full -ml-20 -mb-20 pointer-events-none" />

              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 pb-5 border-b border-neutral-800 relative z-10">
                <div className="flex items-center space-x-3.5">
                  <div className="w-12 h-12 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-2xl flex items-center justify-center text-neutral-950 shadow-lg shadow-emerald-500/20 shrink-0">
                    <BookOpen className="w-6 h-6 fill-current" />
                  </div>
                  <div>
                    <h3 className="text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                      <span>Sırça AI Konu Özeti Oluştur</span>
                      <span className="text-[10px] bg-emerald-950 border border-emerald-700/60 text-emerald-300 px-2 py-0.5 rounded-full font-bold uppercase">SırçaLM</span>
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5 leading-relaxed">
                      PDF veya ders notunu yükleyin; yapay zeka sınavda çıkacak maddeleri, tuzakları ve sesli podcasti hazırlasın.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => !isSummaryProcessing && setShowAiSummaryModal(false)}
                  disabled={isSummaryProcessing}
                  className="p-2 text-neutral-400 hover:text-white rounded-xl hover:bg-neutral-800 transition-colors disabled:opacity-40 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="mt-6 space-y-6 relative z-10">
                {/* File Dropzone */}
                <div>
                  <label className="text-[11px] font-black uppercase tracking-wider text-neutral-300 flex items-center gap-2 mb-2">
                    <FileUp className="w-4 h-4 text-emerald-400" />
                    <span>Dersin PDF veya Word Dosyası</span>
                  </label>
                  
                  <input
                    type="file"
                    ref={summaryFileInputRef}
                    accept=".pdf,.docx,.txt"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) setSummaryPdfFile(file);
                    }}
                    className="hidden"
                  />

                  {summaryPdfFile ? (
                    <div className="bg-emerald-950/40 border-2 border-emerald-500/50 rounded-2xl p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center space-x-3 truncate">
                        <div className="w-10 h-10 bg-emerald-500/20 text-emerald-400 rounded-xl flex items-center justify-center shrink-0">
                          <CheckCircle className="w-5 h-5" />
                        </div>
                        <div className="truncate text-left">
                          <div className="text-xs font-black text-white truncate">{summaryPdfFile.name}</div>
                          <div className="text-[10px] text-emerald-300/80 font-bold">
                            {(summaryPdfFile.size / (1024 * 1024)).toFixed(2)} MB • Dosya Seçildi
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSummaryPdfFile(null);
                          if (summaryFileInputRef.current) summaryFileInputRef.current.value = '';
                        }}
                        disabled={isSummaryProcessing}
                        className="text-neutral-400 hover:text-rose-400 text-xs font-bold px-2 py-1 hover:bg-rose-950/30 rounded-lg transition-colors shrink-0"
                      >
                        Kaldır
                      </button>
                    </div>
                  ) : (
                    <div
                      onClick={() => !isSummaryProcessing && summaryFileInputRef.current?.click()}
                      className="border-2 border-dashed border-neutral-700 hover:border-emerald-500/60 bg-neutral-950/50 hover:bg-neutral-800/40 rounded-2xl p-6 text-center cursor-pointer transition-all group"
                    >
                      <div className="w-12 h-12 bg-neutral-800 group-hover:bg-emerald-500/20 text-neutral-400 group-hover:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto mb-3 transition-colors">
                        <FileUp className="w-6 h-6" />
                      </div>
                      <div className="text-xs font-black text-white uppercase tracking-wider">
                        PDF veya Word Belgesi Seçin
                      </div>
                      <p className="text-[11px] text-neutral-400 mt-1">
                        Cihazınızdaki konu anlatımı veya mevzuat dosyasını buraya yükleyin
                      </p>
                    </div>
                  )}
                </div>

                {/* Or paste text */}
                <div>
                  <label className="text-[11px] font-black uppercase tracking-wider text-neutral-300 flex items-center gap-2 mb-2">
                    <Edit3 className="w-4 h-4 text-indigo-400" />
                    <span>Veya Metni Buraya Yapıştırın (Opsiyonel)</span>
                  </label>
                  <textarea
                    rows={4}
                    value={summaryPastedText}
                    onChange={(e) => setSummaryPastedText(e.target.value)}
                    disabled={isSummaryProcessing}
                    placeholder="Elinizde metin varsa buraya yapıştırabilirsiniz..."
                    className="w-full bg-neutral-950/60 border border-neutral-800 rounded-2xl p-3 text-xs text-white placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium resize-none leading-relaxed"
                  />
                </div>

                {/* Configuration Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-1.5">
                      Hedef Sınav
                    </label>
                    <select
                      value={summaryExamType}
                      onChange={(e) => setSummaryExamType(e.target.value)}
                      disabled={isSummaryProcessing}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                    >
                      {EXAM_TYPES.map(ex => (
                        <option key={ex.id} value={ex.name}>{ex.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-1.5 flex items-center justify-between">
                      <span>Bilgi Kartı Sayısı</span>
                      {summaryCardCount === 0 && (
                        <span className="text-[9px] text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                          Önerilen
                        </span>
                      )}
                    </label>
                    <select
                      value={summaryCardCount}
                      onChange={(e) => setSummaryCardCount(parseInt(e.target.value))}
                      disabled={isSummaryProcessing}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                    >
                      <option value={0}>🤖 Otomatik (İçeriği Anla & Yetecek Kadar Oluştur)</option>
                      {[3, 5, 8, 10, 15, 20, 25, 30, 40, 50].map(cnt => (
                        <option key={cnt} value={cnt}>{cnt} Adet Nokta Atışı Kart</option>
                      ))}
                    </select>
                    {summaryCardCount === 0 ? (
                      <p className="text-[10px] text-emerald-300/80 mt-1.5 font-medium leading-relaxed">
                        ✨ Yüklediğiniz PDF'in uzunluğunu ve konu yoğunluğunu anlayıp tam gerektiği kadar kart oluşturur.
                      </p>
                    ) : (
                      <p className="text-[10px] text-neutral-400 mt-1.5 font-medium">
                        Manuel olarak tam {summaryCardCount} adet özet kartı hedeflenir.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block mb-1.5">
                      Yapay Zeka Modeli
                    </label>
                    <select
                      value={summaryModelId}
                      onChange={(e) => setSummaryModelId(e.target.value)}
                      disabled={isSummaryProcessing}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                    >
                      {UPLOADER_MODELS.map(m => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Advanced Options: OCR & Nanobana Slayt Yöntemi */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* OCR Support Toggle */}
                  <div 
                    onClick={() => !isSummaryProcessing && setSummaryUseOcr(!summaryUseOcr)}
                    className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      summaryUseOcr 
                        ? 'bg-amber-950/30 border-amber-500/50 text-white shadow-xs' 
                        : 'bg-neutral-950/40 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex items-center space-x-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        summaryUseOcr ? 'bg-amber-500/20 text-amber-300' : 'bg-neutral-800 text-neutral-400'
                      }`}>
                        <ScanText className="w-4 h-4" />
                      </div>
                      <div className="truncate">
                        <div className="text-xs font-black flex items-center gap-1.5 truncate">
                          <span>Akıllı OCR Desteği</span>
                          <span className={`text-[8px] font-black px-1.5 py-0.5 rounded tracking-wider uppercase ${
                            summaryUseOcr ? 'bg-amber-500/30 text-amber-200' : 'bg-neutral-800 text-neutral-400'
                          }`}>
                            Taranmış PDF
                          </span>
                        </div>
                        <p className="text-[10px] text-neutral-400 truncate mt-0.5">
                          Taranmış veya resimli PDF sayfalarını görerek okur
                        </p>
                      </div>
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                      summaryUseOcr ? 'border-amber-400 bg-amber-500' : 'border-neutral-700 bg-transparent'
                    }`}>
                      {summaryUseOcr && <CheckCircle className="w-4 h-4 text-neutral-950" />}
                    </div>
                  </div>

                  {/* Nanobana Slide Method Toggle */}
                  <div 
                    onClick={() => !isSummaryProcessing && setSummaryNanobanaStyle(!summaryNanobanaStyle)}
                    className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      summaryNanobanaStyle 
                        ? 'bg-emerald-950/30 border-emerald-500/50 text-white shadow-xs' 
                        : 'bg-neutral-950/40 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex items-center space-x-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        summaryNanobanaStyle ? 'bg-emerald-500/20 text-emerald-300' : 'bg-neutral-800 text-neutral-400'
                      }`}>
                        <Presentation className="w-4 h-4" />
                      </div>
                      <div className="truncate">
                        <div className="text-xs font-black flex items-center gap-1.5 truncate">
                          <span>Nanobana Slayt Yöntemi</span>
                          <span className={`text-[8px] font-black px-1.5 py-0.5 rounded tracking-wider uppercase ${
                            summaryNanobanaStyle ? 'bg-emerald-500/30 text-emerald-200' : 'bg-neutral-800 text-neutral-400'
                          }`}>
                            Pedagojik
                          </span>
                        </div>
                        <p className="text-[10px] text-neutral-400 truncate mt-0.5">
                          Her iki yana yaslı, adeta slayt gibi akıcı anlatım
                        </p>
                      </div>
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                      summaryNanobanaStyle ? 'border-emerald-400 bg-emerald-500' : 'border-neutral-700 bg-transparent'
                    }`}>
                      {summaryNanobanaStyle && <CheckCircle className="w-4 h-4 text-neutral-950" />}
                    </div>
                  </div>
                </div>

                {/* Processing State Indicator */}
                {isSummaryProcessing && (
                  <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-4 flex items-center space-x-3.5 animate-pulse">
                    <Loader2 className="w-5 h-5 text-emerald-400 animate-spin shrink-0" />
                    <div className="text-left">
                      <div className="text-xs font-black text-emerald-300">İşlem Devam Ediyor...</div>
                      <div className="text-[11px] text-neutral-300 font-medium mt-0.5">{summaryProgressText}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="mt-8 pt-5 border-t border-neutral-800 flex items-center justify-end gap-3 relative z-10">
                <button
                  type="button"
                  onClick={() => setShowAiSummaryModal(false)}
                  disabled={isSummaryProcessing}
                  className="px-5 py-3 rounded-xl text-neutral-400 hover:text-white font-bold text-xs uppercase tracking-wider transition-colors disabled:opacity-40"
                >
                  İptal
                </button>
                <button
                  type="button"
                  onClick={handleCreateAiSummary}
                  disabled={isSummaryProcessing || (!summaryPdfFile && !summaryPastedText.trim())}
                  className="px-6 py-3.5 bg-gradient-to-r from-emerald-500 via-teal-600 to-indigo-600 hover:brightness-110 disabled:opacity-50 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-lg flex items-center space-x-2 transition-all active:scale-95 cursor-pointer"
                >
                  {isSummaryProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>İşleniyor...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-emerald-200" />
                      <span>Konu Özetini Oluştur</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Kursun Diğer Konu Özetleri Kataloğu Modalı */}
      <AnimatePresence>
        {showOtherSummariesModal && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowOtherSummariesModal(false)}
              className="fixed inset-0 bg-neutral-950/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-3xl bg-neutral-900 border border-neutral-700/80 rounded-[2.5rem] shadow-2xl p-6 md:p-8 text-white z-10 my-8 overflow-hidden"
            >
              {/* Background gradient ambient */}
              <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 blur-3xl rounded-full -mr-20 -mt-20 pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-64 h-64 bg-indigo-500/10 blur-3xl rounded-full -ml-20 -mb-20 pointer-events-none" />

              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 pb-5 border-b border-neutral-800 relative z-10">
                <div className="flex items-center space-x-3.5">
                  <div className="w-12 h-12 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-2xl flex items-center justify-center text-neutral-950 shadow-lg shadow-emerald-500/20 shrink-0">
                    <Layers className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                      <span>Ders Konu Özetleri Kataloğu</span>
                      <span className="text-[10px] bg-emerald-950 border border-emerald-700/60 text-emerald-300 px-2 py-0.5 rounded-full font-bold uppercase">
                        {courseSummaries.length} Özet
                      </span>
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5 leading-relaxed">
                      Yönetici tarafından hazırlanan zengin konu notlarını, slayt anlatımlarını ve sesli podcastleri tüm dersler için buradan inceleyebilirsiniz.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowOtherSummariesModal(false)}
                  className="p-2 text-neutral-400 hover:text-white rounded-xl hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body: List of summaries */}
              <div className="mt-6 max-h-[60vh] overflow-y-auto pr-1 space-y-3 relative z-10 custom-scrollbar">
                {courseSummaries.length === 0 ? (
                  <div className="p-8 text-center bg-neutral-950/40 rounded-2xl border border-neutral-800">
                    <BookOpen className="w-10 h-10 text-neutral-600 mx-auto mb-2" />
                    <p className="text-sm font-bold text-neutral-300">Henüz Konu Özeti Bulunmuyor</p>
                    <p className="text-xs text-neutral-500 mt-1">Yönetici herhangi bir derste PDF veya ders notu yüklediğinde özet burada listelenecektir.</p>
                  </div>
                ) : (
                  courseSummaries.map((summary) => {
                    const isCurrent = summary.lessonId === currentLesson.id || summary.lessonId === activeLessonId;
                    return (
                      <div
                        key={summary.id || summary.testId}
                        className={`p-4 md:p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          isCurrent
                            ? 'bg-emerald-950/30 border-emerald-500/40'
                            : 'bg-neutral-800/60 hover:bg-neutral-800 border-neutral-700/60'
                        }`}
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-neutral-700 text-neutral-200">
                              {summary.lessonTitle || 'Ders'}
                            </span>
                            {isCurrent && (
                              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                Şu Anki Ders
                              </span>
                            )}
                            <span className="text-[10px] font-bold text-neutral-400">
                              {summary.questionCount ? `${summary.questionCount} Kart` : 'Nokta Atışı'}
                            </span>
                          </div>
                          <h4 className="text-sm md:text-base font-bold text-white truncate">
                            {summary.title || `${summary.lessonTitle || 'Ders'} Konu Özeti`}
                          </h4>
                          <div className="flex flex-wrap items-center gap-2 text-[10px] text-neutral-400">
                            <span className="flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-amber-400" />
                              <span>Nanobana Slayt</span>
                            </span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <Headphones className="w-3 h-3 text-indigo-400" />
                              <span>Sesli Podcast</span>
                            </span>
                          </div>
                        </div>

                        <button
                          onClick={() => handleOpenSummary(summary)}
                          disabled={isLoadingOtherSummary}
                          className="px-5 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:brightness-110 active:scale-95 text-neutral-950 font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center space-x-2 transition-all cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {isLoadingOtherSummary ? (
                            <Loader2 className="w-4 h-4 animate-spin text-neutral-950" />
                          ) : (
                            <BookOpen className="w-4 h-4 text-neutral-950" />
                          )}
                          <span>Özeti Aç & Çalış</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Modal Footer */}
              <div className="mt-6 pt-4 border-t border-neutral-800 flex items-center justify-between relative z-10 text-xs text-neutral-400">
                <span>Toplam {courseSummaries.length} adet konu özeti mevcut</span>
                <button
                  type="button"
                  onClick={() => setShowOtherSummariesModal(false)}
                  className="px-4 py-2 rounded-xl text-neutral-300 hover:text-white font-bold transition-colors cursor-pointer hover:bg-neutral-800"
                >
                  Kapat
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
    </>
  );
}
