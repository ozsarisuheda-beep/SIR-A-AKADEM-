import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { GlobalVocabulary, UserProfile, Question, ChatMessage } from '../types';
import { 
  CheckCircle, XCircle, ChevronRight, ChevronLeft, ChevronDown, ArrowLeft, RotateCcw, 
  Award, ArrowUp, Eye, EyeOff, Palette, Trophy, Sparkles, Pencil, MessageSquare, 
  MessageCircle, Send, User, Bot, Maximize2, Volume2, VolumeX, Square, Play, Pause, Pin, Trash2, Phone,
  BrainCircuit, X, Check, Loader2, Mic, Upload, AlertCircle, Plus, Globe, FileDown, Printer, Languages, AlertTriangle,
  Presentation, ZoomIn
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import { Virtuoso } from 'react-virtuoso';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { safeMarkdownComponents, inlineMarkdownComponents } from '../lib/markdownUtils';
import { useSession } from '../hooks/useSession';
import { db, auth, saveTestResult, saveWrongAnswers, handleFirestoreError, OperationType, saveTestState, getTestState, deleteWrongAnswer, saveQuestionChatMessage, deleteQuestionChatMessage, pinAIResponse, isQuotaExceeded, writeBuffer, startGlobalVocabSync, getRandomVocab } from '../firebase';
import { collection, doc, writeBatch, onSnapshot, query, orderBy, deleteDoc, getDocs, limit, updateDoc, setDoc, getDoc } from 'firebase/firestore';
import confetti from 'canvas-confetti';
import DrawingCanvas from './DrawingCanvas';
import { SircaLiveAudio } from './SircaLiveAudio';
import KpssMapGame from './KpssMapGame';
import { useTheme, THEMES } from '../context/ThemeContext';
import { formatExamText, cleanOptionText, prepareTextForSpeech, pcmToWavBlobUrl, formatSlideSummaryText } from '../lib/textUtils';
import { UPLOADER_MODELS } from '../constants';

import { askSircaAI, streamSircaAI, generateSpeech, extractSingleQuestionFromText, generateNewQuestionFromExplanation, generateQuestionPodcastScript, generateChapterPodcastScript } from '../services/geminiService';
import { exportQuestionsToWord, exportQuestionsToPDF, printQuestions } from '../lib/exportUtils';

// Isolated viewport handling component to prevent main TestPlayer re-renders (Rule 8 & 9)
const SircaChatWrapper: React.FC<{ 
  show: boolean;
  children: React.ReactNode;
}> = ({ show, children }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!show) return;
    
    const update = () => {
      const el = containerRef.current;
      if (!el) return;
      if (window.visualViewport) {
        const height = `${window.visualViewport.height}px`;
        const offset = `${window.visualViewport.offsetTop}px`;
        
        requestAnimationFrame(() => {
          el.style.height = height;
          el.style.top = offset;
        });
      }
    };

    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    window.visualViewport?.addEventListener('focusin', update);
    update();

    // Secondary syncs for mobile keyboard adjustments
    const timers = [
      setTimeout(update, 50),
      setTimeout(update, 150),
      setTimeout(update, 300),
      setTimeout(update, 500)
    ];

    return () => {
      timers.forEach(clearTimeout);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      window.visualViewport?.removeEventListener('focusin', update);
    };
  }, [show]);

  return (
    <motion.div
      ref={containerRef}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="bg-white w-full md:max-w-4xl md:h-[85vh] md:mt-10 md:rounded-[2.5rem] shadow-[0_0_50px_rgba(0,0,0,0.5)] flex flex-col overflow-hidden relative pointer-events-auto"
      style={{ 
        height: window.visualViewport ? `${window.visualViewport.height}px` : '100vh',
        position: 'fixed',
        top: window.visualViewport ? `${window.visualViewport.offsetTop}px` : '0px',
        left: 0,
        right: 0,
        margin: '0 auto',
        willChange: 'top, height'
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </motion.div>
  );
};

interface TestPlayerProps {
  questions: Question[];
  onClose: () => void;
  courseTitle: string;
  lessonTitle: string;
  testTitle?: string;
  courseId: string;
  lessonId: string;
  testId?: string;
  userProfile?: UserProfile | null;
  hasAiAccess?: boolean;
  onQuestionAdded?: (q: Question) => void;
  onQuestionUpdated?: (q: Question) => void;
  onQuestionDeleted?: (questionId: string) => void;
  isBranchExam?: boolean;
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
  
  let temp = str;
  const bracketMatch = temp.match(/\[([^\]]+)\]$/);
  if (bracketMatch) {
    note = bracketMatch[1].trim();
    temp = temp.replace(/\[[^\]]+\]$/, '').trim();
  }
  
  const parenMatch = temp.match(/(.*?)\(([^)]+)\)\s*$/);
  if (parenMatch) {
    en = parenMatch[1].trim();
    tr = parenMatch[2].trim();
  } else if (temp.includes(' / ')) {
    const parts = temp.split(' / ');
    en = parts[0].trim();
    tr = parts[1].trim();
  } else if (temp.includes(' - ')) {
    const parts = temp.split(' - ');
    if (parts.length === 2 && parts[0].length > 3 && parts[1].length > 3) {
      en = parts[0].trim();
      tr = parts[1].trim();
    } else {
      en = temp;
    }
  } else if (temp.includes(' : ')) {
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
  
  return { en, tr, note };
}

