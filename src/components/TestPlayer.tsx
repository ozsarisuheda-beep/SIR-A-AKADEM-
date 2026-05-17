import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { GlobalVocabulary, UserProfile, Question, ChatMessage } from '../types';
import { 
  CheckCircle, XCircle, ChevronRight, ChevronLeft, ChevronDown, ArrowLeft, RotateCcw, 
  Award, ArrowUp, Eye, EyeOff, Palette, Trophy, Sparkles, Pencil, MessageSquare, 
  MessageCircle, Send, User, Bot, Maximize2, Volume2, VolumeX, Square, Play, Pause, Pin, Trash2, Phone,
  BrainCircuit, X, Check, Loader2, Mic, Upload, AlertCircle, Plus, Globe
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import { Virtuoso } from 'react-virtuoso';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import { useSession } from '../hooks/useSession';
import { db, auth, saveTestResult, saveWrongAnswers, handleFirestoreError, OperationType, saveTestState, getTestState, deleteWrongAnswer, saveQuestionChatMessage, deleteQuestionChatMessage, pinAIResponse, isQuotaExceeded, writeBuffer, startGlobalVocabSync, getRandomVocab } from '../firebase';
import { collection, doc, writeBatch, onSnapshot, query, orderBy, deleteDoc, getDocs, limit, updateDoc, setDoc } from 'firebase/firestore';
import confetti from 'canvas-confetti';
import DrawingCanvas from './DrawingCanvas';
import { SircaLiveAudio } from './SircaLiveAudio';
import { useTheme, THEMES } from '../context/ThemeContext';
import { formatExamText, cleanOptionText, prepareTextForSpeech } from '../lib/textUtils';
import { UPLOADER_MODELS } from '../constants';

import { askSircaAI, streamSircaAI, generateSpeech, extractSingleQuestionFromText } from '../services/geminiService';

// Isolated viewport handling component to prevent main TestPlayer re-renders (Rule 8 & 9)
const SircaChatWrapper: React.FC<{ 
  show: boolean, 
  children: (height: string, offset: number) => React.ReactNode 
}> = ({ show, children }) => {
  const [vHeight, setVHeight] = useState('100dvh');
  const [vOffset, setVOffset] = useState(0);

  useEffect(() => {
    if (!show) return;
    
    const update = () => {
      if (window.visualViewport) {
        setVHeight(`${window.visualViewport.height}px`);
        setVOffset(window.visualViewport.offsetTop);
      }
    };

    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    window.visualViewport?.addEventListener('focusin', update);
    update();

    // Secondary sync for mobile keyboard adjustments
    const timer = setTimeout(update, 200);

    return () => {
      clearTimeout(timer);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      window.visualViewport?.removeEventListener('focusin', update);
    };
  }, [show]);

  return <>{children(vHeight, vOffset)}</>;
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
  onQuestionAdded?: (q: Question) => void;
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
        <div className="absolute inset-0 [backface-visibility:hidden] bg-white rounded-[3rem] shadow-2xl border-4 border-emerald-500/20 flex flex-col items-center justify-center p-8 text-center [transform:rotateY(180deg)]">
          <div className="absolute top-0 left-0 w-full h-2 bg-emerald-500" />
          <p className="text-[10px] font-black uppercase tracking-widest text-emerald-500 mb-4">ANLAMI</p>
          <h3 className="text-3xl font-black tracking-tighter text-neutral-900 uppercase mb-4">{vocab.translation}</h3>
          <div className="h-px w-12 bg-neutral-100 mb-4" />
          {vocab.example && (
             <p className="text-sm font-bold text-neutral-500 italic max-w-[250px]">"{vocab.example}"</p>
          )}
          <div className="mt-8">
             <CheckCircle className="w-10 h-10 text-emerald-100" />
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
  cleanOptionText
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
}) => {
  const [speechState, setSpeechState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isAiSpeechLoading, setIsAiSpeechLoading] = useState(false);
  const aiSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const aiAudioContextRef = useRef<AudioContext | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [localShowAI, setLocalShowAI] = useState(false);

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

      let rawText = prepareTextForSpeech(question.text) + ".\n\n";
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

      const base64 = await generateSpeech(textToRead, 'Aoide'); 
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
    const rates = [0.75, 1, 1.25, 1.5, 2];
    const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length;
    const newRate = rates[nextIdx];
    setPlaybackRate(newRate);
    
    if (speechState !== 'idle' && utteranceRef.current) {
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

  return (
    <div className="bg-white p-4 md:p-8 md:rounded-3xl border-y md:border border-neutral-200 shadow-sm space-y-4">
      <div className="text-justify whitespace-pre-wrap">
        <div className="flex items-center mb-2 space-x-2">
          <span className={`${theme.bg} text-white px-3 py-1 rounded-lg font-black text-[10px] uppercase tracking-widest`}>Soru {globalIdx + 1}</span>
          
          <button 
            onMouseDown={(e) => e.preventDefault()} // Prevent text selection from clearing
            onClick={handlePlayPause}
            className={`p-1.5 rounded-lg border ${speechState === 'playing' ? 'bg-blue-50 border-blue-200 text-blue-500' : speechState === 'paused' ? 'bg-yellow-50 border-yellow-200 text-yellow-600' : 'bg-neutral-50 border-neutral-200 text-neutral-400 hover:text-neutral-600'} transition-colors flex items-center justify-center shadow-sm`}
            title={speechState === 'playing' ? "Duraklat" : speechState === 'paused' ? "Devam Et" : "Seçili Yerden veya Baştan Sesli Oku"}
          >
            {speechState === 'playing' ? <Pause className="w-4 h-4" /> : speechState === 'paused' ? <Play className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          
          {speechState !== 'idle' && (
            <button 
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleStop}
              className="p-1.5 rounded-lg border bg-red-50 border-red-200 text-red-500 hover:bg-red-100 transition-all duration-75 flex items-center justify-center shadow-sm active:scale-90"
              title="Başa Dön / Kapat"
            >
              <Square className="w-4 h-4" />
            </button>
          )}
          
          <button
            onClick={handleRateChange}
            className="px-2 py-1 bg-neutral-50 border border-neutral-200 text-neutral-500 hover:text-neutral-700 rounded-lg text-[10px] font-bold transition-all duration-75 shadow-sm active:scale-90"
            title="Okuma Hızı"
          >
            {playbackRate}x
          </button>

          {/* Sırça AI Sesli Okuma - Düzeltilmiş ve Parlatılmış */}
          <button 
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleAiSpeech}
                className={`px-4 py-2 rounded-xl border-2 flex items-center space-x-2 transition-all shadow-md group ${
                  speechState === 'playing' && aiSourceRef.current
                    ? 'bg-blue-600 border-blue-400 text-white shadow-blue-500/40 scale-105' 
                    : 'bg-gradient-to-r from-blue-600 to-indigo-600 border-blue-500 text-white hover:brightness-110 active:scale-95'
                }`}
                title="Sırça AI Sesinden Dinle (Doğal Bayan Sesi)"
                disabled={isAiSpeechLoading}
              >
            {isAiSpeechLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : speechState === 'playing' && aiSourceRef.current ? (
              <Square className="w-4 h-4 fill-current animate-pulse" />
            ) : (
              <Sparkles className="w-4 h-4 animate-bounce" />
            )}
            <div className="flex flex-col items-start leading-none">
              <span className="text-[10px] font-black uppercase tracking-wider">
                {speechState === 'playing' && aiSourceRef.current ? 'Durdur' : 'Sırça AI Sesli Oku'}
              </span>
              <span className={`text-[8px] font-bold opacity-70 ${speechState === 'playing' && aiSourceRef.current ? 'text-white block' : 'text-blue-400'}`}>
                {isAiSpeechLoading ? 'Hazırlanıyor...' : 'Doğal Bayan Sesi'}
              </span>
            </div>
          </button>
        </div>
        <div className="prose prose-neutral max-w-none prose-p:leading-relaxed prose-p:text-neutral-800 prose-p:text-sm md:prose-p:text-lg prose-strong:text-neutral-900">
          <ReactMarkdown 
            rehypePlugins={[rehypeRaw, rehypeKatex]}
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
              <span className={`font-bold text-justify flex-1 text-xs md:text-base leading-tight whitespace-pre-wrap transition-colors ${
                isSelected && !isAnswered ? 'text-blue-700' : ''
              }`}>
                <ReactMarkdown 
                  rehypePlugins={[rehypeRaw, rehypeKatex]}
                  remarkPlugins={[remarkMath]}
                  components={safeMarkdownComponents}
                >
                  {cleanOptionText(option)}
                </ReactMarkdown>
              </span>
              
              {isAnswered && isCorrect && <CheckCircle className="w-4 h-4 md:w-5 md:h-5 ml-auto text-green-500" />}
              {isAnswered && isWrong && <XCircle className="w-4 h-4 md:w-5 md:h-5 ml-auto text-red-500" />}
              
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
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg transition-all active:scale-95 border ${
                localShowAI 
                ? 'bg-blue-50 text-blue-700 border-blue-100 shadow-sm' 
                : 'bg-neutral-50 text-neutral-500 border-neutral-100 hover:bg-neutral-100'
              }`}
            >
              {localShowAI ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="text-[10px] font-bold uppercase tracking-wider">
                {localShowAI ? 'Analizi Gizle' : 'Analizi Göster'}
              </span>
            </button>
          </div>

          {localShowAI && (
            <div className="space-y-4">
              <div className={`p-6 bg-white rounded-[2.5rem] border-2 ${theme.border} space-y-3 overflow-hidden shadow-xl shadow-blue-500/5 relative`}>
                <div className="absolute top-0 right-0 p-4 opacity-[0.03] scale-[2] rotate-12 pointer-events-none">
                  <Bot className="w-16 h-16" />
                </div>
                
                <div className="flex items-center justify-between mb-2 relative z-10">
                  <div className={`flex items-center space-x-2 ${theme.text} font-black text-[10px] uppercase tracking-widest`}>
                    <Sparkles className="w-4 h-4" />
                    <span>ÇÖZÜM AÇIKLAMASI</span>
                  </div>
                  <div className="text-[10px] font-black px-3 py-1 bg-neutral-100 text-neutral-500 rounded-full flex items-center space-x-1 border border-neutral-200">
                    <div className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-pulse" />
                    <span>MODEL: {currentModelName}</span>
                  </div>
                </div>
                
                <div className="prose prose-neutral max-w-none prose-p:text-sm md:prose-p:text-base prose-p:text-neutral-800 prose-p:leading-relaxed prose-p:font-bold prose-p:text-justify relative z-10 no-scrollbar max-h-[400px] overflow-y-auto">
                  <ReactMarkdown 
                    rehypePlugins={[rehypeRaw, rehypeKatex]}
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
                      rehypePlugins={[rehypeRaw, rehypeKatex]}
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
            <div className="flex items-center space-x-2">
              {userAnswer !== undefined && userAnswer !== question.correctAnswer && (
                <button 
                  onClick={() => onResetAnswer(globalIdx)}
                  className="flex items-center space-x-2 px-4 py-2 bg-neutral-900 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-800 transition-all duration-75 shadow-lg active:scale-90"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Tekrar Çöz</span>
                </button>
              )}
              
              <button 
                onClick={() => onAskSirca(question)}
                className={`flex items-center space-x-2 px-5 py-2.5 ${hasAiAccess ? 'bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-xl shadow-blue-500/30 ring-2 ring-white/20' : 'bg-neutral-100 text-neutral-400 border border-neutral-200'} rounded-xl font-black text-[11px] uppercase tracking-widest hover:opacity-100 hover:scale-[1.03] transition-all duration-75 active:scale-95 shadow-lg group`}
              >
                <Sparkles className={`w-4 h-4 ${hasAiAccess ? 'animate-pulse' : ''}`} />
                <span>{hasAiAccess ? 'SIRÇA AI' : '(SIRÇA AI KAPALI)'}</span>
              </button>

              {hasLiveAudioAccess && (
                <button 
                  onClick={() => onLiveSession(question)}
                  className="flex items-center space-x-2 px-4 py-2 bg-emerald-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-500/20 active:scale-90"
                  title="Sırça AI ile Canlı Sesli Görüşme Başlat"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>SESLİ DİALOG</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default function TestPlayer({ questions, onClose, courseTitle, lessonTitle, testTitle, courseId, lessonId, testId, userProfile, onQuestionAdded }: TestPlayerProps) {
  const userId = userProfile?.uid;
  useSession(courseId, lessonId, `${testTitle || lessonTitle} (Test${testId ? ' - ' + testId : ''})`);
  const [isShrunk, setIsShrunk] = useState(false);
  const { theme, setThemeById, currentThemeId } = useTheme();
  const [activeTab, setActiveTab] = useState(0);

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
  
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  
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
  const [chatHistory, setChatHistory] = useState<{ id?: string, role: 'user' | 'model', text: string, modelId?: string | null, imageUrl?: string | null, imageUrls?: string[] | null }[]>([]);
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

  const hasAiAccess = useMemo(() => userProfile?.role === 'admin' || userProfile?.hasAiAccess === true, [userProfile]);
  const hasLiveAudioAccess = useMemo(() => userProfile?.role === 'admin' || userProfile?.hasLiveAudioAccess === true, [userProfile]);

  // Virtual Greeting for AI Chat (Saves writes)
  const virtualGreetingMsg: ChatMessage | null = useMemo(() => {
    if (!currentChatQuestion || !hasAiAccess) return null;
    return {
      role: 'model',
      text: "Merhaba! Soruyu ve seçenekleri inceledim. Alanında uzman bir öğretmen olarak sana yardımcı olmaya hazırım. Neyi anlamadığını veya soruda neyin kafanı karıştırdığını bana sorabilirsin."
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
      const questionRef = doc(db, 'courses', currentChatQuestion.courseId, 'lessons', currentChatQuestion.lessonId, 'questions', currentChatQuestion.id);
      await updateDoc(questionRef, {
        explanation: text
      });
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
      await pinAIResponse(currentChatQuestion.courseId, currentChatQuestion.lessonId, currentChatQuestion.id, text, modelId || undefined);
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
      const extracted = await extractSingleQuestionFromText(text, modelId || "gemini-3-flash-preview");
      
      const baseOrder = currentChatQuestion.order || 0;
      const subOrders = questions.map(q => q.order || 0).filter(o => Math.floor(o) === Math.floor(baseOrder));
      const maxSubOrder = Math.max(...subOrders, baseOrder);
      const newOrder = maxSubOrder + 0.001;

      const newQuestion = {
        ...extracted,
        courseId: currentChatQuestion.courseId,
        lessonId: currentChatQuestion.lessonId,
        testId: currentChatQuestion.testId,
        order: newOrder,
        isAI: true,
        createdBy: userProfile?.uid || 'system',
      };

      const newDocRef = doc(collection(db, 'courses', currentChatQuestion.courseId, 'lessons', currentChatQuestion.lessonId, 'questions'));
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
      await deleteQuestionChatMessage(currentChatQuestion.courseId, currentChatQuestion.lessonId, currentChatQuestion.id, messageId);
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

  const currentUserId = auth.currentUser?.uid;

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
        const chatDocRef = doc(db, 'courses', currentChatQuestion.courseId, 'lessons', currentChatQuestion.lessonId, 'questions', currentChatQuestion.id, 'user_chats', currentUserId);
        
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
      await saveTestState(lessonId, answers, testId);

      // 3. Save Wrong Answers
      const wrongAnswersToSave = questions.filter((q, idx) => {
        const answer = answers[idx];
        return q && answer !== undefined && answer !== q.correctAnswer;
      });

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
        await saveTestState(lessonId, answers, testId);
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

      // Show 1 vocab card immediately
      const vocabs = getRandomVocab(1, courseId, lessonId);
      if (vocabs.length > 0) setVocabQueue(prev => [...prev, ...vocabs]);
    } else {
      // Show 2 vocab cards for wrong answer immediately
      const vocabs = getRandomVocab(2, courseId, lessonId);
      if (vocabs.length > 0) setVocabQueue(prev => [...prev, ...vocabs]);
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

  const Header = useMemo(() => () => null, []);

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
    // Initial scroll and hide address bar attempts
    window.scrollTo(0, 1);
    
    // Attempt full screen on mount if possible
    const enterFull = async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
      } catch (e) {}
    };
    enterFull();

    // Browser restriction fallback: trigger full screen on first user interaction
    // We also make the interactive area larger for better mobile UX
    const handleFirstInteraction = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
      window.scrollTo(0, 1); // Re-trigger scroll to hide address bar
      window.removeEventListener('touchstart', handleFirstInteraction);
      window.removeEventListener('mousedown', handleFirstInteraction);
    };
    window.addEventListener('touchstart', handleFirstInteraction, { passive: true });
    window.addEventListener('mousedown', handleFirstInteraction);

    // Hide scrollbars on body when in test mode for cleaner look
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('touchstart', handleFirstInteraction);
      window.removeEventListener('mousedown', handleFirstInteraction);
      document.body.style.overflow = '';
      
      // Exit fullscreen when leaving test if user wants
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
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
            Önceki Bölüm
          </button>
          {activeTab < totalTabs - 1 ? (
            <button 
              onClick={() => { setActiveTab(prev => prev + 1); scrollToTabs(); }}
              className="px-8 py-4 bg-neutral-900 text-white rounded-2xl font-bold hover:shadow-lg transition-all duration-75 active:scale-95"
            >
              Sonraki Bölüm
            </button>
          ) : (
            <button 
              onClick={handleFinish}
              className="px-8 py-4 bg-green-600 text-white rounded-2xl font-bold hover:shadow-lg transition-all duration-75 active:scale-95"
            >
              Testi Bitir
            </button>
          )}
        </div>
      )}

      <button 
        onClick={handleFinish}
        className="px-12 py-5 bg-green-600 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:shadow-2xl hover:shadow-green-500/30 transition-all duration-75 active:scale-95"
      >
        {viewMode === 'continuous' ? 'Tüm Testi Bitir ve Sonuçları Gör' : 'Testi Bitir ve Sonuçları Gör'}
      </button>
      <button 
        onClick={handleClose}
        className="text-neutral-400 hover:text-neutral-900 font-bold text-sm transition-colors duration-75 active:scale-95 uppercase tracking-tighter"
      >
        Testten Çık ve Listeye Dön
      </button>
    </div>
  ), [viewMode, showWrongOnly, activeTab, totalTabs, handleFinish, handleClose]);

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
        />
      </div>
    );
  }, [viewMode, showWrongOnly, questionToIndexMap, activeTab, questionsPerTab, answers, showResult, showAllAnswers, theme, onSelectOption, onResetAnswer, onAskSirca, hasAiAccess, hasLiveAudioAccess, showAIContent, selectedModelId, UPLOADER_MODELS, memoizedCleanText, memoizedCleanOptionText]);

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
        
        await saveQuestionChatMessage(currentChatQuestion.courseId, currentChatQuestion.lessonId, currentChatQuestion.id, 'user', contextMessage);
        // Also save virtual greeting as a real one now that interaction started
        if (virtualGreetingMsg) {
          await saveQuestionChatMessage(currentChatQuestion.courseId, currentChatQuestion.lessonId, currentChatQuestion.id, 'model', virtualGreetingMsg.text, selectedModelId);
        }
      }

      // Save user message to Firestore
      if (!retryMessage) {
        await saveQuestionChatMessage(
          currentChatQuestion.courseId, 
          currentChatQuestion.lessonId, 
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
              newHistory[newHistory.length - 1] = { ...lastMsg, text: aiResponseText };
            }
            return newHistory;
          });
        },
        imagesToUse.length > 0 ? imagesToUse : undefined
      );
      
      // 4. Save COMPLETE model response to Firestore
      const modelSaveId = await saveQuestionChatMessage(
        currentChatQuestion.courseId, 
        currentChatQuestion.lessonId, 
        currentChatQuestion.id, 
        'model', 
        fullResponseText,
        selectedModelId
      );

      // Final UI update with saved ID
      setChatHistory(prev => {
        const newHistory = [...prev];
        const lastMsg = newHistory[newHistory.length - 1];
        if (lastMsg && lastMsg.role === 'model') {
          newHistory[newHistory.length - 1] = { ...lastMsg, text: fullResponseText, id: modelSaveId || undefined };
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
    
    await saveTestState(lessonId, {}, testId);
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
          {/* Brand Bar (Dynamic Color) */}
        <div className={`brand-bar transition-all duration-300 ${theme.bg} text-white overflow-hidden select-none px-4 flex items-center py-3 md:py-4 h-16 md:h-24`}>
          {/* Back Button */}
          <button 
            onClick={handleClose}
            className="bg-white/10 hover:bg-white/20 text-white p-1.5 md:p-2 rounded-xl transition-all duration-75 flex items-center space-x-1 z-20 active:scale-90"
          >
            <ArrowLeft className="w-4 h-4 md:w-5 md:h-5" />
            <span className="hidden sm:inline font-black text-[10px] md:text-xs uppercase">GERİ</span>
          </button>

          {/* Centered Brand Title */}
          <div className="flex-1 flex flex-col items-center text-center px-1">
            <h1 className="text-[12px] md:text-[22px] font-black tracking-tighter leading-none uppercase">
              KOMİSERİM PAEMİSYON YOUTUBE
            </h1>
            <p className="text-[10px] md:text-[16px] font-black tracking-tighter uppercase mt-1 opacity-90">
              (SIRÇA AKADEMİ)
            </p>
          </div>

          <div className="flex items-center space-x-1 z-20">
            {/* Full Screen Toggle */}
            <button 
              onClick={toggleFullScreen}
              className="bg-white/10 hover:bg-white/20 text-white p-1.5 rounded-md transition-all active:scale-95 flex items-center justify-center"
              title="Tam Ekran"
            >
              <Maximize2 className="w-3 h-3 md:w-4 md:h-4" />
            </button>

            {/* Pencil (Drawing) Toggle */}
            <button 
              onClick={() => setIsDrawingMode(!isDrawingMode)}
              className={`bg-white/10 hover:bg-white/20 text-white p-1.5 rounded-md transition-all active:scale-95 ${
                isDrawingMode ? 'bg-white/40' : ''
              }`}
            >
              <Pencil className="w-3 h-3 md:w-4 md:h-4" />
            </button>

            {/* Color Picker Toggle */}
            <button 
              onClick={() => setShowColorPicker(!showColorPicker)}
              className="bg-white/10 hover:bg-white/20 text-white p-1.5 rounded-md transition-all active:scale-95"
            >
              <Palette className="w-3 h-3 md:w-4 md:h-4" />
            </button>

            {/* AI Visibility Toggle */}
            <button 
              onClick={() => setShowAIContent(!showAIContent)}
              className={`bg-blue-500/40 hover:bg-blue-500/60 text-white p-1.5 rounded-md transition-all active:scale-95 flex items-center space-x-1 shadow-lg ${!showAIContent ? 'bg-white/40 shadow-inner' : 'ring-1 ring-white/30'}`}
              title={showAIContent ? "AI Açıklamaları Gizle" : "AI Açıklamaları Göster"}
            >
              {showAIContent ? <Eye className="w-3 h-3 md:w-4 md:h-4" /> : <EyeOff className="w-3 h-3 md:w-4 md:h-4 text-white/70" />}
            </button>

            {/* Live Audio Toggle */}
            {hasLiveAudioAccess && (
              <button 
                onClick={() => setShowLiveAudio(true)}
                className="bg-blue-500 hover:bg-blue-400 text-white p-1.5 rounded-md transition-all active:scale-95 flex items-center space-x-1 shadow-lg shadow-blue-900/20"
                title="Sırça Canlı Sesli Sohbet"
              >
                <Phone className="w-3 h-3 md:w-4 md:h-4" />
                <span className="hidden sm:inline text-[8px] font-black uppercase">Canlı</span>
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
        <div ref={tabsRef} className={`nav-bar transition-all duration-300 ${theme.bg} flex items-center relative h-12 md:h-16 overflow-hidden`}>
          <div 
            ref={tabsScrollRef}
            className="flex-1 overflow-x-auto no-scrollbar flex items-center space-x-1.5 py-2 px-4 scroll-smooth"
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
                className={`px-4 py-1.5 rounded-full font-black text-[10px] md:text-[12px] whitespace-nowrap transition-all duration-75 border-2 active:scale-95 flex-shrink-0 ${
                  activeTab === tab.id && viewMode === 'paginated'
                    ? `bg-white ${theme.text} border-white shadow-xl scale-105` 
                    : 'bg-black/10 border-transparent text-white/80 hover:bg-black/20'
                }`}
              >
                BÖLÜM {tab.id + 1}
              </button>
            ))}
          </div>
          {/* Subtle fade effects to indicate scroll */}
          <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-inherit to-transparent pointer-events-none opacity-50" />
          <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-inherit to-transparent pointer-events-none opacity-50" />
        </div>

        {/* Commands Bar */}
        <div className={`commands-bar transition-all duration-300 ${theme.subColor} border-b border-black/5 py-1.5 px-4 shadow-sm flex items-center justify-center space-x-1.5 md:space-x-4`}>
          <button 
            onClick={() => {
              setShowAllAnswers(!showAllAnswers);
              // Force re-render of current visible items by slightly nudging scroll
              if (containerRef.current) {
                containerRef.current.scrollTop += 1;
                setTimeout(() => { if (containerRef.current) containerRef.current.scrollTop -= 1; }, 50);
              }
            }}
            className={`text-[9px] md:text-[11px] font-black px-3 py-1.5 rounded flex items-center space-x-1.5 shadow-sm active:scale-90 transition-all duration-75 border border-black/5 ${
              showAllAnswers ? 'bg-red-500 text-white' : 'bg-white text-red-800'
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
                
                // Professional Scroll Animation: Snappy
                requestAnimationFrame(() => {
                  if (containerRef.current) {
                    containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                });
              }
            }}
            className={`text-[10px] md:text-[13px] font-bold px-5 py-2.5 rounded-2xl flex items-center space-x-2.5 shadow-lg active:scale-90 transition-all duration-75 border-2 ${
              viewMode === 'continuous' 
                ? 'bg-green-600 text-white border-green-400' 
                : 'bg-white text-green-700 border-green-100 hover:border-green-300'
            }`}
          >
            <div className={`w-2.5 h-2.5 rounded-full ${viewMode === 'continuous' ? 'bg-white shadow-[0_0_8px_white]' : 'bg-green-500'}`} />
            <span className="tracking-wide">{viewMode === 'continuous' ? 'TÜMÜ' : 'TEK TEK'}</span>
          </button>

          <button 
            onClick={() => setShowResetConfirm(true)}
            className="text-[9px] md:text-[11px] font-black px-3 py-1.5 rounded flex items-center space-x-1.5 shadow-sm active:scale-95 transition-all border border-red-200 bg-white text-red-600 hover:bg-red-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>SIFIRLA</span>
          </button>

          <button 
            onClick={() => {
              const newState = !showWrongOnly;
              setShowWrongOnly(newState);
              
              // Scroll to top when filtering
              requestAnimationFrame(() => {
                if (virtuosoRef.current) {
                  virtuosoRef.current.scrollToIndex({ index: 0, align: 'start' });
                } else if (containerRef.current) {
                  containerRef.current.scrollTo({ top: 0 });
                }
              });
            }}
            className={`text-[9px] md:text-[11px] font-black px-3 py-1.5 rounded flex items-center space-x-1.5 shadow-sm active:scale-90 transition-all duration-75 border border-black/5 ${
              showWrongOnly ? 'bg-red-600 text-white' : 'bg-white text-red-800'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>YANLIŞLAR</span>
          </button>
        </div>
      </div>

      {/* Content Area - SCROLLABLE */}
      <div className="flex-1 relative bg-neutral-100 overflow-hidden">
        <div 
          ref={containerRef}
          onScroll={handleScroll}
          className="h-full relative overflow-y-auto no-scrollbar scroll-smooth pt-[160px] md:pt-[220px]"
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
        <div className="fixed bottom-8 right-8 flex flex-col space-y-4 z-[120]">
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
              className="w-14 h-14 bg-white text-neutral-900 rounded-full shadow-2xl flex items-center justify-center transition-all border border-neutral-100 active:scale-110"
            >
              <ArrowUp className="w-6 h-6" />
            </motion.button>
          )}
          
          <motion.button
            initial={{ opacity: 0, scale: 0.5, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => setIsDrawingMode(!isDrawingMode)}
            className={`w-14 h-14 ${isDrawingMode ? 'bg-neutral-900' : theme.bg} text-white rounded-full shadow-2xl flex items-center justify-center transition-all group`}
          >
            <Pencil className="w-6 h-6 group-hover:rotate-12 transition-transform" />
          </motion.button>
        </div>
      </AnimatePresence>

      <AnimatePresence>
        {showSircaChat && (
          <div key="sirca-container-wrapper" className="fixed inset-0 z-[200] pointer-events-none flex items-start justify-center">
            {/* Backdrop - Moved outside of Wrapper to keep it stable during viewport changes */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md pointer-events-auto"
              onClick={() => setShowSircaChat(false)}
            />
            
            <SircaChatWrapper show={showSircaChat}>
              {(vHeight, vOffset) => (
                <motion.div
                  initial={{ y: '20%', opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: '20%', opacity: 0 }}
                  transition={{ type: 'spring', damping: 30, stiffness: 400 }}
                  className="bg-white w-full h-full md:max-w-4xl md:h-[85vh] md:mt-10 md:rounded-[2.5rem] shadow-[0_0_50px_rgba(0,0,0,0.5)] flex flex-col overflow-hidden relative pointer-events-auto"
                  style={{ 
                    height: vHeight,
                    transform: `translateY(${vOffset}px)`,
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    margin: '0 auto',
                    willChange: 'transform, height',
                    backfaceVisibility: 'hidden'
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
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
                            rehypePlugins={[rehypeRaw, rehypeKatex]}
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
                                  rehypePlugins={[rehypeRaw, rehypeKatex]}
                                  remarkPlugins={[remarkMath]}
                                  components={safeMarkdownComponents}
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
                            rehypePlugins={[rehypeRaw, rehypeKatex]}
                            remarkPlugins={[remarkMath]}
                            components={safeMarkdownComponents}
                          >
                            {msg.text}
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
              <p className="mt-3 text-[10px] text-neutral-400 text-center font-bold uppercase tracking-widest">
                SIRÇA AI hata yapabilir. Lütfen bilgileri kontrol et.
              </p>
            </div>
          </motion.div>
        )}
      </SircaChatWrapper>
    </div>
  )}
</AnimatePresence>

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
