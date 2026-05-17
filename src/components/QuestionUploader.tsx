import React, { useState, useEffect, useRef } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded, updateContentVersion, auth } from '../firebase';
import { collection, writeBatch, doc, getDocs, query, where, getDoc } from 'firebase/firestore';
import { formatExamText, cleanOptionText } from '../lib/textUtils';
import { Course, Lesson, Test } from '../types';
import { Upload, CheckCircle, AlertCircle, Loader2, HelpCircle, FileText, FileUp, FileCode, Sparkles, X, Pencil, FileDown, BrainCircuit, Bot, ChevronDown, Plus, Eye, Trash2, Youtube, Layers, BookOpen, Target, FastForward } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import 'katex/dist/katex.min.css';
import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';
import { formatQuestionWithAI, extractQuestionsFromImage, generateQuestionsFromContent, generateQuestionsFromImages, extractTextFromImages, getAIStatus, getYoutubeTranscript, generateMaterialsFromContent } from '../services/geminiService';
import { exportQuestionsToWord, exportQuestionsToPDF } from '../lib/exportUtils';
// Version: 1.2.0 - Gemini 3 Only
import { UPLOADER_MODELS, EXAM_TYPES, QUESTION_STYLES, TRIAL_TYPES } from '../constants';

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
  disabled, 
  isGeneratingAI,
  editRef
}: { 
  value: string, 
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void, 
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
      disabled={disabled}
    />
  );
});

