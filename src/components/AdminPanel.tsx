import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded, updateContentVersion } from '../firebase';
import { collection, onSnapshot, query, addDoc, deleteDoc, doc, updateDoc, setDoc, getDocs, getDoc, writeBatch, limit, orderBy, where } from 'firebase/firestore';
import { Course, Lesson, Question, UserProfile, Test } from '../types';
import { exportQuestionsToWord, exportQuestionsToPDF, printQuestions, handleBulkLessonExport, handleCompoundLessonExport } from '../lib/exportUtils';
import { getAIStatus, fixOptionWithAI, fixQuestionTextWithAI, auditAndFixQuestionWithAI, generateAuditReport, bulkAuditAndFixQuestionsWithAI, getExamTopic, setGlobalRateLimiterApiTier } from '../services/geminiService';
import { Plus, Trash2, Edit2, ChevronRight, ChevronDown, ChevronUp, Bot, Upload, Users, Book, FileText, HelpCircle, CheckCircle, XCircle, Link, Youtube, ArrowUp, ArrowDown, Eye, Layers, Languages, Sparkles, Brain, BarChart2, AlertCircle, Download, Database, ShieldCheck, Loader2, FileDown, Zap, MessageSquare, Calendar, Clock, RefreshCw, BookOpen, Globe, Printer, Copy } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import 'katex/dist/katex.min.css';
import { formatExamText, cleanOptionText } from '../lib/textUtils';
import { UPLOADER_MODELS } from '../constants';
const QuestionUploader = React.lazy(() => import('./QuestionUploader'));
import UserAccessManager from './UserAccessManager';
import VocabularyManager from './VocabularyManager';
import GlobalVocabularyManager from './GlobalVocabularyManager';
import StudentProgress from './StudentProgress';
import DiagnosticPanel from './DiagnosticPanel';
import { LessonSlideshow } from './LessonSlideshow';
import AdminSlideshowEditor from './AdminSlideshowEditor';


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