// Vocabulary Card Component
const VocabCard = ({ vocab, onComplete, isMuted, toggleMute }: { vocab: GlobalVocabulary, onComplete: () => void, isMuted: boolean, toggleMute: () => void }) => {
  const [isFlipped, setIsFlipped] = useState(false);
  
  useEffect(() => {
    // TTS
    if (!isMuted) {
      const utterance = new SpeechSynthesisUtterance(vocab.word);
      utterance.lang = 'en-US';
      const voices = window.speechSynthesis.getVoices();
      const voice = voices.find(v => v.lang.includes('en') && (v.name.includes('Google') || v.name.includes('Premium')));
      if (voice) utterance.voice = voice;
      window.speechSynthesis.speak(utterance);
    }

    // Auto flip
    const flipTimer = setTimeout(() => setIsFlipped(true), 2000);
    // Complete after showing back for a while
    const completeTimer = setTimeout(() => onComplete(), 6000);

    return () => {
      clearTimeout(flipTimer);
      clearTimeout(completeTimer);
      window.speechSynthesis.cancel();
    };
  }, [vocab, isMuted]);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.8, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.8, y: -20 }}
      className="relative w-full max-w-sm aspect-[3/4] [perspective:1000px]"
    >
      <div className="absolute top-4 right-4 z-50">
        <button 
          onClick={(e) => { e.stopPropagation(); toggleMute(); }}
          className="p-2 bg-black/20 backdrop-blur-md rounded-full text-white hover:bg-black/40 transition-all pointer-events-auto"
        >
          {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>

      <motion.div
        animate={{ rotateY: isFlipped ? 180 : 0 }}
        transition={{ duration: 0.6, type: 'spring', stiffness: 260, damping: 20 }}
        className="w-full h-full relative [transform-style:preserve-3d] cursor-pointer"
        onClick={() => setIsFlipped(!isFlipped)}
      >
        {/* Front */}
        <div className="absolute inset-0 [backface-visibility:hidden] bg-white rounded-[3rem] shadow-2xl border-4 border-indigo-500/20 flex flex-col items-center justify-center p-8 text-center overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-2 bg-indigo-500" />
          <Globe className="w-12 h-12 text-indigo-500 mb-6 opacity-20" />
          <p className="text-[10px] font-black uppercase tracking-widest text-indigo-500 mb-2">YENİ KELİME</p>
          <h3 className="text-4xl font-black tracking-tighter text-neutral-900 uppercase leading-none">{vocab.word}</h3>
          <div className="mt-8 flex items-center space-x-2 text-neutral-300">
            <Sparkles className="w-4 h-4" />
            <span className="text-[8px] font-bold uppercase tracking-widest">Sırça AI</span>
          </div>
        </div>

        {/* Back */}
        <div className="absolute inset-0 [backface-visibility:hidden] bg-white rounded-[3rem] shadow-2xl border-4 border-emerald-500/20 flex flex-col items-center justify-center p-6 md:p-8 text-center [transform:rotateY(180deg)] overflow-y-auto no-scrollbar">
          <div className="absolute top-0 left-0 w-full h-2 bg-emerald-500" />
          <p className="text-[10px] font-black uppercase tracking-widest text-emerald-500 mb-2">ANLAMI</p>
          <h3 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase mb-2">{vocab.translation}</h3>
          <div className="h-px w-12 bg-neutral-100 mb-3" />
          
          {vocab.example && (() => {
            const parsed = parseExample(vocab.example);
            return (
              <div className="space-y-1.5 max-w-[270px]">
                {parsed.en && (
                  <div className="flex items-center justify-center gap-1.5">
                    <p className="text-xs font-bold text-neutral-700 italic flex-1">
                      "{parsed.en}"
                    </p>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const utterance = new SpeechSynthesisUtterance(parsed.en);
                        utterance.lang = 'en-US';
                        const voices = window.speechSynthesis.getVoices();
                        const voice = voices.find(v => v.lang.includes('en') && (v.name.includes('Google') || v.name.includes('Premium')));
                        if (voice) utterance.voice = voice;
                        window.speechSynthesis.cancel();
                        window.speechSynthesis.speak(utterance);
                      }}
                      className="p-1 rounded bg-neutral-150 hover:bg-neutral-200 text-neutral-500 hover:text-indigo-600 transition-colors cursor-pointer pointer-events-auto shrink-0 select-none"
                      title="Cümleyi Seslendir"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {parsed.tr && (
                  <p className="text-xs text-emerald-600 font-semibold">
                    ({parsed.tr})
                  </p>
                )}
                {parsed.note && (
                  <div className="p-2.5 rounded-2xl bg-indigo-50 border border-indigo-100/60 text-[10px] text-indigo-700 font-bold leading-relaxed flex items-start gap-1 text-left mt-2 shadow-sm">
                    <span className="shrink-0 text-xs">💡</span>
                    <span>{parsed.note}</span>
                  </div>
                )}
              </div>
            );
          })()}
          <div className="mt-4">
             <CheckCircle className="w-8 h-8 text-emerald-100" />
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

// Optimized Question Card Component
const QuestionCard = React.memo(({ 
  question, 
  globalIdx, 
  userAnswer, 
  isAnswered, 
  showAllAnswers, 
  theme, 
  onSelectOption, 
  onResetAnswer, 
  onAskSirca,
  onLiveSession,
  hasAiAccess,
  hasLiveAudioAccess,
  showAIContent,
  selectedModelId,
  AVAILABLE_MODELS,
  cleanText,
  cleanOptionText,
  canEditQuestion,
  onDeleteQuestion,
  activePodcastId,
  isPodcastPlaying,
  isPodcastGenerating,
  onPlayQuestionPodcast,
  onStopQuestionPodcast,
  userProfile,
  isBranchExam = false,
  isDrawingMode,
  onToggleDrawingMode,
  courseTitle,
  lessonTitle,
  courseId,
  lessonId,
  onQuestionUpdated
}: {
  question: Question;
  globalIdx: number;
  userAnswer?: number;
  isAnswered: boolean;
  showAllAnswers: boolean;
  theme: any;
  onSelectOption: (globalIdx: number, optionIdx: number) => void;
  onResetAnswer: (globalIdx: number) => void;
  onAskSirca: (question: Question) => void;
  onLiveSession: (question: Question) => void;
  hasAiAccess: boolean;
  hasLiveAudioAccess: boolean;
  showAIContent: boolean;
  selectedModelId: string;
  AVAILABLE_MODELS: { id: string, name: string }[];
  cleanText: (text: string) => string;
  cleanOptionText: (text: string) => string;
  canEditQuestion?: boolean;
  onDeleteQuestion?: (questionId: string) => void;
  activePodcastId?: string | null;
  isPodcastPlaying?: boolean;
  isPodcastGenerating?: boolean;
  onPlayQuestionPodcast?: (question: Question) => void;
  onStopQuestionPodcast?: () => void;
  userProfile?: UserProfile;
  isBranchExam?: boolean;
  isDrawingMode?: boolean;
  onToggleDrawingMode?: () => void;
  courseTitle?: string;
  lessonTitle?: string;
  courseId?: string;
  lessonId?: string;
  onQuestionUpdated?: (q: Question) => void;
}) => {
  const [speechState, setSpeechState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isAiSpeechLoading, setIsAiSpeechLoading] = useState(false);
  const aiSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const aiAudioContextRef = useRef<AudioContext | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [localShowAI, setLocalShowAI] = useState(false);
  const [questionPodcastExists, setQuestionPodcastExists] = useState(false);
  const [isGeneratingNanobana, setIsGeneratingNanobana] = useState(false);
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [isSlideViewMode, setIsSlideViewMode] = useState(true);

  const { title: slideTitle, body: slideBody } = useMemo(() => {
    if (!question.isSummary) return { title: undefined, body: question.text };
    return formatSlideSummaryText(question.text);
  }, [question.isSummary, question.text]);

  const slideMarkdownComponents = useMemo(() => ({
    ...safeMarkdownComponents,
    p: ({ children, ...props }: any) => (
      <p className="text-justify [text-align:justify] [text-justify:inter-word] text-neutral-800 text-sm md:text-base leading-relaxed md:leading-loose my-3 tracking-normal" {...props}>
        {children}
      </p>
    ),
    li: ({ children, ...props }: any) => (
      <li className="text-justify [text-align:justify] [text-justify:inter-word] text-neutral-800 text-sm md:text-base leading-relaxed md:leading-loose my-2 flex items-start gap-2.5" {...props}>
        <span className="w-2 h-2 rounded-full bg-emerald-500 mt-2 shrink-0 shadow-xs" />
        <div className="flex-1 text-justify [text-align:justify] [text-justify:inter-word]">{children}</div>
      </li>
    ),
    ul: ({ children, ...props }: any) => (
      <ul className="space-y-2.5 my-3.5 list-none pl-0" {...props}>
        {children}
      </ul>
    ),
    ol: ({ children, ...props }: any) => (
      <ol className="space-y-2.5 my-3.5 list-decimal pl-5 text-justify [text-align:justify]" {...props}>
        {children}
      </ol>
    ),
    h1: ({ children, ...props }: any) => (
      <h1 className="text-lg md:text-xl font-black text-indigo-950 bg-gradient-to-r from-indigo-50 to-purple-50/50 border-l-4 border-indigo-600 px-4 py-2.5 rounded-r-2xl my-4 shadow-xs tracking-tight" {...props}>
        {children}
      </h1>
    ),
    h2: ({ children, ...props }: any) => (
      <h2 className="text-base md:text-lg font-black text-indigo-950 bg-indigo-50/70 border-l-4 border-indigo-500 px-3.5 py-2 rounded-r-xl my-3 shadow-xs" {...props}>
        {children}
      </h2>
    ),
    h3: ({ children, ...props }: any) => (
      <h3 className="text-sm md:text-base font-black text-indigo-950 border-b border-indigo-100 pb-1.5 my-3 flex items-center gap-2" {...props}>
        {children}
      </h3>
    ),
    strong: ({ children, ...props }: any) => (
      <strong className="font-extrabold text-indigo-950" {...props}>
        {children}
      </strong>
    ),
    blockquote: ({ children, ...props }: any) => (
      <blockquote className="border-l-4 border-amber-500 bg-amber-50/70 p-4 rounded-r-2xl my-3 italic text-neutral-800 text-justify [text-align:justify]" {...props}>
        {children}
      </blockquote>
    )
  }), []);

  const handleGenerateNanobana = async () => {
    if (!hasAiAccess) {
      alert("Nanobana slayt şeması üretimi için yapay zeka erişim izni gereklidir. Yönetici izin vermediğinde bu özellik kullanılamaz.");
      return;
    }
    if (isGeneratingNanobana) return;
    setIsGeneratingNanobana(true);
    try {
      const promptContext = `AKADEMİK DERS SLAYTI ŞEMASI & ZİHİN HARİTASI (NANOBANA 2 ÇİZİMİ):
DERS: "${courseTitle || ''} - ${lessonTitle || ''}"
SLAYT BAŞLIĞI: "${slideTitle || 'Konu Özeti'}"
SLAYT İÇERİĞİ / MADDELERİ:
${slideBody.slice(0, 1500)}

TALİMAT: Bu ders konusunu bir üniversite/akademi slayt sunumunda öğrencilere en etkili, şematik ve pedagojik şekilde anlatacak bir görsel infografik / şematik diyagram / kavram haritası çizimi üret. Görselde konuyla alakalı simgeler, akış şemaları ve şematik bloklar yer almalıdır. Temiz, akademik tipografi ve net vektörel slayt estetiği uygula.`;

      const response = await fetch("/api/gemini/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptContext,
          aspectRatio: "4:3"
        })
      });

      if (!response.ok) {
        throw new Error("Nanobana görseli oluşturulamadı.");
      }

      const data = await response.json();
      if (data.imageUrl) {
        const qCourseId = question.courseId || courseId;
        const qLessonId = question.lessonId || lessonId;
        if (qCourseId && qLessonId && question.id) {
          const questionRef = doc(db, 'courses', qCourseId, 'lessons', qLessonId, 'questions', question.id);
          await updateDoc(questionRef, { imageUrl: data.imageUrl });
        }
        const updatedQuestion = { ...question, imageUrl: data.imageUrl };
        onQuestionUpdated?.(updatedQuestion);
      }
    } catch (err: any) {
      console.error("Nanobana generation error:", err);
      alert("Nanobana görseli oluşturulurken hata: " + (err.message || String(err)));
    } finally {
      setIsGeneratingNanobana(false);
    }
  };

  useEffect(() => {
    const checkQuestionPodcast = async () => {
      const podcastKey = "question_" + (question.id || "temp_" + question.text.slice(0, 30).replace(/[^a-zA-Z0-9]/g, "_"));
      try {
        const docRef = doc(db, 'generated_podcasts', podcastKey);
        const docSnap = await getDoc(docRef);
        setQuestionPodcastExists(docSnap.exists());
      } catch (err) {
        console.warn("Failed checking question podcast", err);
      }
    };
    checkQuestionPodcast();
  }, [question.id, question.text]);

  // Sync local visibility with global toggle if it's explicitly turned ON
  useEffect(() => {
    if (showAIContent) setLocalShowAI(true);
  }, [showAIContent]);

  const toggleLocalAI = () => setLocalShowAI(!localShowAI);
  const currentModelName = AVAILABLE_MODELS.find(m => m.id === selectedModelId)?.name || selectedModelId;

  useEffect(() => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      if (speechState !== 'idle') {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechState]);

  const handlePlayPause = () => {
    if (speechState === 'playing') {
      window.speechSynthesis.pause();
      setSpeechState('paused');
    } else if (speechState === 'paused') {
      window.speechSynthesis.resume();
      setSpeechState('playing');
    } else {
      window.speechSynthesis.cancel();

      const textForDetection = question.text + " " + (question.options ? question.options.join(" ") : "");
      
      const turkishSpecificChars = (textForDetection.match(/[ğşıçöüĞŞİÇÖÜ]/g) || []).length;
      const englishKeywords = /\b(the|is|are|was|were|a|an|and|but|or|in|on|at|to|for|with|of|this|that|it|which|what|how|why|when|where|who|will|can|could|would|should)\b/gi;
      const turkishKeywords = /\b(bir|ve|bu|da|de|için|ile|olarak|olan|göre|ise|hangi|aşağıdaki|yanlıştır|doğrudur|hangisi|paragrafa|nedir|kimdir)\b/gi;
      
      const enCount = (textForDetection.match(englishKeywords) || []).length;
      const trCount = (textForDetection.match(turkishKeywords) || []).length;
      
      let detectedLang = 'tr-TR';
      if (turkishSpecificChars > 1) {
          detectedLang = 'tr-TR';
      } else if (enCount > trCount) {
          detectedLang = 'en-US';
      } else if (trCount > enCount) {
          detectedLang = 'tr-TR';
      } else if (enCount > 0 && trCount === 0) {
          detectedLang = 'en-US';
      }

      const questionNumPrefix = detectedLang === 'en-US' ? `Question ${globalIdx + 1}.\n\n` : `Soru ${globalIdx + 1}.\n\n`;
      let rawText = questionNumPrefix + prepareTextForSpeech(question.text) + ".\n\n";
      if (question.options) {
        question.options.forEach((opt, i) => {
          const optionPrefix = detectedLang === 'en-US' ? `Option ${String.fromCharCode(65 + i)}:` : `${String.fromCharCode(65 + i)} şıkkı:`;
          rawText += optionPrefix + " " + prepareTextForSpeech(opt) + ".\n\n";
        });
      }

      let textToRead = rawText;
      const originalSelection = window.getSelection()?.toString().trim();
      
      if (originalSelection && originalSelection.length > 0) {
        textToRead = prepareTextForSpeech(originalSelection);
      }

      const utterance = new SpeechSynthesisUtterance(textToRead);
      utteranceRef.current = utterance; // Prevent Chrome GC bug

      utterance.lang = detectedLang;
      utterance.rate = playbackRate;

      // Select a premium voice if available for the given language
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        let bestVoice = null;
        if (detectedLang === 'en-US') {
          // Look for premium English voices
          bestVoice = voices.find(v => v.lang.toLowerCase().includes('en') && (v.name.includes('Premium') || v.name.includes('Google') || v.name.includes('Ava') || v.name.includes('Samantha')));
          if (!bestVoice) bestVoice = voices.find(v => v.lang.toLowerCase().includes('en'));
        } else {
          // Look for Turkish voices
          bestVoice = voices.find(v => v.lang.toLowerCase().includes('tr') && (v.name.includes('Premium') || v.name.includes('Google') || v.name.includes('Yelda') || v.name.includes('Cem')));
          if (!bestVoice) bestVoice = voices.find(v => v.lang.toLowerCase().includes('tr'));
        }
        if (bestVoice) {
          utterance.voice = bestVoice;
        }
      }

      utterance.onend = () => setSpeechState('idle');
      utterance.onerror = () => setSpeechState('idle');

      window.speechSynthesis.speak(utterance);
      setSpeechState('playing');
    }
  };

  const handleStop = () => {
    window.speechSynthesis.cancel();
    if (aiSourceRef.current) {
      try {
        aiSourceRef.current.stop();
      } catch (e) {}
      aiSourceRef.current = null;
    }
    if (aiAudioContextRef.current) {
      try {
        aiAudioContextRef.current.close();
      } catch (e) {}
      aiAudioContextRef.current = null;
    }
    setSpeechState('idle');
  };

  const handleAiSpeech = async () => {
    if (speechState === 'playing') {
      handleStop();
      return;
    }

    setIsAiSpeechLoading(true);
    try {
      // Create a more natural text for AI reading
      let textToRead = `Soru ${globalIdx + 1}.\n\n${prepareTextForSpeech(question.text)}\n\n`;
      
      if (question.options) {
        question.options.forEach((opt, i) => {
          textToRead += `${String.fromCharCode(65 + i)} şıkkı: ${prepareTextForSpeech(opt)}.\n\n`;
        });
      }

      const base64 = await generateSpeech(textToRead, 'Kore'); 
      if (!base64) throw new Error("Ses üretilemedi");
      
      // Stop any existing AI speech before starting new one
      if (aiSourceRef.current) {
        try { aiSourceRef.current.stop(); } catch(e) {}
      }

      const sampleRate = 24000;
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate });
      aiAudioContextRef.current = audioContext;

      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      
      // More robust Int16 interpretation
      const length = Math.floor(bytes.length / 2);
      const float32 = new Float32Array(length);
      for (let i = 0; i < length; i++) {
        // Int16 Little Endian to Float32
        const low = bytes[i * 2];
        const high = bytes[i * 2 + 1];
        let val = (high << 8) | low;
        if (val > 32767) val -= 65536;
        float32[i] = val / 32768;
      }
      
      const buffer = audioContext.createBuffer(1, float32.length, sampleRate);
      buffer.getChannelData(0).set(float32);
      
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      source.connect(audioContext.destination);
      source.onended = () => {
        setSpeechState('idle');
        aiSourceRef.current = null;
      };
      source.start();
      aiSourceRef.current = source;
      setSpeechState('playing');
    } catch (error: any) {
      console.error("AI Speech error:", error);
      
      let errorMsg = error.message || "Bilinmeyen hata";
      if (errorMsg.includes("429") || errorMsg.includes("quota")) {
        errorMsg = "Dakikalık kullanım limitine ulaşıldı (10 istek/dk). Lütfen yaklaşık 1 dakika bekleyip tekrar deneyin. Bu limit Google tarafından deneysel model için geçici olarak konulmuştur.";
      }
      
      alert("Ses okuma hatası: " + errorMsg);
    } finally {
      setIsAiSpeechLoading(false);
    }
  };

  const handleRateChange = () => {
    const rates = [0.75, 1, 1.25, 1.5, 2, 2.5, 3];
    const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length;
    const newRate = rates[nextIdx];
    setPlaybackRate(newRate);
    
    if (speechState !== 'idle' && aiSourceRef.current) {
        aiSourceRef.current.playbackRate.value = newRate;
    } else if (speechState !== 'idle' && utteranceRef.current) {
        window.speechSynthesis.cancel();
        
        // Re-create utterance with the same text but new rate so it restarts automatically
        const newUtterance = new SpeechSynthesisUtterance(utteranceRef.current.text);
        newUtterance.lang = utteranceRef.current.lang;
        newUtterance.rate = newRate;
        newUtterance.onend = () => setSpeechState('idle');
        newUtterance.onerror = () => setSpeechState('idle');
        
        utteranceRef.current = newUtterance;
        window.speechSynthesis.speak(newUtterance);
        setSpeechState('playing');
    }
  };

  if (question.isSummary) {
    return (
      <div className={`bg-white p-4 md:p-8 md:rounded-3xl border-y md:border border-neutral-200 shadow-md space-y-6 relative overflow-hidden transition-all duration-300 ${isSlideViewMode ? 'ring-2 ring-indigo-500/10' : ''}`}>
        {/* Decorative Background Glows */}
        <div className="absolute top-0 right-0 w-48 h-48 bg-indigo-500/5 blur-3xl rounded-full -mr-16 -mt-16 pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-48 h-48 bg-emerald-500/5 blur-3xl rounded-full -ml-16 -mb-16 pointer-events-none" />

        {/* Upper Info Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
            <span className={`${theme?.bg || 'bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-700'} text-white px-3 py-1.5 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-sm flex items-center gap-1.5`}>
              <Presentation className="w-3.5 h-3.5" />
              <span>Slayt / Not #{globalIdx + 1}</span>
            </span>
            <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2.5 py-1 rounded-lg uppercase tracking-wider">
              Nokta Atışı Bilgi
            </span>
            {question.imageUrl && (
              <span className="text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-300/60 px-2.5 py-1 rounded-lg uppercase tracking-wider flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-500" />
                Nanobana 2 Şemalı
              </span>
            )}
          </div>
          
          {/* Tools & Audio dynamics */}
          <div className="flex items-center space-x-2 self-start sm:self-auto flex-wrap gap-y-1">
            {/* View Mode Toggle (Slide vs Card) */}
            <button
              type="button"
              onClick={() => setIsSlideViewMode(!isSlideViewMode)}
              className={`p-1.5 px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider flex items-center space-x-1.5 transition-all shadow-sm active:scale-90 ${
                isSlideViewMode 
                  ? 'bg-indigo-600 border-indigo-500 text-white shadow-indigo-500/20' 
                  : 'bg-neutral-50 border-neutral-200 text-neutral-600 hover:bg-neutral-100'
              }`}
              title={isSlideViewMode ? "Klasik Kart Görünümüne Geç" : "Akademik Slayt Görünümüne Geç"}
            >
              <Presentation className="w-3.5 h-3.5" />
              <span>{isSlideViewMode ? 'Slayt Modu' : 'Kart Modu'}</span>
            </button>

            {/* Nanobana 2 Action Button */}
            {!question.imageUrl ? (
              <button
                type="button"
                onClick={handleGenerateNanobana}
                disabled={isGeneratingNanobana || !hasAiAccess}
                className={`p-1.5 px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider flex items-center space-x-1.5 transition-all shadow-sm active:scale-90 disabled:opacity-50 ${
                  hasAiAccess 
                    ? 'bg-gradient-to-r from-amber-50 to-orange-50 border-amber-300 text-amber-800 hover:bg-amber-100' 
                    : 'bg-neutral-100 border-neutral-200 text-neutral-400 cursor-not-allowed'
                }`}
                title={hasAiAccess ? "Nanobana 2 ile Slayt Şeması ve Zihin Haritası Çiz" : "Yapay Zeka Kilitli (Yönetici İzni Gerekli)"}
              >
                {isGeneratingNanobana ? <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" /> : <Palette className={`w-3.5 h-3.5 ${hasAiAccess ? 'text-amber-600' : 'text-neutral-400'}`} />}
                <span className="hidden xs:inline">{isGeneratingNanobana ? 'Şema Çiziliyor...' : (hasAiAccess ? 'Nanobana Şeması' : 'Şema (Kilitli)')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setZoomedImage(question.imageUrl!)}
                className="p-1.5 px-2.5 rounded-xl border bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100 text-[10px] font-black uppercase tracking-wider flex items-center space-x-1.5 transition-all shadow-sm active:scale-90"
                title="Nanobana 2 Slayt Şemasını Büyüt"
              >
                <ZoomIn className="w-3.5 h-3.5 text-amber-600" />
                <span className="hidden xs:inline">Şemayı Büyüt</span>
              </button>
            )}

            {/* Drawing / Pen Mode Toggle */}
            {onToggleDrawingMode && (
              <button
                type="button"
                onClick={onToggleDrawingMode}
                className={`p-1.5 px-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider flex items-center space-x-1.5 transition-all shadow-sm active:scale-90 ${
                  isDrawingMode 
                    ? 'bg-purple-600 border-purple-400 text-white shadow-purple-500/20' 
                    : 'bg-neutral-50 border-neutral-200 text-neutral-600 hover:bg-neutral-100'
                }`}
                title={isDrawingMode ? "Çizim / Kalem Modunu Kapat" : "Kalem / Vurgulayıcı ile Not Al"}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">{isDrawingMode ? 'Kalem Açık' : 'Kalem'}</span>
              </button>
            )}

            {/* Speech Player controls */}
            <button 
              onMouseDown={(e) => e.preventDefault()}
              onClick={handlePlayPause}
              className={`p-1.5 rounded-xl border ${speechState === 'playing' ? 'bg-blue-50 border-blue-200 text-blue-500' : speechState === 'paused' ? 'bg-yellow-50 border-yellow-200 text-yellow-600' : 'bg-neutral-50 border-neutral-200 text-neutral-400 hover:text-neutral-600'} transition-all flex items-center justify-center shadow-sm`}
              title={speechState === 'playing' ? "Duraklat" : speechState === 'paused' ? "Devam Et" : "Sesli Oku"}
            >
              {speechState === 'playing' ? <Pause className="w-4 h-4" /> : speechState === 'paused' ? <Play className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            
            {speechState !== 'idle' && (
              <button 
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleStop}
                className="p-1.5 rounded-xl border bg-red-50 border-red-200 text-red-500 hover:bg-red-100 transition-all flex items-center justify-center shadow-sm active:scale-90"
                title="Sesi kapat"
              >
                <Square className="w-4 h-4" />
              </button>
            )}
            
            <button
              onClick={handleRateChange}
              className="px-2 py-1 bg-neutral-50 border border-neutral-200 text-neutral-500 hover:text-neutral-700 rounded-xl text-[10px] font-bold transition-all shadow-sm active:scale-90"
              title="Okuma Hızı"
            >
              {playbackRate}x
            </button>

            {/* Sırça AI Natural Voice reader */}
            <button 
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleAiSpeech}
              className={`px-3 py-1.5 rounded-xl border flex items-center space-x-2 transition-all shadow-sm ${
                speechState === 'playing' && aiSourceRef.current
                  ? 'bg-blue-600 border-blue-400 text-white animate-pulse' 
                  : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
              }`}
              title="Sırça AI Sesinden Dinle"
              disabled={isAiSpeechLoading}
            >
              {isAiSpeechLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span className="text-[10px] font-black uppercase tracking-wider">AI Sesiyle Dinle</span>
            </button>
          </div>
        </div>

        {/* Prominent Slide Title Banner */}
        {slideTitle && (
          <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 text-white p-5 md:p-6 rounded-2xl md:rounded-3xl shadow-lg border border-indigo-500/30 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-500/10 blur-3xl rounded-full pointer-events-none" />
            <div className="relative z-10 flex items-start sm:items-center space-x-3.5">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0 shadow-inner">
                <Presentation className="w-6 h-6 text-indigo-300" />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[9px] font-black uppercase tracking-widest text-indigo-300 bg-indigo-500/20 px-2 py-0.5 rounded-md border border-indigo-400/20">
                    Slayt #{globalIdx + 1}
                  </span>
                  <span className="text-[9px] font-black uppercase tracking-widest text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-md border border-emerald-400/20">
                    Akademik Konu Özeti
                  </span>
                </div>
                <h2 className="text-base sm:text-lg md:text-xl font-black text-white leading-snug tracking-tight">
                  {slideTitle}
                </h2>
              </div>
            </div>
          </div>
        )}

        {/* Nanobana 2 Concept Schematic Section (If generated) */}
        {question.imageUrl && (
          <div className="bg-gradient-to-br from-indigo-950/90 to-neutral-900 border-2 border-indigo-500/40 rounded-3xl p-4 md:p-6 text-white shadow-xl relative overflow-hidden">
            <div className="flex items-center justify-between gap-3 mb-3 pb-2 border-b border-indigo-800/60">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                <span className="text-xs font-black text-amber-300 uppercase tracking-widest flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Nanobana 2 Akademik Slayt Şeması & Zihin Haritası
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoomedImage(question.imageUrl!)}
                  className="p-1.5 px-3 bg-white/10 hover:bg-white/20 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>Tam Ekran Büyüt</span>
                </button>
                {canEditQuestion && (
                  <button
                    type="button"
                    onClick={handleGenerateNanobana}
                    disabled={isGeneratingNanobana}
                    className="p-1.5 px-2.5 bg-indigo-600/60 hover:bg-indigo-600 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    title="Şemayı Yeniden Çiz"
                  >
                    {isGeneratingNanobana ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                    <span className="hidden sm:inline">Yenile</span>
                  </button>
                )}
              </div>
            </div>
            
            <div 
              onClick={() => setZoomedImage(question.imageUrl!)}
              className="relative group cursor-pointer overflow-hidden rounded-2xl border border-indigo-700/50 bg-black/40 flex items-center justify-center max-h-[420px]"
            >
              <img 
                src={question.imageUrl} 
                alt={slideTitle || "Nanobana 2 Slayt Şeması"} 
                className="w-full h-auto max-h-[420px] object-contain group-hover:scale-102 transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white font-bold text-xs uppercase tracking-wider backdrop-blur-xs">
                <ZoomIn className="w-5 h-5 text-amber-300" />
                <span>Büyütmek İçin Dokunun</span>
              </div>
            </div>
          </div>
        )}

        {/* Nanobana 2 Generation Prompt Box (If no image yet) */}
        {!question.imageUrl && (
          <div className="bg-gradient-to-r from-indigo-900/30 via-purple-900/20 to-neutral-900/40 border border-indigo-500/30 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-indigo-300" />
              </div>
              <div>
                <div className="text-xs font-black text-indigo-950">Nanobana 2 Akademik Slayt Çizimi</div>
                <p className="text-[11px] text-neutral-600 mt-0.5">
                  Bu konu özetini şematik bir infografik ve görsel slayt haritasına dönüştürebilirsiniz.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleGenerateNanobana}
              disabled={isGeneratingNanobana || !hasAiAccess}
              className={`w-full sm:w-auto px-4 py-2.5 rounded-xl font-black text-[11px] uppercase tracking-wider shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 shrink-0 ${
                hasAiAccess
                  ? 'bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-700 hover:brightness-110 text-white cursor-pointer'
                  : 'bg-neutral-200 text-neutral-500 cursor-not-allowed opacity-70'
              }`}
            >
              {isGeneratingNanobana ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Şema Çiziliyor...</span>
                </>
              ) : (
                <>
                  <Palette className={`w-4 h-4 ${hasAiAccess ? 'text-purple-200' : 'text-neutral-500'}`} />
                  <span>{hasAiAccess ? 'Nanobana ile Slayt Şeması Çiz' : 'Şema Çiz (Yönetici İzni Gerekli)'}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Core Markdown Body - BİLATERAL JUSTIFIED (Her İki Yana Yaslı) */}
        <div className="prose prose-neutral max-w-none text-justify [text-align:justify] [text-justify:inter-word] hyphens-auto bg-neutral-50/70 p-6 md:p-8 rounded-[2rem] border border-neutral-200/80 shadow-inner">
          <ReactMarkdown 
            rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
            remarkPlugins={[remarkMath]}
            components={slideMarkdownComponents}
          >
            {slideBody}
          </ReactMarkdown>
        </div>

        {/* Tip/Insight Panel - BİLATERAL JUSTIFIED (Her İki Yana Yaslı) */}
        {question.explanation && (
          <div className="p-6 bg-gradient-to-br from-amber-50 to-orange-50/40 rounded-[2.5rem] border-2 border-amber-500/20 shadow-lg shadow-amber-500/5 relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-[0.04] scale-[2.5] rotate-12 pointer-events-none text-amber-500">
              <Sparkles className="w-16 h-16 animate-pulse" />
            </div>
            
            <div className="flex items-center space-x-2 text-amber-700 font-black text-[10px] uppercase tracking-widest mb-3">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>SINAV İPUCU VE HAFIZA KODU</span>
            </div>
            
            <div className="prose prose-amber max-w-none prose-p:text-sm md:prose-p:text-base prose-p:text-neutral-800 prose-p:leading-relaxed prose-p:font-bold prose-p:text-justify [text-align:justify] [text-justify:inter-word] relative z-10 text-justify">
              <ReactMarkdown 
                rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                remarkPlugins={[remarkMath]}
                components={slideMarkdownComponents}
              >
                {question.explanation}
              </ReactMarkdown>
            </div>
          </div>
        )}

        {/* Fullscreen Lightbox Zoom Modal */}
        {zoomedImage && (
          <div 
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setZoomedImage(null)}
          >
            <div className="relative max-w-5xl max-h-[90vh] flex flex-col items-center">
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                className="absolute -top-12 right-0 text-white hover:text-amber-400 p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
              >
                <X className="w-6 h-6" />
              </button>
              <img 
                src={zoomedImage} 
                alt="Büyütülmüş Nanobana Şeması" 
                className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl border-2 border-indigo-500/50"
              />
              <div className="mt-3 text-xs font-bold text-neutral-300 text-center">
                Kapatmak için görselin dışına veya çarpıya tıklayın
              </div>
            </div>
          </div>
        )}

        {/* Footer & Chat triggers */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-neutral-100 pt-4">
          <div className="flex items-center space-x-2">
            <button 
              onClick={() => onAskSirca(question)}
              className={`flex items-center space-x-2 px-5 py-2.5 ${hasAiAccess ? 'bg-gradient-to-br from-indigo-600 to-purple-700 text-white shadow-xl shadow-indigo-500/20' : 'bg-neutral-100 text-neutral-400'} rounded-xl font-black text-[11px] uppercase tracking-widest hover:scale-[1.03] transition-all duration-75 active:scale-95`}
            >
              <Sparkles className="w-4 h-4 text-purple-200 animate-pulse" />
              <span>{hasAiAccess ? 'Sırça AI\'a Bu Soruyu/Konuyu Sor' : 'Sırça AI Kapalı'}</span>
            </button>

            {hasLiveAudioAccess && (
              <button 
                onClick={() => onLiveSession(question)}
                className="flex items-center space-x-2 px-4 py-2.5 bg-emerald-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-lg active:scale-90"
              >
                <Phone className="w-3.5 h-3.5 text-emerald-100" />
                <span>Sesli Dialog</span>
              </button>
            )}
          </div>

          {canEditQuestion && onDeleteQuestion && question.id && (
            <button
              onClick={() => onDeleteQuestion(question.id!)}
              className="flex items-center space-x-2 px-3 py-2 bg-rose-100 text-rose-600 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-rose-600 hover:text-white transition-all shadow-sm active:scale-90 ml-auto"
            >
              <Trash2 className="w-4 h-4" />
              <span>SİL</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white p-4 md:p-8 md:rounded-3xl border-y md:border border-neutral-200 shadow-sm md:shadow-xl space-y-4 text-neutral-900 transition-colors">
      <div className="text-justify whitespace-pre-wrap">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-neutral-100">
          <div className="flex items-center space-x-2 flex-wrap gap-y-2">
            <span className={`${theme.activeBg} ${theme.activeText} px-3.5 py-2.5 rounded-2xl font-black text-xs uppercase tracking-wider shadow-sm shrink-0`}>
              SORU {globalIdx + 1}
            </span>
            
            <div className="flex items-center space-x-1.5 shrink-0">
              <button 
                onMouseDown={(e) => e.preventDefault()}
                onClick={handlePlayPause}
                className={`p-2.5 rounded-2xl border ${speechState === 'playing' ? 'bg-blue-600 text-white border-blue-600' : speechState === 'paused' ? 'bg-amber-500 text-white border-amber-500' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200'} transition-all shadow-sm active:scale-95`}
                title={speechState === 'playing' ? "Duraklat" : speechState === 'paused' ? "Devam Et" : "Sesli Oku"}
              >
                {speechState === 'playing' ? <Pause className="w-4 h-4" /> : speechState === 'paused' ? <Play className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              
              {speechState !== 'idle' && (
                <button 
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleStop}
                  className="p-2.5 rounded-2xl bg-rose-500/10 border border-rose-200 text-rose-500 hover:bg-rose-500 hover:text-white transition-all active:scale-90 shadow-sm"
                  title="Duraklat/Kapat"
                >
                  <Square className="w-4 h-4" />
                </button>
              )}
              
              <button
                onClick={handleRateChange}
                className="px-3 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 hover:bg-slate-50 rounded-2xl text-xs font-black transition-all shadow-sm active:scale-95"
                title="Okuma Hızı"
              >
                {playbackRate}x
              </button>
            </div>
          </div>

          <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar pt-1 sm:pt-0">
            <button 
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleAiSpeech}
              className={`px-4 py-2.5 rounded-2xl flex items-center space-x-2 transition-all shadow-md shrink-0 group border border-transparent ${
                speechState === 'playing' && aiSourceRef.current
                  ? 'bg-blue-700 text-white shadow-blue-500/40 scale-102 border-blue-400' 
                  : 'bg-blue-600 text-white hover:bg-blue-500 active:scale-95'
              }`}
              style={{ backgroundColor: speechState === 'playing' && aiSourceRef.current ? '#1d4ed8' : '#2563eb', color: 'white' }}
              title="Sırça AI Sesinden Dinle (Doğal Bayan Sesi)"
              disabled={isAiSpeechLoading}
            >
              {isAiSpeechLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-white" />
              ) : speechState === 'playing' && aiSourceRef.current ? (
                <Square className="w-4 h-4 fill-current animate-pulse text-white" />
              ) : (
                <Sparkles className="w-4 h-4 text-white/90 group-hover:rotate-12 transition-transform" />
              )}
              <div className="flex flex-col items-start leading-none">
                <span className="text-xs font-black uppercase tracking-wider">
                  {speechState === 'playing' && aiSourceRef.current ? 'Durdur' : 'SIRÇA AI SESLİ OKU'}
                </span>
                <span className="text-[9px] font-bold text-white/80 mt-0.5">
                  {isAiSpeechLoading ? 'Hazırlanıyor...' : 'Doğal Bayan Sesi'}
                </span>
              </div>
            </button>

            <button 
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (activePodcastId === question.id) {
                  if (isPodcastPlaying) {
                    onStopQuestionPodcast?.();
                  } else {
                    onPlayQuestionPodcast?.(question);
                  }
                } else {
                  onPlayQuestionPodcast?.(question);
                }
              }}
              className={`px-4 py-2.5 rounded-2xl flex items-center space-x-2 transition-all shadow-md shrink-0 group relative border border-transparent ${
                activePodcastId === question.id && isPodcastPlaying
                  ? 'bg-purple-700 text-white shadow-purple-500/40 scale-102 border-purple-400' 
                  : (questionPodcastExists || (activePodcastId === question.id && isPodcastPlaying))
                  ? 'bg-gradient-to-r from-indigo-700 via-indigo-600 to-emerald-600 text-white hover:brightness-110 active:scale-95'
                  : 'bg-purple-600 text-white hover:bg-purple-500 active:scale-95'
              }`}
              style={{ 
                backgroundColor: (questionPodcastExists || (activePodcastId === question.id && isPodcastPlaying)) 
                  ? undefined 
                  : (activePodcastId === question.id && isPodcastPlaying ? '#7e22ce' : '#9333ea'),
                color: 'white' 
              }}
              title="Sorunun Karşılıklı Yapay Zeka Podcastini Dinle"
              disabled={isPodcastGenerating && activePodcastId === question.id}
            >
              <span className="absolute -top-2 -right-1 bg-red-500 text-white font-black text-[9px] px-1.5 py-0.5 rounded-full shadow-md animate-bounce">
                YENİ
              </span>
              {isPodcastGenerating && activePodcastId === question.id ? (
                <Loader2 className="w-4 h-4 animate-spin text-purple-200" />
              ) : activePodcastId === question.id && isPodcastPlaying ? (
                <Square className="w-4 h-4 fill-current animate-pulse text-purple-200" />
              ) : (
                <Volume2 className="w-4 h-4 text-purple-200 group-hover:scale-110 transition-transform" />
              )}
              <div className="flex flex-col items-start leading-none">
                <span className="text-xs font-black uppercase tracking-wider">
                  {isPodcastGenerating && activePodcastId === question.id 
                    ? 'Sentezleniyor...' 
                    : activePodcastId === question.id && isPodcastPlaying 
                    ? 'Podcast Durdur' 
                    : (questionPodcastExists || (activePodcastId === question.id && isPodcastPlaying))
                    ? 'Podcasti Oynat' 
                    : 'SORU PODCASTİ'}
                </span>
                <span className="text-[9px] font-bold text-purple-100/90 mt-0.5">
                  {isPodcastGenerating && activePodcastId === question.id 
                    ? 'Senaryo Üretiliyor...' 
                    : (questionPodcastExists || (activePodcastId === question.id && isPodcastPlaying))
                    ? 'Hazır • Deniz & Mert' 
                    : 'Deniz & Mert Hoca'}
                </span>
              </div>
            </button>
          </div>
        </div>
        <div className="prose prose-neutral max-w-none prose-p:leading-relaxed prose-p:text-neutral-800 prose-p:text-sm md:prose-p:text-lg prose-strong:text-neutral-900">
          <ReactMarkdown 
            rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
            remarkPlugins={[remarkMath]}
            components={safeMarkdownComponents}
          >
            {formatExamText(question.text)}
          </ReactMarkdown>
        </div>
      </div>

      <div className="grid gap-2 md:gap-3">
        {question.options && question.options.map((option, oIdx) => {
          const isCorrect = oIdx === question.correctAnswer;
          const isSelected = userAnswer === oIdx;
          const isWrong = isSelected && !isCorrect;
          
          let statusClass = "bg-neutral-50 border-neutral-100 hover:border-neutral-300 text-neutral-700";
          if (isAnswered || showAllAnswers) {
            if (isCorrect) statusClass = "bg-green-50 border-green-500 text-green-900";
            else if (isWrong) statusClass = "bg-red-50 border-red-500 text-red-900";
            else statusClass = "bg-neutral-50 border-neutral-100 text-neutral-400 opacity-90";
          }

          return (
            <button
              key={oIdx}
              disabled={isAnswered}
              onClick={() => onSelectOption(globalIdx, oIdx)}
              className={`flex items-center p-4 md:p-5 rounded-2xl border-2 text-left transition-all duration-75 group relative active:scale-95 ${statusClass} ${
                !isAnswered ? 'hover:shadow-md hover:translate-y-[-1px] cursor-pointer' : ''
              }`}
            >
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs md:text-sm mr-3 md:mr-4 shrink-0 transition-all ${
                isAnswered && isCorrect ? 'bg-green-500 text-white shadow-lg shadow-green-200' : 
                isAnswered && isWrong ? 'bg-red-500 text-white shadow-lg shadow-red-200' :
                isSelected ? `${theme.bg} text-white shadow-lg ${theme.shadow}` :
                'bg-neutral-100 text-neutral-500 group-hover:bg-neutral-200 group-hover:text-neutral-700'
              }`}>
                {String.fromCharCode(65 + oIdx)}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between flex-1 gap-2">
                <span className={`font-bold text-justify text-xs md:text-base leading-tight whitespace-pre-wrap transition-colors ${
                  isSelected && !isAnswered ? 'text-blue-700' : ''
                }`}>
                  <ReactMarkdown 
                    rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                    remarkPlugins={[remarkMath]}
                    components={inlineMarkdownComponents}
                  >
                    {cleanOptionText(option)}
                  </ReactMarkdown>
                </span>

                {/* Branch Exam High-Fidelity Feedback Indicators */}
                {isBranchExam && isAnswered && question.userWrongAnswer !== undefined && question.userWrongAnswer !== null && (
                  <div className="shrink-0 flex items-center">
                    {userAnswer !== undefined && (
                      userAnswer !== question.correctAnswer ? (
                        // User got it wrong again
                        oIdx === question.userWrongAnswer ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[9px] md:text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-200 rounded-lg shadow-sm">
                            <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
                            <span>Daha önce bu seçeneği yanlış yaptın</span>
                          </span>
                        ) : oIdx === userAnswer ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[9px] md:text-[10px] font-black text-rose-700 bg-rose-50 border border-rose-200 rounded-lg shadow-sm">
                            <XCircle className="w-3 h-3 text-rose-500 shrink-0" />
                            <span>Şimdi ise bu seçeneği yanlış yaptın</span>
                          </span>
                        ) : null
                      ) : (
                        // User got it correct!
                        oIdx === question.userWrongAnswer && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[9px] md:text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg shadow-sm">
                            <Sparkles className="w-3 h-3 text-emerald-500 shrink-0" />
                            <span>Daha önce yaptığın yanlış seçenek buydu</span>
                          </span>
                        )
                      )
                    )}
                  </div>
                )}
              </div>
              
              {isAnswered && isCorrect && <CheckCircle className="w-4 h-4 md:w-5 md:h-5 ml-auto text-green-500 shrink-0 ml-3" />}
              {isAnswered && isWrong && <XCircle className="w-4 h-4 md:w-5 md:h-5 ml-auto text-red-500 shrink-0 ml-3" />}
              
              {!isAnswered && (
                <div className="absolute right-4 opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                </div>
              )}
            </button>
          );
        })}
      </div>

      {(isAnswered || showAllAnswers) && (
        <div className="space-y-4 animate-in fade-in slide-in-from-top-1 duration-300">
          <div className="flex items-center justify-between px-1">
             <button 
              onClick={toggleLocalAI}
              title={localShowAI ? 'Analizi Gizle' : 'Analizi Göster'}
              className="flex items-center space-x-2 px-4 py-2 bg-white border border-slate-200 text-[#2563eb] hover:bg-slate-50 rounded-2xl transition-all active:scale-95 shadow-sm"
            >
              {localShowAI ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span className="text-xs font-bold uppercase tracking-wider">
                {localShowAI ? 'ANALİZİ GİZLE' : 'ANALİZİ GÖSTER'}
              </span>
            </button>
          </div>

          {localShowAI && (
            <div className="space-y-4">
              <div className="p-6 bg-white rounded-[2.5rem] border-2 border-[#2563eb] space-y-3 overflow-hidden shadow-xl relative">
                <div className="absolute top-0 right-0 p-4 opacity-[0.03] scale-[2] rotate-12 pointer-events-none">
                  <Bot className="w-16 h-16" />
                </div>
                
                <div className="flex items-center justify-between mb-2 relative z-10">
                  <div className="flex items-center space-x-2 text-[#2563eb] font-black text-xs uppercase tracking-wider">
                    <Sparkles className="w-4 h-4" />
                    <span>ÇÖZÜM AÇIKLAMASI</span>
                  </div>
                  <div className="text-[10px] font-bold px-3 py-1 bg-slate-100 text-slate-600 rounded-full flex items-center space-x-1.5 border border-slate-200">
                    <div className="w-2 h-2 bg-[#2563eb] rounded-full animate-pulse" />
                    <span>MODEL: {currentModelName}</span>
                  </div>
                </div>
                
                <div className="prose prose-neutral max-w-none prose-p:text-sm md:prose-p:text-base prose-p:text-neutral-800 prose-p:leading-relaxed prose-p:font-bold prose-p:text-justify relative z-10 no-scrollbar max-h-[400px] overflow-y-auto">
                  <ReactMarkdown 
                    rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                    remarkPlugins={[remarkMath]}
                    components={safeMarkdownComponents}
                  >
                    {cleanText(question.explanation || 'Bu soru için açıklama bulunmuyor.')}
                  </ReactMarkdown>
                </div>
              </div>

              {question.pinnedAIResponse && (
                <div className="p-6 bg-emerald-50 rounded-[2.5rem] border-2 border-emerald-500/30 space-y-3 overflow-hidden shadow-xl shadow-emerald-500/5 relative">
                  <div className="absolute top-0 right-0 p-4 opacity-[0.05] scale-[2] rotate-12 pointer-events-none text-emerald-600">
                    <Pin className="w-16 h-16" />
                  </div>
                  
                  <div className="flex items-center justify-between mb-2 relative z-10">
                    <div className="flex items-center space-x-2 text-emerald-600 font-black text-[10px] uppercase tracking-widest">
                      <Pin className="w-4 h-4" />
                      <span>EĞİTMEN ONAYLI AÇIKLAMA</span>
                    </div>
                    {question.pinnedAIModelId && (
                      <div className="text-[10px] font-black px-3 py-1 bg-emerald-100 text-emerald-600 rounded-full flex items-center space-x-1 border border-emerald-200">
                        <Sparkles className="w-4 h-4" />
                        <span>MODEL: {UPLOADER_MODELS.find(m => m.id === question.pinnedAIModelId)?.name || question.pinnedAIModelId}</span>
                      </div>
                    )}
                  </div>
                  
                  <div className="prose prose-emerald max-w-none prose-p:text-sm md:prose-p:text-base prose-p:text-neutral-800 prose-p:leading-relaxed prose-p:font-bold prose-p:text-justify relative z-10 no-scrollbar max-h-[400px] overflow-y-auto">
                    <ReactMarkdown 
                      rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                      remarkPlugins={[remarkMath]}
                      components={safeMarkdownComponents}
                    >
                      {cleanText(question.pinnedAIResponse)}
                    </ReactMarkdown>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between px-2">
            <div className="flex items-center space-x-2.5 flex-wrap gap-y-2">
              {userAnswer !== undefined && (
                <button 
                  onClick={() => onResetAnswer(globalIdx)}
                  className="flex items-center space-x-2 px-5 py-3 !bg-neutral-900 hover:!bg-black !text-white rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg active:scale-95 transition-all border border-transparent"
                  style={{ backgroundColor: '#171717', color: '#ffffff' }}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>TEKRAR ÇÖZ</span>
                </button>
              )}
              
              <button 
                onClick={() => onAskSirca(question)}
                className={`flex items-center space-x-2 px-5 py-3 ${hasAiAccess ? '!bg-blue-600 hover:!bg-blue-700 !text-white shadow-lg shadow-blue-500/20' : '!bg-neutral-100 !text-neutral-400 border border-neutral-200'} rounded-2xl font-black text-xs uppercase tracking-wider hover:scale-[1.02] transition-all duration-75 active:scale-95 group border border-transparent`}
                style={{ backgroundColor: hasAiAccess ? '#2563eb' : '#f5f5f5', color: hasAiAccess ? '#ffffff' : '#a3a3a3' }}
              >
                <Sparkles className={`w-4 h-4 ${hasAiAccess ? 'animate-pulse text-blue-200' : ''}`} />
                <span>{hasAiAccess ? 'SIRÇA AI' : '(SIRÇA AI KAPALI)'}</span>
              </button>

              {hasLiveAudioAccess && (
                <button 
                  onClick={() => onLiveSession(question)}
                  className="flex items-center space-x-2 px-5 py-3 !bg-emerald-600 hover:!bg-emerald-700 !text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all shadow-lg shadow-emerald-500/20 active:scale-95 border border-transparent"
                  title="Sırça AI ile Canlı Sesli Görüşme Başlat"
                  style={{ backgroundColor: '#059669', color: '#ffffff' }}
                >
                  <Phone className="w-4 h-4 text-emerald-100" />
                  <span>SESLİ DİALOG</span>
                </button>
              )}
            </div>
            
            {canEditQuestion && onDeleteQuestion && question.id && (
              <button
                onClick={() => onDeleteQuestion(question.id!)}
                className="flex items-center justify-center p-3 bg-rose-100 text-rose-600 rounded-2xl hover:bg-rose-600 hover:text-white transition-all shadow-sm active:scale-90 ml-auto"
                title="Soruyu Sil"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

export default function TestPlayer({ questions, onClose, courseTitle, lessonTitle, testTitle, courseId, lessonId, testId, userProfile, hasAiAccess: propHasAiAccess, onQuestionAdded, onQuestionUpdated, onQuestionDeleted, isBranchExam = false }: TestPlayerProps) {
  const userId = userProfile?.uid;
  useSession(courseId, lessonId, `${testTitle || lessonTitle} (Test${testId ? ' - ' + testId : ''})`);
  const [isShrunk, setIsShrunk] = useState(false);
  const { theme, setThemeById, currentThemeId } = useTheme();
  const [activeTab, setActiveTab] = useState(0);
  const isSummary = useMemo(() => questions.some(q => q.isSummary), [questions]);

  const [showColorPicker, setShowColorPicker] = useState(false);

  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [showResult, setShowResult] = useState(false);
  const [showFab, setShowFab] = useState(false);
  const [showAllAnswers, setShowAllAnswers] = useState(false);
  const [viewMode, setViewMode] = useState<'paginated' | 'continuous'>(testId === 'all' ? 'continuous' : 'paginated');
  const [showWrongOnly, setShowWrongOnly] = useState(false);
  const lastScrollYRef = useRef(0);
  const [savedWrongQuestions, setSavedWrongQuestions] = useState<Question[]>([]);
  const [isDrawingMode, setIsDrawingMode] = useState(false);
  const [showKpssAtlas, setShowKpssAtlas] = useState(false);
  
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // Session Branch Exam States
  const [showSessionBranchModal, setShowSessionBranchModal] = useState(false);
  const [sessionBranchTitle, setSessionBranchTitle] = useState('');
  const [isSavingSessionBranch, setIsSavingSessionBranch] = useState(false);
  const [sessionBranchSuccessMsg, setSessionBranchSuccessMsg] = useState('');

  const startCreateBranchExamFromSession = () => {
    // Current incorrect questions inside this session
    const sessionWrongQuestions = questions.filter((q, idx) => {
      const answer = answers[idx];
      const isCurrentlyWrong = answer !== undefined && answer !== q.correctAnswer;
      const isSavedWrong = savedWrongQuestions.some(sq => sq.id === q.id);
      return isCurrentlyWrong || isSavedWrong;
    });

    if (sessionWrongQuestions.length === 0) {
      alert("Branş denemesi oluşturmak için en az bir yanlış sorunuz olması gerekmektedir.");
      return;
    }

    setSessionBranchTitle(`${lessonTitle || 'Ders'} - Yanlışlar Branş Denemesi`);
    setSessionBranchSuccessMsg('');
    setShowSessionBranchModal(true);
  };

  const handleSaveSessionBranchExam = async () => {
    const sessionWrongQuestions = questions.filter((q, idx) => {
      const answer = answers[idx];
      const isCurrentlyWrong = answer !== undefined && answer !== q.correctAnswer;
      const isSavedWrong = savedWrongQuestions.some(sq => sq.id === q.id);
      return isCurrentlyWrong || isSavedWrong;
    }).map((q) => {
      const originalIdx = questions.findIndex(mq => mq.id === q.id);
      const answer = answers[originalIdx];
      return {
        ...q,
        testId: null,
        userWrongAnswer: answer !== undefined ? answer : (q.userWrongAnswer ?? null)
      };
    });

    if (sessionWrongQuestions.length === 0 || !sessionBranchTitle.trim() || !auth.currentUser) return;
    setIsSavingSessionBranch(true);

    try {
      const testsRef = collection(db, 'courses', courseId, 'lessons', lessonId, 'tests');
      const newTestDoc = doc(testsRef);
      await setDoc(newTestDoc, {
        id: newTestDoc.id,
        courseId,
        lessonId,
        title: sessionBranchTitle.trim(),
        order: Math.floor(Math.random() * 1000) + 1000,
        createdBy: auth.currentUser.uid,
        isBranchExam: true,
        createdAt: new Date().toISOString(),
        questions: sessionWrongQuestions
      });

      setSessionBranchSuccessMsg(`Harika! Yanlış yaptığın sorulardan oluşan Branş Denemeniz başarıyla kaydedildi. Sınavdan çıktıktan sonra bu denemeyi hemen çözebilirsin!`);
      
      confetti({
        particleCount: 150,
        spread: 80,
        origin: { y: 0.6 }
      });
    } catch (err: any) {
      console.error("Create session branch exam error:", err);
      alert("Hata oluştu: " + err.message);
    } finally {
      setIsSavingSessionBranch(false);
    }
  };
  
  const [vocabConsent, setVocabConsentState] = useState<'accepted' | 'declined'>(() => {
    const saved = localStorage.getItem('vocab_consent');
    return saved === 'accepted' ? 'accepted' : 'declined';
  });

  const vocabConsentRef = useRef<'accepted'|'declined'>(vocabConsent);

  useEffect(() => {
    vocabConsentRef.current = vocabConsent;
  }, [vocabConsent]);

  const [vocabQueue, setVocabQueue] = useState<GlobalVocabulary[]>([]);
  const [isVocabMuted, setIsVocabMuted] = useState(() => localStorage.getItem('vocab_muted') === 'true');
  
  const [showAIContent, setShowAIContent] = useState(true);
  const virtuosoRef = useRef<any>(null);
  const [showLiveAudio, setShowLiveAudio] = useState(false);
  const [showSircaChat, setShowSircaChat] = useState(false);
  
  // Stable anonymous IDs for the input to prevent focus loss on re-render (Rule 9)
  const inputNames = useMemo(() => ({
    name: `S_${Math.random().toString(36).substring(7)}`,
    id: `I_${Math.random().toString(36).substring(7)}`
  }), [showSircaChat]);
  const [chatHistory, setChatHistory] = useState<{ id?: string, role: 'user' | 'model', text: string, modelId?: string | null, imageUrl?: string | null, imageUrls?: string[] | null, isVirtual?: boolean }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [currentChatQuestion, setCurrentChatQuestion] = useState<Question | null>(null);
  const [celebration, setCelebration] = useState<{ text: string, visible: boolean }>({ text: '', visible: false });
  const greetedQuestionsRef = useRef<Set<string>>(new Set());
  
  const [selectedModelId, setSelectedModelId] = useState(UPLOADER_MODELS[0].id);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom of chat
  const scrollToBottom = () => {
    if (chatMessagesEndRef.current) {
      chatMessagesEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
      // Extra safety for mobile browsers
      const container = chatMessagesEndRef.current.parentElement;
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
    }
  };

  const hasAiAccess = useMemo(() => propHasAiAccess !== undefined ? propHasAiAccess : (userProfile?.role === 'admin' || userProfile?.hasAiAccess === true), [propHasAiAccess, userProfile]);
  const hasLiveAudioAccess = useMemo(() => userProfile?.role === 'admin' || userProfile?.hasLiveAudioAccess === true, [userProfile]);

  // Virtual Greeting for AI Chat (Saves writes)
  const virtualGreetingMsg: ChatMessage | null = useMemo(() => {
    if (!currentChatQuestion || !hasAiAccess) return null;
    return {
      role: 'model',
      text: "Merhaba! Soruyu ve seçenekleri inceledim. Alanında uzman bir öğretmen olarak sana yardımcı olmaya hazırım. Neyi anlamadığını veya soruda neyin kafanı karıştırdığını bana sorabilirsin.",
      isVirtual: true
    };
  }, [currentChatQuestion?.id, hasAiAccess]);

  const displayChatHistory = useMemo(() => {
    if (chatHistory.length === 0 && virtualGreetingMsg) {
      return [virtualGreetingMsg];
    }
    return chatHistory;
  }, [chatHistory, virtualGreetingMsg]);

  useEffect(() => {
    if (showSircaChat) {
      setTimeout(scrollToBottom, 100);
    }
  }, [displayChatHistory, isChatLoading, showSircaChat]);
  
  // Clear error when switching models
  useEffect(() => {
    setLastErrorMessage(null);
  }, [selectedModelId]);

  const [showModelSelector, setShowModelSelector] = useState(false);
  const [lastErrorMessage, setLastErrorMessage] = useState<string | null>(null);
  const [lastUserMessage, setLastUserMessage] = useState<string | null>(null);
  const [lastUserImages, setLastUserImages] = useState<string[]>([]);
  
  const isOwner = currentChatQuestion?.createdBy === userProfile?.uid;
  const canEditQuestion = userProfile?.role === 'admin' || isOwner;

  const handleTransferToSolution = async (text: string) => {
    if (!currentChatQuestion || !canEditQuestion) return;
    
    try {
      const questionRef = doc(db, 'courses', currentChatQuestion.courseId || courseId, 'lessons', currentChatQuestion.lessonId || lessonId, 'questions', currentChatQuestion.id);
      await updateDoc(questionRef, {
        explanation: text
      });
      if (onQuestionUpdated) {
        onQuestionUpdated({ ...currentChatQuestion, explanation: text });
      }
      // Show local celebration
      setCelebration({ text: "Çözüm Güncellendi!", visible: true });
      setTimeout(() => setCelebration(prev => ({ ...prev, visible: false })), 2000);
    } catch (error) {
      console.error("Update solution error:", error);
      alert("Çözüm güncellenirken hata oluştu: " + (error as any).message);
    }
  };

  const handlePinResponse = async (text: string, modelId?: string | null) => {
    if (!currentChatQuestion || !canEditQuestion) return;
    try {
      await pinAIResponse(currentChatQuestion.courseId || courseId, currentChatQuestion.lessonId || lessonId, currentChatQuestion.id, text, modelId || undefined);
      if (onQuestionUpdated) {
        onQuestionUpdated({ ...currentChatQuestion, pinnedAIResponse: text });
      }
      setCelebration({ text: "Özel Açıklama İğnelendi!", visible: true });
      setTimeout(() => setCelebration(prev => ({ ...prev, visible: false })), 2000);
    } catch (error) {
      console.error("Pin error:", error);
    }
  };

  const [isAddingQuestion, setIsAddingQuestion] = useState(false);

  const handleAddAsQuestion = async (text: string, modelId?: string | null) => {
    if (!currentChatQuestion || !canEditQuestion || isAddingQuestion) return;
    try {
      setIsAddingQuestion(true);
      setCelebration({ text: "Soru oluşturuluyor, Lütfen Bekleyin...", visible: true });
      const extracted = await generateNewQuestionFromExplanation(text, modelId || "gemini-3-flash-preview");
      
      const baseOrder = currentChatQuestion.order || 0;
      const subOrders = questions.map(q => q.order || 0).filter(o => Math.floor(o) === Math.floor(baseOrder));
      const maxSubOrder = Math.max(...subOrders, baseOrder);
      const newOrder = maxSubOrder + 0.001;

      const newQuestion = {
        ...extracted,
        courseId: currentChatQuestion.courseId || courseId,
        lessonId: currentChatQuestion.lessonId || lessonId,
        testId: currentChatQuestion.testId || testId || null,
        order: newOrder,
        isAI: true,
        createdBy: userProfile?.uid || 'system',
      };

      const newDocRef = doc(collection(db, 'courses', currentChatQuestion.courseId || courseId, 'lessons', currentChatQuestion.lessonId || lessonId, 'questions'));
      const finalQuestion = { ...newQuestion, id: newDocRef.id };
      await setDoc(newDocRef, newQuestion);
      
      setCelebration({ text: "Yeni Soru Eklendi!", visible: true });
      if (onQuestionAdded) {
        onQuestionAdded(finalQuestion);
      }
      setTimeout(() => setCelebration(prev => ({ ...prev, visible: false })), 2000);
      setIsAddingQuestion(false);
    } catch (error) {
      console.error("Add question error:", error);
      alert("Soru çevrilirken veya kaydedilirken hata oluştu: " + (error as any).message);
      setIsAddingQuestion(false);
      setCelebration({ text: "", visible: false });
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!currentChatQuestion || !messageId) return;
    if (!confirm("Bu mesajı silmek istediğine emin misin?")) return;
    
    try {
      await deleteQuestionChatMessage(currentChatQuestion.courseId || courseId, currentChatQuestion.lessonId || lessonId, currentChatQuestion.id, messageId);
      setCelebration({ text: "Mesaj Silindi", visible: true });
      setTimeout(() => setCelebration(prev => ({ ...prev, visible: false })), 1500);
    } catch (error: any) {
      console.error("Delete message error:", error);
      const errorMsg = error?.message || "Bilinmeyen bir hata oluştu.";
      if (errorMsg.includes("permission-denied")) {
        alert("Bu mesajı silmek için yetkiniz bulunmuyor.");
      } else {
        alert(`Silme işlemi sırasında bir hata oluştu: ${errorMsg}`);
      }
    }
  };

  const tabsRef = useRef<HTMLDivElement>(null);
  const tabsScrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to active tab
  useEffect(() => {
    if (tabsScrollRef.current) {
      const activeBtn = tabsScrollRef.current.querySelector('[data-active="true"]');
      if (activeBtn) {
        activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }, [activeTab]);
  const headerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentUserId = userProfile?.uid || auth.currentUser?.uid;

  // Load chat history when question changes (Optimized: Single document for entire history)
  useEffect(() => {
    let unsubscribe: any;

    const setupChatSync = async () => {
      if (!currentUserId || !currentChatQuestion || !showSircaChat || isQuotaExceeded) {
        setChatHistory([]);
        return;
      }

      setIsChatLoading(true);
      try {
        const chatDocRef = doc(db, 'courses', currentChatQuestion.courseId || courseId, 'lessons', currentChatQuestion.lessonId || lessonId, 'questions', currentChatQuestion.id, 'user_chats', currentUserId);
        
        // Use real-time sync on the SINGLE document for multi-device support with 1 read cost
        unsubscribe = onSnapshot(chatDocRef, (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data.messages && Array.isArray(data.messages)) {
              setChatHistory(data.messages);
            }
          } else {
            setChatHistory([]);
          }
          setIsChatLoading(false);
        }, (error) => {
          handleFirestoreError(error, OperationType.GET, `user_chats/${currentUserId}`);
          setIsChatLoading(false);
        });

      } catch (error) {
        console.error("Chat sync setup error:", error);
        setIsChatLoading(false);
      }
    };

    setupChatSync();
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [currentUserId, currentChatQuestion?.id, showSircaChat]);

  // Use local refs for scroll logic to avoid state-triggering re-renders of the whole list
  const showHeaderRef = useRef(true);
  const isHeaderShrunkRef = useRef(false);

  const updateHeaderElements = useCallback(() => {
    if (!headerRef.current) return;
    
    const h = headerRef.current;
    
    // Brand Bar
    const brandBar = h.querySelector('.brand-bar') as HTMLElement;
    const navBar = h.querySelector('.nav-bar') as HTMLElement;
    const commandsBar = h.querySelector('.commands-bar') as HTMLElement;
    
    // Use transition for smoother feel
    h.style.transition = 'transform 0.5s cubic-bezier(0.16, 1, 0.3, 1)';

    if (!showHeaderRef.current) {
      h.style.transform = 'translateY(-100%)';
    } else {
      h.style.transform = 'translateY(0)';
    }

    if (brandBar) {
      brandBar.style.transition = 'all 0.5s cubic-bezier(0.16, 1, 0.3, 1)';
      if (isHeaderShrunkRef.current) {
        brandBar.classList.add('h-0', 'opacity-0', 'pointer-events-none', 'py-0');
        brandBar.classList.remove('h-16', 'md:h-24', 'py-3', 'md:py-4');
      } else {
        brandBar.classList.remove('h-0', 'opacity-0', 'pointer-events-none', 'py-0');
        brandBar.classList.add('py-3', 'md:py-4', 'h-16', 'md:h-24');
      }
    }

    if (navBar) {
      navBar.style.transition = 'all 0.5s cubic-bezier(0.16, 1, 0.3, 1)';
      if (isHeaderShrunkRef.current) {
        navBar.classList.add('h-10', 'md:h-12');
        navBar.classList.remove('h-12', 'md:h-16');
      } else {
        navBar.classList.remove('h-10', 'md:h-12');
        navBar.classList.add('h-12', 'md:h-16');
      }
    }

    if (commandsBar) {
      commandsBar.style.transition = 'all 0.5s cubic-bezier(0.16, 1, 0.3, 1)';
      if (isHeaderShrunkRef.current) {
        commandsBar.classList.add('py-1', 'px-2');
        commandsBar.classList.remove('py-1.5', 'px-4');
      } else {
        commandsBar.classList.remove('py-1', 'px-2');
        commandsBar.classList.add('py-1.5', 'px-4');
      }
    }
  }, []);

  useEffect(() => {
    // Initial sync of header styles
    updateHeaderElements();

    // Start global vocabulary sync for cards
    startGlobalVocabSync();
    
    // Scroll to top when test player opens to encourage browser to hide address bar
    window.scrollTo(0, 0);
    
    // Hide main app navbar by adding a class to body
    document.body.classList.add('test-active');
    
    return () => {
      document.body.classList.remove('test-active');
    };
  }, []);

  useEffect(() => {
    const loadState = async () => {
      if (!userId || isQuotaExceeded) return;
      // Clear current answers before loading new ones to prevent cross-test state pollution
      setAnswers({});
      const savedAnswers = await getTestState(lessonId, testId);
      if (savedAnswers) {
        setAnswers(savedAnswers);
      }
    };
    loadState();
  }, [lessonId, testId, userId]);

  useEffect(() => {
    if (!currentUserId || isQuotaExceeded) return;
    const stateId = testId ? `${lessonId}_${testId}` : lessonId;
    const compositeId = `${currentUserId}_${stateId}`;

    const fetchSavedWrongQuestions = async () => {
      if (isQuotaExceeded) return;
      
      // Use short 30min cache for and wrong questions to avoid constant listing
      const cacheKey = `wrong_q_cache_${compositeId}`;
      const cacheTimeKey = `wrong_q_cache_time_${compositeId}`;
      const cachedData = localStorage.getItem(cacheKey);
      const cachedTime = localStorage.getItem(cacheTimeKey);

      if (cachedData && cachedTime && (Date.now() - parseInt(cachedTime) < 30 * 60 * 1000)) {
        setSavedWrongQuestions(JSON.parse(cachedData));
        return;
      }

      try {
        const q = query(collection(db, 'user_wrong_answers', compositeId, 'questions'), orderBy('savedAt', 'desc'), limit(100));
        const snapshot = await getDocs(q);
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question));
        setSavedWrongQuestions(data);
        localStorage.setItem(cacheKey, JSON.stringify(data));
        localStorage.setItem(cacheTimeKey, Date.now().toString());
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `user_wrong_answers/${compositeId}/questions`);
      }
    };

    fetchSavedWrongQuestions();
  }, [currentUserId, lessonId, testId]);

  const cleanText = (text: string) => formatExamText(text);

  // Redundant helper wrappers removed. Centralized textUtils are now used as per Rule 6.
  const questionsPerTab = 10;
  const totalTabs = Math.ceil(questions.length / questionsPerTab);
  const tabs = Array.from({ length: totalTabs }, (_, i) => ({
    id: i,
    label: `${i * questionsPerTab + 1}-${Math.min((i + 1) * questionsPerTab, questions.length)}`
  }));

  // --- AI PODCAST INTEGRATION (SırçaLM Style) ---
  const [activePodcast, setActivePodcast] = useState<any | null>(null);
  const [activePodcastId, setActivePodcastId] = useState<string | null>(null); // 'chapter' or questionId
  const [activePodcastType, setActivePodcastType] = useState<'question' | 'chapter' | null>(null);
  const [isPodcastPlaying, setIsPodcastPlaying] = useState(false);
  const [podcastTurnIndex, setPodcastTurnIndex] = useState(-1);
  const [isPodcastGenerating, setIsPodcastGenerating] = useState(false);
  const [podcastPlaybackSpeed, setPodcastPlaybackSpeed] = useState(1);
  const [podcastVoiceMode, setPodcastVoiceMode] = useState<'system' | 'ai'>('ai');
  const [isPodcastFetchingAiVoice, setIsPodcastFetchingAiVoice] = useState(false);
  const [chapterPodcastExists, setChapterPodcastExists] = useState(false);

  useEffect(() => {
    const checkChapterPodcast = async () => {
      const chapterKey = "chapter_" + (courseId || "default") + "_" + (lessonId || "default") + "_" + (testId || "test") + "_" + activeTab;
      try {
        const docRef = doc(db, 'generated_podcasts', chapterKey);
        const docSnap = await getDoc(docRef);
        setChapterPodcastExists(docSnap.exists());
      } catch (err) {
        console.warn("Failed checking chapter podcast existence", err);
      }
    };
    
    checkChapterPodcast();
  }, [activeTab, courseId, lessonId, testId]);

  // Synchronous play references
  const podcastAudioRef = useRef<HTMLAudioElement | null>(null);
  const isPodcastPlayingRef = useRef<boolean>(false);
  const podcastTurnIndexRef = useRef<number>(-1);
  const podcastAudioCacheRef = useRef<Record<string, string>>({});

  useEffect(() => {
    return () => {
      window.speechSynthesis.cancel();
      if (podcastAudioRef.current) {
        podcastAudioRef.current.pause();
      }
    };
  }, []);

  const stopPodcastAudio = useCallback(() => {
    setIsPodcastPlaying(false);
    isPodcastPlayingRef.current = false;
    window.speechSynthesis.cancel();
    if (podcastAudioRef.current) {
      podcastAudioRef.current.pause();
      podcastAudioRef.current = null;
    }
    setIsPodcastFetchingAiVoice(false);
  }, []);

  const playPodcastSystemTTS = useCallback((turn: any, index: number, currentPodcast: any) => {
    const spokenText = prepareTextForSpeech(turn.text);
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = 'tr-TR';

    const trVoices = window.speechSynthesis.getVoices().filter(v => v.lang.startsWith('tr-') || v.lang === 'tr');

    if (turn.speakerId === 'A') {
      // Deniz
      const femaleVoice = trVoices.find(v => v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('yelda') || v.name.toLowerCase().includes('seda'));
      if (femaleVoice) utterance.voice = femaleVoice;
      else if (trVoices.length > 0) utterance.voice = trVoices[0];
      utterance.pitch = 1.15;
      utterance.rate = podcastPlaybackSpeed * 0.95;
    } else {
      // Mert Hoca
      const maleVoice = trVoices.find(v => v.name.toLowerCase().includes('male') || v.name.toLowerCase().includes('tolga') || v.name.toLowerCase().includes('cem'));
      if (maleVoice) utterance.voice = maleVoice;
      else if (trVoices.length > 1) utterance.voice = trVoices[1];
      else if (trVoices.length > 0) utterance.voice = trVoices[0];
      utterance.pitch = 0.92;
      utterance.rate = podcastPlaybackSpeed * 1.05;
    }

    utterance.onend = () => {
      if (isPodcastPlayingRef.current && podcastTurnIndexRef.current === index) {
        const nextIdx = index + 1;
        if (nextIdx < currentPodcast.dialogue.length) {
          playPodcastTurn(nextIdx, currentPodcast);
        } else {
          setIsPodcastPlaying(false);
          isPodcastPlayingRef.current = false;
          setPodcastTurnIndex(-1);
        }
      }
    };

    utterance.onerror = () => {
      if (isPodcastPlayingRef.current && podcastTurnIndexRef.current === index) {
        const nextIdx = index + 1;
        if (nextIdx < currentPodcast.dialogue.length) {
          playPodcastTurn(nextIdx, currentPodcast);
        } else {
          setIsPodcastPlaying(false);
          isPodcastPlayingRef.current = false;
          setPodcastTurnIndex(-1);
        }
      }
    };

    window.speechSynthesis.speak(utterance);
  }, [podcastPlaybackSpeed]);

  const playPodcastTurn = useCallback(async (index: number, currentPodcast: any) => {
    if (!currentPodcast || index < 0 || index >= currentPodcast.dialogue.length) {
      setIsPodcastPlaying(false);
      isPodcastPlayingRef.current = false;
      return;
    }

    window.speechSynthesis.cancel();
    if (podcastAudioRef.current) {
      podcastAudioRef.current.pause();
      podcastAudioRef.current = null;
    }

    setPodcastTurnIndex(index);
    podcastTurnIndexRef.current = index;

    const turn = currentPodcast.dialogue[index];

    if (podcastVoiceMode === 'ai') {
      setIsPodcastFetchingAiVoice(true);
      const cacheKey = `${activePodcastId || 'chapter'}_${index}`;
      let audioUrl = podcastAudioCacheRef.current[cacheKey];

      try {
        if (!audioUrl) {
          const voiceName = (turn.speakerId === 'A') ? 'Kore' : 'Puck';
          const base64Audio = await generateSpeech(turn.text, voiceName);
          audioUrl = pcmToWavBlobUrl(base64Audio);
          podcastAudioCacheRef.current[cacheKey] = audioUrl;
        }

        setIsPodcastFetchingAiVoice(false);

        if (podcastTurnIndexRef.current !== index || !isPodcastPlayingRef.current) {
          return;
        }

        const audio = new Audio(audioUrl);
        podcastAudioRef.current = audio;
        audio.playbackRate = podcastPlaybackSpeed;

        audio.onended = () => {
          if (isPodcastPlayingRef.current && podcastTurnIndexRef.current === index) {
            const nextIdx = index + 1;
            if (nextIdx < currentPodcast.dialogue.length) {
              playPodcastTurn(nextIdx, currentPodcast);
            } else {
              setIsPodcastPlaying(false);
              isPodcastPlayingRef.current = false;
              setPodcastTurnIndex(-1);
            }
          }
        };

        audio.onerror = (e) => {
          console.error("AI audio play error, fallback to TTS:", e);
          setIsPodcastFetchingAiVoice(false);
          playPodcastSystemTTS(turn, index, currentPodcast);
        };

        await audio.play();

      } catch (err: any) {
        console.error("AI speech synthesis failed, fallback to TTS:", err);
        setIsPodcastFetchingAiVoice(false);
        playPodcastSystemTTS(turn, index, currentPodcast);
      }
    } else {
      playPodcastSystemTTS(turn, index, currentPodcast);
    }
  }, [podcastVoiceMode, podcastPlaybackSpeed, activePodcastId, playPodcastSystemTTS]);

  const handlePlayQuestionPodcast = useCallback(async (question: Question) => {
    stopPodcastAudio();

    if (activePodcastId === question.id && activePodcast) {
      setIsPodcastPlaying(true);
      isPodcastPlayingRef.current = true;
      playPodcastTurn(podcastTurnIndex >= 0 ? podcastTurnIndex : 0, activePodcast);
      return;
    }

    const podcastKey = "question_" + (question.id || "temp_" + question.text.slice(0, 30).replace(/[^a-zA-Z0-9]/g, "_"));

    setIsPodcastGenerating(true);
    setActivePodcastId(question.id || 'unknown');
    setActivePodcastType('question');
    setPodcastTurnIndex(-1);

    try {
      // 1. Try to fetch from Firestore first
      const docRef = doc(db, 'generated_podcasts', podcastKey);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const storedPodcast = docSnap.data();
        setActivePodcast(storedPodcast);
        setIsPodcastGenerating(false);
        setIsPodcastPlaying(true);
        isPodcastPlayingRef.current = true;
        setTimeout(() => {
          playPodcastTurn(0, storedPodcast);
        }, 120);
        return;
      }

      // 2. If it does not exist, check if user is admin
      const isAdmin = userProfile?.role === 'admin';
      if (!isAdmin) {
        setIsPodcastGenerating(false);
        setActivePodcastId(null);
        setActivePodcastType(null);
        alert("Bu soruya ait podcast henüz hazırlanmamış. Sadece yöneticiler yeni analiz podcasti üretebilir. Lütfen yöneticinizin oluşturmasını bekleyin.");
        return;
      }

      // 3. User is admin, generate it
      const qIndexInQuestions = questions.findIndex(q => q.id === question.id);
      const questionNumber = qIndexInQuestions !== -1 ? qIndexInQuestions + 1 : 1;

      const qTextClean = question.text.replace(/^\s*(?:(?:SORU|Soru|Question|S\.)\s*\d+\s*[:.-]*|\d+\s*[:.-]+\s*(?:SORU|Soru|Question|S\.)?|(?:SORU|Soru|Question)\s+)\s*/i, '');
      const qOpts = question.options || [];
      const qExpl = question.explanation || "Bu soru ve getirdiği çeldiriciler dikkatlice incelenmeli, analiz edilmelidir.";

      const response = await generateQuestionPodcastScript(qTextClean, qOpts, qExpl, questionNumber, selectedModelId);
      
      // 4. Save to Firestore
      await setDoc(docRef, response);

      setActivePodcast(response);
      setIsPodcastGenerating(false);

      setIsPodcastPlaying(true);
      isPodcastPlayingRef.current = true;
      playPodcastTurn(0, response);
    } catch (e: any) {
      console.error(e);
      alert("Soru podcasti oluşturulamadı: " + e.message);
      setIsPodcastGenerating(false);
      setActivePodcastId(null);
      setActivePodcastType(null);
    }
  }, [activePodcastId, activePodcast, podcastTurnIndex, playPodcastTurn, stopPodcastAudio, userProfile, selectedModelId]);

  const handlePlayChapterPodcast = useCallback(async () => {
    stopPodcastAudio();

    const chapterQuestions = questions.slice(activeTab * questionsPerTab, (activeTab + 1) * questionsPerTab);
    const chapterKey = "chapter_" + (courseId || "default") + "_" + (lessonId || "default") + "_" + (testId || "test") + "_" + activeTab;

    if (activePodcastId === chapterKey && activePodcast) {
      setIsPodcastPlaying(true);
      isPodcastPlayingRef.current = true;
      playPodcastTurn(podcastTurnIndex >= 0 ? podcastTurnIndex : 0, activePodcast);
      return;
    }

    setIsPodcastGenerating(true);
    setActivePodcastId(chapterKey);
    setActivePodcastType('chapter');
    setPodcastTurnIndex(-1);

    try {
      // 1. Try to fetch from Firestore first
      const docRef = doc(db, 'generated_podcasts', chapterKey);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const storedPodcast = docSnap.data();
        setChapterPodcastExists(true);
        setActivePodcast(storedPodcast);
        setIsPodcastGenerating(false);
        setIsPodcastPlaying(true);
        isPodcastPlayingRef.current = true;
        setTimeout(() => {
          playPodcastTurn(0, storedPodcast);
        }, 120);
        return;
      }

      // 2. If it does not exist, check if user is admin
      const isAdmin = userProfile?.role === 'admin';
      if (!isAdmin) {
        setIsPodcastGenerating(false);
        setActivePodcastId(null);
        setActivePodcastType(null);
        alert("Bu bölüme ait toplu podcast henüz hazırlanmamış. Sadece yöneticiler yeni analiz podcasti üretebilir. Lütfen yöneticinizin oluşturmasını bekleyin.");
        return;
      }

      // 3. User is admin, generate it
      const questionsList = chapterQuestions.map(q => ({
        text: q.text.replace(/^\s*(?:(?:SORU|Soru|Question|S\.)\s*\d+\s*[:.-]*|\d+\s*[:.-]+\s*(?:SORU|Soru|Question|S\.)?|(?:SORU|Soru|Question)\s+)\s*/i, ''),
        options: q.options || [],
        explanation: q.explanation || "Konunun tam anlaşılması gerekiyor."
      }));

      const chapterName = `${courseTitle} - ${lessonTitle} - Bölüm ${activeTab + 1}`;
      const response = await generateChapterPodcastScript(questionsList, chapterName, selectedModelId);
      
      // 4. Save to Firestore
      await setDoc(docRef, response);
      setChapterPodcastExists(true);

      setActivePodcast(response);
      setIsPodcastGenerating(false);

      setIsPodcastPlaying(true);
      isPodcastPlayingRef.current = true;
      playPodcastTurn(0, response);
    } catch (e: any) {
      console.error(e);
      alert("Toplu bölüm podcasti oluşturulamadı: " + e.message);
      setIsPodcastGenerating(false);
      setActivePodcastId(null);
      setActivePodcastType(null);
    }
  }, [questions, activeTab, questionsPerTab, activePodcastId, activePodcast, podcastTurnIndex, playPodcastTurn, stopPodcastAudio, courseTitle, lessonTitle, courseId, lessonId, testId, userProfile, selectedModelId]);

  // Create a fast lookup for global indices
  const questionToIndexMap = useMemo(() => {
    const map = new Map();
    questions.forEach((q, i) => {
      if (q.id) map.set(q.id, i);
    });
    return map;
  }, [questions]);

  const currentQuestions = viewMode === 'continuous' 
    ? questions 
    : questions.slice(activeTab * questionsPerTab, (activeTab + 1) * questionsPerTab);

  const filteredQuestions = useMemo(() => {
    // Start with all questions or current group
    const baseQuestions = (viewMode === 'continuous' || showWrongOnly) ? questions : currentQuestions;
    
    if (showWrongOnly) {
      return baseQuestions.filter((q) => {
        // Find index in main questions array for correct answer check
        const idx = questions.findIndex(mq => mq.id === q.id);
        const isCurrentWrong = answers[idx] !== undefined && answers[idx] !== q.correctAnswer;
        const isPreviouslySaved = savedWrongQuestions.some(sq => sq.id === q.id);
        return isCurrentWrong || isPreviouslySaved;
      });
    }
    return baseQuestions;
  }, [showWrongOnly, questions, answers, savedWrongQuestions, currentQuestions, viewMode]);

  const calculateScore = useCallback(() => {
    let correct = 0;
    Object.entries(answers).forEach(([idx, answer]) => {
      const qIdx = parseInt(idx);
      if (questions[qIdx] && answer === questions[qIdx].correctAnswer) {
        correct++;
      }
    });
    return correct;
  }, [answers, questions]);

  const handleFinish = useCallback(async () => {
    const scoreCount = calculateScore();
    
    // Save everything at once to protect quota
    try {
      // 1. Save Test Result
      await saveTestResult(courseId, courseTitle, lessonId, lessonTitle, questions.length, scoreCount, testId, testTitle);

      // 2. Save Current Progress (Test State)
      await saveTestState(lessonId, answers, testId, true);

      // 3. Save Wrong Answers
      const wrongAnswersToSave = questions.map((q, idx) => {
        const answer = answers[idx];
        if (q && answer !== undefined && answer !== q.correctAnswer) {
          return {
            ...q,
            userWrongAnswer: answer
          };
        }
        return null;
      }).filter((q): q is any => q !== null);

      if (wrongAnswersToSave.length > 0) {
        await saveWrongAnswers(courseId, lessonId, lessonTitle, wrongAnswersToSave, testId);
      }

      // Force synchronous flush to ensure data is saved when test is finished
      await writeBuffer.flush();

      setShowResult(true);
    } catch (error) {
      console.error("Finish Test Error:", error);
      handleFirestoreError(error, OperationType.WRITE, 'finish_test');
    }
  }, [calculateScore, courseId, courseTitle, lessonId, lessonTitle, questions, answers, testId, testTitle]);

  const handleClose = useCallback(async () => {
    // Silent progress save when closing, so user doesn't lose progress
    // But since it's just one write, it respects the quota concern
    if (Object.keys(answers).length > 0) {
      try {
        await saveTestState(lessonId, answers, testId, true);
      } catch (e) {
        console.warn("Progress save failed on exit:", e);
      }
    }
    // Flush buffered writes on exit
    writeBuffer.flush().catch(() => {});
    onClose();
  }, [answers, lessonId, testId, onClose]);

  // Removed debounced save state to protect quota as per user request
  // We will now save only when the test is finished or when explicitly requested.
  // wrongAnswersBufferRef and wrongAnswersTimeoutRef also removed.

  const onSelectOption = useCallback(async (globalIdx: number, optionIdx: number) => {
    if (answers[globalIdx] !== undefined || showAllAnswers) return;
    
    const question = questions[globalIdx];
    const isCorrect = optionIdx === question.correctAnswer;
    const newAnswers = { ...answers, [globalIdx]: optionIdx };
    setAnswers(newAnswers);
    
    // Save to localStorage immediately
    if (lessonId) {
      saveTestState(lessonId, newAnswers, testId);
    }

    if (isCorrect) {
      const teamId = currentThemeId;
      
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

      // Show vocab cards based on consent
      if (vocabConsentRef.current === 'accepted') {
        // Show 1 vocab card immediately
        const vocabs = getRandomVocab(1, courseId, lessonId);
        if (vocabs.length > 0) setVocabQueue(prev => [...prev, ...vocabs]);
      }
    } else {
      // Show vocab cards based on consent
      if (vocabConsentRef.current === 'accepted') {
        // Show 2 vocab cards for wrong answer immediately
        const vocabs = getRandomVocab(2, courseId, lessonId);
        if (vocabs.length > 0) setVocabQueue(prev => [...prev, ...vocabs]);
      }
    }
    
    // PROGRESS SAVING REMOVED FROM HERE - Now in handleFinish
  }, [answers, showAllAnswers, questions, currentThemeId]);

  const onResetAnswer = useCallback(async (globalIdx: number) => {
    setAnswers(prev => {
      const newAnswers = { ...prev };
      delete newAnswers[globalIdx];
      return newAnswers;
    });
  }, []);


  const onAskSirca = useCallback(async (question: Question) => {
    setCurrentChatQuestion(question);
    setShowSircaChat(true);
    
    if (!hasAiAccess) {
      setChatHistory([
        { role: 'model', text: `**BEN SENİN İÇİN ŞUNLARI YAPABİLİRİM:**\n\nSORULARIN ÇÖZÜMÜ VE SPESİFİK SORULAR İÇİN YÖNETİCİ İLE İLETİŞİME GEÇİNİZ.` },
        { role: 'model', text: `SOHBET BALONU İÇİNDE YÜKLEYECEĞİN PDF, WORD, LINK, GÖRSEL, METİNE GÖRE BİREBER SORULAR VE CEVAP ÜRETİRİM. BUNLARI KENDİ ÖZEL DOSYANA YÜKLER SIRÇA AKADEMİ'DE ETKİLEŞİMLİ TEST ÜRETİR ÇALIŞABİLİR VE SONRA YİNE KENDİ YAPAY ZEKANI DA ORADA KULLANABİLİRSİN.` }
      ]);
      return;
    }

    // Optimization: Don't fetch/write until user actually sees history
    // and don't write greeting to DB automatically to save writes.
  }, [hasAiAccess]);

  const memoizedCleanText = useCallback((text: string) => cleanText(text), []);
  const memoizedCleanOptionText = useCallback((text: string) => cleanOptionText(text), []);

  const Header = useMemo(() => () => {
    const chapterKey = "chapter_" + (courseId || "default") + "_" + (lessonId || "default") + "_" + (testId || "test") + "_" + activeTab;
    const isThisPlaying = activePodcastId === chapterKey && isPodcastPlaying;
    const isAdmin = userProfile?.role === 'admin';
    
    return (
      <div className="w-full max-w-4xl mx-auto px-4 pt-4 mb-4">
        <div className="bg-gradient-to-r from-indigo-900 via-purple-900 to-indigo-950 border border-indigo-800/40 rounded-[2.5rem] p-6 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4 text-white relative overflow-hidden">
          {/* Sparkles / Ambient glows */}
          <div className="absolute top-0 right-0 p-4 opacity-[0.05] scale-[2.5] rotate-12 pointer-events-none text-purple-400">
            <Sparkles className="w-16 h-16 animate-pulse" />
          </div>
          
          <div className="flex items-center gap-4 text-left">
            <div className={`w-14 h-14 rounded-2xl ${isThisPlaying ? 'bg-purple-600 animate-spin-slow' : 'bg-indigo-950'} border border-indigo-700/50 flex items-center justify-center text-indigo-300 shrink-0 shadow-lg`}>
              <Volume2 className={isThisPlaying ? "animate-pulse" : ""} size={24} />
            </div>
            <div>
              <h3 className="font-black text-base tracking-tight flex items-center gap-2">
                <span>🎧 {isSummary ? 'Konu Anlatımı Yapay Zeka Podcasti' : `Bölüm ${activeTab + 1} Yapay Zeka Podcasti`}</span>
                <span className="text-[10px] bg-purple-950 border border-purple-800/60 text-purple-300 px-2.5 py-0.5 rounded-full font-bold">SırçaLM</span>
                {chapterPodcastExists && (
                  <span className="text-[9px] bg-emerald-950 border border-emerald-800/60 text-emerald-400 px-2.5 py-0.5 rounded-full font-black uppercase">HAZIR</span>
                )}
              </h3>
              <p className="text-xs text-indigo-200/85 mt-1 leading-relaxed max-w-xl">
                {isSummary 
                  ? 'Konu anlatımındaki tüm maddeleri, sınavda çıkacak kritik noktaları ve hafıza kodlarını sesli bir radyo programına dönüştürün! Deniz ve Mert Hoca tüm püf noktalarını ve sınav sırlarını seslendirir.'
                  : `Bölüm ${activeTab + 1} içindeki tüm soruları sesli bir tartışma programına dönüştürün! Deniz ve Mert Hoca tüm çeldiricileri ve doğru şıkkı, bir öğrenciye açıklar gibi konunun tam püf noktalarıyla seslendirir.`}
              </p>
              {userProfile?.role === 'admin' && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-extrabold text-indigo-300 uppercase tracking-wider">Yönetici Model Entegrasyonu:</span>
                  <select
                    value={selectedModelId}
                    onChange={(e) => setSelectedModelId(e.target.value)}
                    className="bg-indigo-950/80 border border-indigo-700/60 text-indigo-200 rounded-lg px-2.5 py-1 text-[10px] font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                  >
                    {UPLOADER_MODELS.map(model => (
                      <option key={model.id} value={model.id} className="bg-indigo-950 text-indigo-100">
                        {model.name} — {model.desc}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
          
          <button
            onClick={handlePlayChapterPodcast}
            disabled={(isPodcastGenerating && activePodcastId === chapterKey) || (!isAdmin && !chapterPodcastExists)}
            className={`w-full sm:w-auto px-6 py-3.5 rounded-full font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 border-2 transition-all shadow-lg select-none active:scale-95 shrink-0 ${
              isThisPlaying 
                ? 'bg-purple-600 border-purple-400 text-white shadow-purple-500/20 scale-103' 
                : chapterPodcastExists
                ? 'bg-gradient-to-r from-emerald-500 via-teal-600 to-indigo-600 border-none text-white hover:brightness-110 active:scale-95'
                : (!isAdmin && !chapterPodcastExists)
                ? 'bg-neutral-800/80 border-neutral-700/50 text-neutral-500 cursor-not-allowed opacity-50 shadow-none'
                : 'bg-white border-white text-indigo-950 hover:bg-neutral-100 active:bg-neutral-200'
            }`}
          >
            {isPodcastGenerating && activePodcastId === chapterKey ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-purple-900" />
                <span>Podcast Üretiliyor...</span>
              </>
            ) : isThisPlaying ? (
              <>
                <Square className="w-4 h-4 fill-current animate-pulse" />
                <span>Durdur</span>
              </>
            ) : chapterPodcastExists ? (
              <>
                <Volume2 className="w-4 h-4 text-emerald-200 animate-pulse" />
                <span>{isSummary ? 'Konu Podcasti Oynat' : 'Bölüm Podcasti Oynat'}</span>
              </>
            ) : (!isAdmin && !chapterPodcastExists) ? (
              <>
                <VolumeX className="w-4 h-4 text-neutral-500" />
                <span>Podcast Hazırlanmadı</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>{isSummary ? 'Konu Podcasti Başlat' : 'Bölüm Podcasti Başlat'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }, [viewMode, activeTab, activePodcastId, isPodcastPlaying, isPodcastGenerating, courseTitle, lessonTitle, questions, handlePlayChapterPodcast, selectedModelId, setSelectedModelId, userProfile, courseId, lessonId, testId, chapterPodcastExists]);

  const toggleFullScreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.warn(`Error attempting to enable full-screen mode: ${err.message}`);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
  }, []);

  useEffect(() => {
    // Initial scroll attempts
    window.scrollTo(0, 0);

    // Hide scrollbars on body when in test mode for cleaner look
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehaviorY = 'contain';
    document.documentElement.style.overscrollBehaviorY = 'contain';
    (window as any).isSircaTestPlayerActive = true;

    return () => {
      document.body.style.overflow = '';
      document.body.style.overscrollBehaviorY = '';
      document.documentElement.style.overscrollBehaviorY = '';
      (window as any).isSircaTestPlayerActive = false;
    };
  }, []);

  const scrollToTabs = useCallback(() => {
    if (virtuosoRef.current) {
      virtuosoRef.current.scrollToIndex({
        index: 0,
        align: 'start',
        behavior: 'smooth'
      });
    } else if (containerRef.current) {
      containerRef.current.scrollTo({
        top: 0,
        behavior: 'smooth'
      });
    }
  }, []);

  const Footer = useMemo(() => () => (
    <div className="flex flex-col items-center space-y-6 pb-32 pt-8">
      {viewMode === 'paginated' && !showWrongOnly && (
        <div className="flex justify-center space-x-4 mb-4">
          <button 
            onClick={() => { setActiveTab(prev => Math.max(0, prev - 1)); scrollToTabs(); }}
            disabled={activeTab === 0}
            className="px-8 py-4 bg-white border border-neutral-200 rounded-2xl font-bold disabled:opacity-30 hover:bg-neutral-50 transition-all duration-75 active:scale-95"
          >
            {isSummary ? 'Önceki Bilgi' : 'Önceki Bölüm'}
          </button>
          {activeTab < totalTabs - 1 ? (
            <button 
              onClick={() => { setActiveTab(prev => prev + 1); scrollToTabs(); }}
              className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-bold hover:shadow-lg hover:bg-indigo-700 transition-all duration-75 active:scale-95 flex items-center space-x-2"
            >
              <span>{isSummary ? 'Öğrendim, Sonraki Bilgi' : 'Sonraki Bölüm'}</span>
              <ChevronRight className="w-5 h-5 text-indigo-100" />
            </button>
          ) : (
            <button 
              onClick={isSummary ? handleClose : handleFinish}
              className={`px-8 py-4 ${isSummary ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110' : 'bg-green-600 hover:bg-green-700'} text-white rounded-2xl font-bold hover:shadow-lg transition-all duration-75 active:scale-95 flex items-center space-x-2`}
            >
              <span>{isSummary ? 'Konu Anlatımını Tamamla!' : 'Testi Bitir'}</span>
            </button>
          )}
        </div>
      )}

      {!isSummary && (
        <button 
          onClick={handleFinish}
          className="px-12 py-5 bg-green-600 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:shadow-2xl hover:shadow-green-500/30 transition-all duration-75 active:scale-95"
        >
          {viewMode === 'continuous' ? 'Tüm Testi Bitir ve Sonuçları Gör' : 'Testi Bitir ve Sonuçları Gör'}
        </button>
      )}

      {isSummary && (
        <button 
          onClick={handleClose}
          className="px-12 py-5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:brightness-110 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:shadow-indigo-500/20 hover:shadow-2xl transition-all duration-75 active:scale-95 flex items-center space-x-2"
        >
          <CheckCircle className="w-5 h-5 text-indigo-100 animate-pulse" />
          <span>Konu Özeti Çalışmasını Bitir & Çık</span>
        </button>
      )}

      <button 
        onClick={handleClose}
        className="text-neutral-400 hover:text-neutral-900 font-bold text-sm transition-colors duration-75 active:scale-95 uppercase tracking-tighter"
      >
        {isSummary ? 'Çalışmayı Kapat ve Listeye Dön' : 'Testten Çık ve Listeye Dön'}
      </button>
    </div>
  ), [viewMode, showWrongOnly, activeTab, totalTabs, handleFinish, handleClose, isSummary]);

  const handleDeleteQuestionFromTest = async (questionId: string) => {
    if (!canEditQuestion) return;
    if (!confirm("Bu soruyu silmek istediğine emin misin? (Özellikle AI ile üretilmiş bir soruysa tamamen silinir)")) return;
    try {
      await deleteDoc(doc(db, 'courses', courseId, 'lessons', lessonId, 'questions', questionId));
      if (onQuestionDeleted) onQuestionDeleted(questionId);
      setCelebration({ text: "Soru Seçili Testten Silindi!", visible: true });
      setTimeout(() => setCelebration(prev => ({...prev, visible: false})), 2000);
    } catch (e: any) {
      alert("Silinirken hata oluştu: " + e.message);
    }
  };

  const ItemContent = useCallback((index: number, question: Question) => {
    const globalIdx = viewMode === 'continuous' || showWrongOnly 
      ? question.id ? questionToIndexMap.get(question.id) ?? index : index
      : activeTab * questionsPerTab + index;
    
    const userAnswer = answers[globalIdx];
    const isAnswered = userAnswer !== undefined;

    return (
      <div key={question.id || `q-${globalIdx}`} className="w-full max-w-4xl mx-auto px-0 md:px-4 mb-4 md:mb-6">
        <QuestionCard 
          question={question}
          globalIdx={globalIdx}
          userAnswer={userAnswer}
          isAnswered={isAnswered}
          showAllAnswers={showResult || showAllAnswers}
          theme={theme}
          onSelectOption={onSelectOption}
          onResetAnswer={onResetAnswer}
          onAskSirca={onAskSirca}
          onLiveSession={(q) => {
            setCurrentChatQuestion(q);
            setShowLiveAudio(true);
          }}
          hasAiAccess={hasAiAccess}
          hasLiveAudioAccess={hasLiveAudioAccess}
          showAIContent={showAIContent}
          selectedModelId={selectedModelId}
          AVAILABLE_MODELS={UPLOADER_MODELS}
          cleanText={memoizedCleanText}
          cleanOptionText={memoizedCleanOptionText}
          canEditQuestion={canEditQuestion}
          onDeleteQuestion={handleDeleteQuestionFromTest}
          activePodcastId={activePodcastId}
          isPodcastPlaying={isPodcastPlaying}
          isPodcastGenerating={isPodcastGenerating}
          onPlayQuestionPodcast={handlePlayQuestionPodcast}
          onStopQuestionPodcast={stopPodcastAudio}
          userProfile={userProfile}
          isBranchExam={isBranchExam}
          isDrawingMode={isDrawingMode}
          onToggleDrawingMode={() => setIsDrawingMode(!isDrawingMode)}
          courseTitle={courseTitle}
          lessonTitle={lessonTitle}
          courseId={courseId}
          lessonId={lessonId}
          onQuestionUpdated={onQuestionUpdated}
        />
      </div>
    );
  }, [viewMode, showWrongOnly, questionToIndexMap, activeTab, questionsPerTab, answers, showResult, showAllAnswers, theme, onSelectOption, onResetAnswer, onAskSirca, hasAiAccess, hasLiveAudioAccess, showAIContent, selectedModelId, UPLOADER_MODELS, memoizedCleanText, memoizedCleanOptionText, canEditQuestion, activePodcastId, isPodcastPlaying, isPodcastGenerating, handlePlayQuestionPodcast, stopPodcastAudio, userProfile, isBranchExam, isDrawingMode, courseTitle, lessonTitle, courseId, lessonId, onQuestionUpdated]);

  // Theme selection logic now handled via setThemeById in ThemeContext

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const currentScrollY = e.currentTarget.scrollTop;
    const scrollDiff = currentScrollY - lastScrollYRef.current;
    
    // Thresholds for better mobile logic
    const hideThreshold = 40; // Lowered for faster reaction
    const scrollSensitivity = 10; // More sensitive
    
    let changed = false;
    
    // Header Visibility logic
    if (currentScrollY <= 10) { // At the very top
      if (!showHeaderRef.current || isHeaderShrunkRef.current) {
        showHeaderRef.current = true;
        isHeaderShrunkRef.current = false;
        changed = true;
      }
    } else if (scrollDiff > 5 && currentScrollY > hideThreshold) { // Scrolling down - Hide completely
      if (showHeaderRef.current) {
        showHeaderRef.current = false;
        isHeaderShrunkRef.current = true; 
        changed = true;
      }
    } else if (scrollDiff < -scrollSensitivity) { // Scrolling up - Show compact
      if (!showHeaderRef.current) {
        showHeaderRef.current = true;
        isHeaderShrunkRef.current = true;
        changed = true;
      }
    }

    if (changed) {
      requestAnimationFrame(() => {
        updateHeaderElements();
      });
    }

    const shouldShowFab = currentScrollY > 250;
    if (showFab !== shouldShowFab) {
      setShowFab(shouldShowFab);
    }
    
    lastScrollYRef.current = currentScrollY;
  }, [showFab, updateHeaderElements]);

  useEffect(() => {
    if (showSircaChat) {
      document.body.style.overflow = 'hidden';
      document.body.style.overscrollBehavior = 'none';
      // Add a history entry to handle back button for the chat
      if (!window.history.state?.chatOpen) {
        window.history.pushState({ chatOpen: true }, '');
      }
    } else {
      document.body.style.overflow = '';
      document.body.style.overscrollBehavior = '';
    }

    const handlePopState = (e: PopStateEvent) => {
      if (showSircaChat) {
        setShowSircaChat(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      document.body.style.overflow = '';
      document.body.style.overscrollBehavior = '';
      window.removeEventListener('popstate', handlePopState);
    };
  }, [showSircaChat]);


  const handleSendMessage = async (retryMessage?: string) => {
    const messageToUse = retryMessage || chatInput.trim();
    if (!messageToUse && selectedImages.length === 0) return;
    if (isChatLoading || !currentChatQuestion || !hasAiAccess) return;
    
    // UI update
    if (!retryMessage) {
      setChatInput("");
      setLastUserMessage(messageToUse);
    }
    
    // Captured images for this message
    const currentImages = [...selectedImages];
    if (!retryMessage) {
      setLastUserImages(currentImages);
      setSelectedImages([]); // Clear after capture
    }
    
    const imagesToUse = retryMessage ? lastUserImages : currentImages;
    
    setLastErrorMessage(null);
    
    // Create messages locally
    const userMsg: ChatMessage = { 
      role: 'user', 
      text: messageToUse, 
      imageUrls: imagesToUse.length > 0 ? imagesToUse : undefined 
    };
    
    const aiMsgPlaceholder: ChatMessage = {
      role: 'model',
      text: "",
      modelId: selectedModelId
    };

    let aiResponseText = "";

    // BATCHED UI updates to reduce re-renders and potential flickering
    if (!retryMessage) {
      setChatInput("");
      setLastUserMessage(messageToUse);
    }
    setIsChatLoading(true);

    if (!retryMessage) {
      setChatHistory(prev => [...prev, userMsg, aiMsgPlaceholder]);
    } else {
      // If retry, we already have the user message, just clear old model response and add fresh placeholder
      setChatHistory(prev => {
        const history = [...prev];
        if (history[history.length - 1]?.role === 'model') {
           history[history.length - 1] = aiMsgPlaceholder;
        } else {
           history.push(aiMsgPlaceholder);
        }
        return history;
      });
    }

    try {
      // 2a. If first message, save context silently to help AI remember question without explicit greeting write
      if (chatHistory.length === 0) {
        const optionsText = currentChatQuestion.options?.map((opt: string, i: number) => `${String.fromCharCode(65 + i)}) ${opt.replace(/[*#_`]/g, '')}`).join('\n') || '';
        const correctOption = currentChatQuestion.options ? String.fromCharCode(65 + currentChatQuestion.correctAnswer) : '?';
        const contextMessage = `**ANALİZ EDİLEN SORU:**\n\n${currentChatQuestion.text}\n\n**SEÇENEKLER:**\n${optionsText}\n\n**DOĞRU CEVAP:** ${correctOption}`;
        
        await saveQuestionChatMessage(currentChatQuestion.courseId || courseId, currentChatQuestion.lessonId || lessonId, currentChatQuestion.id, 'user', contextMessage);
        // Also save virtual greeting as a real one now that interaction started
        if (virtualGreetingMsg) {
          await saveQuestionChatMessage(currentChatQuestion.courseId || courseId, currentChatQuestion.lessonId || lessonId, currentChatQuestion.id, 'model', virtualGreetingMsg.text, selectedModelId);
        }
      }

      // Save user message to Firestore
      if (!retryMessage) {
        await saveQuestionChatMessage(
          currentChatQuestion.courseId || courseId, 
          currentChatQuestion.lessonId || lessonId, 
          currentChatQuestion.id, 
          'user', 
          messageToUse,
          undefined,
          imagesToUse.length > 0 ? imagesToUse : undefined
        ).then(id => {
          if (id) {
             setChatHistory(prev => prev.map(m => m === userMsg ? { ...m, id } : m));
          }
        });
      }

      const aiContextHistory = [...displayChatHistory];
      if (retryMessage && aiContextHistory[aiContextHistory.length - 1]?.role === 'user') {
        // Already includes the user message
      } else if (!retryMessage) {
        aiContextHistory.push({ role: 'user', text: messageToUse });
      }

      let actualModelSucceeded = selectedModelId;

      // 3. Call AI with STREAMING
      const fullResponseText = await streamSircaAI(
        currentChatQuestion, 
        aiContextHistory, 
        selectedModelId,
        (chunk) => {
          aiResponseText += chunk;
          // Optimized UI update: Only update the last message in history
          setChatHistory(prev => {
            const newHistory = [...prev];
            const lastMsg = newHistory[newHistory.length - 1];
            if (lastMsg && lastMsg.role === 'model') {
              newHistory[newHistory.length - 1] = { ...lastMsg, text: aiResponseText, modelId: actualModelSucceeded };
            }
            return newHistory;
          });
        },
        imagesToUse.length > 0 ? imagesToUse : undefined,
        (actualModelId) => {
          actualModelSucceeded = actualModelId;
          setSelectedModelId(actualModelId);
          setChatHistory(prev => {
            const newHistory = [...prev];
            const lastMsg = newHistory[newHistory.length - 1];
            if (lastMsg && lastMsg.role === 'model') {
              newHistory[newHistory.length - 1] = { ...lastMsg, modelId: actualModelId };
            }
            return newHistory;
          });
        }
      );
      
      // 4. Save COMPLETE model response to Firestore
      const modelSaveId = await saveQuestionChatMessage(
        currentChatQuestion.courseId || courseId, 
        currentChatQuestion.lessonId || lessonId, 
        currentChatQuestion.id, 
        'model', 
        fullResponseText,
        actualModelSucceeded
      );

      // Final UI update with saved ID
      setChatHistory(prev => {
        const newHistory = [...prev];
        const lastMsg = newHistory[newHistory.length - 1];
        if (lastMsg && lastMsg.role === 'model') {
          newHistory[newHistory.length - 1] = { ...lastMsg, text: fullResponseText, modelId: actualModelSucceeded, id: modelSaveId || undefined };
        }
        return newHistory;
      });

    } catch (error: any) {
      console.error("SIRÇA AI Error:", error);
      // Remove placeholder on error
      setChatHistory(prev => prev.filter(m => m !== aiMsgPlaceholder));
      
      if (error.message === 'RATE_LIMIT_EXCEEDED' || error.message?.includes(" limit")) {
        setLastErrorMessage("LIMIT_EXCEEDED");
      } else {
        setLastErrorMessage(error.message || 'Yanıt alınamadı.');
      }
    } finally {
      setIsChatLoading(false);
    }
  };

  const handleResetAll = useCallback(async () => {
    setAnswers({});
    const stateId = testId ? `${lessonId}_${testId}` : lessonId;
    const compositeId = `${currentUserId}_${stateId}`;
    localStorage.removeItem(`test_state_${compositeId}`);
    
    await saveTestState(lessonId, {}, testId, true);
    setShowResetConfirm(false);
  }, [lessonId, testId, currentUserId]);

  if (showResult) {
    const score = calculateScore();
    const percentage = Math.round((score / questions.length) * 100);
    return (
      <div className="absolute inset-0 z-[100] bg-neutral-100 min-h-screen overflow-y-auto px-4 py-12 flex items-start justify-center">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-2xl w-full bg-white p-8 md:p-12 rounded-[2.5rem] md:rounded-[3rem] shadow-xl border border-neutral-100 text-center space-y-8 mt-12 md:mt-20"
        >
        <div className="w-24 h-24 bg-neutral-900 rounded-3xl flex items-center justify-center text-white mx-auto shadow-lg">
          <Award className="w-12 h-12" />
        </div>
        <div>
          <h2 className="text-3xl font-bold tracking-tight mb-2">Test Tamamlandı!</h2>
          <p className="text-neutral-500 font-medium">{lessonTitle}</p>
        </div>
        
        <div className="flex justify-center space-x-12 py-8">
          <div className="text-center">
            <p className="text-4xl font-black text-neutral-900">{score}/{questions.length}</p>
            <p className="text-xs font-bold uppercase tracking-widest text-neutral-400 mt-1">Doğru Sayısı</p>
          </div>
          <div className="text-center">
            <p className="text-4xl font-black text-neutral-900">%{percentage}</p>
            <p className="text-xs font-bold uppercase tracking-widest text-neutral-400 mt-1">Başarı Oranı</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-4">
          <button 
            onClick={() => { setAnswers({}); setShowResult(false); setActiveTab(0); }}
            className="flex-1 flex items-center justify-center space-x-2 bg-neutral-100 text-neutral-900 py-4 rounded-2xl font-bold hover:bg-neutral-200 transition-all"
          >
            <RotateCcw className="w-5 h-5" />
            <span>Tekrar Çöz</span>
          </button>
          <button 
            onClick={onClose}
            className="flex-1 flex items-center justify-center space-x-2 bg-neutral-900 text-white py-4 rounded-2xl font-bold hover:shadow-lg transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Konuya Dön</span>
          </button>
        </div>
      </motion.div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[120] bg-neutral-100 flex flex-col overflow-hidden">
      {/* Reset Confirmation Modal */}
      <AnimatePresence>
        {showResetConfirm && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-[2.5rem] p-8 max-w-sm w-full shadow-2xl border border-neutral-100 text-center space-y-6"
            >
              <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto">
                <RotateCcw className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-neutral-900">Testi Sıfırla?</h3>
                <p className="text-neutral-500 text-sm mt-2">Tüm cevaplarınız silinecek ve en başa döneceksiniz. Bu işlem geri alınamaz.</p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowResetConfirm(false)}
                  className="flex-1 py-3 rounded-xl font-bold bg-neutral-100 text-neutral-600 hover:bg-neutral-200 transition-colors"
                >
                  Vazgeç
                </button>
                <button
                  onClick={handleResetAll}
                  className="flex-1 py-3 rounded-xl font-bold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
                >
                  Sıfırla
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Session Branch Exam Modal */}
      <AnimatePresence>
        {showSessionBranchModal && (
          <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              className="bg-white rounded-[2.5rem] p-6 md:p-8 w-full max-w-md shadow-2xl border border-neutral-150 text-center relative overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-neutral-100 pb-4 mb-6">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 bg-purple-50 rounded-xl flex items-center justify-center text-purple-650">
                    <Sparkles className="w-5 h-5 text-purple-500 animate-pulse" />
                  </div>
                  <div className="text-left">
                    <h3 className="font-extrabold text-sm uppercase tracking-tight text-neutral-900">Branş Denemesi Oluştur</h3>
                    <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-widest mt-0.5">Mevcut Seans Yanlışları</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowSessionBranchModal(false)}
                  className="text-neutral-400 hover:text-neutral-700 transition-colors uppercase font-black text-[9px] tracking-wider"
                >
                  Kapat
                </button>
              </div>

              {sessionBranchSuccessMsg ? (
                <div className="space-y-6 py-4">
                  <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center text-green-500 mx-auto border border-green-150 shadow-inner">
                    <CheckCircle className="w-8 h-8" />
                  </div>
                  <div className="space-y-2">
                    <h4 className="text-sm font-black text-neutral-900 uppercase tracking-tight">Kişisel Sınav Hazır!</h4>
                    <p className="text-[11px] font-medium text-neutral-600 leading-relaxed px-4">
                      {sessionBranchSuccessMsg}
                    </p>
                  </div>
                  <button
                    onClick={() => setShowSessionBranchModal(false)}
                    className="w-full py-3.5 bg-neutral-900 rounded-2xl text-white text-xs font-black uppercase tracking-widest cursor-pointer hover:bg-neutral-800 transition-colors"
                  >
                    Kapat
                  </button>
                </div>
              ) : (
                <div className="space-y-5 text-left">
                  <p className="text-[11px] text-neutral-500 font-bold leading-relaxed uppercase">
                    Mevcut test seansında yaptığınız yanlış cevaplar otomatik olarak bu branş denemesine kaydedilecektir. Deneme sınavı başlığı seçin:
                  </p>
                  
                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase font-black tracking-wider text-neutral-400 block ml-1">DENEME BAŞLIĞI</label>
                    <input 
                      type="text"
                      placeholder="Ör: İngilizce Yanlış Seansım"
                      value={sessionBranchTitle}
                      onChange={(e) => setSessionBranchTitle(e.target.value)}
                      disabled={isSavingSessionBranch}
                      className="w-full px-4 py-3 bg-neutral-50 hover:bg-neutral-100/70 focus:bg-white text-neutral-850 font-bold text-xs uppercase tracking-wide border-2 border-neutral-200 focus:border-purple-500 focus:outline-none rounded-xl transition-all"
                    />
                  </div>

                  <div className="flex gap-3 pt-4 border-t border-neutral-100">
                    <button
                      onClick={() => setShowSessionBranchModal(false)}
                      disabled={isSavingSessionBranch}
                      className="flex-1 py-3.5 bg-white border-2 border-neutral-200 text-neutral-500 font-extrabold text-[10px] uppercase tracking-widest rounded-xl hover:bg-neutral-50 active:scale-95 transition-all text-center"
                    >
                      Vazgeç
                    </button>
                    <button
                      onClick={handleSaveSessionBranchExam}
                      disabled={isSavingSessionBranch || !sessionBranchTitle.trim()}
                      className="flex-1 py-3.5 bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-extrabold text-[10px] uppercase tracking-widest rounded-xl hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-md hover:shadow-lg disabled:opacity-40"
                    >
                      {isSavingSessionBranch ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Kaydediliyor...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Oluştur</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showLiveAudio && (
          <SircaLiveAudio 
            isOpen={showLiveAudio} 
            onClose={() => setShowLiveAudio(false)} 
            currentQuestion={currentChatQuestion || {
              text: questions[activeTab].text,
              options: questions[activeTab].options
            }}
            systemInstruction={`
              Sen "SIRÇA AI" adında profesyonel, nazik ve bilgili bir kadın eğitim asistanısın. 
              Şu an kullanıcıyla CANLI SESLİ GÖRÜŞME yapıyorsun.
              
              ŞU ANKİ SORU BİLGİLERİ:
              Ders: ${courseTitle}
              Konu: ${lessonTitle}
              Soru Metni: ${questions[activeTab].text}
              Şıklar: ${questions[activeTab].options?.map((o, i) => `${String.fromCharCode(65 + i)}: ${o}`).join(', ')}
              Doğru Cevap: ${String.fromCharCode(65 + questions[activeTab].correctAnswer)} şıkkı.
              Açıklama/Çözüm: ${questions[activeTab].explanation}

              Kullanıcıyla bu soru üzerinde tartış, anlamadığı yerleri açıkla. 
              "Göremiyorum" deme, yukarıdaki bilgiler senin görüş alanındadır.
              Yanıtlarını sesli görüşmeye uygun şekilde akıcı, kısa ve öz tut.
              Hızlı ve enerjik bir üslup kullan (1.2x hızında gibi hissettir).
            `}
          />
        )}
      </AnimatePresence>


      {/* Celebration Messaging */}
      <AnimatePresence>
        {celebration.visible && (
          <motion.div
            initial={{ opacity: 0, scale: 0.5, y: 50 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.5, y: -50 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[300] pointer-events-none"
          >
            <div className={`${theme.bg} text-white px-8 py-4 rounded-3xl shadow-2xl border-4 border-white/20 font-black text-lg md:text-2xl uppercase tracking-tighter text-center`}>
              {celebration.text}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Vocabulary Overlay */}
      <AnimatePresence>
        {vocabQueue.length > 0 && (
          <div className="fixed inset-0 z-[400] flex items-center justify-center p-6 bg-neutral-950/60 backdrop-blur-md pointer-events-auto">
            <VocabCard 
              key={vocabQueue[0].id}
              vocab={vocabQueue[0]} 
              isMuted={isVocabMuted}
              toggleMute={() => {
                const newVal = !isVocabMuted;
                setIsVocabMuted(newVal);
                localStorage.setItem('vocab_muted', newVal ? 'true' : 'false');
              }}
              onComplete={() => setVocabQueue(prev => prev.slice(1))} 
            />
          </div>
        )}
      </AnimatePresence>

      {/* sticky header container */}
      <div ref={headerRef} className="fixed top-0 left-0 w-full z-[125] shadow-xl transition-all duration-300 ease-out">
        {/* Brand Bar (Dynamic Color) */}
        <div className={`brand-bar transition-all duration-300 ${theme.bg} text-white overflow-hidden select-none px-4 flex items-center py-3 md:py-4 h-16 md:h-20`}>
          {/* Back Button */}
          <button 
            onClick={handleClose}
            className="bg-white/20 hover:bg-white/30 text-white p-2.5 rounded-full transition-all duration-75 flex items-center justify-center z-20 active:scale-90 shadow-sm"
            title="Geri Dön"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Centered Brand Title */}
          <div className="flex-1 flex flex-col items-center text-center px-2">
            <h1 className="text-xs md:text-xl font-black tracking-tight leading-none uppercase">
              KOMİSERİM PAEMİSYON YOUTUBE
            </h1>
            <p className="text-[10px] md:text-xs font-bold tracking-tight uppercase mt-0.5 opacity-90">
              (SIRÇA AKADEMİ)
            </p>
          </div>

          <div className="flex items-center space-x-1.5 z-20">
            {/* Pencil (Drawing) Toggle */}
            <button 
              onClick={() => setIsDrawingMode(!isDrawingMode)}
              className={`p-2.5 rounded-full transition-all active:scale-95 shadow-sm ${
                isDrawingMode ? `bg-white ${theme.activeText}` : 'bg-white/20 hover:bg-white/30 text-white'
              }`}
              title="Çizim Modu"
            >
              <Pencil className={`w-4 h-4 ${theme.id === 'gs' ? 'text-red-600' : ''}`} />
            </button>

            {/* Color Picker Toggle */}
            <button 
              onClick={() => setShowColorPicker(!showColorPicker)}
              className="bg-white/20 hover:bg-white/30 text-white p-2.5 rounded-full transition-all active:scale-95 shadow-sm"
              title="Renk Teması"
            >
              <Palette className="w-4 h-4" />
            </button>

            {/* AI Visibility Toggle */}
            <button 
              onClick={() => setShowAIContent(!showAIContent)}
              className={`p-2.5 rounded-full transition-all active:scale-95 shadow-sm ${
                !showAIContent ? `bg-white ${theme.text}` : 'bg-white/20 hover:bg-white/30 text-white'
              }`}
              title={showAIContent ? "AI Açıklamaları Gizle" : "AI Açıklamaları Göster"}
            >
              {showAIContent ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>

            {/* Vocabulary Toggle Button (Visible for all users) */}
            <button 
              onClick={() => {
                const newVal = vocabConsent === 'accepted' ? 'declined' : 'accepted';
                setVocabConsentState(newVal);
                vocabConsentRef.current = newVal;
                localStorage.setItem('vocab_consent', newVal);
                if (newVal === 'declined') {
                  setVocabQueue([]);
                }
                setCelebration({ 
                  text: newVal === 'accepted' ? "İngilizce Kelime Kartları Aktif!" : "İngilizce Kelime Kartları Kapatıldı!", 
                  visible: true 
                });
                setTimeout(() => setCelebration(prev => ({ ...prev, visible: false })), 2000);
              }}
              className={`p-2.5 rounded-full transition-all active:scale-95 flex items-center justify-center relative shadow-sm ${
                vocabConsent === 'accepted' 
                  ? 'bg-white text-indigo-900 shadow-md ring-2 ring-white/60 scale-105' 
                  : 'bg-white/20 hover:bg-white/30 text-white'
              }`}
              title={vocabConsent === 'accepted' ? "İngilizce Kelime Kartlarını Kapat" : "İngilizce Kelime Kartlarını Aç"}
            >
              <Languages className={`w-4 h-4 ${vocabConsent === 'accepted' ? 'text-indigo-900 font-black' : 'text-white'}`} />
              {vocabConsent === 'accepted' && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-emerald-400 border border-white rounded-full" />
              )}
            </button>

            {/* Live Audio Toggle */}
            {hasLiveAudioAccess && (
              <button 
                onClick={() => setShowLiveAudio(true)}
                className="bg-white/20 hover:bg-white/30 text-white p-2.5 rounded-full transition-all active:scale-95 flex items-center space-x-1 shadow-sm"
                title="Sırça Canlı Sesli Sohbet"
              >
                <Phone className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Color Picker Popover */}
          <AnimatePresence>
            {showColorPicker && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute top-full right-2 md:right-4 mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-4 z-[130] min-w-[200px]"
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
                          onClick={() => setThemeById(t.id)}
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
                          onClick={() => setThemeById(t.id)}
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

        {/* Navigation Bar (Tabs) */}
        <div ref={tabsRef} className={`nav-bar transition-all duration-300 ${theme.bg} flex items-center relative h-14 md:h-16 overflow-hidden px-2`}>
          <div 
            ref={tabsScrollRef}
            className="flex-1 overflow-x-auto no-scrollbar flex items-center space-x-2 py-2 px-3 scroll-smooth"
          >
            {tabs.map(tab => (
              <button
                key={tab.id}
                data-active={activeTab === tab.id}
                onClick={() => { 
                  setActiveTab(tab.id); 
                  setViewMode('paginated');
                  setShowWrongOnly(false);
                  scrollToTabs();
                }}
                className={`px-5 py-2 rounded-full font-black text-xs md:text-sm whitespace-nowrap transition-all duration-150 active:scale-95 flex-shrink-0 ${
                  activeTab === tab.id && viewMode === 'paginated'
                    ? (theme.id === 'gs' ? 'bg-yellow-400 text-red-900 border-2 border-transparent' : 'bg-white text-slate-900 shadow-md scale-102 border-2 border-slate-200')
                    : (theme.id === 'gs' ? 'bg-red-800 text-yellow-300 hover:bg-red-900' : 'bg-black/30 text-white hover:bg-black/40 backdrop-blur-sm')
                }`}
                style={{
                  backgroundColor: activeTab === tab.id && viewMode === 'paginated' 
                    ? (theme.id === 'gs' ? '#facc15' : '#ffffff') 
                    : (theme.id === 'gs' ? '#991b1b' : 'rgba(0,0,0,0.3)'),
                  color: activeTab === tab.id && viewMode === 'paginated' 
                    ? (theme.id === 'gs' ? '#7f1d1d' : '#0f172a') 
                    : (theme.id === 'gs' ? '#fde047' : '#ffffff')
                }}
              >
                BÖLÜM {tab.id + 1}
              </button>
            ))}
          </div>
          {/* Subtle fade effects to indicate scroll */}
          <div className="absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-blue-600 to-transparent pointer-events-none opacity-40" />
          <div className="absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-blue-600 to-transparent pointer-events-none opacity-40" />
        </div>

        {/* Commands Bar */}
        <div className="commands-bar transition-all duration-300 bg-slate-100/90 border-b border-slate-200/80 py-2.5 w-full shadow-sm overflow-x-auto no-scrollbar flex items-center justify-start md:justify-center space-x-2.5 px-4">
          <button 
            onClick={() => {
               setShowAllAnswers(!showAllAnswers);
               if (containerRef.current) {
                 containerRef.current.scrollTop += 1;
                 setTimeout(() => { if (containerRef.current) containerRef.current.scrollTop -= 1; }, 50);
               }
            }}
              className={`flex-shrink-0 h-[38px] text-xs font-black px-4 rounded-2xl flex items-center space-x-1.5 shadow-sm active:scale-95 transition-all duration-75 border ${
                showAllAnswers 
                  ? `${theme.activeBg} ${theme.activeText} border-yellow-400` 
                  : 'bg-white text-rose-600 border-slate-200/80 hover:bg-slate-50'
              }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>CEVAPLAR</span>
          </button>

          <button 
            onClick={() => {
              if (viewMode === 'continuous') {
                setViewMode('paginated');
              } else {
                setViewMode('continuous');
                setShowWrongOnly(false);
                setActiveTab(0);
                
                requestAnimationFrame(() => {
                  if (containerRef.current) {
                    containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                });
              }
            }}
            className={`flex-shrink-0 h-[38px] text-xs font-black px-4 rounded-2xl flex items-center space-x-2 shadow-sm active:scale-95 transition-all duration-75 border ${
              viewMode === 'continuous' 
                ? `${theme.activeBg} ${theme.activeText} border-yellow-400`
                : 'bg-white text-emerald-600 border-slate-200/80 hover:bg-slate-50'
            }`}
          >
            <div className={`w-2.5 h-2.5 rounded-full ${viewMode === 'continuous' ? 'bg-white' : 'bg-emerald-500 animate-pulse'}`} />
            <span className="tracking-wide">{viewMode === 'continuous' ? 'TÜMÜ' : 'TEK TEK'}</span>
          </button>

          <button 
            onClick={() => setShowResetConfirm(true)}
            className="flex-shrink-0 h-[38px] text-xs font-black px-4 rounded-2xl flex items-center space-x-1.5 shadow-sm active:scale-95 transition-all border border-slate-200/80 bg-white text-rose-600 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>SIFIRLA</span>
          </button>

          <button 
            onClick={() => {
              const newState = !showWrongOnly;
              setShowWrongOnly(newState);
              
              requestAnimationFrame(() => {
                if (virtuosoRef.current) {
                  virtuosoRef.current.scrollToIndex({ index: 0, align: 'start' });
                } else if (containerRef.current) {
                  containerRef.current.scrollTo({ top: 0 });
                }
              });
            }}
            className={`flex-shrink-0 h-[38px] text-xs font-black px-4 rounded-2xl flex items-center space-x-1.5 shadow-sm active:scale-95 transition-all duration-75 border ${
              showWrongOnly 
                ? `${theme.activeBg} ${theme.activeText} border-yellow-400`
                : 'bg-white text-rose-600 border-slate-200/80 hover:bg-slate-50'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>YANLIŞLAR</span>
          </button>

          {showWrongOnly && filteredQuestions.length > 0 && (
            <button 
              onClick={(e) => {
                e.stopPropagation();
                startCreateBranchExamFromSession();
              }}
              className="flex-shrink-0 h-[32px] text-[9px] md:text-[11px] font-extrabold px-3 rounded-lg flex items-center space-x-1 shadow-md active:scale-90 transition-all bg-gradient-to-r from-purple-600 to-indigo-600 text-white border border-purple-500/20"
            >
              <Sparkles className="w-3 h-3 text-yellow-300 animate-pulse" />
              <span>DENEME YAP ({filteredQuestions.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Content Area - SCROLLABLE */}
      <div className="flex-1 relative bg-neutral-100 overflow-hidden">
        <div 
          ref={containerRef}
          onScroll={handleScroll}
          className="h-full relative overflow-y-auto no-scrollbar scroll-smooth pt-[160px] md:pt-[220px]"
          style={{ overscrollBehaviorY: 'contain' }}
        >
          <DrawingCanvas 
            isActive={isDrawingMode} 
            onClose={() => setIsDrawingMode(false)} 
            containerRef={containerRef} 
          />
          
          <div className="min-h-full">
            {filteredQuestions.length > 0 ? (
              <Virtuoso
                ref={virtuosoRef}
                useWindowScroll={false}
                customScrollParent={containerRef.current || undefined}
                data={filteredQuestions}
                onScroll={handleScroll}
                className="no-scrollbar"
                overscan={1000}
                components={{
                  Header,
                  Footer
                }}
                itemContent={ItemContent}
              />
            ) : (
              <div className="h-full overflow-y-auto px-4 pt-12 md:pt-20">
                <div className="bg-white p-12 rounded-[3rem] border border-neutral-200 text-center space-y-4 shadow-xl">
                  <div className="w-16 h-16 bg-neutral-100 rounded-[1.5rem] flex items-center justify-center text-neutral-400 mx-auto">
                    <CheckCircle className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-neutral-900 tracking-tighter uppercase whitespace-pre-wrap">
                      {showWrongOnly ? 'Henüz yanlış cevapladığınız soru bulunmuyor.' : 'Soru bulunamadı.'}
                    </h3>
                  </div>
                  {showWrongOnly ? (
                    <button 
                      onClick={() => setShowWrongOnly(false)}
                      className="bg-neutral-900 text-white px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:shadow-2xl transition-all active:scale-95"
                    >
                      Tüm Sorulara Dön
                    </button>
                  ) : (
                    <button 
                      onClick={onClose}
                      className="bg-neutral-900 text-white px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:shadow-2xl transition-all active:scale-95"
                    >
                      Ders Listesine Dön
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* FABs */}
      <AnimatePresence>
        <div className="fixed bottom-5 right-4 sm:bottom-8 sm:right-8 flex flex-col space-y-3 z-[120]">
          {showFab && (
            <motion.button
              initial={{ opacity: 0, scale: 0.5, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.5, y: 20 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => {
                if (virtuosoRef.current) {
                  virtuosoRef.current.scrollToIndex({ index: 0, align: 'start', behavior: 'smooth' });
                } else {
                  containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="w-12 h-12 sm:w-14 sm:h-14 bg-white text-neutral-900 rounded-full shadow-2xl flex items-center justify-center transition-all border border-neutral-200 active:scale-110"
            >
              <ArrowUp className="w-5 h-5 sm:w-6 sm:h-6" />
            </motion.button>
          )}

          <motion.button
            initial={{ opacity: 0, scale: 0.5, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => setShowKpssAtlas(true)}
            className={`w-12 h-12 sm:w-14 sm:h-14 ${theme.id === 'gs' ? 'bg-yellow-400 text-red-900' : theme.bg + ' ' + theme.textColor} rounded-full shadow-2xl flex items-center justify-center transition-all group relative border border-white/20 hover:scale-105 active:scale-95 cursor-pointer`}
            title="KPSS Coğrafya & Tarih Atlası"
          >
            <Globe className="w-5 h-5 sm:w-6 sm:h-6 group-hover:rotate-45 transition-transform" />
            <span className="absolute -top-1 -right-1 bg-red-500 text-white font-black text-[9px] px-1.5 py-0.5 rounded-full animate-bounce">
              YENİ
            </span>
          </motion.button>
          
          <motion.button
            initial={{ opacity: 0, scale: 0.5, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => setIsDrawingMode(!isDrawingMode)}
            className={`w-12 h-12 sm:w-14 sm:h-14 ${isDrawingMode ? 'bg-neutral-900' : (theme.id === 'gs' ? 'bg-red-600' : theme.bg)} text-white rounded-full shadow-2xl flex items-center justify-center transition-all group hover:scale-105 active:scale-95 cursor-pointer`}
            title="Çizim Modu"
          >
            <Pencil className="w-5 h-5 sm:w-6 sm:h-6 group-hover:rotate-12 transition-transform" />
          </motion.button>
        </div>
      </AnimatePresence>

      <AnimatePresence>
        {showSircaChat && (
          <div key="sirca-container-wrapper" className="fixed inset-0 z-[200] pointer-events-none flex items-start justify-center">
            {/* Backdrop - Stable and high-performance without backdrop-blur to prevent mobile GPU repaint blackout glitches on virtual keyboard rise */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-neutral-900/70 pointer-events-auto bg-opacity-70"
              onClick={() => setShowSircaChat(false)}
            />
            
            <SircaChatWrapper show={showSircaChat}>
              {/* Header */}
              <div className={`p-5 border-b border-neutral-100 flex items-center justify-between ${theme.bg} text-white`}>
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center">
                    <Bot className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-black text-sm uppercase tracking-widest">SIRÇA AI ASİSTAN</h3>
                    <p className="text-[10px] opacity-80 font-bold uppercase tracking-tighter">Sorunu seninle tartışmaya hazır</p>
                  </div>
                </div>
                <div className="flex items-center space-x-2">
                  {hasLiveAudioAccess && (
                    <button 
                      onClick={() => {
                        setShowSircaChat(false);
                        setShowLiveAudio(true);
                      }}
                      className="flex items-center space-x-2 px-3 py-1.5 bg-white/20 hover:bg-white/30 rounded-xl transition-all duration-75 text-[10px] font-black uppercase tracking-widest active:scale-95"
                    >
                      <Phone className="w-4 h-4" />
                      <span>Canlı Ses</span>
                    </button>
                  )}
                  <button 
                    onClick={() => setShowSircaChat(false)}
                    className="p-2 hover:bg-white/10 rounded-xl transition-colors duration-75 active:scale-95"
                  >
                    <XCircle className="w-6 h-6" />
                  </button>
                </div>
              </div>

              {/* STICKY MODEL CONTROLLER (Always accessible, no need to scroll to top) */}
              <div className="bg-white border-b border-neutral-200/60 px-4 py-2 flex items-center shadow-sm shrink-0 z-30 w-full overflow-hidden">
                <div className="flex items-center space-x-1 shrink-0 mr-3 text-neutral-400">
                  <Bot className="w-4 h-4 text-blue-500 shrink-0" />
                  <span className="text-[10px] font-black uppercase tracking-wider hidden sm:inline">Aktif Zeka:</span>
                </div>
                <div className="flex-1 overflow-x-auto no-scrollbar flex items-center space-x-1.5 py-1">
                  {UPLOADER_MODELS.map((model) => {
                    const isActive = selectedModelId === model.id;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => setSelectedModelId(model.id)}
                        className={`px-3 py-1.5 rounded-full text-[10px] font-extrabold whitespace-nowrap transition-all duration-75 active:scale-95 border cursor-pointer shrink-0 ${
                          isActive 
                            ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-500/10 scale-103' 
                            : 'bg-neutral-100 hover:bg-neutral-200/70 text-indigo-950 border-neutral-200/50'
                        }`}
                        title={model.desc}
                      >
                        {model.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Chat Area */}
              <div className="flex-1 overflow-y-auto no-scrollbar bg-neutral-50 flex flex-col scroll-smooth overscroll-contain">
                <div className="p-4 md:p-6 space-y-6 flex-grow pb-20">
                  {/* Question Context Card */}
                  {currentChatQuestion && (
                    <div className="bg-white rounded-3xl border border-neutral-100 shadow-sm p-4 md:p-6 mb-8 animate-in fade-in slide-in-from-top-4">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center space-x-2 text-blue-600 font-black text-[9px] uppercase tracking-widest">
                          <Sparkles className="w-3 h-3" />
                          <span>ANALİZ EDİLEN SORU</span>
                        </div>

                        {/* Model Selector Trigger */}
                        <div className="relative">
                          <button 
                            onClick={() => setShowModelSelector(!showModelSelector)}
                            className="flex items-center space-x-1.5 px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 rounded-lg text-[9px] font-black text-neutral-600 transition-all duration-75 active:scale-95 border border-neutral-200 shadow-sm"
                          >
                            <Bot className="w-3.5 h-3.5 text-blue-500" />
                            <span>{UPLOADER_MODELS.find(m => m.id === selectedModelId)?.name}</span>
                            <ChevronDown className={`w-3 h-3 transition-transform ${showModelSelector ? 'rotate-180' : ''}`} />
                          </button>

                          <AnimatePresence>
                            {showModelSelector && (
                              <>
                                <div className="fixed inset-0 z-[210]" onClick={() => setShowModelSelector(false)} />
                                <motion.div
                                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                                  className="absolute right-0 top-full mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-2 z-[220] min-w-[200px]"
                                >
                                  <div className="flex flex-col space-y-1">
                                    <p className="text-[9px] font-black text-neutral-400 uppercase tracking-widest px-3 py-1.5 border-b border-neutral-50">Zeka Seçimi</p>
                                    {UPLOADER_MODELS.map((model) => (
                                      <button
                                        key={model.id}
                                        onClick={() => {
                                          setSelectedModelId(model.id);
                                          setShowModelSelector(false);
                                        }}
                                        className={`w-full text-left px-3 py-2 rounded-xl transition-all ${
                                          selectedModelId === model.id 
                                            ? 'bg-blue-50 text-blue-700' 
                                            : 'hover:bg-neutral-50 text-neutral-600'
                                        }`}
                                      >
                                        <div className="font-bold text-xs">{model.name}</div>
                                        <div className="text-[9px] opacity-60 font-medium">{model.desc}</div>
                                      </button>
                                    ))}
                                  </div>
                                </motion.div>
                              </>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>
                      <div className="space-y-4">
                        <div className="prose prose-neutral max-w-none prose-p:text-xs md:prose-p:text-sm prose-p:font-bold prose-p:text-neutral-900 prose-p:leading-relaxed">
                          <ReactMarkdown 
                            rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                            remarkPlugins={[remarkMath]}
                            components={safeMarkdownComponents}
                          >
                            {cleanText(currentChatQuestion.text)}
                          </ReactMarkdown>
                        </div>
                        
                        <div className="grid grid-cols-1 gap-2">
                          {currentChatQuestion.options?.map((opt, idx) => (
                            <div 
                              key={idx}
                              className={`p-3 rounded-xl border text-[11px] md:text-xs font-bold flex items-center space-x-3 transition-colors ${
                                idx === currentChatQuestion.correctAnswer 
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700' 
                                  : 'bg-neutral-50 border-neutral-100 text-neutral-600'
                              }`}
                            >
                              <span className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 text-[10px] font-black ${
                                idx === currentChatQuestion.correctAnswer ? 'bg-emerald-500 text-white shadow-md' : 'bg-neutral-200 text-neutral-500'
                              }`}>
                                {String.fromCharCode(65 + idx)}
                              </span>
                              <div className="flex-1">
                                <ReactMarkdown
                                  rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                                  remarkPlugins={[remarkMath]}
                                  components={inlineMarkdownComponents}
                                >
                                  {cleanOptionText(opt)}
                                </ReactMarkdown>
                              </div>
                              {idx === currentChatQuestion.correctAnswer && (
                                <CheckCircle className="w-3 h-3 text-emerald-500" />
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Chat History Messages */}
                  {displayChatHistory.filter((msg, i) => {
                    // Skip the very first "Analiz Edilen Soru" context message if we are showing the card
                    if (msg.role === 'user' && msg.text.includes("ANALİZ EDİLEN SORU")) return false;
                    // Hide empty model bubbles while loading to show the dedicated "Writing" indicator instead
                    if (msg.role === 'model' && !msg.text && isChatLoading) return false;
                    return true;
                  }).map((msg, i) => (
                    <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} w-full`}>
                    <div className={`max-w-[85%] md:max-w-[80%] flex space-x-3 ${msg.role === 'user' ? 'flex-row-reverse space-x-reverse' : 'flex-row'} min-w-0`}>
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        msg.role === 'user' ? 'bg-neutral-900 text-white' : 'bg-blue-100 text-blue-600'
                      }`}>
                        {msg.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                      </div>
                      <div className={`p-5 rounded-[2.5rem] text-sm leading-relaxed shadow-sm relative group/msg min-w-0 break-words transition-all ${
                        msg.role === 'user' 
                          ? 'bg-neutral-900 text-white rounded-tr-none' 
                          : `bg-white border-2 ${theme.border} text-neutral-800 rounded-tl-none shadow-xl shadow-blue-500/5`
                      }`}>
                        {msg.role === 'model' && (
                          <div className="absolute top-0 right-0 p-2 opacity-[0.03] scale-150 rotate-12 pointer-events-none">
                            <Bot className="w-12 h-12" />
                          </div>
                        )}
                        {msg.role === 'model' && msg.modelId && (
                          <div className="flex items-center space-x-1 mb-2 text-[9px] font-black opacity-70 group-hover/msg:opacity-100 transition-opacity">
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>{UPLOADER_MODELS.find(m => m.id === msg.modelId)?.name || msg.modelId}</span>
                          </div>
                        )}
                        <div className="prose prose-sm max-w-full prose-p:leading-relaxed prose-p:m-0 prose-strong:text-inherit overflow-hidden relative z-10">
                          {(msg.imageUrl || (msg.imageUrls && msg.imageUrls.length > 0)) && (
                            <div className="mb-4 flex flex-wrap gap-2 justify-center">
                              {msg.imageUrl && (
                                <div className="rounded-2xl overflow-hidden border border-white/10 shadow-2xl bg-black/20 group-hover/msg:scale-[1.02] transition-transform flex justify-center">
                                  <img 
                                    src={msg.imageUrl} 
                                    alt="Shared image" 
                                    className="max-w-full max-h-[300px] object-contain rounded-xl"
                                    loading="lazy"
                                  />
                                </div>
                              )}
                              {msg.imageUrls?.map((url, idx) => (
                                <div key={idx} className="rounded-2xl overflow-hidden border border-white/10 shadow-2xl bg-black/20 group-hover/msg:scale-[1.02] transition-transform flex justify-center">
                                  <img 
                                    src={url} 
                                    alt={`Shared image ${idx + 1}`} 
                                    className="max-w-full max-h-[300px] object-contain rounded-xl"
                                    loading="lazy"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          <ReactMarkdown 
                            rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                            remarkPlugins={[remarkMath]}
                            components={safeMarkdownComponents}
                          >
                            {msg.role === 'model' ? formatExamText(msg.text, true) : msg.text}
                          </ReactMarkdown>
                        </div>
                        
                        {/* Message Actions */}
                        <div className={`flex items-center space-x-2 mt-3 pt-3 border-t ${msg.role === 'user' ? 'border-white/10' : 'border-neutral-100'} relative z-10 opacity-70 hover:opacity-100 transition-opacity`}>
                          {msg.id && (
                            <button
                              onClick={() => handleDeleteMessage(msg.id!)}
                              className={`p-1.5 rounded-lg transition-all flex items-center space-x-1 border ${msg.role === 'user' ? 'text-white/70 hover:text-rose-400 hover:bg-white/10 border-white/5' : 'text-neutral-400 hover:text-rose-500 hover:bg-rose-50 border-neutral-100 bg-white'}`}
                              title="Mesajı Sil"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span className="text-[10px] font-black uppercase tracking-widest hidden sm:inline">Sil</span>
                            </button>
                          )}
                          
                          {canEditQuestion && msg.role === 'model' && (
                            <>
                              <button
                                onClick={() => handlePinResponse(msg.text, msg.modelId)}
                                className="p-1.5 px-2 bg-emerald-500 text-white rounded-lg shadow-md hover:bg-emerald-600 active:scale-95 transition-all flex items-center space-x-1"
                                title="İğnele"
                              >
                                <Pin className="w-3.5 h-3.5" />
                                <span className="text-[10px] font-black uppercase tracking-widest hidden sm:inline">İğnele</span>
                              </button>
                              <button
                                onClick={() => handleTransferToSolution(msg.text)}
                                className={`p-1.5 px-2 ${theme.bg} text-white rounded-lg shadow-md hover:brightness-110 active:scale-95 transition-all flex items-center space-x-1`}
                                title="Çözüme Aktar"
                              >
                                <CheckCircle className="w-3.5 h-3.5" />
                                <span className="text-[10px] font-black uppercase tracking-widest hidden sm:inline">Çözüm Yap</span>
                              </button>
                              <button
                                onClick={() => handleAddAsQuestion(msg.text, msg.modelId)}
                                className={`p-1.5 px-2 bg-indigo-500 text-white rounded-lg shadow-md hover:bg-indigo-600 active:scale-95 transition-all flex items-center space-x-1`}
                                title="Teste Ek Olarak Ekle"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span className="text-[10px] font-black uppercase tracking-widest hidden sm:inline">Soru Yap</span>
                              </button>
                            </>
                          )}
                          {msg.isVirtual && (
                            <button
                              onClick={() => handleSendMessage("Lütfen sorunun seçeneklerini tek tek inceleyerek sade ve akılda kalıcı öğretici bir çözüm üret.")}
                              className={`p-1.5 px-3 bg-blue-500 text-white rounded-lg shadow-md hover:bg-blue-600 active:scale-95 transition-all flex items-center space-x-2`}
                              title="Soruyu Çöz"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span className="text-[10px] font-black uppercase tracking-widest">Çözümü Üret</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
                {isChatLoading && (
                  <div className="flex justify-start px-4 mb-8">
                    <div className={`bg-white px-6 py-4 rounded-[2rem] rounded-tl-none border-2 border-blue-100 shadow-2xl shadow-blue-500/10 flex items-center space-x-4 animate-in fade-in slide-in-from-left-4 duration-500`}>
                      <div className="flex items-center space-x-1.5 bg-blue-50 p-2 rounded-full">
                        <div className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce [animation-duration:0.8s]" />
                        <div className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce [animation-duration:0.8s] [animation-delay:0.2s]" />
                        <div className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce [animation-duration:0.8s] [animation-delay:0.4s]" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[10px] font-black text-blue-600 uppercase tracking-widest animate-pulse">
                          Sırça AI
                        </span>
                        <span className="text-[9px] font-bold text-neutral-400 uppercase tracking-tighter">
                          Cevap hazırlıyor...
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Error & Retry Logic */}
                {lastErrorMessage && !isChatLoading && (
                  <div className="flex flex-col items-center bg-red-50 p-6 rounded-3xl border border-red-100 space-y-4 animate-in fade-in slide-in-from-bottom-2 mx-4 mb-4">
                    <div className="w-12 h-12 bg-red-100 rounded-2xl flex items-center justify-center text-red-600">
                      <AlertCircle className="w-6 h-6" />
                    </div>
                    <div className="text-center">
                      <p className="text-xs font-black text-red-800 uppercase tracking-widest mb-1">Bir Sorun Oluştu</p>
                      <p className="text-sm font-bold text-red-600 leading-relaxed px-4">
                        {lastErrorMessage.includes('API Anahtarı geçersiz') 
                          ? "API Anahtarı bulunamadı veya geçersiz. Lütfen Sırça Akademi Ayarlarından API Anahtarınızı kontrol edin veya geliştirici ile iletişime geçin."
                          : lastErrorMessage === "LIMIT_EXCEEDED" 
                            ? "Mevcut modelin günlük kapasitesi doldu. Sohbeti kesintisiz sürdürmek için yukarıdaki menüden başka bir model seçip 'Tekrar Dene' butonuna basabilirsiniz."
                            : lastErrorMessage}
                      </p>
                    </div>
                    <button 
                      onClick={() => handleSendMessage(lastUserMessage || undefined)}
                      disabled={!lastUserMessage && lastUserImages.length === 0}
                      className="flex items-center space-x-2 px-8 py-3 bg-red-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-red-700 transition-all shadow-lg active:scale-95"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Tekrar Dene</span>
                    </button>
                  </div>
                )}

                  <div className="pb-12" />
                  <div ref={chatMessagesEndRef} />
                </div>
              </div>

              {/* Input Area */}
              <div className="bg-white border-t border-neutral-100 shadow-[0_-15px_30px_rgba(0,0,0,0.05)] pb-[env(safe-area-inset-bottom,20px)] shrink-0">
                <div className="p-4 md:p-6 lg:max-w-3xl lg:mx-auto">
                  {/* Image Preview */}
                  {selectedImages.length > 0 && (
                    <div className="mb-4 flex flex-wrap gap-2 animate-in slide-in-from-bottom-2">
                      {selectedImages.map((img, idx) => (
                        <div key={idx} className="relative w-20 h-20 rounded-xl overflow-hidden shadow-lg border-2 border-blue-100 bg-neutral-100 group">
                          <img 
                            src={img} 
                            alt={`Selected ${idx}`} 
                            className="w-full h-full object-cover"
                          />
                          <button 
                            onClick={() => setSelectedImages(prev => prev.filter((_, i) => i !== idx))}
                            className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full shadow-md z-20 opacity-0 group-hover:opacity-100 transition-opacity active:scale-90"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      <button 
                        onClick={() => imageInputRef.current?.click()}
                        className="w-20 h-20 rounded-xl border-2 border-dashed border-neutral-200 flex flex-col items-center justify-center text-neutral-400 hover:border-blue-300 hover:text-blue-500 transition-colors"
                      >
                        <Plus className="w-6 h-6 mb-1" />
                        <span className="text-[10px] font-bold">EKLE</span>
                      </button>
                    </div>
                  )}

                  <div className="relative flex items-center space-x-2">
                  <input 
                    type="file" 
                    accept="image/*" 
                    multiple
                    ref={imageInputRef} 
                    className="hidden" 
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length === 0) return;
                      
                      try {
                        imageInputRef.current && (imageInputRef.current.value = '');
                      } catch (err) {}

                      for (const file of files) {
                        try {
                          const base64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = (event) => resolve(event.target?.result as string);
                            reader.onerror = (error) => reject(error);
                            reader.readAsDataURL(file);
                          });

                          if (base64 && base64.startsWith('data:image')) {
                            // First, try to compress if it's too large (over ~1MB)
                            if (base64.length > 1000000) {
                              const compressed = await new Promise<string>((resolve, reject) => {
                                const img = new Image();
                                img.onload = () => {
                                  try {
                                    const canvas = document.createElement('canvas');
                                    let width = img.width;
                                    let height = img.height;
                                    const MAX_DIMENSION = 1200;
                                    
                                    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                                      if (width > height) {
                                        height = Math.round((height * MAX_DIMENSION) / width);
                                        width = MAX_DIMENSION;
                                      } else {
                                        width = Math.round((width * MAX_DIMENSION) / height);
                                        height = MAX_DIMENSION;
                                      }
                                    }
                                    
                                    canvas.width = width;
                                    canvas.height = height;
                                    const ctx = canvas.getContext('2d');
                                    if (ctx) {
                                      ctx.fillStyle = '#FFFFFF';
                                      ctx.fillRect(0, 0, width, height);
                                      ctx.drawImage(img, 0, 0, width, height);
                                      resolve(canvas.toDataURL('image/jpeg', 0.8));
                                    } else {
                                      resolve(base64); // Fallback to original
                                    }
                                  } catch (err) {
                                    resolve(base64); // Fallback to original
                                  }
                                };
                                img.onerror = () => resolve(base64); // Fallback to original
                                img.src = base64;
                              });
                              setSelectedImages(prev => [...prev.slice(-3), compressed]);
                            } else {
                              setSelectedImages(prev => [...prev.slice(-3), base64]);
                            }
                          }
                        } catch (err) {
                          console.error("Failed to read file", err);
                        }
                      }
                    }}
                  />
                  <button 
                    onClick={() => imageInputRef.current?.click()}
                    className={`p-3 transition-all active:scale-90 shadow-lg border flex-shrink-0 rounded-2xl ${
                      selectedImages.length > 0 
                        ? 'bg-blue-600 text-white border-blue-500 ring-4 ring-blue-500/20' 
                        : 'bg-white text-blue-600 border-blue-100 hover:bg-blue-50'
                    }`}
                    title="Görsel Gönder (Soru Analizi İçin)"
                  >
                    <Upload className="w-5 h-5" />
                  </button>
                  {hasLiveAudioAccess && (
                    <button 
                      onClick={() => {
                        setShowSircaChat(false);
                        setShowLiveAudio(true);
                      }}
                      className="p-3 bg-blue-600 text-white rounded-2xl hover:bg-blue-700 transition-all active:scale-90 shadow-lg border border-blue-500 flex-shrink-0 ring-4 ring-blue-500/10"
                      title="Sırça Canlı Sesli Görüşme"
                    >
                      <Mic className="w-5 h-5" />
                    </button>
                  )}
                  <div 
                    className="relative flex-1"
                  >
                    <input 
                      type="search"
                      name={inputNames.name}
                      id={inputNames.id}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="sentences"
                      spellCheck={false}
                      inputMode="search"
                      data-lpignore="true"
                      data-1p-ignore
                      data-form-type="other"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      onFocus={() => {
                        // Viewport listener handles this more accurately on mobile
                      }}
                      placeholder={hasAiAccess ? "Anlamadığın bir yeri sor..." : "Erişim kısıtlı..."}
                      disabled={!hasAiAccess || isChatLoading}
                      className="w-full pl-6 pr-14 py-4 bg-white border-2 border-neutral-100 rounded-2xl text-base font-bold focus:ring-4 focus:ring-blue-500/20 focus:border-blue-500 transition-all disabled:opacity-50 appearance-none text-neutral-900 shadow-sm"
                    />
                    <button 
                      type="button"
                      onClick={() => handleSendMessage()}
                      disabled={(!chatInput.trim() && selectedImages.length === 0) || isChatLoading || !hasAiAccess}
                      className={`absolute right-2 top-1/2 -translate-y-1/2 p-3 ${theme.bg} text-white rounded-xl hover:brightness-110 disabled:opacity-50 transition-all shadow-lg active:scale-95`}
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
            
            <p className="mt-3 text-[10px] text-neutral-400 text-center font-bold uppercase tracking-widest">
                SIRÇA AI hata yapabilir. Lütfen bilgileri kontrol et.
              </p>
      </SircaChatWrapper>
    </div>
  )}
</AnimatePresence>

      {/* --- FLOATING PREMIUM PODCAST PLAYER (SırçaLM style) --- */}
      {activePodcast && (
        <div className="fixed bottom-0 left-0 right-0 z-[150] bg-neutral-900 border-t border-neutral-800 p-4 shadow-[0_-10px_30px_rgba(0,0,0,0.5)] flex flex-col md:flex-row md:items-center justify-between gap-4 select-none animate-in slide-in-from-bottom duration-300">
          {/* Active Title and Speaker details */}
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className={`w-12 h-12 rounded-2xl ${isPodcastPlaying ? 'bg-purple-600 animate-pulse' : 'bg-neutral-800'} flex items-center justify-center text-white shrink-0 shadow-lg border border-neutral-700`}>
                <Volume2 className={isPodcastPlaying ? "animate-bounce text-purple-200" : "text-neutral-400"} size={20} />
              </div>
              {isPodcastPlaying && (
                <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-purple-500"></span>
                </span>
              )}
            </div>
            <div className="text-left">
              <h4 className="font-bold text-xs text-neutral-100 flex items-center gap-2">
                <span>🎧 {activePodcastType === 'chapter' ? 'Toplu Bölüm Soru Analiz Podcasti' : 'Tekli Soru Analiz Podcasti'}</span>
                {isPodcastFetchingAiVoice && (
                  <span className="text-[9px] text-purple-400 font-bold animate-pulse">| Yapay Zeka Seslendiriyor (SırçaLM)...</span>
                )}
              </h4>
              <p className="text-[10px] text-neutral-400 font-medium truncate max-w-[280px] md:max-w-[400px]">
                {activePodcast.title || (activePodcastType === 'chapter' ? `Bölüm ${activeTab + 1} Podcasti` : 'Soru Podcasti')}
              </p>
            </div>
          </div>

          {/* Subtitles & Transcripts ticker block */}
          {podcastTurnIndex >= 0 && activePodcast.dialogue[podcastTurnIndex] && (
            <div className="flex-1 max-w-xl bg-neutral-950/60 p-2.5 rounded-2xl border border-neutral-800/80 text-left flex items-start gap-2.5 shadow-inner">
              <div className="flex flex-col shrink-0">
                <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded ${activePodcast.dialogue[podcastTurnIndex].speakerId === 'A' ? 'bg-indigo-950 text-indigo-300' : 'bg-orange-950 text-orange-300'}`}>
                  {activePodcast.dialogue[podcastTurnIndex].speakerName}
                </span>
              </div>
              <p className="text-[11px] text-neutral-200 leading-relaxed line-clamp-2 italic font-medium">
                "{activePodcast.dialogue[podcastTurnIndex].text}"
              </p>
            </div>
          )}

          {/* Sound wave & Progress bar */}
          <div className="flex items-center justify-between md:justify-end gap-3 w-full md:w-auto">
            {/* Speed selection */}
            <button 
              onClick={() => {
                const speeds = [0.75, 1, 1.25, 1.5, 2, 2.5, 3];
                const nextIdx = (speeds.indexOf(podcastPlaybackSpeed) + 1) % speeds.length;
                const newSpeed = speeds[nextIdx];
                setPodcastPlaybackSpeed(newSpeed);
                
                // Set the playbackRate dynamically on the HTMLAudioElement
                if (podcastAudioRef.current) {
                  try {
                    podcastAudioRef.current.playbackRate = newSpeed;
                  } catch (e) {
                    console.error("Failed to dynamically set playback speed on audio:", e);
                  }
                }
                
                // Only recreate browser TTS speech synthesis if using system voices
                if (podcastVoiceMode === 'system' && isPodcastPlaying && activePodcast) {
                  playPodcastTurn(podcastTurnIndex >= 0 ? podcastTurnIndex : 0, activePodcast);
                }
              }}
              className="text-[9px] font-mono font-black border border-neutral-800 bg-neutral-950 hover:bg-neutral-800 text-neutral-400 hover:text-white px-2.5 py-1.5 rounded-lg transition-all shadow-sm active:scale-90"
              title="Yürütme Hızı"
            >
              {podcastPlaybackSpeed}x
            </button>

            {/* Voice mode selection */}
            <button 
              onClick={() => {
                const nextMode = podcastVoiceMode === 'ai' ? 'system' : 'ai';
                setPodcastVoiceMode(nextMode);
                if (isPodcastPlaying && activePodcast) {
                  stopPodcastAudio();
                  setTimeout(() => {
                    isPodcastPlayingRef.current = true;
                    setIsPodcastPlaying(true);
                    playPodcastTurn(podcastTurnIndex >= 0 ? podcastTurnIndex : 0, activePodcast);
                  }, 200);
                }
              }}
              className={`text-[9px] font-black border px-2.5 py-1.5 rounded-lg transition-all shadow-sm active:scale-90 ${podcastVoiceMode === 'ai' ? 'bg-purple-950/40 border-purple-800 text-purple-400' : 'bg-neutral-950 border-neutral-800 text-neutral-400'}`}
              title="Seslendirme Motoru (Yapay Zeka / Cihaz Sesi)"
            >
              {podcastVoiceMode === 'ai' ? '✨ AI Ses' : 'Cihaz Sesleri'}
            </button>

            {/* Turn tracker */}
            <span className="text-[10px] font-mono text-neutral-500 shrink-0">
              {podcastTurnIndex + 1}/{activePodcast.dialogue.length}
            </span>

            {/* Center Buttons */}
            <div className="flex items-center gap-1.5">
              <button 
                onClick={() => {
                  const prevIdx = podcastTurnIndex - 1;
                  if (prevIdx >= 0) playPodcastTurn(prevIdx, activePodcast);
                }}
                disabled={podcastTurnIndex <= 0}
                className="w-8 h-8 rounded-full bg-neutral-800 border border-neutral-700 text-neutral-400 hover:text-white flex items-center justify-center disabled:opacity-35 transition-all"
              >
                <ChevronLeft size={16} />
              </button>

              <button 
                onClick={() => {
                  if (isPodcastPlaying) {
                    stopPodcastAudio();
                  } else {
                    isPodcastPlayingRef.current = true;
                    setIsPodcastPlaying(true);
                    playPodcastTurn(podcastTurnIndex >= 0 ? podcastTurnIndex : 0, activePodcast);
                  }
                }}
                className="w-10 h-10 rounded-full bg-purple-600 text-white flex items-center justify-center hover:bg-purple-500 shadow-md shadow-purple-600/20 transition-all scale-105"
              >
                {isPodcastPlaying ? <Pause size={18} className="fill-white" /> : <Play size={18} className="fill-white translate-x-0.5" />}
              </button>

              <button 
                onClick={() => {
                  const nextIdx = podcastTurnIndex + 1;
                  if (nextIdx < activePodcast.dialogue.length) playPodcastTurn(nextIdx, activePodcast);
                }}
                disabled={podcastTurnIndex >= activePodcast.dialogue.length - 1}
                className="w-8 h-8 rounded-full bg-neutral-800 border border-neutral-700 text-neutral-400 hover:text-white flex items-center justify-center disabled:opacity-35 transition-all"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Close button */}
            <button 
              onClick={() => { stopPodcastAudio(); setActivePodcast(null); setActivePodcastId(null); setActivePodcastType(null); }}
              className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-red-950 border border-neutral-700 hover:border-red-900 text-neutral-400 hover:text-red-400 flex items-center justify-center transition-all"
              title="Kapat"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      <KpssMapGame 
        isOpen={showKpssAtlas} 
        onClose={() => setShowKpssAtlas(false)} 
        userProfile={userProfile} 
      />

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