export default function QuestionUploader({ courses, lessons, selectedCourse, selectedLesson, tests, initialTestId, embedded }: QuestionUploaderProps) {
  const [jsonInput, setJsonInput] = useState(() => {
    try {
      return localStorage.getItem('sirca_ai_job_input') || '';
    } catch { return ''; }
  });

  const handleJsonInputChange = React.useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setJsonInput(e.target.value);
  }, []);

  useEffect(() => {
    try {
       if (jsonInput) {
           localStorage.setItem('sirca_ai_job_input', jsonInput);
       } else {
           localStorage.removeItem('sirca_ai_job_input');
       }
    } catch (e) {}
  }, [jsonInput]);
  const [loading, setLoading] = useState(false);
  const [clearExisting, setClearExisting] = useState(true);
  const [parsedCount, setParsedCount] = useState<number>(0);
  const [isExtracting, setIsExtracting] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [isFetchingYoutube, setIsFetchingYoutube] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [useAIEnrichment, setUseAIEnrichment] = useState(true);
  const [useVisionAI, setUseVisionAI] = useState(false);
  const [previewQuestions, setPreviewQuestions] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('sirca_ai_job_preview');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  
  useEffect(() => {
    try {
       if (previewQuestions.length > 0) {
           localStorage.setItem('sirca_ai_job_preview', JSON.stringify(previewQuestions));
       } else {
           localStorage.removeItem('sirca_ai_job_preview');
       }
    } catch (e) { console.error('Localstorage save error', e); }
  }, [previewQuestions]);
  
  const [showPreview, setShowPreview] = useState(() => {
    try { return !!localStorage.getItem('sirca_ai_job_preview'); } catch { return false; }
  });
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [aiQuestionCount, setAiQuestionCount] = useState(10);
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<{ current: number, total: number } | null>(null);
  const [selectedModelId, setSelectedModelId] = useState('gemini-3-flash-preview');
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [selectedExamType, setSelectedExamType] = useState('Genel');
  const [showExamSelector, setShowExamSelector] = useState(false);
  const [selectedTrialType, setSelectedTrialType] = useState('STANDARD');
  const [showTrialTypeSelector, setShowTrialTypeSelector] = useState(false);
  const [selectedQuestionStyle, setSelectedQuestionStyle] = useState('MIX');
  const [showStyleSelector, setShowStyleSelector] = useState(false);
  const [aiGenTypes, setAiGenTypes] = useState<('test' | 'flash' | 'mnemonic' | 'story')[]>(['test']);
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
    if (jsonInput.trim()) {
      const questions = parseManualQuestions(jsonInput);
      setParsedCount(questions.length);
    } else {
      setParsedCount(0);
    }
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

  const handleYoutubeFetch = async () => {
    if (!youtubeUrl.trim()) return;
    setIsFetchingYoutube(true);
    setStatus({ type: 'info', message: 'YouTube altyazıları çekiliyor...' });
    try {
      const transcript = await getYoutubeTranscript(youtubeUrl);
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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    // Filter files
    const imageFiles = files.filter(f => f.type.startsWith('image/'));
    const docFiles = files.filter(f => !f.type.startsWith('image/'));

    // Handle Images
    if (imageFiles.length > 0) {
      setStatus({ type: 'info', message: `${imageFiles.length} adet görsel yükleniyor...` });
      try {
        for (const file of imageFiles) {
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
                  
                  // OCR için dinamik genişlik
                  const MAX_WIDTH = isTabletMode ? 720 : 1024;
                  const quality = isTabletMode ? 0.35 : 0.6;
                  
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
          
          setSelectedImages(prev => [...prev, processedBase64]);
        }
        if (docFiles.length === 0) {
          setStatus({ type: 'success', message: `${imageFiles.length} adet görsel başarıyla eklendi.` });
        }
      } catch (err: any) {
        console.error("Image load error:", err);
        setStatus({ type: 'error', message: `Görseller işlenirken hata: ${err.message || 'Bilinmeyen hata'}` });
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
        
        if (useVisionAI) {
          setStatus({ type: 'info', message: 'AI Vision ile sayfalar analiz ediliyor (Matematik soruları için en iyisi)...' });
          let allVisionQuestions: any[] = [];
          
          for (let i = 1; i <= pdf.numPages; i++) {
            setStatus({ type: 'info', message: `Sayfa ${i}/${pdf.numPages} hazırlanıyor...` });
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({ scale: isTabletMode ? 1.8 : 2.5 }); 
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            
            await page.render({ canvasContext: context!, viewport }).promise;
            const base64Image = canvas.toDataURL('image/jpeg', 0.9); // Higher quality
            
            setStatus({ type: 'info', message: `Sayfa ${i}/${pdf.numPages} AI tarafından analiz ediliyor...` });
            const pageQuestions = await extractQuestionsFromImage(base64Image, selectedModelId);
            if (pageQuestions && pageQuestions.length > 0) {
              allVisionQuestions = [...allVisionQuestions, ...pageQuestions];
            }
            setStatus({ type: 'info', message: `${i}/${pdf.numPages} sayfa tamamlandı. (${allVisionQuestions.length} soru bulundu)` });
          }
          
          if (allVisionQuestions.length === 0) {
            setStatus({ type: 'error', message: 'Görsel analiz sonucunda hiç soru tespit edilemedi. Lütfen PDF içeriğinin net olduğundan emin olun veya standart metin okuma modunu deneyin.' });
            setIsExtracting(false);
            return;
          }

          setPreviewQuestions(allVisionQuestions);
          setShowPreview(true);
          setIsExtracting(false);
          return;
        }

        let fullText = '';
        
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 1.0 });
          const pageWidth = viewport.width;
          const textContent = await page.getTextContent();
          
          const items = textContent.items as any[];
          
          const processItems = (columnItems: any[]) => {
            if (columnItems.length === 0) return '';
            
            const sorted = [...columnItems].sort((a, b) => {
              if (Math.abs(a.transform[5] - b.transform[5]) < 5) {
                return a.transform[4] - b.transform[4];
              }
              return b.transform[5] - a.transform[5]; // Y descending
            });

            let lines: string[] = [];
            let currentLine = '';
            let lastY = -1;

            for (const item of sorted) {
              const currentY = item.transform[5];
              if (lastY !== -1 && Math.abs(currentY - lastY) > 5) {
                lines.push(currentLine.trim());
                currentLine = '';
              } else if (lastY !== -1) {
                // Add tab space if there's a significant X jump (probable column gap)
                currentLine += ' \t ';
              }
              currentLine += item.str;
              lastY = currentY;
            }
            if (currentLine) lines.push(currentLine.trim());

            return lines.join('\n');
          };

          fullText += processItems(items) + '\n';
        }
        
        // PDF Gürültü Temizliği (ÖSYM filigranı, sayfa numaraları vb.)
        extractedText = fullText
          .replace(/Ö\s*S\s*Y\s*M/g, '')
          .replace(/Diğer sayfaya geçiniz\./gi, '')
          .replace(/T\.C\. Ölçme, Seçme ve Yerleştirme Merkezi/g, '')
          .replace(/Bu testlerin her hakkı saklıdır\..*?sayılır\./gs, '')
          .replace(/\n\s*\d+\s*\n/g, '\n') // Sayfa numaralarını temizle
          .replace(/\d{4}-KPSS\/[A-Z-]{2,}/g, '') // Örn: 2021-KPSS/GY-PS temizle
          .replace(/GENEL YETENEK/g, '')
          .replace(/GENEL KÜLTÜR/g, '')
          .replace(/CEVAPLARINIZI,.*?İŞARETLEYİNİZ\./gi, '')
          .replace(/BU TESTTE.*?VARDIR\./gi, '')
          .replace(/Cevaplarınızı,.*?işaretleyiniz\./gi, '')
          .replace(/Bu testte \d+ soru vardır\./gi, ''); // Ekstra gürültü temizliği
          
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
        throw new Error('Dosya boş veya metin çıkarılamadı.');
      }

      setJsonInput(extractedText);
      setStatus({ type: 'success', message: 'Dosya başarıyla okundu ve metne dönüştürüldü.' });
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

    const parseManualQuestions = (input: string) => {
      // 1. Ön Temizlik ve Normalizasyon
      // \u00A0 (non-breaking space) dertlerini temizle, satır sonlarını normalize et
      let text = input.replace(/\r\n/g, '\n').replace(/\u00A0/g, ' ').trim();
      
      // Sayfa numaraları, test başlıkları gibi çöp verileri temizle (Sayfa 1, Test 5, vb.)
      // ÖNEMLİ: \s* yerine [^\S\n]* kullanarak sadece aynı satırdaki boşlukları temizle, 
      // aksi takdirde bir sonraki satırdaki soru numaralarını silebilir.
      text = text.replace(/(?:Sayfa|Page|Test|Konu|Ders)[^\S\n]*[:\d\/\s-]*(?:\n|$)/gi, '');
      
      // 2. Global Cevap Anahtarı Çıkarımı
      const globalAnswerKey: { [section: string]: { [key: number]: number } } = { "DEFAULT": {} };
      
      // Daha güçlü cevap anahtarı blok tespiti
      const answerKeyBlockRegex = /(?:CEVAP\s*ANAHTARI|ANSWER\s*KEY|YANITLAR|Cevaplar|Yanıt\s*Anahtarı|CEVAPLAR|CEVAPLARI|CEVAPLARININ)[\s:=-]*(.*)/is;
      const blockMatch = text.match(answerKeyBlockRegex);
      const textToSearchForKey = blockMatch ? blockMatch[1] : text;

      // Bölümlere göre cevap anahtarı ayıklama (GENEL YETENEK, GENEL KÜLTÜR vb.)
      const keySections = textToSearchForKey.split(/(?=GENEL\s*YETENEK|GENEL\s*KÜLTÜR|BÖLÜM|TEST|DENEME|SAYISAL|SÖZEL)/i);
      
      let match;
      keySections.forEach(sectionText => {
        const headerMatch = sectionText.match(/^(GENEL\s*YETENEK|GENEL\s*KÜLTÜR|BÖLÜM|TEST|DENEME|SAYISAL|SÖZEL)/i);
        const sectionName = headerMatch ? headerMatch[0].toUpperCase() : "DEFAULT";
        if (!globalAnswerKey[sectionName]) globalAnswerKey[sectionName] = {};
        
        const answerKeyRegex = /(?:^|\s|[,;])(\d+)\s*[-.:\s\)]+\s*([A-F])(?!\w)/gi;
        while ((match = answerKeyRegex.exec(sectionText)) !== null) {
          const qNum = parseInt(match[1]);
          const answer = match[2].toUpperCase().charCodeAt(0) - 65;
          globalAnswerKey[sectionName][qNum] = answer;
        }
      });

      // 3. Soru Başlangıçlarını Tespit Et
      // Daha güçlü cevap anahtarı blok tespiti
      const answerKeyMarkerRegex = /(?:\n|^|\s{2,})\s*(?:CEVAP\s*ANAHTARI|ANSWER\s*KEY|YANITLAR|Cevaplar|Yanıt\s*Anahtarı|CEVAPLAR|CEVAPLARI|CEVAPLARININ)[\s:=-]+(?:[A-F]|\d+[\s\.\)-]+[A-F])/i;
      const answerKeyIndex = text.search(answerKeyMarkerRegex);
      const textForQuestions = answerKeyIndex !== -1 ? text.substring(0, answerKeyIndex) : text;

      // 3. Soru Başlangıçlarını Daha Hassas Tespit Et
      // Akademik metinlerde soru numaralarından sonra "_" (boşluk doldurma) veya "[" gelebilir.
      const questionStartRegex = /(?:\n|^|\s{2,})\s*(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)?\s*(?!\d{4,})(\d+)(?:[\.\)\:]+|-(?!\w))\s*(?!(?:BÖLÜM|PART|SECTION|HAFTA|SINAV|DÖNEM|TEST|DENEME|ÜNİTE|İÇ|SINIF|SORULARI|DERS|PRATİK|KONU|SAYFA|PAGE|HAZIRLIK)\b)(?=\s*\S|\n)/g;
      const questionStarts: { index: number, num: number, length: number }[] = [];
      
      while ((match = questionStartRegex.exec(textForQuestions)) !== null) {
        const numText = match[1];
        const num = parseInt(numText);
        
        // Yıl olabilecek 4 haneli sayıları (veya 1900-2100 arası) soru numarası olarak kabul etme
        if (numText.length === 4 && num >= 1900 && num <= 2100) continue;
        
        questionStarts.push({
          index: match.index,
          num: num,
          length: match[0].length
        });
      }

      // Sıralama yapıp devam edelim.
      questionStarts.sort((a, b) => a.index - b.index);

      // Eğer hiç soru bulunamadıysa yedek regex ile tekrar dene
      if (questionStarts.length === 0) {
        const backupRegex = /(?:\n|^)\s*(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)?\s*(?!\d{4,})(\d+)\s*[\.\-\)]?\s+(?!(?:BÖLÜM|PART|SECTION|HAFTA|SINAV|DÖNEM|TEST|DENEME|ÜNİTE|İÇ|HAZIRLIK)\b)(?=\s*\S|\n)/g;
        while ((match = backupRegex.exec(textForQuestions)) !== null) {
          const numText = match[1];
          const num = parseInt(numText);
          if (numText.length === 4 && num >= 1900 && num <= 2100) continue;

          questionStarts.push({
            index: match.index,
            num: num,
            length: match[0].length
          });
        }
        questionStarts.sort((a, b) => a.index - b.index);
      }

      const questions: any[] = [];
      let currentGlobalHeader = "";
      
      // İlk sorudan önceki metni genel başlık olarak al
      if (questionStarts.length > 0) {
        const initialText = text.substring(0, questionStarts[0].index).trim();
        if (initialText) currentGlobalHeader = initialText;
      }

      for (let i = 0; i < questionStarts.length; i++) {
        const start = questionStarts[i];
        const nextStart = questionStarts[i + 1];
        // FIX: Use textForQuestions.length for the last question to prevent answer key overlap
        const end = nextStart ? nextStart.index : textForQuestions.length;
        
        let blockContent = text.substring(start.index + start.length, end).trim();
        
        const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
        const optionMatches: { index: number, letter: string, length: number, isMarkedCorrect: boolean }[] = [];
        
        const explanationMarkerRegex = /(?:\n|[\s\u00A0]{2,}|^)\s*(?:Çözüm|Açıklama|Solution|AÇIKLAMALI ÇÖZÜM|CEVAP(?::|\s*Anahtarı)|DOĞRU CEVAP|Doğru Cevap|Açıklamalı Çözüm)(?::|[\s\u00A0]|$)|(?:\n|[\s\u00A0]+)(?:Cevap|Ans|Key|Doğru Cevap)[:.-]+\s*(?!$)/iu;
        const explanationMatch = blockContent.match(explanationMarkerRegex);
        let currentSearchEnd = (explanationMatch && explanationMatch.index !== undefined) ? explanationMatch.index : blockContent.length;

        for (let j = 5; j >= 0; j--) {
          const char = optionLetters[j];
          // Prefix'i yakala ama index'i ona göre kaydır (Nokta yutma hatasını önler)
          const regex = new RegExp(`(^|\\n|\\s+|[\\.\\*])\\s*([*?])?\\s*(${char})(?:\\s*[-.:\\)\\]]+\\s*)`, 'gi');
          
          let bestMatch = null;
          let oMatch;
          while ((oMatch = regex.exec(blockContent)) !== null) {
            const prefix = oMatch[1] || "";
            const matchIndex = oMatch.index + prefix.length;
            const precedingText = blockContent.substring(Math.max(0, matchIndex - 15), matchIndex).toUpperCase();
            const isHeader = /(?:^|\n|\s)(?:PART|SECTION|BÖLÜM|UNIT|ÜNİTE)\s*$/i.test(precedingText);
            
            if (isHeader) continue;

            if (matchIndex < currentSearchEnd) {
              bestMatch = {
                index: matchIndex,
                letter: oMatch[3].toUpperCase(),
                length: oMatch[0].length - prefix.length,
                isMarkedCorrect: !!oMatch[2] || oMatch[0].includes('*')
              };
            }
          }
          
          if (bestMatch) {
            optionMatches.unshift(bestMatch);
            currentSearchEnd = bestMatch.index;
          }
        }

        // Şık yoksa ve alternatif belirteç de yoksa bu bloğu soru sayma (başlık olabilir)
        const hasAlternativeMarkers = blockContent.match(/(?:Doğru Cevap|Çözüm|Açıklama|Cevap|Key|Ans):/i);
        
        // Cevap anahtarı satırı tespiti (Örn: 1. B 2. A ...)
        // Eğer blok içeriği çok kısaysa ve sadece bir harf (şık) içeriyorsa bu bir cevap anahtarı parçasıdır
        const isAnswerKeyEntry = blockContent.length < 10 && optionMatches.length === 1 && !hasAlternativeMarkers;

        if ((optionMatches.length === 0 && !hasAlternativeMarkers) || isAnswerKeyEntry) {
          // Bu blok bir başlık olabilir, bir sonraki sorular için sakla
          if (blockContent.length > 0 && !isAnswerKeyEntry) {
            currentGlobalHeader = blockContent;
          }
          continue;
        }

        let questionText = blockContent.substring(0, optionMatches.length > 0 ? optionMatches[0].index : blockContent.length).trim();
        
        // "Seçenekler kaynakta bulunmamaktadır" gibi ifadeleri temizle
        questionText = questionText.replace(/Seçenekler\s+kaynakta\s+bulunmamaktadır\.?/gi, '').trim();
        
        // Öncülleri ve listeleri düzenle
        const excludeWords = "(?:Madde|Soru|Bölüm|Ünite|Anayasa'nın|Yıl|Tarih|No|Cilt|Sayfa|Paragraf)";
        
        // Parantez içindeki Roma rakamlarını (I), (II) tek satırda tut
        questionText = questionText.replace(/\(\s*([IVX]+)\s*\)/g, '($1)');
        
        const romanRegex = new RegExp(`(?<!${excludeWords}\\s+)([^\n])\\s*(\\b[IVX]+\\b\\s*[-.:\\)])`, 'gi');
        const digitRegex = new RegExp(`(?<!${excludeWords}\\s+)([^\n])\\s*(\\b\\d+\\b\\s*[-.:\\)])`, 'gi');
        
        questionText = questionText.replace(romanRegex, '$1\n$2');
        questionText = questionText.replace(digitRegex, (match, p1, p2) => {
          const textBefore = questionText.substring(0, questionText.indexOf(match));
          const openParens = (textBefore.match(/\(/g) || []).length;
          const closeParens = (textBefore.match(/\)/g) || []).length;
          if (openParens > closeParens) return p1 + ' ' + p2; 
          return p1 + '\n' + p2;
        });

        // Gereksiz boş parantezleri temizle
        questionText = questionText.replace(/\(\s*\n/g, '\n').replace(/\n\s*\)/g, '\n');

        let finalQuestionText = questionText;
        if (currentGlobalHeader) {
          if (!finalQuestionText.includes(currentGlobalHeader)) {
            // Başlıktaki noise (2025... PAEM...) kısımlarını her soruda tekrar etme, sadece öncülleri koru
            const cleanHeader = currentGlobalHeader
              .split('\n')
              .filter(line => {
                const tr = line.trim();
                // Öncülleri (I-, II-) asla filtreleme
                if (/^[IVX]{1,5}[\s\.\)-]/.test(tr)) return true;
                return !/^(?:20\d{2}|PAEM|DERS|HAFTA|PRATİK|SINAV|TEST)/i.test(tr);
              })
              .join('\n')
              .trim();
            
            if (cleanHeader) {
              finalQuestionText = cleanHeader + "\n\n" + finalQuestionText;
            } else if (i === 0) {
              // İlk soru için başlığı tam ekle
              finalQuestionText = currentGlobalHeader + "\n\n" + finalQuestionText;
            }
          }
        }
        
        let nextHeaderCandidate = "";
        
        const options: string[] = [];
        let foundExplanation = "";
        nextHeaderCandidate = "";

        if (optionMatches.length > 0) {
          for (let j = 0; j < optionMatches.length; j++) {
            const oStart = optionMatches[j];
            const oEnd = (j + 1 < optionMatches.length) ? optionMatches[j + 1].index : blockContent.length;
            
            let optionText = blockContent.substring(oStart.index + oStart.length, oEnd).trim();
            
            // Son şık ise ve içinde açıklama belirteci varsa, açıklamayı ayır
            if (j === optionMatches.length - 1) {
              const expMatch = optionText.match(explanationMarkerRegex);
              if (expMatch && expMatch.index !== undefined) {
                foundExplanation = optionText.substring(expMatch.index + expMatch[0].length).trim();
                optionText = optionText.substring(0, expMatch.index).trim();
              }
              
              // 1. Double Newline (Paragraf Boşluğu) Kontrolü
              // Şıklar genellikle kendi içlerinde paragraf boşluğu barındırmazlar.
              // Eğer son şıkkın içinde belirgin bir paragraf boşluğu (\n\s*\n) varsa ve sonrası uzunsa okuma parçasıdır.
              const paragraphs = optionText.split(/\n\s*\n/);
              let forcePassageStr = "";
              
              if (paragraphs.length > 1) {
                const firstParaLength = paragraphs[0].trim().length;
                // İlk paragraf kısa/orta bir şık uzunluğundaysa (< 150)
                if (firstParaLength > 0 && firstParaLength < 150) {
                  optionText = paragraphs[0].trim();
                  forcePassageStr = paragraphs.slice(1).join('\n\n').trim();
                }
              }

              // 2. Yapışık veya Tek Satır Sonlu (Hard-wrap) Okuma Parçası Kontrolü (True/False - The Digital Heist gibi)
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

                const headerKeywords = /^(?:[\s\*_\-=]*)(?:PART(?![a-z])|BÖLÜM(?![a-zçğıöşü])|SECTION(?![a-z])|READ(?![a-z])|AŞAĞIDAKİ(?![a-zçğıöşü])|OKUMA(?![a-zçğıöşü])|PARÇAYI(?![a-zçğıöşü])|Metne(?![a-zçğıöşü])\s+göre|DIRECTIONS(?![a-z])|INSTRUCTIONS(?![a-z])|TEXT(?![a-z])|PARAGRAPH(?![a-z])|PARÇAYA(?![a-zçğıöşü])\s+GÖRE|(?:SORU|Soru|Question|Questions|QUESTIONS|S\.|PAEM|POLİS|DÖNEM|CEZA|Yukarıda\s+verilenlerden|SINAV|CEVAP)(?:\s*\d+)?[\s\.\:\-\)]+\s*(?=[A-ZÇĞİÖŞÜ“"])|CLOZE(?![a-z])|RESTATEMENT(?![a-z])|DIALOGUE(?![a-z])|TRANSLATION(?![a-z])|ÇEVİRİ(?![a-zçğıöşü])|DİYALOG(?![a-zçğıöşü])|TAMAMLAMA(?![a-zçğıöşü])|ANLAMCA(?![a-zçğıöşü])|BOZAN(?![a-zçğıöşü])|İLGİSİZ(?![a-zçğıöşü])|AKŞI(?![a-zçğıöşü])|PARAGRAF(?![a-zçğıöşü])|METİN(?![a-zçğıöşü])|PARÇA(?![a-zçğıöşü])|PASSAGE(?![a-z])|INCIDENT|REPORT|OLAY|“|"|AYM(?![a-zçğıöşü])|AİHM(?![a-zçğıöşü])|HAFTA(?![a-zçğıöşü])|PRATİK(?![a-zçğıöşü])|___|AKADEMİ(?![a-zçğıöşü])|[\d\.]+\s*HAFTA|[IVX]{1,5}[\s\.\)-]+\s*(?![IVX\s,.\-veyaile]+$)[A-ZÇĞİÖŞÜa-zçğıöşü\d]{2,}|Yukarıda\s+verilenlerden|\d{4}-\d{4})/i;

                for (const line of lines) {
                  const trimmed = line.trim();
                  
                  if (!trimmed) {
                    if (foundHeader) headerLines.push(line);
                    else cleanOptionLines.push(line);
                    continue;
                  }

                  const isRomanSelection = /^[IVX\s,.\-veyaileü]+$/i.test(trimmed);
                  // B-F gibi grup tanımlamalarını (Örn: 2-B İÇ GÜVENLİK YÖNETİMİ) yakalamak için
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
                  // Üst satırdaki Section headerları ve Okuma Parçası başlıklarını inline yakalamak için güncellenmiş Regex.
                  // Özellikle "2-B İÇ GÜVENLİK..." gibi kalıpları ve "1. B" dışında kalan "2-A", "3-C" gibi Test başlıklarını kapsar.
                  const inlineHeaderRegex = /(\s+(?:\d{1,3}-[A-Z]\s+[A-ZÇĞİÖŞÜ]|PART|BÖLÜM|SECTION|READ|AŞAĞIDAKİ|OKUMA|PARÇAYI|Metne\s+göre|DIRECTIONS|INSTRUCTIONS|TEXT|PARAGRAPH|PARÇAYA\s+GÖRE|SORU|Soru|Question|Questions|S\.|PAEM|POLİS|DÖNEM|CEZA|Yukarıda\s+verilenlerden|CLOZE|RESTATEMENT|DIALOGUE|TRANSLATION|ÇEVİRİ|DİYALOG|TAMAMLAMA|ANLAMCA|BOZAN|İLGİSİZ|AKŞI|PARAGRAF|METİN|PARÇA|PASSAGE|INCIDENT|REPORT|OLAY|AYM|AİHM|HAFTA|PRATİK|AKADEMİ|SINAV|CEVAP)(?:\s*\d+)?[\s\.\:\-\)]+\s*(?=[A-ZÇĞİÖŞÜ“"\d])|“|").*/s;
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

            // Şık içindeki açıklama belirtecini kontrol et (Daha sıkı kurallarla)
            const markerMatch = optionText.match(explanationMarkerRegex);
            
            if (markerMatch && markerMatch.index !== undefined) {
              // Eğer bu son şık değilse, açıklama belirtecinin başında mutlaka bir yeni satır veya 
              // belirgin bir boşluk (regex'te tanımlı) olmalı.
              const isLastOption = (j === optionMatches.length - 1);
              const hasClearSeparator = markerMatch[0].startsWith('\n') || markerMatch[0].startsWith('  ');
              
              if (hasClearSeparator || (isLastOption && markerMatch.index > 5)) {
                if (!foundExplanation) {
                  const potentialExplanation = optionText.substring(markerMatch.index).trim();
                  // Sadece gerçekten bir açıklama gibi görünüyorsa al
                  if (potentialExplanation.length > 3) {
                    foundExplanation = potentialExplanation;
                  }
                }
                if (foundExplanation) {
                  optionText = optionText.substring(0, markerMatch.index).trim();
                }
              }
            }
            
            // Şık metni içindeki "Cevap: A" gibi ibareleri temizle
            // Sadece net "Cevap: A" yapılarını temizle, "Doğru" gibi kelimelere dokunma
            optionText = optionText
              .replace(/\*/g, '')
              .replace(/(?:\d+[\s.:\)-]*)?\b(?:Cevap|Ans|AÇIKLAMALI ÇÖZÜM)[:.-]\s*[A-F](?!\w)/gi, '')
              .trim();
            
            options.push(optionText);
          }
        } else {
          // Şık yoksa dummy şıklar ekle
          options.push('A', 'B', 'C', 'D', 'E');
          
          // Soru metninden açıklamayı ve cevabı ayır
          const expMatch = questionText.match(explanationMarkerRegex);
          if (expMatch && expMatch.index !== undefined) {
            foundExplanation = questionText.substring(expMatch.index + expMatch[0].length).trim();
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
          let sectionToUse = "DEFAULT";
          const upperHeader = currentGlobalHeader.toUpperCase();
          
          for (const sectionName in globalAnswerKey) {
            if (sectionName !== "DEFAULT" && (upperHeader.includes(sectionName) || sectionName.includes(upperHeader))) {
              sectionToUse = sectionName;
              break;
            }
          }
          
          correctAnswer = globalAnswerKey[sectionToUse][start.num] ?? globalAnswerKey["DEFAULT"][start.num] ?? 0;
        }

        let explanation = foundExplanation;
        
        // Açıklama içindeki başlıkları ayır (Örn: Açıklama bittikten sonra gelen "Cloze Test" başlığı)
        if (explanation) {
          const headerKeywords = /(?:\n|^)(?:[\s\*_\-=]*)(?:PART|BÖLÜM|SECTION|READ|AŞAĞIDAKİ|OKUMA|PARÇAYI|Metne göre|DIRECTIONS|INSTRUCTIONS|TEXT|PARAGRAPH|PARÇAYA GÖRE|SORU(?![a-zA-ZÇĞİÖŞÜa-zçğıöşü\d])|Soru(?![a-zA-ZÇĞİÖŞÜa-zçğıöşü\d])|Question(?![a-zA-ZÇĞİÖŞÜa-zçğıöşü\d])|Questions|INCIDENT|REPORT|OLAY|CLOZE|RESTATEMENT|DIALOGUE|TRANSLATION|ÇEVİRİ|DİYALOG|TAMAMLAMA|ANLAMCA|BOZAN|İLGİSİZ|AKŞI|PARAGRAF|METİN|PARÇA|PASSAGE|“|"|AYM|PAEM|AİHM|DÖNEM|HAFTA|PRATİK|POLİS|AKADEMİ|[IVX]{1,5}[\s\.\)-]*\s*[A-ZÇĞİÖŞÜa-zçğıöşü\d]{2,})/i;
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

        // Gereksiz ayraçları ve çizgileri temizle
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
    setStatus({ type: 'info', message: 'Görsellerdeki metinler AI tarafından çözümleniyor...' });
    
    try {
      // Logic for tablet stability: log payload size
      const totalSize = selectedImages.reduce((acc, img) => acc + img.length, 0);
      console.log(`OCR Payload size: ${Math.round(totalSize / 1024)} KB for ${selectedImages.length} images`);
      
      setStatus({ type: 'info', message: `AI ${selectedImages.length} görseli analiz ediyor... (Zaman aşımı: 60sn)` });

      const extractedText = await extractTextFromImages(selectedImages, selectedModelId);
      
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
          }, 200);
          return newVal;
        });
        setStatus({ type: 'success', message: 'Görseller başarıyla çözümlendi!' });
        setSelectedImages([]); 
      } else {
        setStatus({ type: 'error', message: 'AI metin döndürmedi. Görsel çok karmaşık veya anlaşılamaz olabilir.' });
      }
    } catch (error: any) {
      console.error("OCR error details:", error);
      let errorMsg = error.message || 'Bilinmeyen bir hata oluştu.';
      if (errorMsg.includes('fetch')) errorMsg = 'Bağlantı hatası: Görsel boyutu veya internet hızı nedeniyle AI yanıt veremedi.';
      if (errorMsg.includes('AbortError')) errorMsg = 'Zaman aşımı: AI işlemi 1 dakika içinde tamamlayamadı.';
      
      setStatus({ type: 'error', message: `OCR Hatası: ${errorMsg}` });
    } finally {
      setIsExtracting(false);
    }
  };

  const handleAIGeneration = async (isResume: boolean = false) => {
    const needsSource = aiGenTypes.some(t => t !== 'story') || (aiGenTypes.includes('story') && storySource === 'content');
    
    if (needsSource && !jsonInput.trim() && selectedImages.length === 0 && (!isResume || !aiResumeData)) {
      setStatus({ type: 'error', message: 'Lütfen önce bir kaynak metin girin veya görsel yükleyin.' });
      return;
    }

    abortAIRef.current = false;
    let allGeneratedItems: any[] = [];
    
    // Resume checks
    const targetQCount = isResume && aiResumeData ? aiResumeData.targetCount : aiQuestionCount;
    const initialTestsSoFar = isResume && aiResumeData ? aiResumeData.testsAlreadySaved : 0;
    
    if (isResume && aiResumeData) {
        setStatus({ type: 'info', message: 'Üretim kaldığı yerden devam ediyor...' });
    } else {
        setAiResumeData(null); // reset if starting fresh
    }

    try {
      setIsGeneratingAI(true);
      if (!isResume) setPreviewQuestions([]);
      setGenerationProgress({ current: 0, total: aiGenTypes.length * targetQCount });

      for (const type of aiGenTypes) {
        if (type !== 'test') {
          // If resuming and we already did this type, we could theoretically skip, but let's assume resume is mostly for 'test' since it takes longest.
          // For now, if resume is active, we will ONLY resume the 'test' loop if we failed there.
          if (isResume && aiResumeData) continue; 

          const typeLabel = type === 'flash' ? 'Flashcard' : (type === 'story' ? 'Hikaye' : 'Mnemonic');
          setStatus({ type: 'info', message: `${typeLabel} üretiliyor...` });
          
          let textContent = jsonInput.trim();
          if (type === 'story' && storySource === 'topic') {
            textContent = `KONU BAŞLIĞI: ${selectedLesson?.title || ''} (${selectedCourse?.title || ''})`;
          }
          
          const materials = await generateMaterialsFromContent(
            textContent,
            targetQCount,
            type === 'flash' ? 'flashcard' : (type === 'story' ? 'story' : 'mnemonic'),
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
              const formattedMaterials = materials.map(m => ({ ...m, _genType: type }));
              allGeneratedItems = [...allGeneratedItems, ...formattedMaterials];
              setPreviewQuestions(prev => [...prev, ...formattedMaterials]);
          }
        } else if (selectedImages.length > 0) {
          if (isResume && aiResumeData) continue; // Skip image tests on resume for simplicity (quota issues usually happen on long texts)
          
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
                { courseTitle: selectedCourse?.title, lessonTitle: selectedLesson?.title, questionStyle: (() => { const s = QUESTION_STYLES.find(st => st.id === selectedQuestionStyle); return s ? `${s.name} (${s.desc})` : undefined; })(), trialType: selectedTrialType }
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
          
          const BATCH_SIZE = 15; 
          let textContent = jsonInput.trim();
          let totalBatches = Math.ceil(targetQCount / BATCH_SIZE);
          let charsPerBatch = 0;
          let startBatchIndex = 0;
          
          if (isResume && aiResumeData) {
             textContent = aiResumeData.textContent;
             totalBatches = aiResumeData.totalBatches;
             charsPerBatch = aiResumeData.charsPerBatch;
             startBatchIndex = aiResumeData.resumeBatchIndex;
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
                  trialType: selectedTrialType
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
              
              if (errMsg.includes("kota doldu") || errMsg.includes("exceeded your current quota")) {
                setAiResumeData({
                   resumeBatchIndex: i,
                   totalBatches,
                   charsPerBatch,
                   testsAlreadySaved: testsSoFar,
                   textContent,
                   targetCount: targetQCount
                });
                throw new Error("GÜNLÜK KOTA DOLDU: Seçtiği modelin ücretsiz günlük istek limiti tükendi. Lütfen 'Flash' modelini seçerek devam edin.");
              }

              if (errMsg.includes("429") || errMsg.includes("limit") || errMsg.includes("quota") || errMsg.includes("too many requests") || errMsg.includes("503") || errMsg.includes("ulaşıldı")) {
                fallbackCount++;
                
                if (fallbackCount > 3) {
                  setAiResumeData({
                     resumeBatchIndex: i,
                     totalBatches,
                     charsPerBatch,
                     testsAlreadySaved: testsSoFar,
                     textContent,
                     targetCount: targetQCount
                  });
                  throw new Error("Üretim durduruldu. Hız Limitleri çok sık aşıldı! (Daha fazla beklenemiyor)");
                }

                let backoffDelay = Math.min(15000 * Math.pow(1.5, fallbackCount - 1), 120000);
                
                const waitMatch = batchError.message.match(/(\d+)\s+saniye/);
                if (waitMatch && waitMatch[1]) {
                    const secs = parseInt(waitMatch[1], 10);
                    if (secs > 0) backoffDelay = (secs + 2) * 1000;
                }

                currentDelayMs = backoffDelay;
                
                setStatus({ type: 'info', message: `Kota Sınırı / Hız Limiti. ${Math.round(backoffDelay/1000)} sn bekleniyor ve tekrar denenecek (Deneme ${fallbackCount}/3)...` });
                
                const waitStart = Date.now();
                while (Date.now() - waitStart < backoffDelay) {
                   if (abortAIRef.current) throw new Error('ABORTED_BY_USER');
                   await new Promise(r => setTimeout(r, 200));
                }
                i--;
                continue;
              }
              
              const testsSoFarAfterError = initialTestsSoFar + allGeneratedItems.filter(item => item._genType === 'test').length;
              if (testsSoFarAfterError > 0) {
                setAiResumeData({
                   resumeBatchIndex: i,
                   totalBatches,
                   charsPerBatch,
                   testsAlreadySaved: testsSoFarAfterError,
                   textContent,
                   targetCount: targetQCount
                });
                setStatus({ type: 'warning', message: `Üretim durdu ancak ${testsSoFarAfterError} adet kurtarıldı: ${batchError.message}. Kalanlar için modeli değiştirip Devam Et diyebilirsiniz.` });
                break;
              } else {
                if (fallbackCount < 3) {
                  fallbackCount++;
                  setStatus({ type: 'info', message: `Beklenmeyen hata. 10 saniye sonra tekrar deneniyor (${fallbackCount}/3)...` });
                  await new Promise(r => setTimeout(r, 10000));
                  i--;
                  continue;
                } else {
                  throw batchError;
                }
              }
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

          const collPath = type === 'test' ? 'questions' : (type === 'flash' ? 'flashcards' : 'mnemonics');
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
          if (type === 'test') {
            data.testId = selectedTestId;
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
                    max="100" 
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
                         disabled={!jsonInput.trim() && selectedImages.length === 0}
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

            <div className="flex-1 md:flex-initial flex items-center bg-white border border-neutral-200 rounded-xl overflow-hidden focus-within:border-red-400 transition-colors">
              <div className="pl-3 pr-1">
                <Youtube className="w-4 h-4 text-red-600" />
              </div>
              <input 
                type="text"
                placeholder="YouTube Linki"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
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
                      className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest text-neutral-600 hover:bg-red-50 hover:text-red-600 transition-all flex items-center"
                      title="Hazırlanan Soruları PDF Olarak İndir"
                    >
                      <FileDown className="w-3.5 h-3.5 mr-1" />
                      PDF
                    </button>
                  </div>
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

                {previewQuestions.map((q, idx) => {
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
                      </div>
                      <button 
                        onClick={() => { setEditingIndex(idx); setEditingText(q.text); }}
                        className="p-2 bg-white border border-neutral-200 rounded-xl text-neutral-600 hover:text-blue-600 hover:border-blue-200 transition-all flex items-center space-x-1 text-[10px] font-bold uppercase"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Metni Düzenle</span>
                      </button>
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
                      <div className="prose prose-neutral max-w-none prose-p:text-sm prose-p:text-neutral-800 prose-p:leading-relaxed whitespace-pre-wrap">
                        <ReactMarkdown 
                          remarkPlugins={[remarkMath]}
                          rehypePlugins={[rehypeRaw, rehypeKatex]}
                          components={safeMarkdownComponents}
                        >
                          {q.text}
                        </ReactMarkdown>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {q.options.map((opt: string, oIdx: number) => (
                        <div key={oIdx} className={`p-3 rounded-xl border text-xs font-medium ${oIdx === q.correctAnswer ? 'bg-green-50 border-green-200 text-green-700' : 'bg-white border-neutral-200 text-neutral-600'}`}>
                          <span className="font-black mr-2">{String.fromCharCode(65 + oIdx)})</span>
                          <ReactMarkdown 
                            remarkPlugins={[remarkMath]}
                            rehypePlugins={[rehypeRaw, rehypeKatex]}
                            components={safeMarkdownComponents}
                          >
                            {opt}
                          </ReactMarkdown>
                        </div>
                      ))}
                    </div>
                    {q.explanation && (
                      <div className="p-4 bg-blue-50 rounded-xl border border-blue-100 text-xs text-blue-700">
                        <p className="font-black mb-1 uppercase tracking-widest text-[9px]">Açıklama:</p>
                        <ReactMarkdown 
                          remarkPlugins={[remarkMath]}
                          rehypePlugins={[rehypeRaw, rehypeKatex]}
                          components={safeMarkdownComponents}
                        >
                          {q.explanation}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                )})}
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