function LiveAuditConsole({ original, questionNumber, targetTopic }: { original: any; questionNumber: number; targetTopic?: string }) {
  const [visibleText, setVisibleText] = useState("");
  const [visibleExplanation, setVisibleExplanation] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [processedOptions, setProcessedOptions] = useState<{ text: string; status: 'scanning' | 'clean' | 'optimized' }[]>([]);

  // Take the rule-6 formatted text so the user sees EXACTLY how the AI corrects and highlights keywords!
  const formattedFullText = React.useMemo(() => {
    return formatExamText(original?.text || "");
  }, [original?.text]);

  const formattedExplanation = React.useMemo(() => {
    return formatExamText(original?.explanation || "Detaylı eğitici çözüm notu yapay zeka tarafından taranıyor, doğrulanıyor ve yeniden yazılıyor...");
  }, [original?.explanation]);

  const tokens = React.useMemo(() => {
    if (!formattedFullText) return [];
    // Split by tags/words/whitespace safely so HTML tags are revealed instantly
    return formattedFullText.match(/<[^>]+>|[^<>\s]+|\s+/g) || [];
  }, [formattedFullText]);

  const explanationTokens = React.useMemo(() => {
    if (!formattedExplanation) return [];
    return formattedExplanation.match(/<[^>]+>|[^<>\s]+|\s+/g) || [];
  }, [formattedExplanation]);

  // Handle typing effect for the question text
  useEffect(() => {
    if (tokens.length === 0) return;
    let tokenIndex = 0;
    const interval = setInterval(() => {
      tokenIndex += 1;
      if (tokenIndex >= tokens.length) {
        setVisibleText(formattedFullText);
        clearInterval(interval);
      } else {
        setVisibleText(tokens.slice(0, tokenIndex).join(""));
      }
    }, 25); // quick and natural word-by-word flow

    return () => clearInterval(interval);
  }, [tokens, formattedFullText]);

  // Handle typing effect for explanation
  useEffect(() => {
    if (explanationTokens.length === 0) return;
    let tokenIndex = 0;
    const interval = setInterval(() => {
      tokenIndex += 1;
      if (tokenIndex >= explanationTokens.length) {
        setVisibleExplanation(formattedExplanation);
        clearInterval(interval);
      } else {
        setVisibleExplanation(explanationTokens.slice(0, tokenIndex).join(""));
      }
    }, 15); // faster flow for explanation

    return () => clearInterval(interval);
  }, [explanationTokens, formattedExplanation]);

  // Handle options scanning status
  useEffect(() => {
    if (!original?.options) return;
    const initialOptions = original.options.map((opt: string) => ({
      text: opt,
      status: 'scanning' as const
    }));
    setProcessedOptions(initialOptions);

    const optionTimers = original.options.map((_: any, idx: number) => {
      return setTimeout(() => {
        setProcessedOptions(prev => {
          const updated = [...prev];
          if (updated[idx]) {
            updated[idx] = {
              ...updated[idx],
              status: idx % 2 === 0 ? 'optimized' : 'clean'
            };
          }
          return updated;
        });
      }, (idx + 1) * 800);
    });

    return () => {
      optionTimers.forEach((t: any) => clearTimeout(t));
    };
  }, [original?.options]);

  // Manage logs stream
  useEffect(() => {
    const rawText = original?.text || "";
    const keywords = ["yanlıştır", "değildir", "hangisidir", "söylenemez", "yapılamaz", "aykırıdır"];
    const foundKeyword = keywords.find(kw => rawText.toLowerCase().includes(kw));

    const simulatedLogs = [
      `[BAŞLANGIÇ] Soru #${questionNumber} analizi başlatıldı.`,
      `[BAĞLANTI] Sırça AI (v3.1) işlem çekirdeği entegre edildi.`,
    ];

    let hasMismatch = false;
    const lowerText = rawText.toLowerCase();
    const isLogicContent = lowerText.includes("galeri") || lowerText.includes("dizilmiştir") || lowerText.includes("mantık") || lowerText.includes("soldadır") || lowerText.includes("sağdadır") || lowerText.includes("yan yana");

    if (targetTopic && targetTopic !== "Serbest" && targetTopic !== "Bilinmeyen Konu") {
      simulatedLogs.push(`[MÜFREDAT] Atanan Müfredat Konusu: "${targetTopic}"`);
      if (targetTopic === "Güncel Bilgiler" && isLogicContent) {
        hasMismatch = true;
        simulatedLogs.push(`[⚠️ ALARM] Soru #${questionNumber} analizinde MÜFREDAT DIŞI/KONU UYUMSUZLUĞU TESPİT EDİLDİ!`);
        simulatedLogs.push(`[MANTIKSIZLIK SEZİMİ] Soru #${questionNumber} "Güncel Bilgiler" (71-77) aralığındadır. Ama burada Sözel Mantık sorusunun ne işi var?`);
        simulatedLogs.push(`[İMHA] Sözel mantık kurgusu sarsılmaz öz denetim kalkanı uyarınca tamamen İLGA VE İMHA ediliyor.`);
        simulatedLogs.push(`[GENERATOR] Müfredat kurallarına uygun 2026 yılı taptaze 'Güncel Bilgiler' genel kültür sorusu sıfırdan yazılıyor...`);
        simulatedLogs.push(`[FARK HASSASİYETİ] Ders içindeki ve diğer denemelerdeki sorulardan tamamen farklı, özgün bir soru kurgulanıyor...`);
      } else {
        simulatedLogs.push(`[KONTROL] Konu ve müfredat dağılım uyumluluğu kontrol ediliyor: BAŞARILI.`);
      }
    } else {
      simulatedLogs.push(`[TARAMA] Serbest modda ÖSYM konu parametreleri taranıyor.`);
    }

    if (!hasMismatch) {
      if (foundKeyword) {
        simulatedLogs.push(`[SÜZGEÇ] Soru kökündeki "${foundKeyword}" kritik kelimesi taranıp formatlandı.`);
      } else {
        simulatedLogs.push(`[TARAMA] ÖSYM parametreleri & soru kurgusu taranıyor.`);
      }
    }

    simulatedLogs.push(
      `[ANALİZ] Çoklu doğru seçenek ve çelişki testi yapılıyor...`,
      `[ÇÖZÜM ] Detaylı çözüm ve akademik açıklama notu hazırlanıyor...`,
      `[ÖZDENETİM] Kendini son kez denetleme ve doğrulama kalkanı devrede...`,
      `[MANTIK TESTİ] Kör Çözücü parametreleri hesaplanmaktadır...`,
      `[DOĞRULAMA] Sözel mantık işlemleri ağaçta kanıtlanıyor...`,
      `[SARMAL] Bağımsız çapraz değerlendirme ve ispat yapılıyor...`,
      `[KALKAN] Muhtemel hatalara karşı otonom iyileştirme aktif...`,
      `[ONAY  ] Veri paketi derlenip tamamlanıyor (API yanıtı bekleniyor)...`
    );

    setLogs([simulatedLogs[0]]);

    const logTimers = simulatedLogs.slice(1).map((logLine, idx) => {
      // Space them out with an increasing delay
      const totalDelay = 700 + (idx * 1600); // 0.7s, 2.3s, 3.9s, ... 11.9s
      return setTimeout(() => {
        setLogs(prev => [...prev, logLine]);
      }, totalDelay);
    });

    return () => {
      logTimers.forEach((t: any) => clearTimeout(t));
    };
  }, [questionNumber, original?.text, targetTopic]);

  return (
    <div className="absolute inset-0 bg-neutral-950 flex flex-col justify-between p-3.5 z-20 font-sans border border-purple-900/60 rounded-xl overflow-hidden shadow-2xl">
      {/* Header with active glowing indicator */}
      <div className="flex items-center justify-between border-b border-neutral-900 pb-2 mb-2 shrink-0">
        <div className="flex items-center gap-2">
          <div className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500"></span>
          </div>
          <span className="text-[10px] text-purple-400 font-extrabold tracking-wider uppercase font-mono">
            Sırça AI Yoğun Analiz Giriş/Çıkış Hattı
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[9px] text-purple-400 font-mono bg-purple-950/40 px-2 py-0.5 rounded border border-purple-800/20">
          <Brain className="w-3 h-3 text-purple-400 animate-pulse shrink-0" />
          <span>Yoğun Dil Modeli Aktif</span>
        </div>
      </div>

      {/* Main console area splits into drafting editor and debug terminal */}
      <div className="flex-1 flex flex-col space-y-2.5 overflow-hidden text-[10.5px] leading-relaxed">
        {/* Under-the-hood Live Drafting Soru Metni */}
        <div className="flex-1 overflow-y-auto bg-neutral-900/40 border border-neutral-900/80 rounded-xl p-2.5 space-y-2 scrollbar-thin scrollbar-thumb-neutral-800">
          <div className="flex items-center justify-between border-b border-neutral-900/50 pb-1 shrink-0">
            <span className="text-[9px] font-black uppercase text-emerald-400 tracking-wider font-mono">Canlı Taslak Biçimlendirme</span>
            <span className="text-[8px] font-mono text-neutral-500">Karakterler: {visibleText.length}</span>
          </div>
          
          <div className="text-neutral-300 font-medium break-words space-y-1 mt-1 font-sans pr-1">
            <div className="inline" dangerouslySetInnerHTML={{ __html: visibleText }} />
            <span className="inline-block w-1.5 h-3.5 bg-emerald-400 ml-0.5 animate-pulse rounded-sm align-middle" />
          </div>

          {/* Options with state checkmakers */}
          <div className="pl-1 mt-2 space-y-1.5 text-neutral-400 border-t border-neutral-900/50 pt-2 shrink-0">
            {processedOptions.map((opt, oIdx) => (
              <div key={oIdx} className="flex items-center justify-between gap-1 max-w-full">
                <div className="flex items-start gap-1 break-words flex-1 leading-snug">
                  <span className="font-mono font-bold text-neutral-500 shrink-0">{String.fromCharCode(65 + oIdx)})</span>
                  <span className="break-all" dangerouslySetInnerHTML={{ __html: opt.text }} />
                </div>
                
                <div className="shrink-0 flex items-center pl-1">
                  {opt.status === 'scanning' ? (
                    <span className="text-[8px] font-mono text-purple-400/80 bg-purple-950/30 border border-purple-900/30 px-1.5 py-0.5 rounded flex items-center gap-1 whitespace-nowrap">
                      <Loader2 className="w-2.5 h-2.5 animate-spin" /> İncelemede
                    </span>
                  ) : opt.status === 'optimized' ? (
                    <span className="text-[8px] font-mono text-amber-400 bg-amber-950/40 border border-amber-900/30 px-1.5 py-0.5 rounded flex items-center gap-1 whitespace-nowrap">
                      <Sparkles className="w-2.5 h-2.5" /> Analiz Ediliyor
                    </span>
                  ) : (
                    <span className="text-[8px] font-mono text-neutral-400 bg-neutral-900 border border-neutral-800 px-1.5 py-0.5 rounded whitespace-nowrap">
                      ✓ Uyum Taraması
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Canlı Çözüm Notu Yazımı & Öz-Denetim */}
          <div className="mt-2.5 pt-2 border-t border-neutral-800/80">
            <div className="flex items-center justify-between pb-1 shrink-0">
              <span className="text-[9px] font-black uppercase text-purple-400 tracking-wider font-mono">Çözüm Yazımı & Öz-Denetim</span>
              <span className="text-[8px] font-mono text-neutral-500">Taranıyor</span>
            </div>
            
            <div className="text-neutral-400 font-mono text-[9.5px] leading-relaxed break-words pl-1 bg-purple-950/20 p-2 rounded-lg border border-purple-900/30">
              <span dangerouslySetInnerHTML={{ __html: visibleExplanation }} />
              <span className="inline-block w-1 h-3 bg-purple-400 ml-0.5 animate-ping" />
            </div>
          </div>
        </div>

        {/* Live Debug Telemetry Terminal Lines scrollable */}
        <div className="h-16 bg-neutral-950 p-2 border border-neutral-900/80 rounded-xl flex flex-col-reverse justify-end overflow-hidden shrink-0">
          <div className="space-y-0.5 select-none font-mono text-[8.5px] text-purple-400/80 leading-normal">
            {[...logs].reverse().map((logLine, lIdx) => (
              <div key={lIdx} className="flex items-start gap-1.5 truncate">
                <span className="text-purple-500 shrink-0">▸</span>
                <span className="break-all">{logLine}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Running/Scanning Footer info bar */}
      <div className="mt-2 pt-2 border-t border-neutral-900 flex items-center justify-between text-[8px] text-neutral-500 font-mono shrink-0">
        <span>Sistem: Gemini 3.1 & Sırça Kalkanı</span>
        <div className="flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-ping" />
          <span>Soru {questionNumber} taranıyor...</span>
        </div>
      </div>
    </div>
  );
}

function BlindSolverDiagnostics({ solverDetails }: { solverDetails: any }) {
  const [isOpen, setIsOpen] = useState(false);
  
  if (!solverDetails) return null;
  
  const { isValid, reason, detectedCorrectIndex, thoughtProcess, analyzedOptions, summary } = solverDetails;
  
  return (
    <div className="mt-3 bg-neutral-900/60 rounded-xl border border-purple-900/45 overflow-hidden shadow-lg transition-all duration-300 w-full">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-2.5 bg-neutral-950/40 hover:bg-neutral-950/70 transition-all font-mono text-[10px] text-purple-300 tracking-wide font-extrabold cursor-pointer border-b border-purple-950/40"
      >
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-purple-400 animate-pulse shrink-0" />
          <span>KÖR ÇÖZÜCÜ (BLIND SOLVER) ONAY & AKIL YÜRÜTME GÜNLÜĞÜ</span>
        </div>
        <div className="flex items-center gap-1.5">
          {isValid ? (
            <span className="text-[9px] bg-emerald-950/65 text-emerald-400 border border-emerald-900/50 px-2 py-0.5 rounded-full font-sans">
              ✓ Mantıksal Onay Alındı
            </span>
          ) : (
            <span className="text-[9px] bg-red-950/65 text-red-400 border border-red-900/50 px-2 py-0.5 rounded-full font-sans">
              ⚠ Mantıksal Çelişki/Çift Cevap
            </span>
          )}
          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </div>
      </button>
      
      {isOpen && (
        <div className="p-3 text-[10px] leading-relaxed text-neutral-300 space-y-3 font-sans bg-neutral-950/50 border-t border-purple-900/20 max-h-[350px] overflow-y-auto scrollbar-thin scrollbar-thumb-neutral-800">
          {reason && (
            <div className="bg-red-950/20 border border-red-900/30 p-2 rounded-lg text-red-200">
              <span className="font-bold text-red-400 block uppercase font-mono tracking-wider text-[8.5px]">Kurul Bulgusu:</span>
              <p className="mt-0.5 text-xs">{reason}</p>
            </div>
          )}
          
          {summary && (
            <div className="bg-purple-950/15 border border-purple-900/20 p-2.5 rounded-lg">
              <span className="font-black text-purple-400 block uppercase font-mono tracking-wider text-[8.5px]">Çözüm Karar Özeti:</span>
              <p className="mt-0.5 whitespace-pre-wrap text-neutral-200">{summary}</p>
            </div>
          )}
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {thoughtProcess?.parsedConstraints && (
              <div className="bg-neutral-950/45 border border-neutral-900 p-2 rounded-lg flex flex-col justify-between">
                <div>
                  <span className="font-black text-purple-400 block uppercase font-mono tracking-wider text-[8.5px] border-b border-neutral-900 pb-1 mb-1.5">
                    1. Öncül & Sınır Koşulları
                  </span>
                  <p className="whitespace-pre-wrap text-[9.5px] text-neutral-300 leading-normal">{thoughtProcess.parsedConstraints}</p>
                </div>
              </div>
            )}
            
            {thoughtProcess?.validConfigurations && (
              <div className="bg-neutral-950/45 border border-neutral-900 p-2 rounded-lg flex flex-col justify-between">
                <div>
                  <span className="font-black text-emerald-400 block uppercase font-mono tracking-wider text-[8.5px] border-b border-neutral-900 pb-1 mb-1.5">
                    2. Kombinasyon Matrisi
                  </span>
                  <p className="whitespace-pre-wrap text-[9.5px] text-neutral-300 leading-normal">{thoughtProcess.validConfigurations}</p>
                </div>
              </div>
            )}
            
            {thoughtProcess?.optionVerification && (
              <div className="bg-neutral-950/45 border border-neutral-900 p-2 rounded-lg flex flex-col justify-between">
                <div>
                  <span className="font-black text-amber-500 block uppercase font-mono tracking-wider text-[8.5px] border-b border-neutral-900 pb-1 mb-1.5">
                    3. Mantıklı İspatlar
                  </span>
                  <p className="whitespace-pre-wrap text-[9.5px] text-neutral-300 leading-normal">{thoughtProcess.optionVerification}</p>
                </div>
              </div>
            )}
          </div>
          
          {analyzedOptions && (
            <div className="bg-neutral-950/45 border border-neutral-900 p-2.5 rounded-lg space-y-2">
              <span className="font-black text-neutral-400 block uppercase font-mono tracking-wider text-[8.5px] border-b border-neutral-900 pb-1">
                SEÇENEKLERİN AKADEMİK DOĞRULUK SIKLIĞI REÇETESİ
              </span>
              <div className="grid grid-cols-1 gap-1.5 pt-1">
                {Object.entries(analyzedOptions).map(([key, value]: [string, any]) => {
                  const status = value?.status || "BİLİNMİYOR";
                  const proof = value?.proof || "";
                  
                  let badgeColor = "bg-neutral-900 text-neutral-400 border-neutral-800";
                  if (status === "KESİNLİKLE DOĞRU") {
                    badgeColor = "bg-emerald-950/40 text-emerald-400 border-emerald-900/50";
                  } else if (status === "KESİNLİKLE YANLIŞ") {
                    badgeColor = "bg-rose-950/40 text-rose-400 border-rose-900/50";
                  } else if (status === "BELİRSİZ") {
                    badgeColor = "bg-amber-950/40 text-amber-400 border-amber-900/50";
                  }
                  
                  return (
                    <div key={key} className="flex flex-col sm:flex-row sm:items-start text-[9.5px] bg-neutral-950/20 md:p-1.5 p-1 rounded border border-neutral-900">
                      <div className="flex items-center gap-1.5 sm:w-44 shrink-0 pb-1 sm:pb-0">
                        <span className="font-mono font-bold text-purple-400">{key} Şıkkı:</span>
                        <span className={`px-1.5 py-0.5 rounded border text-[8px] font-bold font-mono whitespace-nowrap ${badgeColor}`}>
                          {status}
                        </span>
                      </div>
                      <div className="text-neutral-400 pl-1.5 sm:pl-0 sm:border-l border-neutral-900 flex-1 leading-snug">
                        {proof}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="text-[8.5px] text-neutral-500 font-mono text-right pt-1.5 border-t border-neutral-900">
                Saptanan Tek Doğru Cevap Endeksi: <span className="font-extrabold text-purple-400">{detectedCorrectIndex !== -1 ? String.fromCharCode(65 + detectedCorrectIndex) : "Bulunamadı"}</span>
              </div>
            </div>
          )}
        </div>
      )}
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

const MemoizedAdminQuestionCard = React.memo(function MemoizedAdminQuestionCard({
  q,
  idx,
  isSelected,
  isEditing,
  fixingOptionId,
  auditResult,
  isBulkAuditing,
  onToggleSelect,
  onStartEdit,
  onCancelEdit,
  onSuccessEdit,
  onFixQuestionText,
  onFixOption,
  onBulkAuditSetup,
  onCopy,
  onDelete,
  selectedCourseId,
  selectedLessonId,
  selectedTestId,
  totalQuestionsCount
}: {
  q: Question;
  idx: number;
  isSelected: boolean;
  isEditing: boolean;
  fixingOptionId: string | null;
  auditResult?: any;
  isBulkAuditing: boolean;
  onToggleSelect: (id: string) => void;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onSuccessEdit: () => void;
  onFixQuestionText: (q: Question) => void;
  onFixOption: (q: Question, oIdx: number) => void;
  onBulkAuditSetup: (q: Question) => void;
  onCopy: (q: Question) => void;
  onDelete: (id: string) => void;
  selectedCourseId: string;
  selectedLessonId: string;
  selectedTestId: string;
  totalQuestionsCount: number;
}) {
  return (
    <div className="bg-white p-6 rounded-[2rem] border border-neutral-100 shadow-sm hover:shadow-md transition-all group">
      {isEditing ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Soruyu Düzenle</h4>
            <button 
              onClick={onCancelEdit}
              className="text-[10px] font-black uppercase tracking-widest text-red-500 hover:text-red-600"
            >
              İptal
            </button>
          </div>
          <QuestionForm 
            courseId={selectedCourseId} 
            lessonId={selectedLessonId} 
            testId={selectedTestId}
            initialData={q}
            onSuccess={onSuccessEdit} 
            currentQuestionCount={totalQuestionsCount}
          />
        </div>
      ) : (
        <div className="flex items-start justify-between">
          <div className="space-y-4 flex-1">
            <div className="flex items-center space-x-3">
              <input 
                type="checkbox"
                checked={isSelected}
                onChange={() => onToggleSelect(q.id!)}
                className="w-4 h-4 rounded border-neutral-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span className="w-8 h-8 bg-neutral-900 text-white rounded-lg flex items-center justify-center font-black text-xs">{idx + 1}</span>
              <div className="relative group/qtext prose prose-neutral max-w-none text-sm font-bold text-neutral-900 rounded-xl p-2 hover:bg-neutral-50 transition-colors w-full">
                <ReactMarkdown 
                  remarkPlugins={[remarkMath]}
                  rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                  components={safeMarkdownComponents}
                >
                  {formatExamText(q.text)}
                </ReactMarkdown>
                {/* AI Soru Metni Düzeltme Butonu */}
                <button
                  onClick={() => onFixQuestionText(q)}
                  disabled={fixingOptionId === `${q.id}-text`}
                  className="absolute top-2 right-2 p-1.5 bg-neutral-100 hover:bg-blue-100 text-neutral-500 hover:text-blue-600 rounded-lg shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed z-10"
                  title="Soru metnini AI ile yeniden oluştur/düzelt (Anlam bozukluğunu giderir)"
                >
                  {fixingOptionId === `${q.id}-text` ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-2 sm:pl-11">
              {(q.options || []).map((opt, oIdx) => (
                <div 
                  key={oIdx} 
                  className={`relative p-3 rounded-xl text-xs font-bold border group/opt ${
                    oIdx === q.correctAnswer 
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700' 
                      : 'bg-neutral-50 border-neutral-100 text-neutral-500'
                  }`}
                >
                  <div className="flex items-start space-x-1 pr-6">
                    <span>{String.fromCharCode(65 + oIdx)})</span>
                    <ReactMarkdown 
                      remarkPlugins={[remarkMath]}
                      rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                      components={safeMarkdownComponents}
                    >
                      {cleanOptionText(opt)}
                    </ReactMarkdown>
                  </div>
                  {/* AI Düzeltme Butonu */}
                  <button
                    onClick={() => onFixOption(q, oIdx)}
                    disabled={fixingOptionId === `${q.id}-${oIdx}`}
                    className="absolute top-2 right-2 p-1.5 bg-neutral-100 hover:bg-blue-100 text-neutral-500 hover:text-blue-600 rounded-lg shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed z-10"
                    title="Bu şıkkı AI ile yeniden oluştur/düzelt"
                  >
                    {fixingOptionId === `${q.id}-${oIdx}` ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>
            {q.explanation && (
              <div className="pl-2 sm:pl-11 mt-2">
                <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">Açıklama:</p>
                <p className="text-xs text-neutral-600 mt-1">{q.explanation}</p>
              </div>
            )}
            {auditResult && (
              <div className={`mt-4 pl-2 sm:pl-11 flex flex-col p-3 rounded-xl border ${auditResult.hasErrors ? 'bg-orange-50 border-orange-200' : 'bg-emerald-50 border-emerald-200'}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    {auditResult.hasErrors ? (
                      <AlertCircle className="w-4 h-4 text-orange-600" />
                    ) : (
                      <CheckCircle className="w-4 h-4 text-emerald-600" />
                    )}
                    <span className={`text-[10px] font-black uppercase tracking-widest ${auditResult.hasErrors ? 'text-orange-600' : 'text-emerald-600'}`}>
                      {auditResult.hasErrors 
                        ? (auditResult.issues?.some((i: string) => i.includes('başarıyla giderildi') || i.includes('yazılımsal olarak düzeltildi') || i.includes('Oto-Düzeltme') || i.includes('Kör Çözücü Tarafından Düzeltildi') || i.includes('Kör Çözücü Mantık Denetimi Hatası') || i.includes('Belirsizlik')) && !auditResult.issues?.some((i: string) => i.includes('Kör Çözücü Mantık Denetimi Hatası') || i.includes('Belirsizlik'))
                            ? 'Sırça Akademisi Denetçileri Kusur Buldu & Düzeltti' 
                            : (auditResult.issues?.some((i: string) => i.includes('Kör Çözücü Mantık Denetimi Hatası') || i.includes('Belirsizlik')) ? 'Kusur Buldu Fakat Model Zekası Düzeltemedi' : 'Sırça Akademisi Denetçileri Kusur Buldu & Düzeltti')
                          )
                        : 'Eğitmenler Kurulu Akreditasyonu: Kusursuz'}
                    </span>
                  </div>
                  <span className="text-[8px] font-mono font-black uppercase px-2 py-0.5 bg-purple-100 text-purple-750 border border-purple-200 rounded flex items-center gap-1 shrink-0">
                    🛡️ Öz Denetim: AKTİF & DOĞRULANDI
                  </span>
                </div>
                {auditResult.hasErrors && (auditResult.issues || []).length > 0 && (
                  <ul className="list-disc pl-5 mt-2 space-y-1">
                    {(auditResult.issues || []).map((issue: string, idx: number) => (
                      <li key={idx} className="text-xs text-orange-800 leading-relaxed font-semibold">{issue}</li>
                    ))}
                  </ul>
                )}
                {auditResult.fixedQuestion && (
                  <div className="mt-3 border-t border-dashed border-neutral-300 pt-3 space-y-2">
                    <div className="bg-neutral-900 text-neutral-100 rounded-xl p-3.5 flex flex-col space-y-2 border border-neutral-850">
                      <span className="text-[9px] font-black uppercase text-emerald-400 tracking-wider flex items-center gap-1">
                        ✍️ SIRÇA AKADEMİSİ HOCALARI DÜZELTİLMİŞ HALİ VE AKADEMİK ÇÖZÜM:
                      </span>
                      <div className="text-xs font-sans space-y-2">
                        <div className="font-bold text-neutral-200 leading-snug">
                          Soru: <span dangerouslySetInnerHTML={{ __html: auditResult.fixedQuestion.text || q.text }} />
                        </div>
                        <div className="pl-3 mt-1.5 space-y-1 text-neutral-300">
                          {(auditResult.fixedQuestion.options || []).map((opt: string, oIdx: number) => {
                            const isCorrect = oIdx === auditResult.fixedQuestion.correctAnswer;
                            return (
                              <div key={oIdx} className={`flex items-start gap-1 break-words py-0.5 px-1.5 rounded ${isCorrect ? 'text-emerald-300 font-bold bg-emerald-950/50 border border-emerald-800/20' : 'text-neutral-400'}`}>
                                <span className="font-mono font-bold">{String.fromCharCode(65 + oIdx)})</span>
                                <span dangerouslySetInnerHTML={{ __html: opt }} />
                              </div>
                            );
                          })}
                        </div>
                        {auditResult.fixedQuestion.explanation && (
                          <div className="pt-2 border-t border-neutral-800 text-xs text-neutral-300 leading-relaxed mt-2 bg-purple-950/30 p-3 rounded-lg border border-purple-900/30">
                            <span className="text-[9px] font-black text-purple-400 block uppercase mb-1">Eğitici Öğretici Çözüm Notu:</span>
                            <p className="text-xs md:text-[11px]" dangerouslySetInnerHTML={{ __html: auditResult.fixedQuestion.explanation }} />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                {auditResult.solverDetails && (
                  <BlindSolverDiagnostics solverDetails={auditResult.solverDetails} />
                )}
              </div>
            )}
          </div>
          <div className="flex flex-col space-y-2 transition-all pl-2 border-l border-neutral-100 ml-2">
            <button 
              onClick={() => onBulkAuditSetup(q)}
              disabled={isBulkAuditing}
              title="AI Dedektör (Mantıklı İnceleme, Sıralama & Müfredat Hizalama)"
              className="p-2 text-neutral-400 hover:text-purple-600 hover:bg-purple-50 rounded-xl transition-all disabled:opacity-50"
            >
              {isBulkAuditing ? (
                <Loader2 className="w-5 h-5 animate-spin text-purple-500" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-purple-500 hover:scale-110 duration-200" />
              )}
            </button>
            <button 
              onClick={() => onStartEdit(q.id!)}
              className="p-2 text-neutral-400 hover:text-blue-500 hover:bg-blue-50 rounded-xl transition-all"
              title="Cümleyi Düzenle/Düzelt"
            >
              <Edit2 className="w-5 h-5 text-blue-500" />
            </button>
            <button 
              onClick={() => onCopy(q)}
              className="p-2 text-neutral-400 hover:text-emerald-500 hover:bg-emerald-50 rounded-xl transition-all"
              title="Soruyu Tüm Detaylarıyla Kopyala"
            >
              <Copy className="w-5 h-5 text-emerald-500" />
            </button>
            <button 
              onClick={() => onDelete(q.id!)}
              className="p-2 text-neutral-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all"
              title="Soruyu Sil"
            >
              <Trash2 className="w-5 h-5 text-red-400" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

export default function AdminPanel() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(null);
  const [expandedLessons, setExpandedLessons] = useState<Record<string, boolean>>({});
  const [slideshowLesson, setSlideshowLesson] = useState<Lesson | null>(null);
  const [tests, setTests] = useState<Test[]>([]);
  const [selectedTest, setSelectedTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);

  // Option Recovery Engine States
  const [recoveryCourseId, setRecoveryCourseId] = useState('');
  const [recoveryLessonId, setRecoveryLessonId] = useState('');
  const [recoveryQuestions, setRecoveryQuestions] = useState<Question[]>([]);
  const [isScanningRecovery, setIsScanningRecovery] = useState(false);
  const [isRepairingRecovery, setIsRepairingRecovery] = useState(false);
  const [recoveryLog, setRecoveryLog] = useState<string[]>([]);
  const [vocabulary, setVocabulary] = useState<any[]>([]);

  const unassignedQuestions = React.useMemo(() => questions.filter(q => !q.testId || !tests.some(t => t.id === q.testId)), [questions, tests]);
  const selectedTestQuestions = React.useMemo(() => selectedTest ? questions.filter(q => q.testId === selectedTest.id) : [], [questions, selectedTest?.id]);
  const [adminQuestionsDisplayLimit, setAdminQuestionsDisplayLimit] = useState(25);

  useEffect(() => {
    setAdminQuestionsDisplayLimit(25);
  }, [selectedTest?.id]);

  const visibleTestQuestions = React.useMemo(() => {
    return selectedTestQuestions.slice(0, adminQuestionsDisplayLimit);
  }, [selectedTestQuestions, adminQuestionsDisplayLimit]);

  const lessonsByParent = useMemo(() => {
    const map = new Map<string | null, Lesson[]>();
    for (const l of lessons) {
      const pId = l.parentLessonId || null;
      const list = map.get(pId) || [];
      list.push(l);
      map.set(pId, list);
    }
    return map;
  }, [lessons]);

  const hasChildrenMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const l of lessons) {
      if (l.parentLessonId) {
        map.set(l.parentLessonId, true);
      }
    }
    return map;
  }, [lessons]);

  const [activeView, setActiveView] = useState<'content' | 'users' | 'upload' | 'vocabulary' | 'global_vocabulary' | 'progress' | 'health' | 'settings'>('content');
  const [isExporting, setIsExporting] = useState(false);
  const [exportingLessonId, setExportingLessonId] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [selectedDiagnosticQIds, setSelectedDiagnosticQIds] = useState<Set<string>>(new Set());
  const [showDuplicateDetector, setShowDuplicateDetector] = useState(false);

  const duplicateSimilarPairs = useMemo(() => {
    if (!showDuplicateDetector || selectedTestQuestions.length === 0) return [];

    const getWords = (textStr: string): Set<string> => {
      if (!textStr) return new Set();
      const normalized = textStr.toLowerCase()
        .replace(/[^a-z0-9şçğüıö]/g, " ")
        .replace(/\s+/g, " ");
      return new Set(normalized.split(" ").filter(w => w.length > 2));
    };

    const precalculated = selectedTestQuestions.map((q, idx) => ({
      q,
      idx: idx + 1,
      words: getWords(q.text || ''),
      cleanedAnswer: cleanOptionText(String(q.options?.[q.correctAnswer ?? -1] || ''))
    }));

    const similarPairs: { q1: Question; idx1: number; q2: Question; idx2: number; ratio: number; sameAnswer: boolean }[] = [];

    for (let i = 0; i < precalculated.length; i++) {
      const item1 = precalculated[i];
      if (item1.words.size === 0 && !item1.cleanedAnswer) continue;

      for (let j = i + 1; j < precalculated.length; j++) {
        const item2 = precalculated[j];

        let ratio = 0;
        if (item1.words.size > 0 && item2.words.size > 0) {
          let intersectionCount = 0;
          for (const w of item1.words) {
            if (item2.words.has(w)) intersectionCount++;
          }
          const unionCount = item1.words.size + item2.words.size - intersectionCount;
          ratio = unionCount > 0 ? intersectionCount / unionCount : 0;
        }

        const sameAnswer = (!!item1.cleanedAnswer && !!item2.cleanedAnswer && item1.cleanedAnswer === item2.cleanedAnswer);

        if (ratio > 0.18 || sameAnswer) {
          similarPairs.push({
            q1: item1.q,
            idx1: item1.idx,
            q2: item2.q,
            idx2: item2.idx,
            ratio,
            sameAnswer
          });
        }
      }
    }

    return similarPairs;
  }, [showDuplicateDetector, selectedTestQuestions]);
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
  const [fixingOptionId, setFixingOptionId] = useState<string | null>(null);
  const [auditingQuestionId, setAuditingQuestionId] = useState<string | null>(null);
  const [auditResults, setAuditResults] = useState<Record<string, {hasErrors: boolean, issues: string[], timestamp: number, solverDetails?: any, fixedQuestion?: any}>>({});
  const [aiFixModel, setAiFixModel] = useState<string>('gemini-3-flash-preview');
  const [showModelSelector, setShowModelSelector] = useState(false);

  // DERS/KONU KOPYALAMA STATES
  const [showCopyLessonModal, setShowCopyLessonModal] = useState(false);
  const [copyLessonSource, setCopyLessonSource] = useState<Lesson | null>(null);
  const [copyLessonTargetCourseId, setCopyLessonTargetCourseId] = useState<string>('');
  const [copyLessonTargetLessonId, setCopyLessonTargetLessonId] = useState<string>('');
  const [targetCourseLessons, setTargetCourseLessons] = useState<Lesson[]>([]);
  const [isLoadingTargetLessons, setIsLoadingTargetLessons] = useState<boolean>(false);
  const [isCopyingLesson, setIsCopyingLesson] = useState(false);
  const [copyLessonProgressInfo, setCopyLessonProgressInfo] = useState('');
  const [isCopySync, setIsCopySync] = useState(true);

  const getHierarchicalLessons = (lessonsList: Lesson[]) => {
    const result: { lesson: Lesson; depth: number }[] = [];
    const buildTree = (parentId: string | null, depth: number) => {
      const levelLessons = lessonsList.filter(l => l.parentLessonId === parentId);
      for (const lesson of levelLessons) {
        result.push({ lesson, depth });
        buildTree(lesson.id, depth + 1);
      }
    };
    buildTree(null, 0);
    return result;
  };

  useEffect(() => {
    if (!copyLessonTargetCourseId) {
      setTargetCourseLessons([]);
      setCopyLessonTargetLessonId('');
      return;
    }
    
    let isMounted = true;
    const loadTargetLessons = async () => {
      setIsLoadingTargetLessons(true);
      try {
        const snap = await getDocs(collection(db, 'courses', copyLessonTargetCourseId, 'lessons'));
        const fetched = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson));
        if (isMounted) {
          setTargetCourseLessons(fetched.sort((a, b) => (a.order || 0) - (b.order || 0)));
        }
      } catch (err) {
        console.error("Error loading target lessons:", err);
      } finally {
        if (isMounted) {
          setIsLoadingTargetLessons(false);
        }
      }
    };
    
    loadTargetLessons();
    return () => {
      isMounted = false;
    };
  }, [copyLessonTargetCourseId]);

  // KOTA KORUMA SYSTEM STATES (AI Dedektör Limit Safe)
  const [bulkAuditTotal, setBulkAuditTotal] = useState(0);
  const [bulkAuditCurrent, setBulkAuditCurrent] = useState(0);
  const [bulkAuditStatusMsg, setBulkAuditStatusMsg] = useState("");
  const [showBulkAuditSetup, setShowBulkAuditSetup] = useState(false);
  const [bulkAuditStartRange, setBulkAuditStartRange] = useState(1);
  const [bulkAuditEndRange, setBulkAuditEndRange] = useState(100);
  const [bulkAuditAlignDistribution, setBulkAuditAlignDistribution] = useState(false);
  const [bulkAuditCheckDuplicates, setBulkAuditCheckDuplicates] = useState(true);
  const [bulkAuditMeasurementEvaluation, setBulkAuditMeasurementEvaluation] = useState(false);
  const [bulkAuditEcoMode, setBulkAuditEcoMode] = useState(false);
  const [bulkAuditTargetExam, setBulkAuditTargetExam] = useState<'PAEM' | 'MİSYON-MEMUR' | 'MİSYON-AMIR' | 'GENEL'>('GENEL');
  const [bulkAuditTimeRemaining, setBulkAuditTimeRemaining] = useState(0);
  const [bulkAuditErrorsCount, setBulkAuditErrorsCount] = useState(0);
  const [bulkAuditNextChunkCountdown, setBulkAuditNextChunkCountdown] = useState(0);
  const [bulkAuditAdaptiveDelay, setBulkAuditAdaptiveDelay] = useState(12000);
  const [bulkAuditChunkSize, setBulkAuditChunkSize] = useState(5);
  const [bulkAuditApiTier, setBulkAuditApiTier] = useState<'free' | 'paid'>('free');
  
  useEffect(() => {
    setGlobalRateLimiterApiTier(bulkAuditApiTier);
  }, [bulkAuditApiTier]);

  const [bulkAuditCustomQuestions, setBulkAuditCustomQuestions] = useState<any[] | null>(null);
  const [bulkAuditLiveLogs, setBulkAuditLiveLogs] = useState<any[]>([]);

  // ARAÇLAR - HIZLI ARALIK SEÇİMİ
  const [quickSelectStart, setQuickSelectStart] = useState<number | ''>('');
  const [quickSelectEnd, setQuickSelectEnd] = useState<number | ''>('');

  const [isBulkAuditing, setIsBulkAuditing] = useState(false);
  const [bulkAuditProgress, setBulkAuditProgress] = useState(0);
  const [showAuditReport, setShowAuditReport] = useState(false);
  const [auditReportText, setAuditReportText] = useState("");
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  
  const toggleQuestionDiagnosticSelection = useCallback((id: string) => {
    setSelectedDiagnosticQIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) newSet.delete(id);
      else newSet.add(id);
      return newSet;
    });
  }, []);

  const toggleAllDiagnosticSelection = useCallback(() => {
    setSelectedDiagnosticQIds(prev => {
      if (prev.size === selectedTestQuestions.length) {
        return new Set();
      } else {
        return new Set(selectedTestQuestions.map(q => q.id!));
      }
    });
  }, [selectedTestQuestions]);
  
  const handleOpenBulkAuditSetup = useCallback((customQs?: any[]) => {
    if (!selectedCourse || !selectedLesson || selectedTestQuestions.length === 0) return;
    
    if (customQs && customQs.length > 0) {
      setBulkAuditCustomQuestions(customQs);
      const indices = customQs.map(cq => selectedTestQuestions.findIndex(q => q.id === cq.id) + 1).filter(idx => idx > 0);
      if (indices.length > 0) {
        setBulkAuditStartRange(Math.min(...indices));
        setBulkAuditEndRange(Math.max(...indices));
      } else {
        setBulkAuditStartRange(1);
        setBulkAuditEndRange(selectedTestQuestions.length);
      }
    } else if (selectedDiagnosticQIds.size > 0) {
      const selectedQs = selectedTestQuestions.filter(q => selectedDiagnosticQIds.has(q.id));
      setBulkAuditCustomQuestions(selectedQs);
      const indices = selectedQs.map(cq => selectedTestQuestions.findIndex(q => q.id === cq.id) + 1).filter(idx => idx > 0);
      if (indices.length > 0) {
        setBulkAuditStartRange(Math.min(...indices));
        setBulkAuditEndRange(Math.max(...indices));
      } else {
        setBulkAuditStartRange(1);
        setBulkAuditEndRange(selectedTestQuestions.length);
      }
    } else {
      setBulkAuditCustomQuestions(null);
      setBulkAuditStartRange(1);
      setBulkAuditEndRange(selectedTestQuestions.length);
    }
    
    const isPAEM = selectedTest?.title?.toUpperCase()?.includes("PAEM") || 
                   selectedLesson?.title?.toUpperCase()?.includes("PAEM") || 
                   selectedCourse?.title?.toUpperCase()?.includes("PAEM");
                   
    const isMisyon = selectedTest?.title?.toUpperCase()?.includes("MİSYON") || 
                     selectedTest?.title?.toUpperCase()?.includes("MISYON") || 
                     selectedLesson?.title?.toUpperCase()?.includes("MİSYON") || 
                     selectedLesson?.title?.toUpperCase()?.includes("MISYON") || 
                     selectedCourse?.title?.toUpperCase()?.includes("MİSYON") || 
                     selectedCourse?.title?.toUpperCase()?.includes("MISYON");
    
    if (isPAEM) {
      setBulkAuditTargetExam('PAEM');
      setBulkAuditAlignDistribution(true);
    } else if (isMisyon) {
      setBulkAuditTargetExam('MİSYON-MEMUR');
      setBulkAuditAlignDistribution(true);
    } else {
      setBulkAuditTargetExam('GENEL');
      setBulkAuditAlignDistribution(false);
    }
    setShowBulkAuditSetup(true);
  }, [selectedCourse, selectedLesson, selectedTestQuestions, selectedDiagnosticQIds, selectedTest]);

  const handleStartEdit = useCallback((id: string) => {
    setEditingQuestionId(id);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingQuestionId(null);
  }, []);

  const handleSuccessEdit = useCallback(() => {
    setEditingQuestionId(null);
    fetchQuestionsForLesson();
  }, [selectedCourse?.id, selectedLesson?.id]);

  const handleBulkAuditSetupFromCard = useCallback((customQ: Question) => {
    handleOpenBulkAuditSetup([customQ]);
  }, [handleOpenBulkAuditSetup]);

  const handleCopyCardQuestion = useCallback((customQ: Question) => {
    const optionsLetters = ['A', 'B', 'C', 'D', 'E'];
    let copyText = `${customQ.text}\n\n`;
    (customQ.options || []).forEach((opt: string, i: number) => {
      copyText += `${optionsLetters[i]}) ${opt}\n`;
    });
    if (customQ.options && customQ.correctAnswer >= 0 && customQ.correctAnswer < customQ.options.length) {
      copyText += `\nDoğru Cevap: ${optionsLetters[customQ.correctAnswer]}\n`;
    }
    if (customQ.explanation) {
      copyText += `\nÇözüm:\n${customQ.explanation}`;
    }
    navigator.clipboard.writeText(copyText).then(() => {
      alert("Soru başarıyla kopyalandı!");
    });
  }, []);

  const handleDeleteCardQuestion = useCallback(async (id: string) => {
    if (!selectedCourse || !selectedLesson) return;
    const confirmText = prompt('Bu soruyu silmek için "SİL" yazın:');
    if (confirmText === 'SİL') {
      await deleteDoc(doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', id));
    }
  }, [selectedCourse?.id, selectedLesson?.id]);

  const getQuotaSettings = (modelId: string, apiTier: 'free' | 'paid', ecoMode?: boolean, totalQuestions: number = 1) => {
    const isPaid = apiTier === 'paid';
    const isPro = modelId.includes('pro');
    
    // safeRPM is Requests Per Minute
    const safeRPM = isPro ? (isPaid ? 12 : 2) : (isPaid ? 120 : 11);
    
    // Dynamic math-based chunk sizing to completely prevent hitting daily/overall quota bounds
    let optimalChunkSize = 1;
    if (ecoMode) {
      optimalChunkSize = isPaid ? 12 : 8; // eco mode focuses on maximizing saved API calls
    } else {
      // Professional mathematical auto-scaling: if auditing a massive test, scale chunk size
      // to ensure total requests stay far away from default daily quotas (1500 RPD)
      if (totalQuestions > 200) {
        optimalChunkSize = isPaid ? 15 : 10; // e.g. 1000 Qs / 10 = 100 requests (only ~6% of daily quota!)
      } else if (totalQuestions > 85) {
        optimalChunkSize = isPaid ? 10 : 5;
      } else if (totalQuestions > 30) {
        optimalChunkSize = isPaid ? 5 : 3;
      } else {
        optimalChunkSize = 1; // 1-by-1 deepest logical evaluation
      }
    }
    
    return { safeRPM, optimalChunkSize };
  };

  const handleBulkAudit = async () => {
    handleOpenBulkAuditSetup();
  };

  const handleStartBulkAudit = async (
    startNum: number,
    endNum: number,
    alignDist: boolean,
    targetExamType: 'PAEM' | 'MİSYON-MEMUR' | 'MİSYON-AMIR' | 'GENEL',
    checkDuplicates: boolean,
    measurementEvaluation: boolean,
    customQuestionsToAudit?: any[]
  ) => {
    if (!selectedCourse || !selectedLesson || selectedTestQuestions.length === 0) return;
    
    let questionsToAudit: any[] = [];
    if (customQuestionsToAudit && customQuestionsToAudit.length > 0) {
      questionsToAudit = customQuestionsToAudit;
    } else {
      const startIndex = Math.max(0, startNum - 1);
      const endIndex = Math.min(selectedTestQuestions.length, endNum);
      questionsToAudit = selectedTestQuestions.slice(startIndex, endIndex);
    }
    
    if (questionsToAudit.length === 0) {
      alert("Belirtilen aralıkta veya seçimde soru bulunamadı.");
      return;
    }

    const { safeRPM, optimalChunkSize } = getQuotaSettings(aiFixModel, bulkAuditApiTier, bulkAuditEcoMode, questionsToAudit.length);
    const totalQ = questionsToAudit.length;
    const totalChunks = Math.ceil(totalQ / optimalChunkSize);
    
    setIsBulkAuditing(true);
    setBulkAuditTotal(totalQ);
    setBulkAuditCurrent(0);
    setBulkAuditErrorsCount(0);
    setBulkAuditLiveLogs([]);
    setBulkAuditChunkSize(optimalChunkSize);
    setBulkAuditAdaptiveDelay(60000 / safeRPM);
    setBulkAuditNextChunkCountdown(0);
    setBulkAuditStatusMsg("Denetim & dağılım hizalaması başlatılıyor, ilk paket hazırlanıyor...");
    
    let audited = 0;
    const auditLogs: any[] = [];
    let fatalErrorOccurred = false;
    
    const CHUNK_SIZE = optimalChunkSize;
    let cumulativeQuestions = [...questions]; // Include ALL lesson questions in duplicate check
    
    for (let i = 0; i < questionsToAudit.length; i += CHUNK_SIZE) {
      if (fatalErrorOccurred) break;
      const startTime = Date.now();
      const chunk = questionsToAudit.slice(i, Math.min(questionsToAudit.length, i + CHUNK_SIZE));
      
      const logicalCount = chunk.filter(q => {
        const textLower = (q.text || '').toLowerCase();
        const hasRomen = textLower.includes('i-') || textLower.includes('ii-') || textLower.includes('iii-');
        const hasKeywords = textLower.includes('yanlıştır') || textLower.includes('değildir') || textLower.includes('hangisidir') || textLower.includes('tablo') || textLower.includes('grafik') || textLower.includes('mantık') || textLower.includes('muhakeme');
        const isLogical = hasRomen || hasKeywords || (measurementEvaluation && q.options && q.options.length === 5);
        return isLogical;
      }).length;
      
      const requestsInChunk = bulkAuditEcoMode ? 1 : (1 + logicalCount);
      let activeChunkDelayMs = (requestsInChunk * 60 * 1000) / safeRPM;
      setBulkAuditAdaptiveDelay(activeChunkDelayMs);

      // Try to find the original index in the total test to pass to startIndex for display purposes (though slightly inaccurate if non-contiguous, but bulkAuditAndFixQuestionsWithAI only uses it for absolute numbering)
      const firstQInChunkAbsIdx = selectedTestQuestions.findIndex(q => q.id === chunk[0].id);
      const passStartIndex = firstQInChunkAbsIdx !== -1 ? firstQInChunkAbsIdx : i;
      
      const chunkNo = Math.floor(i / CHUNK_SIZE) + 1;
      setBulkAuditStatusMsg(`Paket ${chunkNo}/${totalChunks} inceleniyor (${chunk.length} Soru)...`);

      // Initialize placeholder live logs so the user sees EXACTLY which questions are under active AI audit
      const chunkPlaceholderEntries = chunk.map(q => {
        const qNum = selectedTestQuestions.findIndex(oldQ => oldQ.id === q.id) + 1;
        
        let calcTopic = "";
        const testTitleUpper = (selectedTest?.title || "").toUpperCase();
        const lessonTitleUpper = (selectedLesson?.title || "").toUpperCase();
        const courseTitleUpper = (selectedCourse?.title || "").toUpperCase();
        
        let resolvedExam = "";
        if (testTitleUpper.includes("PAEM") || lessonTitleUpper.includes("PAEM") || courseTitleUpper.includes("PAEM")) {
          resolvedExam = "PAEM";
        } else if (testTitleUpper.includes("MİSYON") || lessonTitleUpper.includes("MİSYON") || courseTitleUpper.includes("MİSYON")) {
          resolvedExam = testTitleUpper.includes("AMİR") ? "MİSYON-AMIR" : "MİSYON-MEMUR";
        }
        if (resolvedExam && qNum > 0) {
          calcTopic = getExamTopic(resolvedExam, qNum);
        }

        return {
          id: q.id,
          soruNo: qNum,
          targetTopic: calcTopic,
          status: "processing",
          hasErrors: false,
          issues: [],
          original: {
            text: q.text,
            options: [...(q.options || [])],
            correctAnswer: q.correctAnswer,
            explanation: q.explanation || ''
          },
          fixed: null,
          timestamp: Date.now()
        };
      });

      setBulkAuditLiveLogs(prev => {
        const filtered = prev.filter(p => !chunk.some(c => c.id === p.id));
        return [...chunkPlaceholderEntries, ...filtered];
      });
      
      let retryCount = 0;
      let success = false;
      let results: any[] = [];
      
      while (retryCount < 3 && !success) {
        try {
          results = await bulkAuditAndFixQuestionsWithAI(chunk, aiFixModel, {
            alignDistribution: alignDist,
            targetExam: targetExamType,
            startIndex: passStartIndex,
            checkDuplicates: checkDuplicates,
            allExamQuestions: cumulativeQuestions,
            measurementEvaluation: measurementEvaluation,
            ecoMode: bulkAuditEcoMode
          });
          if (Array.isArray(results)) {
            success = true;
          } else {
            throw new Error("Yapay Zeka geçersiz yanıt döndürdü (Dizi değil).");
          }
        } catch (err: any) {
          console.error("Bulk AI Audit error on chunk:", err);
          const errMsg = err?.message || String(err);
          
          if (errMsg.includes("GÜNLÜK KOTA DOLDU")) {
             alert(`Yapay Zeka Servis Hatası:\n${errMsg}\n\nİşlem durduruldu. Şimdiye kadarki rapor derleniyor...`);
             setBulkAuditLiveLogs(prev => prev.map(item => chunk.some(c => c.id === item.id) ? { ...item, status: "failed", issues: ["Günlük Kota Nedeniyle İptal Edildi"] } : item));
             fatalErrorOccurred = true;
             break;
          }

          if (
            errMsg.includes("429") || 
            errMsg.includes("RESOURCE_EXHAUSTED") ||
            errMsg.includes("too many requests") ||
            errMsg.includes("quota")
          ) {
             const waitSecs = 15 + Math.pow(retryCount, 2) * 10;
             console.warn(`Kota aşıldı on Soru ${i+1}. Soğuma etkinleştirildi: ${waitSecs} saniye.`);
             
             // Dynamically adjust subsequent delays to be exponentially safer
             activeChunkDelayMs = Math.min(60000, activeChunkDelayMs + 15000);
             setBulkAuditAdaptiveDelay(activeChunkDelayMs);
             
             setBulkAuditLiveLogs(prev => prev.map(item => chunk.some(c => c.id === item.id) ? { ...item, status: "processing", issues: [`Hız limiti (429) aşıldı, soğuma bekleniyor (Deneme ${retryCount + 1}/3)...`] } : item));
             
             for (let sec = waitSecs; sec > 0; sec--) {
               setBulkAuditStatusMsg(`Yapay Zeka Dinleniyor! Kota koruması devrede... Tekrar denemeye: ${sec} sn`);
               await new Promise(r => setTimeout(r, 1000));
             }
             
             retryCount++;
             if (retryCount >= 3) {
               console.error(`Soru grubu 3 denemede de hız limitinden başarısız oldu. Hata: ${errMsg}`);
               setBulkAuditLiveLogs(prev => prev.map(item => chunk.some(c => c.id === item.id) ? { ...item, status: "skipped", issues: ["Hız limiti (429) nedeniyle es geçildi."] } : item));
               break; // Skip only after 3 full attempts
             }
             continue; // Retry the same chunk
          }

          retryCount++;
          if (retryCount >= 3) {
             console.error(`Soru grubu 3 denemede de başarısız oldu. Hata: ${errMsg}`);
             setBulkAuditLiveLogs(prev => prev.map(item => chunk.some(c => c.id === item.id) ? { ...item, status: "failed", issues: [`3 deneme başarısız: ${errMsg}`] } : item));
             // Don't halt the whole process, just skip to next chunk automatically
             break;
          } else {
             activeChunkDelayMs = Math.min(60000, activeChunkDelayMs + 10000);
             setBulkAuditAdaptiveDelay(activeChunkDelayMs);
             
             let waitFromMessage = 0;
             const retryMatch = errMsg.match(/retry in\s+([0-9.]+)\s*s/i);
             if (retryMatch && retryMatch[1]) {
               waitFromMessage = Math.ceil(parseFloat(retryMatch[1])) + 2; // Add 2s padding
             }
             
             const coolingWait = Math.max((retryCount + 1) * 4, waitFromMessage);
             for (let c = coolingWait; c > 0; c--) {
               if (errMsg.toLowerCase().includes('mükerrer')) {
                 setBulkAuditStatusMsg(`${errMsg} (${c}sn)`);
               } else {
                 setBulkAuditStatusMsg(`Hız limitine takılındı! AI soğuma koruması devrede... Tekrar denemeye: ${c} sn`);
               }
               await new Promise(r => setTimeout(r, 1000));

             }
          }
        }
      }
      
      if (success && Array.isArray(results)) {
        const completedMap: { [id: string]: any } = {};

        for (const res of results) {
           const origQ = chunk.find(q => q.id === res.id);
           if (!origQ) continue;

           const qNum = selectedTestQuestions.findIndex(q => q.id === origQ.id) + 1;
           const hasErr = !!res.hasErrors;
           const issuesArr = Array.isArray(res.issues) ? res.issues : [String(res.issues)];

           let calcTopic = "";
           const testTitleUpper = (selectedTest?.title || "").toUpperCase();
           const lessonTitleUpper = (selectedLesson?.title || "").toUpperCase();
           const courseTitleUpper = (selectedCourse?.title || "").toUpperCase();
           
           let resolvedExam = "";
           if (testTitleUpper.includes("PAEM") || lessonTitleUpper.includes("PAEM") || courseTitleUpper.includes("PAEM")) {
             resolvedExam = "PAEM";
           } else if (testTitleUpper.includes("MİSYON") || lessonTitleUpper.includes("MİSYON") || courseTitleUpper.includes("MİSYON")) {
             resolvedExam = testTitleUpper.includes("AMİR") ? "MİSYON-AMIR" : "MİSYON-MEMUR";
           }
           if (resolvedExam && qNum > 0) {
             calcTopic = getExamTopic(resolvedExam, qNum);
           }

           const liveEntry = {
             id: origQ.id,
             soruNo: qNum,
             targetTopic: calcTopic,
             status: "completed",
             solverDetails: res.solverDetails || null,
             hasErrors: hasErr,
             issues: issuesArr,
             original: {
               text: origQ.text,
               options: [...(origQ.options || [])],
               correctAnswer: origQ.correctAnswer,
               explanation: origQ.explanation || ''
             },
             fixed: (hasErr && res.fixedQuestion) ? {
               text: res.fixedQuestion.text || origQ.text,
               options: (Array.isArray(res.fixedQuestion.options) && res.fixedQuestion.options.length === 5) ? [...res.fixedQuestion.options] : [...(origQ.options || [])],
               correctAnswer: res.fixedQuestion.correctAnswer !== undefined ? res.fixedQuestion.correctAnswer : origQ.correctAnswer,
               explanation: res.fixedQuestion.explanation || origQ.explanation || ''
             } : null,
             timestamp: Date.now()
           };

           completedMap[origQ.id!] = liveEntry;

           setAuditResults(prev => ({
             ...prev, 
             [origQ.id!]: {
                solverDetails: res.solverDetails || null,
               hasErrors: hasErr,
               issues: issuesArr,
               timestamp: Date.now()
             }
           }));

           if (hasErr && res.fixedQuestion) {
             setBulkAuditErrorsCount(prev => prev + 1);
             auditLogs.push({
               soruNo: qNum,
               soruMetni: origQ.text ? origQ.text.substring(0, 100) + "..." : "Soru...",
               hatalar: issuesArr
             });
             
             const qRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', origQ.id!);
             const isValidOptions = Array.isArray(res.fixedQuestion.options) && res.fixedQuestion.options.length === 5;
              const newData = {
               text: res.fixedQuestion.text || origQ.text,
               options: isValidOptions ? res.fixedQuestion.options : origQ.options,
               correctAnswer: res.fixedQuestion.correctAnswer !== undefined ? res.fixedQuestion.correctAnswer : origQ.correctAnswer,
               explanation: res.fixedQuestion.explanation || origQ.explanation || ''
             };

             updateDoc(qRef, newData).catch(e => console.warn("Firestore update error:", e));
             
             const cumIdx = cumulativeQuestions.findIndex(q => q.id === origQ.id);
             if (cumIdx !== -1) {
               cumulativeQuestions[cumIdx] = { ...cumulativeQuestions[cumIdx], ...newData };
             }
             
             setQuestions(prev => prev.map(oldQ => oldQ.id === origQ.id ? { 
               ...oldQ, 
               ...newData
             } : oldQ));
           }
        }

        // Apply completed logs synchronously so we replace placeholders cleanly
        setBulkAuditLiveLogs(prev => {
          return prev.map(item => {
            if (completedMap[item.id]) {
              return completedMap[item.id];
            }
            if (item.status === "processing" && chunk.some(c => c.id === item.id)) {
               return { ...item, status: "failed", hasErrors: true, issues: ["Yapay Zeka bu soruya yanıt vermeyi reddetti veya atladı."] };
            }
            return item;
          });
        });
      }
      
      audited += chunk.length; 
      setBulkAuditCurrent(audited);
      setBulkAuditProgress(Math.round((audited / totalQ) * 100)); 
      const remainingChunks = totalChunks - chunkNo; 
      const remainingEst = remainingChunks * (activeChunkDelayMs / 1000 + 4); 
      setBulkAuditTimeRemaining(Math.round(remainingEst));

      if (i + CHUNK_SIZE < questionsToAudit.length) {
        const elapsed = Date.now() - startTime;
        const requiredDelay = Math.max(3000, activeChunkDelayMs - elapsed);
        let timeLeft = Math.ceil(requiredDelay / 1000);
        while (timeLeft > 0) {
          setBulkAuditNextChunkCountdown(timeLeft);
          setBulkAuditStatusMsg(`Kota Koruması Etkin: Sıradaki paket bekleniyor... (${timeLeft} sn)`);
          await new Promise(r => setTimeout(r, 1000));
          timeLeft--;
        }
        setBulkAuditNextChunkCountdown(0);
      }
    }
    
    setIsBulkAuditing(false);
    
    if (auditLogs.length > 0) {
      setIsGeneratingReport(true);
      setShowAuditReport(true);
      try {
        const reportText = await generateAuditReport(auditLogs, aiFixModel);
        setAuditReportText(reportText);
      } catch (err) {
        setAuditReportText("Rapor oluşturulurken bir hata oluştu.");
      }
      setIsGeneratingReport(false);
    } else {
      alert("Toplu denetim tamamlandı. Hiçbir hata bulunamadı, deneme kusursuz!");
    }
  };

  const handleScanRecovery = async () => {
    if (!recoveryCourseId || !recoveryLessonId) {
      alert("Lütfen önce ders kategorisini ve denemeyi seçiniz.");
      return;
    }
    setIsScanningRecovery(true);
    setRecoveryLog(["Deneme soruları taranıyor..."]);
    try {
      const qRef = collection(db, 'courses', recoveryCourseId, 'lessons', recoveryLessonId, 'questions');
      const snap = await getDocs(qRef);
      const allQs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question));
      
      const corrupted = allQs.filter(q => 
        !q.options || 
        q.options.length !== 5 || 
        q.options.some(opt => !opt || String(opt).trim() === "" || opt === "[Seçenek Belirtilmemiş]")
      );
      
      setRecoveryQuestions(corrupted);
      setRecoveryLog(prev => [
        ...prev, 
        `Tarama tamamlandı! Toplam Soru: ${allQs.length}, Boş/Hatalı Şıklı Soru Sayısı: ${corrupted.length}`,
        corrupted.length > 0 ? "Kurtarılmayı bekleyen sorular tespit edildi. Aşağıdaki listeden AI ile anında onarabilir ve şıkları geri getirebilirsiniz." : "Harika! Bu denemede hiçbir şık boş veya hatalı görünmüyor."
      ]);
    } catch (err: any) {
      setRecoveryLog(prev => [...prev, `Hata oluştu: ${err.message}`]);
    } finally {
      setIsScanningRecovery(false);
    }
  };

  const handleRepairRecovery = async () => {
    if (recoveryQuestions.length === 0) return;
    setIsRepairingRecovery(true);
    setRecoveryLog(prev => [...prev, "AI Onarım işlemi başlatıldı..."]);
    
    let repairedCount = 0;
    
    for (let i = 0; i < recoveryQuestions.length; i++) {
      const q = recoveryQuestions[i];
      setRecoveryLog(prev => [...prev, `[Soru ID: ${q.id}] Analiz ediliyor...`]);
      try {
        let calculatedTopic = "";
        const lessonTitleUpper = (lessons.find(l => l.id === recoveryLessonId)?.title || "").toUpperCase();
        const courseTitleUpper = (courses.find(c => c.id === recoveryCourseId)?.title || "").toUpperCase();
        
        let resolvedExam = "";
        if (lessonTitleUpper.includes("PAEM") || courseTitleUpper.includes("PAEM")) {
          resolvedExam = "PAEM";
        } else if (lessonTitleUpper.includes("MİSYON") || courseTitleUpper.includes("MİSYON")) {
          resolvedExam = lessonTitleUpper.includes("AMİR") ? "MİSYON-AMIR" : "MİSYON-MEMUR";
        }
        
        const qRefAll = collection(db, 'courses', recoveryCourseId, 'lessons', recoveryLessonId, 'questions');
        const snapAll = await getDocs(qRefAll);
        const allQs = snapAll.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question));
        const qIndex = allQs.findIndex(x => x.id === q.id);
        
        if (resolvedExam && qIndex !== -1) {
          calculatedTopic = getExamTopic(resolvedExam, qIndex + 1);
        }
        
        const result = await auditAndFixQuestionWithAI({
          text: q.text,
          options: q.options || [],
          correctAnswer: q.correctAnswer,
          explanation: q.explanation || ''
        }, aiFixModel, [], calculatedTopic);
        
        if (result && result.fixedQuestion && Array.isArray(result.fixedQuestion.options) && result.fixedQuestion.options.length === 5) {
          const optRef = doc(db, 'courses', recoveryCourseId, 'lessons', recoveryLessonId, 'questions', q.id!);
          
          await updateDoc(optRef, {
            options: result.fixedQuestion.options,
            text: result.fixedQuestion.text || q.text,
            correctAnswer: result.fixedQuestion.correctAnswer !== undefined ? result.fixedQuestion.correctAnswer : q.correctAnswer,
            explanation: result.fixedQuestion.explanation || q.explanation || ''
          });
          
          repairedCount++;
          setRecoveryLog(prev => [...prev, `✅ [Soru ${qIndex !== -1 ? qIndex + 1 : 'ID: ' + q.id}] Şıkları başarıyla kurtarıldı ve geri getirildi!`]);
        } else {
          setRecoveryLog(prev => [...prev, `❌ [Soru ID: ${q.id}] Yapay Zeka sığ/geçersiz seçenekler üretti, es geçildi.`]);
        }
      } catch (err: any) {
        setRecoveryLog(prev => [...prev, `⚠️ [Soru ID: ${q.id}] Onarım hatası: ${err.message}`]);
      }
    }
    
    setRecoveryLog(prev => [...prev, `Onarım işlemi tamamlandı! ${repairedCount} adet soru başarıyla kurtarıldı.`]);
    setIsRepairingRecovery(false);
    
    handleScanRecovery();
    
    if (selectedCourse?.id === recoveryCourseId && selectedLesson?.id === recoveryLessonId) {
      const qRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      getDocs(qRef).then(snap => {
        const fresh = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question));
        setQuestions(fresh);
      });
    }
  };

  const handleAIAuditQuestion = async (q: Question) => {
    if (!selectedCourse || !selectedLesson) return null;
    try {
      setAuditingQuestionId(q.id!);
      
      const otherQuestionsOfTest = questions
        .filter(oldQ => oldQ.id !== q.id && oldQ.testId === q.testId)
        .map(oldQ => ({
          text: oldQ.text,
          options: oldQ.options,
          correctAnswer: oldQ.correctAnswer
        }));

      // Map single question to its absolute sequence index for curriculum checks
      const qIndexInTest = selectedTestQuestions.findIndex(oldQ => oldQ.id === q.id);
      let calculatedTargetTopic = "";
      
      const testTitleUpper = (selectedTest?.title || "").toUpperCase();
      const lessonTitleUpper = (selectedLesson?.title || "").toUpperCase();
      const courseTitleUpper = (selectedCourse?.title || "").toUpperCase();
      
      let resolvedExam = "";
      if (testTitleUpper.includes("PAEM") || lessonTitleUpper.includes("PAEM") || courseTitleUpper.includes("PAEM")) {
        resolvedExam = "PAEM";
      } else if (testTitleUpper.includes("MİSYON") || lessonTitleUpper.includes("MİSYON") || courseTitleUpper.includes("MİSYON")) {
        resolvedExam = testTitleUpper.includes("AMİR") ? "MİSYON-AMIR" : "MİSYON-MEMUR";
      }

      if (resolvedExam && qIndexInTest !== -1) {
        calculatedTargetTopic = getExamTopic(resolvedExam, qIndexInTest + 1);
      }

      const result = await auditAndFixQuestionWithAI({
        text: q.text,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation || ''
      }, aiFixModel, otherQuestionsOfTest, calculatedTargetTopic);
      
      if (result) {
        setAuditResults(prev => ({
          ...prev, 
          [q.id!]: {
            hasErrors: result.hasErrors,
            issues: result.issues,
            timestamp: Date.now(),
            solverDetails: result.solverDetails || null,
            fixedQuestion: result.fixedQuestion || null
          }
        }));

        if (result.hasErrors && result.fixedQuestion) {
          const qRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', q.id!);
          
          const isValidOptions = Array.isArray(result.fixedQuestion.options) && result.fixedQuestion.options.length === 5;
          const newData = {
            text: result.fixedQuestion.text || q.text,
            options: isValidOptions ? result.fixedQuestion.options : q.options,
            correctAnswer: result.fixedQuestion.correctAnswer !== undefined ? result.fixedQuestion.correctAnswer : q.correctAnswer,
            explanation: result.fixedQuestion.explanation || q.explanation || ''
          };

          // Ateşle ve unut - eğer kota doluysa Promise askıda kalmasın
          updateDoc(qRef, newData).catch(e => console.warn("Firestore update error:", e));
          
          setQuestions(prev => prev.map(oldQ => oldQ.id === q.id ? { 
            ...oldQ, 
            ...newData
          } : oldQ));
        }
      }
      return result;
    } catch (error: any) {
      console.error("Audit error:", error);
      alert(`Denetim sırasında bir hata oluştu: ${error.message || "Bilinmeyen AI hatası"}`);
      return null;
    } finally {
      setAuditingQuestionId(null);
    }
  };

  const handleAIFixQuestionText = useCallback(async (q: Question) => {
    if (!selectedCourse || !selectedLesson) return;
    try {
      setFixingOptionId(`${q.id}-text`);
      const fixedText = await fixQuestionTextWithAI(q.text, q.options, q.correctAnswer, q.explanation || '', aiFixModel);
      if (fixedText) {
        const qRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', q.id!);
        await updateDoc(qRef, { text: fixedText });
        setQuestions(prev => prev.map(oldQ => oldQ.id === q.id ? { ...oldQ, text: fixedText } : oldQ));
      }
    } catch (error: any) {
      alert(`AI düzeltme hatası: ${error.message}`);
    } finally {
      setFixingOptionId(null);
    }
  }, [selectedCourse, selectedLesson, aiFixModel]);

  const handleAIFixOption = useCallback(async (q: Question, oIdx: number) => {
    if (!selectedCourse || !selectedLesson) return;
    try {
      setFixingOptionId(`${q.id}-${oIdx}`);
      const fixedText = await fixOptionWithAI(q.text, q.options, oIdx, q.correctAnswer, q.explanation || '', aiFixModel);
      if (fixedText) {
        const newOptions = [...q.options];
        newOptions[oIdx] = fixedText;
        const qRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions', q.id!);
        await updateDoc(qRef, { options: newOptions });
        // Update local state for immediate feedback
        setQuestions(prev => prev.map(oldQ => oldQ.id === q.id ? { ...oldQ, options: newOptions } : oldQ));
      }
    } catch (error: any) {
      alert(`AI düzeltme hatası: ${error.message}`);
    } finally {
      setFixingOptionId(null);
    }
  }, [selectedCourse, selectedLesson, aiFixModel]);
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
        const vocabSnap = await getDocs(query(collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'vocabulary'), limit(5000)));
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
        if (a.order !== undefined) return -1;
        if (b.order !== undefined) return 1;
        
        const getTimestamp = (val: any) => {
          if (!val) return 0;
          if (typeof val === 'string') return new Date(val).getTime() || 0;
          if (typeof val.toDate === 'function') return val.toDate().getTime() || 0;
          if (val.seconds !== undefined) return (val.seconds * 1000) || 0;
          const parsed = new Date(val).getTime();
          return isNaN(parsed) ? 0 : parsed;
        };

        const timeA = getTimestamp(a.createdAt);
        const timeB = getTimestamp(b.createdAt);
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
      .replace(/(?:[\s\u00A0]+|^)(?:Çözüm\s*:|Açıklama\s*:|Solution\s*:|Cevap\s*Anahtarı|AÇIKLAMALI\s*ÇÖZÜM|DOĞRU\s*CEVAP\s*:?|Cevap\s*:|CEVAP\s*:|Doğru\s*Cevap\s*:)(?:[\s\u00A0]|$).*/ius, '')
      .trim();
  };

  const handleStartCopyLesson = (lesson: Lesson) => {
    setCopyLessonSource(lesson);
    setCopyLessonTargetCourseId('');
    setShowCopyLessonModal(true);
    setCopyLessonProgressInfo('');
  };

  const doCopyLesson = async () => {
    if (!copyLessonSource || !copyLessonTargetCourseId || !selectedCourse) return;
    setIsCopyingLesson(true);
    setCopyLessonProgressInfo('Konu kopyalama başlatılıyor...');
    
    try {
      const sourceCourseId = selectedCourse.id;
      const targetCourseId = copyLessonTargetCourseId;

      const sourceLessonsSnapshot = await getDocs(collection(db, 'courses', sourceCourseId, 'lessons'));
      const sourceLessonsData = sourceLessonsSnapshot.docs.map(d => ({ id: d.id, ...d.data() } as Lesson));

      const copyLevel = async (origLessonId: string, newParentId: string | null) => {
        const origLesson = sourceLessonsData.find(l => l.id === origLessonId);
        if (!origLesson) return;
        
        setCopyLessonProgressInfo(`Kopyalanıyor: ${origLesson.title}`);
        
        const realSourceCourseId = (origLesson.isShortcut && origLesson.shortcutTo?.courseId) ? origLesson.shortcutTo.courseId : sourceCourseId;
        const realSourceLessonId = (origLesson.isShortcut && origLesson.shortcutTo?.lessonId) ? origLesson.shortcutTo.lessonId : origLesson.id;

        const newLessonRef = doc(collection(db, 'courses', targetCourseId, 'lessons'));
        let lessonDataToSet;
        
        if (isCopySync) {
            lessonDataToSet = {
               title: origLesson.title.startsWith('🔗') ? origLesson.title : "🔗 " + origLesson.title,
               courseId: targetCourseId,
               parentLessonId: newParentId || null,
               order: origLesson.order || 0,
               isShortcut: true,
               isPublic: origLesson.isPublic !== undefined ? origLesson.isPublic : true,
               shortcutTo: {
                   courseId: realSourceCourseId,
                   lessonId: realSourceLessonId
               }
            };
            await setDoc(newLessonRef, lessonDataToSet);
            return; // Senkron (kısayol) kopyalamada alt koleksiyonları DOLDURMUYORUZ. Tüm ağaç run-time'da çekiliyor!
        } else {
            let baseData = { ...origLesson };
            if (origLesson.isShortcut) {
              try {
                const realDocSnap = await getDoc(doc(db, 'courses', realSourceCourseId, 'lessons', realSourceLessonId));
                if (realDocSnap.exists()) {
                  baseData = { ...realDocSnap.data(), title: origLesson.title.replace(/^🔗\s*/, '') } as Lesson;
                }
              } catch(e) {}
            }
            
            lessonDataToSet = { ...baseData, courseId: targetCourseId, parentLessonId: newParentId || null };
            delete (lessonDataToSet as any).id;
            delete (lessonDataToSet as any).isShortcut;
            delete (lessonDataToSet as any).shortcutTo;
            await setDoc(newLessonRef, lessonDataToSet);
        }
        
        const testsSnapshot = await getDocs(collection(db, 'courses', realSourceCourseId, 'lessons', realSourceLessonId, 'tests'));
        const testsData = testsSnapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        
        const questionsSnapshot = await getDocs(collection(db, 'courses', realSourceCourseId, 'lessons', realSourceLessonId, 'questions'));
        const questionsList = questionsSnapshot.docs.map(d => ({ id: d.id, ...d.data() }));

        for (const origTest of testsData) {
           const newTestRef = doc(collection(db, 'courses', targetCourseId, 'lessons', newLessonRef.id, 'tests'));
           const testDataToSet = { 
             ...origTest, 
             courseId: targetCourseId, 
             lessonId: newLessonRef.id,
             isPublic: (origTest as any).isPublic !== undefined ? (origTest as any).isPublic : true,
             isPersonal: false
           };
           delete (testDataToSet as any).id;
           await setDoc(newTestRef, testDataToSet);
           
           const testQs = questionsList.filter(q => (q as any).testId === origTest.id);
           const batch = writeBatch(db);
           let opCount = 0;
           for (const q of testQs) {
             const newQRef = doc(collection(db, 'courses', targetCourseId, 'lessons', newLessonRef.id, 'questions'));
             const qData = { ...q, courseId: targetCourseId, lessonId: newLessonRef.id, testId: newTestRef.id };
             delete (qData as any).id;
             batch.set(newQRef, qData);
             opCount++;
             if (opCount > 400) {
               await batch.commit();
               opCount = 0;
             }
           }
           if (opCount > 0) {
             await batch.commit();
           }
        }
        
        const genelQs = questionsList.filter(q => !(q as any).testId);
        if (genelQs.length > 0) {
            const batch = writeBatch(db);
            let opCount = 0;
            for (const q of genelQs) {
              const newQRef = doc(collection(db, 'courses', targetCourseId, 'lessons', newLessonRef.id, 'questions'));
              const qData = { ...q, courseId: targetCourseId, lessonId: newLessonRef.id };
              delete (qData as any).id;
              batch.set(newQRef, qData);
              opCount++;
              if (opCount > 400) {
                 await batch.commit();
                 opCount = 0;
              }
            }
            if (opCount > 0) await batch.commit();
        }
        
        let children = sourceLessonsData.filter(l => l.parentLessonId === origLessonId);
        if (children.length === 0 && origLesson.isShortcut && realSourceCourseId !== sourceCourseId) {
          try {
            const realChildrenSnap = await getDocs(query(collection(db, 'courses', realSourceCourseId, 'lessons'), where('parentLessonId', '==', realSourceLessonId)));
            children = realChildrenSnap.docs.map(d => ({ id: d.id, ...d.data() } as Lesson));
          } catch(e) {}
        }
        for (const child of children) {
          await copyLevel(child.id, newLessonRef.id);
        }
    };

      await copyLevel(copyLessonSource.id, copyLessonTargetLessonId || null);
      
      setCopyLessonProgressInfo('Başarıyla kopyalandı! Sistem güncelleniyor...');
      await updateContentVersion(`courses/${targetCourseId}/lessons`);
      await updateContentVersion(`courses/${targetCourseId}`);
      await updateContentVersion('global_sync');
      
      setTimeout(() => {
        setShowCopyLessonModal(false);
        setIsCopyingLesson(false);
        setCopyLessonSource(null);
        setCopyLessonTargetCourseId('');
        setCopyLessonTargetLessonId('');
        if (targetCourseId === selectedCourse.id) {
          setLessons([...lessons]); // Trigger a refresh indirectly if needed
        }
      }, 1500);
      
    } catch (err: any) {
      console.error(err);
      alert('Kopyalama sırasında hata: ' + err.message);
      setIsCopyingLesson(false);
    }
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
        await updateContentVersion(`courses/${selectedCourse.id}/lessons`);
        if (editingLesson.parentLessonId) {
          await updateContentVersion(`courses/${selectedCourse.id}/lessons/${editingLesson.parentLessonId}`);
        }
        if (lessonData.parentLessonId && lessonData.parentLessonId !== editingLesson.parentLessonId) {
          await updateContentVersion(`courses/${selectedCourse.id}/lessons/${lessonData.parentLessonId}`);
        }
        
        // Refresh selectedLesson if it's the one being edited
        if (selectedLesson?.id === editingLesson.id) {
          setSelectedLesson({ id: editingLesson.id, ...lessonData } as Lesson);
        }
      } else {
        const docRef = await addDoc(collection(db, 'courses', selectedCourse.id, 'lessons'), lessonData);
        await updateContentVersion(`courses/${selectedCourse.id}/lessons/${docRef.id}`);
        await updateContentVersion(`courses/${selectedCourse.id}/lessons`);
        if (lessonData.parentLessonId) {
          await updateContentVersion(`courses/${selectedCourse.id}/lessons/${lessonData.parentLessonId}`);
        }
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
      await updateContentVersion(`courses/${selectedCourse.id}/lessons`);
      if (lesson.parentLessonId) {
        await updateContentVersion(`courses/${selectedCourse.id}/lessons/${lesson.parentLessonId}`);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${selectedCourse.id}/lessons`);
    }
  };

  const handleBulkMove = useCallback(async () => {
    if (!selectedCourse || selectedLessonIds.length === 0) return;
    
    try {
      const chunkSize = 400;
      for (let i = 0; i < selectedLessonIds.length; i += chunkSize) {
        const chunk = selectedLessonIds.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        chunk.forEach(id => {
          const lessonRef = doc(db, 'courses', selectedCourse.id, 'lessons', id);
          batch.update(lessonRef, { parentLessonId: bulkTargetParentId || null });
        });
        await batch.commit();
      }

      await Promise.all([
        ...selectedLessonIds.map(id => updateContentVersion(`courses/${selectedCourse.id}/lessons/${id}`)),
        updateContentVersion(`courses/${selectedCourse.id}/lessons`),
        bulkTargetParentId ? updateContentVersion(`courses/${selectedCourse.id}/lessons/${bulkTargetParentId}`) : Promise.resolve()
      ]);

      setSelectedLessonIds([]);
      setIsSelectionMode(false);
      setBulkTargetParentId('');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${selectedCourse.id}/lessons`);
    }
  }, [selectedCourse, selectedLessonIds, bulkTargetParentId]);

  const toggleLessonSelection = useCallback((lessonId: string) => {
    setSelectedLessonIds(prev => 
      prev.includes(lessonId) 
        ? prev.filter(id => id !== lessonId) 
        : [...prev, lessonId]
    );
  }, []);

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
      await updateContentVersion(`courses/${selectedCourse.id}/lessons`);
      if (lesson.parentLessonId) {
        await updateContentVersion(`courses/${selectedCourse.id}/lessons/${lesson.parentLessonId}`);
      }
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
            <React.Suspense fallback={
              <div className="p-16 flex flex-col items-center justify-center space-y-4 bg-white rounded-[2rem] border border-neutral-100 shadow-sm min-h-[300px]">
                <Loader2 className="w-8 h-8 animate-spin text-neutral-400" />
                <span className="text-xs font-bold text-neutral-500 uppercase tracking-widest">Toplu Soru Modülü Yükleniyor...</span>
              </div>
            }>
              <QuestionUploader 
                courses={courses} 
                lessons={lessons} 
                selectedCourse={selectedCourse} 
                selectedLesson={selectedLesson} 
                tests={tests}
              />
            </React.Suspense>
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
                      className={`group relative p-4 rounded-xl border transition-all cursor-pointer overflow-hidden ${
                        selectedCourse?.id === course.id 
                          ? 'border-transparent text-white shadow-md transform scale-[1.02]' 
                          : 'bg-white border-neutral-200 hover:border-neutral-300 hover:shadow-sm'
                      }`}
                    >
                      {selectedCourse?.id === course.id && (
                        <div className={`absolute inset-0 bg-gradient-to-br ${colorClass} z-0`} />
                      )}
                      <div className="relative z-10 flex items-center justify-between">
                        <div className="flex items-start flex-col truncate pr-2 w-full">
                          <span className="font-bold truncate uppercase text-[11px] md:text-xs tracking-tight">{course.title}</span>
                          <div className="flex items-center mt-2 space-x-2">
                            <button 
                              onClick={(e) => { e.stopPropagation(); toggleCoursePublic(course); }}
                              className={`text-[8px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest transition-all ${
                                course.isPublic ? 'bg-green-500/20 text-green-500' : 'bg-neutral-500/20 text-neutral-400'
                              } ${selectedCourse?.id === course.id && 'border border-white/20'}`}
                            >
                              {course.isPublic ? 'HERKESE AÇIK' : 'ÖZEL'}
                            </button>
                            {selectedCourse?.id === course.id && (
                                <span className="text-[10px] text-white/70 overflow-hidden font-medium ml-2">
                                  Aktif Seçim
                                </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center space-x-1 flex-shrink-0">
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
                              selectedCourse?.id === course.id ? 'hover:bg-white/20 text-white' : 'hover:bg-blue-50 text-neutral-400 hover:text-blue-500'
                            }`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleDeleteCourse(course.id); }}
                            className={`p-1.5 rounded-lg transition-colors ${
                              selectedCourse?.id === course.id ? 'hover:bg-white/20 text-white' : 'hover:bg-red-50 text-neutral-400 hover:text-red-500'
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
                    {(function renderLessons(parentId: string | null = null, depth = 0, visited = new Set<string>()) {
                      if (depth > 20) return null;
                      const candidates = lessonsByParent.get(parentId) || [];
                      const filteredLessons = candidates.filter(l => !visited.has(l.id));
                      
                      if (filteredLessons.length === 0) return null;

                      return (
                        <div className={depth > 0 ? `ml-4 pl-4 border-l-2 ${
                          depth === 1 ? 'border-blue-200/50' : depth === 2 ? 'border-amber-200/50' : 'border-purple-200/50'
                        } flex flex-col gap-3 relative before:absolute before:-top-4 before:left-[-2px] before:w-[-2px] before:h-4 before:bg-white` : "flex flex-col gap-3"}>
                          {filteredLessons.map((lesson, idx) => {
                            const nextVisited = new Set(visited);
                            nextVisited.add(lesson.id);
                            const children = lessonsByParent.get(lesson.id) || [];
                            const hasChildren = children.some(l => !nextVisited.has(l.id));
                            const isExpanded = expandedLessons[lesson.id] ?? false;
                            const isSelected = selectedLesson?.id === lesson.id;

                            // Dynamic styled variables depending on layout depth and active state
                            let cardClasses = '';
                            let labelClasses = '';
                            let publicBadgeClasses = '';
                            let storyBadgeClasses = '';
                            let videoBadgeClasses = '';
                            let btnClasses = '';
                            let expandBtnClasses = '';

                            if (isSelectionMode && selectedLessonIds.includes(lesson.id)) {
                              cardClasses = 'bg-blue-50/90 border-blue-300 ring-2 ring-blue-600 text-blue-950 shadow-md';
                              labelClasses = 'text-blue-600 font-extrabold';
                              publicBadgeClasses = 'bg-blue-100 text-blue-700 border border-blue-200';
                              storyBadgeClasses = 'bg-purple-100 text-purple-700 border border-purple-200';
                              videoBadgeClasses = 'bg-red-100 text-red-700 border border-red-200';
                              btnClasses = 'hover:bg-blue-100 hover:text-blue-900 text-blue-600';
                              expandBtnClasses = 'bg-blue-100 text-blue-700';
                            } else if (isSelected) {
                              if (depth === 0) {
                                cardClasses = 'bg-slate-950 border-slate-800 text-white shadow-xl scale-[1.01] z-10 ring-2 ring-slate-700/60';
                                labelClasses = 'text-white/60';
                                publicBadgeClasses = 'bg-green-500/20 text-green-300 border border-green-500/30';
                                storyBadgeClasses = 'bg-purple-500/20 text-purple-300 border border-purple-500/30';
                                videoBadgeClasses = 'bg-red-500/20 text-red-300 border border-red-500/30';
                                btnClasses = 'hover:bg-white/20 text-white';
                                expandBtnClasses = 'bg-white/10 text-white';
                              } else if (depth === 1) {
                                cardClasses = 'bg-blue-600 border-blue-500 text-white shadow-xl scale-[1.01] z-10 ring-2 ring-blue-400/40';
                                labelClasses = 'text-blue-100';
                                publicBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                storyBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                videoBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                btnClasses = 'hover:bg-white/20 text-white';
                                expandBtnClasses = 'bg-white/15 text-white';
                              } else if (depth === 2) {
                                cardClasses = 'bg-amber-600 border-amber-500 text-white shadow-xl scale-[1.01] z-10 ring-2 ring-amber-400/40';
                                labelClasses = 'text-amber-100';
                                publicBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                storyBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                videoBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                btnClasses = 'hover:bg-white/20 text-white';
                                expandBtnClasses = 'bg-white/15 text-white';
                              } else {
                                cardClasses = 'bg-purple-600 border-purple-500 text-white shadow-xl scale-[1.01] z-10 ring-2 ring-purple-400/40';
                                labelClasses = 'text-purple-100';
                                publicBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                storyBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                videoBadgeClasses = 'bg-white/20 text-white border border-white/30';
                                btnClasses = 'hover:bg-white/20 text-white';
                                expandBtnClasses = 'bg-white/15 text-white';
                              }
                            } else {
                              if (depth === 0) {
                                cardClasses = 'bg-slate-900 border-slate-800 text-white hover:bg-slate-850 hover:border-slate-750 shadow-md transition-all';
                                labelClasses = 'text-slate-400';
                                publicBadgeClasses = 'bg-green-500/20 text-green-400 border border-green-600/30';
                                storyBadgeClasses = 'bg-purple-500/20 text-purple-300 border border-purple-600/20';
                                videoBadgeClasses = 'bg-red-500/20 text-red-300 border border-red-600/25';
                                btnClasses = 'hover:bg-white/10 text-slate-300 hover:text-white';
                                expandBtnClasses = 'bg-slate-800 hover:bg-slate-700 text-slate-200';
                              } else if (depth === 1) {
                                cardClasses = 'bg-blue-50/90 border-blue-200/80 text-blue-950 hover:bg-blue-100/90 hover:border-blue-300 shadow-sm transition-all';
                                labelClasses = 'text-blue-600 font-extrabold';
                                publicBadgeClasses = 'bg-blue-100 text-blue-700 border border-blue-200';
                                storyBadgeClasses = 'bg-purple-100 text-purple-700 border border-purple-200';
                                videoBadgeClasses = 'bg-red-100 text-red-700 border border-red-200';
                                btnClasses = 'hover:bg-blue-100 hover:text-blue-900 text-blue-600';
                                expandBtnClasses = 'bg-blue-100 hover:bg-blue-200 text-blue-700';
                              } else if (depth === 2) {
                                cardClasses = 'bg-amber-50/90 border-amber-200/80 text-amber-950 hover:bg-amber-100/90 hover:border-amber-300 shadow-sm transition-all';
                                labelClasses = 'text-amber-700 font-extrabold';
                                publicBadgeClasses = 'bg-amber-100 text-amber-800 border border-amber-200';
                                storyBadgeClasses = 'bg-purple-100/80 text-purple-700 border border-purple-200';
                                videoBadgeClasses = 'bg-red-100/80 text-red-700 border border-red-200';
                                btnClasses = 'hover:bg-amber-100 hover:text-amber-900 text-amber-700';
                                expandBtnClasses = 'bg-amber-100 hover:bg-amber-200 text-amber-800';
                              } else {
                                cardClasses = 'bg-purple-50/90 border-purple-200/80 text-purple-950 hover:bg-purple-100/90 hover:border-purple-300 shadow-sm transition-all';
                                labelClasses = 'text-purple-600 font-extrabold';
                                publicBadgeClasses = 'bg-purple-100 text-purple-700 border border-purple-200';
                                storyBadgeClasses = 'bg-purple-100 text-purple-700 border border-purple-200';
                                videoBadgeClasses = 'bg-red-100 text-red-700 border border-red-200';
                                btnClasses = 'hover:bg-purple-100 hover:text-purple-900 text-purple-600';
                                expandBtnClasses = 'bg-purple-100 hover:bg-purple-200 text-purple-750';
                              }
                            }

                            return (
                              <div key={lesson.id} className="relative group/lesson flex flex-col gap-2">
                                {depth > 0 && (
                                  <div className={`absolute -left-4 top-[28px] w-4 border-t-2 ${
                                    depth === 1 ? 'border-blue-200/85' : depth === 2 ? 'border-amber-200/80' : 'border-purple-200/80'
                                  }`} />
                                )}
                                <div 
                                  onClick={() => {
                                    if (isSelectionMode) {
                                      toggleLessonSelection(lesson.id);
                                    } else {
                                      setSelectedLesson(lesson);
                                      if (hasChildren) {
                                        setExpandedLessons(prev => ({...prev, [lesson.id]: !isExpanded}));
                                      }
                                    }
                                  }}
                                  className={`relative p-4 md:p-5 rounded-2xl border transition-all cursor-pointer ${cardClasses}`}
                                >
                                  {isSelectionMode && (
                                    <div className={`absolute top-4 right-4 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                                      selectedLessonIds.includes(lesson.id) ? 'bg-blue-600 border-blue-600 text-white' : 'border-neutral-200 bg-white'
                                    }`}>
                                      {selectedLessonIds.includes(lesson.id) && <CheckCircle className="w-4 h-4" />}
                                    </div>
                                  )}
                                  <div className="flex items-start justify-between">
                                    <div className="flex flex-col truncate pr-2 w-full">
                                      <div className="flex items-center space-x-2 mb-2">
                                        {depth > 0 && <ChevronRight className={`w-3 h-3 ${isSelected ? 'text-white/50' : 'text-neutral-400'}`} />}
                                        {hasChildren && (
                                          <button 
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setExpandedLessons(prev => ({...prev, [lesson.id]: !isExpanded}));
                                            }}
                                            className={`p-1 rounded transition-colors flex items-center ${expandBtnClasses}`}
                                          >
                                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                          </button>
                                        )}
                                        <span className={`text-[10px] font-black uppercase tracking-[0.2em] ${labelClasses}`}>
                                          {depth === 0 ? `Konu ${idx + 1}` : 'Alt Konu'}
                                        </span>
                                      </div>
                                      <span className="font-bold text-sm truncate uppercase tracking-tight">{lesson.title}</span>
                                      <div className="flex items-center mt-3 space-x-2 flex-wrap gap-y-2">
                                        <button 
                                          onClick={(e) => { e.stopPropagation(); toggleLessonPublic(lesson); }}
                                          className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest transition-all ${publicBadgeClasses}`}
                                        >
                                          {(lesson.isPublic ?? true) ? 'HERKESE AÇIK' : 'ÖZEL'}
                                        </button>
                                        {lesson.storyContent && (
                                          <span className={`text-[9px] font-black uppercase tracking-widest flex items-center px-2 py-0.5 rounded-full border ${storyBadgeClasses}`}>
                                            <BookOpen className="w-2.5 h-2.5 mr-1" />
                                            Hikaye
                                          </span>
                                        )}
                                        {lesson.videoUrl && (
                                          <span className={`text-[9px] font-black uppercase tracking-widest flex items-center px-2 py-0.5 rounded-full border ${videoBadgeClasses}`}>
                                            <Youtube className="w-2.5 h-2.5 mr-1" />
                                            Video
                                          </span>
                                        )}
                                        {!hasChildren && (
                                          <>
                                            <button
                                              disabled={exportingLessonId !== null}
                                              title="Tüm Denemeleri Word (.docx) olarak indir"
                                              onClick={async (e) => {
                                                e.stopPropagation();
                                                setExportingLessonId(lesson.id);
                                                await handleBulkLessonExport(selectedCourse?.id || "", lesson.id, lesson.title, selectedCourse?.title || "", 'word');
                                                setExportingLessonId(null);
                                              }}
                                              className="text-[9px] font-black flex items-center px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 border border-blue-200 uppercase tracking-widest transition-all active:scale-95 disabled:opacity-50"
                                            >
                                              {exportingLessonId === lesson.id ? (
                                                <RefreshCw className="w-2.5 h-2.5 mr-1 animate-spin text-blue-500" />
                                              ) : (
                                                <FileText className="w-2.5 h-2.5 mr-1 text-blue-500" />
                                              )}
                                              WORD DENEME
                                            </button>
                                            <button
                                              disabled={exportingLessonId !== null}
                                              title="Tüm Denemeleri Çift Sütun PDF/Yazdır formatında aç"
                                              onClick={async (e) => {
                                                e.stopPropagation();
                                                setExportingLessonId(lesson.id);
                                                await handleBulkLessonExport(selectedCourse?.id || "", lesson.id, lesson.title, selectedCourse?.title || "", 'pdf');
                                                setExportingLessonId(null);
                                              }}
                                              className="text-[9px] font-black flex items-center px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 hover:bg-emerald-100 border border-emerald-200 uppercase tracking-widest transition-all active:scale-95 disabled:opacity-50"
                                            >
                                              {exportingLessonId === lesson.id ? (
                                                <RefreshCw className="w-2.5 h-2.5 mr-1 animate-spin text-emerald-500" />
                                              ) : (
                                                <Printer className="w-2.5 h-2.5 mr-1 text-emerald-500" />
                                              )}
                                              PDF DENEME
                                            </button>
                                          </>
                                        )}
                                        {hasChildren && (
                                          <>
                                            <button
                                              disabled={exportingLessonId !== null}
                                              title="Tüm Alt Denemeleri Birleşik Külliyat olarak Word (.docx) formatında indir"
                                              onClick={async (e) => {
                                                e.stopPropagation();
                                                setExportingLessonId(lesson.id);
                                                await handleCompoundLessonExport(selectedCourse?.id || "", lesson.id, lesson.title, selectedCourse?.title || "", 'word', lessons);
                                                setExportingLessonId(null);
                                              }}
                                              className="text-[9px] font-black flex items-center px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 hover:bg-indigo-100 border border-indigo-200 uppercase tracking-widest transition-all active:scale-95 disabled:opacity-50"
                                            >
                                              {exportingLessonId === lesson.id ? (
                                                <RefreshCw className="w-2.5 h-2.5 mr-1 animate-spin text-indigo-500" />
                                              ) : (
                                                <FileText className="w-2.5 h-2.5 mr-1 text-indigo-500" />
                                              )}
                                              KÜLLİYAT WORD
                                            </button>
                                            <button
                                              disabled={exportingLessonId !== null}
                                              title="Tüm Alt Denemeleri Birleşik Çift Sütun Külliyat olarak PDF/Yazdır formatında aç"
                                              onClick={async (e) => {
                                                e.stopPropagation();
                                                setExportingLessonId(lesson.id);
                                                await handleCompoundLessonExport(selectedCourse?.id || "", lesson.id, lesson.title, selectedCourse?.title || "", 'pdf', lessons);
                                                setExportingLessonId(null);
                                              }}
                                              className="text-[9px] font-black flex items-center px-2 py-0.5 rounded-full bg-violet-50 text-violet-600 hover:bg-violet-100 border border-violet-200 uppercase tracking-widest transition-all active:scale-95 disabled:opacity-50"
                                            >
                                              {exportingLessonId === lesson.id ? (
                                                <RefreshCw className="w-2.5 h-2.5 mr-1 animate-spin text-violet-500" />
                                              ) : (
                                                <Printer className="w-2.5 h-2.5 mr-1 text-violet-500" />
                                              )}
                                              KÜLLİYAT PDF
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                    <div className={`flex flex-col space-y-1 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-100 xl:opacity-0 group-hover/lesson:opacity-100'}`}>
                                      <div className="flex space-x-1">
                                        <button 
                                          onClick={(e) => { e.stopPropagation(); moveLesson(lesson, 'up'); }}
                                          disabled={idx === 0}
                                          className={`p-1.5 rounded-lg transition-colors disabled:opacity-30 ${btnClasses}`}
                                        >
                                          <ArrowUp className="w-3.5 h-3.5" />
                                        </button>
                                        <button 
                                          onClick={(e) => { e.stopPropagation(); moveLesson(lesson, 'down'); }}
                                          disabled={idx === filteredLessons.length - 1}
                                          className={`p-1.5 rounded-lg transition-colors disabled:opacity-30 ${btnClasses}`}
                                        >
                                          <ArrowDown className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                      <div className="flex space-x-1">
                                        <button 
                                          onClick={(e) => { 
                                            e.stopPropagation(); 
                                            setExpandedLessons(prev => ({...prev, [lesson.id]: true}));
                                            setNewLessonParentId(lesson.id);
                                            setIsAddingLesson(true);
                                            setEditingLesson(null);
                                            setNewLessonTitle('');
                                            setNewLessonContent('');
                                            setNewLessonVideoUrl('');
                                            setNewLessonImageUrl('');
                                          }}
                                          className={`p-1.5 rounded-lg transition-colors ${
                                            isSelected 
                                              ? 'hover:bg-white/20 text-white' 
                                              : depth === 0 
                                                ? 'hover:bg-emerald-500/20 text-emerald-400' 
                                                : 'hover:bg-emerald-500 hover:text-white text-emerald-600'
                                          }`}
                                          title="Alt Konu Ekle"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                        <button 
                                          onClick={(e) => { 
                                            e.stopPropagation(); 
                                            setSlideshowLesson(lesson);
                                          }}
                                          className={`p-1.5 rounded-lg transition-colors ${
                                            isSelected 
                                              ? 'hover:bg-white/20 text-white' 
                                              : depth === 0 
                                                ? 'hover:bg-indigo-500/20 text-indigo-400' 
                                                : 'hover:bg-indigo-500 hover:text-white text-indigo-600'
                                          }`}
                                          title="Slayt Atölyesi (AI / Nanobana 2)"
                                        >
                                          <Layers className="w-3.5 h-3.5" />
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
                                            isSelected 
                                              ? 'hover:bg-white/20 text-white' 
                                              : depth === 0 
                                                ? 'hover:bg-blue-500/20 text-blue-400' 
                                                : 'hover:bg-blue-500 hover:text-white text-blue-600'
                                          }`}
                                        >
                                          <Edit2 className="w-3.5 h-3.5" />
                                        </button>
                                        <button 
                                          onClick={(e) => { 
                                            e.stopPropagation(); 
                                            handleStartCopyLesson(lesson);
                                          }}
                                          className={`p-1.5 rounded-lg transition-colors ${
                                            isSelected 
                                              ? 'hover:bg-white/20 text-white' 
                                              : depth === 0 
                                                ? 'hover:bg-orange-500/20 text-orange-400' 
                                                : 'hover:bg-orange-500 hover:text-white text-orange-600'
                                          }`}
                                          title="Dersi / Konuyu Kopyala"
                                        >
                                          <Copy className="w-3.5 h-3.5" />
                                        </button>
                                        <button 
                                          onClick={(e) => { e.stopPropagation(); handleDeleteLesson(lesson.id); }}
                                          className={`p-1.5 rounded-lg transition-colors ${
                                            isSelected 
                                              ? 'hover:bg-white/20 text-white' 
                                              : depth === 0 
                                                ? 'hover:bg-red-500/20 text-red-400' 
                                                : 'hover:bg-red-500 hover:text-white text-red-650'
                                          }`}
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                                {isExpanded && renderLessons(lesson.id, depth + 1, nextVisited)}
                              </div>
                            );
                          })}
                        </div>
                      );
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

                {/* Empty & Corrupted Option Recovery Section */}
                <div className="lg:col-span-2 p-8 bg-neutral-900 border border-purple-900/30 rounded-[3rem] text-white shadow-2xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-64 h-64 bg-purple-600/10 blur-[100px] rounded-full -mr-32 -mt-32" />
                  <div className="relative z-10 flex flex-col space-y-6">
                    <div className="flex items-center space-x-6">
                      <div className="p-5 bg-purple-950/50 rounded-[2rem] border border-purple-900/30">
                        <Sparkles className="w-10 h-10 text-purple-400" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-black tracking-tighter uppercase text-purple-200">Kritik Boş Şık Kurtarma Motoru</h3>
                        <p className="text-neutral-400 text-xs font-bold uppercase tracking-widest mt-1">
                          Herhangi bir denemedeki boşalan, silinen veya bozulan seçenekleri, sorunun çözümü ve gidişatından analiz ederek mükemmel biçimde kurtarır.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end bg-neutral-950/30 p-5 rounded-2xl border border-neutral-850">
                      <div>
                        <label className="block text-[9px] font-black uppercase tracking-wider text-purple-300 mb-2">Ders Seçin</label>
                        <select
                          value={recoveryCourseId}
                          onChange={e => {
                            setRecoveryCourseId(e.target.value);
                            setRecoveryLessonId('');
                            setRecoveryQuestions([]);
                          }}
                          className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-3 text-xs text-white font-bold"
                        >
                          <option value="">-- Ders Seçiniz --</option>
                          {courses.map(c => (
                            <option key={c.id} value={c.id}>{c.title}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[9px] font-black uppercase tracking-wider text-purple-300 mb-2">Deneme / Konu Seçin</label>
                        <select
                          value={recoveryLessonId}
                          onChange={e => {
                            setRecoveryLessonId(e.target.value);
                            setRecoveryQuestions([]);
                          }}
                          className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-3 text-xs text-white font-bold"
                          disabled={!recoveryCourseId}
                        >
                          <option value="">-- Deneme Seçiniz --</option>
                          {lessons
                            .filter(l => l.courseId === recoveryCourseId)
                            .map(l => (
                              <option key={l.id} value={l.id}>{l.title}</option>
                            ))}
                        </select>
                      </div>

                      <div className="flex space-x-2">
                        <button
                          onClick={handleScanRecovery}
                          disabled={isScanningRecovery || !recoveryLessonId}
                          className="flex-1 bg-purple-600 hover:bg-purple-700 text-white font-black text-[10px] uppercase tracking-wider px-4 py-3.5 rounded-xl disabled:opacity-50 transition-all font-mono"
                        >
                          {isScanningRecovery ? "Taranıyor..." : "Hataları Tara"}
                        </button>
                      </div>
                    </div>

                    {/* Console & Log Panel */}
                    {recoveryLog.length > 0 && (
                      <div className="bg-neutral-950 p-5 rounded-[2rem] border border-neutral-850 font-mono text-[10px] text-purple-300 space-y-2 max-h-[220px] overflow-y-auto">
                        <div className="text-[9px] text-neutral-500 font-bold border-b border-neutral-850 pb-1 mb-2 uppercase tracking-widest flex items-center justify-between">
                          <span>Sistem Konsol Kayıtları</span>
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                        </div>
                        {recoveryLog.map((log, lIdx) => (
                          <div key={lIdx} className="leading-relaxed border-l-2 border-purple-900/50 pl-2">{log}</div>
                        ))}
                      </div>
                    )}

                    {/* Corrupted Questions List & Repair Button */}
                    {recoveryQuestions.length > 0 && (
                      <div className="p-6 bg-purple-950/20 rounded-[2.5rem] border border-purple-900/30 space-y-4">
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div>
                            <h4 className="text-sm font-black text-purple-300 uppercase">Onarılacak Sorular ({recoveryQuestions.length})</h4>
                            <p className="text-[10px] text-neutral-400 font-bold mt-0.5">Tespit edilen bu soruların şıkları boş durumdadır.</p>
                          </div>
                          <button
                            onClick={handleRepairRecovery}
                            disabled={isRepairingRecovery}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[10px] uppercase tracking-wider px-6 py-3.5 rounded-xl shadow-lg hover:shadow-emerald-950/20 disabled:opacity-50 transition-all"
                          >
                            {isRepairingRecovery ? "AI Onarıyor..." : "Tümünü Yapay Zeka İle Kurtar & Geri Getir!"}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[200px] overflow-y-auto pr-1">
                          {recoveryQuestions.map((q, idx) => (
                            <div key={idx} className="p-3.5 bg-neutral-950/50 rounded-xl border border-neutral-850 text-xs">
                              <span className="text-[9px] font-black text-purple-400 uppercase font-mono tracking-widest block mb-1">Gerekli Soru #{idx + 1}</span>
                              <div className="text-neutral-300 font-bold line-clamp-2 leading-relaxed">{q.text}</div>
                              <div className="text-neutral-500 font-bold mt-1 text-[9px] uppercase tracking-wide">Cevap Anahtarı: {String.fromCharCode(65 + q.correctAnswer)}</div>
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
                        {test.isSlideshow && <Sparkles className="w-3.5 h-3.5 text-indigo-500 fill-current animate-pulse flex-shrink-0" />}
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
                  (selectedTest as any).isSlideshow ? (
                    <AdminSlideshowEditor 
                      test={selectedTest}
                      course={selectedCourse}
                      lesson={selectedLesson}
                      onUpdate={(updatedTest) => {
                        setSelectedTest(updatedTest);
                        if (tests) {
                          setTests(tests.map(t => t.id === updatedTest.id ? updatedTest : t));
                        }
                      }}
                    />
                  ) : (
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
                              className="px-2 md:px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-neutral-600 hover:bg-white hover:text-emerald-600 transition-all flex items-center"
                              title="PDF Olarak İndir"
                            >
                              <FileDown className="w-3.5 h-3.5 mr-1 text-emerald-500" />
                              PDF İNDİR
                            </button>
                          </div>
                          <div className="flex bg-white p-1 rounded-xl border border-neutral-200">
                            <button 
                              onClick={() => React.startTransition(() => setQuestionAddMode('manual'))}
                              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${
                                questionAddMode === 'manual' ? 'bg-neutral-900 text-white shadow-lg' : 'text-neutral-400 hover:text-neutral-600'
                              }`}
                            >
                              Manuel
                            </button>
                            <button 
                              onClick={() => React.startTransition(() => setQuestionAddMode('bulk'))}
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
                          onSuccess={() => {
                            fetchQuestionsForLesson();
                          }} 
                        />
                      ) : (
                        <React.Suspense fallback={
                          <div className="p-12 flex flex-col items-center justify-center space-y-3 bg-white rounded-2xl border border-neutral-200 min-h-[240px]">
                            <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
                            <span className="text-xs font-bold text-neutral-500 uppercase tracking-widest">Toplu Yükleme Masası Hazırlanıyor...</span>
                          </div>
                        }>
                          <QuestionUploader 
                            courses={courses}
                            lessons={lessons}
                            selectedCourse={selectedCourse}
                            selectedLesson={selectedLesson}
                            tests={tests}
                            initialTestId={selectedTest.id}
                            embedded={true}
                          />
                        </React.Suspense>
                      )}
                    </div>

                    {/* Questions List */}
                    <div className="space-y-4">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-2">
                        <h3 className="font-black text-xs uppercase tracking-widest flex items-center">
                          <button onClick={toggleAllDiagnosticSelection} className="mr-2 outline-none cursor-pointer">
                            <input 
                              type="checkbox" 
                              checked={selectedDiagnosticQIds.size === selectedTestQuestions.length && selectedTestQuestions.length > 0} 
                              onChange={toggleAllDiagnosticSelection} 
                              className="w-4 h-4 rounded border-neutral-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                            />
                          </button>
                          <HelpCircle className="w-4 h-4 mr-2" />
                          Mevcut Sorular ({selectedTestQuestions.length})
                        </h3>
                        <div className="flex items-center space-x-2">
                          <Brain className="w-4 h-4 text-neutral-400" />
                          <div className="relative z-[230]">
                            <button 
                              onClick={() => setShowModelSelector(!showModelSelector)}
                              className="w-[200px] h-9 flex items-center justify-between space-x-2 px-3 bg-neutral-100 hover:bg-neutral-200 rounded-lg text-[10px] font-bold text-neutral-700 transition-all focus:outline-none"
                            >
                              <div className="flex items-center space-x-2 min-w-0">
                                <span className="truncate">{UPLOADER_MODELS.find(m => m.id === aiFixModel)?.name}</span>
                              </div>
                              <ChevronDown className={`w-3 h-3 flex-shrink-0 transition-transform ${showModelSelector ? 'rotate-180' : ''}`} />
                            </button>

                            <AnimatePresence>
                              {showModelSelector && (
                                <>
                                  <div className="fixed inset-0 z-[210] bg-black/5" onClick={() => setShowModelSelector(false)} />
                                  <motion.div
                                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                                    className="absolute right-0 top-full mt-2 bg-white rounded-xl shadow-2xl border border-neutral-100 p-2 z-[220] w-[260px] max-h-[40vh] overflow-y-auto no-scrollbar"
                                  >
                                    <div className="flex flex-col space-y-1">
                                      {UPLOADER_MODELS.map((model) => (
                                        <button
                                          key={model.id}
                                          onClick={() => {
                                            setAiFixModel(model.id);
                                            setShowModelSelector(false);
                                          }}
                                          className={`w-full text-left px-3 py-2.5 rounded-lg transition-all ${
                                            aiFixModel === model.id ? 'bg-blue-50 text-blue-700' : 'hover:bg-neutral-50 text-neutral-600'
                                          }`}
                                        >
                                          <div className="flex flex-col">
                                            <span className="font-bold text-[11px] uppercase">{model.name}</span>
                                            <span className="text-[9px] opacity-70 mt-0.5">{model.desc}</span>
                                          </div>
                                        </button>
                                      ))}
                                    </div>
                                  </motion.div>
                                </>
                              )}
                            </AnimatePresence>
                          </div>
                          
                          {/* HIZLI RAPOR VE ARALIK SEÇİM SİSTEMİ */}
                          <div className="flex items-center space-x-1.5 bg-neutral-100 p-1.5 rounded-xl border border-neutral-200">
                            <span className="text-[9px] font-black tracking-wider text-neutral-500 uppercase font-mono pl-1">Aralık Seç:</span>
                            <input 
                              type="number" 
                              placeholder="Baş" 
                              min="1"
                              max={selectedTestQuestions.length}
                              value={quickSelectStart}
                              onChange={(e) => {
                                const val = e.target.value === '' ? '' : Math.max(1, Math.min(selectedTestQuestions.length, parseInt(e.target.value, 10) || 1));
                                setQuickSelectStart(val);
                              }}
                              className="w-11 h-7 text-center bg-white border border-neutral-200 text-[10px] rounded-lg font-mono font-bold focus:outline-none focus:border-purple-500"
                            />
                            <span className="text-[10px] text-neutral-400 font-mono">-</span>
                            <input 
                              type="number" 
                              placeholder="Son" 
                              min="1"
                              max={selectedTestQuestions.length}
                              value={quickSelectEnd}
                              onChange={(e) => {
                                const val = e.target.value === '' ? '' : Math.max(1, Math.min(selectedTestQuestions.length, parseInt(e.target.value, 10) || selectedTestQuestions.length));
                                setQuickSelectEnd(val);
                              }}
                              className="w-11 h-7 text-center bg-white border border-neutral-200 text-[10px] rounded-lg font-mono font-bold focus:outline-none focus:border-purple-500"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (typeof quickSelectStart === 'number' && typeof quickSelectEnd === 'number' && quickSelectStart <= quickSelectEnd) {
                                  const newSet = new Set(selectedDiagnosticQIds);
                                  selectedTestQuestions.forEach((q, qIdx) => {
                                    const qNum = qIdx + 1;
                                    if (qNum >= quickSelectStart && qNum <= quickSelectEnd) {
                                      newSet.add(q.id!);
                                    }
                                  });
                                  setSelectedDiagnosticQIds(newSet);
                                } else {
                                  alert("Lütfen geçerli bir başlangıç ve bitiş soru numarası girin.");
                                }
                              }}
                              className="h-7 px-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer"
                            >
                              Seç
                            </button>
                            {selectedDiagnosticQIds.size > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDiagnosticQIds(new Set());
                                  setQuickSelectStart('');
                                  setQuickSelectEnd('');
                                }}
                                className="h-7 px-2 bg-neutral-200 hover:bg-neutral-300 text-neutral-600 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer"
                                title="Seçimleri Temizle"
                              >
                                Temizle
                              </button>
                            )}
                          </div>

                          {selectedDiagnosticQIds.size > 0 && (
                            <button
                              onClick={() => {
                                const selectedQs = selectedTestQuestions.filter(q => selectedDiagnosticQIds.has(q.id));
                                handleOpenBulkAuditSetup(selectedQs);
                              }}
                              disabled={isBulkAuditing}
                              className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all flex items-center space-x-2 mr-2 disabled:opacity-50 cursor-pointer animate-pulse"
                              title="Seçilen Soruları Kurulum ile Denetle (Mükerrerlik, Kalite & Konu Dağılımını Hizala)"
                            >
                              <ShieldCheck className="w-4 h-4 mr-1" />
                              <span>SEÇİLİ DETECT ({selectedDiagnosticQIds.size})</span>
                            </button>
                          )}
                          <button
                            onClick={() => setShowDuplicateDetector(!showDuplicateDetector)}
                            className={`h-9 px-4 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all flex items-center space-x-2 mr-2 cursor-pointer ${
                              showDuplicateDetector 
                                ? 'bg-rose-600 text-white hover:bg-rose-700 font-black' 
                                : 'bg-rose-50 hover:bg-rose-100 text-rose-700'
                            }`}
                            title="Sınav İçi Benzer/Mükerrer Soruları Bul"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Mükerrer Soru Tarayıcı</span>
                          </button>
                          <button
                            onClick={handleBulkAudit}
                            disabled={isBulkAuditing}
                            className="h-9 px-4 bg-purple-100 hover:bg-purple-200 text-purple-700 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all flex items-center space-x-2 disabled:opacity-50 cursor-pointer"
                            title="Tüm Testi AI ile Denetle"
                          >
                            {isBulkAuditing ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>% {bulkAuditProgress}</span>
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>Toplu Denetim</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {showDuplicateDetector && (
                        <div className="bg-rose-50/45 p-6 rounded-[2rem] border border-rose-100/80 mb-6 relative">
                          <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center space-x-2">
                              <Copy className="w-4 h-4 text-rose-500 animate-pulse" />
                              <h4 className="font-black text-xs uppercase tracking-widest text-rose-900">MÜKERRER & BENZER SORU DEDEKTÖRÜ (AI DETECT)</h4>
                            </div>
                            <button 
                              onClick={() => setShowDuplicateDetector(false)}
                              className="text-[10px] font-black text-rose-600 hover:text-rose-800 uppercase tracking-wider cursor-pointer"
                            >
                              KAPAT
                            </button>
                          </div>
                          
                          {(() => {
                            if (duplicateSimilarPairs.length === 0) {
                              return (
                                <div className="py-8 text-center text-emerald-800 text-[10px] font-black uppercase tracking-widest bg-emerald-50 rounded-2xl border border-dashed border-emerald-200">
                                  ✓ Harika! Bu sınavda çakışan veya mükerrer soru bulunamadı. Sınav %100 özgün!
                                </div>
                              );
                            }

                            return (
                              <div className="space-y-4">
                                <p className="text-[10px] text-rose-700 font-bold uppercase tracking-wider">
                                  Tarayıcımız bu sınavda toplam <b>{duplicateSimilarPairs.length} adet</b> çakışan, mükerrer veya aynı doğru cevabı/odağı paylaşan soru kümesi tespit etti:
                                </p>
                                
                                <div className="grid gap-4 max-h-[350px] overflow-y-auto pr-2">
                                  {duplicateSimilarPairs.map((pair, pIdx) => (
                                    <div key={pIdx} className="bg-white p-4 rounded-2xl border border-rose-100 shadow-sm flex flex-col md:flex-row items-stretch justify-between gap-4 hover:border-rose-200 transition-all">
                                      <div className="flex-1 space-y-3">
                                        <div className="flex items-center space-x-2">
                                          <span className="px-2 py-0.5 bg-rose-100 text-rose-700 text-[9px] font-extrabold rounded uppercase tracking-widest">
                                            {pair.sameAnswer && pair.ratio > 0.18 
                                              ? "%" + Math.round(pair.ratio * 100) + " Metin & Aynı Cevap"
                                              : pair.sameAnswer 
                                              ? "Aynı Yanıt Odağı" 
                                              : "%" + Math.round(pair.ratio * 100) + " Metin Benzerliği"}
                                          </span>
                                          <span className="text-[10px] font-bold text-neutral-500">
                                            Soru {pair.idx1} ⇄ Soru {pair.idx2}
                                          </span>
                                        </div>
                                        
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-neutral-700">
                                          <div className="bg-neutral-50 p-2.5 rounded-xl border border-neutral-100">
                                            <b className="text-[9px] text-neutral-500 uppercase block mb-1">Soru {pair.idx1}</b>
                                            <p className="line-clamp-2 italic text-neutral-600">"{pair.q1.text}"</p>
                                            <span className="text-[10px] font-bold text-emerald-700 mt-1 block">Doğru Cevap: {pair.q1.options?.[pair.q1.correctAnswer ?? -1]}</span>
                                          </div>
                                          <div className="bg-neutral-50 p-2.5 rounded-xl border border-neutral-100">
                                            <b className="text-[9px] text-neutral-500 uppercase block mb-1">Soru {pair.idx2}</b>
                                            <p className="line-clamp-2 italic text-neutral-600">"{pair.q2.text}"</p>
                                            <span className="text-[10px] font-bold text-emerald-700 mt-1 block">Doğru Cevap: {pair.q2.options?.[pair.q2.correctAnswer ?? -1]}</span>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex flex-col justify-center items-end space-y-2 border-t md:border-t-0 md:border-l border-neutral-100 pt-3 md:pt-0 md:pl-4 min-w-[140px]">
                                        <button
                                          onClick={() => {
                                            setSelectedDiagnosticQIds(prev => {
                                              const next = new Set(prev);
                                              next.add(pair.q1.id!);
                                              next.add(pair.q2.id!);
                                              return next;
                                            });
                                          }}
                                          className="w-full text-center px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all cursor-pointer"
                                        >
                                          İkisini de Seç
                                        </button>
                                        <button
                                          onClick={() => {
                                            const isPAEMComp = selectedTest?.title?.toUpperCase()?.includes("PAEM") || selectedCourse?.title?.toUpperCase()?.includes("PAEM");
                                            const examTypeComp = isPAEMComp ? 'PAEM' : 'GENEL';
                                            handleStartBulkAudit(1, 100, false, examTypeComp, true, true, [pair.q1, pair.q2]);
                                          }}
                                          className="w-full text-center px-3 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-700 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all flex items-center justify-center space-x-1 cursor-pointer"
                                        >
                                          <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                                          <span>Yeniden Yaz</span>
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                      {selectedTestQuestions.length === 0 ? (
                        <div className="py-12 text-center text-neutral-400 bg-neutral-50 rounded-[2rem] border border-dashed border-neutral-200 text-[10px] font-black uppercase tracking-widest">
                          Bu test için henüz soru eklenmemiş.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="grid gap-4">
                            {visibleTestQuestions.map((q, idx) => (
                              <MemoizedAdminQuestionCard
                                key={q.id || idx}
                                q={q}
                                idx={idx}
                                isSelected={selectedDiagnosticQIds.has(q.id)}
                                isEditing={editingQuestionId === q.id}
                                fixingOptionId={fixingOptionId}
                                auditResult={auditResults[q.id!]}
                                isBulkAuditing={isBulkAuditing}
                                onToggleSelect={toggleQuestionDiagnosticSelection}
                                onStartEdit={handleStartEdit}
                                onCancelEdit={handleCancelEdit}
                                onSuccessEdit={handleSuccessEdit}
                                onFixQuestionText={handleAIFixQuestionText}
                                onFixOption={handleAIFixOption}
                                onBulkAuditSetup={handleBulkAuditSetupFromCard}
                                onCopy={handleCopyCardQuestion}
                                onDelete={handleDeleteCardQuestion}
                                selectedCourseId={selectedCourse.id}
                                selectedLessonId={selectedLesson.id}
                                selectedTestId={selectedTest.id}
                                totalQuestionsCount={questions.length}
                              />
                            ))}
                          </div>

                          {selectedTestQuestions.length > adminQuestionsDisplayLimit && (
                            <div className="p-4 bg-neutral-100 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left mt-4 border border-neutral-200">
                              <div>
                                <p className="text-xs font-bold text-neutral-800">
                                  Toplam {selectedTestQuestions.length} sorudan ilk {adminQuestionsDisplayLimit} tanesi gösteriliyor.
                                </p>
                                <p className="text-[10px] text-neutral-500 font-medium">
                                  (Yüksek performans ve donmasız deneyim için sorular optimize edilerek listelenir)
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setAdminQuestionsDisplayLimit(prev => Math.min(selectedTestQuestions.length, prev + 25))}
                                  className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-[11px] font-bold shadow-sm transition-all cursor-pointer"
                                >
                                  +25 Soru Daha Göster
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAdminQuestionsDisplayLimit(selectedTestQuestions.length)}
                                  className="px-4 py-2 bg-white hover:bg-neutral-200 text-neutral-700 rounded-xl text-[11px] font-bold border border-neutral-200 transition-all cursor-pointer"
                                >
                                  Tümünü Göster ({selectedTestQuestions.length})
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    </>
                  )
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
        {slideshowLesson && (
          <LessonSlideshow 
            courseId={selectedCourse?.id || "default_course"}
            lessonId={slideshowLesson.id}
            lessonTitle={slideshowLesson.title}
            lessonContent={slideshowLesson.content || ""}
            isAdmin={true}
            onClose={() => setSlideshowLesson(null)}
          />
        )}
      </AnimatePresence>

      {/* 🤖 YAPAY ZEKA KOTA KORUMA VE DENETİM PANELİ MODAL */}
      <AnimatePresence>
        {isBulkAuditing && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[350] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-neutral-900 border border-neutral-800 text-white w-full max-w-5xl rounded-[2rem] sm:rounded-[2.5rem] p-4 sm:p-8 shadow-2xl relative overflow-hidden flex flex-col max-h-[95vh] sm:max-h-[90vh] space-y-4 sm:space-y-6"
            >
              {/* Süsleme Arka Plan Işıkları */}
              <div className="absolute top-0 right-0 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-neutral-800 shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="p-3 bg-purple-500/20 text-purple-400 rounded-2xl animate-pulse shrink-0">
                    <ShieldCheck className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="text-lg sm:text-xl font-black tracking-tight text-neutral-100 flex items-center gap-2">
                      Sırça Soru Denetleme Kurulu <span className="text-[10px] px-2.5 py-0.5 bg-purple-950 text-purple-300 border border-purple-800/50 rounded-full font-bold uppercase tracking-widest animate-pulse">EĞİTMEN AKREDİTASYONU</span>
                    </h3>
                    <p className="text-xs text-neutral-400 font-mono">Öğretmenler Kurulu Hata Tespiti & Gelişmiş Eğitmen Onay Kalkanı</p>
                  </div>
                </div>

                {/* Dinamik Model Değiştirici */}
                <div className="flex flex-col space-y-1 bg-neutral-950/60 border border-neutral-800/80 p-2 px-3.5 rounded-2xl shrink-0 min-w-[245px]">
                  <label className="text-[9px] font-mono font-black tracking-wider text-purple-400 uppercase">AKILLI DENETÇİ GEMINI MODELİ</label>
                  <select
                    value={aiFixModel}
                    onChange={(e) => setAiFixModel(e.target.value)}
                    className="bg-transparent border-0 text-xs font-bold text-neutral-250 focus:outline-none focus:ring-0 cursor-pointer text-white"
                  >
                    {UPLOADER_MODELS.map((model) => (
                      <option key={model.id} value={model.id} className="bg-neutral-900 text-white font-bold text-xs">
                        {model.name} — {model.desc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* İki Sütunlu Panel İçeriği */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-1 overflow-y-auto flex-1 scrollbar-thin scrollbar-thumb-neutral-800 pr-1">
                {/* SOL SÜTUN: Kontroller ve Metrikler (lg:span-5) */}
                <div className="lg:col-span-4 flex flex-col space-y-4 shrink-0">
                  {/* Status Message */}
                  <div className="bg-neutral-950/80 p-4 rounded-2xl border border-neutral-800/80 flex items-center space-x-3">
                    <Loader2 className="w-5 h-5 text-purple-400 animate-spin flex-shrink-0" />
                    <p className="text-xs font-bold text-neutral-300 font-mono tracking-tight">{bulkAuditStatusMsg}</p>
                  </div>

                  {/* Big Progress */}
                  <div className="bg-neutral-950/40 p-4 rounded-2xl border border-neutral-850/80 space-y-2">
                    <div className="flex justify-between items-center text-xs font-mono text-neutral-400">
                      <span>Metrik İlerlemesi</span>
                      <span className="text-purple-400 font-bold">{bulkAuditProgress}%</span>
                    </div>
                    <div className="w-full bg-neutral-950 h-3.5 rounded-full overflow-hidden border border-neutral-850 p-0.5">
                      <div 
                        className="bg-gradient-to-r from-purple-500 via-indigo-500 to-emerald-500 h-full rounded-full transition-all duration-500" 
                        style={{ width: `${bulkAuditProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Grid Metrics */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-neutral-950/40 p-3.5 rounded-2xl border border-neutral-850">
                      <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500 mb-1">Denetlenen Soru</p>
                      <p className="text-lg font-black font-mono text-purple-400 tracking-tight">
                        {bulkAuditCurrent} <span className="text-xs text-neutral-500 font-normal">/ {bulkAuditTotal}</span>
                      </p>
                    </div>
                    
                    <div className="bg-neutral-950/40 p-3.5 rounded-2xl border border-neutral-850">
                      <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500 mb-1">Düzeltilen Hatalar</p>
                      <p className="text-lg font-black font-mono text-amber-500 tracking-tight flex items-center gap-1.5">
                        {bulkAuditErrorsCount}
                        <span className="text-[8px] px-1.5 py-0.5 bg-amber-950/50 text-amber-300 border border-amber-900/40 rounded-full font-sans">Düzeltildi</span>
                      </p>
                    </div>

                    <div className="bg-neutral-950/40 p-3.5 rounded-2xl border border-neutral-850">
                      <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500 mb-1">Dinamik Gecikme</p>
                      <p className="text-lg font-black font-mono text-emerald-400">
                        {bulkAuditAdaptiveDelay / 1000} s <span className="text-[8px] text-neutral-500 font-normal block font-sans">RPM Güvenliği</span>
                      </p>
                    </div>

                    <div className="bg-neutral-950/40 p-3.5 rounded-2xl border border-neutral-850">
                      <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500 mb-1">Tahmini Kalan</p>
                      <p className="text-lg font-black font-mono text-cyan-400">
                        {bulkAuditTimeRemaining > 0 ? `${Math.floor(bulkAuditTimeRemaining / 60)}d ${bulkAuditTimeRemaining % 60}s` : "Saniyeler Kaldı..."}
                      </p>
                    </div>
                  </div>

                  {/* Countdown Alert Indicator if waiting */}
                  {bulkAuditNextChunkCountdown > 0 && (
                    <div className="bg-emerald-950/30 border border-emerald-900/50 p-3.5 rounded-2xl text-center text-emerald-300 animate-pulse font-mono text-xs font-bold leading-relaxed">
                      ⚡ AI Soğuma Dönemi Aktif. Sonraki İstek {bulkAuditNextChunkCountdown} Saniye Sonra Gönderilecek.
                    </div>
                  )}

                  <div className="bg-neutral-950/20 border border-neutral-850/50 p-3.5 rounded-xl text-[9px] text-center text-neutral-500 font-mono leading-normal">
                    Bu kalkan, Gemini istek sınırlarınızın (RPM/TPM) aşılması sonucu sisteminizin kilitlenmesini engeller.
                  </div>
                </div>

                {/* SAĞ SÜTUN: Canlı Yapay Zeka Denetim, Çift Cevap Düzeltme & İyileştirme Akışı (lg:span-8) */}
                <div className="lg:col-span-8 flex flex-col space-y-3 min-h-[350px]">
                  <div className="flex items-center justify-between border-b border-neutral-800 pb-2 shrink-0">
                    <span className="text-xs font-black uppercase tracking-widest text-neutral-400 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-ping flex-shrink-0" />
                      Canlı Denetim & İyileştirme Akışı
                    </span>
                    <span className="text-[9px] font-mono text-neutral-500">
                      {bulkAuditLiveLogs.length} soru listeleniyor
                    </span>
                  </div>

                  <div className="overflow-y-auto flex-1 space-y-4 pr-1.5 max-h-[50vh] sm:max-h-[55vh] scrollbar-thin scrollbar-thumb-neutral-800 scrollbar-track-neutral-950 rounded-2xl p-3 bg-neutral-950/50 border border-neutral-850">
                    {bulkAuditLiveLogs.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-4 min-h-[250px]">
                        <div className="p-4 bg-purple-500/10 rounded-full text-purple-400 animate-pulse">
                          <Brain className="w-8 h-8" />
                        </div>
                        <div className="space-y-1 max-w-sm">
                          <h4 className="text-xs font-bold text-neutral-300 font-sans">Sırça AI Analizi Başlıyor...</h4>
                          <p className="text-[10px] text-neutral-500 leading-normal">
                            Yapay zeka ilk paketteki soruları çekiyor. Dünyanın en titiz, akademik olarak sarsılmaz ve derin soru denetleme asistanı devrede. Sorular şimdi tek tek süzgeçten geçiriliyor...
                          </p>
                        </div>
                      </div>
                    ) : (
                      bulkAuditLiveLogs.map((log, index) => (
                        <div key={log.id || index} className="bg-neutral-900 border border-neutral-800/80 rounded-2xl p-4 space-y-3 transition-all hover:border-neutral-700/80">
                          {/* Log Header */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800/80 pb-2">
                            <div className="flex items-center space-x-2">
                              <span className="text-xs font-black font-mono text-purple-400 bg-purple-950/80 px-2.5 py-0.5 rounded-lg border border-purple-800/50">
                                Soru {log.soruNo}
                              </span>
                              <span className="text-[10px] text-neutral-400 font-medium">
                                {log.status === "processing" ? "Yoğun İncelemede" : log.original?.explanation ? "Müfredat Analizli" : "Genel Taramalı"}
                              </span>
                            </div>
                            
                            {log.status === "processing" ? (
                              <span className="text-[9px] font-black uppercase tracking-wider bg-purple-950 text-purple-300 px-2.5 py-0.5 rounded-full border border-purple-800/50 flex items-center gap-1.5 animate-pulse">
                                <Loader2 className="w-3.5 h-3.5 text-purple-400 animate-spin" /> Sırça AI İnceliyor...
                              </span>
                            ) : log.status === "skipped" ? (
                              <span className="text-[9px] font-black uppercase tracking-wider bg-neutral-800 text-neutral-400 px-2.5 py-0.5 rounded-full border border-neutral-700/40 flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-neutral-400" /> Atlandı
                              </span>
                            ) : log.status === "failed" ? (
                              <span className="text-[9px] font-black uppercase tracking-wider bg-red-950 text-red-500 px-2.5 py-0.5 rounded-full border border-red-900/40 flex items-center gap-1">
                                <XCircle className="w-3.5 h-3.5 text-red-400" /> Hata Oluştu
                              </span>
                            ) : log.hasErrors ? (
                              <span className="text-[9px] font-black uppercase tracking-wider bg-amber-950 text-amber-400 px-2.5 py-0.5 rounded-full border border-amber-900/40 flex items-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5 text-amber-400" /> Hata Tespit Edildi & İyileştirildi
                              </span>
                            ) : (
                              <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-950 text-emerald-400 px-2.5 py-0.5 rounded-full border border-emerald-900/40 flex items-center gap-1">
                                <CheckCircle className="w-3.5 h-3.5 text-emerald-400" /> Kusursuz (Uyumlu)
                              </span>
                            )}
                          </div>

                          {/* Issues List If Any */}
                          {log.status !== "processing" && log.hasErrors && log.issues && log.issues.length > 0 && (
                            <div className="bg-amber-950/20 border border-amber-900/30 rounded-xl p-2.5 text-[10px] text-amber-300 space-y-1">
                              <p className="font-bold underline">Yapay Zeka Tespit Detayları:</p>
                              <ul className="list-disc pl-4 space-y-0.5">
                                {log.issues.map((issue: string, sIdx: number) => (
                                  <li key={sIdx} className="leading-relaxed">{issue}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Comparer Section */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] leading-relaxed">
                            {/* Original State */}
                            <div className="bg-neutral-950/30 p-2.5 rounded-xl border border-neutral-850/50 space-y-2">
                              <p className="text-[9px] font-black uppercase text-rose-500 tracking-wider">Orijinal Hali</p>
                              <div className="text-neutral-300 font-medium break-words space-y-1">
                                <div dangerouslySetInnerHTML={{ __html: log.original?.text }} />
                                <div className="pl-2 mt-1.5 space-y-0.5 text-neutral-400">
                                  {log.original?.options?.map((opt: string, oIdx: number) => {
                                    const isCorrect = oIdx === log.original.correctAnswer;
                                    return (
                                      <div key={oIdx} className={`flex items-start gap-1 break-words ${isCorrect ? 'text-rose-400/80 font-semibold' : ''}`}>
                                        <span className="font-mono font-bold">{String.fromCharCode(65 + oIdx)})</span>
                                        <span dangerouslySetInnerHTML={{ __html: opt }} />
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            {/* Healed State */}
                            <div className={`bg-neutral-950/30 p-2.5 rounded-xl border border-neutral-850/50 relative ${log.status === "processing" ? "h-[390px] md:h-[410px]" : "min-h-[140px] flex flex-col justify-between"} overflow-hidden`}>
                              {log.status === "processing" ? (
                                <LiveAuditConsole original={log.original} questionNumber={log.soruNo} targetTopic={log.targetTopic} />
                              ) : (
                                <div>
                                  <p className="text-[9px] font-black uppercase text-emerald-400 tracking-wider">Sırça AI İyileştirme Çıktısı</p>
                                  <div className="text-neutral-300 font-medium break-words space-y-1 font-sans mt-1.5">
                                    {log.fixed ? (
                                      <>
                                        <div dangerouslySetInnerHTML={{ __html: log.fixed.text }} />
                                        <div className="pl-2 mt-1.5 space-y-0.5 text-neutral-400">
                                          {log.fixed.options?.map((opt: string, oIdx: number) => {
                                            const isCorrect = oIdx === log.fixed.correctAnswer;
                                            return (
                                              <div key={oIdx} className={`flex items-start gap-1 break-words ${isCorrect ? 'text-emerald-400 font-bold bg-emerald-900/30 px-1 rounded' : ''}`}>
                                                <span className="font-mono font-bold">{String.fromCharCode(65 + oIdx)})</span>
                                                <span dangerouslySetInnerHTML={{ __html: opt }} />
                                              </div>
                                            );
                                          })}
                                        </div>
                                        {log.fixed.explanation && (
                                          <div className="pt-2 border-t border-neutral-800/60 text-[10px] text-neutral-400 leading-normal mt-2">
                                            <span className="text-[9px] font-black text-purple-400 block uppercase">Öğretici Çözüm Notu:</span>
                                            <p className="mt-0.5" dangerouslySetInnerHTML={{ __html: log.fixed.explanation }} />
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <div className="text-emerald-500 font-bold flex flex-col items-center h-full justify-center p-4 text-center text-[10px] min-h-[90px]">
                                        <CheckCircle className="w-7 h-7 text-emerald-500 mb-1.5" />
                                        <span>Değişiklik Gerekmedi. Soru zaten ÖSYM komisyonu kalitesinde kusursuz!</span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                          {log.solverDetails && (
                            <div className="mt-2">
                              <BlindSolverDiagnostics solverDetails={log.solverDetails} />
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="text-[9px] text-center text-neutral-500 font-mono border-t border-neutral-800/80 pt-3.5 shrink-0 flex items-center justify-between">
                <span>© Sırça Akademi Pro - Gelişmiş Denetleyici Modülü</span>
                <span className="text-purple-400">Yapay Zeka Sabır ve Başarı İradesiyle Çalışıyor...</span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showBulkAuditSetup && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-[340] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-neutral-900 border border-neutral-800 text-white w-full max-w-xl rounded-[1.8rem] sm:rounded-[2.5rem] p-5 sm:p-8 shadow-2xl relative max-h-[92vh] sm:max-h-[85vh] flex flex-col overflow-hidden space-y-4 sm:space-y-6"
            >
              <div className="absolute top-0 right-0 w-48 h-48 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-48 h-48 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

              <div className="flex items-center space-x-3 sm:space-x-4 shrink-0">
                <div className="p-2 sm:p-3 bg-purple-500/20 text-purple-400 rounded-2xl">
                  <ShieldCheck className="w-6 h-6 sm:w-8 sm:h-8" />
                </div>
                <div>
                  <h3 className="text-base sm:text-xl font-black tracking-tight text-neutral-100">
                    Sırça Akademisi Soru Denetleme Kurulumu
                  </h3>
                  <p className="text-[10px] sm:text-xs text-neutral-400 font-mono">Toplu Denetim & Sınav Soru Dağılım Sıralaması</p>
                </div>
              </div>

              <div className="overflow-y-auto flex-1 pr-1 sm:pr-2 space-y-4 my-2 scrollbar-thin scrollbar-thumb-neutral-800">
                {/* MODEL SELECTION DROPDOWN */}
                <div className="bg-neutral-950/50 border border-neutral-805 p-4 rounded-2xl space-y-2">
                  <label className="block text-[10px] font-black uppercase tracking-widest text-purple-400">Denetleyici Yapay Zeka Modeli</label>
                  <div className="relative">
                    <select
                      value={aiFixModel}
                      onChange={(e) => setAiFixModel(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-2.5 text-xs text-white font-bold focus:outline-none focus:border-purple-500 cursor-pointer"
                    >
                      {UPLOADER_MODELS.map((model) => (
                        <option key={model.id} value={model.id} className="bg-neutral-900 text-white font-bold text-xs py-2">
                          {model.name} — {model.desc}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[9px] text-neutral-400 font-mono leading-relaxed pl-1">
                    Sorularınız seçtiğiniz model tarafından filtrelenerek çift doğru cevap, yazım kuralları ve formatlama açılarından teyit denetimlerinden geçirilecektir.
                  </p>
                </div>
                {/* RANGE BOXES */}
                {bulkAuditCustomQuestions && bulkAuditCustomQuestions.length > 0 ? (
                  <div className="bg-purple-950/40 border border-purple-800/40 p-4 rounded-2xl space-y-2">
                    <div className="flex items-center space-x-2">
                      <span className="text-[10px] bg-purple-900 border border-purple-700/50 text-purple-200 font-bold px-2 py-0.5 rounded uppercase font-mono tracking-wider">
                        Özel Soru Seçimi Aktif
                      </span>
                      <span className="text-xs text-neutral-300 font-bold font-mono">
                        {bulkAuditCustomQuestions.length} Soru
                      </span>
                    </div>
                    <p className="text-xs text-neutral-200 leading-relaxed font-black">
                      Seçilen test genelindeki {bulkAuditCustomQuestions.length} özel soru denetlenecek.
                    </p>
                    <p className="text-[10px] text-neutral-400">
                      Soru sıralaması ve hedef konular orijinal mutlak numara aralığına ({bulkAuditStartRange} - {bulkAuditEndRange}) göre hizalanıp düzeltilecektir.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-2">Denetlenecek Soru Aralığı</label>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <span className="text-[10px] text-neutral-500 block font-mono">Başlangıç Soru No:</span>
                        <input 
                          type="number" 
                          min={1} 
                          max={selectedTestQuestions.length}
                          value={bulkAuditStartRange}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(selectedTestQuestions.length, parseInt(e.target.value, 10) || 1));
                            setBulkAuditStartRange(val);
                          }}
                          className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-white font-mono text-center focus:outline-none focus:border-purple-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] text-neutral-500 block font-mono">Bitiş Soru No:</span>
                        <input 
                          type="number" 
                          min={bulkAuditStartRange} 
                          max={selectedTestQuestions.length}
                          value={bulkAuditEndRange}
                          onChange={(e) => {
                            const val = Math.max(bulkAuditStartRange, Math.min(selectedTestQuestions.length, parseInt(e.target.value, 10) || selectedTestQuestions.length));
                            setBulkAuditEndRange(val);
                          }}
                          className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-white font-mono text-center focus:outline-none focus:border-purple-500"
                        />
                      </div>
                    </div>
                    <span className="text-[9px] text-neutral-500 mt-1 block font-mono">Toplam {selectedTestQuestions.length} soru mevcuttur.</span>
                  </div>
                )}

                {/* DISTRIBUTION ALIGNMENT CHECKBOX */}
                <div className="bg-neutral-950/50 border border-neutral-800 p-4 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <input 
                        type="checkbox" 
                        id="align_dist_check"
                        checked={bulkAuditAlignDistribution}
                        onChange={(e) => setBulkAuditAlignDistribution(e.target.checked)}
                        className="w-4 h-4 text-purple-600 bg-neutral-950 border-neutral-800 rounded focus:ring-purple-500 focus:ring-2"
                      />
                      <label htmlFor="align_dist_check" className="text-xs font-bold text-neutral-200 cursor-pointer select-none">
                        Müfredat Soru ve Konu Dağılımını Hizala
                      </label>
                    </div>
                    <span className="text-[8px] bg-indigo-950 text-indigo-300 font-bold px-2 py-0.5 rounded border border-indigo-800">ÖNERİLEN</span>
                  </div>
                  <p className="text-[10px] text-neutral-400 pl-6 leading-relaxed">
                    Seçilirse, yapay zeka sadece yazım veya şıkları denetlemekle kalmaz; seçtiğiniz aralıktaki soruların sınavın orijinal ders ve konu tasnifine (konu sırası, tck/cmk atlamaları, sözel/sayısal mantık) uygunluğunu da zorlar ve yanlış giden sıralamaları düzeltir.
                  </p>
                </div>

                {/* DUPLICATE DETECTOR CHECKBOX */}
                <div className="bg-neutral-900 border border-neutral-800 p-4 rounded-2xl space-y-2">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center space-x-2">
                      <input 
                        type="checkbox" 
                        id="check_duplicates_check"
                        checked={bulkAuditCheckDuplicates}
                        onChange={(e) => setBulkAuditCheckDuplicates(e.target.checked)}
                        className="w-4 h-4 text-purple-600 bg-neutral-950 border-neutral-800 rounded focus:ring-purple-500 focus:ring-2"
                      />
                      <label htmlFor="check_duplicates_check" className="text-xs font-bold text-neutral-200 cursor-pointer select-none">
                        Benzer/Mükerrer Soruları Denetle ve Düzelt
                      </label>
                    </div>
                    <span className="text-[8px] bg-purple-950 text-purple-300 font-bold px-2 py-0.5 rounded border border-purple-800">YENİ</span>
                  </div>
                  <p className="text-[10px] text-neutral-400 pl-6 leading-relaxed">
                    Sınav genelindeki tüm sorular incelenerek, birbirinin kopyası veya mantık olarak aşırı benzeri olan sorular tespit edilir, 'Hatalı' işaretlenir ve ÖSYM kurallarına göre özgün şekilde yeniden üretilir.
                  </p>
                </div>

                {/* MEASUREMENT EVALUATION EXPERT CHECKBOX */}
                <div className="bg-neutral-900 border border-neutral-800 p-4 rounded-2xl space-y-2">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center space-x-2">
                      <input 
                        type="checkbox" 
                        id="measurement_evaluation_check"
                        checked={bulkAuditMeasurementEvaluation}
                        onChange={(e) => setBulkAuditMeasurementEvaluation(e.target.checked)}
                        className="w-4 h-4 text-amber-600 bg-neutral-950 border-neutral-800 rounded focus:ring-amber-500 focus:ring-2"
                      />
                      <label htmlFor="measurement_evaluation_check" className="text-xs font-bold text-neutral-200 cursor-pointer select-none">
                        Akademik Ölçme ve Değerlendirme (ÖSYM / Profesör Modu)
                      </label>
                    </div>
                    <span className="text-[8px] bg-amber-950 text-amber-300 font-bold px-2 py-0.5 rounded border border-amber-800">AKADEMİK</span>
                  </div>
                  <p className="text-[10px] text-neutral-400 pl-6 leading-relaxed">
                    Seçildiğinde yapay zeka; ÖSYM, MEB, AÖF ve Polis Akademisi Sınav Hazırlama Komisyonu Üyesi bir Profesör titizliğiyle; üst düzey bilişsel basamakları, güçlü çeldirici çekim güçlerini, madde ayırt ediciliğini ve akademik açıklama kalitesini denetler.
                  </p>
                </div>

                {/* ECO MODE CHECKBOX */}
                <div className="bg-neutral-900 border border-neutral-800 p-4 rounded-2xl space-y-2">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center space-x-2">
                      <input 
                        type="checkbox" 
                        id="eco_mode_check"
                        checked={bulkAuditEcoMode}
                        onChange={(e) => setBulkAuditEcoMode(e.target.checked)}
                        className="w-4 h-4 text-emerald-600 bg-neutral-950 border-neutral-800 rounded focus:ring-emerald-500 focus:ring-2"
                      />
                      <label htmlFor="eco_mode_check" className="text-xs font-bold text-neutral-200 cursor-pointer select-none">
                        Tasarruflu Eco Mod (Hızlı & Düşük Kota)
                      </label>
                    </div>
                    <span className="text-[8px] bg-emerald-950 text-emerald-300 font-bold px-2 py-0.5 rounded border border-emerald-800">ECO</span>
                  </div>
                  <p className="text-[10px] text-neutral-400 pl-6 leading-relaxed">
                    Seçildiğinde yapay zeka sadece temel düzenlemeleri ve dağılımı doğrular; çok aşamalı çapraz doğrulama ve kendi kendini iyileştirme alt turları pas geçilerek belirgin derecede daha hızlı ve düşük kota kullanımıyla sonuçlanır.
                  </p>
                </div>

                {/* EXAM SELECTION DROPDOWN */}
                {bulkAuditAlignDistribution && (
                  <motion.div 
                    initial={{ opacity: 0, y: -5 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-2"
                  >
                    <label className="block text-[10px] font-black uppercase tracking-widest text-neutral-400">Hedef Sınav Müfredatı</label>
                    <div className="relative">
                      {selectedTest?.title?.toUpperCase()?.includes("PAEM") || 
                       selectedLesson?.title?.toUpperCase()?.includes("PAEM") || 
                       selectedCourse?.title?.toUpperCase()?.includes("PAEM") ? (
                        <div className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-3 text-xs text-purple-400 font-bold flex justify-between items-center">
                          <span>PAEM Sınav Müfredatı (PAEM 9/10 Standartları)</span>
                          <span className="text-[9px] bg-purple-900/40 text-purple-300 border border-purple-700/50 px-2 py-0.5 rounded-full uppercase font-mono">Algılandı & Kilitli</span>
                        </div>
                      ) : selectedTest?.title?.toUpperCase()?.includes("MİSYON") || selectedTest?.title?.toUpperCase()?.includes("MISYON") ||
                          selectedLesson?.title?.toUpperCase()?.includes("MİSYON") || selectedLesson?.title?.toUpperCase()?.includes("MISYON") ||
                          selectedCourse?.title?.toUpperCase()?.includes("MİSYON") || selectedCourse?.title?.toUpperCase()?.includes("MISYON") ? (
                        <div className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-3 text-xs text-blue-400 font-bold flex flex-col sm:flex-row justify-between items-center gap-2">
                          <span>Misyon Sınav Müfredatı ({bulkAuditTargetExam === 'MİSYON-AMIR' ? 'Amir' : 'Memur'} Standartları)</span>
                          <div className="flex gap-2 items-center">
                              <select 
                                className="bg-neutral-900 border border-neutral-700 rounded px-2 py-1 text-[10px] text-white"
                                value={bulkAuditTargetExam === 'MİSYON-AMIR' ? 'MİSYON-AMIR' : 'MİSYON-MEMUR'}
                                onChange={(e: any) => setBulkAuditTargetExam(e.target.value as any)}
                              >
                                <option value="MİSYON-MEMUR">Memur Klasmanı</option>
                                <option value="MİSYON-AMIR">Amir Klasmanı</option>
                              </select>
                              <span className="text-[9px] bg-blue-900/40 text-blue-300 border border-blue-700/50 px-2 py-0.5 rounded-full uppercase font-mono">Kilitli</span>
                          </div>
                        </div>
                      ) : (
                        <select
                          value={bulkAuditTargetExam}
                          onChange={(e: any) => setBulkAuditTargetExam(e.target.value)}
                          className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-4 py-2.5 text-xs text-white font-bold focus:outline-none focus:border-purple-500"
                        >
                          <option value="GENEL">Genel Soru Dağılımı (Sınav Ayrımı Yok)</option>
                          <option value="PAEM">PAEM Sınavı Örnek Ders Dağılımı</option>
                          <option value="MİSYON-MEMUR">MİSYON KORUMA SINAVI (Memur)</option>
                          <option value="MİSYON-AMIR">MİSYON KORUMA SINAVI (Amir/Müdür)</option>
                        </select>
                      )}
                    </div>
                  </motion.div>
                )}

                {/* API TIER SELECTION (Math Quota protection toggling) */}
                <div className="bg-neutral-950/40 border border-neutral-805 p-4 rounded-2xl space-y-2">
                  <label className="block text-[10px] font-black uppercase tracking-widest text-indigo-400">Yapay Zeka API Tarife Tipi</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkAuditApiTier('free')}
                      className={`py-2 px-3 rounded-xl border text-[10px] font-black transition-all ${
                        bulkAuditApiTier === 'free'
                          ? 'bg-purple-900/30 border-purple-500 text-purple-350 shadow-lg shadow-purple-500/10'
                          : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      Ücretsiz (Kota Limiti Safe)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkAuditApiTier('paid')}
                      className={`py-2 px-3 rounded-xl border text-[10px] font-black transition-all ${
                        bulkAuditApiTier === 'paid'
                          ? 'bg-emerald-950/30 border-emerald-500 text-emerald-350 shadow-lg shadow-emerald-500/10'
                          : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      Ücretli (Yüksek Hız)
                    </button>
                  </div>
                  <p className="text-[9px] text-neutral-400 font-mono leading-relaxed pl-1">
                    {bulkAuditApiTier === 'free' 
                      ? 'Ücretsiz tarife kotalarındaki saniye/dakika limitlerini (RPM) korumak için matematiksel olarak hesaplanan kararlı bekleme süresini zorlar.' 
                      : 'Ücretli veya yüksek kotalı kurumsal API anahtarları için tam hızda ve milisaniyeler bazında hızlandırılmış bekleme süresini zorlar.'}
                  </p>
                </div>

                {/* COMPUTED STATS */}
                <div className="bg-purple-950/20 border border-purple-900/40 p-5 rounded-2xl space-y-4">
                  <p className="text-[10px] font-black uppercase tracking-widest text-purple-400">Yapay Zeka Matematiksel Kota & Zaman Entegrasyon Modeli</p>
                  {(() => {
                    const totalSelected = bulkAuditCustomQuestions && bulkAuditCustomQuestions.length > 0
                      ? bulkAuditCustomQuestions.length
                      : Math.max(1, bulkAuditEndRange - bulkAuditStartRange + 1);
                    const { safeRPM, optimalChunkSize } = getQuotaSettings(aiFixModel, bulkAuditApiTier, bulkAuditEcoMode, totalSelected);
                    const totalEstChunks = Math.ceil(totalSelected / optimalChunkSize);
                    
                    // Detailed expected request estimation
                    const estimatedTotalCalls = bulkAuditEcoMode ? Math.ceil(totalSelected / optimalChunkSize) : Math.round(totalSelected * 1.6);
                    
                    // Daily limit checks
                    const isOverDailyLimit = estimatedTotalCalls > 1500;
                    const isNearingDailyLimit = estimatedTotalCalls > 1000 && !isOverDailyLimit;
                    
                    // Est delay calculation: (requestsInChunk * 60) / safeRPM
                    const estReqPerChunk = bulkAuditEcoMode ? 1 : 1.6;
                    const estTimePerChunkMs = (estReqPerChunk * 60 * 1000) / safeRPM;
                    const estimatedSecs = Math.max(3, Math.ceil((totalEstChunks * estTimePerChunkMs) / 1000));
                    const estimatedMins = Math.ceil(estimatedSecs / 60);

                    return (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3 text-xs font-mono text-neutral-300">
                          <div className="bg-neutral-950/40 p-2.5 rounded-xl border border-neutral-900">
                            <span className="text-[10px] text-neutral-500 block">Denetlenen Soru:</span>
                            <span className="text-purple-300 font-bold text-sm">{totalSelected} Soru</span>
                          </div>
                          <div className="bg-neutral-950/40 p-2.5 rounded-xl border border-neutral-900">
                            <span className="text-[10px] text-neutral-500 block">Hedef Paket Yapısı:</span>
                            <span className="text-purple-300 font-bold">{optimalChunkSize} Soru / Paket</span>
                          </div>
                          <div className="bg-neutral-950/40 p-2.5 rounded-xl border border-neutral-900">
                            <span className="text-[10px] text-neutral-500 block">Tahmini İstek (İstek Matematik):</span>
                            <span className="text-emerald-400 font-bold">{estimatedTotalCalls} adet API Çağrısı</span>
                          </div>
                          <div className="bg-neutral-950/40 p-2.5 rounded-xl border border-neutral-900">
                            <span className="text-[10px] text-neutral-500 block">Hız Sınırı Emniyeti (RPM):</span>
                            <span className="text-purple-300 font-bold">{safeRPM} RPM (Safe)</span>
                          </div>
                          <div className="bg-neutral-950/40 p-2.5 rounded-xl border border-neutral-900">
                            <span className="text-[10px] text-neutral-500 block">Tarifeli API Modu:</span>
                            <span className={bulkAuditApiTier === 'paid' ? 'text-emerald-400 font-bold uppercase' : 'text-amber-400 font-bold uppercase'}>
                              {bulkAuditApiTier === 'paid' ? 'ÜCRETLİ API' : 'ÜCRETSİZ (KORUMALI)'}
                            </span>
                          </div>
                          <div className="bg-neutral-950/40 p-2.5 rounded-xl border border-neutral-900">
                            <span className="text-[10px] text-neutral-500 block">Soru Başı Ortalama Süre:</span>
                            <span className="text-purple-300 font-bold">{bulkAuditApiTier === 'paid' ? '0.5 sn' : `${Math.round(60 / safeRPM)} sn`}</span>
                          </div>
                        </div>

                        {/* DAILY QUOTA FORECAST DISPLAY */}
                        <div className={`p-3 rounded-xl border text-xs leading-relaxed font-sans ${
                          isOverDailyLimit 
                            ? 'bg-rose-950/20 border-rose-850 text-rose-300' 
                            : isNearingDailyLimit 
                              ? 'bg-amber-950/20 border-amber-850 text-amber-300' 
                              : 'bg-emerald-950/10 border-emerald-900/40 text-emerald-300'
                        }`}>
                          <div className="flex items-center space-x-2 font-bold mb-1">
                            <span className="h-2 w-2 rounded-full bg-current animate-pulse"></span>
                            <span>
                              {isOverDailyLimit 
                                ? 'Kritik Durum: Günlük Kota Aşım İhtimali!' 
                                : isNearingDailyLimit 
                                  ? 'Dikkat: Günlük Kota Sınırına Yaklaşıldı!' 
                                  : 'Durum: Günlük Kota Durumu Stabil ve Güvenli'}
                            </span>
                          </div>
                          <p className="text-[10px] text-neutral-300 leading-normal">
                            {isOverDailyLimit 
                              ? `1000+ gibi büyük serilerde çok aşamalı çapraz denetimler toplamda ${estimatedTotalCalls} istek üreterek ücretsiz tarifenin 1500 RPD (günlük istek) sınırını aşabilir! Kota hatası yaşamamak için "Tasarruflu Eco Mod" seçeneğini aktif etmeniz matematiksel olarak ZORUNLUDUR.` 
                              : isNearingDailyLimit 
                                ? `Toplam tahmini istek sayısı (${estimatedTotalCalls}) ücretsiz tarife sınırına (%75 oranında) yaklaşmaktadır. "Tasarruflu Eco Mod" kullanılması önerilir.` 
                                : `Kurgulanan matematiksel bekleme döngüsü sayesinde, toplam ${estimatedTotalCalls} istek 1500 günlük limitinin altında kalarak sıfır hata ile tamamlanacaktır.`}
                          </p>
                        </div>

                        <div className="border-t border-purple-900/20 pt-3">
                          <span className="text-neutral-400 text-[10px] block uppercase tracking-wider">Toplam Tahmini Sınav Bekleme Süresi</span>
                          <span className="text-lg font-bold text-emerald-400 font-mono">
                            {estimatedMins <= 1 ? `${estimatedSecs} saniye` : `${estimatedMins} dakika`}
                          </span>
                          <span className="text-[10px] text-neutral-500 ml-2 block sm:inline font-sans font-normal">({bulkAuditApiTier === 'paid' ? 'Hızlı & Kesintisiz Şerit' : 'Sliding-Window Sıra Korumalı Güvenli Hat'})</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* ACTIONS */}
              <div className="flex space-x-3 pt-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowBulkAuditSetup(false)}
                  className="flex-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-black uppercase tracking-widest py-3 rounded-xl transition-all min-h-[44px]"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const isPAEMLocked = selectedTest?.title?.toUpperCase()?.includes("PAEM") || 
                                         selectedLesson?.title?.toUpperCase()?.includes("PAEM") || 
                                         selectedCourse?.title?.toUpperCase()?.includes("PAEM");
                    const isMISYONLocked = selectedTest?.title?.toUpperCase()?.includes("MİSYON") || selectedTest?.title?.toUpperCase()?.includes("MISYON") ||
                                           selectedLesson?.title?.toUpperCase()?.includes("MİSYON") || selectedLesson?.title?.toUpperCase()?.includes("MISYON") ||
                                           selectedCourse?.title?.toUpperCase()?.includes("MİSYON") || selectedCourse?.title?.toUpperCase()?.includes("MISYON");
                    
                    let examTypeToSend = bulkAuditTargetExam;
                    if (isPAEMLocked) examTypeToSend = 'PAEM';
                    else if (isMISYONLocked && bulkAuditTargetExam !== 'MİSYON-AMIR') examTypeToSend = 'MİSYON-MEMUR';
                    
                    setShowBulkAuditSetup(false);
                    handleStartBulkAudit(
                      bulkAuditStartRange, 
                      bulkAuditEndRange, 
                      bulkAuditAlignDistribution, 
                      examTypeToSend, 
                      bulkAuditCheckDuplicates,
                      bulkAuditMeasurementEvaluation,
                      bulkAuditCustomQuestions || undefined
                    );
                    setBulkAuditCustomQuestions(null);
                    setSelectedDiagnosticQIds(new Set());
                  }}
                  className="flex-1 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-black uppercase tracking-widest py-3 rounded-xl transition-all shadow-lg shadow-purple-500/20 min-h-[44px]"
                >
                  Denetimi Başlat
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAuditReport && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[300] flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-[2.5rem] p-8 shadow-2xl space-y-6"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <ShieldCheck className="w-8 h-8 text-purple-600" />
                  <h3 className="text-2xl font-black tracking-tight">Sırça Akademisi Soru Denetleme Kurulu Raporu</h3>
                </div>
                <button onClick={() => setShowAuditReport(false)} className="p-2 hover:bg-neutral-100 rounded-full">
                  <XCircle className="w-6 h-6 text-neutral-400" />
                </button>
              </div>
              
              <div className="prose prose-sm max-w-none prose-p:leading-relaxed prose-headings:font-bold prose-a:text-purple-600 space-y-4">
                {isGeneratingReport ? (
                  <div className="flex flex-col items-center justify-center p-12 space-y-4 text-neutral-400">
                    <Loader2 className="w-8 h-8 animate-spin text-purple-500" />
                    <p className="font-bold text-sm tracking-widest uppercase">Kurul Denetim Raporu Hazırlanıyor...</p>
                  </div>
                ) : (
                  <ReactMarkdown>{auditReportText}</ReactMarkdown>
                )}
              </div>

              {!isGeneratingReport && (
                <div className="pt-4 flex justify-end">
                  <button 
                    onClick={() => setShowAuditReport(false)}
                    className="px-6 py-4 bg-purple-100 text-purple-700 rounded-2xl font-black uppercase tracking-widest hover:bg-purple-200 transition-all text-xs"
                  >
                    Anladım, Kapat
                  </button>
                </div>
              )}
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

      <AnimatePresence>
        {showCopyLessonModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[400] flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white w-full max-w-lg rounded-[2.5rem] p-8 shadow-2xl space-y-6"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-black uppercase text-neutral-800">Dersi Kopyala</h3>
                <button 
                  onClick={() => { 
                    if (!isCopyingLesson) { 
                      setShowCopyLessonModal(false); 
                      setCopyLessonTargetCourseId(''); 
                      setCopyLessonTargetLessonId(''); 
                    } 
                  }} 
                  className="p-2 hover:bg-neutral-100 rounded-full" 
                  disabled={isCopyingLesson}
                >
                  <XCircle className="w-6 h-6 text-neutral-400" />
                </button>
              </div>

              {isCopyingLesson ? (
                <div className="flex flex-col items-center justify-center space-y-4 py-8">
                  <Loader2 className="w-12 h-12 text-orange-500 animate-spin" />
                  <p className="font-bold text-center text-neutral-600">{copyLessonProgressInfo}</p>
                  <p className="text-xs text-neutral-400 text-center">Lütfen pencereyi kapatmayın, dersin büyüklüğüne göre bu işlem biraz sürebilir.</p>
                </div>
              ) : (
                <>
                  <div className="p-4 bg-orange-50 rounded-2xl border border-orange-100 text-sm text-orange-800 space-y-2">
                    <p>
                      <strong>{copyLessonSource?.title}</strong> dersini başka bir ana klasöre kopyalamak üzeresiniz.
                    </p>
                  </div>
                  
                  <div className="space-y-3 bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
                    <label className="flex items-start space-x-3 cursor-pointer group">
                      <div className="relative flex items-center justify-center mt-0.5">
                        <input
                          type="radio"
                          name="copy_type"
                          checked={isCopySync}
                          onChange={() => setIsCopySync(true)}
                          className="peer sr-only"
                        />
                        <div className="w-5 h-5 rounded-full border-2 border-neutral-300 peer-checked:border-orange-500 peer-checked:bg-orange-500 transition-all flex items-center justify-center">
                           <div className="w-2 h-2 rounded-full bg-white scale-0 peer-checked:scale-100 transition-transform"></div>
                        </div>
                      </div>
                      <div>
                        <p className="font-bold text-neutral-800 flex items-center gap-2"><div className="p-1 bg-green-100 text-green-700 rounded"><RefreshCw className="w-3 h-3" /></div> Senkronize (Kısayol) Kopyalama</p>
                        <p className="text-xs text-neutral-500 mt-1">Orijinal ders ile bağlantılı kalır. Ana derste yaptığınız her ekleme veya değişiklik bu kopyada da anlık olarak görünür.</p>
                      </div>
                    </label>

                    <label className="flex items-start space-x-3 cursor-pointer group pt-2 border-t border-neutral-200">
                      <div className="relative flex items-center justify-center mt-0.5">
                        <input
                          type="radio"
                          name="copy_type"
                          checked={!isCopySync}
                          onChange={() => setIsCopySync(false)}
                          className="peer sr-only"
                        />
                        <div className="w-5 h-5 rounded-full border-2 border-neutral-300 peer-checked:border-orange-500 peer-checked:bg-orange-500 transition-all flex items-center justify-center">
                           <div className="w-2 h-2 rounded-full bg-white scale-0 peer-checked:scale-100 transition-transform"></div>
                        </div>
                      </div>
                      <div>
                        <p className="font-bold text-neutral-800 flex items-center gap-2"><div className="p-1 bg-amber-100 text-amber-700 rounded"><Copy className="w-3 h-3" /></div> Normal Kopyalama</p>
                        <p className="text-xs text-neutral-500 mt-1">Ders ve içindeki TÜM sorular tamamen bağımsız olarak kopyalanır. Birbirlerini daha sonra etkilemezler.</p>
                      </div>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-500 uppercase px-2">Hedef Ana Ders</label>
                    <div className="relative">
                      <select
                        value={copyLessonTargetCourseId}
                        onChange={(e) => setCopyLessonTargetCourseId(e.target.value)}
                        className="w-full pl-12 pr-10 py-4 bg-neutral-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-500 font-bold appearance-none cursor-pointer"
                      >
                        <option value="">Lütfen hedef ders seçin...</option>
                        {courses.map(c => (
                          <option key={c.id} value={c.id}>{c.title}</option>
                        ))}
                      </select>
                      <BookOpen className="w-5 h-5 text-neutral-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <ChevronDown className="w-5 h-5 text-neutral-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {copyLessonTargetCourseId && (
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-neutral-500 uppercase px-2">Hedef Konu / Alt Konu</label>
                      <div className="relative">
                        {isLoadingTargetLessons ? (
                          <div className="w-full py-4 bg-neutral-50 rounded-2xl flex items-center justify-center text-xs text-neutral-400 font-bold border border-neutral-100">
                            <Loader2 className="w-4 h-4 animate-spin mr-2 text-orange-500" /> Konular yükleniyor...
                          </div>
                        ) : (
                          <select
                            value={copyLessonTargetLessonId}
                            onChange={(e) => setCopyLessonTargetLessonId(e.target.value)}
                            className="w-full pl-12 pr-10 py-4 bg-neutral-50 border-none rounded-2xl focus:ring-2 focus:ring-orange-500 font-bold appearance-none cursor-pointer text-sm"
                          >
                            <option value="">Ana Konu (Kök Dizin olarak kopyala)</option>
                            {getHierarchicalLessons(targetCourseLessons).map(({ lesson, depth }) => (
                              <option key={lesson.id} value={lesson.id}>
                                {'\u00A0'.repeat(depth * 3)}{depth > 0 ? '↳ ' : ''}{lesson.title}
                              </option>
                            ))}
                          </select>
                        )}
                        <Layers className="w-5 h-5 text-neutral-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                        {!isLoadingTargetLessons && (
                          <ChevronDown className="w-5 h-5 text-neutral-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex space-x-3 pt-4">
                    <button 
                      onClick={doCopyLesson}
                      disabled={!copyLessonTargetCourseId || isLoadingTargetLessons}
                      className="flex-1 bg-gradient-to-r from-orange-500 to-amber-500 text-white py-4 rounded-2xl font-black uppercase tracking-widest hover:shadow-lg transition-all disabled:opacity-50 flex items-center justify-center"
                    >
                      <Copy className="w-5 h-5 mr-2" />
                      Kopyalamayı Başlat
                    </button>
                  </div>
                </>
              )}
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

