import React, { useState, useEffect, useRef } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded } from '../firebase';
import { collection, addDoc, deleteDoc, doc, updateDoc, writeBatch, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { callGeminiDirect, extractTextFromImages } from '../services/geminiService';
import { GlobalVocabulary, Course, Lesson } from '../types';
import { Plus, Trash2, Edit2, Upload, Languages, Sparkles, Loader2, AlertCircle, ArrowUp, ArrowDown, CheckCircle, Globe, ChevronDown, FileText, Camera, FileUp, BookOpen, Settings2, XCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Type } from "@google/genai";
import { UPLOADER_MODELS } from '../constants';
import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';

// PDF.js worker setup
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.mjs`;

const STANDARD_CATEGORIES = [
  "Fiil",
  "İsim",
  "Sıfat",
  "Zarf",
  "Phrasal Verb",
  "Sıfat Tamlaması",
  "İsim Tamlaması",
  "Cümle",
  "Kelime",
  "Kişisel",
  "Genel"
];

interface GlobalVocabularyManagerProps {
  courses: Course[];
  lessons: Lesson[];
}

export default function GlobalVocabularyManager({ courses, lessons }: GlobalVocabularyManagerProps) {
  const [vocabulary, setVocabulary] = useState<GlobalVocabulary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [isBulkAdding, setIsBulkAdding] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionMode, setExtractionMode] = useState<'document' | 'ocr'>('document');
  const [bulkText, setBulkText] = useState('');
  const [useAi, setUseAi] = useState(true);
  
  const [newWord, setNewWord] = useState({ 
    word: '', 
    translation: '', 
    category: '',
    example: '', 
    showInWorkshop: true, 
    showInTests: true,
    courseId: '',
    lessonId: '',
    notebookId: '',
    notebookName: ''
  });
  
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedModelId, setSelectedModelId] = useState('gemini-3-flash-preview');
  const [showModelSelector, setShowModelSelector] = useState(false);
  
  const [globalShowInWorkshop, setGlobalShowInWorkshop] = useState(true);
  const [globalShowInTests, setGlobalShowInTests] = useState(true);
  const [globalCourseId, setGlobalCourseId] = useState('');
  const [globalLessonId, setGlobalLessonId] = useState('');
  const [globalNotebookName, setGlobalNotebookName] = useState('');
  
  const [filterCourseId, setFilterCourseId] = useState('all');
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let q = query(collection(db, 'global_vocabulary'), limit(10000));
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      let data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GlobalVocabulary));
      data.sort((a, b) => (typeof a.order === 'number' ? a.order : 999999) - (typeof b.order === 'number' ? b.order : 999999));
      setVocabulary(data);
      setIsLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'global_vocabulary');
      setIsLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const filteredVocabulary = vocabulary.filter(v => {
    if (filterCourseId === 'all') return true;
    if (filterCourseId === 'global') return !v.courseId;
    return v.courseId === filterCourseId;
  });

  const existingNotebookNames = Array.from(new Set(vocabulary.map(v => v.notebookName).filter(Boolean))) as string[];

  const handleAdd = async () => {
    if (!newWord.word || !newWord.translation) return;

    try {
      const finalNbName = newWord.notebookName.trim() || 'Sırça Akademi Atölyesi';
      const finalNbId = finalNbName.trim().toLowerCase().replace(/[^a-z0-9]/g, '_') || 'default';

      await addDoc(collection(db, 'global_vocabulary'), {
        ...newWord,
        notebookName: finalNbName,
        notebookId: finalNbId,
        order: vocabulary.length
      });
      setNewWord({ 
        word: '', 
        translation: '',
        category: '',
        example: '', 
        showInWorkshop: true, 
        showInTests: true,
        courseId: '',
        lessonId: '',
        notebookId: '',
        notebookName: ''
      });
      setIsAdding(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'global_vocabulary');
    }
  };

  const handleUpdate = async (id: string, data: Partial<GlobalVocabulary>) => {
    try {
      await updateDoc(doc(db, 'global_vocabulary', id), data);
      if (editingId && !Object.keys(data).includes('word') && !Object.keys(data).includes('translation')) {
        // Just updating a flag, maybe don't close modal? 
        // But the current UI uses a combined single modal for edit, let's keep it consistent.
      } else {
         setEditingId(null);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `global_vocabulary/${id}`);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Bu kelimeyi silmek istediğinize emin misiniz?')) return;
    try {
      await deleteDoc(doc(db, 'global_vocabulary', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `global_vocabulary/${id}`);
    }
  };

  const [extractProgress, setExtractProgress] = useState(0);

  const cleanMarkdown = (text: string) => text.replace(/[*_#~`]/g, '').trim();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsExtracting(true);
    setExtractProgress(0);
    setBulkText('');
    
    try {
      let extractedText = '';
      const fileType = file.name.split('.').pop()?.toLowerCase();

      const ocrPrompt = `Lütfen bu görseldeki TÜM metinleri (ister bilgisayar yazısı ister okuması zor el yazısı olsun) eksiksiz olarak oku.
Özellikle el yazısıyla kenarlara, satır aralarına veya sayfa üzerine alınmış notları, karalamaları veya eklentileri atlama. 
El yazıları karmaşık veya düzensiz olsa bile olabildiğince çöz. 
Eğer bu bir kelime listesiyse (İngilizce - Türkçe vb.), kelimeleri ve karşılıklarını aslına sadık kalarak, hiçbir satırı veya kelimeyi atlamadan aktar.
Formatı bozmadan düz metin olarak ver. Birden fazla görsel varsa aralarına --- ekle.`;

      if (fileType === 'pdf') {
        const arrayBuffer = await file.arrayBuffer();
        const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
        const pdf = await loadingTask.promise;
        const totalPages = pdf.numPages;

        if (extractionMode === 'document') {
          // Standard text extraction (Fast & Cheap)
          let fullText = '';
          for (let i = 1; i <= totalPages; i++) {
            setExtractProgress(Math.round((i / totalPages) * 100));
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            
            let lastY, text = '';
            for (let item of (textContent.items as any[])) {
              if (lastY !== undefined && lastY !== item.transform[5]) {
                text += '\n';
              }
              text += item.str;
              lastY = item.transform[5];
            }
            fullText += text + '\n';
          }
          extractedText = fullText;
        } else {
          // Expensive Visual OCR flow
          const chunkSize = 3;
          for (let i = 1; i <= totalPages; i += chunkSize) {
            const chunkImages: string[] = [];
            const endPage = Math.min(i + chunkSize - 1, totalPages);
            
            setExtractProgress(Math.round(((i-1) / totalPages) * 100));

            for (let p = i; p <= endPage; p++) {
              const page = await pdf.getPage(p);
              const viewport = page.getViewport({ scale: 2.0 }); 
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              canvas.height = viewport.height;
              canvas.width = viewport.width;

              await page.render({ canvasContext: context!, viewport }).promise;
              chunkImages.push(canvas.toDataURL('image/jpeg', 0.6));
            }

            if (chunkImages.length > 0) {
              let success = false;
              let retries = 3;
              
              while (!success && retries > 0) {
                try {
                  setIsTranslating(true);
                  const chunkResult = await extractTextFromImages(chunkImages, selectedModelId, ocrPrompt);
                  
                  if (useAi) {
                    const refinementPrompt = `Aşağıdaki görsel analizinden elde edilen metinden TÜM İngilizce-Türkçe kelime çiftlerini ayıkla.
                    CRITIKAL UYARI: Sadece gerçek İngilizce kelimeleri/terimleri çıkart. "Aşağıdaki kelimeler listelenmiştir", "İşte metniniz" gibi giriş cümlelerini, Türkçe açıklamaları, başlıkları ve sohbet benzeri cümleleri KESİNLİKLE YOK SAY!. SADECE öğrenilecek İngilizce kelime/ifade çiftlerini listele!
                    
                    Önemli: Çıktıda ASLA yıldız (**), alt çizgi (_) veya Markdown formatı kullanma.
                    Format: 'İngilizce Kelime (Kategori) - Türkçe Anlamı - Örnek Cümle'
                    
                    Metin:
                    ${chunkResult}`;
                    
                    try {
                      const refinedChunk = await callGeminiDirect([{ parts: [{ text: refinementPrompt }] }], "", selectedModelId);
                      if (refinedChunk) {
                        setBulkText(prev => prev + (prev ? '\n' : '') + refinedChunk);
                      } else {
                        setBulkText(prev => prev + (prev ? '\n' : '') + chunkResult);
                      }
                    } catch (refineError) {
                      console.error("Refinement failed for chunk, using raw OCR:", refineError);
                      setBulkText(prev => prev + (prev ? '\n' : '') + chunkResult);
                    }
                  } else {
                    setBulkText(prev => prev + (prev ? '\n' : '') + chunkResult);
                  }
                  success = true;
                } catch (err: any) {
                  if (err.message) {
                    const errLower = err.message.toLowerCase();
                    if (errLower.includes("kota doldu") || errLower.includes("exceeded your current quota")) {
                      alert("GÜNLÜK KOTA DOLDU: Ücretsiz günlük istek limiti tükendi.");
                      break;
                    }
                    if (errLower.includes("rate limit") || errLower.includes("429") || errLower.includes("resource_exhausted") || errLower.includes("kota")) {
                      retries--;
                      console.warn(`Hız limiti (Rate limit) aşıldı, 20 saniye bekleniyor... (Kalan deneme: ${retries})`);
                      await new Promise(r => setTimeout(r, 20000));
                      continue;
                    }
                  }
                  console.error(`Chunk ${i} processing failed:`, err);
                  alert(`Sayfa ${i} işlenirken hata: ${err.message}`);
                  break; // break retry loop for non rate-limit errors
                } finally {
                  setIsTranslating(false);
                }
              }
              
              if (!success && retries === 0) {
                alert(`Sayfa ${i} işlenirken hata: Hız limitine ulaşıldı ve tüm yeniden denemeler başarısız oldu. İşlem yarıda kesildi.`);
                setExtractProgress(100);
                return; // Stop processing further pages
              }
              
              if (i + chunkSize <= totalPages) {
                await new Promise(r => setTimeout(r, 4000)); // 4 sec delay for rate limits
              }
            }
          }
          setExtractProgress(100);
          return; 
        }
      } else if (fileType === 'docx') {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        extractedText = result.value;
      } else if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(fileType || '')) {
        const base64 = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target?.result as string);
          reader.readAsDataURL(file);
        });
        extractedText = await extractTextFromImages([base64], selectedModelId, ocrPrompt);
      } else {
        extractedText = await file.text();
      }

      if (!extractedText.trim()) {
        alert("Uyarı: Bu dosyadan metin okunamadı. PDF taranmış bir görsele veya resim tabanlı sayfalara sahipse lütfen 'Görselden Oku (OCR)' seçeneğini kullanın.");
        return;
      }

      if (useAi && extractedText.trim()) {
        setIsTranslating(true);
        try {
          const lines = extractedText.split('\n');
          const chunkSize = 250; // Lines per chunk for fast extraction
          const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
          
          for (let i = 0; i < lines.length; i += chunkSize) {
            const chunkLines = lines.slice(i, i + chunkSize).join('\n');
            if (!chunkLines.trim()) continue;

            const contents = [{
              parts: [{
                text: `Aşağıdaki metinden TÜM İngilizce kelimeleri ve anlamlarını ayıkla.
                CRITIKAL UYARI: Sadece gerçek İngilizce kelimeleri/terimleri çıkart. "Aşağıdaki kelimeler listelenmiştir", "İşte metniniz" gibi giriş cümlelerini, Türkçe açıklamaları, başlıkları ve sohbet benzeri cümleleri KESİNLİKLE YOK SAY!. SADECE öğrenilecek İngilizce kelime/ifade çiftlerini listele!
                Her kelimenin kategorisini (fiil, sıfat, zarf, isim vb.) de belirle.
                Her kelime için basit ve kısa bir İngilizce örnek cümle oluştur.
                Önemli: Çıktıda ASLA yıldız (**), alt çizgi (_) veya Markdown formatı kullanma.
                Format: 'İngilizce Kelime (Kategori) - Türkçe Anlamı - Örnek Cümle'
                
                Metin:
                ${chunkLines}`
              }]
            }];
            
            let success = false;
            let retries = 3;
            while (!success && retries > 0) {
              try {
                const refined = await callGeminiDirect(contents, "", selectedModelId);
                if (refined) {
                  setBulkText(prev => prev + (prev ? '\n' : '') + refined);
                } else {
                  setBulkText(prev => prev + (prev ? '\n' : '') + chunkLines); // Fallback to raw if empty AI result
                }
                success = true;
              } catch (apiError: any) {
                if (apiError.message) {
                  const errLower = apiError.message.toLowerCase();
                  if (errLower.includes("kota doldu") || errLower.includes("exceeded your current quota")) {
                    alert("GÜNLÜK KOTA DOLDU: Ücretsiz günlük istek limiti tükendi.");
                    break;
                  }
                  if (errLower.includes("rate limit") || errLower.includes("429") || errLower.includes("resource_exhausted") || errLower.includes("kota")) {
                    retries--;
                    console.warn(`Hız limiti aşıldı, 20s bekleniyor... (${retries} deneme kaldı)`);
                    await delay(20000);
                    continue;
                  }
                }
                throw apiError; 
              }
            }

            if (!success) {
               throw new Error("Sürekli rate limit hatası alındı. İşlem yarıda kesildi.");
            }
            
            if (i + chunkSize < lines.length) {
              await delay(4000); // Rate limit delay
            }
          }
        } catch (aiError: any) {
          console.error("AI extraction error", aiError);
          alert(`Yapay Zeka Okuma Hatası: İşlem yarıda kesildi. Kalan kısımlar işlenmemiş formatta eklenecek. (${aiError.message})`);
          setBulkText(prev => prev + (prev ? '\n\n--- HATA SONRASI HAM METİN ---\n\n' : '') + extractedText);
        } finally {
          setIsTranslating(false);
        }
      } else {
        setBulkText(prev => prev + (prev ? '\n' : '') + extractedText);
      }
    } catch (error) {
      console.error("File processing error:", error);
      alert("Dosya işlenirken bir hata oluştu.");
    } finally {
      setIsExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleBulkUpload = async () => {
    if (!bulkText) return;

    setIsTranslating(true);
    try {
      const parseContent = (text: string) => {
        const items: { word: string; translation: string; example?: string; category?: string }[] = [];
        const lines = text.split('\n');
        lines.forEach(line => {
          const cleanLine = cleanMarkdown(line);
          const parts = cleanLine.split(/[-–—:]/);
          if (parts.length >= 2) {
            let wordPart = parts[0].trim();
            let translation = parts[1].trim();
            let example = "";
            let category = "";

            // Try to extract category from word e.g. "Word (category)"
            const categoryMatch = wordPart.match(/\(([^)]+)\)/);
            if (categoryMatch) {
              category = categoryMatch[1].trim();
              wordPart = wordPart.replace(categoryMatch[0], '').trim();
            }

            const descMatch = translation.match(/\(([^)]+)\)/);
            if (descMatch) {
              example = descMatch[1].trim();
              translation = translation.replace(descMatch[0], '').trim();
            }
            if (wordPart && translation) {
              items.push({ 
                word: cleanMarkdown(wordPart), 
                translation: cleanMarkdown(translation), 
                example: cleanMarkdown(example),
                category: cleanMarkdown(category)
              });
            }
          } else if (cleanLine.trim()) {
            // Do not add random text blocks as words.
            // Items MUST have a separator to be considered a flashcard entry in manual mode.
          }
        });
        return items;
      };

      let finalItems: { word: string; translation: string; example?: string; category?: string }[] = [];

      if (useAi) {
        try {
          const lines = bulkText.split('\n');
          const chunkSize = 250; // Process 250 lines at a time to prevent token limits but stay under RPM limits
          const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
          
          for (let i = 0; i < lines.length; i += chunkSize) {
            const chunkLines = lines.slice(i, i + chunkSize).join('\n');
            if (!chunkLines.trim()) continue;

            const contents = [{
              parts: [{
                text: `Create English-Turkish flashcards from the following content. 
                Find English vocabulary words and their Turkish meanings.
                Identify the word category (verb, adjective, adverb, noun, etc.).
                Each item should have a word, translation, category, and a VERY simple, short example sentence in English.
                Return ONLY a JSON array of objects. Do NOT use markdown formatting (stars, bold, etc.) in fields.
                CRITICAL INSTRUCTION: IGNORE all headers, titles, instructions, numbers, and conversational text (e.g., "Here are the words", "Metin içerisinde yer alan tüm kelimeler"). Extract ONLY actual English vocabulary items that are meant to be learned. Do not extract full Turkish instruction sentences as vocabulary words.
                
                Content:
                ${chunkLines}`
              }]
            }];

            const generationConfig = {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: { type: Type.STRING },
                    translation: { type: Type.STRING },
                    category: { type: Type.STRING },
                    example: { type: Type.STRING }
                  },
                  required: ["word", "translation", "category", "example"]
                }
              }
            };

            let success = false;
            let retries = 3;
            while (!success && retries > 0) {
              try {
                const text = await callGeminiDirect(contents, "", selectedModelId, generationConfig);
                if (text) {
                  try {
                    const parsedChunk = JSON.parse(text);
                    finalItems = [...finalItems, ...parsedChunk];
                    success = true;
                  } catch (e) {
                    console.error("Failed to parse chunk", e);
                    success = true; // Mark as success to skip infinite retry, just a bad parse
                  }
                } else {
                  success = true; // empty text
                }
              } catch (apiError: any) {
                if (apiError.message) {
                  const errLower = apiError.message.toLowerCase();
                  if (errLower.includes("kota doldu") || errLower.includes("exceeded your current quota")) {
                    alert("GÜNLÜK KOTA DOLDU: Ücretsiz günlük istek limiti tükendi.");
                    break;
                  }
                  if (errLower.includes("rate limit") || errLower.includes("429") || errLower.includes("resource_exhausted") || errLower.includes("kota")) {
                    retries--;
                    console.warn(`Hız limiti aşıldı, 20s bekleniyor... (${retries} deneme kaldı)`);
                    await delay(20000);
                    continue;
                  }
                }
                throw apiError;
              }
            }
            
            if (!success) {
               throw new Error("Sürekli rate limit hatası alındı. İşlem yarıda kesildi.");
            }
            
            if (i + chunkSize < lines.length) {
              await delay(4000); // 4 second delay to avoid rate limiting
            }
          }
        } catch (aiError: any) {
          console.error("AI bulk upload error", aiError);
          alert(`Yapay Zeka Analiz Hatası: İşlem yarıda kesildi. (${aiError.message})`);
          setIsTranslating(false);
          return; // DONT proceed to save partial data!
        }
      } else {
        finalItems = parseContent(bulkText);
      }

      const batchLimit = 450;
      for (let i = 0; i < finalItems.length; i += batchLimit) {
        if (isQuotaExceeded) break;
        const batch = writeBatch(db);
        const chunk = finalItems.slice(i, i + batchLimit);
        chunk.forEach((item, index) => {
          const newDocRef = doc(collection(db, 'global_vocabulary'));
          const finalNbName = globalNotebookName.trim() || 'Sırça Akademi Atölyesi';
          const finalNbId = finalNbName.trim().toLowerCase().replace(/[^a-z0-9]/g, '_') || 'default';
          batch.set(newDocRef, {
            ...item,
            word: cleanMarkdown(item.word),
            translation: cleanMarkdown(item.translation),
            example: cleanMarkdown(item.example || ''),
            category: cleanMarkdown(item.category || ''),
            showInWorkshop: globalShowInWorkshop,
            showInTests: globalShowInTests,
            courseId: globalCourseId || null,
            lessonId: globalLessonId || null,
            notebookName: finalNbName,
            notebookId: finalNbId,
            order: vocabulary.length + i + index
          });
        });
        await batch.commit();
      }

      setBulkText('');
      setGlobalNotebookName('');
      setIsBulkAdding(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'global_vocabulary');
    } finally {
      setIsTranslating(false);
    }
  };

  const moveItem = async (index: number, direction: 'up' | 'down') => {
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= vocabulary.length) return;

    const batch = writeBatch(db);
    batch.update(doc(db, 'global_vocabulary', vocabulary[index].id), { order: newIndex });
    batch.update(doc(db, 'global_vocabulary', vocabulary[newIndex].id), { order: index });
    await batch.commit();
  };

  const handleAutoEnrich = async () => {
    if (vocabulary.length === 0) return;
    if (!confirm(`${filteredVocabulary.length} kelimeyi AI ile düzenlemek ve zenginleştirmek istiyor musunuz? (Markdown temizlenecek, kategoriler ve örnek cümleler eklenecek)`)) return;

    setIsTranslating(true);
    let successCount = 0;
    try {
      const batchLimit = 10; // Process in small groups to avoid context limits
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      
      for (let i = 0; i < filteredVocabulary.length; i += batchLimit) {
        const chunk = filteredVocabulary.slice(i, i + batchLimit);
        
        const contents = [{
          parts: [{
            text: `Aşağıdaki İngilizce-Türkçe kelime listesini analiz et. 
            Her kelime için:
            1. Markdown formatını (** gibi) temizle.
            2. Kelime kategorisini (fiil, sıfat, zarf vb.) ekle.
            3. Henüz yoksa veya çok kısaysa anlamlı bir İngilizce örnek cümle üret.
            
            Return ONLY a JSON array of objects with fields: id, word, category, translation, example. Do not wrap in markdown tags like \`\`\`json.
            The 'id' MUST strictly match the provided ID for that word.
            
            Kelime Listesi:
            ${chunk.map(v => `ID: ${v.id} | ${v.word} - ${v.translation}`).join('\n')}`
          }]
        }];

        const generationConfig = {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                word: { type: Type.STRING },
                category: { type: Type.STRING },
                translation: { type: Type.STRING },
                example: { type: Type.STRING }
              },
              required: ["id", "word", "category", "translation", "example"]
            }
          }
        };

        const response = await callGeminiDirect(contents, "", selectedModelId, generationConfig);
        if (response) {
          try {
            const enrichedData: any[] = JSON.parse(response);
            const batch = writeBatch(db);
            enrichedData.forEach(item => {
              if (!item.id) return;
              const vRef = doc(db, 'global_vocabulary', item.id);
              batch.update(vRef, {
                word: cleanMarkdown(item.word || ""),
                category: cleanMarkdown(item.category || ""),
                translation: cleanMarkdown(item.translation || ""),
                example: cleanMarkdown(item.example || "")
              });
            });
            await batch.commit();
            successCount += enrichedData.length;
          } catch (parseError: any) {
            console.error("Batch processing error:", parseError);
            throw new Error(`Veri işleme hatası: ${chunk.length} kelimelik grupta hata oluştu. (${parseError.message})`);
          }
        }
        
        if (i + batchLimit < filteredVocabulary.length) {
          await delay(3000); // Wait 3 seconds to avoid rate limiting
        }
      }
      alert(`${successCount} kelime başarıyla güncellendi ve düzenlendi.`);
    } catch (error: any) {
      console.error("Auto enrich error:", error);
      alert("Düzenleme sırasında bir hata oluştu:\n" + (error?.message || String(error)));
    } finally {
      setIsTranslating(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="bg-white rounded-[3rem] p-8 border border-neutral-100 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
          <div className="flex items-center space-x-4">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-600">
              <Globe className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase">Küresel Kelimeler</h2>
              <div className="flex items-center space-x-3 mt-1">
                <p className="text-neutral-500 text-[10px] font-bold uppercase tracking-widest">
                  {vocabulary.length} Kelime
                </p>
                <div className="h-3 w-px bg-neutral-200" />
                <select 
                  value={filterCourseId}
                  onChange={(e) => setFilterCourseId(e.target.value)}
                  className="bg-transparent border-none p-0 text-[10px] font-black uppercase tracking-widest text-indigo-600 outline-none cursor-pointer"
                >
                  <option value="all">Filtrele: Tümü</option>
                  <option value="global">Sadece Küresel</option>
                  {courses.map(c => (
                    <option key={c.id} value={c.id}>Ders: {c.title}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button 
              onClick={handleAutoEnrich}
              disabled={isTranslating || filteredVocabulary.length === 0}
              className="flex-1 sm:flex-none flex items-center justify-center space-x-2 bg-emerald-50 text-emerald-700 px-4 md:px-6 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-emerald-100 transition-all border border-emerald-100 disabled:opacity-50"
            >
              {isTranslating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>AI Düzenle</span>
            </button>
            <button 
              onClick={() => setIsBulkAdding(true)}
              className="flex-1 sm:flex-none flex items-center justify-center space-x-2 bg-neutral-100 text-neutral-900 px-4 md:px-6 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-200 transition-all"
            >
              <Upload className="w-4 h-4" />
              <span>Toplu Yükle</span>
            </button>
            <button 
              onClick={() => setIsAdding(true)}
              className="flex-1 sm:flex-none flex items-center justify-center space-x-2 bg-indigo-600 text-white px-4 md:px-6 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-600/20"
            >
              <Plus className="w-4 h-4" />
              <span>Yeni Kelime</span>
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-8 h-8 animate-spin text-neutral-300" />
          </div>
        ) : filteredVocabulary.length === 0 ? (
          <div className="py-24 text-center bg-neutral-50 rounded-[2.5rem] border border-dashed border-neutral-200">
            <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Bu filtreye uygun kelime eklenmemiş.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredVocabulary.map((item, index) => (
              <motion.div 
                layout
                key={item.id}
                className="group bg-neutral-50 rounded-3xl p-6 border border-neutral-100 hover:border-neutral-200 transition-all relative overflow-hidden"
              >
                <div className="flex justify-between items-start mb-4">
                  <div className="flex space-x-1">
                    <button onClick={() => moveItem(index, 'up')} className="p-1 hover:bg-white rounded-lg text-neutral-400 hover:text-neutral-900 transition-all">
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button onClick={() => moveItem(index, 'down')} className="p-1 hover:bg-white rounded-lg text-neutral-400 hover:text-neutral-900 transition-all">
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="flex space-x-2 opacity-0 group-hover:opacity-100 transition-all">
                    <button onClick={() => setEditingId(item.id)} className="p-2 bg-white rounded-xl text-neutral-400 hover:text-blue-600 shadow-sm">
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button onClick={() => handleDelete(item.id)} className="p-2 bg-white rounded-xl text-neutral-400 hover:text-red-600 shadow-sm">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="text-xl font-black tracking-tighter text-neutral-900 uppercase">
                      {cleanMarkdown(item.word)}
                    </div>
                    {item.category && (
                      <span className="px-2 py-0.5 bg-neutral-100 text-neutral-500 rounded-lg font-black text-[8px] uppercase tracking-widest">
                        {cleanMarkdown(item.category)}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-neutral-500 uppercase tracking-wide">
                    {cleanMarkdown(item.translation)}
                  </div>

                  {item.example && (
                    <div className="mt-3 p-3 bg-neutral-50 rounded-xl border-l-4 border-indigo-200">
                      <p className="text-[11px] font-medium text-neutral-600 leading-relaxed italic">
                        "{cleanMarkdown(item.example)}"
                      </p>
                    </div>
                  )}
                  
                  <div className="flex flex-wrap gap-2 mt-4">
                    {item.showInWorkshop && (
                      <span className="px-2 py-1 bg-indigo-50 border border-indigo-100 text-indigo-600 rounded-lg font-black text-[8px] uppercase tracking-widest">Atölye</span>
                    )}
                    {item.showInTests && (
                      <span className="px-2 py-1 bg-amber-50 border border-amber-100 text-amber-600 rounded-lg font-black text-[8px] uppercase tracking-widest">Soru Arası</span>
                    )}
                    {item.notebookName && (
                      <span className="px-2 py-1 bg-sky-50 border border-sky-100 text-sky-600 rounded-lg font-black text-[8px] uppercase tracking-widest line-clamp-1">Defter: {item.notebookName}</span>
                    )}
                    {item.courseId && (
                      <span className="px-2 py-1 bg-emerald-50 border border-emerald-100 text-emerald-600 rounded-lg font-black text-[8px] uppercase tracking-widest line-clamp-1">
                        Ders: {courses.find(c => c.id === item.courseId)?.title}
                      </span>
                    )}
                    {(!item.showInWorkshop && !item.showInTests) && (
                      <span className="px-2 py-1 bg-neutral-200 text-neutral-500 rounded-lg font-black text-[8px] uppercase tracking-widest">Gizli</span>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      <AnimatePresence>
        {(isAdding || editingId) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/40 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[3rem] w-full max-w-lg p-10 shadow-2xl border border-neutral-100 h-[90vh] overflow-y-auto custom-scrollbar">
              <h3 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase mb-8">
                {editingId ? 'Kelimeyi Düzenle' : 'Küresel Kelime Ekle'}
              </h3>
              <div className="space-y-6">
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Kelime (İngilizce)</label>
                  <input type="text"
                    value={(editingId ? vocabulary.find(v => v.id === editingId)?.word : newWord.word) || ""}
                    onChange={(e) => editingId ? handleUpdate(editingId, { word: e.target.value }) : setNewWord({ ...newWord, word: e.target.value })}
                    className="w-full px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
                    placeholder="E.g. Resilience"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Kategori (Fiil, Sıfat vb.)</label>
                  <div className="flex gap-2">
                    <input type="text"
                      value={(editingId ? vocabulary.find(v => v.id === editingId)?.category : newWord.category) || ""}
                      onChange={(e) => editingId ? handleUpdate(editingId, { category: e.target.value }) : setNewWord({ ...newWord, category: e.target.value })}
                      className="flex-1 px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
                      placeholder="E.g. Verb, Adjective..."
                    />
                    <select
                      onChange={(e) => {
                        const val = e.target.value;
                        if (editingId) {
                          handleUpdate(editingId, { category: val });
                        } else {
                          setNewWord({ ...newWord, category: val });
                        }
                      }}
                      className="px-4 py-2 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold text-xs"
                      value=""
                    >
                      <option value="" disabled>Seç...</option>
                      {STANDARD_CATEGORIES.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Çalışma Defteri (Opsiyonel - ör: "Sırça Akademi Atölyesi", "Metin Okuma")</label>
                  <div className="flex gap-2">
                    <input type="text"
                      value={(editingId ? vocabulary.find(v => v.id === editingId)?.notebookName : newWord.notebookName) || ""}
                      onChange={(e) => {
                        const name = e.target.value;
                        const id = name.trim().toLowerCase().replace(/[^a-z0-9]/g, '_') || 'default';
                        if (editingId) {
                          handleUpdate(editingId, { notebookName: name, notebookId: id });
                        } else {
                          setNewWord({ ...newWord, notebookName: name, notebookId: id });
                        }
                      }}
                      className="flex-1 px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
                      placeholder="Defter Adı Girin"
                    />
                    {existingNotebookNames.length > 0 && (
                      <select
                        onChange={(e) => {
                          const name = e.target.value;
                          const id = name.trim().toLowerCase().replace(/[^a-z0-9]/g, '_') || 'default';
                          if (editingId) {
                            handleUpdate(editingId, { notebookName: name, notebookId: id });
                          } else {
                            setNewWord({ ...newWord, notebookName: name, notebookId: id });
                          }
                        }}
                        className="px-4 py-2 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold text-xs"
                        value=""
                      >
                        <option value="" disabled>Mevcut Seç...</option>
                        {existingNotebookNames.map(name => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Anlamı (Türkçe)</label>
                  <input type="text"
                    value={(editingId ? vocabulary.find(v => v.id === editingId)?.translation : newWord.translation) || ""}
                    onChange={(e) => editingId ? handleUpdate(editingId, { translation: e.target.value }) : setNewWord({ ...newWord, translation: e.target.value })}
                    className="w-full px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold"
                    placeholder="E.g. Direnç"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Örnek Cümle (Opsiyonel)</label>
                  <textarea value={(editingId ? vocabulary.find(v => v.id === editingId)?.example : newWord.example) || ""}
                    onChange={(e) => editingId ? handleUpdate(editingId, { example: e.target.value }) : setNewWord({ ...newWord, example: e.target.value })}
                    className="w-full px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-bold h-24 resize-none"
                    placeholder="Provide a context sentence..."
                  />
                </div>

                <div className="p-6 bg-neutral-50 rounded-3xl border border-neutral-100 space-y-4">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Kapsam Filtresi</p>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest mb-1 ml-1">Ders Seçimi (Opsiyonel)</label>
                      <select 
                        value={editingId ? (vocabulary.find(v => v.id === editingId)?.courseId || "") : newWord.courseId}
                        onChange={(e) => editingId ? handleUpdate(editingId, { courseId: e.target.value, lessonId: '' }) : setNewWord({ ...newWord, courseId: e.target.value, lessonId: '' })}
                        className="w-full px-4 py-2 bg-white border border-neutral-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                      >
                        <option value="">Küresel (Tüm Dersler)</option>
                        {courses.map(c => (
                          <option key={c.id} value={c.id}>{c.title}</option>
                        ))}
                      </select>
                    </div>

                    {(editingId ? (vocabulary.find(v => v.id === editingId)?.courseId) : newWord.courseId) && (
                      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
                        <label className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest mb-1 ml-1">Konu Seçimi (Opsiyonel)</label>
                        <select 
                          value={editingId ? (vocabulary.find(v => v.id === editingId)?.lessonId || "") : newWord.lessonId}
                          onChange={(e) => editingId ? handleUpdate(editingId, { lessonId: e.target.value }) : setNewWord({ ...newWord, lessonId: e.target.value })}
                          className="w-full px-4 py-2 bg-white border border-neutral-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                        >
                          <option value="">Dersteki Tüm Konular</option>
                          {lessons.filter(l => l.courseId === (editingId ? vocabulary.find(v => v.id === editingId)?.courseId : newWord.courseId)).map(l => (
                            <option key={l.id} value={l.id}>{l.title}</option>
                          ))}
                        </select>
                      </motion.div>
                    )}
                  </div>
                </div>

                <div className="p-6 bg-neutral-50 rounded-3xl border border-neutral-100 space-y-4">
                  <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Görünürlük Seçenekleri</p>
                  
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <BookOpen className="w-4 h-4 text-indigo-500" />
                      <span className="text-xs font-bold text-neutral-700">Kelime Atölyesi'nde Göster</span>
                    </div>
                    <button 
                      onClick={() => {
                        const current = editingId ? (vocabulary.find(v => v.id === editingId)?.showInWorkshop ?? true) : newWord.showInWorkshop;
                        editingId ? handleUpdate(editingId, { showInWorkshop: !current }) : setNewWord({ ...newWord, showInWorkshop: !current });
                      }}
                      className={`w-12 h-6 rounded-full transition-all relative ${
                        (editingId ? (vocabulary.find(v => v.id === editingId)?.showInWorkshop ?? true) : newWord.showInWorkshop) 
                        ? 'bg-indigo-600' : 'bg-neutral-200'
                      }`}
                    >
                      <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${
                        (editingId ? (vocabulary.find(v => v.id === editingId)?.showInWorkshop ?? true) : newWord.showInWorkshop)
                        ? 'left-7' : 'left-1'
                      }`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <FileText className="w-4 h-4 text-amber-500" />
                      <span className="text-xs font-bold text-neutral-700">Soru Arası / Takviye</span>
                    </div>
                    <button 
                      onClick={() => {
                        const current = editingId ? (vocabulary.find(v => v.id === editingId)?.showInTests ?? true) : newWord.showInTests;
                        editingId ? handleUpdate(editingId, { showInTests: !current }) : setNewWord({ ...newWord, showInTests: !current });
                      }}
                      className={`w-12 h-6 rounded-full transition-all relative ${
                        (editingId ? (vocabulary.find(v => v.id === editingId)?.showInTests ?? true) : newWord.showInTests) 
                        ? 'bg-amber-600' : 'bg-neutral-200'
                      }`}
                    >
                      <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${
                        (editingId ? (vocabulary.find(v => v.id === editingId)?.showInTests ?? true) : newWord.showInTests)
                        ? 'left-7' : 'left-1'
                      }`} />
                    </button>
                  </div>
                </div>

                <div className="flex space-x-4 pt-4">
                  <button onClick={() => { setIsAdding(false); setEditingId(null); }} className="flex-1 px-6 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest text-neutral-500 hover:bg-neutral-50 transition-all">İptal</button>
                  <button onClick={editingId ? () => setEditingId(null) : handleAdd} className="flex-1 bg-indigo-600 text-white px-6 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-600/20">
                    {editingId ? 'Tamam' : 'Ekle'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {isBulkAdding && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-white">
            <motion.div initial={{ opacity: 0, y: 50 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 50 }}
              className="w-full h-full flex flex-col p-6 md:p-12 overflow-y-auto custom-scrollbar">
              
              <div className="flex items-center justify-between mb-8">
                <div>
                  <h3 className="text-4xl font-black tracking-tighter text-neutral-900 uppercase">Toplu Kelime İşleme</h3>
                  <p className="text-neutral-500 font-bold uppercase tracking-widest text-xs mt-2">Yapay Zeka Destekli Kaynak Analizi</p>
                </div>
                <button onClick={() => setIsBulkAdding(false)} className="w-12 h-12 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-400 hover:bg-neutral-200 transition-all">
                  <XCircle className="w-6 h-6" />
                </button>
              </div>

              <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-12">
                {/* Sol Panel: Kontroller */}
                <div className="lg:col-span-4 space-y-8">
                  {/* Model Seçici */}
                  <div className="space-y-3 relative z-[80]">
                    <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Yapay Zeka Modeli</label>
                    <button 
                      onClick={() => setShowModelSelector(!showModelSelector)}
                      className="w-full flex items-center justify-between px-5 py-3 bg-neutral-50 border border-neutral-100 rounded-2xl hover:border-indigo-200 transition-all font-sans"
                    >
                      <div className="flex items-center space-x-3 text-left">
                        <Sparkles className="w-4 h-4 text-indigo-600" />
                        <div>
                          <p className="text-xs font-black text-neutral-900 uppercase tracking-tighter">
                            {UPLOADER_MODELS.find(m => m.id === selectedModelId)?.name}
                          </p>
                          <p className="text-[8px] font-bold text-neutral-400 uppercase leading-none">
                            {UPLOADER_MODELS.find(m => m.id === selectedModelId)?.desc}
                          </p>
                        </div>
                      </div>
                      <ChevronDown className={`w-4 h-4 text-neutral-400 transition-all ${showModelSelector ? 'rotate-180' : ''}`} />
                    </button>
                    
                    <AnimatePresence>
                      {showModelSelector && (
                        <>
                          <div className="fixed inset-0 z-[60]" onClick={() => setShowModelSelector(false)} />
                          <motion.div 
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 10 }}
                            className="absolute top-full left-0 w-full mt-2 bg-white rounded-2xl shadow-xl border border-neutral-100 overflow-hidden z-[70]"
                          >
                            {UPLOADER_MODELS.map(model => (
                              <button
                                key={model.id}
                                onClick={() => { setSelectedModelId(model.id); setShowModelSelector(false); }}
                                className={`w-full p-4 flex items-center space-x-3 hover:bg-neutral-50 transition-all text-left border-b border-neutral-50 last:border-0 ${selectedModelId === model.id ? 'bg-indigo-50/50' : ''}`}
                              >
                                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${selectedModelId === model.id ? 'bg-indigo-100 text-indigo-600' : 'bg-neutral-100 text-neutral-400'}`}>
                                  <Sparkles className="w-4 h-4" />
                                </div>
                                <div>
                                  <p className="text-xs font-black text-neutral-900 uppercase">{model.name}</p>
                                  <p className="text-[8px] font-bold text-neutral-400 uppercase">{model.desc}</p>
                                </div>
                              </button>
                            ))}
                          </motion.div>
                        </>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Dosya Yükleme Butonları */}
                  <div className="grid grid-cols-2 gap-3">
                    <button 
                      onClick={() => {
                        setExtractionMode('document');
                        if (fileInputRef.current) {
                          fileInputRef.current.accept = "application/pdf,.docx";
                          fileInputRef.current.click();
                        }
                      }}
                      className="flex flex-col items-center justify-center p-4 bg-indigo-50 border border-indigo-100 rounded-3xl group hover:bg-indigo-100 transition-all"
                    >
                      <div className="w-10 h-10 rounded-2xl bg-white flex items-center justify-center text-indigo-600 mb-3 shadow-sm group-hover:scale-110 transition-all">
                        <FileUp className="w-5 h-5" />
                      </div>
                      <span className="text-[8px] font-bold uppercase tracking-widest text-indigo-600">Hızlı Doküman</span>
                    </button>

                    <button 
                      onClick={() => {
                        setExtractionMode('ocr');
                        if (fileInputRef.current) {
                          fileInputRef.current.accept = "image/*,application/pdf";
                          fileInputRef.current.click();
                        }
                      }}
                      className="flex flex-col items-center justify-center p-4 bg-amber-50 border border-amber-100 rounded-3xl group hover:bg-amber-100 transition-all"
                    >
                      <div className="w-10 h-10 rounded-2xl bg-white flex items-center justify-center text-amber-600 mb-3 shadow-sm group-hover:scale-110 transition-all">
                        <Camera className="w-5 h-5" />
                      </div>
                      <span className="text-[8px] font-bold uppercase tracking-widest text-amber-600">Görsel / OCR</span>
                    </button>
                  </div>
                  
                  <div className="px-4 py-2 bg-neutral-50 rounded-xl border border-neutral-100">
                    <p className="text-[8px] font-bold text-neutral-400 uppercase tracking-widest leading-relaxed">
                      {extractionMode === 'document' 
                        ? 'Hızlı Doküman: Metin tabanlı PDF ve belgeler için idealdir. Daha az kota harcar.' 
                        : 'Görsel OCR: Taranmış belgeler veya kompleks dizilimli sayfalar için idealdir.'}
                    </p>
                  </div>

                  {/* Toplu Görünürlük Ayarları */}
                  <div className="p-6 bg-neutral-50 rounded-[2.5rem] border border-neutral-100 space-y-4 shadow-sm">
                    <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Yükleme Kapsamı</p>
                    
                    <div className="grid grid-cols-1 gap-2 mb-4">
                       <select 
                        value={globalCourseId}
                        onChange={(e) => { setGlobalCourseId(e.target.value); setGlobalLessonId(''); }}
                        className="w-full px-4 py-2 bg-white border border-neutral-200 rounded-xl text-[10px] font-black uppercase focus:ring-2 focus:ring-indigo-500 outline-none"
                      >
                        <option value="">TÜM DERSLER (KÜRESEL)</option>
                        {courses.map(c => (
                          <option key={c.id} value={c.id}>{c.title}</option>
                        ))}
                      </select>

                      {globalCourseId && (
                        <select 
                          value={globalLessonId}
                          onChange={(e) => setGlobalLessonId(e.target.value)}
                          className="w-full px-4 py-2 bg-white border border-neutral-200 rounded-xl text-[10px] font-black uppercase focus:ring-2 focus:ring-indigo-500 outline-none"
                        >
                          <option value="">DERSİN TÜM KONULARI</option>
                          {lessons.filter(l => l.courseId === globalCourseId).map(l => (
                            <option key={l.id} value={l.id}>{l.title}</option>
                          ))}
                        </select>
                      )}

                      <div className="mt-2 space-y-1">
                        <label className="block text-[8px] font-black text-neutral-450 uppercase tracking-widest pl-1">Çalışma Defteri (Opsiyonel)</label>
                        <div className="flex gap-1">
                          <input 
                            type="text"
                            value={globalNotebookName}
                            onChange={(e) => setGlobalNotebookName(e.target.value)}
                            placeholder="Defter Adı veya Boş Bırakın"
                            className="flex-1 px-3 py-1.5 bg-white border border-neutral-200 rounded-lg text-[10px] font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                          />
                          {existingNotebookNames.length > 0 && (
                            <select
                              onChange={(e) => setGlobalNotebookName(e.target.value)}
                              className="px-2 py-1.5 bg-white border border-neutral-200 rounded-lg font-bold text-[10px] text-neutral-800"
                              value=""
                            >
                              <option value="" disabled>Mevcut Seç...</option>
                              {existingNotebookNames.map(name => (
                                <option key={name} value={name}>{name}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    </div>

                    <button 
                      onClick={() => setGlobalShowInWorkshop(!globalShowInWorkshop)}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl border transition-all ${globalShowInWorkshop ? 'bg-white border-indigo-200' : 'bg-transparent border-transparent opacity-60'}`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${globalShowInWorkshop ? 'bg-indigo-50 text-indigo-600' : 'bg-neutral-100 text-neutral-400'}`}>
                          <BookOpen className="w-4 h-4" />
                        </div>
                        <span className="text-[10px] font-black uppercase text-neutral-700">Atölye</span>
                      </div>
                      <CheckCircle className={`w-4 h-4 ${globalShowInWorkshop ? 'text-indigo-600' : 'text-neutral-200'}`} />
                    </button>

                    <button 
                      onClick={() => setGlobalShowInTests(!globalShowInTests)}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl border transition-all ${globalShowInTests ? 'bg-white border-amber-200' : 'bg-transparent border-transparent opacity-60'}`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${globalShowInTests ? 'bg-amber-50 text-amber-600' : 'bg-neutral-100 text-neutral-400'}`}>
                          <FileText className="w-4 h-4" />
                        </div>
                        <span className="text-[10px] font-black uppercase text-neutral-700">Soru Arası / Takviye</span>
                      </div>
                      <CheckCircle className={`w-4 h-4 ${globalShowInTests ? 'text-amber-600' : 'text-neutral-200'}`} />
                    </button>
                  </div>

                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    className="hidden" 
                    onChange={handleFileChange}
                  />
                </div>

                {/* Sağ Panel: Giriş */}
                <div className="lg:col-span-8 flex flex-col h-full relative">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center space-x-3">
                      <Settings2 className="w-5 h-5 text-neutral-400" />
                      <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Veri Kaynağı / Metin İçeriği</p>
                    </div>
                    <div className="flex items-center gap-2">
                       {bulkText && (
                         <>
                           <button 
                             onClick={() => setBulkText('')}
                             className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest text-red-500 hover:bg-red-50 transition-all border border-red-100"
                           >
                             Temizle
                           </button>
                           <button 
                             onClick={async () => {
                               setIsTranslating(true);
                               try {
                                 const prompt = `Aşağıdaki metni temizle ve düzenle. 
                                 Yıldızları (**), alt çizgileri (_) sil. 
                                 Formatı şu hale getir: 'İngilizce Kelime (Kategori) - Türkçe Anlamı (İngilizce Örnek Cümle)'
                                 Sadece düz metin döndür.
                                 
                                 Metin:
                                 ${bulkText}`;
                                 const cleaned = await callGeminiDirect([{ parts: [{ text: prompt }] }], "", selectedModelId);
                                 setBulkText(cleaned);
                               } catch (err: any) {
                                 console.error("Bulk edit error:", err);
                                 alert("Düzenleme başarısız oldu:\n" + (err?.message || String(err)));
                               } finally {
                                 setIsTranslating(false);
                               }
                             }}
                             disabled={isTranslating}
                             className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 hover:bg-emerald-100 transition-all border border-emerald-100 flex items-center gap-2"
                           >
                             {isTranslating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                             Metni Düzenle
                           </button>
                         </>
                       )}
                       <button onClick={() => setUseAi(!useAi)} className={`flex items-center space-x-2 px-4 py-2 rounded-xl transition-all ${useAi ? 'text-indigo-600 bg-indigo-50 border border-indigo-100' : 'text-neutral-400 bg-neutral-100'}`}>
                        <Sparkles className={`w-3 h-3 ${useAi ? 'animate-pulse' : ''}`} />
                        <span className="text-[10px] font-black uppercase tracking-widest">{useAi ? 'AI AKTİF' : 'MANUEL'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 relative group">
                    <textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)}
                      className="w-full h-full p-8 bg-white border-2 border-neutral-100 rounded-[2.5rem] focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 outline-none transition-all font-bold text-xl resize-none min-h-[400px] shadow-inner"
                      placeholder="Dosya yükleyin veya metni buraya yapıştırın. Çözümlenen metin burada görünecektir..."
                    />
                    
                    <AnimatePresence>
                      {(isExtracting || isTranslating) && (
                        <motion.div 
                          initial={{ opacity: 0 }} 
                          animate={{ opacity: 1 }} 
                          exit={{ opacity: 0 }}
                          className="absolute inset-0 bg-white/80 backdrop-blur-md rounded-[2.5rem] flex flex-col items-center justify-center space-y-6 z-10"
                        >
                          <div className="relative">
                            <div className="w-20 h-20 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin" />
                            <div className="absolute inset-0 flex items-center justify-center">
                              <FileUp className="w-8 h-8 text-indigo-600 animate-bounce" />
                            </div>
                          </div>
                          <div className="text-center w-full max-w-md px-10">
                            <h4 className="text-xl font-black text-neutral-900 uppercase tracking-tighter">
                              {isTranslating ? 'Yapay Zeka Analiz Ediyor' : 'Dosya Çözümleniyor'}
                            </h4>
                            <p className="text-sm font-bold text-neutral-400 uppercase tracking-widest mt-1 italic">
                              {isTranslating ? 'Kelimeler ayıklanıyor ve anlamlandırılıyor...' : `Sayfalar taranıyor: %${extractProgress}`}
                            </p>
                            
                            {/* Progress Bar */}
                            <div className="w-full h-2 bg-neutral-100 rounded-full mt-6 overflow-hidden">
                              <motion.div 
                                initial={{ width: 0 }}
                                animate={{ width: `${extractProgress}%` }}
                                className="h-full bg-indigo-600 rounded-full"
                              />
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8">
                    <button onClick={() => setIsBulkAdding(false)} className="px-8 py-5 rounded-2xl font-black text-xs uppercase tracking-widest text-neutral-500 hover:bg-neutral-50 transition-all border border-neutral-200">Vazgeç</button>
                    <button disabled={isTranslating || isExtracting || !bulkText} onClick={handleBulkUpload} className="bg-indigo-600 text-white px-8 py-5 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-600/20 disabled:opacity-50 flex items-center justify-center space-x-4">
                      {isTranslating ? <><Loader2 className="w-6 h-6 animate-spin" /><span>ZEKA ANALİZ EDİYOR...</span></> : <><CheckCircle className="w-6 h-6" /><span>KAYNAĞI SİSTEME İŞLE</span></>}
                    </button>
                  </div>
                </div>
              </div>

            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
