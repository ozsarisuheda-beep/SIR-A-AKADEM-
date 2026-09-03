import React, { useState, useEffect, useRef } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded, updateContentVersion, auth, fetchExistingCourseQuestions } from '../firebase';
import { collection, writeBatch, doc, getDocs, query, where, getDoc, deleteDoc, setDoc } from 'firebase/firestore';
import { formatExamText, cleanOptionText, repairDisjointedTurkishText } from '../lib/textUtils';
import { Course, Lesson, Test } from '../types';
import { Upload, CheckCircle, AlertCircle, Loader2, HelpCircle, FileText, FileUp, FileCode, Sparkles, X, Pencil, FileDown, BrainCircuit, Bot, ChevronDown, Plus, Eye, Trash2, Youtube, Layers, BookOpen, Target, FastForward, Printer, Mic, Square } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { safeMarkdownComponents, inlineMarkdownComponents } from '../lib/markdownUtils';
import 'katex/dist/katex.min.css';
import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import { formatQuestionWithAI, extractQuestionsFromImage, generateQuestionsFromContent, generateQuestionsFromImages, extractTextFromImages, getAIStatus, getYoutubeTranscript, generateMaterialsFromContent, fixOptionWithAI, fixQuestionTextWithAI, transcribeAudioWithGemini, enhanceOrGenerateSVGWithAI } from '../services/geminiService';
import { exportQuestionsToWord, exportQuestionsToPDF, printQuestions } from '../lib/exportUtils';
// Version: 1.2.0 - Gemini 3 Only
import { UPLOADER_MODELS, EXAM_TYPES, QUESTION_STYLES, TRIAL_TYPES } from '../constants';
import { AdminAIChatAssistant } from './AdminAIChatAssistant';

// PDF.js worker setup
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.mjs`;

interface QuestionUploaderProps {
  courses: Course[];
  lessons: Lesson[];
  selectedCourse: Course | null;
  selectedLesson: Lesson | null;
  tests: Test[];
  initialTestId?: string;
  embedded?: boolean;
}

const EXAMPLE_TEMPLATE = [
  {
    "text": "Soru metni buraya gelecek...",
    "options": ["A Seçeneği", "C Seçeneği", "D Seçeneği", "B Seçeneği", "E Seçeneği"],
    "correctAnswer": 0,
    "explanation": "Çözüm açıklaması..."
  }
];

const MemoizedTextArea = React.memo(({ 
  value, 
  onChange, 
  onPaste,
  disabled, 
  isGeneratingAI,
  editRef
}: { 
  value: string, 
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void, 
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void,
  disabled: boolean, 
  isGeneratingAI: boolean,
  editRef: React.RefObject<HTMLTextAreaElement | null>
}) => {
  return (
    <textarea 
      ref={editRef}
      className={`w-full h-80 p-4 rounded-2xl border-none font-mono text-xs transition-all ${
        isGeneratingAI ? 'bg-amber-50 ring-2 ring-amber-300' : 'bg-neutral-50 focus:ring-2 focus:ring-neutral-900'
      }`}
      placeholder={isGeneratingAI ? "AI şu an bu metni analiz ediyor, lütfen bekleyin..." : "Kaynak metni buraya yapıştırın veya 'Dosyadan Oku' butonunu kullanın..."}
      value={value}
      onChange={onChange}
      onPaste={onPaste}
      disabled={disabled}
    />
  );
});

export default function QuestionUploader({ courses, lessons, selectedCourse, selectedLesson, tests, initialTestId, embedded }: QuestionUploaderProps) {
  const [jsonInput, setJsonInput] = useState(() => {
    // In embedded mode, start fresh or read safely
    try {
      if (embedded) return '';
      return localStorage.getItem('sirca_ai_job_input') || '';
    } catch { return ''; }
  });

  const handleJsonInputChange = React.useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setJsonInput(e.target.value);
  }, []);

  // Debounced localStorage sync to avoid I/O bottlenecks during typing/opening
  useEffect(() => {
    if (embedded) return;
    const timer = setTimeout(() => {
      try {
        if (jsonInput) {
          localStorage.setItem('sirca_ai_job_input', jsonInput);
        } else {
          localStorage.removeItem('sirca_ai_job_input');
        }
      } catch (e) {}
    }, 1000);
    return () => clearTimeout(timer);
  }, [jsonInput, embedded]);

  const [loading, setLoading] = useState(false);
  const [clearExisting, setClearExisting] = useState(true);
  const [parsedCount, setParsedCount] = useState<number>(0);
  const [isExtracting, setIsExtracting] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [isFetchingYoutube, setIsFetchingYoutube] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [useAIEnrichment, setUseAIEnrichment] = useState(true);
  const [useVisionAI, setUseVisionAI] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [previewQuestions, setPreviewQuestions] = useState<any[]>(() => {
    if (embedded) return [];
    try {
      const saved = localStorage.getItem('sirca_ai_job_preview');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  
  useEffect(() => {
    if (embedded) return;
    const timer = setTimeout(() => {
      try {
        if (previewQuestions.length > 0) {
          localStorage.setItem('sirca_ai_job_preview', JSON.stringify(previewQuestions));
        } else {
          localStorage.removeItem('sirca_ai_job_preview');
        }
      } catch (e) { console.error('Localstorage save error', e); }
    }, 1000);
    return () => clearTimeout(timer);
  }, [previewQuestions, embedded]);
  
  // NEVER auto-open preview modal on mount to avoid heavy KaTeX rendering freeze
  const [showPreview, setShowPreview] = useState(false);
  const [previewDisplayLimit, setPreviewDisplayLimit] = useState(15);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [aiQuestionCount, setAiQuestionCount] = useState(10);
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<{ current: number, total: number } | null>(null);
  const [selectedModelId, setSelectedModelId] = useState('gemini-3-flash-preview');
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [selectedExamType, setSelectedExamType] = useState(() => {
    const courseTitle = selectedCourse?.title?.toUpperCase() || '';
    if (courseTitle.includes('PAEM')) return 'PAEM';
    if (courseTitle.includes('MİSYON') || courseTitle.includes('MISYON')) return 'MİSYON-MEMUR';
    if (courseTitle.includes('KPSS')) return 'KPSS';
    if (courseTitle.includes('EKYS')) return 'EKYS';
    return 'Genel';
  });
  const [showExamSelector, setShowExamSelector] = useState(false);
  const [selectedForeignLanguage, setSelectedForeignLanguage] = useState('İngilizce');
  const [showForeignLanguageSelector, setShowForeignLanguageSelector] = useState(false);
  const FOREIGN_LANGUAGES = ['İngilizce', 'Almanca', 'Fransızca'];
  
  const [selectedTrialType, setSelectedTrialType] = useState('STANDARD');
  const [showTrialTypeSelector, setShowTrialTypeSelector] = useState(false);
  const [selectedQuestionStyle, setSelectedQuestionStyle] = useState('MIX');
  const [showStyleSelector, setShowStyleSelector] = useState(false);
  const [fixingOptionId, setFixingOptionId] = useState<string | null>(null);

  const [dbQuestionCount, setDbQuestionCount] = useState<number>(0);
  const [isLoadingDbCount, setIsLoadingDbCount] = useState<boolean>(false);
  const [isAligning, setIsAligning] = useState<boolean>(false);
  const [showAlignmentPanel, setShowAlignmentPanel] = useState<boolean>(false);
  const [showSplitModal, setShowSplitModal] = useState<boolean>(false);
  const [loadedDbQuestions, setLoadedDbQuestions] = useState<any[]>([]);
  const [isLoadingDbList, setIsLoadingDbList] = useState<boolean>(false);
  const [showAIChatPanel, setShowAIChatPanel] = useState<boolean>(false);

  const handleAddAIChatQuestions = (newQuestions: any[]) => {
    if (!newQuestions || newQuestions.length === 0) return;
    setPreviewQuestions(prev => [...prev, ...newQuestions]);
    setShowPreview(true);
    setStatus({
      type: 'success',
      message: `${newQuestions.length} adet soru Sırça AI Sohbetinden başarıyla önizlemeye aktarıldı. Sisteme kaydetmek için Önizleme penceresinden onaylayabilirsiniz.`
    });
  };

  const handleAIFixOption = async (qIdx: number, oIdx: number, q: any) => {
    try {
      setFixingOptionId(`${qIdx}-${oIdx}`);
      const fixedText = await fixOptionWithAI(q.text || '', q.options || [], oIdx, q.correctAnswer || 0, q.explanation || '', selectedModelId);
      if (fixedText) {
        setPreviewQuestions(prev => {
          const newQuestions = [...prev];
          const newOptions = [...newQuestions[qIdx].options];
          newOptions[oIdx] = fixedText;
          newQuestions[qIdx] = { ...newQuestions[qIdx], options: newOptions };
          return newQuestions;
        });
      }
    } catch (error: any) {
      alert(`AI düzeltme hatası: ${error.message}`);
    } finally {
      setFixingOptionId(null);
    }
  };

  const handleAIFixQuestionText = async (qIdx: number, q: any) => {
    try {
      setFixingOptionId(`${qIdx}-text`);
      const fixedText = await fixQuestionTextWithAI(q.text || '', q.options || [], q.correctAnswer || 0, q.explanation || '', selectedModelId);
      if (fixedText) {
        setPreviewQuestions(prev => {
          const newQuestions = [...prev];
          newQuestions[qIdx] = { ...newQuestions[qIdx], text: fixedText };
          return newQuestions;
        });
      }
    } catch (error: any) {
      alert(`AI düzeltme hatası: ${error.message}`);
    } finally {
      setFixingOptionId(null);
    }
  };

  const handleAIEnhanceSVG = async (qIdx: number, q: any) => {
    try {
      setFixingOptionId(`${qIdx}-svg`);
      const fixedText = await enhanceOrGenerateSVGWithAI(
        q.text || '',
        q.options || [],
        q.correctAnswer || 0,
        q.explanation || '',
        selectedModelId
      );
      if (fixedText) {
        setPreviewQuestions(prev => {
          const newQuestions = [...prev];
          newQuestions[qIdx] = { ...newQuestions[qIdx], text: fixedText };
          return newQuestions;
        });
      }
    } catch (error: any) {
      alert(`AI Görsel Çizim hatası: ${error.message}`);
    } finally {
      setFixingOptionId(null);
    }
  };
  const [aiGenTypes, setAiGenTypes] = useState<('test' | 'flash' | 'mnemonic' | 'story' | 'summary')[]>(['test']);
  const [selectedEnglishLevel, setSelectedEnglishLevel] = useState('B1');
  const [showEnglishLevelSelector, setShowEnglishLevelSelector] = useState(false);
  const [storySource, setStorySource] = useState<'content' | 'topic' | 'vocabulary'>('content');
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [isTabletMode, setIsTabletMode] = useState(true); // Default true for safety
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ type: 'success' | 'error' | 'info' | 'warning', message: string } | null>(null);
  const [aiResumeData, setAiResumeData] = useState<{
    resumeBatchIndex: number;
    totalBatches: number;
    charsPerBatch: number;
    testsAlreadySaved: number;
    targetCount: number;
    textContent: string;
  } | null>(null);
  const abortAIRef = useRef<boolean>(false);

  const editRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!jsonInput || !jsonInput.trim()) {
      setParsedCount(0);
      return;
    }

    const timer = setTimeout(() => {
      try {
        // Hızlı, donmasız ve hafif soru başlangıcı tespiti:
        // Cevap anahtarı satırlarını (ör: "1. A" veya "29. B") ve tekil şık/sayı satırlarını hariç tutar
        const lines = jsonInput.split('\n');
        let count = 0;
        const qRegex = /^\s*(?:(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)\s*\d+|\d+\s*[\.\)\-])/i;
        const ansKeyRegex = /^\s*\d+\s*[\.\)\-]\s*[A-Ea-e]\s*$/;
        const ruleHeaderRegex = /^\s*\d+\s*[\.\)\-]\s*(?:Bu testte|Cevaplarınızı|Sınav|Açıklama|Kitapçık)/i;

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (qRegex.test(line)) {
            // Cevap anahtarı veya sınav kural başlığı ise sayma
            if (ansKeyRegex.test(line) || ruleHeaderRegex.test(line)) {
              continue;
            }
            count++;
          }
        }
        setParsedCount(count);
      } catch (err) {
        console.error("Manual question count estimation error:", err);
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [jsonInput]);

  useEffect(() => {
    // Check if user is admin or permitted for file uploads
    const checkPermissions = async () => {
      if (auth.currentUser) {
        // Hardcoded primary admin from user metadata
        if (auth.currentUser.email === 'asirca21.donem@gmail.com') {
          setIsAdmin(true);
          return;
        }

        try {
          const userDoc = await getDoc(doc(db, 'users', auth.currentUser.uid));
          if (userDoc.exists() && (userDoc.data().role === 'admin' || userDoc.data().canUploadFiles)) {
            setIsAdmin(true);
          }
        } catch (e) {
          console.error("Error checking permissions:", e);
        }
      }
    };
    checkPermissions();
  }, []);

  const isYoutubeUrl = (text: string): boolean => {
    const url = text.trim();
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
    if (regExp.test(url)) return true;
    if (url.includes('youtube.com') || url.includes('youtu.be')) return true;
    return false;
  };

  const triggerYoutubeFetch = async (url: string) => {
    if (!url || !url.trim()) return;
    const cleanUrl = url.trim();
    setIsFetchingYoutube(true);
    setStatus({ type: 'info', message: 'YouTube altyazıları çekiliyor...' });
    try {
      const transcript = await getYoutubeTranscript(cleanUrl);
      if (transcript) {
        setJsonInput(transcript);
        setStatus({ type: 'success', message: 'Altyazı başarıyla alındı. Şimdi "ÜRETİMİ BAŞLAT" butonuna basabilirsiniz.' });
        setYoutubeUrl('');
      }
    } catch (err: any) {
      console.error("Youtube fetch error", err);
      const errMsg = err.message || "";
      const suggestion = err.response?.data?.suggestion || "";
      
      if (errMsg.includes("altyazıları kapalı") || errMsg.includes("bulunmuyor")) {
        setStatus({ 
          type: 'error', 
          message: `Bu videonun altyazıları (manuel veya otomatik) bulunamadı veya kapalı. ${suggestion}` 
        });
      } else {
        setStatus({ 
          type: 'error', 
          message: `YouTube hatası: ${errMsg}. ${suggestion}` 
        });
      }
    } finally {
      setIsFetchingYoutube(false);
    }
  };

  const handleYoutubeFetch = async () => {
    if (!youtubeUrl.trim()) return;
    await triggerYoutubeFetch(youtubeUrl);
  };

  const handleYoutubePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (pastedText && isYoutubeUrl(pastedText)) {
      setYoutubeUrl(pastedText);
      // Wait briefly for state update or pass directly
      setTimeout(() => {
        triggerYoutubeFetch(pastedText);
      }, 50);
    }
  };

  const handleMainTextAreaPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (pastedText && isYoutubeUrl(pastedText)) {
      e.preventDefault(); // Don't paste the link directly
      setYoutubeUrl(pastedText);
      setTimeout(() => {
        triggerYoutubeFetch(pastedText);
      }, 50);
    }
  };

  const handleStartRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = async () => {
          const base64Data = reader.result as string;
          const base64Audio = base64Data.split(',')[1];
          if (!base64Audio) return;

          setIsTranscribing(true);
          setStatus({ type: 'info', message: "Ses kaydınız Gemini AI ile analiz ediliyor..." });
          
          try {
            const transcript = await transcribeAudioWithGemini(base64Audio, "audio/webm", "Bu ses kaydını tam ve hatasız olarak deşifre et. Noktalama işaretlerine dikkat et.");
            if (transcript) {
              setJsonInput(prev => prev ? prev + "\n\n[Sesli Not]\n" + transcript : "[Sesli Not]\n" + transcript);
              setStatus({ type: 'success', message: "Sesli not başarıyla okundu. Üretime başlayabilirsiniz." });
            } else {
              setStatus({ type: 'warning', message: "Ses çözümlenemedi." });
            }
          } catch (error: any) {
            console.error("Transcription error:", error);
            setStatus({ type: 'error', message: `Ses çeviri hatası: ${error.message}` });
          } finally {
            setIsTranscribing(false);
          }
        };
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setStatus({ type: 'info', message: "Sesiniz kaydediliyor. Bitirmek için düğmeye tekrar basın." });
    } catch (err) {
      console.error("Microphone access error:", err);
      alert("Mikrofona erişim sağlanamadı. Lütfen tarayıcı izinlerini kontrol edin.");
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const toggleRecording = () => {
    if (isRecording) {
      handleStopRecording();
    } else {
      handleStartRecording();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    // Filter files
    const imageFiles = files.filter(f => f.type.startsWith('image/'));
    const docFiles = files.filter(f => !f.type.startsWith('image/'));

    // Handle Images
    if (imageFiles.length > 0) {
      setStatus({ type: 'info', message: `${imageFiles.length} adet görsel hazırlanıyor...` });
      try {
        const imageBase64s: string[] = [];
        for (let i = 0; i < imageFiles.length; i++) {
          const file = imageFiles[i];
          setStatus({ type: 'info', message: `Görsel ${i + 1}/${imageFiles.length} optimize ediliyor...` });
          
          // Ana iş parçacığını rahatlatmak için kısa yield
          await new Promise(r => setTimeout(r, 10));

          // Sequential processing to save memory on tablets
          const processedBase64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            
            // Add a safety timeout for tablets
            const timeout = setTimeout(() => {
              reject(new Error('Görsel işleme zaman aşımına uğradı. Dosya çok büyük olabilir.'));
            }, 15000);

            reader.onload = async (e) => {
              const base64 = e.target?.result as string;
              
              const img = new Image();
              // CRITICAL for tablets: Set handlers BEFORE src
              img.onload = () => {
                clearTimeout(timeout);
                try {
                  const canvas = document.createElement('canvas');
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return reject(new Error('Canvas context oluşturulamadı.'));
                  
                  // OCR için dinamik genişlik ve bellek dostu ölçeklendirme
                  const MAX_WIDTH = isTabletMode ? 1024 : 1400;
                  const quality = isTabletMode ? 0.6 : 0.75;
                  
                  const scale = Math.min(1, MAX_WIDTH / img.width);
                  canvas.width = img.width * scale;
                  canvas.height = img.height * scale;
                  
                  ctx.fillStyle = 'white';
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                  ctx.imageSmoothingEnabled = true;
                  ctx.imageSmoothingQuality = 'medium';
                  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                  
                  const result = canvas.toDataURL('image/jpeg', quality);
                  img.src = ''; // Clear memory
                  resolve(result);
                } catch (canvasErr) {
                  reject(canvasErr);
                }
              };
              img.onerror = () => {
                clearTimeout(timeout);
                reject(new Error('Görsel yüklenemedi.'));
              };
              img.src = base64;
            };
            reader.onerror = () => {
              clearTimeout(timeout);
              reject(new Error('Dosya okunamadı.'));
            };
            reader.readAsDataURL(file);
          });
          
          imageBase64s.push(processedBase64);
        }

        if (useVisionAI) {
          setIsExtracting(true);
          setStatus({ type: 'info', message: `${imageBase64s.length} adet görsel Yapay Zeka Vision (OCR) ile çözümleniyor...` });
          try {
            const extractedText = await extractTextFromImages(
              imageBase64s, 
              selectedModelId,
              "Aşağıdaki görsel veya belgede yer alan TÜM soru ve bilgileri hiçbir soru veya şıkkı atlamadan orijinal yapısıyla harfiyen ve eksiksiz çıkar. ÖZELLİKLE DİKKAT: Geometri, matematik, harita, grafik veya şekilli sorularda (şekil altı/yanı soru metinleri, geometrik eşitlikler ve A, B, C, D, E seçenekleri) kesinlikle atlanmamalı, her soru kendi numarasıyla (1., 2., ..., 57., 58. vb.) ve seçenekleriyle eksiksiz yazılmalıdır.",
              (curr, total, msg) => {
                setStatus({ type: 'info', message: msg || `Görsel ${curr}/${total} analiz ediliyor...` });
              }
            );
            if (extractedText && extractedText.trim()) {
              const textToAppend = extractedText.trim();
              setJsonInput(prev => {
                const newVal = prev ? prev + "\n\n" + textToAppend : textToAppend;
                
                // Copy to Clipboard
                navigator.clipboard.writeText(newVal).then(() => {
                  setStatus({ type: 'success', message: 'Tüm görseller başarıyla çözümlendi, metin alanına aktarıldı ve panoya (clipboard) kopyalandı!' });
                }).catch(err => {
                  console.warn("Clipboard copy failed:", err);
                  setStatus({ type: 'success', message: 'Tüm görseller başarıyla çözümlendi ve metin alanına aktarıldı!' });
                });
                
                // UI feedback: scroll to bottom
                setTimeout(() => {
                  if (editRef.current) {
                    editRef.current.scrollTop = editRef.current.scrollHeight;
                    editRef.current.focus();
                  }
                }, 200);
                
                return newVal;
              });
            } else {
              setStatus({ type: 'error', message: 'AI metin döndürmedi. Görsel çok karmaşık veya anlaşılamaz olabilir.' });
            }
          } catch (ocrErr: any) {
            console.error("OCR error in image upload:", ocrErr);
            setStatus({ type: 'error', message: `Görsel çözümlenirken hata oluştu: ${ocrErr.message || 'Bilinmeyen hata'}` });
          } finally {
            setIsExtracting(false);
          }
        } else {
          setSelectedImages(prev => [...prev, ...imageBase64s]);
          setStatus({ type: 'success', message: `${imageBase64s.length} adet görsel eklendi. "Görseli Çözümle" butonuna basarak metne dönüştürebilirsiniz.` });
        }
      } catch (err: any) {
        console.error("Image loading error:", err);
        setStatus({ type: 'error', message: `Görsel yüklenirken hata oluştu: ${err.message || 'Bilinmeyen hata'}` });
      }
    }

    if (docFiles.length === 0) {
       if (fileInputRef.current) fileInputRef.current.value = '';
       return;
    }

    const file = docFiles[0]; // Take the first doc file
    setIsExtracting(true);
    setStatus(null);

    try {
      let extractedText = '';
      const fileType = file.name.split('.').pop()?.toLowerCase();

      if (fileType === 'pdf') {
        const arrayBuffer = await file.arrayBuffer();
        const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
        const pdf = await loadingTask.promise;
        
        // AKILLI HİBRİT PDF İŞLEME (SMART HYBRID AI OCR)
        // Eğer useVisionAI açık ise:
        // Standart metin içeren sayfaları doğrudan okur,
        // Matematik formülleri, kesirler, köklü sayılar veya karmaşık şekil içeren sayfaları Gemini Vision AI ile okur.
        let combinedText = '';
        const ocrPrompt = `Aşağıdaki görselde yer alan matematik sorularını, geometri sorularını veya diğer soruları Türkçe KPSS/ÖSYM formatında çıkar. 
- Kesirli ifadeleri ve formülleri temiz matematiksel biçimde yaz (Örnek: (12^8 - 24^6) / 48^4 veya (√40 - √14.4) / √1.6).
- Soru numaralarını (Örn: 31., 32.) ve seçenekleri (A), B), C), D), E)) koru.
- Kesinlikle kendi kafandan yeni soru uydurma, sayfada ne varsa harfiyen ve kusursuz çıkar.`;

        setStatus({ type: 'info', message: useVisionAI ? 'Hibrit Akıllı Tarama Başlatıldı (Metinler anında, Matematik/Şekiller AI ile)...' : 'PDF Sayfaları taranıyor...' });

        // Sınav kitapçığının ilk sayfası genellikle kapak/talimat sayfasıdır (soru içermez)
        // Eğer 1. sayfa kapak sayfasıysa (SINAVA BAŞLAMADAN ÖNCE / T.C. Kimlik / Soru kitapçığınızın türü vb.) soru metnine dahil etmeyip atlayalım
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 1.0 });
          const pageWidth = viewport.width;
          const textContent = await page.getTextContent();
          const items = textContent.items as any[];

          // Kapak sayfası veya son kural sayfası kontrolü: İçinde soru şıkkı (A), B), C) yoksa ve sadece sınav yönergesi/kuralları varsa soru metnine katma
          const rawJoined = items.map(it => it.str).join(' ');
          const isCoverOrRulesPage = (i === 1) && (
            /SINAVA BAŞLAMADAN ÖNCE|SINAVDA UYULACAK KURALLAR|Adınızı,\s*soyadınızı|Sınav salon numaranızı|A KİTAPÇIĞI\s+1\.\s+[A-E]|Bu\s+test\s+için\s+verilen\s+toplam\s+cevaplama\s+süresi|Cevaplamaya\s*istediğiniz\s*testten/i.test(repairDisjointedTurkishText(rawJoined)) &&
            !/işleminin sonucu kaçtır|aşağıdakilerden hangisidir|yukarıdaki\s+verilere\s+göre/i.test(rawJoined)
          );

          if (isCoverOrRulesPage && i === 1) {
            // Sadece kapak sayfasını soru metnine eklemeyi atla
            continue;
          }

          const midX = pageWidth * 0.48;
          const leftColumn: any[] = [];
          const rightColumn: any[] = [];
          // Marjin sınırlarını genişlet (Sayfa başındaki ve sonundaki soruların/seçeneklerin kırpılmasını engelle)
          const minY = 5; 
          const maxY = viewport.height - 5;

          for (const it of items) {
            const y = it.transform[5];
            if (y < minY || y > maxY) continue;
            if (it.transform[4] < midX) {
              leftColumn.push(it);
            } else {
              rightColumn.push(it);
            }
          }

          const processItems = (columnItems: any[]) => {
            if (columnItems.length === 0) return '';
            const sorted = [...columnItems].sort((a, b) => {
              if (Math.abs(a.transform[5] - b.transform[5]) < 6) {
                return a.transform[4] - b.transform[4];
              }
              return b.transform[5] - a.transform[5];
            });

            let lines: string[] = [];
            let currentLine = '';
            let lastY = -1;
            let lastXEnd = -1;

            for (const item of sorted) {
              const currentY = item.transform[5];
              const currentX = item.transform[4];
              const itemWidth = item.width || (item.str.length * 5);

              if (lastY !== -1 && Math.abs(currentY - lastY) > 6) {
                lines.push(currentLine.trim());
                currentLine = '';
                lastXEnd = -1;
              }

              // Font yerleşimine göre boşluksuz / yapışık harfleri ve ayrık Türkçe harfleri düzgün birleştir
              const isCloseHorizontal = lastXEnd !== -1 && (currentX - lastXEnd) < 1.0;
              const hasExplicitSpace = item.str.startsWith(' ') || currentLine.endsWith(' ');
              const shouldAddSpace = !isCloseHorizontal && !hasExplicitSpace && currentLine.length > 0;

              currentLine += (shouldAddSpace ? ' ' : '') + item.str;
              lastY = currentY;
              lastXEnd = currentX + itemWidth;
            }
            if (currentLine) lines.push(currentLine.trim());
            return lines.join('\n');
          };

          let pageText = '';
          if (leftColumn.length > 0 && rightColumn.length > 0) {
            pageText = processItems(leftColumn) + '\n\n' + processItems(rightColumn);
          } else {
            pageText = processItems(items);
          }

          // Bu sayfa matematik / kesir / sembol gerektiren karmaşık bir sayfa mı?
          // Eğer metin çok kısaysa veya 'işleminin sonucu kaçtır' olup denklem yoksa veya kök/kesir eksikse:
          const isMathOrVisualPage = useVisionAI && (
            /işleminin sonucu kaçtır|üçgen|çember|fonksiyonu|eşitsizliğini sağlayan|ifadesi bir tek doğal sayı|asal bölen sayısı/i.test(pageText) ||
            (items.length < 35 && !/AÇIKLAMA|CEVAPLAR/i.test(pageText))
          );

          if (isMathOrVisualPage) {
            try {
              setStatus({ type: 'info', message: `Sayfa ${i}/${pdf.numPages} (Matematik/Görsel Tespit Edildi) -> Yapay Zeka Vision ile çözümleniyor...` });
              const renderViewport = page.getViewport({ scale: 2.0 });
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              canvas.height = renderViewport.height;
              canvas.width = renderViewport.width;
              await page.render({ canvasContext: context!, viewport: renderViewport }).promise;
              const base64Image = canvas.toDataURL('image/jpeg', 0.85);
              const aiExtracted = await extractTextFromImages([base64Image], selectedModelId, ocrPrompt);
              if (aiExtracted && aiExtracted.trim()) {
                pageText = aiExtracted.trim();
              }
            } catch (pageOcrErr) {
              console.warn(`Page ${i} OCR fallback to text:`, pageOcrErr);
            }
          }

          if (pageText.trim()) {
            combinedText += (combinedText ? '\n\n' : '') + pageText.trim();
          }
          setStatus({ type: 'info', message: `Sayfa ${i}/${pdf.numPages} tamamlandı.` });
        }

        // If text extraction yielded nothing (e.g. scanned image PDF with no text layer), auto-fallback to Vision AI OCR
        if (!combinedText.trim() && pdf.numPages > 0) {
          setStatus({ type: 'info', message: 'Taranmış resimli PDF tespit edildi. Sayfalar Yapay Zeka Vision (OCR) ile okunuyor...' });
          for (let i = 1; i <= pdf.numPages; i++) {
            try {
              setStatus({ type: 'info', message: `Sayfa ${i}/${pdf.numPages} Yapay Zeka Vision (OCR) ile çözümleniyor...` });
              const page = await pdf.getPage(i);
              const renderViewport = page.getViewport({ scale: 1.5 });
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              canvas.height = renderViewport.height;
              canvas.width = renderViewport.width;
              await page.render({ canvasContext: context!, viewport: renderViewport }).promise;
              const base64Image = canvas.toDataURL('image/jpeg', 0.80);
              const aiExtracted = await extractTextFromImages([base64Image], selectedModelId, ocrPrompt);
              if (aiExtracted && aiExtracted.trim()) {
                combinedText += (combinedText ? '\n\n' : '') + aiExtracted.trim();
              }
            } catch (pageOcrErr: any) {
              console.warn(`Scanned PDF Page ${i} OCR error:`, pageOcrErr);
            }
          }
        }

        extractedText = combinedText
          .replace(/Ö\s*S\s*Y\s*M/g, '')
          .replace(/Diğer sayfaya geçiniz\./gi, '')
          .replace(/T\.C\. Ölçme, Seçme ve Yerleştirme Merkezi/g, '')
          .replace(/Bu testlerin her hakkı saklıdır\..*?sayılır\./gs, '')
          .replace(/\d{4}-KPSS\/[A-Z-]{2,}/g, '')
          .replace(/CEVAPLARINIZI,.*?İŞARETLEYİNİZ\./gi, '')
          .replace(/BU TESTTE.*?VARDIR\./gi, '')
          .replace(/Cevaplarınızı,.*?işaretleyiniz\./gi, '')
          .replace(/Bu testte \d+ soru vardır\./gi, '');

        extractedText = repairDisjointedTurkishText(extractedText);
          
      } else if (fileType === 'docx') {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        extractedText = result.value;
      } else if (fileType === 'txt') {
        extractedText = await file.text();
      } else {
        throw new Error('Desteklenmeyen dosya formatı. Lütfen PDF, DOCX veya TXT dosyası yükleyin.');
      }

      if (!extractedText.trim()) {
        throw new Error('Dosyadan metin çıkarılamadı. Dosya şifreli, boş veya desteklenmeyen bir biçimde olabilir. Lütfen içeriği panodan doğrudan metin alanına yapıştırın veya Görsel/OCR seçeneğini açın.');
      }

      setJsonInput(extractedText);
      navigator.clipboard.writeText(extractedText).then(() => {
        setStatus({ type: 'success', message: 'Dosya başarıyla okundu, metne dönüştürüldü ve panoya (clipboard) kopyalandı!' });
      }).catch(err => {
        console.warn("Clipboard copy failed:", err);
        setStatus({ type: 'success', message: 'Dosya başarıyla okundu ve metne dönüştürüldü.' });
      });
    } catch (error: any) {
      console.error('Dosya okuma hatası:', error);
      setStatus({ type: 'error', message: `Dosya okunurken bir hata oluştu: ${error.message}` });
    } finally {
      setIsExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const [selectedTestId, setSelectedTestId] = useState<string>(initialTestId || '');

  React.useEffect(() => {
    if (initialTestId) {
      setSelectedTestId(initialTestId);
    } else if (tests.length > 0 && !selectedTestId) {
      setSelectedTestId(tests[0].id);
    }
  }, [tests, selectedTestId, initialTestId]);

  React.useEffect(() => {
    if (!embedded && selectedCourse?.id && selectedLesson?.id && selectedTestId) {
      setIsLoadingDbCount(true);
      const questionsRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      const q = query(questionsRef, where('testId', '==', selectedTestId));
      getDocs(q).then((qSnap) => {
        setDbQuestionCount(qSnap.size);
      }).catch(err => {
        console.error("Failed to query DB question count:", err);
      }).finally(() => {
        setIsLoadingDbCount(false);
      });
    } else {
      setDbQuestionCount(0);
    }
  }, [selectedCourse, selectedLesson, selectedTestId, embedded]);

    const parseManualQuestions = (input: string) => {
      // 1. Ön Temizlik ve Normalizasyon
      let text = input.replace(/\r\n/g, '\n').replace(/\u00A0/g, ' ').trim();
      
      // Kapak sayfası ve sınav talimatlarını soru listesinden temizle (1. Bu soru kitapçığındaki... 2. Süre 120 dakikadır... gibi yönergeler soru olarak algılanmamalıdır)
      const coverPageRegex = /^(?:[\s\S]*?)(?:AÇIKLAMA|SINAVDA UYULACAK KURALLAR|SINAVA BAŞLAMADAN ÖNCE|A KİTAPÇIĞI|B KİTAPÇIĞI|C KİTAPÇIĞI|D KİTAPÇIĞI)[\s\S]*?(?:T\.C\.\s*KİMLİK|SALON NO|SIRA NO|SOYADI\s*:?|Cevaplamaya\s*istediğiniz\s*testten\s*başlayabilirsiniz\.?|Cevaplamaya\s*istediğiniz\s*sorudan\s*başlayabilirsiniz\.?)[\s\n]*/i;
      text = text.replace(coverPageRegex, '');

      // Clean asterisks (bold/italic markdown) and tag structures from start/end of lines or key phrases to prevent regex matching failures
      text = text.replace(/\*\*/g, '');
      text = text.replace(/<\/?(?:b|strong|i|em|u)>/gi, '');
      
      // Sayfa numaraları ve sınav filigranları gibi çöp verileri temizle
      text = text.replace(/(?:Sayfa|Page)[^\S\n]*[:\d\/\s-]*(?:\n|$)/gi, '');
      text = text.replace(/POL[İI]S\s+MEVZUAT[Iİ]?\s+SORU\s+BANKASIN(IN)?\s+NÜSHASI(DIR)?\.?(?:\s*HAZIRLAYAN\s*:\s*[ŞS]UHEDA\s+S[Iİ]R[ÇC]A)?/gi, '');
      text = text.replace(/Bu\s+soruların\s+telif\s+hakları\s+ÖSYM'ye\s+aittir.*?(?:kullanılamaz\.|sayılır\.)/gis, '');
      text = text.replace(/Bu\s+testlerin\s+her\s+hakkı\s+saklıdır.*?(?:kullanılması\s+yasaktır\.|sayılır\.)/gis, '');
      text = text.replace(/Diğer\s+sayfaya\s+geçiniz\.?/gi, '');
      text = text.replace(/CEVAPLARINIZI\s+KONTROL\s+EDİNİZ\.?/gi, '');
      text = text.replace(/T\.C\.\s+Ölçme,\s+Seçme\s+ve\s+Yerleştirme\s+Merkezi/gi, '');
      text = text.replace(/KAMU\s+PERSONEL\s+SEÇME\s+SINAVI/gi, '');
      
      // 2. Global Cevap Anahtarı Çıkarımı
      const globalAnswerKey: { [section: string]: { [key: number]: { idx: number; isCancelled: boolean } } } = { "DEFAULT": {}, "GENEL YETENEK": {}, "GENEL KÜLTÜR": {} };
      
      // Soru listesini cevap anahtarından ayırırken; sadece testin sonundaki gerçek cevap anahtarı bloğunu bul
      const answerKeyTableRegex = /(?:\n|^|\s{2,})\s*(?:(?:CEVAP\s*ANAHTARI|ANSWER\s*KEY|YANIT\s*ANAHTARI|CEVAPLAR)\b|(?:GENEL\s+(?:YETENEK|KÜLTÜR)\s+TESTİ[\s\n]+)?[A-D]\s+KİTAPÇIĞI)(?=[\s\S]{0,120}?\n\s*1\s*[-.:\)]\s*[A-F]\b)/i;
      
      let answerKeyIndex = text.search(answerKeyTableRegex);
      const textToSearchForKey = answerKeyIndex !== -1 ? text.substring(answerKeyIndex) : text;
      const textForQuestions = answerKeyIndex !== -1 ? text.substring(0, answerKeyIndex) : text;

      // Bölümlere göre cevap anahtarı ayıklama (GENEL YETENEK, GENEL KÜLTÜR vb.)
      const keySections = textToSearchForKey.split(/(?=(?:GENEL\s*YETENEK|GENEL\s*KÜLTÜR|\bBÖLÜM\s*\d*|\bTEST\s+\d+|\bDENEME\s*\d*|\bSAYISAL|\bSÖZEL))/i);
      
      let match;
      keySections.forEach(sectionText => {
        const headerMatch = sectionText.match(/^(GENEL\s*YETENEK|GENEL\s*KÜLTÜR|\bBÖLÜM\s*\d*|\bTEST\s+\d+|\bDENEME\s*\d*|\bSAYISAL|\bSÖZEL)/i);
        const sectionName = headerMatch ? headerMatch[0].toUpperCase().replace(/\s+/g, ' ') : "DEFAULT";
        if (!globalAnswerKey[sectionName]) globalAnswerKey[sectionName] = {};
        
        const answerKeyRegex = /(?:^|\s)(\d+)\s*[-.:\)]\s*(?:([A-F])\b|([İi]PTAL|[İi]ptal))/gi;
        while ((match = answerKeyRegex.exec(sectionText)) !== null) {
          const qNum = parseInt(match[1]);
          const isCancelled = !!match[3];
          const ansChar = match[2] ? match[2].toUpperCase() : 'A';
          const answer = ansChar.charCodeAt(0) - 65;
          globalAnswerKey[sectionName][qNum] = { idx: answer, isCancelled };
          
          if (!globalAnswerKey["DEFAULT"][qNum]) {
            globalAnswerKey["DEFAULT"][qNum] = { idx: answer, isCancelled };
          }
        }
      });

      // 3. Soru Başlangıçlarını Tespit Et
      // Güçlü veya satır başı / paragraf sonrası soru numarası tespit regex'i
      // Paragraf yönergelerini (Örn: 17. - 19. soruları) ve matematiksel üsleri (^4) hariç tutar
      const questionStartRegex = /(?:^|\n|\s{2,}|(?<=\b[A-Ea-e]\s*[-.:\)]\s*[^0-9\n]{1,60}\s+)|(?<=[.!?]\s{2,}))\s*(?:(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)\s*(\d+)[\.\)\:]*|(?!\d{4,})(\d+)\s*(?:[\.\)\:]+|-(?!\w)))(?!\s*(?:[-–—]\s*\d+[\.\)]|\d+\s*[-–—]\s*\d+|soruları|soruyu|soruda|dakikadır|dakika|soru\s+vardır|Bu\s+testte|BÖLÜM|PART|SECTION|HAFTA|SINAV|DÖNEM|TEST|DENEME|ÜNİTE|İÇ|SINIF|DERS|PRATİK|KONU|SAYFA|PAGE|HAZIRLIK)\b)/ig;
      let questionStarts: { index: number, num: number, length: number, rawMatch: string }[] = [];
      
      while ((match = questionStartRegex.exec(textForQuestions)) !== null) {
        const numText = match[1] || match[2];
        const num = parseInt(numText);
        
        // Yıl olabilecek 4 haneli sayıları soru numarası olarak kabul etme
        if (numText.length === 4 && num >= 1900 && num <= 2100) continue;
        
        questionStarts.push({
          index: match.index,
          num: num,
          length: match[0].length,
          rawMatch: match[0]
        });
      }

      // Sıralama
      questionStarts.sort((a, b) => a.index - b.index);

      // Çok yakın ardışık mükerrer başlangıçları temizle (aynı numara 150 karakter içinde yinelenmişse)
      const deduplicatedStarts: typeof questionStarts = [];
      for (let i = 0; i < questionStarts.length; i++) {
        const curr = questionStarts[i];
        const prev = deduplicatedStarts[deduplicatedStarts.length - 1];
        if (prev && prev.num === curr.num && Math.abs(curr.index - prev.index) < 150) {
          const isCurrStrong = /(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)\s*\d+/i.test(curr.rawMatch);
          if (isCurrStrong) {
            deduplicatedStarts[deduplicatedStarts.length - 1] = curr;
          }
          continue;
        }
        deduplicatedStarts.push(curr);
      }
      questionStarts = deduplicatedStarts;

      // Sahte soru başlangıçlarını filtrele (şık veya açıklama veya soru metni kontrolü)
      const filteredStarts = [];
      for (let i = 0; i < questionStarts.length; i++) {
        const start = questionStarts[i];
        const isStrongStart = /(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)\s*\d+/i.test(start.rawMatch);
        const nextStart = questionStarts[i + 1];
        const end = nextStart ? nextStart.index : textForQuestions.length;
        const blockContent = textForQuestions.substring(start.index + start.length, end);
        
        const hasOptions = /(?:^|\n|\s+|[^\S\n]+)[A-Ea-e]\s*[\)\.\-]/.test(blockContent);
        const hasExplanationMarker = /(?:^|\n|\s{2,})(?:Çözüm|Açıklama|AÇIKLAMALI ÇÖZÜM|CEVAP\s*:|DOĞRU CEVAP)/i.test(blockContent);
        
        if (!isStrongStart && !hasOptions && !hasExplanationMarker && blockContent.trim().length < 30) {
          continue; 
        }
        filteredStarts.push(start);
      }
      questionStarts = filteredStarts;

      const questions: any[] = [];
      let currentGlobalHeader = "";
      let currentSection = "GENEL YETENEK";
      let prevNum = 0;
      
      // İlk sorudan önceki metni kontrol et
      if (questionStarts.length > 0) {
        const initialText = textForQuestions.substring(0, questionStarts[0].index).trim();
        if (initialText) {
          currentGlobalHeader = initialText;
          if (/GENEL\s*KÜLTÜR/i.test(initialText)) {
            currentSection = "GENEL KÜLTÜR";
          } else if (/GENEL\s*YETENEK/i.test(initialText)) {
            currentSection = "GENEL YETENEK";
          }
        }
      }

      for (let i = 0; i < questionStarts.length; i++) {
        const start = questionStarts[i];
        const nextStart = questionStarts[i + 1];
        const end = nextStart ? nextStart.index : textForQuestions.length;
        
        // Bölüm değişimi tespiti (Örn: GY bitti, GK başladı veya numara 60'tan 1'e döndü)
        if (start.num < prevNum && prevNum >= 30) {
          if (currentSection === "GENEL YETENEK") {
            currentSection = "GENEL KÜLTÜR";
          }
        }
        
        const precedingSlice = textForQuestions.substring(Math.max(0, start.index - 300), start.index);
        if (/GENEL\s*KÜLTÜR/i.test(precedingSlice)) {
          currentSection = "GENEL KÜLTÜR";
        } else if (/GENEL\s*YETENEK/i.test(precedingSlice) && start.num <= 5) {
          currentSection = "GENEL YETENEK";
        }
        
        prevNum = start.num;
        
        let blockContent = textForQuestions.substring(start.index + start.length, end).trim();
        
        // Şıkların önceki metne yapışık veya tek satırda gelme ihtimaline karşı ayır (Örn: "çalıştığınıC) Okurların..." veya "yazdığınıD) Toplumu...")
        blockContent = blockContent.replace(/([a-zçğıiöşüA-ZÇĞİÖŞÜ0-9.,!?:;'\)])\s*([A-F]\s*[-.:\)])/g, '$1\n$2');

        const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
        const optionMatches: { index: number, letter: string, length: number, isMarkedCorrect: boolean, isNewline?: boolean }[] = [];
        
        const explanationMarkerRegex = /(?:\n|[\s\u00A0]{2,}|^)\s*(?:Çözüm|Açıklama|Solution|AÇIKLAMALI ÇÖZÜM|CEVAP(?::|\s*Anahtarı)|DOĞRU CEVAP|Doğru Cevap|Açıklamalı Çözüm)(?::|[\s\u00A0]|$)|(?:\n|[\s\u00A0]+)(?:Cevap|Ans|Key|Doğru Cevap)[:.-]+\s*(?!$)/iu;
        const explanationMatch = blockContent.match(explanationMarkerRegex);
        let currentSearchEnd = (explanationMatch && explanationMatch.index !== undefined) ? explanationMatch.index : blockContent.length;

        for (let j = 5; j >= 0; j--) {
          const char = optionLetters[j];
          const regex = new RegExp(`(^|\\n|\\s+|[\\.\\*])\\s*([*?])?\\s*(${char})(?:\\s*[-.:\\)\\]]+\\s*)`, 'gi');
          
          let bestMatch: any = null;
          let oMatch;
          while ((oMatch = regex.exec(blockContent)) !== null) {
            const prefix = oMatch[1] || "";
            const matchIndex = oMatch.index + prefix.length;
            const precedingText = blockContent.substring(Math.max(0, matchIndex - 15), matchIndex).toUpperCase();
            const isHeader = /(?:^|\n|\s)(?:PART|SECTION|BÖLÜM|UNIT|ÜNİTE)\s*$/i.test(precedingText);
            const isInsideEk = /\b(?:EK|M(?:ADDE|adde))\s*[-:/]?\s*$/i.test(precedingText);
            
            if (isHeader || isInsideEk) continue;

            if (matchIndex < currentSearchEnd) {
              const isNewline = matchIndex === 0 || prefix.includes('\n');
              
              if (!bestMatch) {
                bestMatch = {
                  index: matchIndex,
                  letter: oMatch[3].toUpperCase(),
                  length: oMatch[0].length - prefix.length,
                  isMarkedCorrect: !!oMatch[2] || oMatch[0].includes('*'),
                  isNewline
                };
              } else {
                if (!isNewline && bestMatch.isNewline) {
                    // Satırbaşı eşleşmesini koru
                } else {
                  bestMatch = {
                    index: matchIndex,
                    letter: oMatch[3].toUpperCase(),
                    length: oMatch[0].length - prefix.length,
                    isMarkedCorrect: !!oMatch[2] || oMatch[0].includes('*'),
                    isNewline
                  };
                }
              }
            }
          }
          
          if (bestMatch) {
            optionMatches.unshift(bestMatch);
            currentSearchEnd = bestMatch.index;
          }
        }

        // Şık yoksa ve alternatif belirteç de yoksa bu bloğu soru sayma
        const hasAlternativeMarkers = blockContent.match(/(?:Doğru Cevap|Çözüm|Açıklama|Cevap|Key|Ans):/i);
        const isAnswerKeyEntry = blockContent.length < 10 && optionMatches.length === 1 && !hasAlternativeMarkers;

        if ((optionMatches.length === 0 && !hasAlternativeMarkers) || isAnswerKeyEntry) {
          if (blockContent.length > 0 && !isAnswerKeyEntry && !/SINAVA BAŞLAMADAN ÖNCE|ADINIZ\s*:|SOYADINIZ\s*:|T\.C\.\s*KİMLİK/i.test(blockContent)) {
            currentGlobalHeader = blockContent;
          }
          continue;
        }

        let questionText = blockContent.substring(0, optionMatches.length > 0 ? optionMatches[0].index : blockContent.length).trim();
        questionText = questionText.replace(/Seçenekler\s+kaynakta\s+bulunmamaktadır\.?/gi, '').trim();
        
        // Öncülleri ve listeleri düzenle
        const excludeWords = "(?:Madde|Soru|Bölüm|Ünite|Anayasa'nın|Yıl|Tarih|No|Cilt|Sayfa|Paragraf)";
        questionText = questionText.replace(/\(\s*([IVX]+)\s*\)/g, '($1)');
        
        const romanRegex = new RegExp(`(?<!${excludeWords}\\s+)([^\n])\\s*(\\b[IVX]+\\b\\s*[-.:\\)])`, 'gi');
        const digitRegex = new RegExp(`(?<!${excludeWords}\\s+)([^\n])\\s*(\\b\\d+\\b\\s*[-.:\\)])`, 'gi');
        
        questionText = questionText.replace(romanRegex, '$1\n$2');
        questionText = questionText.replace(digitRegex, (match, p1, p2, offset, fullStr) => {
          const textBefore = fullStr.substring(0, offset);
          const openParens = (textBefore.match(/\(/g) || []).length;
          const closeParens = (textBefore.match(/\)/g) || []).length;
          if (openParens > closeParens) return p1 + ' ' + p2; 
          return p1 + '\n' + p2;
        });

        questionText = questionText.replace(/\(\s*\n/g, '\n').replace(/\n\s*\)/g, '\n');

        let finalQuestionText = questionText;
        if (currentGlobalHeader) {
          if (!finalQuestionText.includes(currentGlobalHeader)) {
            const cleanHeader = currentGlobalHeader
              .split('\n')
              .filter(line => {
                const tr = line.trim();
                if (/^[IVX]{1,5}[\s\.\)-]/.test(tr)) return true;
                return !/^(?:20\d{2}|PAEM|DERS|HAFTA|PRATİK|SINAV|TEST|LİSANS|DİKKAT|ADINIZ|SOYADINIZ|T\.C\.|SINAV SALON)/i.test(tr);
              })
              .join('\n')
              .trim();
            
            if (cleanHeader) {
              finalQuestionText = cleanHeader + "\n\n" + finalQuestionText;
            }
          }
        }
        
        let nextHeaderCandidate = "";
        const options: string[] = [];
        let foundExplanation = "";

        if (optionMatches.length > 0) {
          for (let j = 0; j < optionMatches.length; j++) {
            const oStart = optionMatches[j];
            const oEnd = (j + 1 < optionMatches.length) ? optionMatches[j + 1].index : blockContent.length;
            
            let optionText = blockContent.substring(oStart.index + oStart.length, oEnd).trim();
            
            if (j === optionMatches.length - 1) {
              const expMatch = optionText.match(explanationMarkerRegex);
              if (expMatch && expMatch.index !== undefined) {
                foundExplanation = optionText.substring(expMatch.index).trim();
                optionText = optionText.substring(0, expMatch.index).trim();
              }
              
              const paragraphs = optionText.split(/\n\s*\n/);
              let forcePassageStr = "";
              
              if (paragraphs.length > 1) {
                const firstParaLength = paragraphs[0].trim().length;
                if (firstParaLength > 0 && firstParaLength < 150) {
                  optionText = paragraphs[0].trim();
                  forcePassageStr = paragraphs.slice(1).join('\n\n').trim();
                }
              }

              if (!forcePassageStr) {
                const boolRegex = /^(True|False|Doğru|Yanlış|[A-E]\)|\d{1,5})(?:\s+|\n+)([A-ZÇĞİÖŞÜ“"'].{60,})/s;
                const bMatch = optionText.match(boolRegex);
                if (bMatch) {
                  optionText = bMatch[1].trim();
                  forcePassageStr = bMatch[2].trim();
                }
              }

              if (forcePassageStr) {
                nextHeaderCandidate = forcePassageStr;
              } else {
                const lines = optionText.split('\n');
                let cleanOptionLines = [];
                let headerLines = [];
                let foundHeader = false;

                const headerKeywords = /^(?:[\s\*_\-=]*)(?:PART\s+[A-Z0-9]+|BÖLÜM\s+[IVX0-9]+|SECTION\s+[A-Z0-9]+|READ\s+THE|AŞAĞIDAKİ\s+(?:PARÇAYI|METNİ|SORULARI)|Metne\s+göre\s+cevaplayınız|DIRECTIONS|INSTRUCTIONS|TEXT\s+[IVX0-9]+|PARAGRAPH\s+[0-9]+|PARÇAYA\s+GÖRE|(?:SORU|Soru|Question|Questions|QUESTIONS)(?:\s*\d+)?\s*[\s\.\:\-\)]+\s*(?=[A-ZÇĞİÖŞÜ“"])|CLOZE\s+TEST|RESTATEMENT|DIALOGUE\s+TAMAMLAMA|TRANSLATION\s+EXERCISE|ÇEVİRİ\s+SORULARI|DİYALOG\s+TAMAMLAMA|CÜMLE\s+TAMAMLAMA|ANLAMCA\s+EN\s+YAKIN|AKIŞI\s+BOZAN|AKIŞINI\s+BOZAN|PARAGRAF\s+TAMAMLAMA|METİN\s+TAMAMLAMA|PASSAGE\s+\d+|Yukarıda\s+verilenlerden)/i;

                for (const line of lines) {
                  const trimmed = line.trim();
                  
                  if (!trimmed) {
                    if (foundHeader) headerLines.push(line);
                    else cleanOptionLines.push(line);
                    continue;
                  }

                  const isRomanSelection = /^[IVX\s,.\-veyaileü]+$/i.test(trimmed);
                  const isSectionHeader = /^\d+-[A-Z]\s+[A-ZÇĞİÖŞÜ]/.test(trimmed);
                  const isHeader = headerKeywords.test(trimmed) || isSectionHeader;
                  const isYear = /^\d{4}$/.test(trimmed);
                  const isNewQuestion = !isYear && /^(?:[\s\*_]*)(?:SORU|Soru|Question|S\.)?\s*(?!\d{4,})\d+/i.test(trimmed);

                  if (foundHeader || (isHeader && !isNewQuestion && !isRomanSelection)) {
                    foundHeader = true;
                    headerLines.push(line);
                  } else {
                    cleanOptionLines.push(line);
                  }
                }

                if (headerLines.length > 0) {
                  optionText = cleanOptionLines.join('\n').trim();
                  nextHeaderCandidate = headerLines.join('\n').trim();
                } else {
                  const inlineHeaderRegex = /(\s+(?:\d{1,3}-[A-Z]\s+[A-ZÇĞİÖŞÜ]|PART\s+[A-Z0-9]+|BÖLÜM\s+[IVX0-9]+|SECTION\s+[A-Z0-9]+|READ\s+THE|AŞAĞIDAKİ\s+(?:PARÇAYI|METNİ|SORULARI)|Metne\s+göre\s+cevaplayınız|DIRECTIONS|INSTRUCTIONS|TEXT\s+[IVX0-9]+|PARAGRAPH\s+[0-9]+|PARÇAYA\s+GÖRE|(?:SORU|Soru|Question|Questions)(?:\s*\d+)?[\s\.\:\-\)]+\s*(?=[A-ZÇĞİÖŞÜ“"\d])|CLOZE\s+TEST|RESTATEMENT|DİYALOG\s+TAMAMLAMA|CÜMLE\s+TAMAMLAMA|ANLAMCA\s+EN\s+YAKIN|AKIŞI\s+BOZAN|AKIŞINI\s+BOZAN|PARAGRAF\s+TAMAMLAMA|PASSAGE\s+\d+|Yukarıda\s+verilenlerden)).*/i;
                  const inlineMatch = optionText.match(inlineHeaderRegex);
                  if (inlineMatch && inlineMatch.index !== undefined && inlineMatch.index > 5) {
                    const cutText = optionText.substring(inlineMatch.index).trim();
                    const isRomanSelection = /^[IVX\s,.\-veyaileü]+$/i.test(cutText);
                    const isConjunctionOption = /\s+[IVX]{1,5}\s+(?:ve|veya|ile|nolu|numaralı)\b/i.test(cutText) || 
                                                /,\s*[IVX]{1,5}\b/i.test(cutText);
                    
                    if (!isConjunctionOption && !isRomanSelection) {
                      nextHeaderCandidate = optionText.substring(inlineMatch.index).trim();
                      optionText = optionText.substring(0, inlineMatch.index).trim();
                    }
                  }
                }
              }
            }

            const markerMatch = optionText.match(explanationMarkerRegex);
            
            if (markerMatch && markerMatch.index !== undefined) {
              const isLastOption = (j === optionMatches.length - 1);
              const hasClearSeparator = markerMatch[0].startsWith('\n') || markerMatch[0].startsWith('  ');
              
              if (hasClearSeparator || (isLastOption && markerMatch.index > 5)) {
                if (!foundExplanation) {
                  const potentialExplanation = optionText.substring(markerMatch.index).trim();
                  if (potentialExplanation.length > 3) {
                    foundExplanation = potentialExplanation;
                  }
                }
                if (foundExplanation) {
                  optionText = optionText.substring(0, markerMatch.index).trim();
                }
              }
            }
            
            optionText = optionText
              .replace(/\*/g, '')
              .replace(/(?:\d+[\s.:\)-]*)?\b(?:Cevap|Ans|AÇIKLAMALI ÇÖZÜM)[:.-]\s*[A-F](?!\w)/gi, '')
              .trim();
            
            options.push(optionText);
          }
        } else {
          options.push('A', 'B', 'C', 'D', 'E');
          
          const expMatch = questionText.match(explanationMarkerRegex);
          if (expMatch && expMatch.index !== undefined) {
            foundExplanation = questionText.substring(expMatch.index).trim();
            questionText = questionText.substring(0, expMatch.index).trim();
          }
        }

        let correctAnswer = -1;
        if (optionMatches.length > 0) {
          optionMatches.forEach((m, idx) => {
            if (m.isMarkedCorrect) correctAnswer = idx;
          });
        }

        if (correctAnswer === -1) {
          const inlineCorrectRegex = /\(\s*\*\s*\)|\[\s*\*\s*\]|\(Doğru\)/i;
          options.forEach((opt, idx) => {
            if (inlineCorrectRegex.test(opt)) correctAnswer = idx;
          });
        }

        if (correctAnswer === -1) {
          const answerMarkerRegex = /(?:\d+[\s.:\)-]*)?\b(?:Cevap|Ans|Key|AÇIKLAMALI ÇÖZÜM|Doğru Cevap)\b[:\s]*([A-F])(?!\w)/i;
          const markerMatch = blockContent.match(answerMarkerRegex);
          if (markerMatch) {
            correctAnswer = markerMatch[1].toUpperCase().charCodeAt(0) - 65;
          }
        }

        if (correctAnswer === -1) {
          // Bölüm bazlı cevap anahtarı eşleştirme
          const secKey = globalAnswerKey[currentSection] || globalAnswerKey["DEFAULT"] || {};
          const ansObj = secKey[start.num] || globalAnswerKey["DEFAULT"]?.[start.num];
          if (ansObj) {
            correctAnswer = ansObj.idx;
            if (ansObj.isCancelled) {
              if (!foundExplanation) {
                foundExplanation = "ÖSYM tarafından bu soru İPTAL EDİLMİŞTİR.";
              }
            }
          } else {
            correctAnswer = 0;
          }
        }

        let explanation = foundExplanation;
        
        if (explanation) {
          const headerKeywords = /(?:\n|^)(?:[\s\*_\-=]*)(?:GENEL YETENEK|GENEL KÜLTÜR|SAYISAL|SÖZEL|PART|BÖLÜM|SECTION|READ|AŞAĞIDAKİ PARÇAYI|Metne göre|DIRECTIONS|INSTRUCTIONS|TEXT|PARAGRAPH|PARÇAYA GÖRE|CLOZE|RESTATEMENT|DIALOGUE|TRANSLATION|ÇEVİRİ|DİYALOG|TAMAMLAMA|ANLAMCA|BOZAN|İLGİSİZ|AKIŞI|PARAGRAF|METİN|PASSAGE)(?:\s+\d+|\s*:|\s+-)/i;
          const headerMatch = explanation.match(headerKeywords);
          if (headerMatch && headerMatch.index !== undefined && headerMatch.index > 10) {
            const potentialHeader = explanation.substring(headerMatch.index).trim();
            explanation = explanation.substring(0, headerMatch.index).trim();
            nextHeaderCandidate = (nextHeaderCandidate ? nextHeaderCandidate + "\n\n" : "") + potentialHeader;
          }
        }

        if (!explanation) {
          const explanationRegex = /\b(?:Çözüm|Açıklama|Solution|AÇIKLAMALI ÇÖZÜM)\b[:\s]*(.*)/is;
          const expMatch = blockContent.match(explanationRegex);
          if (expMatch) explanation = expMatch[1].trim();
        }

        finalQuestionText = finalQuestionText.replace(/^[ \t]*[-=_*]{3,}[ \t]*$/gm, '').trim();
        if (explanation) {
          explanation = explanation.replace(/^[ \t]*[-=_*]{3,}[ \t]*$/gm, '').trim();
        }
        if (nextHeaderCandidate) {
          nextHeaderCandidate = nextHeaderCandidate.replace(/^[ \t]*[-=_*]{3,}[ \t]*$/gm, '').trim();
        }

        currentGlobalHeader = nextHeaderCandidate;

        questions.push({
          text: formatExamText(finalQuestionText),
          options: options.slice(0, 5).map(opt => cleanOptionText(opt)),
          correctAnswer: Math.max(0, Math.min(4, correctAnswer)),
          explanation: formatExamText(explanation)
        });
      }

      return questions;
    };

  const handleImageOCR = async () => {
    if (selectedImages.length === 0) return;
    
    setIsExtracting(true);
    setStatus({ type: 'info', message: 'Görseller hazırlanıyor ve AI ile çözümleniyor...' });
    
    try {
      const totalSize = selectedImages.reduce((acc, img) => acc + img.length, 0);
      console.log(`OCR Payload size: ${Math.round(totalSize / 1024)} KB for ${selectedImages.length} images`);
      
      const extractedText = await extractTextFromImages(
        selectedImages, 
        selectedModelId,
        "Aşağıdaki görsel veya belgede yer alan TÜM bilgileri (ders notları, konu anlatımları, başlıklar, paragraflar, maddeler, tablolar veya eğer varsa soruları, seçenekleri ve çözümlerini) hiçbir ekleme, uydurma veya değiştirme yapmadan, otomatik yeni sorular oluşturmaya veya formatı değiştirmeye çalışmadan, tam olarak orijinal yapısıyla, harfiyen, eksiksiz ve mükemmel bir düz metin/markdown biçiminde çıkar. Belgede/Görselde yer almayan hiçbir bilgiyi veya soruyu kendinden üretme.",
        (curr, total, msg) => {
          setStatus({ type: 'info', message: msg || `AI ${curr}/${total} görseli analiz ediyor...` });
        }
      );
      
      if (extractedText && extractedText.trim()) {
        const textToAppend = extractedText.trim();
        setJsonInput(prev => {
          const newVal = prev ? prev + "\n\n" + textToAppend : textToAppend;
          // UI feedback: scroll to bottom
          setTimeout(() => {
            if (editRef.current) {
              editRef.current.scrollTop = editRef.current.scrollHeight;
              editRef.current.focus();
            }
          }, 100);
          return newVal;
        });
        setStatus({ type: 'success', message: `${selectedImages.length} adet görsel başarıyla çözümlendi!` });
        setSelectedImages([]); 
      } else {
        setStatus({ type: 'error', message: 'AI metin döndürmedi. Görsel çok karmaşık veya anlaşılamaz olabilir.' });
      }
    } catch (error: any) {
      console.error("OCR error details:", error);
      let errorMsg = error.message || 'Bilinmeyen bir hata oluştu.';
      if (errorMsg.includes('fetch')) errorMsg = 'Bağlantı hatası: Görsel boyutu veya internet hızı nedeniyle AI yanıt veremedi.';
      if (errorMsg.includes('AbortError')) errorMsg = 'Zaman aşımı: AI işlemi zamanında tamamlayamadı.';
      
      setStatus({ type: 'error', message: `OCR Hatası: ${errorMsg}` });
    } finally {
      setIsExtracting(false);
    }
  };

  const handleAIGeneration = async (isResume: boolean = false, customResumeData?: any) => {
    const resumeScope = customResumeData || aiResumeData;
    const isSourceRequired = aiGenTypes.includes('flash') || aiGenTypes.includes('mnemonic') || (aiGenTypes.includes('story') && storySource === 'content');
    
    if (isSourceRequired && !jsonInput.trim() && selectedImages.length === 0 && (!isResume || !resumeScope)) {
      setStatus({ type: 'error', message: 'Lütfen önce bu işlem için bir kaynak metin girin veya görsel yükleyin.' });
      return;
    }

    abortAIRef.current = false;
    let allGeneratedItems: any[] = [];
    
    // Resume checks
    const targetQCount = isResume && resumeScope ? resumeScope.targetCount : aiQuestionCount;
    const initialTestsSoFar = isResume && resumeScope ? resumeScope.testsAlreadySaved : 0;
    
    if (isResume && resumeScope) {
        setStatus({ type: 'info', message: 'Üretim kaldığı yerden devam ediyor...' });
    } else {
        setAiResumeData(null); // reset if starting fresh
    }

    try {
      setIsGeneratingAI(true);
      if (!isResume) setPreviewQuestions([]);
      setGenerationProgress({ current: 0, total: aiGenTypes.length * targetQCount });

      let existingQuestions: any[] = [];
      if (selectedCourse?.id) {
        try {
          existingQuestions = await fetchExistingCourseQuestions(selectedCourse.id);
        } catch (exErr) {
          console.warn("fetchExistingCourseQuestions failed:", exErr);
        }
      }

      for (const type of aiGenTypes) {
        if (type !== 'test') {
          // If resuming and we already did this type, we could theoretically skip, but let's assume resume is mostly for 'test' since it takes longest.
          // For now, if resume is active, we will ONLY resume the 'test' loop if we failed there.
          if (isResume && resumeScope) continue; 

          const typeLabel = type === 'flash' ? 'Flashcard' : (type === 'story' ? 'Hikaye' : (type === 'summary' ? 'Konu Özeti' : 'Mnemonic'));
          setStatus({ type: 'info', message: `${typeLabel} üretiliyor...` });
          
          let textContent = jsonInput.trim();
          if (type === 'story' && storySource === 'topic') {
            textContent = `KONU BAŞLIĞI: ${selectedLesson?.title || ''} (${selectedCourse?.title || ''})`;
          }
          
          const materials = await generateMaterialsFromContent(
            textContent,
            targetQCount,
            type === 'flash' ? 'flashcard' : (type === 'story' ? 'story' : (type === 'summary' ? 'summary' : 'mnemonic')),
            selectedModelId,
            { 
               courseTitle: selectedCourse?.title, 
               lessonTitle: selectedLesson?.title, 
               englishLevel: selectedEnglishLevel, 
               examType: selectedExamType,
               isTopicOnly: type === 'story' && storySource === 'topic',
               isVocabularyOnly: type === 'story' && storySource === 'vocabulary'
            },
            selectedImages
          );
          if (materials && materials.length > 0) {
              const formattedMaterials = materials.map((m, mIdx) => {
                if (type === 'summary') {
                  return {
                    text: m.title ? `### ${m.title}\n\n${m.content}` : m.content,
                    explanation: m.tip || "",
                    isSummary: true,
                    options: [],
                    correctAnswer: -1,
                    _genType: 'summary',
                    order: mIdx
                  };
                }
                return { ...m, _genType: type };
              });
              allGeneratedItems = [...allGeneratedItems, ...formattedMaterials];
              setPreviewQuestions(prev => [...prev, ...formattedMaterials]);
          }
        } else if (selectedImages.length > 0) {
          if (isResume && resumeScope) continue; // Skip image tests on resume for simplicity (quota issues usually happen on long texts)
          
          setStatus({ type: 'info', message: `AI ${selectedImages.length} adet görseli analiz ediyor ve ${targetQCount} adet soru hazırlıyor...` });
          const IMG_BATCH_SIZE = 4;
          const imgBatches = [];
          for (let i = 0; i < selectedImages.length; i += IMG_BATCH_SIZE) {
            imgBatches.push(selectedImages.slice(i, i + IMG_BATCH_SIZE));
          }
          const questionsPerBatch = Math.ceil(targetQCount / imgBatches.length);
          for (let i = 0; i < imgBatches.length; i++) {
             setStatus({ type: 'info', message: `Görsel Paketi ${i + 1}/${imgBatches.length} işleniyor...` });
             const batchQuestions = await generateQuestionsFromImages(
                imgBatches[i], questionsPerBatch, selectedModelId, selectedExamType,
                { courseTitle: selectedCourse?.title, lessonTitle: selectedLesson?.title, questionStyle: (() => { const s = QUESTION_STYLES.find(st => st.id === selectedQuestionStyle); return s ? `${s.name} (${s.desc})` : undefined; })(), trialType: selectedTrialType, foreignLanguage: selectedForeignLanguage, startIndex: initialTestsSoFar + allGeneratedItems.length + 1, totalQuestions: targetQCount, existingSharedQuestions: typeof existingQuestions !== 'undefined' ? existingQuestions : [] }
             );
             if (batchQuestions && batchQuestions.length > 0) {
                 const formattedBatch = batchQuestions.map((q: any) => ({
                     ...q, 
                     text: formatExamText(q.text), 
                     options: q.options.map((opt: string) => cleanOptionText(opt)), 
                     explanation: formatExamText(q.explanation),
                     _genType: 'test'
                 }));
                 allGeneratedItems = [...allGeneratedItems, ...formattedBatch];
                 setPreviewQuestions(prev => [...prev, ...formattedBatch]);
                 setGenerationProgress({ current: allGeneratedItems.length, total: aiGenTypes.length * targetQCount });
             }
          }
        } else {
          setStatus({ type: 'info', message: `AI kaynak metni analiz ediyor ve ${targetQCount} adet soru hazırlıyor...` });
          
          let BATCH_SIZE = 15; 
          if (selectedTrialType === 'GENERAL' || selectedExamType === 'PAEM' || selectedExamType.includes('MİSYON') || selectedExamType === 'KPSS') {
            BATCH_SIZE = 20; // Tam denemelerde blok kaymasını önlemek için 20'li paketler daha uyumludur (1-20, 21-40, 41-60 vb.)
          }
          let textContent = jsonInput.trim();
          let totalBatches = Math.ceil(targetQCount / BATCH_SIZE);
          let charsPerBatch = 0;
          let startBatchIndex = 0;
          
          if (isResume && resumeScope) {
             textContent = resumeScope.textContent;
             totalBatches = resumeScope.totalBatches;
             charsPerBatch = resumeScope.charsPerBatch;
             startBatchIndex = resumeScope.resumeBatchIndex;
          } else {
            const MAX_CHARS_PER_CHUNK = 80000; 
            if (totalBatches > 0 && (textContent.length / totalBatches) > MAX_CHARS_PER_CHUNK) {
              totalBatches = Math.ceil(textContent.length / MAX_CHARS_PER_CHUNK);
            }
            charsPerBatch = Math.floor(textContent.length / totalBatches);
          }
          
          let currentDelayMs = 4500;
          let fallbackCount = 0;

          for (let i = startBatchIndex; i < totalBatches; i++) {
            if (abortAIRef.current) throw new Error('ABORTED_BY_USER');

            if (i > startBatchIndex) {
              const waitStart = Date.now();
              while (Date.now() - waitStart < currentDelayMs) {
                if (abortAIRef.current) throw new Error('ABORTED_BY_USER');
                await new Promise(r => setTimeout(r, 200));
              }
            }
            
            const testsSoFar = initialTestsSoFar + allGeneratedItems.filter(item => item._genType === 'test').length;
            if (testsSoFar >= targetQCount && textContent.length < 500000) {
               break;
            }

            const batchNum = i + 1;
            const remainingCount = targetQCount - testsSoFar;
            let currentBatchCount = Math.min(BATCH_SIZE, remainingCount);
            
            if (totalBatches - i > 0) {
              currentBatchCount = Math.min(BATCH_SIZE, Math.max(currentBatchCount, Math.ceil(remainingCount / (totalBatches - i))));
            }

            const overlap = 3000;
            const startChar = Math.max(0, i * charsPerBatch - overlap);
            const endChar = (i === totalBatches - 1) ? textContent.length : (i + 1) * charsPerBatch + overlap; 
            const currentChunk = textContent.substring(startChar, endChar);

            setGenerationProgress({ current: allGeneratedItems.length, total: aiGenTypes.length * targetQCount });
            setStatus({ 
              type: 'info', 
              message: `AI Soru Üretimi: ${testsSoFar}/${targetQCount} tamamlandı. (${batchNum}/${totalBatches} paket işleniyor...)` 
            });

            try {
              const generatedQuestions = await generateQuestionsFromContent(
                currentChunk, 
                currentBatchCount, 
                selectedModelId, 
                selectedExamType,
                { 
                  courseTitle: selectedCourse?.title, 
                  lessonTitle: selectedLesson?.title,
                  questionStyle: (() => { const s = QUESTION_STYLES.find(st => st.id === selectedQuestionStyle); return s ? `${s.name} (${s.desc})` : undefined; })(),
                  trialType: selectedTrialType,
                  foreignLanguage: selectedForeignLanguage,
                  startIndex: testsSoFar + 1,
                  totalQuestions: targetQCount,
                  existingSharedQuestions: existingQuestions
                }
              );
              
              if (generatedQuestions && generatedQuestions.length > 0) {
                const formattedBatch = generatedQuestions.map((q: any, idx: number) => ({
                  ...q,
                  text: formatExamText(q.text),
                  options: q.options.map((opt: string) => cleanOptionText(opt)),
                  explanation: formatExamText(q.explanation),
                  tempOrder: testsSoFar + idx,
                  _genType: 'test'
                }));
                allGeneratedItems = [...allGeneratedItems, ...formattedBatch];
                setPreviewQuestions(prev => [...prev, ...formattedBatch]);
                setGenerationProgress({ current: allGeneratedItems.length, total: aiGenTypes.length * targetQCount });
                
                if (currentDelayMs > 4500) currentDelayMs = Math.max(4500, currentDelayMs - 2000);
                fallbackCount = 0;
              }
            } catch (batchError: any) {
              console.error(`Batch ${batchNum} Error:`, batchError);
              const errMsg = batchError.message?.toLowerCase() || "";
              
              if (errMsg.includes("aborted_by_user")) {
                throw batchError;
              }

              if (errMsg.includes("kota doldu") || errMsg.includes("exceeded your current quota")) {
                setAiResumeData({
                   resumeBatchIndex: i,
                   totalBatches,
                   charsPerBatch,
                   testsAlreadySaved: testsSoFar,
                   textContent,
                   targetCount: targetQCount
                });
                throw new Error("GÜNLÜK KOTA DOLDU: Seçilen modelin ücretsiz günlük istek limiti tükendi. Lütfen 'Flash' modelini seçerek devam edin.");
              }

              fallbackCount++;
              
              if (fallbackCount > 10) {
                const testsSoFarAfterError = initialTestsSoFar + allGeneratedItems.filter(item => item._genType === 'test').length;
                setAiResumeData({
                   resumeBatchIndex: i,
                   totalBatches,
                   charsPerBatch,
                   testsAlreadySaved: testsSoFarAfterError,
                   textContent,
                   targetCount: targetQCount
                });
                throw new Error(`Üretim durduruldu. Maksimum deneme sınırına (10/10) ulaşıldı! Son Hata: ${batchError.message}`);
              }

              // Calculate retry delay with progressive backoff (e.g. 4s, 8s, 12s...)
              let backoffDelay = Math.min(4000 * Math.pow(1.25, fallbackCount - 1), 60000);
              
              // If there's an explicit wait time in the message (e.g. "retry in X s" or "saniye")
              const waitMatch = batchError.message?.match(/(\d+)\s*saniye/);
              if (waitMatch && waitMatch[1]) {
                  const secs = parseInt(waitMatch[1], 10);
                  if (secs > 0) backoffDelay = (secs + 3) * 1000;
              } else {
                  const secMatch2 = batchError.message?.match(/retry in\s+([0-9.]+)\s*s/i);
                  if (secMatch2 && secMatch2[1]) {
                      backoffDelay = Math.ceil(parseFloat(secMatch2[1])) * 1000 + 2000;
                  }
              }

              currentDelayMs = backoffDelay;
              
              setStatus({ 
                type: 'info', 
                message: `Geçici bir hata ile karşılaşıldı: ${batchError.message || 'Bilinmeyen Hata'}. ${Math.round(backoffDelay/1000)} saniye bekleniyor ve tekrar denenecek (Deneme ${fallbackCount}/10)...` 
              });
              
              const waitStart = Date.now();
              while (Date.now() - waitStart < backoffDelay) {
                 if (abortAIRef.current) throw new Error('ABORTED_BY_USER');
                 await new Promise(r => setTimeout(r, 200));
              }
              i--; // Retry this batch
              continue;
            }
          }
        }
      }
      
      // Clear resume data if fully complete and didn't break out due to error manually
      // Actually we break out on error and it falls through here!
      if (!abortAIRef.current && allGeneratedItems.length > 0 && status?.type !== 'warning') {
         setAiResumeData(null);
      }

      if (allGeneratedItems.length > 0) {
        setShowPreview(true);
        if (status?.type !== 'warning') {
          setStatus({ type: 'success', message: `${allGeneratedItems.length} adet içerik başarıyla üretildi.` });
        }
      }
    } catch (error: any) {
      console.error('AI Generation Error:', error);
      const errMsgLower = error.message?.toLowerCase() || '';
      if (error.message === 'ABORTED_BY_USER') {
        if (allGeneratedItems.length > 0) {
          setStatus({ type: 'warning', message: `Üretim kullanıcı tarafından durduruldu. Şu ana kadar üretilen ${allGeneratedItems.length} içerik kullanıma hazır!` });
          setShowPreview(true);
        } else {
          setStatus({ type: 'info', message: 'Üretim kullanıcı tarafından durduruldu.' });
        }
      } else if (allGeneratedItems.length > 0 && (errMsgLower.includes('kota') || errMsgLower.includes('limit') || errMsgLower.includes('quota') || errMsgLower.includes('durduruldu'))) {
        setStatus({ type: 'warning', message: `Üretim durdu (Limit/Kota). Ancak üretilen ${allGeneratedItems.length} içerik kurtarıldı! Onaylayıp sisteme ekledikten sonra modeli değiştirip Devam Et diyebilirsiniz.` });
        setShowPreview(true);
      } else {
        setStatus({ type: 'error', message: error.message || 'Üretim sırasında bir hata oluştu.' });
      }
    } finally {
      setIsGeneratingAI(false);
      setGenerationProgress(null);
    }
  };

  const refreshDbQuestionCount = () => {
    if (selectedCourse?.id && selectedLesson?.id && selectedTestId) {
      setIsLoadingDbCount(true);
      const questionsRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      const q = query(questionsRef, where('testId', '==', selectedTestId));
      getDocs(q).then((qSnap) => {
        setDbQuestionCount(qSnap.size);
      }).catch(err => {
        console.error("Failed to query DB question count:", err);
      }).finally(() => {
        setIsLoadingDbCount(false);
      });
    } else {
      setDbQuestionCount(0);
    }
  };

  const fetchAndShowDbQuestions = async () => {
    if (!selectedCourse?.id || !selectedLesson?.id || !selectedTestId) return;
    try {
      setIsLoadingDbList(true);
      const questionsRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      const q = query(questionsRef, where('testId', '==', selectedTestId));
      const qSnap = await getDocs(q);
      const list = qSnap.docs.map(docSnap => ({
        id: docSnap.id,
        ref: docSnap.ref,
        ...docSnap.data()
      } as any));
      // Sort by order
      list.sort((a, b) => (a.order || 0) - (b.order || 0));
      setLoadedDbQuestions(list);
    } catch (err) {
      console.error("Failed to load questions list:", err);
    } finally {
      setIsLoadingDbList(false);
    }
  };

  useEffect(() => {
    if (showAlignmentPanel) {
      fetchAndShowDbQuestions();
    }
  }, [showAlignmentPanel, dbQuestionCount]);

  const handleDeleteSingleDbQuestion = async (item: any) => {
    if (!window.confirm("Bu soruyu veritabanından kalıcı olarak silmek istediğinize emin misiniz?")) return;
    try {
      setStatus({ type: 'info', message: 'Soru siliniyor...' });
      await deleteDoc(item.ref);
      setStatus({ type: 'success', message: 'Soru başarıyla silindi.' });
      setLoadedDbQuestions(prev => prev.filter(q => q.id !== item.id));
      refreshDbQuestionCount();
    } catch (err: any) {
      setStatus({ type: 'error', message: `Silme hatası: ${err.message}` });
    }
  };

  const handleAutoAlignExam = async () => {
    if (!selectedCourse?.id || !selectedLesson?.id || !selectedTestId) {
      alert("Lütfen önce ders, konu ve sınav seçin.");
      return;
    }

    if (!window.confirm("Bu işlem, bu sınavdaki mükerrer/kopya tüm soruları silecek ve kalan soruların 'Sıra No' (order) alanlarını, başlıklarındaki gerçek soru numaralarına göre kusursuzca hizalayacaktır. Onaylıyor musunuz?")) {
      return;
    }

    try {
      setIsAligning(true);
      setStatus({ type: 'info', message: 'Sınav verileri veritabanından çekiliyor ve analiz ediliyor...' });

      const questionsRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      const q = query(questionsRef, where('testId', '==', selectedTestId));
      const qSnap = await getDocs(q);

      if (qSnap.empty) {
        setStatus({ type: 'warning', message: 'Hizalanacak soru bulunamadı.' });
        setIsAligning(false);
        return;
      }

      const rawQuestions = qSnap.docs.map(docSnap => ({
        id: docSnap.id,
        ref: docSnap.ref,
        ...docSnap.data()
      } as any));

      // Duplication checker helper
      const getNormalizedText = (txt: string) => {
        return txt
          .replace(/<\/?[^>]+(>|$)/g, "") // remove HTML
          .replace(/^\s*(?:Soru\s*)?\d+[\.\-\s)]+/gi, "") // remove leading question numbers
          .replace(/[^a-zA-Z0-9şığüçöâîûŞİĞÜÇÖÂÎÛ]/g, "") // keep only letters/numbers
          .toLowerCase()
          .trim();
      };

      const parseQuestionNumber = (text: string): number | null => {
        const clean = text.replace(/<[^>]*>/g, '').trim();
        let m = clean.match(/^\s*(?:Soru\s*)?(\d+)/i);
        if (m) return parseInt(m[1], 10);
        m = clean.match(/Soru\s*(\d+)/i);
        if (m) return parseInt(m[1], 10);
        return null;
      };

      // Sort rawQuestions by current order
      rawQuestions.sort((a, b) => (a.order || 0) - (b.order || 0));

      const seenTexts = new Set<string>();
      const uniqueQuestions: any[] = [];
      const duplicatesToDelete: any[] = [];

      rawQuestions.forEach(q => {
        const norm = getNormalizedText(q.text || "");
        if (seenTexts.has(norm)) {
          duplicatesToDelete.push(q);
        } else {
          seenTexts.add(norm);
          uniqueQuestions.push(q);
        }
      });

      setStatus({ type: 'info', message: `Mükerrer ve tekiller ayrıştırıldı. Tekil kalan: ${uniqueQuestions.length} soru. Silinecek mükerrer: ${duplicatesToDelete.length} soru.` });

      const preparedQuestions = uniqueQuestions.map(q => {
        const num = parseQuestionNumber(q.text || "");
        return {
          ...q,
          parsedNum: num
        };
      });

      // Sort by the question number in their text
      preparedQuestions.sort((a, b) => {
        if (a.parsedNum !== null && b.parsedNum !== null) {
          return a.parsedNum - b.parsedNum;
        }
        if (a.parsedNum !== null) return -1;
        if (b.parsedNum !== null) return 1;
        return (a.order || 0) - (b.order || 0);
      });

      setStatus({ type: 'info', message: 'Soru sıra indeksleri güncelleniyor...' });
      
      let batch = writeBatch(db);
      let batchCount = 0;

      const occupiedOrders = new Set<number>();
      const finalWriters: { ref: any, data: any }[] = [];

      preparedQuestions.forEach((q) => {
        let targetOrder = q.parsedNum !== null ? q.parsedNum - 1 : -1;
        
        if (targetOrder >= 0 && !occupiedOrders.has(targetOrder)) {
          occupiedOrders.add(targetOrder);
        } else {
          let candidate = 0;
          while (occupiedOrders.has(candidate)) {
            candidate++;
          }
          targetOrder = candidate;
          occupiedOrders.add(targetOrder);
        }

        finalWriters.push({
          ref: q.ref,
          data: {
            order: targetOrder
          }
        });
      });

      // Commit update batches
      for (const item of finalWriters) {
        batch.update(item.ref, item.data);
        batchCount++;
        if (batchCount >= 450) {
          await batch.commit();
          batch = writeBatch(db);
          batchCount = 0;
        }
      }

      // Commit deletion batches
      for (const dup of duplicatesToDelete) {
        batch.delete(dup.ref);
        batchCount++;
        if (batchCount >= 450) {
          await batch.commit();
          batch = writeBatch(db);
          batchCount = 0;
        }
      }

      if (batchCount > 0) {
        await batch.commit();
      }

      setStatus({ 
        type: 'success', 
        message: `Mükemmel Hizalandı! Toplam ${duplicatesToDelete.length} mükerrer soru temizlendi ve kalan ${uniqueQuestions.length} soru, başlık numaralarına göre doğru konu aralıklarına (sıralarına) yerleştirildi.` 
      });
      refreshDbQuestionCount();
    } catch (err: any) {
      console.error(err);
      setStatus({ type: 'error', message: `Hizalama başarısız oldu: ${err.message}` });
    } finally {
      setIsAligning(false);
    }
  };

  const handleResetExamQuestions = async () => {
    if (!selectedCourse?.id || !selectedLesson?.id || !selectedTestId) {
      alert("Lütfen önce bir sınav seçin.");
      return;
    }

    if (!window.confirm("DİKKAT! Bu sınav altındaki TÜM sorular veritabanından kalıcı olarak silinecektir. Bu işlem kesinlikle geri alınamaz! Tamamıyla sıfırdan temiz bir sayfa açmak istediğinize emin misiniz?")) {
      return;
    }

    try {
      setIsAligning(true);
      setStatus({ type: 'info', message: 'Tüm sorular siliniyor...' });

      const questionsRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      const q = query(questionsRef, where('testId', '==', selectedTestId));
      const qSnap = await getDocs(q);

      if (qSnap.empty) {
        setStatus({ type: 'info', message: 'Bu sınavda silinecek hiç soru bulunmuyor.' });
        setIsAligning(false);
        return;
      }

      let batch = writeBatch(db);
      let batchCount = 0;

      for (const document of qSnap.docs) {
        batch.delete(document.ref);
        batchCount++;
        if (batchCount >= 450) {
          await batch.commit();
          batch = writeBatch(db);
          batchCount = 0;
        }
      }

      if (batchCount > 0) {
        await batch.commit();
      }

      setPreviewQuestions([]);
      setStatus({ type: 'success', message: `Sınav tamamen sıfırlandı. Tüm ${qSnap.size} soru başarıyla silindi.` });
      refreshDbQuestionCount();
    } catch (err: any) {
      console.error(err);
      setStatus({ type: 'error', message: `Temizleme hatası: ${err.message}` });
    } finally {
      setIsAligning(false);
    }
  };

  const handleSplitAndDistributeToNextTest = async (method?: 'interleaved' | 'block') => {
    if (!selectedCourse?.id || !selectedLesson?.id || !selectedTestId) {
      alert("Lütfen önce ders, konu ve sınav seçin.");
      return;
    }

    if (!method) {
      // Just trigger matching modal to allow safe choice
      setShowSplitModal(true);
      return;
    }

    try {
      setIsAligning(true);
      setShowSplitModal(false);
      setStatus({ type: 'info', message: 'Sorular veritabanından çekilip analiz ediliyor...' });

      const questionsRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'questions');
      const q = query(questionsRef, where('testId', '==', selectedTestId));
      const qSnap = await getDocs(q);

      if (qSnap.empty) {
        setStatus({ type: 'warning', message: 'Dağıtılacak soru bulunamadı.' });
        setIsAligning(false);
        return;
      }

      const rawQuestions = qSnap.docs.map(docSnap => ({
        id: docSnap.id,
        ref: docSnap.ref,
        ...docSnap.data()
      } as any));

      const parseQuestionNumber = (text: string): number | null => {
        const clean = text.replace(/<[^>]*>/g, '').trim();
        let m = clean.match(/^\s*(?:Soru\s*)?(\d+)/i);
        if (m) return parseInt(m[1], 10);
        m = clean.match(/Soru\s*(\d+)/i);
        if (m) return parseInt(m[1], 10);
        return null;
      };

      // Sort rawQuestions by their metadata order or parsed number to ensure exact original sequence
      rawQuestions.sort((a, b) => {
        const orderA = a.order !== undefined && a.order !== null ? a.order : 9999;
        const orderB = b.order !== undefined && b.order !== null ? b.order : 9999;
        if (orderA !== orderB) return orderA - orderB;
        
        const numA = parseQuestionNumber(a.text || "");
        const numB = parseQuestionNumber(b.text || "");
        if (numA !== null && numB !== null && numA !== numB) return numA - numB;
        
        return a.id.localeCompare(b.id);
      });

      const getNormalizedText = (txt: string) => {
        return txt
          .replace(/<\/?[^>]+(>|$)/g, "") // remove HTML
          .replace(/^\s*(?:Soru\s*)?\d+[\.\-\s)]+/gi, "") // remove leading numbers
          .replace(/[^a-zA-Z0-9şığüçöâîûŞİĞÜÇÖÂÎÛ]/g, "") // alphanumeric only
          .toLowerCase()
          .trim();
      };

      const testAQuestions: any[] = [];
      const testBQuestions: any[] = [];

      if (method === 'interleaved') {
        // Method 1: Interleaved distribution (1-tek, 1-çift) sarmal dağılım
        rawQuestions.forEach((q, idx) => {
          if (idx % 2 === 0) {
            testAQuestions.push(q);
          } else {
            testBQuestions.push(q);
          }
        });
      } else {
        // Method 2: Standard block split (ilk 100 kalır, 101 ve sonrası yeni sınava)
        const seenTextsInA = new Set<string>();
        const seenNumsInA = new Set<number>();

        rawQuestions.forEach((q) => {
          const norm = getNormalizedText(q.text || "");
          const num = parseQuestionNumber(q.text || "");

          let shouldGoToB = false;

          if (seenTextsInA.has(norm)) {
            shouldGoToB = true;
          } else if (num !== null && seenNumsInA.has(num)) {
            shouldGoToB = true;
          } else if (num !== null && num > 100) {
            shouldGoToB = true;
          } else if (testAQuestions.length >= 100) {
            shouldGoToB = true;
          }

          if (shouldGoToB) {
            testBQuestions.push(q);
          } else {
            seenTextsInA.add(norm);
            if (num !== null) seenNumsInA.add(num);
            testAQuestions.push(q);
          }
        });
      }

      if (testBQuestions.length === 0) {
        setStatus({ type: 'warning', message: 'Mevcut sınavda yeni sınava dağıtılacak fazla veya kopya soru tespit edilmedi. Tüm sorular zaten sığmaktadır.' });
        setIsAligning(false);
        return;
      }

      setStatus({ type: 'info', message: 'Yeni Deneme sınavı oluşturuluyor...' });

      // Find current test to name the new one nicely
      const currentTestObj = tests.find(t => t.id === selectedTestId);
      const currentTitle = currentTestObj?.title || 'Deneme';
      const currentOrder = currentTestObj?.order || 0;

      const getNextTestTitle = (title: string): string => {
        const numberMatches = title.match(/\d+/g);
        if (numberMatches && numberMatches.length > 0) {
          const lastNumberStr = numberMatches[numberMatches.length - 1];
          const lastNumber = parseInt(lastNumberStr, 10);
          const lastIndex = title.lastIndexOf(lastNumberStr);
          if (lastIndex !== -1) {
            return title.substring(0, lastIndex) + (lastNumber + 1) + title.substring(lastIndex + lastNumberStr.length);
          }
        }
        return `${title} - 2. Deneme`;
      };

      const newTestTitle = getNextTestTitle(currentTitle);
      const newTestOrder = currentOrder + 1;

      // Create new Test document
      const testsCollRef = collection(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id, 'tests');
      const newTestDoc = doc(testsCollRef);
      const newTestId = newTestDoc.id;

      await setDoc(newTestDoc, {
        id: newTestId,
        courseId: selectedCourse.id,
        lessonId: selectedLesson.id,
        title: newTestTitle,
        order: newTestOrder,
        createdAt: new Date().toISOString()
      });

      setStatus({ type: 'info', message: `Yeni sınav "${newTestTitle}" oluşturuldu. Soruların sıra numaraları / başlıkları hizalanıyor...` });

      const finalWriters: { ref: any, data: any }[] = [];

      // Process Test A questions (keep in existing test, reorder 1 to X)
      testAQuestions.forEach((q, idx) => {
        const targetOrder = idx;
        const newQuestionNum = idx + 1;
        const cleanedBody = formatExamText(q.text || "", false);
        const newText = `<b>Soru ${newQuestionNum}:</b> ${cleanedBody}`;

        finalWriters.push({
          ref: q.ref,
          data: {
            order: targetOrder,
            text: newText
          }
        });
      });

      // Process Test B questions (move to new test, reorder 1 to Y)
      testBQuestions.forEach((q, idx) => {
        const targetOrder = idx;
        const newQuestionNum = idx + 1;
        const cleanedBody = formatExamText(q.text || "", false);
        const newText = `<b>Soru ${newQuestionNum}:</b> ${cleanedBody}`;

        finalWriters.push({
          ref: q.ref,
          data: {
            testId: newTestId,
            order: targetOrder,
            text: newText
          }
        });
      });

      // Batch save
      let batch = writeBatch(db);
      let batchCount = 0;

      for (const item of finalWriters) {
        batch.update(item.ref, item.data);
        batchCount++;
        if (batchCount >= 450) {
          await batch.commit();
          batch = writeBatch(db);
          batchCount = 0;
        }
      }

      if (batchCount > 0) {
        await batch.commit();
      }

      setStatus({
        type: 'success',
        message: `Tebrikler! Sorular başarıyla ayrıştırıldı. ${testAQuestions.length} adet soru mevcut sınavda kalırken, özenle ayrıştırılan diğer ${testBQuestions.length} adet soru konu ve dağılım sırasını korumak üzere yeni oluşturulan "${newTestTitle}" sınavına aktarıldı!`
      });

      // Update content version to force client state refresh
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
      
      // Refresh question count
      refreshDbQuestionCount();
    } catch (err: any) {
      console.error(err);
      setStatus({ type: 'error', message: `Dağıtma işlemi başarısız oldu: ${err.message}` });
    } finally {
      setIsAligning(false);
    }
  };

  const handleCompleteMissingQuestions = async () => {
    if (!selectedCourse?.id || !selectedLesson?.id || !selectedTestId) {
      setStatus({ type: 'error', message: 'Lütfen önce eksiklerini tamamlamak istediğiniz ders, konu ve sınavı seçin.' });
      return;
    }

    const currentCount = dbQuestionCount;
    const targetCount = 100;

    if (currentCount >= targetCount) {
      setStatus({ type: 'info', message: `Bu sınav zaten ${currentCount} soruya sahip. Tamamlanacak eksik soru bulunmuyor.` });
      return;
    }

    const questionsToGenerate = targetCount - currentCount;

    // Set clearExisting to false so it appends the new questions to Firestore instead of overwriting!
    setClearExisting(false);
    
    // Set AI question count so UI displays it
    setAiQuestionCount(questionsToGenerate);

    // Build the exact resume context to bypass source check and start at currentCount + 1
    const textContentForAi = jsonInput.trim() || `${selectedCourse?.title || 'PAEM'} ${selectedLesson?.title || 'Sınavı'} Konu ve Soru Müfredatı Kapsamı`;
    const directResumePayload = {
       resumeBatchIndex: 0,
       totalBatches: 1,
       charsPerBatch: Math.max(10000, textContentForAi.length),
       testsAlreadySaved: currentCount,
       textContent: textContentForAi,
       targetCount: targetCount
    };
    
    setAiResumeData(directResumePayload);

    setStatus({ 
      type: 'info', 
      message: `Eksik Sorular Hazırlanıyor: Sınav ${currentCount} sorudan 100 soruya tamamlanacak. (${currentCount + 1}. soru ile başlayacak şekilde ${questionsToGenerate} soru üretiliyor...)` 
    });

    setTimeout(() => {
      handleAIGeneration(true, directResumePayload);
    }, 100);
  };

  const handleUpload = async () => {
    if (isQuotaExceeded) {
      setStatus({ type: 'error', message: 'Günlük Firestore kotanız dolmuştur. Lütfen yarın tekrar deneyin.' });
      return;
    }
    if (!selectedCourse || !selectedLesson) {
      setStatus({ type: 'error', message: 'Lütfen önce bir ders ve konu seçin.' });
      return;
    }

    if (!jsonInput.trim()) {
      setStatus({ type: 'error', message: 'Lütfen soru metnini girin.' });
      return;
    }

    try {
      setLoading(true);
      setStatus(null);

      if (!selectedTestId) {
        throw new Error('Lütfen soruların yükleneceği testi seçin.');
      }

      // 1. Eğer seçiliyse eski soruları sil (Sadece seçili testtekileri sil)
      // KRİTİK: Silme işlemi artık burada değil, confirmUpload içinde gerçekleşecek.
      // Bu sayede kullanıcı önizlemeyi görüp vazgeçerse veriler silinmemiş olur.
      
      let questionsToUpload: any[] = [];

      // Try parsing as JSON first
      try {
        const data = JSON.parse(jsonInput);
        if (Array.isArray(data)) {
          questionsToUpload = data;
        }
      } catch (e) {
        // If JSON fails, use manual parsing
        questionsToUpload = parseManualQuestions(jsonInput);
      }
      
      if (questionsToUpload.length === 0) {
        const isLikelySourceText = jsonInput.length > 200 && !/\d+[\.\-\)]\s/.test(jsonInput.substring(0, 100));
        if (isLikelySourceText) {
          throw new Error('Hatalı İşlem: Aşağıdaki kutuda sadece paragraf/kaynak metin tespit edildi. Soru üretmek için yukarıdaki turuncu "AI İLE ÜRET" butonuna basmalısınız.');
        }
        throw new Error('Yüklenecek soru bulunamadı. Lütfen formatı kontrol edin.');
      }

      // AI Enrichment (Kritik Uyarı: Bu döngü limitleri çok hızlı tüketir)
      if (useAIEnrichment) {
        setStatus({ type: 'info', message: 'Yapay zeka metin formatını optimize ediyor...' });
        // Sadece ilk 5 soruyu (veya küçük bir kısmı) AI ile kontrol et, gerisini RegEx hallediyor
        const batchLimit = Math.min(questionsToUpload.length, 5); 
        for (let i = 0; i < batchLimit; i++) {
          const text = questionsToUpload[i].text.toLowerCase();
          const needsFormatting = text.includes('altı çizili') && !text.includes('<u>');
          
          if (needsFormatting) {
            questionsToUpload[i].text = await formatQuestionWithAI(questionsToUpload[i].text, selectedModelId);
          }
        }
      }

      setPreviewQuestions(questionsToUpload);
      setShowPreview(true);
      setLoading(false);
      setStatus({ type: 'success', message: 'Sorular hazırlandı. Lütfen önizlemeyi kontrol edip onaylayın.' });
    } catch (error: any) {
      setStatus({ type: 'error', message: error.message || 'Hazırlama sırasında bir hata oluştu.' });
      setLoading(false);
    }
  };

  const wrapSelection = (tag: string) => {
    const textarea = editRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = editingText.substring(start, end);
    
    if (start === end) return; // Hiçbir şey seçilmemişse yapma

    const newText = 
      editingText.substring(0, start) + 
      `<${tag}>${selectedText}</${tag}>` + 
      editingText.substring(end);
    
    setEditingText(newText);
    
    // Seçimi korumak için (opsiyonel ama iyi olur)
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start, start + selectedText.length + tag.length * 2 + 5);
    }, 0);
  };

  const confirmUpload = async () => {
    if (isQuotaExceeded) {
      setStatus({ type: 'error', message: 'Günlük kotanız dolduğu için kayıt yapılamıyor.' });
      return;
    }
    try {
      setLoading(true);
      setStatus({ type: 'info', message: 'İşlem hazırlanıyor...' });

      // Omit clearExisting logic for 'flash' and 'mnemonic' for safety, only clear test if requested and test items exist.
      const hasTests = previewQuestions.some(q => q._genType === 'test' || !q._genType);
      
      if (clearExisting && hasTests) {
        const questionsRef = collection(db, 'courses', selectedCourse!.id, 'lessons', selectedLesson!.id, 'questions');
        const q = query(questionsRef, where('testId', '==', selectedTestId));
        const qSnap = await getDocs(q);
        
        if (!qSnap.empty) {
          setStatus({ type: 'info', message: `Mevcut ${qSnap.docs.length} soru siliniyor...` });
          const docs = qSnap.docs;
          for (let i = 0; i < docs.length; i += 500) {
            if (isQuotaExceeded) break;
            const deleteBatch = writeBatch(db);
            const chunk = docs.slice(i, i + 500);
            chunk.forEach(doc => deleteBatch.delete(doc.ref));
            await deleteBatch.commit();
          }
        }
      }

      if (isQuotaExceeded) throw new Error("Kayıt sırasında kota doldu.");

      setStatus({ type: 'info', message: 'Yeni içerikler kaydediliyor...' });

      const batchSize = 100;
      let hasStory = false;
      let storyContentToSave = '';
      let storyTitleToSave = '';
      
      for (let i = 0; i < previewQuestions.length; i += batchSize) {
        if (isQuotaExceeded) break;
        const batch = writeBatch(db);
        const currentBatch = previewQuestions.slice(i, i + batchSize);

        currentBatch.forEach((item, index) => {
          const type = item._genType || 'test';
          if (type === 'story') {
            hasStory = true;
            // Append if multiple stories are generated, or just pick the best one.
            storyTitleToSave = item.title;
            // Store content formatted correctly
            storyContentToSave += (storyContentToSave ? '\n\n' : '') + item.content;
            return; // Skip normal collection saving
          }

          const collPath = (type === 'test' || type === 'summary') ? 'questions' : (type === 'flash' ? 'flashcards' : 'mnemonics');
          const targetColl = collection(db, 'courses', selectedCourse!.id, 'lessons', selectedLesson!.id, collPath);
          const newDocRef = doc(targetColl);
          
          // clone item and delete _genType
          const { _genType, ...restItem } = item;
          
          const data: any = {
            courseId: selectedCourse!.id,
            lessonId: selectedLesson!.id,
            ...restItem,
            order: i + index,
            createdAt: new Date().toISOString()
          };
          if (type === 'test' || type === 'summary') {
            data.testId = selectedTestId;
            if (type === 'summary') {
              data.isSummary = true;
            }
          }
          batch.set(newDocRef, data);
        });
        await batch.commit();
      }

      if (hasStory && selectedLesson && selectedCourse) {
        const lessonRef = doc(db, 'courses', selectedCourse.id, 'lessons', selectedLesson.id);
        const batch = writeBatch(db);
        batch.update(lessonRef, {
          storyTitle: storyTitleToSave,
          storyContent: storyContentToSave,
          updatedAt: new Date().toISOString()
        });
        await batch.commit();
      }

      if (selectedLesson) {
        await updateContentVersion(`courses/${selectedCourse!.id}/lessons/${selectedLesson.id}`);
      }

      if (isQuotaExceeded) {
        setStatus({ type: 'error', message: 'Kayıt sırasında kota doldu. İçeriklerin bir kısmı yüklenememiş olabilir.' });
      } else {
        setStatus({ type: 'success', message: `${previewQuestions.length} içerik başarıyla yüklendi.${aiResumeData ? ' Lütfen Modeller menüsünden yeni bir model seçip DEVAM ET butonuna tıklayın.' : ''}` });
        if (!aiResumeData) {
          setJsonInput('');
        }
        setPreviewQuestions([]);
        setShowPreview(false);
      }
    } catch (error: any) {
      handleFirestoreError(error, OperationType.WRITE, 'ai_material_upload');
      setStatus({ type: 'error', message: error.message || 'Yükleme sırasında bir hata oluştu.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`${embedded ? '' : 'bg-white p-4 md:p-8 rounded-none md:rounded-[2.5rem] border-x-0 md:border border-neutral-100 shadow-none md:shadow-sm -mx-4 md:mx-0 min-h-[calc(100vh-16rem)] md:min-h-0'} space-y-4 md:space-y-6`}>
      {!embedded && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 md:w-12 md:h-12 bg-neutral-900 rounded-xl md:rounded-2xl flex items-center justify-center text-white flex-shrink-0">
              <Upload className="w-5 h-5 md:w-6 md:h-6" />
            </div>
            <div className="flex-1">
              <div className="flex items-center space-x-2">
                <h2 className="text-xl md:text-2xl font-bold">AI İçerik & Soru Üretici</h2>
                <div className={`flex items-center px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-widest ${
                  getAIStatus().includes('AKTİF') ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 
                  'bg-red-50 text-red-600 border-red-100'
                }`}>
                  AI {getAIStatus().includes('AKTİF') ? 'AKTİF' : getAIStatus()}
                </div>
              </div>
              <p className="text-neutral-500 text-xs md:text-sm">Kaynak metni yapıştırın veya yukarıdan "Görselden Oku" butonuyla belge yükleyin.</p>
            </div>
          </div>
          <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar pb-1 md:pb-0">
            <button
              onClick={() => {
                setJsonInput(JSON.stringify(EXAMPLE_TEMPLATE, null, 2));
              }}
              className="flex-shrink-0 px-4 py-2 text-[10px] md:text-xs font-bold bg-neutral-100 text-neutral-600 rounded-xl hover:bg-neutral-200 transition-all flex items-center space-x-1"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Örnek Şablon</span>
            </button>
            <button
              onClick={() => setShowPreview(true)}
              className="flex-shrink-0 px-4 py-2 text-[10px] md:text-xs font-bold bg-neutral-900 text-white rounded-xl hover:bg-neutral-800 transition-all shadow-xl shadow-neutral-200 flex items-center space-x-1"
              title="Eklenen soruları kaydetmeden önce inceleyin"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Önizleme ({previewQuestions.length})</span>
            </button>
          </div>
        </div>
      )}

      {!embedded && !selectedLesson && (
        <div className="p-4 bg-blue-50 rounded-2xl border border-blue-100 space-y-3">
          <h3 className="text-sm font-bold text-blue-800 flex items-center space-x-2">
            <HelpCircle className="w-4 h-4" />
            <span>Soru Yükleme & AI Üretim Rehberi</span>
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-blue-700">
            <div className="space-y-1">
              <p className="font-bold">1. Kaynak Yükleme:</p>
              <p className="opacity-80">PDF/Word yükleyebilir veya ders notlarını direkt aşağıdaki kutuya yapıştırabilirsiniz.</p>
            </div>
            <div className="space-y-1">
              <p className="font-bold">2. AI İle Soru Üret:</p>
              <p className="opacity-80">Sınav formatını (KPSS, YDS vb.) seçip 'ÜRET' butonuna basarak metinden soru türetebilirsiniz.</p>
            </div>
          </div>
        </div>
      )}

      {selectedLesson && (
        <div className="flex flex-col space-y-4">
          {!embedded && selectedTestId && !isLoadingDbCount && (
            <div className="flex flex-col space-y-3 w-full">
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full p-4.5 bg-gradient-to-br from-indigo-50 to-blue-50/50 rounded-2xl border border-indigo-100/80 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm"
              >
                <div className="flex items-center space-x-3.5 w-full sm:w-auto">
                  <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                    <Target className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-xs text-indigo-950 uppercase tracking-tight">Sınav Tamamlama Gücü & Öz Denetim</h4>
                    <p className="text-[11px] font-semibold text-neutral-600 mt-0.5">
                      Sınavda şu an veritabanında <span className="text-indigo-600 font-bold text-sm bg-indigo-100/70 px-2 py-0.5 rounded-md">{dbQuestionCount}</span> soru yüklü.
                    </p>
                  </div>
                </div>
                
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => setShowAlignmentPanel(!showAlignmentPanel)}
                    className={`h-10 px-4 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-2 active:scale-95 transition-all outline-none border ${
                      showAlignmentPanel 
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm' 
                        : 'bg-white hover:bg-neutral-50 text-indigo-950 border-indigo-100 shadow-sm'
                    }`}
                  >
                    <span>🛠️ Düzenleme & Hizalama Masası</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${showAlignmentPanel ? 'rotate-180' : ''}`} />
                  </button>

                  {dbQuestionCount < 100 ? (
                    <button
                      type="button"
                      onClick={handleCompleteMissingQuestions}
                      disabled={isGeneratingAI}
                      className="h-10 px-5 bg-gradient-to-br from-indigo-600 to-blue-700 hover:from-indigo-700 hover:to-blue-800 text-white rounded-xl text-[11px] font-black uppercase tracking-wider shadow-md shadow-indigo-600/10 flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
                    >
                      <Sparkles className="w-4 h-4 text-amber-300 fill-current animate-pulse shrink-0" />
                      <span>Eksikleri AI İle Tamamla ({dbQuestionCount + 1} - 100)</span>
                    </button>
                  ) : (
                    <div className="flex items-center space-x-1.5 px-3.5 py-2.5 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0 shadow-sm leading-none">
                      <CheckCircle className="w-4 h-4 shrink-0" />
                      <span>Sınav Tamamlandı ({dbQuestionCount} Soru Sınırda)</span>
                    </div>
                  )}
                </div>
              </motion.div>

              <AnimatePresence>
                {showAlignmentPanel && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="w-full bg-white rounded-2xl border border-neutral-100 p-5 shadow-sm overflow-hidden flex flex-col space-y-4"
                  >
                    <div className="flex flex-col border-b border-neutral-100 pb-4 gap-4">
                      <div>
                        <h3 className="text-sm font-black text-neutral-900 flex items-center gap-1.5">
                          <span>🛠️ Sınav Düzenleme & Hizalama Masası</span>
                          <span className="px-2 py-0.5 bg-indigo-50 text-indigo-600 border border-indigo-100 text-[10px] font-black rounded-md">YAZICI & KOORDİNATÖR</span>
                        </h3>
                        <p className="text-[11px] text-neutral-500 font-semibold mt-1">
                          Veritabanında bulunan {dbQuestionCount} sorunun mükerrer olanlarını temizleyin, soru sıra numaralarını başlığa göre yeniden hizalayın, fazla soruları silmek yerine yeni bir Denemeye aktarın veya soruları tek tek silin.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full">
                        <button
                          type="button"
                          onClick={handleAutoAlignExam}
                          disabled={isAligning}
                          className="h-11 px-4 bg-amber-500 hover:bg-amber-600 active:scale-98 disabled:opacity-50 text-white text-[11px] font-black uppercase tracking-wider rounded-xl transition-all shadow-sm flex items-center justify-center gap-2 w-full text-center"
                        >
                          {isAligning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>🔧 Mükerrerleri Ayıkla & 1-100 Hizala</span>}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSplitAndDistributeToNextTest()}
                          disabled={isAligning}
                          className="h-11 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-98 disabled:opacity-50 text-white text-[11px] font-black uppercase tracking-wider rounded-xl transition-all shadow-sm flex items-center justify-center gap-2 w-full text-center"
                        >
                          {isAligning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>🔄 Fazla Soruları Yeni Denemeye Dağıt</span>}
                        </button>
                        <button
                          type="button"
                          onClick={handleResetExamQuestions}
                          disabled={isAligning}
                          className="h-11 px-4 bg-red-600 hover:bg-red-700 active:scale-98 disabled:opacity-50 text-white text-[11px] font-black uppercase tracking-wider rounded-xl transition-all shadow-sm flex items-center justify-center gap-2 w-full text-center"
                        >
                          <span>🗑️ Tüm Sınavı Sıfırla (Temiz Sayfa)</span>
                        </button>
                      </div>
                    </div>

                    {isLoadingDbList ? (
                      <div className="p-8 flex items-center justify-center text-neutral-500 text-xs font-semibold gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
                        <span>Sınavdaki sorular yükleniyor, lütfen bekleyin...</span>
                      </div>
                    ) : loadedDbQuestions.length === 0 ? (
                      <div className="p-8 text-center text-neutral-400 text-xs font-semibold">
                        Bu sınav altında henüz kaydedilmiş hiçbir soru bulunmuyor.
                      </div>
                    ) : (
                      <div className="flex flex-col space-y-2 max-h-[350px] overflow-y-auto pr-1">
                        <p className="text-[10px] font-black text-indigo-600 uppercase tracking-widest px-1">Veritabanındaki Sorular ({loadedDbQuestions.length}):</p>
                        <div className="grid grid-cols-1 divide-y divide-neutral-100">
                          {loadedDbQuestions.map((item, idx) => {
                            // Extract clear question number
                            const txt = (item.text || "").replace(/<[^>]*>/g, '').trim();
                            const leadingNumber = txt.match(/^\s*(?:Soru\s*)?(\d+)/i)?.[1] || (idx + 1).toString();
                            
                            return (
                              <div key={item.id} className="py-2.5 px-2 hover:bg-neutral-50 flex items-center justify-between gap-4 transition-colors">
                                <div className="flex items-center space-x-3.5 min-w-0 flex-1">
                                  <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100/70 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0">
                                    {leadingNumber}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-neutral-800 truncate">
                                      {txt}
                                    </p>
                                    <div className="flex items-center gap-2 mt-1">
                                      <span className="text-[9px] font-black text-neutral-400 uppercase tracking-wide">
                                        MetaData Sırası: {item.order ?? idx}
                                      </span>
                                      <span className="text-neutral-300 text-[9px]">•</span>
                                      <span className="text-[9px] font-black text-indigo-500 uppercase tracking-wide">
                                        Şıklar: {item.options?.length || 0} adet
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSingleDbQuestion(item)}
                                  className="w-8 h-8 rounded-lg text-red-500 hover:text-red-700 hover:bg-red-50 flex items-center justify-center transition-colors shrink-0"
                                  title="Soruyu Veritabanından Sil"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 px-1">
            <label className="text-sm font-bold text-neutral-700 whitespace-nowrap">Soru Verisi</label>
            
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto bg-amber-50 p-4 lg:p-2 lg:px-3 rounded-2xl border-2 border-amber-200 shadow-sm overflow-visible">
              <div className="flex items-center space-x-2 self-start sm:self-center mb-1 sm:mb-0">
                <BrainCircuit className="w-5 h-5 text-amber-600 animate-pulse" />
                <span className="text-[10px] font-black text-amber-700 uppercase whitespace-nowrap">AI ÜRET:</span>
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 w-full lg:w-auto overflow-visible">
                <div className="relative w-full lg:w-auto">
                  <div className="flex bg-white p-1 rounded-xl border border-amber-200 h-10 lg:h-9">
                    {[
                      { id: 'test', label: 'Test', icon: HelpCircle },
                      { id: 'summary', label: 'Özet', icon: BookOpen },
                      { id: 'flash', label: 'Kart', icon: Layers },
                      { id: 'mnemonic', label: 'Şifre', icon: BrainCircuit },
                      { id: 'story', label: 'Hikaye', icon: Sparkles }
                    ].map(t => (
                      <button
                        key={t.id}
                        onClick={() => setAiGenTypes(prev => prev.includes(t.id as any) ? prev.filter(i => i !== t.id) : [...prev, t.id as any])}
                        className={`px-3 flex items-center justify-center space-x-1.5 rounded-lg text-[10px] font-bold transition-all ${
                          aiGenTypes.includes(t.id as any) ? 'bg-amber-600 text-white shadow-sm' : 'text-amber-700 hover:bg-amber-50'
                        }`}
                      >
                        <t.icon className="w-3 h-3" />
                        <span className="hidden sm:inline">{t.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {aiGenTypes.includes('story') && (
                  <div className="relative w-full lg:w-auto">
                    <button 
                      onClick={() => setShowEnglishLevelSelector(!showEnglishLevelSelector)}
                      className="w-full h-10 lg:h-9 flex items-center justify-between space-x-2 px-4 bg-white hover:bg-neutral-50 rounded-xl lg:rounded-lg text-[11px] lg:text-[10px] font-bold text-neutral-600 transition-all active:scale-95 border border-amber-200 shadow-sm"
                    >
                      <div className="flex items-center space-x-2 min-w-0">
                        <BookOpen className="w-4 h-4 text-purple-500 shrink-0" />
                        <span className="truncate">Seviye: {selectedEnglishLevel}</span>
                      </div>
                      <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${showEnglishLevelSelector ? 'rotate-180' : ''}`} />
                    </button>

                    <AnimatePresence>
                      {showEnglishLevelSelector && (
                        <>
                          <div className="fixed inset-0 z-[210] bg-black/5" onClick={() => setShowEnglishLevelSelector(false)} />
                          <motion.div
                            initial={{ opacity: 0, y: 10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.95 }}
                            className="absolute left-0 lg:left-0 lg:right-auto bottom-full lg:bottom-auto lg:top-full mb-2 lg:mb-0 lg:mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-2 z-[220] w-[150px] max-h-[50vh] overflow-y-auto no-scrollbar"
                          >
                            <div className="flex flex-col space-y-1">
                              {['TR', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((level) => (
                                <button
                                  key={level}
                                  onClick={() => {
                                    setSelectedEnglishLevel(level);
                                    setShowEnglishLevelSelector(false);
                                  }}
                                  className={`w-full text-left px-3 py-2.5 rounded-xl transition-all ${
                                    selectedEnglishLevel === level ? 'bg-amber-50 text-amber-700' : 'hover:bg-neutral-50 text-neutral-600'
                                  }`}
                                >
                                  <div className="font-bold text-[11px]">{level === 'TR' ? 'Türkçe' : level}</div>
                                </button>
                              ))}
                            </div>
                          </motion.div>
                        </>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {aiGenTypes.includes('story') && (
                  <div className="relative w-full lg:w-auto">
                     <div className="flex bg-white p-1 rounded-xl border border-amber-200 h-10 lg:h-9">
                       {[
                         { id: 'content', label: 'Metinden', icon: FileText },
                         { id: 'topic', label: 'Konudan', icon: Pencil },
                         { id: 'vocabulary', label: 'Kelimelerden', icon: BookOpen }
                       ].map(s => (
                         <button
                           key={s.id}
                           onClick={() => setStorySource(s.id as any)}
                           className={`px-3 flex items-center justify-center space-x-1.5 rounded-lg text-[9px] font-black transition-all uppercase ${
                             storySource === s.id ? 'bg-amber-600 text-white shadow-sm' : 'text-amber-700 hover:bg-amber-50'
                           }`}
                         >
                           <s.icon className="w-3 h-3" />
                           <span className="hidden sm:inline">{s.label}</span>
                         </button>
                       ))}
                     </div>
                  </div>
                )}

                <div className="relative z-[230] w-full lg:w-auto">
                  <button 
                    onClick={() => setShowModelSelector(!showModelSelector)}
                    className="w-full h-10 lg:h-9 flex items-center justify-between space-x-2 px-4 bg-white hover:bg-neutral-50 rounded-xl lg:rounded-lg text-[11px] lg:text-[10px] font-bold text-neutral-600 transition-all active:scale-95 border border-amber-200 shadow-sm font-sans"
                  >
                    <div className="flex items-center space-x-2 min-w-0">
                      <Bot className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span className="truncate">{UPLOADER_MODELS.find(m => m.id === selectedModelId)?.name}</span>
                    </div>
                    <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${showModelSelector ? 'rotate-180' : ''}`} />
                  </button>

                  <AnimatePresence>
                    {showModelSelector && (
                      <>
                        <div className="fixed inset-0 z-[210] bg-black/5" onClick={() => setShowModelSelector(false)} />
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute left-0 lg:left-0 lg:right-auto bottom-full lg:bottom-auto lg:top-full mb-2 lg:mb-0 lg:mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-2 z-[220] w-[280px] sm:w-[320px] max-h-[50vh] overflow-y-auto no-scrollbar"
                        >
                          <div className="flex flex-col space-y-1">
                            {UPLOADER_MODELS.map((model) => (
                              <button
                                key={model.id}
                                onClick={() => {
                                  setSelectedModelId(model.id);
                                  setShowModelSelector(false);
                                }}
                                className={`w-full text-left px-3 py-2.5 rounded-xl transition-all ${
                                  selectedModelId === model.id ? 'bg-amber-50 text-amber-700' : 'hover:bg-neutral-50 text-neutral-600'
                                }`}
                              >
                                <div className="font-bold text-[11px]">{model.name}</div>
                                <div className="text-[9px] opacity-60 font-medium line-clamp-1">{model.desc}</div>
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>

                <div className="relative w-full lg:w-auto">
                  <button 
                    onClick={() => setShowExamSelector(!showExamSelector)}
                    className="w-full h-10 lg:h-9 flex items-center justify-between space-x-2 px-4 bg-white hover:bg-neutral-50 rounded-xl lg:rounded-lg text-[11px] lg:text-[10px] font-bold text-neutral-600 transition-all active:scale-95 border border-amber-200 shadow-sm"
                  >
                    <div className="flex items-center space-x-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                      <span className="truncate">{EXAM_TYPES.find(e => e.id === selectedExamType)?.name}</span>
                    </div>
                    <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${showExamSelector ? 'rotate-180' : ''}`} />
                  </button>

                  <AnimatePresence>
                    {showExamSelector && (
                      <>
                        <div className="fixed inset-0 z-[210] bg-black/5" onClick={() => setShowExamSelector(false)} />
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute left-0 lg:left-0 lg:right-auto bottom-full lg:bottom-auto lg:top-full mb-2 lg:mb-0 lg:mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-2 z-[220] w-[280px] sm:w-[320px] max-h-[50vh] overflow-y-auto no-scrollbar"
                        >
                          {EXAM_TYPES.map((exam) => (
                            <button
                              key={exam.id}
                              onClick={() => {
                                setSelectedExamType(exam.id);
                                setShowExamSelector(false);
                              }}
                              className={`w-full text-left px-3 py-2.5 rounded-xl transition-all ${
                                selectedExamType === exam.id ? 'bg-amber-50 text-amber-700' : 'hover:bg-neutral-50 text-neutral-600'
                              }`}
                            >
                              <div className="font-bold text-[11px] text-blue-900">{exam.name}</div>
                              <div className="text-[9px] opacity-60 font-medium whitespace-normal leading-tight">{exam.desc}</div>
                            </button>
                          ))}
                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>

                {selectedExamType.startsWith('MİSYON') && (
                  <div className="relative w-full lg:w-auto">
                    <button 
                      onClick={() => setShowForeignLanguageSelector(!showForeignLanguageSelector)}
                      className="w-full h-10 lg:h-9 flex items-center justify-between space-x-2 px-4 bg-white hover:bg-neutral-50 rounded-xl lg:rounded-lg text-[11px] lg:text-[10px] font-bold text-neutral-600 transition-all active:scale-95 border border-amber-200 shadow-sm"
                    >
                      <div className="flex items-center space-x-2 min-w-0">
                        <span className="truncate">Dil: {selectedForeignLanguage}</span>
                      </div>
                      <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${showForeignLanguageSelector ? 'rotate-180' : ''}`} />
                    </button>

                    <AnimatePresence>
                      {showForeignLanguageSelector && (
                        <>
                          <div className="fixed inset-0 z-[210] bg-black/5" onClick={() => setShowForeignLanguageSelector(false)} />
                          <motion.div
                            initial={{ opacity: 0, y: 10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.95 }}
                            className="absolute left-0 lg:left-0 lg:right-auto bottom-full lg:bottom-auto lg:top-full mb-2 lg:mb-0 lg:mt-2 bg-white rounded-xl shadow-xl border border-neutral-100 p-2 z-[220] min-w-[150px] overflow-hidden"
                          >
                            <div className="flex flex-col">
                              {FOREIGN_LANGUAGES.map((lang) => (
                                <button
                                  key={lang}
                                  onClick={() => {
                                    setSelectedForeignLanguage(lang);
                                    setShowForeignLanguageSelector(false);
                                  }}
                                  className={`w-full text-left px-3 py-2 rounded-lg transition-all text-xs font-bold ${
                                    selectedForeignLanguage === lang ? 'bg-amber-100 text-amber-700' : 'hover:bg-neutral-50 text-neutral-600'
                                  }`}
                                >
                                  {lang}
                                </button>
                              ))}
                            </div>
                          </motion.div>
                        </>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                <div className="relative w-full lg:w-auto">
                  <button 
                    onClick={() => setShowTrialTypeSelector(!showTrialTypeSelector)}
                    className="w-full h-10 lg:h-9 flex items-center justify-between space-x-2 px-4 bg-white hover:bg-neutral-50 rounded-xl lg:rounded-lg text-[11px] lg:text-[10px] font-bold text-neutral-600 transition-all active:scale-95 border border-amber-200 shadow-sm"
                  >
                    <div className="flex items-center space-x-2 min-w-0">
                      <Target className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span className="truncate">{TRIAL_TYPES.find(t => t.id === selectedTrialType)?.name}</span>
                    </div>
                    <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${showTrialTypeSelector ? 'rotate-180' : ''}`} />
                  </button>

                  <AnimatePresence>
                    {showTrialTypeSelector && (
                      <>
                        <div className="fixed inset-0 z-[210] bg-black/5" onClick={() => setShowTrialTypeSelector(false)} />
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute left-0 lg:left-0 lg:right-auto bottom-full lg:bottom-auto lg:top-full mb-2 lg:mb-0 lg:mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-2 z-[220] w-[280px] sm:w-[320px] max-h-[50vh] overflow-y-auto no-scrollbar"
                        >
                          {TRIAL_TYPES.map((trial) => (
                            <button
                              key={trial.id}
                              onClick={() => {
                                setSelectedTrialType(trial.id);
                                setShowTrialTypeSelector(false);
                              }}
                              className={`w-full text-left px-3 py-2.5 rounded-xl transition-all ${
                                selectedTrialType === trial.id ? 'bg-amber-50 text-amber-700' : 'hover:bg-neutral-50 text-neutral-600'
                              }`}
                            >
                              <div className="font-bold text-[11px] text-emerald-900">{trial.name}</div>
                              <div className="text-[9px] opacity-60 font-medium whitespace-normal leading-tight">{trial.desc}</div>
                            </button>
                          ))}
                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>

                <div className="relative w-full lg:w-auto">
                  <button 
                    onClick={() => setShowStyleSelector(!showStyleSelector)}
                    className="w-full h-10 lg:h-9 flex items-center justify-between space-x-2 px-4 bg-white hover:bg-neutral-50 rounded-xl lg:rounded-lg text-[11px] lg:text-[10px] font-bold text-neutral-600 transition-all active:scale-95 border border-amber-200 shadow-sm"
                  >
                    <div className="flex items-center space-x-2 min-w-0">
                      <BrainCircuit className="w-4 h-4 text-orange-500 shrink-0" />
                      <span className="truncate">{QUESTION_STYLES.find(s => s.id === selectedQuestionStyle)?.name}</span>
                    </div>
                    <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform ${showStyleSelector ? 'rotate-180' : ''}`} />
                  </button>

                  <AnimatePresence>
                    {showStyleSelector && (
                      <>
                        <div className="fixed inset-0 z-[210] bg-black/5" onClick={() => setShowStyleSelector(false)} />
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute left-0 lg:left-0 lg:right-auto bottom-full lg:bottom-auto lg:top-full mb-2 lg:mb-0 lg:mt-2 bg-white rounded-2xl shadow-2xl border border-neutral-100 p-2 z-[220] w-[280px] sm:w-[320px] max-h-[50vh] overflow-y-auto no-scrollbar"
                        >
                          {QUESTION_STYLES.map((style) => (
                            <button
                              key={style.id}
                              onClick={() => {
                                setSelectedQuestionStyle(style.id);
                                setShowStyleSelector(false);
                              }}
                              className={`w-full text-left px-3 py-2.5 rounded-xl transition-all ${
                                selectedQuestionStyle === style.id ? 'bg-orange-50 text-orange-700' : 'hover:bg-neutral-50 text-neutral-600'
                              }`}
                            >
                              <div className="font-bold text-[11px] text-orange-800">{style.name}</div>
                              <div className="text-[9px] opacity-60 font-medium whitespace-normal leading-tight">{style.desc}</div>
                            </button>
                          ))}
                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>

                <div className="flex items-center space-x-2 bg-white px-3 h-10 lg:h-9 rounded-xl lg:rounded-lg border border-amber-200 justify-center w-full sm:w-auto">
                  <input 
                    type="number" 
                    min="1" 
                    max="150" 
                    value={aiQuestionCount}
                    onChange={(e) => setAiQuestionCount(parseInt(e.target.value) || 10)}
                    className="w-10 h-7 bg-neutral-50 border border-neutral-100 rounded-lg text-[11px] font-bold text-center focus:ring-1 focus:ring-amber-500"
                  />
                  <span className="text-[10px] font-black text-amber-700 uppercase tracking-tighter">Soru</span>
                </div>

                {/* New row for File Upload if permitted */}
                {isAdmin && (
                  <div className="w-full lg:w-auto">
                    <input 
                      type="file" 
                      ref={fileInputRef}
                      onChange={handleFileChange}
                      accept=".pdf,.docx,.txt,image/*"
                      multiple
                      className="hidden"
                    />
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isExtracting}
                      className="w-full h-10 lg:h-9 flex items-center justify-center space-x-2 px-4 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-2 border-indigo-200 rounded-xl lg:rounded-lg text-[11px] lg:text-[10px] font-black uppercase transition-all shadow-sm"
                      title="PDF, Word, TXT veya Görsel Yükle"
                    >
                      {isExtracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                      <span>Dosyadan / Görselden Oku</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center space-x-2 w-full lg:w-auto">
                  {!isGeneratingAI ? (
                    <div className="flex space-x-2">
                      {aiResumeData && (
                        <button 
                          onClick={() => handleAIGeneration(true)}
                          className="flex-1 lg:flex-none h-11 lg:h-9 px-6 bg-gradient-to-br from-amber-500 to-orange-500 text-white rounded-xl lg:rounded-lg text-[12px] lg:text-[11px] font-black uppercase tracking-widest hover:opacity-90 hover:shadow-lg hover:scale-[1.02] transition-all flex items-center justify-center shadow-md shadow-orange-500/20"
                        >
                          <FastForward className="w-4 h-4 mr-2" />
                          DEVAM ET
                        </button>
                      )}
                      <button 
                         onClick={() => handleAIGeneration(false)}
                         disabled={(() => {
                           const isSourceRequired = aiGenTypes.includes('flash') || aiGenTypes.includes('mnemonic') || (aiGenTypes.includes('story') && storySource === 'content');
                           return isSourceRequired && !jsonInput.trim() && selectedImages.length === 0;
                         })()}
                         className="flex-1 lg:flex-none h-11 lg:h-9 px-10 bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-xl lg:rounded-lg text-[12px] lg:text-[11px] font-black uppercase tracking-widest hover:opacity-90 hover:shadow-lg hover:scale-[1.02] transition-all disabled:opacity-50 flex items-center justify-center shadow-md shadow-blue-500/20"
                      >
                         <Sparkles className="w-4 h-4 mr-2" />
                         {aiResumeData ? "YENİDEN BAŞLAT" : "ÜRETİMİ BAŞLAT"}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center space-x-2 w-full">
                      <div className="h-11 lg:h-9 px-4 lg:px-6 bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-xl lg:rounded-lg text-[12px] lg:text-[11px] font-black uppercase tracking-widest opacity-80 flex items-center justify-center shadow-md">
                        <Loader2 className="w-4 h-4 animate-spin mr-2" />
                        Üretiliyor...
                      </div>
                      <button 
                        onClick={() => { abortAIRef.current = true; }}
                        className="h-11 lg:h-9 px-4 lg:px-6 bg-red-600 text-white rounded-xl lg:rounded-lg text-[12px] lg:text-[11px] font-black uppercase tracking-widest hover:bg-red-700 hover:shadow-lg hover:scale-[1.02] transition-all flex items-center justify-center shadow-md shadow-red-500/20 flex-1 lg:flex-none"
                      >
                         <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="mr-2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>
                         Durdur & Kurtar
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-center md:justify-end">
          <label className="flex items-center space-x-2 cursor-pointer group relative">
            <span className="text-[10px] md:text-xs font-bold text-neutral-400 group-hover:text-neutral-600 transition-colors flex items-center">
              Görsel/PDF OCR (AI)
              <div className="ml-1 relative group/tooltip">
                <HelpCircle className="w-3.5 h-3.5 text-blue-500" />
                <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-64 p-3 bg-neutral-900 text-white text-[10px] rounded-lg opacity-0 invisible group-hover/tooltip:opacity-100 group-hover/tooltip:visible transition-all z-10 pointer-events-none shadow-xl border border-white/10 leading-relaxed font-normal">
                  <div className="font-bold text-amber-500 mb-1">DİKKAT: Nasıl Okutmalıyım?</div>
                  <span className="text-emerald-400 font-bold">Kapalıyken:</span> Normal metin dosyası (Word, Metin PDF) yüklediğinizde, yapay zeka harcanmadan saniyeler içinde ücretsiz okunur. <br/><br/>
                  <span className="text-red-400 font-bold">Açıkken:</span> Metin seçilemeyen resimli veya karmaşık sayısallaştırılmış dosyalar, Yapay Zekanın "gözleriyle" sayfa sayfa analiz edilir. Yüksek kota harcar ve uzun sürer. (Mecbur kalmadıkça kapalı tutun)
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
            <span className="text-[10px] md:text-xs font-bold text-neutral-400 group-hover:text-neutral-600 transition-colors">Tablet</span>
            <div className={`w-10 h-5 rounded-full transition-colors relative ${isTabletMode ? 'bg-amber-600' : 'bg-neutral-200'}`}>
              <input 
                type="checkbox" 
                className="hidden" 
                checked={isTabletMode}
                onChange={() => setIsTabletMode(!isTabletMode)}
              />
              <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${isTabletMode ? 'translate-x-5' : ''}`} />
            </div>
          </label>
          <label className="flex items-center space-x-2 cursor-pointer group">
            <div className={`w-10 h-5 rounded-full transition-colors relative ${useAIEnrichment ? 'bg-neutral-900' : 'bg-neutral-200'}`}>
              <input 
                type="checkbox" 
                className="hidden" 
                checked={useAIEnrichment}
                onChange={() => setUseAIEnrichment(!useAIEnrichment)}
              />
              <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${useAIEnrichment ? 'translate-x-5' : ''}`} />
            </div>
            <span className="text-[10px] md:text-xs font-bold text-neutral-600 flex items-center">
              <Sparkles className="w-3 h-3 mr-1 text-amber-500" />
              AI Zenginleştirme
            </span>
          </label>
        </div>
        
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-center md:justify-end">
          <input 
            type="file" 
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".pdf,.docx,.txt,image/*"
            multiple
            className="hidden"
          />
            <button 
              onClick={() => fileInputRef.current?.click()}
              disabled={isExtracting}
              className="flex-1 md:flex-initial flex items-center justify-center space-x-2 px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-xl text-xs font-bold transition-colors disabled:opacity-50"
            >
              {isExtracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
              <span>Dosyadan Oku</span>
            </button>

            <button
              onClick={toggleRecording}
              disabled={isTranscribing}
              type="button"
              className={`flex-1 md:flex-initial flex items-center justify-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all border ${
                isRecording 
                  ? 'bg-rose-50 text-rose-600 border-rose-200 animate-pulse'
                  : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
              } disabled:opacity-50`}
            >
              {isTranscribing ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> İşleniyor...</>
              ) : isRecording ? (
                <><Square className="w-4 h-4" fill="currentColor" /> Kaydı Bitir</>
              ) : (
                <><Mic className="w-4 h-4" /> Sesli Kaydet</>
              )}
            </button>

            <div className="flex-1 md:flex-initial flex items-center bg-white border border-neutral-200 rounded-xl overflow-hidden focus-within:border-red-400 transition-colors">
              <div className="pl-3 pr-1">
                <Youtube className="w-4 h-4 text-red-600" />
              </div>
              <input 
                type="text"
                placeholder="YouTube Linki"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                onPaste={handleYoutubePaste}
                className="w-full md:w-32 lg:w-48 px-2 py-2 text-xs font-bold bg-transparent outline-none border-none placeholder:text-neutral-300"
              />
              <button 
                onClick={handleYoutubeFetch}
                disabled={isFetchingYoutube || !youtubeUrl.trim()}
                className="px-3 py-2 bg-red-600 text-white text-[10px] font-black uppercase disabled:opacity-50 hover:bg-red-700 transition-colors flex items-center"
              >
                {isFetchingYoutube ? <Loader2 className="w-3 h-3 animate-spin" /> : 'OKU'}
              </button>
            </div>
          {(jsonInput || selectedImages.length > 0) && (
            <button 
              onClick={() => { setJsonInput(''); setSelectedImages([]); setStatus(null); }}
              className="flex items-center justify-center space-x-2 px-4 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-bold transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          
          {selectedImages.length > 0 && (
            <button 
              onClick={handleImageOCR}
              disabled={isExtracting}
              className="flex-1 md:flex-initial flex items-center justify-center space-x-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-widest transition-all active:scale-95 disabled:opacity-50 shadow-lg shadow-blue-600/20"
            >
              {isExtracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <BrainCircuit className="w-4 h-4" />}
              <span>Görseli Çözümle (OCR)</span>
            </button>
          )}
        </div>

      <div className="space-y-2">
        {/* Sırça AI Interactive Command & Chat Assistant Panel */}
        <div className="mb-3">
          <div className="flex items-center justify-between bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-3 rounded-2xl border border-indigo-900/60 shadow-lg">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 via-indigo-500 to-purple-500 p-0.5 flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
                <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                  <Bot className="w-5 h-5 text-amber-400 animate-pulse" />
                </div>
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h4 className="text-xs font-black text-white uppercase tracking-wider">
                    Sırça AI Soru Komuta Masası & Canlı Sohbet
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-[9px] font-black text-amber-300">
                    ETKİLEŞİMLİ
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 font-medium line-clamp-1">
                  "2025/2026 Güncel Bilgiler & Genel Kültür soruları hazırla" gibi doğrudan komut verin, soruları inceleyip teste gönderin.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAIChatPanel(!showAIChatPanel)}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center space-x-2 transition-all shadow-md active:scale-95 cursor-pointer shrink-0 ${
                showAIChatPanel
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white'
              }`}
            >
              {showAIChatPanel ? (
                <>
                  <X className="w-4 h-4" />
                  <span>Sohbeti Gizle</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>Komuta Masasını Aç</span>
                </>
              )}
            </button>
          </div>

          <AnimatePresence>
            {showAIChatPanel && (
              <motion.div
                initial={{ opacity: 0, y: -10, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={{ opacity: 0, y: -10, height: 0 }}
                className="mt-3 overflow-hidden"
              >
                <AdminAIChatAssistant
                  selectedCourse={selectedCourse}
                  selectedLesson={selectedLesson}
                  selectedTestTitle={tests.find(t => t.id === (initialTestId || ''))?.title}
                  sourceContent={jsonInput}
                  onAddGeneratedQuestions={handleAddAIChatQuestions}
                  onClose={() => setShowAIChatPanel(false)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex items-center justify-between px-1">
          <div className="flex items-center space-x-2">
            <label className="text-sm font-bold text-neutral-700">
              {isGeneratingAI ? 'Kaynak Metin (Analiz Ediliyor...)' : 'Kaynak Metin / Soru Verisi'}
            </label>
            {jsonInput.length > 0 && (
              <span className="text-[9px] font-bold text-neutral-400 bg-neutral-100 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                {jsonInput.length.toLocaleString()} Karakter Yüklendi
              </span>
            )}
          </div>
          <div className="flex items-center space-x-2">
            {parsedCount > 0 && (
              <span className="text-[10px] font-black bg-blue-600 text-white px-3 py-1 rounded-full uppercase tracking-widest animate-pulse">
                {parsedCount} Soru Tespit Edildi
              </span>
            )}
          </div>
        </div>
        <MemoizedTextArea 
          editRef={editRef}
          isGeneratingAI={isGeneratingAI}
          value={jsonInput}
          onChange={handleJsonInputChange}
          onPaste={handleMainTextAreaPaste}
          disabled={isGeneratingAI}
        />
        
        {/* Selected Images Grid */}
        <AnimatePresence>
          {selectedImages.length > 0 && (
            <motion.div 
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 p-4 bg-neutral-50 rounded-2xl border border-neutral-200"
            >
              {selectedImages.map((img, idx) => (
                <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border-2 border-white shadow-sm group">
                  <img src={img} alt={`Source ${idx}`} className="w-full h-full object-cover" />
                  <button 
                    onClick={() => setSelectedImages(prev => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
              <button 
                onClick={() => fileInputRef.current?.click()}
                className="aspect-square rounded-xl border-2 border-dashed border-neutral-300 flex flex-col items-center justify-center text-neutral-400 hover:border-blue-400 hover:text-blue-500 transition-all"
              >
                <Plus className="w-6 h-6 mb-1" />
                <span className="text-[10px] font-bold">EKLE</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center space-x-3 p-4 bg-orange-50 rounded-2xl border border-orange-100">
        <input 
          type="checkbox" 
          id="clearExisting"
          checked={clearExisting}
          onChange={e => setClearExisting(e.target.checked)}
          className="w-5 h-5 rounded border-orange-300 text-orange-600 focus:ring-orange-500"
        />
        <label htmlFor="clearExisting" className="text-sm font-bold text-orange-800 cursor-pointer">
          Bu teste ait eski 'Soruları' sil ve yenilerini ekle (Flashcard/Şifreler silinmez)
        </label>
      </div>

      {status && (
        <div className={`p-4 rounded-2xl flex items-center space-x-3 ${
          status.type === 'success' ? 'bg-green-50 text-green-700 border border-green-100' : 
          status.type === 'info' ? 'bg-blue-50 text-blue-700 border border-blue-100' :
          'bg-red-50 text-red-700 border border-red-100'
        }`}>
          {status.type === 'success' ? <CheckCircle className="w-5 h-5" /> : 
           status.type === 'info' ? <Loader2 className="w-5 h-5 animate-spin" /> :
           <AlertCircle className="w-5 h-5" /> 
          }
          <span className="text-sm font-semibold">{status.message}</span>
        </div>
      )}

      <button 
        onClick={handleUpload}
        disabled={loading || !selectedLesson || isGeneratingAI}
        className="w-full bg-neutral-100 hover:bg-neutral-200 text-neutral-700 py-4 rounded-2xl font-bold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2 transition-all border border-neutral-200"
      >
        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileCode className="w-5 h-5" />}
        <span>Eldeki Hazır Soruları Sisteme Aktar</span>
      </button>
      </div>
      )}

      {/* Preview Modal */}
      <AnimatePresence>
        {showSplitModal && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-[2rem] w-full max-w-xl shadow-2xl overflow-hidden flex flex-col border border-neutral-100 max-h-[90vh]"
            >
              <div className="p-6 border-b border-neutral-100 bg-neutral-50 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black text-neutral-900 flex items-center gap-2">
                    <span>🔀 Fazla Soruları Nasıl Dağıtalım?</span>
                    <span className="px-2 py-0.5 bg-indigo-50 text-indigo-600 border border-indigo-100 text-[10px] font-black rounded-md">AKILLI DESTEK</span>
                  </h3>
                  <p className="text-xs text-neutral-500 font-medium mt-0.5">Toplam yüklü {dbQuestionCount} soru tespit edildi.</p>
                </div>
                <button 
                  onClick={() => setShowSplitModal(false)}
                  className="w-8 h-8 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-600 flex items-center justify-center transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-4">
                <div className="p-4 bg-blue-50 border border-blue-100 rounded-2xl flex gap-3">
                  <BrainCircuit className="w-5 h-5 text-blue-600 shrink-0 mt-0.5 animate-pulse" />
                  <p className="text-[11px] text-blue-800 font-bold leading-relaxed">
                    Sistemimiz, sorularınızın konu ve soru dağılımının mükemmel bir sarmaldan (1. Soru 1. Sınav, 2. Soru 2. Sınav şeklinde) oluşup oluşmadığını kontrol etti. Sorularımızın konu-soru dağılım bütünlüğünü korumak için aşağıdaki iki yöntemden birini seçebilirsiniz:
                  </p>
                </div>

                {/* Method 1 Card */}
                <button
                  type="button"
                  onClick={() => handleSplitAndDistributeToNextTest('interleaved')}
                  className="w-full text-left p-4 rounded-2xl bg-gradient-to-br from-emerald-50/80 to-teal-50/50 hover:from-emerald-100/60 hover:to-teal-100/40 border border-emerald-100 hover:border-emerald-200 shadow-sm hover:shadow transition-all group flex flex-col space-y-1.5 cursor-pointer relative"
                >
                  <span className="absolute top-4 right-4 bg-emerald-600 text-white text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full shadow-sm">
                    Tavsiye Edilen (Önerilen)
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-sm shrink-0">1</div>
                    <h4 className="text-xs font-black text-neutral-900 group-hover:text-emerald-950 uppercase tracking-wide">
                      Ayrık / Sarmal Tek-Çift Dağıtımı
                    </h4>
                  </div>
                  <p className="text-[11px] text-neutral-600 font-semibold leading-relaxed">
                    Soruları sırayla çeker ve birini mevcut sınava, bir diğerini 2. sınava sarmal olarak böler (<b>1-3-5...</b> nolu sorular mevcut, <b>2-4-6...</b> nolu sorular yeni sınava).
                  </p>
                  <div className="pt-1.5 flex items-center gap-4 text-[10px] text-emerald-800 font-bold">
                    <span>Mevcut Sınav (Tekler): <b>{Math.ceil(dbQuestionCount / 2)} Soru</b></span>
                    <span>2. Sınav (Çiftler): <b>{Math.floor(dbQuestionCount / 2)} Soru</b></span>
                  </div>
                </button>

                {/* Method 2 Card */}
                <button
                  type="button"
                  onClick={() => handleSplitAndDistributeToNextTest('block')}
                  className="w-full text-left p-4 rounded-2xl bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 hover:border-neutral-300 shadow-sm transition-all group flex flex-col space-y-1.5 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-neutral-200 text-neutral-700 flex items-center justify-center font-bold text-sm shrink-0">2</div>
                    <h4 className="text-xs font-black text-neutral-900 uppercase tracking-wide">
                      Klasik Blok Sıralı Bölme
                    </h4>
                  </div>
                  <p className="text-[11px] text-neutral-600 font-semibold leading-relaxed">
                    İlk 100 soruyu kesintisiz mevcut sınavda (1-100 arası) bırakır. Geriye kalan tüm soruları (101. ve sonrakileri) yeni sınava aktarır.
                  </p>
                  <div className="pt-1.5 flex items-center gap-4 text-[10px] text-neutral-600 font-bold">
                    <span>Mevcut Sınav: <b>{Math.min(dbQuestionCount, 100)} Soru</b></span>
                    <span>2. Sınav: <b>{Math.max(0, dbQuestionCount - 100)} Soru</b></span>
                  </div>
                </button>
              </div>

              <div className="p-4 bg-neutral-50 border-t border-neutral-100 flex items-center justify-end">
                <button
                  onClick={() => setShowSplitModal(false)}
                  className="px-5 h-9 bg-neutral-200 hover:bg-neutral-300 text-neutral-700 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
                >
                  VAZGEÇ / KAPAT
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {showPreview && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-0 md:p-4 bg-black/60 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-none md:rounded-[2.5rem] w-full max-w-4xl h-full md:max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            >
              <div className="p-4 md:p-6 border-b border-neutral-100 flex items-center justify-between bg-neutral-50">
                <div>
                  <h3 className="text-lg md:text-xl font-bold text-neutral-900">
                    Sistem Önizlemesi
                  </h3>
                  <p className="text-xs md:text-sm text-neutral-500">{previewQuestions.length} içerik yüklenecek.</p>
                </div>
                <div className="flex items-center space-x-2">
                  {isAdmin && (
                    <div className="hidden sm:flex bg-white p-1 rounded-xl shadow-sm border border-neutral-100 mr-2">
                      <button
                        onClick={() => exportQuestionsToWord(previewQuestions, selectedLesson?.title || "Önizleme", selectedCourse?.title)}
                        className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-neutral-600 hover:bg-blue-50 hover:text-blue-600 transition-all flex items-center"
                        title="Hazırlanan Soruları Word Olarak İndir"
                      >
                        <FileDown className="w-3.5 h-3.5 mr-1" />
                        DOCX
                      </button>
                      <button
                        onClick={() => exportQuestionsToPDF(previewQuestions, selectedLesson?.title || "Önizleme", selectedCourse?.title)}
                        className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-neutral-600 hover:bg-emerald-50 hover:text-emerald-600 transition-all flex items-center"
                        title="PDF Olarak İndir"
                      >
                        <FileDown className="w-3.5 h-3.5 mr-1 text-emerald-500" />
                        PDF İNDİR
                      </button>
                    </div>
                  )}
                  <button 
                    onClick={() => setShowPreview(false)}
                    className="p-2 hover:bg-neutral-200 rounded-xl transition-colors"
                  >
                    <X className="w-5 h-5 md:w-6 md:h-6" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 md:space-y-8">
                <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100 flex items-start space-x-3">
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <p className="text-[10px] md:text-xs text-amber-800 font-medium">
                    Lütfen soruların metinlerini ve özellikle <b>altı çizili</b> kısımların (<u>etiketi ile</u>) doğru işaretlenip işaretlenmediğini kontrol edin.
                  </p>
                </div>

                {previewQuestions.slice(0, previewDisplayLimit).map((q, idx) => {
                  if (q._genType === 'flash') {
                    return (
                      <div key={idx} className="p-4 bg-white rounded-3xl border border-indigo-100 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                           <span className="text-[10px] font-black uppercase tracking-widest text-indigo-500 bg-indigo-50 px-3 py-1 rounded-full">Kart {idx + 1}</span>
                           <button onClick={() => setPreviewQuestions(prev => prev.filter((_, i) => i !== idx))} className="text-red-400 hover:text-red-600 transition-colors">
                              <Trash2 className="w-4 h-4" />
                           </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                           <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
                              <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1 block">Soru / Kavram (Ön Yüz)</label>
                              <textarea 
                                value={q.front || ""} 
                                onChange={(e) => {
                                  const newPreview = [...previewQuestions];
                                  newPreview[idx].front = e.target.value;
                                  setPreviewQuestions(newPreview);
                                }}
                                className="w-full bg-transparent border-none text-sm font-bold text-neutral-900 outline-none resize-none no-scrollbar h-20"
                              />
                           </div>
                           <div className="bg-indigo-50 p-4 rounded-2xl border border-indigo-100">
                              <label className="text-[9px] font-black text-indigo-400 uppercase tracking-widest mb-1 block">Cevap / Açıklama (Arka Yüz)</label>
                              <textarea 
                                value={q.back || ""} 
                                onChange={(e) => {
                                  const newPreview = [...previewQuestions];
                                  newPreview[idx].back = e.target.value;
                                  setPreviewQuestions(newPreview);
                                }}
                                className="w-full bg-transparent border-none text-sm font-medium text-indigo-900 outline-none resize-none no-scrollbar h-20"
                              />
                           </div>
                        </div>
                      </div>
                    )
                  }

                  if (q._genType === 'mnemonic') {
                    return (
                      <div key={idx} className="p-4 bg-white rounded-3xl border border-amber-100 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                           <span className="text-[10px] font-black uppercase tracking-widest text-amber-500 bg-amber-50 px-3 py-1 rounded-full">Hafıza Şifresi {idx + 1}</span>
                           <button onClick={() => setPreviewQuestions(prev => prev.filter((_, i) => i !== idx))} className="text-red-400 hover:text-red-600 transition-colors">
                              <Trash2 className="w-4 h-4" />
                           </button>
                        </div>
                        <div className="space-y-3">
                           <div className="bg-neutral-50 p-3 rounded-2xl border border-neutral-100">
                              <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1 block">Konu Başlığı</label>
                              <input 
                                value={q.title || ""} 
                                onChange={(e) => {
                                  const newPreview = [...previewQuestions];
                                  newPreview[idx].title = e.target.value;
                                  setPreviewQuestions(newPreview);
                                }}
                                className="w-full bg-transparent border-none text-sm font-black text-neutral-900 outline-none"
                              />
                           </div>
                           <div className="bg-amber-50 p-3 rounded-2xl border border-amber-100">
                              <label className="text-[9px] font-black text-amber-400 uppercase tracking-widest mb-1 block">Hafıza Şifresi / Kodlaması</label>
                              <input 
                                value={q.code || ""} 
                                onChange={(e) => {
                                  const newPreview = [...previewQuestions];
                                  newPreview[idx].code = e.target.value;
                                  setPreviewQuestions(newPreview);
                                }}
                                className="w-full bg-transparent border-none text-base font-black text-amber-700 outline-none italic"
                              />
                           </div>
                           <div className="bg-neutral-50 p-3 rounded-2xl border border-neutral-100">
                              <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1 block">Açıklama</label>
                              <textarea 
                                value={q.description || ""} 
                                onChange={(e) => {
                                  const newPreview = [...previewQuestions];
                                  newPreview[idx].description = e.target.value;
                                  setPreviewQuestions(newPreview);
                                }}
                                className="w-full bg-transparent border-none text-xs font-medium text-neutral-600 outline-none resize-none no-scrollbar h-16"
                              />
                           </div>
                        </div>
                      </div>
                    )
                  }

                  if (q._genType === 'story') {
                    return (
                      <div key={idx} className="p-4 bg-white rounded-3xl border border-purple-100 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                           <span className="text-[10px] font-black uppercase tracking-widest text-purple-500 bg-purple-50 px-3 py-1 rounded-full">Hikaye {idx + 1}</span>
                           <button onClick={() => setPreviewQuestions(prev => prev.filter((_, i) => i !== idx))} className="text-red-400 hover:text-red-600 transition-colors">
                              <Trash2 className="w-4 h-4" />
                           </button>
                        </div>
                        <div className="space-y-3">
                           <div className="bg-neutral-50 p-3 rounded-2xl border border-neutral-100">
                              <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-1 block">Hikaye Başlığı</label>
                              <input 
                                value={q.title || ""} 
                                onChange={(e) => {
                                  const newPreview = [...previewQuestions];
                                  newPreview[idx].title = e.target.value;
                                  setPreviewQuestions(newPreview);
                                }}
                                className="w-full bg-transparent border-none text-sm font-black text-neutral-900 outline-none"
                              />
                           </div>
                           <div className="bg-purple-50 p-4 rounded-2xl border border-purple-100">
                              <label className="text-[9px] font-black text-purple-400 uppercase tracking-widest mb-1 block">Hikaye İçeriği</label>
                              <textarea 
                                value={q.content || ""} 
                                onChange={(e) => {
                                  const newPreview = [...previewQuestions];
                                  newPreview[idx].content = e.target.value;
                                  setPreviewQuestions(newPreview);
                                }}
                                className="w-full bg-transparent border-none text-sm font-medium text-purple-900 outline-none resize-none no-scrollbar h-48"
                              />
                           </div>
                        </div>
                      </div>
                    )
                  }

                  return (
                    <div key={idx} className="space-y-4 p-4 md:p-6 bg-neutral-50 rounded-[2rem] border border-neutral-200 relative group">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <span className="bg-neutral-900 text-white px-3 py-1 rounded-lg font-black text-[10px] uppercase tracking-widest">Soru {idx + 1}</span>
                        {q.text.includes('<svg') && (
                          <span className="bg-indigo-100 text-indigo-700 px-2.5 py-1 rounded-lg font-black text-[9px] uppercase tracking-wide border border-indigo-200">Şekilli Soru</span>
                        )}
                      </div>
                      <div className="flex items-center space-x-2">
                        <button 
                          onClick={() => handleAIEnhanceSVG(idx, q)}
                          disabled={fixingOptionId === `${idx}-svg`}
                          className="p-2 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-700 hover:bg-indigo-100/80 transition-all flex items-center space-x-1 text-[10px] font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed"
                          title="Soru görselini AI modelleri ile üst düzey belirgin, okunaklı ve profesyonel hale getirir."
                        >
                          {fixingOptionId === `${idx}-svg` ? (
                            <Loader2 className="w-3 h-3 animate-spin text-indigo-700" />
                          ) : (
                            <Sparkles className="w-3 h-3 text-indigo-600" />
                          )}
                          <span>Görseli Geliştir / Çiz (AI)</span>
                        </button>

                        <button 
                          onClick={() => { setEditingIndex(idx); setEditingText(q.text); }}
                          className="p-2 bg-white border border-neutral-200 rounded-xl text-neutral-600 hover:text-blue-600 hover:border-blue-200 transition-all flex items-center space-x-1 text-[10px] font-bold uppercase"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Metni Düzenle</span>
                        </button>
                      </div>
                    </div>

                    {editingIndex === idx ? (
                      <div className="space-y-3">
                        <textarea 
                          ref={editRef}
                          className="w-full h-48 p-4 bg-white border-2 border-blue-200 rounded-2xl text-sm font-medium focus:ring-0 whitespace-pre-wrap font-sans"
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                        />
                        <div className="flex flex-wrap gap-2">
                          <button 
                            onClick={() => {
                              const newQuestions = [...previewQuestions];
                              newQuestions[idx].text = editingText;
                              setPreviewQuestions(newQuestions);
                              setEditingIndex(null);
                            }}
                            className="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold"
                          >
                            Kaydet
                          </button>
                          <button 
                            onClick={() => setEditingIndex(null)}
                            className="px-4 py-2 bg-neutral-200 text-neutral-600 rounded-lg text-xs font-bold"
                          >
                            İptal
                          </button>
                          
                          <div className="flex-1" />
                          
                          <button 
                            onClick={() => wrapSelection('u')}
                            className="px-3 py-2 bg-amber-100 text-amber-700 rounded-lg text-[10px] font-bold uppercase border border-amber-200 hover:bg-amber-200 transition-colors"
                          >
                            Seçileni Altı Çizili Yap
                          </button>
                          
                          <button 
                            onClick={() => wrapSelection('b')}
                            className="px-3 py-2 bg-neutral-800 text-white rounded-lg text-[10px] font-bold uppercase hover:bg-black transition-colors"
                          >
                            Seçileni Kalın Yap
                          </button>

                          <button 
                            onClick={() => setEditingText(prev => `<u>${prev}</u>`)}
                            className="px-3 py-2 bg-red-100 text-red-600 rounded-lg text-[10px] font-bold uppercase border border-red-200"
                          >
                            Tümünü Altı Çizili Yap
                          </button>
                        </div>
                        <p className="text-[9px] text-neutral-400 italic">
                          İpucu: Metni seçip yukarıdaki butonları kullanabilir veya manuel olarak <b>&lt;u&gt;...&lt;/u&gt;</b> yazabilirsiniz.
                        </p>
                      </div>
                    ) : (
                      <div className="relative group/qtext prose prose-neutral max-w-none prose-p:text-sm prose-p:text-neutral-800 prose-p:leading-relaxed whitespace-pre-wrap rounded-xl p-2 hover:bg-neutral-50 transition-colors">
                        <ReactMarkdown 
                          remarkPlugins={[remarkMath]}
                          rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                          components={safeMarkdownComponents}
                        >
                          {q.text}
                        </ReactMarkdown>
                        {/* AI Soru Metni Düzeltme Butonu */}
                        <button
                          onClick={() => handleAIFixQuestionText(idx, q)}
                          disabled={fixingOptionId === `${idx}-text`}
                          className="absolute top-2 right-2 p-1.5 bg-blue-100 text-blue-600 rounded-lg opacity-0 group-hover/qtext:opacity-100 shadow-sm transition-all hover:bg-blue-200 disabled:opacity-50 disabled:cursor-not-allowed"
                          title="Soru metnini AI ile yeniden oluştur/düzelt (Anlam bozukluğunu giderir)"
                        >
                          {fixingOptionId === `${idx}-text` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {q.options.map((opt: string, oIdx: number) => (
                        <div key={oIdx} className={`relative p-3 rounded-xl border text-xs font-medium group/opt ${oIdx === q.correctAnswer ? 'bg-green-50 border-green-200 text-green-700' : 'bg-white border-neutral-200 text-neutral-600'}`}>
                          <span className="font-black mr-2">{String.fromCharCode(65 + oIdx)})</span>
                          <ReactMarkdown 
                            remarkPlugins={[remarkMath]}
                            rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                            components={inlineMarkdownComponents}
                          >
                            {opt}
                          </ReactMarkdown>
                          {/* AI Düzeltme Butonu */}
                          <button
                            onClick={() => handleAIFixOption(idx, oIdx, q)}
                            disabled={fixingOptionId === `${idx}-${oIdx}`}
                            className="absolute top-2 right-2 p-1.5 bg-blue-100 text-blue-600 rounded-lg opacity-0 group-hover/opt:opacity-100 shadow-sm transition-all hover:bg-blue-200 disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Bu şıkkı AI ile yeniden oluştur/düzelt"
                          >
                            {fixingOptionId === `${idx}-${oIdx}` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                    {q.explanation && (
                      <div className="mt-2 p-4 bg-blue-50/50 rounded-xl border border-blue-100/50 text-xs text-blue-800">
                        <p className="font-black mb-2 uppercase tracking-widest text-[10px] flex items-center text-blue-700">
                          <BookOpen className="w-3.5 h-3.5 mr-1.5" />
                          {idx + 1}. Sorunun Çözümü / Açıklaması:
                        </p>
                        <div className="prose-p:leading-relaxed whitespace-pre-wrap">
                          <ReactMarkdown 
                            remarkPlugins={[remarkMath]}
                            rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}
                            components={safeMarkdownComponents}
                          >
                            {q.explanation}
                          </ReactMarkdown>
                        </div>
                      </div>
                    )}
                  </div>
                )})}

                {previewQuestions.length > previewDisplayLimit && (
                  <div className="p-4 bg-neutral-100 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
                    <div>
                      <p className="text-xs font-bold text-neutral-800">
                        Toplam {previewQuestions.length} sorudan ilk {previewDisplayLimit} tanesi gösteriliyor.
                      </p>
                      <p className="text-[10px] text-neutral-500 font-medium">
                        (Performans ve akıcılık için sorular kademeli olarak listelenir)
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewDisplayLimit(prev => Math.min(previewQuestions.length, prev + 25))}
                        className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-[11px] font-bold shadow-sm transition-all"
                      >
                        +25 Soru Daha Göster
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDisplayLimit(previewQuestions.length)}
                        className="px-4 py-2 bg-white hover:bg-neutral-200 text-neutral-700 rounded-xl text-[11px] font-bold border border-neutral-200 transition-all"
                      >
                        Tümünü Göster ({previewQuestions.length})
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-6 border-t border-neutral-100 flex gap-4 bg-neutral-50">
                <button
                  onClick={() => setShowPreview(false)}
                  className="flex-1 py-4 rounded-2xl font-bold bg-white text-neutral-600 border border-neutral-200 hover:bg-neutral-100 transition-all"
                >
                  Düzenlemeye Dön
                </button>
                <button
                  onClick={confirmUpload}
                  disabled={loading}
                  className="flex-1 py-4 rounded-2xl font-bold bg-green-600 text-white hover:bg-green-700 transition-all shadow-lg shadow-green-200 flex items-center justify-center space-x-2"
                >
                  {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                  <span>Onayla ve Yükle</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="p-4 bg-blue-50 rounded-2xl border border-blue-100">
        <h4 className="text-xs font-bold text-blue-700 uppercase tracking-wider mb-2">İpucu & Önemli Uyarı</h4>
        <p className="text-xs text-blue-600 leading-relaxed">
          <b>AI Soru Üret:</b> Kaynak metinden (notlardan) yeni sorular türetir. Yukarıdaki <b>turuncu butonu</b> kullanmalısınız.
          <br/><br/>
          <b>Eldeki Soruları Aktar:</b> Elinizde hazır numaralı sorular varsa (1. Soru... gibi) bunları yükler. Aşağıdaki <b>gri butonu</b> kullanmalısınız.
          <br/><br/>
          Sistem; soruları ve metnin en sonunda yer alan cevap anahtarını (örn: 1-D, 2-A...) otomatik olarak eşleştirir.
        </p>
      </div>
    </div>
  );
}
