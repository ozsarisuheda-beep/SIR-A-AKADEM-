import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Brain, Lock, RefreshCw, X, Trash2, Plus, 
  Play, Pause, Square, SkipBack, SkipForward, 
  Headphones, FileText, Upload, Volume2, Sparkles, 
  Loader2, Music, Check, Settings, Eye, ArrowRight, HelpCircle, Mic,
  Send, Image, Bot, User, Layers
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { 
  generatePodcastScript, 
  extractTextFromImages,
  getCleanApiKey,
  PodcastDialogueTurn,
  PodcastResponse,
  generateSpeech,
  transcribeAudioWithGemini,
  generateWorkshopCardsFromText,
  callGeminiDirect
} from '../services/geminiService';
import { UPLOADER_MODELS, EXAM_TYPES, TRIAL_TYPES } from '../constants';
import { formatExamText, cleanOptionText, pcmToWavBlobUrl, prepareTextForSpeech } from '../lib/textUtils';
import { db, auth } from '../firebase';
import { collection, doc, setDoc, getDoc, deleteDoc, getDocs, query, orderBy, limit, onSnapshot } from 'firebase/firestore';

// PDF.js worker configuration
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.mjs`;

export interface WorkshopCard {
  id: string;
  title: string;
  front: string;
  back: string;
  type: 'flashcard' | 'encrypted' | 'story';
  [key: string]: any;
}

interface SavedPodcast {
  id: string;
  title: string;
  description: string;
  dialogue: PodcastDialogueTurn[];
  createdAt: string;
  speakerCount: number;
  lessonId?: string;
  courseId?: string;
}

const STORAGE_KEY = 'kendin_gelistir_cards';
const PODCAST_STORAGE_KEY = 'sirca_saved_podcasts';

import { LessonSlideshow } from './LessonSlideshow';

export const SelfImprovementWorkshop: React.FC<{ 
  onClose: () => void, 
  initialCards?: WorkshopCard[], 
  startIndex?: number,
  onDeleteCard?: (id: string) => void,
  lessonContext?: { id?: string, courseId?: string, title?: string, content?: string, vocabulary?: Array<{ word: string, meaning: string }> },
  defaultTab?: 'cards' | 'podcast' | 'chat' | 'slides',
  activePodcastToLoad?: any,
  onCardsGenerated?: (cards: WorkshopCard[]) => void,
  onTestGenerated?: (testId?: string) => void,
  uid?: string,
  isAdmin?: boolean,
  hasAiAccess?: boolean
}> = ({ onClose, initialCards, startIndex = 0, onDeleteCard, lessonContext, defaultTab = 'cards', activePodcastToLoad, onCardsGenerated, onTestGenerated, uid: propUid, isAdmin = false, hasAiAccess: propHasAiAccess }) => {
  const hasAiAccess = isAdmin || propHasAiAccess === true;
  
  // Tabs: 'cards' | 'podcast' | 'chat' | 'slides'
  const [activeTab, setActiveTab] = useState<'cards' | 'podcast' | 'chat' | 'slides'>(defaultTab as any);
  const uid = propUid || auth.currentUser?.uid;

  // --- FLASHCARD STATE ---
  const [cards, setCards] = useState<WorkshopCard[]>(() => {
    if (initialCards && initialCards.length > 0) return initialCards;
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [
        { id: '1', title: 'Öz Disiplin', front: 'Öz disiplin nedir?', back: 'Hedeflerine ulaşmak için anlık arzularını erteleyebilme yeteneğidir.', type: 'flashcard' },
        { id: '2', title: 'Zaman Yönetimi', front: 'Pomodoro Tekniği nedir?', back: '25 dakika odaklanmış çalışma ve 5 dakika moladan oluşan zaman yönetim sistemidir.', type: 'flashcard' },
        { id: '3', title: 'Kişisel Gelişim', front: 'Growth Mindset (Gelişim Zihniyeti) nedir?', back: 'Yeteneklerin çaba ile geliştirilebileceğine olan inançtır.', type: 'flashcard' }
      ];
    }
    return [];
  });
  const [currentIndex, setCurrentIndex] = useState(startIndex < (initialCards?.length || cards.length) ? startIndex : 0);
  const isReadOnly = !!initialCards && initialCards.length > 0;
  const [isFlipped, setIsFlipped] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [newType, setNewType] = useState<'flashcard' | 'encrypted' | 'story'>('flashcard');

  useEffect(() => {
    if (!isReadOnly) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
    }
  }, [cards, isReadOnly]);

  const handleNext = () => {
    setIsFlipped(false);
    setCurrentIndex((prev) => (cards.length > 0 ? (prev + 1) % cards.length : 0));
  };

  const addCard = () => {
    if (!newTitle || !newFront || !newBack || isReadOnly) return;
    const newCard: WorkshopCard = { id: Date.now().toString(), title: newTitle, front: newFront, back: newBack, type: newType };
    setCards([...cards, newCard]);
    setNewTitle("");
    setNewFront("");
    setNewBack("");
    setIsAdding(false);
  };

  const deleteCard = (id: string) => {
    if (isReadOnly && !onDeleteCard) return;
    const confirmDelete = confirm("Bu kartı kalıcı olarak silmek istediğinizden emin misiniz?");
    if (!confirmDelete) return;

    if (onDeleteCard) {
      onDeleteCard(id);
    }
    
    setCards(cards.filter(c => c.id !== id));
    if (currentIndex >= cards.length - 1) setCurrentIndex(Math.max(0, cards.length - 2));
  };


  // --- PODCAST & AUDIO NOTES STATE ---
  const [podcastText, setPodcastText] = useState("");
  const [customPodcastRules, setCustomPodcastRules] = useState("");
  const [speakerCount, setSpeakerCount] = useState<1 | 2>(2);
  const [selectedModel, setSelectedModel] = useState("gemini-3-flash-preview");
  const [isGenerating, setIsGenerating] = useState(false);
  const [parsingStatus, setParsingStatus] = useState<string | null>(null);
  const [savedPodcasts, setSavedPodcasts] = useState<SavedPodcast[]>([]);
  const [activePodcast, setActivePodcast] = useState<SavedPodcast | null>(null);

  const workshopFilteredPodcasts = useMemo(() => {
    return savedPodcasts.filter(pod => pod.lessonId === lessonContext?.id);
  }, [savedPodcasts, lessonContext?.id]);

  const [useOCR, setUseOCR] = useState(false);

  // Audio Player State
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeTurnIndex, setActiveTurnIndex] = useState(-1);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [voiceSynthesisMode, setVoiceSynthesisMode] = useState<'system' | 'ai'>('system');
  const [isFetchingAiVoice, setIsFetchingAiVoice] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  
  const activeTurnIndexRef = useRef(-1);
  const isPlayingRef = useRef(false);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const aiAudioCacheRef = useRef<{[key: string]: string}>({});
  const transcriptBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Load local stored cached fallback (if any) first for instant UI
    if (typeof window !== 'undefined') {
      try {
        const localSaved = localStorage.getItem(PODCAST_STORAGE_KEY);
        if (localSaved) setSavedPodcasts(JSON.parse(localSaved));
      } catch(e) {}
    }

    if (activePodcastToLoad) {
       setActivePodcast(activePodcastToLoad);
       setActiveTab('podcast');
       // Auto-play loaded podcast safely
       setIsPlaying(true);
       isPlayingRef.current = true;
       setTimeout(() => {
         playTurn(0);
       }, 300);
    }

    // Capture lessonContext if available
    if (lessonContext) {
      let prefText = "";
      if (lessonContext.title) prefText += `KONU: ${lessonContext.title}\n`;
      if (lessonContext.content) prefText += `İÇERİK:\n${lessonContext.content}\n`;
      if (lessonContext.vocabulary && lessonContext.vocabulary.length > 0) {
        prefText += `ÖĞRENİLECEK KELİMELER:\n`;
        lessonContext.vocabulary.forEach(v => {
          prefText += `- ${v.word}: ${v.meaning}\n`;
        });
      }
      setPodcastText(prefText);
    }
  }, [lessonContext, activePodcastToLoad, uid]);

  // Real-time synchronization of podcasts across devices
  useEffect(() => {
    let unsubscribe = () => {};
    if (uid) {
      const q = query(collection(db, 'users', uid, 'podcasts'), limit(50));
      unsubscribe = onSnapshot(q, (snapshot) => {
        const pods = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as SavedPodcast));
        pods.sort((a, b) => parseInt(b.id) - parseInt(a.id));
        setSavedPodcasts(pods);
        if (typeof window !== 'undefined' && pods.length > 0) {
          localStorage.setItem(PODCAST_STORAGE_KEY, JSON.stringify(pods)); // Cache for offline
        }
      }, (err) => {
        console.error("Error loading podcasts in real-time:", err);
      });
    }
    return () => {
      unsubscribe();
    };
  }, [uid]);

  // --- SLIDESHOW / PRESENTATION TESTS STATES ---
  const [slideshowTests, setSlideshowTests] = useState<any[]>([]);
  const [selectedSlideshowId, setSelectedSlideshowId] = useState<string | null>(null);
  const [loadingSlideshows, setLoadingSlideshows] = useState(false);

  useEffect(() => {
    if (activeTab === 'slides' && lessonContext?.id && lessonContext?.courseId) {
      const fetchSlideshows = async () => {
        setLoadingSlideshows(true);
        try {
          const testsColl = collection(db, 'courses', lessonContext.courseId, 'lessons', lessonContext.id, 'tests');
          const qSnap = await getDocs(testsColl);
          const list: any[] = [];
          qSnap.forEach(docSnap => {
            const data = docSnap.data();
            if (data.isSlideshow) {
              list.push({ id: docSnap.id, ...data });
            }
          });
          setSlideshowTests(list);
        } catch (e) {
          console.error("Error fetching slideshow tests:", e);
        } finally {
          setLoadingSlideshows(false);
        }
      };
      fetchSlideshows();
    }
  }, [activeTab, lessonContext?.id, lessonContext?.courseId]);

  // --- SIRÇA AI CHAT & TEST GENERATOR STATE ---
  const [chatMessages, setChatMessages] = useState<Array<{
    id: string;
    role: 'user' | 'model';
    text: string;
    images?: Array<{ id: string, name: string, data: string, contentType: string, url: string }>;
    timestamp: Date;
    testId?: string;
  }>>([
    {
      id: 'welcome',
      role: 'model',
      text: "Selam! Ben Sırça AI. Sınavların için en iyi soruları senin yönlendirmene göre üretmek için buradayım! Bana nasıl bir test üretmem gerektiğini söyleyebilir, istersen örnek görseller (ders notları, testler, kitap fotoğrafları) gönderebilirsin.\n\nSohbet bittiğinde ve beni anladığını gördüğünde, yukarıdaki **Soru Sayısını (1-150 arası)** seçebilir ve **İnteraktif Soru Üret** diyerek testini oluşturabilirsin!",
      timestamp: new Date()
    }
  ]);
  const [lastGeneratedTestId, setLastGeneratedTestId] = useState<string | null>(null);

  const isFirstHistoryLoadDone = useRef(false);

  // Load chat history from Firestore on mount/context change
  useEffect(() => {
    const loadChatHistory = async () => {
      if (!uid) return;
      isFirstHistoryLoadDone.current = false;
      try {
        const lessonId = lessonContext?.id || 'general';
        const chatDocRef = doc(db, 'users', uid, 'workshop_chats', lessonId);
        const docSnap = await getDoc(chatDocRef);
        
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data && Array.isArray(data.messages)) {
            // Parse timestamps back to Date objects
            const parsedMessages = data.messages.map((m: any) => ({
              ...m,
              timestamp: m.timestamp?.seconds 
                ? new Date(m.timestamp.seconds * 1000) 
                : (m.timestamp ? new Date(m.timestamp) : new Date())
            }));
            setChatMessages(parsedMessages);
          }
        } else {
          // Set welcome message if no history exists yet
          setChatMessages([
            {
              id: 'welcome',
              role: 'model',
              text: "Selam! Ben Sırça AI. Sınavların için en iyi soruları senin yönlendirmene göre üretmek için buradayım! Bana nasıl bir test üretmem gerektiğini söyleyebilir, istersen örnek görseller (ders notları, testler, kitap fotoğrafları) gönderebilirsin.\n\nSohbet bittiğinde ve beni anladığını gördüğünde, yukarıdaki **Soru Sayısını (1-150 arası)** seçebilir ve **İnteraktif Soru Üret** diyerek testini oluşturabilirsin!",
              timestamp: new Date()
            }
          ]);
        }
      } catch (err) {
        console.error("Error loading chat history:", err);
      } finally {
        isFirstHistoryLoadDone.current = true;
      }
    };
    loadChatHistory();
  }, [uid, lessonContext?.id]);

  // Save chat history to Firestore automatically when messages state changes
  useEffect(() => {
    const saveChatHistory = async () => {
      if (!uid || !isFirstHistoryLoadDone.current) return;
      try {
        const lessonId = lessonContext?.id || 'general';
        const chatDocRef = doc(db, 'users', uid, 'workshop_chats', lessonId);
        
        // Strip out large base64 image strings to stay under Firestore's 1MB document limit
        const cleanedMessages = chatMessages.map(m => {
          const cleanedImages = m.images?.map(img => ({
            id: img.id,
            name: img.name,
            contentType: img.contentType,
            url: img.url && img.url.length > 50000 ? "" : img.url // don't write huge base64 back inline
          }));
          return {
            id: m.id,
            role: m.role,
            text: m.text,
            timestamp: m.timestamp,
            testId: m.testId || null,
            images: cleanedImages || null
          };
        });

        await setDoc(chatDocRef, { messages: cleanedMessages }, { merge: true });
      } catch (err) {
        console.error("Error saving chat history:", err);
      }
    };
    
    // Slight debounce or run when state stabilizes
    const timer = setTimeout(() => {
      saveChatHistory();
    }, 500);
    return () => clearTimeout(timer);
  }, [chatMessages, uid, lessonContext?.id]);

  // Delete an individual chat message
  const handleDeleteMessage = (messageId: string) => {
    const confirmDelete = confirm("Bu mesajı silmek istediğinizden emin misiniz?");
    if (!confirmDelete) return;
    setChatMessages(prev => prev.filter(msg => msg.id !== messageId));
  };

  // Clear entire chat history
  const handleClearChatHistory = async () => {
    const confirmClear = confirm("Sohbet geçmişinizi kalıcı olarak temizlemek istediğinizden emin misiniz?");
    if (!confirmClear) return;
    setChatMessages([
      {
        id: 'welcome',
        role: 'model',
        text: "Selam! Ben Sırça AI. Sınavların için en iyi soruları senin yönlendirmene göre üretmek için buradayım! Bana nasıl bir test üretmem gerektiğini söyleyebilir, istersen örnek görseller (ders notları, testler, kitap fotoğrafları) gönderebilirsin.\n\nSohbet bittiğinde ve beni anladığını gördüğünde, yukarıdaki **Soru Sayısını (1-150 arası)** seçebilir ve **İnteraktif Soru Üret** diyerek testini oluşturabilirsin!",
        timestamp: new Date()
      }
    ]);
  };
  const [chatInput, setChatInput] = useState("");
  const [chatUploadedImages, setChatUploadedImages] = useState<Array<{
    id: string;
    name: string;
    data: string; // Base64 data (without header)
    contentType: string;
    url: string; // Data URL for display
  }>>([]);
  const [chatSelectedModel, setChatSelectedModel] = useState("gemini-3-flash-preview");
  const [chatExamType, setChatExamType] = useState("Genel");
  const [chatTrialType, setChatTrialType] = useState("STANDARD");
  const [chatQuestionCount, setChatQuestionCount] = useState(10);
  const [chatTestName, setChatTestName] = useState("");
  const [isChatGenerating, setIsChatGenerating] = useState(false);
  const [isTestGenerating, setIsTestGenerating] = useState(false);
  const [testGeneratingProgress, setTestGeneratingProgress] = useState("");
  const [testGeneratedSuccess, setTestGeneratedSuccess] = useState(false);
  const [chatActiveSubTab, setChatActiveSubTab] = useState<'chat' | 'settings'>('chat');
  const [showHeader, setShowHeader] = useState(true);
  const lastScrollY = useRef(0);
  const isUserScrolling = useRef(false);
  const userScrollTimeout = useRef<NodeJS.Timeout | null>(null);

  const registerUserScrollInteraction = () => {
    isUserScrolling.current = true;
    if (userScrollTimeout.current) {
      clearTimeout(userScrollTimeout.current);
    }
    userScrollTimeout.current = setTimeout(() => {
      isUserScrolling.current = false;
    }, 1200);
  };

  useEffect(() => {
    return () => {
      if (userScrollTimeout.current) {
        clearTimeout(userScrollTimeout.current);
      }
    };
  }, []);

  const handleChatScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (activeTab !== 'chat') return;
    
    // Only alter header visibility if scroll is manually driven by user interaction
    // This absolutely prevents bouncing/jitter loops on auto-scroll or dynamic height shifts
    if (!isUserScrolling.current) {
      lastScrollY.current = e.currentTarget.scrollTop;
      return;
    }

    const currentScrollY = e.currentTarget.scrollTop;
    if (currentScrollY > lastScrollY.current + 20 && currentScrollY > 60) {
      setShowHeader(false);
    } else if (currentScrollY < lastScrollY.current - 20) {
      setShowHeader(true);
    }
    lastScrollY.current = currentScrollY;
  };

  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const scrollChatRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom of chat
  useEffect(() => {
    if (scrollChatRef.current) {
      scrollChatRef.current.scrollTop = scrollChatRef.current.scrollHeight;
    }
  }, [chatMessages, isChatGenerating]);



  const handleChatImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!file.type.startsWith('image/')) {
        alert("Lütfen yalnızca resim dosyaları seçiniz.");
        continue;
      }
      
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          const base64Data = (event.target.result as string).split(',')[1];
          setChatUploadedImages(prev => [...prev, {
            id: Math.random().toString(),
            name: file.name,
            data: base64Data,
            contentType: file.type,
            url: event.target!.result as string
          }]);
        }
      };
      reader.readAsDataURL(file);
    }
    
    if (chatFileInputRef.current) {
      chatFileInputRef.current.value = "";
    }
  };

  const removeChatUploadedImage = (id: string) => {
    setChatUploadedImages(prev => prev.filter(img => img.id !== id));
  };

  const handleSendChatMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!hasAiAccess) {
      alert("Bu ders içerisinde Yapay Zeka kullanımı yönetici tarafından kilitlenmiştir veya erişim izniniz bulunmamaktadır.");
      return;
    }
    if (!chatInput.trim() && chatUploadedImages.length === 0) return;
    if (isChatGenerating) return;

    const userMsgText = chatInput;
    const userMsgImages = [...chatUploadedImages];

    // Clear input
    setChatInput("");
    setChatUploadedImages([]);

    // Add user message to chat list
    const userMessage = {
      id: Math.random().toString(),
      role: 'user' as const,
      text: userMsgText,
      images: userMsgImages,
      timestamp: new Date()
    };
    
    setChatMessages(prev => [...prev, userMessage]);
    setIsChatGenerating(true);

    try {
      const lessonContextInstruction = lessonContext 
        ? `Kullanıcının aktif çalışmakta olduğu ders bağlam bilgileri şunlardır:\n` +
          `DERS BAŞLIĞI: ${lessonContext.courseId || ''} - ${lessonContext.title || ''}\n` +
          `İÇERİK BİLGİLERİ:\n${lessonContext.content || ''}\n` +
          `Eğer kullanıcı ders özelinde soru sormak veya bu bilgiler çerçevesinde sorular hazırlatmak isterse bu bağlamı kullan.\n` +
          `Kullanıcı soru ürettirmek istiyorsa, onun girdiği kuralları ve örnekleri zihninde tut.`
        : ``;

      const apiContents: any[] = [];
      const recentMessages = chatMessages.slice(-15);
      
      recentMessages.forEach(msg => {
        const parts: any[] = [{ text: msg.text }];
        if (msg.images && msg.images.length > 0) {
          msg.images.forEach(img => {
            parts.push({
              inlineData: {
                mimeType: img.contentType,
                data: img.data
              }
            });
          });
        }
        apiContents.push({
          role: msg.role === 'user' ? 'user' : 'model',
          parts
        });
      });

      // Append active user message
      const latestParts: any[] = [{ text: userMsgText }];
      userMsgImages.forEach(img => {
        latestParts.push({
          inlineData: {
            mimeType: img.contentType,
            data: img.data
          }
        });
      });
      apiContents.push({
        role: 'user',
        parts: latestParts
      });

      const systemInstruction = `Sen Sırça AI, gelişmiş dikey öğrenme asistanı ve profesyonel çoktan seçmeli sınav soru üreticisisin. 
      Öğrencilerle samimi, motive edici, esprili ve profesyonel bir dille konuşursun. 
      Onların özel taleplerini dinle, ders notu veya sorular içeren görsellerini veya metinlerini incele, onları anladığını akıcı bir Türkçe ile teyit et.
      Eğer onlar "soru üret", "deneme hazırla" veya test yapma isteklerinden bahsederse, onlara diledikleri formatta en üst düzey soruları üretmeye her an amade olduğunu söyle.

      Kritik Soru / Sınav Kuralları (MÜKEMMELLİK EMRİ - Rule 12):
      - Sana yüklenen soru örneklerine, konu notlarına veya kurgularına göre soru hazırlayacağını belirt.
      - Kullanıcının hatasını asla itiraf etme ("Düzeltme: ...", "Pardon hata yaptım, aslı..." gibi ifadeler YASAKTIR).
      - Tüm açıklamaları eksiksiz, net ve tam doğru ver.
      - Matematiksel ve mantıksal sonuçlar daima mükemmel ve çelişkisiz tam sayılar olmalıdır.
      - Soru köklerinde yer alan kritik anahtar kelimeleri (yanlıştır, değildir, hangisidir, vb.) ve Romen rakamlı öncülleri (I-, II-) otomatik olarak kalın ve altı çizili <b><u>...</u></b> formatında döndür.`;

      const replyText = await callGeminiDirect(apiContents, systemInstruction, chatSelectedModel);

      setChatMessages(prev => [...prev, {
        id: Math.random().toString(),
        role: 'model',
        text: replyText,
        timestamp: new Date()
      }]);
    } catch (error: any) {
      console.error("Chat message generation error:", error);
      setChatMessages(prev => [...prev, {
        id: Math.random().toString(),
        role: 'model',
        text: `⚠️ Yanıt oluşturulurken bir hata oluştu: ${error.message || error}`,
        timestamp: new Date()
      }]);
    } finally {
      setIsChatGenerating(false);
    }
  };

  const handleGenerateTestFromChat = async () => {
    if (!hasAiAccess) {
      alert("Bu ders içerisinde Yapay Zeka ile test üretimi için yönetici izni gereklidir.");
      return;
    }
    if (isTestGenerating) return;
    if (!lessonContext?.id) {
      alert("Lütfen bir ders seçtiğinizden emin olun.");
      return;
    }

    const testTitle = chatTestName.trim() || `${lessonContext.title || "Özel Konu"} - Sohbet Tabanlı Sırça Testi`;
    const count = chatQuestionCount;

    setIsTestGenerating(true);
    setTestGeneratingProgress("Hazırlanıyor...");
    setTestGeneratedSuccess(false);

    try {
      const allGeneratedQuestions: any[] = [];
      const BATCH_SIZE = 10;
      const totalSteps = Math.ceil(count / BATCH_SIZE);

      const allHistoryImages: any[] = [];
      chatMessages.forEach(msg => {
        if (msg.images && msg.images.length > 0) {
          msg.images.forEach(img => {
            if (!allHistoryImages.some(p => p.name === img.name)) {
              allHistoryImages.push(img);
            }
          });
        }
      });

      const conversationHistoryText = chatMessages.map(m => {
        const imgNotice = m.images && m.images.length > 0 ? `[Yüklenen ${m.images.length} resim/OCR verisi]` : '';
        return `${m.role === 'user' ? 'Öğrenci' : 'Sırça AI'}: ${m.text} ${imgNotice}`;
      }).join('\n');

      const examLabel = EXAM_TYPES.find(e => e.id === chatExamType)?.name || chatExamType;
      const trialLabel = TRIAL_TYPES.find(t => t.id === chatTrialType)?.name || chatTrialType;

      for (let step = 0; step < totalSteps; step++) {
        const stepIndex = step * BATCH_SIZE + 1;
        const currentBatchSize = Math.min(BATCH_SIZE, count - (step * BATCH_SIZE));
        setTestGeneratingProgress(`Soru Üretiliyor (${stepIndex}-${stepIndex + currentBatchSize - 1} / ${count})...`);

        const batchPrompt = `
          Sohbetteki tüm yönlendirmelere, taleplere, ders notlarına ve ekli görsellere dayanarak, seçilen konularla ve formatla uyumlu orijinal sorular üretmen bekleniyor.
          Lütfen daha önce üzerinde anlaştığımız veya sohbette bahsi geçen kurallara, açıklamalara ve görsellere %100 sadık kal.
          
          HEDEF SINAV VE FORMAT: ${examLabel} - ${trialLabel}
          ÜRETİLECEK ADET: Bu çağrıda TAM VE KESİNLİKLE ${currentBatchSize} adet soru üretmelisin!
          PAKET ARALIĞI: Bu sorular, tam ${count} soruluk özel testin ${stepIndex}. ile ${stepIndex + currentBatchSize - 1}. soruları arasındaki kısmı oluşturacaktır.
          
          KAYNAK SOHBET GEÇMİŞİ VE BAĞLAM:
          ${conversationHistoryText}
          
          GENEL SÜREÇ VE BİÇİMLENDİRME KURALLARI:
          - Soru seçeneklerini options: [] dizisi olarak döndür. Şıkların içine ASLA "A)", "B)" ekleme! 
          - Doğru şık indeksini correctAnswer alanına (0, 1, 2, 3...) tam sayı olarak yaz. Doğru seçenekleri homojen karıştır!
          - explanation (öğrencinin konuyu öğreneceği açıklama) alanını profesyonelce doldur.
          - Soru gövdesinde (text) yer alan kritik anahtar kelimeleri (yanlıştır, değildir, hangisidir, söylenemez, vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka <b><u>...</u></b> etiketleri içine alarak (hem kalın hem altı çizili) döndür.
          - Soru kökündeki veya açıklamalardaki matematiksel, mantıksal sonuçları tam sayı olarak tam doğru ayarla ve asla hata yaptığını itiraf etme ("Düzeltme:" vb. yasaktır).
          - Eğer sohbette veya görsellerde yeterli bilgi yoksa, kendi geniş yapay zeka müfredat yeteneğini kullanarak aynı ders/konu bağlamında kaliteli sorular üret.
        `;

        const parts: any[] = [{ text: batchPrompt }];
        allHistoryImages.forEach(img => {
          parts.push({
            inlineData: {
              mimeType: img.contentType,
              data: img.data
            }
          });
        });

        const Type = {
          OBJECT: "OBJECT",
          ARRAY: "ARRAY",
          STRING: "STRING",
          INTEGER: "INTEGER"
        };
        const generationConfig = {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                text: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctAnswer: { type: Type.INTEGER },
                explanation: { type: Type.STRING }
              },
              required: ["text", "options", "correctAnswer", "explanation"]
            }
          }
        };

        const responseText = await callGeminiDirect(
          [{ role: 'user', parts }], 
          "", 
          chatSelectedModel, 
          generationConfig
        );

        const parsedBatch = JSON.parse(responseText || "[]");
        
        const processedBatch = parsedBatch.map((q: any) => {
          const sourceOptions = q.options || [];
          const cleanOptions = sourceOptions.map((opt: string) => cleanOptionText(opt));
          const shuffledWithIndices = cleanOptions.map((opt: string, idx: number) => ({ text: opt, originalIndex: idx }));
          for (let i = shuffledWithIndices.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffledWithIndices[i], shuffledWithIndices[j]] = [shuffledWithIndices[j], shuffledWithIndices[i]];
          }
          
          const newCorrectIndex = shuffledWithIndices.findIndex(item => item.originalIndex === q.correctAnswer);
          
          return {
            text: formatExamText(q.text || ""),
            options: shuffledWithIndices.map((item: any) => item.text),
            correctAnswer: newCorrectIndex >= 0 ? newCorrectIndex : 0,
            explanation: formatExamText(q.explanation || "")
          };
        });

        allGeneratedQuestions.push(...processedBatch);
      }

      if (allGeneratedQuestions.length === 0) {
        throw new Error("Soru üretilemedi. Lütfen yönlendirmeleri gözden geçirip tekrar deneyin.");
      }

      setTestGeneratingProgress("Veritabanına kaydediliyor...");

      const courseId = lessonContext.courseId || "default_course";
      const lessonId = lessonContext.id;

      const { writeBatch, serverTimestamp } = await import('firebase/firestore');
      const batch = writeBatch(db);
      const testsCol = collection(db, 'courses', courseId, 'lessons', lessonId, 'tests');
      const questionsCol = collection(db, 'courses', courseId, 'lessons', lessonId, 'questions');
      const newTestRef = doc(testsCol);

      batch.set(newTestRef, {
        title: testTitle,
        createdAt: serverTimestamp(),
        isAI: true,
        createdBy: uid || 'system'
      });

      allGeneratedQuestions.forEach((q: any) => {
        const newDocRef = doc(questionsCol);
        batch.set(newDocRef, {
          ...q,
          testId: newTestRef.id,
          isAI: true,
          createdBy: uid || 'system',
          createdAt: serverTimestamp()
        });
      });

      await batch.commit();

      setTestGeneratedSuccess(true);
      setLastGeneratedTestId(newTestRef.id);
      setTestGeneratingProgress("");
      setChatMessages(prev => [...prev, {
        id: Math.random().toString(),
        role: 'model',
        text: `🎉 Harika Haber! **${testTitle}** başlıklı testiniz başarıyla üretildi ve **${allGeneratedQuestions.length} adet özgün soru** veritabanına kaydedildi.\n\nBu testi hemen şimdi çözmeye başlamak için aşağıdaki **Testi Çözmeye Başla** butonuna tıklayabilir veya sağdaki kısımdan da doğrudan başlatabilirsiniz!`,
        timestamp: new Date(),
        testId: newTestRef.id
      }]);

      if (onTestGenerated) {
        onTestGenerated(newTestRef.id);
      }
    } catch (error: any) {
      console.error("Generate test from chat error:", error);
      alert(`Test üretilirken bir hata oluştu: ${error.message || error}`);
      setTestGeneratingProgress("");
    } finally {
      setIsTestGenerating(false);
    }
  };

  // Clean speaking on component unmount
  useEffect(() => {
    return () => {
      window.speechSynthesis.cancel();
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
    };
  }, []);

  const savePodcastToStorage = async (newPod: SavedPodcast) => {
    const updated = [newPod, ...savedPodcasts];
    setSavedPodcasts(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem(PODCAST_STORAGE_KEY, JSON.stringify(updated));
    }
    
    // Save to Firestore
    if (uid) {
      try {
        await setDoc(doc(db, 'users', uid, 'podcasts', newPod.id), newPod);
      } catch (error) {
        console.error("Podcast save to firestore failed:", error);
      }
    }
  };

  const deletePodcast = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const confirmDelete = confirm("Bu podcasti kalıcı olarak silmek istiyor musunuz?");
    if (!confirmDelete) return;

    if (activePodcast?.id === id) {
      stopAudio();
      setActivePodcast(null);
    }

    const updated = savedPodcasts.filter(p => p.id !== id);
    setSavedPodcasts(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem(PODCAST_STORAGE_KEY, JSON.stringify(updated));
    }

    // Delete from Firestore
    if (uid) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'podcasts', id));
      } catch (error) {
        console.error("Podcast deletion from firestore failed:", error);
      }
    }
  };

  // Pre-fill button
  const prefillFromLesson = () => {
    if (lessonContext) {
      let prefText = "";
      if (lessonContext.title) prefText += `KONU: ${lessonContext.title}\n`;
      if (lessonContext.content) prefText += `İÇERİK:\n${lessonContext.content}\n`;
      if (lessonContext.vocabulary && lessonContext.vocabulary.length > 0) {
        prefText += `ÖĞRENİLECEK KELİMELER:\n`;
        lessonContext.vocabulary.forEach(v => {
          prefText += `- ${v.word}: ${v.meaning}\n`;
        });
      }
      setPodcastText(prefText);
    } else {
      alert("Şu an yüklü bir ders içeriği bulunmuyor. Serbest metin yazabilir veya dosya yükleyebilirsiniz.");
    }
  };

  // Paste from clipboard helper
  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setPodcastText(prev => prev ? prev + "\n" + text : text);
        setParsingStatus("Panodaki metin başarıyla eklendi!");
        setTimeout(() => setParsingStatus(null), 3000);
      } else {
        alert("Kopyalanan metin bulunamadı ya da pano boş.");
      }
    } catch (err: any) {
      // Fallback for browsers with strict permissions
      alert("Metin panosuna erişilemedi. Lütfen tarayıcı izinlerini kontrol edin veya Ctrl+V / Cmd+V tuşları ile bu alana manuel olarak yapıştırın.");
    }
  };

  // Handle local text file or PDF load
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParsingStatus("Dosya analiz ediliyor...");
    const fileType = file.name.split('.').pop()?.toLowerCase();

    try {
      if (fileType === 'txt') {
        const reader = new FileReader();
        reader.onload = (event) => {
          const text = event.target?.result as string;
          setPodcastText(prev => prev ? prev + "\n" + text : text);
          setParsingStatus("Metin dosyası başarıyla yüklendi.");
          setTimeout(() => setParsingStatus(null), 3000);
        };
        reader.readAsText(file);
      } else if (fileType === 'pdf') {
        if (useOCR) {
          setParsingStatus("PDF belgesi Yapay Zeka Vision (OCR) ile görsel olarak çözümleniyor. Bu işlem sayfaların taranması nedeniyle biraz zaman alabilir...");
          const arrayBuffer = await file.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdf = await loadingTask.promise;
          
          let fullText = '';
          for (let i = 1; i <= pdf.numPages; i++) {
            setParsingStatus(`Yapay Zeka Vision OCR Çalışıyor (Sayfa ${i}/${pdf.numPages})...`);
            try {
              const page = await pdf.getPage(i);
              const viewport = page.getViewport({ scale: 1.5 });
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              if (context) {
                canvas.height = viewport.height;
                canvas.width = viewport.width;
                await page.render({ canvasContext: context, viewport }).promise;
                
                const base64Image = canvas.toDataURL('image/jpeg', 0.85);
                const pageText = await extractTextFromImages(
                  [base64Image], 
                  selectedModel, 
                  "Bu görseldeki tüm kanun maddelerini, metinleri, soruları ve önemli bilgileri Türkçe dilinde, Türkçe harflerle hiçbir detay atlamadan kelimesi kelimesine çözümle ve ham metin olarak çıktı ver."
                );
                
                if (pageText && pageText.trim()) {
                  fullText += `[SAYFA ${i} OCR ANALİZİ]\n${pageText}\n\n`;
                }
              }
            } catch (pageErr: any) {
              console.error(`Page ${i} OCR error:`, pageErr);
              fullText += `[SAYFA ${i} HATA: Görsel çözümlenemedi - ${pageErr.message}]\n\n`;
            }
          }
          
          if (fullText.trim()) {
            setPodcastText(prev => prev ? prev + "\n" + fullText : fullText);
            setParsingStatus(`PDF Görsel OCR ile başarıyla okundu (${pdf.numPages} sayfa).`);
          } else {
            setParsingStatus("PDF'te okunabilir metin bulunamadı.");
          }
          setTimeout(() => setParsingStatus(null), 4000);
        } else {
          setParsingStatus("PDF belgesindeki dijital metinler çıkarılıyor...");
          const arrayBuffer = await file.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdf = await loadingTask.promise;
          
          let fullText = '';
          for (let i = 1; i <= pdf.numPages; i++) {
            setParsingStatus(`PDF okunuyor: Sayfa ${i}/${pdf.numPages}`);
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map((item: any) => item.str).join(' ');
            fullText += pageText + "\n\n";
          }
          
          setPodcastText(prev => prev ? prev + "\n" + fullText : fullText);
          setParsingStatus(`PDF başarıyla okundu (${pdf.numPages} sayfa).`);
          setTimeout(() => setParsingStatus(null), 3000);
        }
      } else if (['png', 'jpg', 'jpeg'].includes(fileType || '')) {
        setParsingStatus("Yapay Zeka Vision ile görseldeki metinler çözümleniyor...");
        const reader = new FileReader();
        reader.onload = async (event) => {
          const base64Image = event.target?.result as string;
          try {
            const pageText = await extractTextFromImages(
              [base64Image], 
              selectedModel,
              "Görseldeki tüm kanun fıkralarını, soruları veya sözel metinleri Türkçe dilinde hatasız biçimde harfi harfine çıkar."
            );
            if (pageText) {
              setPodcastText(prev => prev ? prev + "\n" + pageText : pageText);
              setParsingStatus("Görsel başarıyla analiz edildi.");
            } else {
              setParsingStatus("Görselde hiç okunabilir metin bulunamadı.");
            }
          } catch (ocrErr: any) {
            setParsingStatus(`Görsel OCR hatası: ${ocrErr.message}`);
          }
          setTimeout(() => setParsingStatus(null), 4000);
        };
        reader.readAsDataURL(file);
      } else {
        setParsingStatus("Desteklenmeyen dosya formatı. Lütfen .txt, .pdf veya görsel yükleyin.");
        setTimeout(() => setParsingStatus(null), 4000);
      }
    } catch (err: any) {
      console.error(err);
      setParsingStatus(`Hata oluştu: ${err.message}`);
      setTimeout(() => setParsingStatus(null), 5000);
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
        
        // Convert Blob to Base64
        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = async () => {
          const base64Data = reader.result as string;
          // Extract base64 without prefix data:audio/webm;base64,
          const base64Audio = base64Data.split(',')[1];
          if (!base64Audio) return;

          setIsTranscribing(true);
          setParsingStatus("Ses kaydınız Gemini AI (Sırça) ile metne dönüştürülüyor...");
          
          try {
            const transcript = await transcribeAudioWithGemini(base64Audio, "audio/webm", "Bu ses kaydını dinle ve aynen metne çevir. Sadece metni döndür.");
            if (transcript) {
              const fullText = podcastText ? podcastText + "\n[Sesli Not]\n" + transcript : "[Sesli Not]\n" + transcript;
              setPodcastText(fullText);
              setParsingStatus("Sesli not analiz edildi, otomatik olarak işlemler başlatılıyor...");
              // Auto generate podcast and cards!
              setTimeout(() => {
                generatePodcast(fullText, true);
              }, 500);
            } else {
              setParsingStatus("Ses analiz edilemedi, boş döndü.");
              setTimeout(() => setParsingStatus(null), 3000);
            }
          } catch (error: any) {
            console.error("Transcription error:", error);
            setParsingStatus(`Ses çeviri hatası: ${error.message}`);
            setTimeout(() => setParsingStatus(null), 3000);
          } finally {
            setIsTranscribing(false);
          }
        };

        // Stop all tracks to release microphone
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setParsingStatus("Sesiniz kaydediliyor. Bitirmek için düğmeye tekrar basın...");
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

  // Generate Podcast Script from text using Gemini
  const generatePodcast = async (overrideText?: string, autoGenerateCards?: boolean) => {
    if (!hasAiAccess) {
      alert("Bu ders içerisinde Yapay Zeka ile podcast üretimi için yönetici izni gereklidir.");
      return;
    }
    const textToUse = overrideText || podcastText;
    if (!textToUse.trim()) {
      alert("Lütfen önce podcast haline getirmek istediğiniz bir ders içeriği, soru veya kanun fıkrası girin.");
      return;
    }

    let optimizedText = textToUse.trim();
    if (optimizedText.length > 100000) {
      optimizedText = optimizedText.substring(0, 100000);
      alert("⚠️ Metniniz 100.000 karakter sınırını aştığı için ilk 100.000 karaktere göre otomatik olarak kısıtlandı.");
    }

    setIsGenerating(true);
    let currentAttemptModel = selectedModel;
    let attempts = 0;
    const maxAttempts = 3;
    const triedModels = [selectedModel];

    let success = false;

    while (attempts < maxAttempts) {
      attempts++;
      setParsingStatus(`Yapay Zeka podcast senaryosunu oluşturuyor (Mert Hoca & Deniz) [Deneme ${attempts}/${maxAttempts}]...`);
      try {
        const response = await generatePodcastScript(optimizedText, speakerCount, currentAttemptModel, customPodcastRules);
        
        const newPod: SavedPodcast = {
          id: Date.now().toString(),
          title: response.title || (speakerCount === 2 ? "Ders Tartışması Podcasti" : "Mert Hoca Sesli Eğitimi"),
          description: response.description || "Ders içeriklerinden üretilmiş etkileşimli sesli anlatım.",
          dialogue: response.dialogue,
          createdAt: new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
          speakerCount: speakerCount,
          lessonId: lessonContext?.id,
          courseId: lessonContext?.courseId
        };

        savePodcastToStorage(newPod);
        setActivePodcast(newPod);
        setActiveTurnIndex(0);
        setParsingStatus(null);
        if (currentAttemptModel !== selectedModel) {
          setSelectedModel(currentAttemptModel);
        }
        success = true;
        break; // Success, exit function
      } catch (err: any) {
        console.error(`Attempt ${attempts} failed for model ${currentAttemptModel}:`, err);
        const errStr = String(err.message || err).toLowerCase();
        
        const isServerBusy = errStr.includes("503") || 
                             errStr.includes("high demand") || 
                             errStr.includes("temporary") || 
                             errStr.includes("unavailable") || 
                             errStr.includes("quota") ||
                             errStr.includes("429") ||
                             errStr.includes("limit") ||
                             errStr.includes("capacity");

        if (isServerBusy && attempts < maxAttempts) {
          // Find next model to try from UPLOADER_MODELS that we haven't tried yet
          const availableModelIds = UPLOADER_MODELS.map(m => m.id);
          const nextModelId = availableModelIds.find(id => !triedModels.includes(id));
          
          if (nextModelId) {
            triedModels.push(nextModelId);
            const currentModelName = UPLOADER_MODELS.find(m => m.id === currentAttemptModel)?.name || currentAttemptModel;
            const nextModelName = UPLOADER_MODELS.find(m => m.id === nextModelId)?.name || nextModelId;
            
            setParsingStatus(`⚠️ ${currentModelName} sunucusu yoğun. Diğer modelimiz ${nextModelName} ile otomatik yeniden taranıyor...`);
            await new Promise(resolve => setTimeout(resolve, 2000));
            currentAttemptModel = nextModelId;
            continue;
          }
        }
        
        // Exceeded or not busy error
        let friendlyMessage = err.message;
        if (isServerBusy) {
          friendlyMessage = "Google Gemini sunucuları şu anda aşırı yoğunluk yaşıyor (503 Service Unavailable). Lütfen podcast metnini biraz kısaltarak veya birkaç saniye sonra tekrar deneyiniz.";
        }
        alert(`Podcast senaryosu oluşturulamadı:\n${friendlyMessage}`);
        break; // Out of loop
      }
    }
    
    if (success) {
      try {
        setParsingStatus("İçerikten Zihin Kartları üretiliyor...");
        const generatedCards = await generateWorkshopCardsFromText(optimizedText, 5, currentAttemptModel);
        if (generatedCards && generatedCards.length > 0) {
          const newCards = generatedCards.map(c => ({
            ...c,
            id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
            type: c.type || 'flashcard'
          }));
          
          let currentList = cards;
          // Clear dummy default cards if they are exactly the 3 default ones
          if (cards.length === 3 && cards[0].id === '1' && cards[1].id === '2' && cards[2].id === '3') {
            currentList = [];
          }

          const updatedCards = [...currentList, ...newCards];
          setCards(updatedCards);
          
          if (onCardsGenerated) {
            onCardsGenerated(newCards);
          }
          
          // Also save them if not readonly
          if (!isReadOnly) {
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedCards)); } catch(e){}
          }
          
          setParsingStatus("Podcast ve Zihin Kartları OLUŞTURULDU!");
        }
      } catch (err) {
        console.error("Kart üretimi hatası:", err);
      }
    }
    
    setTimeout(() => setParsingStatus(null), 3000);
    setIsGenerating(false);
  };

  // --- AUDIO PLAYER CONTROLS ---
  const stopAudio = () => {
    setIsPlaying(false);
    isPlayingRef.current = false;
    window.speechSynthesis.cancel();
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    setIsFetchingAiVoice(false);
  };

  const playTurn = async (index: number) => {
    if (!activePodcast || index < 0 || index >= activePodcast.dialogue.length) {
      setIsPlaying(false);
      isPlayingRef.current = false;
      return;
    }

    // Stop currently running playback
    window.speechSynthesis.cancel();
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }

    setActiveTurnIndex(index);
    activeTurnIndexRef.current = index;

    // Scroll to active line in transcript gracefully
    setTimeout(() => {
      const activeEl = document.getElementById(`dialogue-turn-${index}`);
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);

    const turn = activePodcast.dialogue[index];

    if (voiceSynthesisMode === 'ai') {
      setIsFetchingAiVoice(true);
      const cacheKey = `${activePodcast.id}_${index}`;
      let audioUrl = aiAudioCacheRef.current[cacheKey];

      try {
        if (!audioUrl) {
          // Puck is high-fidelity male, Kore is high-fidelity female
          const isTwoSpeakers = activePodcast.speakerCount === 2 || activePodcast.dialogue.some((t: any) => t.speakerId === 'B');
          const voiceName = (turn.speakerId === 'A' && isTwoSpeakers) ? 'Kore' : 'Puck';
          const cleanText = prepareTextForSpeech(turn.text);
          const base64Audio = await generateSpeech(cleanText, voiceName);
          audioUrl = pcmToWavBlobUrl(base64Audio);
          aiAudioCacheRef.current[cacheKey] = audioUrl;
        }

        setIsFetchingAiVoice(false);

        // Sanity check if user skipped or paused while API was thinking
        if (activeTurnIndexRef.current !== index || !isPlayingRef.current) {
          return;
        }

        const audio = new Audio(audioUrl);
        currentAudioRef.current = audio;
        audio.playbackRate = playbackSpeed;

        audio.onended = () => {
          if (isPlayingRef.current && activeTurnIndexRef.current === index) {
            const nextIndex = index + 1;
            if (nextIndex < activePodcast.dialogue.length) {
              playTurn(nextIndex);
            } else {
              setIsPlaying(false);
              isPlayingRef.current = false;
              setActiveTurnIndex(-1);
            }
          }
        };

        audio.onerror = (e) => {
          console.error("AI premium audio play error, fallback to TTS:", e);
          setIsFetchingAiVoice(false);
          playSystemTTS(turn, index);
        };

        await audio.play();

      } catch (err: any) {
        console.error("AI speech synthesis request failed, fallback to TTS:", err);
        setIsFetchingAiVoice(false);
        playSystemTTS(turn, index);
      }
    } else {
      playSystemTTS(turn, index);
    }
  };

  const playSystemTTS = (turn: any, index: number) => {
    const cleanText = prepareTextForSpeech(turn.text);
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = 'tr-TR';
    
    // Get Turkish system voices
    const trVoices = window.speechSynthesis.getVoices().filter(v => v.lang.startsWith('tr-') || v.lang === 'tr');
    
    if (turn.speakerId === 'A' && activePodcast.speakerCount === 2) {
      // Deniz: Official verbatim reader
      const femaleVoice = trVoices.find(v => v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('yelda') || v.name.toLowerCase().includes('seda'));
      if (femaleVoice) utterance.voice = femaleVoice;
      else if (trVoices.length > 0) utterance.voice = trVoices[0];
      utterance.pitch = 1.15; // Official standard pitch
      utterance.rate = playbackSpeed * 0.95; // Steady reading
    } else {
      // Mert Hoca: Samimi analysis speaker
      const maleVoice = trVoices.find(v => v.name.toLowerCase().includes('male') || v.name.toLowerCase().includes('tolga') || v.name.toLowerCase().includes('cem'));
      if (maleVoice) utterance.voice = maleVoice;
      else if (trVoices.length > 1) utterance.voice = trVoices[1];
      else if (trVoices.length > 0) utterance.voice = trVoices[0];
      utterance.pitch = 0.92; // Warm lower pitch
      utterance.rate = playbackSpeed * 1.05; // Lively speaking
    }

    utterance.onend = () => {
      if (isPlayingRef.current && activeTurnIndexRef.current === index) {
        const nextIndex = index + 1;
        if (nextIndex < activePodcast.dialogue.length) {
          playTurn(nextIndex);
        } else {
          setIsPlaying(false);
          isPlayingRef.current = false;
          setActiveTurnIndex(-1);
        }
      }
    };

    utterance.onerror = (e) => {
      console.warn("TTS Playback triggered backup end:", e);
      if (isPlayingRef.current && activeTurnIndexRef.current === index) {
        const nextIndex = index + 1;
        if (nextIndex < activePodcast.dialogue.length) {
          playTurn(nextIndex);
        } else {
          setIsPlaying(false);
          isPlayingRef.current = false;
          setActiveTurnIndex(-1);
        }
      }
    };

    window.speechSynthesis.speak(utterance);
  };

  const togglePlayPause = () => {
    if (isPlaying) {
      setIsPlaying(false);
      isPlayingRef.current = false;
      if (voiceSynthesisMode === 'ai') {
        if (currentAudioRef.current) {
          currentAudioRef.current.pause();
        }
      } else {
        window.speechSynthesis.pause();
      }
    } else {
      setIsPlaying(true);
      isPlayingRef.current = true;
      
      if (voiceSynthesisMode === 'ai') {
        if (currentAudioRef.current && currentAudioRef.current.paused) {
          currentAudioRef.current.play().catch((err) => {
            console.error("AI audio play resume error:", err);
            const startIndex = activeTurnIndex !== -1 ? activeTurnIndex : 0;
            playTurn(startIndex);
          });
        } else {
          const startIndex = activeTurnIndex !== -1 ? activeTurnIndex : 0;
          playTurn(startIndex);
        }
      } else {
        if (window.speechSynthesis.speaking && window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        } else {
          window.speechSynthesis.cancel();
          const startIndex = activeTurnIndex !== -1 ? activeTurnIndex : 0;
          playTurn(startIndex);
        }
      }
    }
  };

  const handleSkipBack = () => {
    if (!activePodcast) return;
    const prevIndex = Math.max(0, activeTurnIndex - 1);
    setIsPlaying(true);
    isPlayingRef.current = true;
    playTurn(prevIndex);
  };

  const handleSkipForward = () => {
    if (!activePodcast) return;
    const nextIndex = Math.min(activePodcast.dialogue.length - 1, activeTurnIndex + 1);
    setIsPlaying(true);
    isPlayingRef.current = true;
    playTurn(nextIndex);
  };

  // Speak speed changed helper
  const changeSpeed = (speed: number) => {
    setPlaybackSpeed(speed);
    if (isPlaying && activeTurnIndex !== -1) {
      if (voiceSynthesisMode === 'ai') {
        if (currentAudioRef.current) {
          currentAudioRef.current.playbackRate = speed;
        }
      } else {
        playTurn(activeTurnIndex);
      }
    }
  };


  return (
    <div className="fixed inset-0 bg-neutral-950 z-50 flex items-center justify-center p-0 overflow-hidden select-none">
      <div className="bg-neutral-900 w-full h-full rounded-none flex flex-col relative text-white shadow-2xl overflow-hidden">
        
        {/* Top Control Header */}
        <div className={`shrink-0 ${
          showHeader 
            ? 'block border-b border-neutral-800' 
            : 'hidden'
        }`}>
          <div className="px-4 py-4 md:px-6 md:py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-neutral-900">
            <div className="flex items-center justify-between w-full sm:w-auto">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center text-white shrink-0">
                  <Headphones size={18} />
                </div>
                <div className="text-left">
                  <h2 className="text-sm md:text-base font-black tracking-tighter uppercase text-white leading-none">
                    Kendini Geliştir Atölyesi
                  </h2>
                  <p className="text-[9px] md:text-xs text-neutral-400 font-mono mt-1">BÖLÜM ETKİLEŞİM PANELİ</p>
                </div>
              </div>
              
              {/* Close button on mobile next to title */}
              <button 
                onClick={() => { stopAudio(); onClose(); }} 
                className="sm:hidden w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 flex items-center justify-center text-neutral-400 hover:text-white transition-all shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Navigation Pill Tabs */}
            <div className="flex items-center justify-center w-full sm:w-auto bg-neutral-950/80 p-1 border border-neutral-800 rounded-full select-none overflow-x-auto sb-hidden">
              <button 
                onClick={() => { stopAudio(); setShowHeader(true); setActiveTab('cards'); }}
                className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full text-[11px] font-bold transition-all text-center whitespace-nowrap ${activeTab === 'cards' ? 'bg-indigo-600 text-white shadow-md' : 'text-neutral-400 hover:text-white'}`}
              >
                🧠 Soru Kartları
              </button>
              <button 
                onClick={() => { stopAudio(); setShowHeader(true); setActiveTab('podcast'); }}
                className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full text-[11px] font-bold transition-all text-center whitespace-nowrap ${activeTab === 'podcast' ? 'bg-indigo-600 text-white shadow-md' : 'text-neutral-400 hover:text-white'}`}
              >
                🎙️ AI Podcast
              </button>
              <button 
                onClick={() => { stopAudio(); setShowHeader(true); setActiveTab('chat'); }}
                className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full text-[11px] font-bold transition-all text-center whitespace-nowrap ${activeTab === 'chat' ? 'bg-indigo-600 text-white shadow-md' : 'text-neutral-400 hover:text-white'}`}
              >
                💬 Sırça AI & Üretici
              </button>
              {lessonContext && (
                <button 
                  onClick={() => { stopAudio(); setShowHeader(true); setActiveTab('slides'); }}
                  className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full text-[11px] font-bold transition-all text-center whitespace-nowrap ${activeTab === 'slides' ? 'bg-indigo-600 text-white shadow-md' : 'text-neutral-400 hover:text-white'}`}
                >
                  📊 Ders Slaytları & AI Sanatı
                </button>
              )}
            </div>

            {/* Close button on desktop */}
            <button 
              onClick={() => { stopAudio(); onClose(); }} 
              className="hidden sm:flex w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 items-center justify-center text-neutral-400 hover:text-white transition-all shrink-0"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* --- FLASHCARDS TAB LAYOUT --- */}
        {activeTab === 'cards' && (
          <div className="flex-1 overflow-y-auto p-4 md:p-8 flex flex-col items-center justify-center bg-neutral-900">
            {cards.length === 0 ? (
              <div className="text-center p-6 bg-neutral-950 border border-neutral-800 rounded-2xl max-w-md w-full">
                <Brain className="mx-auto text-indigo-500 mb-4" size={48} />
                <p className="font-bold text-neutral-300 mb-4">Henüz çalışma kartınız bulunmuyor.</p>
                {!isReadOnly && (
                  <button onClick={() => setIsAdding(true)} className="bg-indigo-600 text-white px-6 py-2.5 rounded-full font-bold text-sm hover:bg-indigo-500 transition-all">
                    Yeni Kart Ekle & Başla
                  </button>
                )}
              </div>
            ) : (
              <div className="w-full max-w-lg flex flex-col items-center">
                <h3 className="text-center text-indigo-400 text-xs font-bold uppercase tracking-widest mb-2">
                  {cards[currentIndex].title || "Soru Kartı"}
                </h3>
                
                {/* 3D Flip Card Animation */}
                <div 
                  className="h-64 cursor-pointer w-full mb-6 perspective-1000 select-none" 
                  onClick={() => setIsFlipped(!isFlipped)}
                >
                  <motion.div
                    className="w-full h-full relative [transform-style:preserve-3d]"
                    initial={false}
                    animate={{ rotateY: isFlipped ? 180 : 0 }}
                    transition={{ duration: 0.6, type: 'spring', stiffness: 220, damping: 20 }}
                  >
                    {/* Front Face */}
                    <div className={`absolute inset-0 rounded-3xl p-6 flex flex-col justify-center items-center text-center backface-hidden border ${
                      cards[currentIndex].type === 'encrypted' 
                        ? 'bg-neutral-950 border-orange-500 text-orange-200 shadow-orange-500/10 shadow-lg' 
                        : cards[currentIndex].type === 'story'
                          ? 'bg-gradient-to-br from-neutral-900 via-neutral-900 to-violet-950/75 border-violet-500/70 text-violet-100 shadow-violet-500/10 shadow-xl'
                          : 'bg-neutral-800 border-neutral-700 text-white'
                    }`}>
                      {cards[currentIndex].type === 'encrypted' && (
                        <div className="w-12 h-12 rounded-full bg-orange-950 flex items-center justify-center text-orange-400 mb-4 border border-orange-800">
                          <Lock size={20} />
                        </div>
                      )}
                      {cards[currentIndex].type === 'story' && (
                        <div className="w-12 h-12 rounded-full bg-violet-950/80 flex items-center justify-center text-violet-400 mb-4 border border-violet-800 shadow-lg shadow-violet-500/10 animate-pulse">
                          <Sparkles size={20} className="text-violet-300" />
                        </div>
                      )}
                      {cards[currentIndex].type === 'story' && (
                        <span className="text-[9px] font-black uppercase text-violet-400 tracking-[0.25em] mb-2 select-none">Hafıza Sarayı</span>
                      )}
                      <p className="text-lg md:text-xl font-bold tracking-tight px-4 leading-relaxed">
                        {cards[currentIndex].front || cards[currentIndex].question || cards[currentIndex].title || 'Boş Kart'}
                      </p>
                      <p className="text-xs text-neutral-500 mt-6 animate-pulse">Çevirmek üzere üzerine dokun</p>
                    </div>

                    {/* Back Face */}
                    <div className={`absolute inset-0 rounded-3xl p-6 flex flex-col justify-center items-center text-center backface-hidden [transform:rotateY(180deg)] shadow-xl border ${
                      cards[currentIndex].type === 'story'
                        ? 'bg-gradient-to-tr from-violet-950/95 to-fuchsia-950/50 border-violet-600/80 text-violet-100'
                        : 'bg-gradient-to-br from-indigo-950/80 to-indigo-900/40 border-indigo-700 text-indigo-100'
                    }`}>
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-3 border ${
                        cards[currentIndex].type === 'story'
                          ? 'bg-violet-900 border-violet-600 text-violet-400'
                          : 'bg-indigo-900 border-indigo-700 text-indigo-400'
                      }`}>
                        {cards[currentIndex].type === 'story' ? <Sparkles size={18} /> : <Check size={18} />}
                      </div>
                      {cards[currentIndex].type === 'story' && (
                        <span className="text-[10px] font-black text-violet-300 uppercase tracking-widest mb-1 select-none">Unutulmaz Görsel Hikaye & Kodlama</span>
                      )}
                      <p className="text-md md:text-lg font-bold tracking-normal leading-relaxed px-4 max-h-[160px] overflow-y-auto">
                        {cards[currentIndex].back || cards[currentIndex].explanation || cards[currentIndex].description || cards[currentIndex].Cevap || 'Cevap bulunmuyor.'}
                      </p>
                    </div>
                  </motion.div>
                </div>

                {/* Navigation and Actions Row */}
                <div className="flex justify-between items-center w-full bg-neutral-950 border border-neutral-800 px-6 py-3 rounded-full mb-6">
                  <div className="flex items-center gap-4">
                    {(!isReadOnly || !!onDeleteCard) && (
                      <button 
                        onClick={() => deleteCard(cards[currentIndex].id)} 
                        className="w-10 h-10 rounded-full bg-neutral-900 hover:bg-red-950 border border-neutral-800 hover:border-red-800 text-neutral-400 hover:text-red-400 flex items-center justify-center transition-all"
                      >
                        <Trash2 size={18}/>
                      </button>
                    )}
                    <span className="text-xs font-mono font-bold text-neutral-400">
                      {currentIndex + 1} / {cards.length} KART
                    </span>
                  </div>

                  <button 
                    onClick={handleNext}
                    className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-2 rounded-full font-bold transition-all text-sm shadow-md"
                  >
                    Sıradaki Kart <RefreshCw size={14} />
                  </button>
                </div>

                {!isReadOnly && (
                  <button 
                    onClick={() => setIsAdding(true)} 
                    className="w-full py-3 bg-neutral-800 hover:bg-neutral-750 border border-neutral-700 rounded-full text-xs font-bold flex items-center justify-center gap-2 transition-all text-neutral-300"
                  >
                    <Plus size={14}/> Listene Yeni Soru Kartı Ekle
                  </button>
                )}
              </div>
            )}

            {/* Flashcard adding dialog modal overlay */}
            {isAdding && !isReadOnly && (
              <div className="absolute inset-0 bg-neutral-950/90 rounded-3xl p-6 z-10 flex flex-col justify-center items-center">
                <div className="bg-neutral-900 border border-neutral-800 p-6 rounded-3xl max-w-sm w-full flex flex-col gap-4">
                  <h3 className="font-bold text-lg text-white border-b border-neutral-800 pb-2">Yeni Kart Ekle</h3>
                  
                  <div>
                    <label className="text-xs font-mono text-neutral-400">Kart Başlığı / Konu</label>
                    <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="Örn: Sözel Mantık Hilesi" className="w-full mt-1 p-3 bg-neutral-950 border border-neutral-800 rounded-xl text-sm focus:border-indigo-500 outline-none text-white" />
                  </div>

                  <div>
                    <label className="text-xs font-mono text-neutral-400">Ön Yüz (Soru veya Kelime)</label>
                    <input value={newFront} onChange={e => setNewFront(e.target.value)} placeholder="Örn: Memur derece yükselmesi nedir?" className="w-full mt-1 p-3 bg-neutral-950 border border-neutral-800 rounded-xl text-sm focus:border-indigo-500 outline-none text-white" />
                  </div>

                  <div>
                    <label className="text-xs font-mono text-neutral-400">Arka Yüz (Cevap veya Açıklama)</label>
                    <textarea value={newBack} onChange={e => setNewBack(e.target.value)} placeholder="Örn: 3 yıllık hizmetini tamamlayan memur..." rows={3} className="w-full mt-1 p-3 bg-neutral-950 border border-neutral-800 rounded-xl text-sm focus:border-indigo-500 outline-none text-white resize-none" />
                  </div>

                  <div>
                    <label className="text-xs font-mono text-neutral-400">Kart Türü</label>
                    <select value={newType} onChange={e => setNewType(e.target.value as any)} className="w-full mt-1 p-3 bg-neutral-950 border border-neutral-800 rounded-xl text-sm focus:border-indigo-500 outline-none text-white cursor-pointer">
                      <option value="flashcard">Standart Soru / Flashcard</option>
                      <option value="encrypted">Şifreli Kilitleme (Dikkat Çekici)</option>
                      <option value="story">Hafıza Sarayı (Hikayeli Zihin Kartı)</option>
                    </select>
                  </div>

                  <div className="flex gap-3 mt-2 grid grid-cols-2">
                    <button onClick={() => setIsAdding(false)} className="py-2.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-xs font-bold transition-all">İptal</button>
                    <button onClick={addCard} className="py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all">Kaydet</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- PODCAST & AUDIO STUDY WORKSHOP TAB --- */}
        {activeTab === 'podcast' && (
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden bg-neutral-950">
            
            {/* Left Sidebar: Past Generated Podcasts list */}
            <div className={`w-full md:w-64 border-b md:border-b-0 md:border-r border-neutral-800 flex flex-col shrink-0 overflow-y-auto bg-neutral-900/60 p-4 ${activePodcast ? 'hidden md:flex' : 'flex'}`}>
              <div className="flex items-center gap-1.5 mb-4 px-1">
                <Music size={16} className="text-indigo-400" />
                <h4 className="text-xs font-mono font-bold uppercase text-neutral-400 tracking-wider">Kayıtlı Podcastleriniz</h4>
              </div>

              {workshopFilteredPodcasts.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-4 py-8 border border-dashed border-neutral-800 bg-neutral-950/40 rounded-2xl">
                  <Headphones size={28} className="text-neutral-600 mb-2 animate-bounce" />
                  <p className="text-xs text-neutral-500 font-medium">Kayıtlı podcast eğitimi bulunmuyor. Yeni bir tane üretin!</p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {workshopFilteredPodcasts.map(pod => (
                    <div 
                      key={pod.id}
                      onClick={() => { 
                        stopAudio(); 
                        setActivePodcast(pod); 
                        setActiveTurnIndex(0); 
                        setIsPlaying(true);
                        isPlayingRef.current = true;
                        setTimeout(() => {
                          playTurn(0);
                        }, 250);
                      }}
                      className={`p-3 rounded-xl cursor-pointer border text-left transition-all ${activePodcast?.id === pod.id ? 'bg-indigo-950/80 border-indigo-700 shadow-md shadow-indigo-600/5' : 'bg-neutral-900 border-neutral-850 hover:bg-neutral-800'}`}
                    >
                      <div className="flex justify-between items-start gap-1">
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${pod.speakerCount === 2 ? 'bg-indigo-900 text-indigo-300' : 'bg-emerald-900 text-emerald-300'}`}>
                          {pod.speakerCount === 2 ? "2 Kişi (Podcast)" : "1 Kişi (Anlatım)"}
                        </span>
                        <button 
                          onClick={(e) => deletePodcast(pod.id, e)}
                          className="p-1 rounded hover:bg-neutral-800 text-neutral-500 hover:text-red-400"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <h5 className="font-bold text-xs text-neutral-200 mt-1.5 line-clamp-2">{pod.title}</h5>
                      <p className="text-[10px] text-neutral-500 font-mono mt-2">{pod.createdAt}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right main canvas area */}
            <div className="flex-1 flex flex-col overflow-y-auto md:overflow-hidden bg-neutral-950 p-4 md:p-6 justify-between">
              
              {/* IF PODCAST IS CURRENTLY IN MEMORY AND LOADED: Spotify-style Player UI & Karaoke Scrolling dialogue */}
              {activePodcast ? (
                <div className="flex-1 flex flex-col justify-between md:overflow-hidden gap-4">
                  
                  {/* Premium Compact Player Box */}
                  <div className="bg-neutral-900 border border-neutral-800 p-4 rounded-3xl flex flex-col gap-3 shadow-lg shrink-0 w-full mb-0">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                      {/* Album / Podcast Cover Disc and Title */}
                      <div className="flex items-center gap-4 flex-1 min-w-0 w-full hover:bg-neutral-800/20 rounded-xl p-1 transition-colors">
                        <div className="relative shrink-0">
                          <div className={`w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-gradient-to-tr from-indigo-800 via-indigo-600 to-purple-600 flex items-center justify-center text-white shadow-md relative overflow-hidden ${isPlaying ? 'animate-pulse' : ''}`}>
                            <Headphones size={24} className={isPlaying ? 'scale-110 transition-transform' : 'transition-transform'} />
                            {isPlaying && (
                              <div className="absolute inset-0 flex items-end justify-center pb-2 gap-[2px]">
                                <span className="w-1 h-3 bg-white/70 animate-music-bar-1 rounded-sm"></span>
                                <span className="w-1 h-5 bg-white/70 animate-music-bar-2 rounded-sm"></span>
                                <span className="w-1 h-4 bg-white/70 animate-music-bar-3 rounded-sm"></span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Title & Description details */}
                        <div className="flex-1 text-left min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <h4 className="font-black text-sm md:text-base text-white tracking-tight line-clamp-1 flex-1">{activePodcast.title}</h4>
                            <div className="hidden sm:flex items-center px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/20 rounded-md shrink-0">
                              <span className="text-[9px] font-black uppercase tracking-widest text-emerald-400">✓ Kaydedildi</span>
                            </div>
                          </div>
                          <p className="text-xs text-neutral-400 line-clamp-2 leading-relaxed flex items-center justify-between">
                            <span>{activePodcast.description}</span>
                            <span className="sm:hidden text-[9px] font-black uppercase tracking-widest text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-md px-1.5 py-0.5 shrink-0 ml-2">✓ Kaydedildi</span>
                          </p>
                        </div>
                      </div>

                      {/* Speed controller pills */}
                      <div className="flex flex-row items-center sm:flex-col sm:items-end justify-between w-full sm:w-auto shrink-0 select-none bg-neutral-950 sm:bg-transparent p-2 sm:p-0 rounded-xl border border-neutral-800 sm:border-none">
                        <span className="text-[9px] md:text-[10px] font-mono font-bold text-neutral-500 uppercase tracking-wide">Hız</span>
                        <div className="flex items-center bg-neutral-900 border border-neutral-800 p-0.5 rounded-full overflow-x-auto no-scrollbar">
                          {[0.8, 1.0, 1.25, 1.5, 2.0].map(speed => (
                            <button
                              key={speed}
                              onClick={() => changeSpeed(speed)}
                              className={`px-2 py-1 md:px-2.5 md:py-1 rounded-full text-[9px] md:text-[10px] font-mono font-black whitespace-nowrap transition-colors ${playbackSpeed === speed ? 'bg-indigo-600 text-white shadow-sm' : 'text-neutral-400 hover:text-white hover:bg-neutral-800'}`}
                            >
                              {speed === 1.0 ? '1x' : `${speed}x`}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Active Sentez Modu Pill Selector inside Player Box */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-t border-b border-neutral-800/40 py-1.5 gap-2">
                      <div className="flex items-center gap-1.5 select-none shrink-0">
                        <span className="text-[9px] md:text-[10px] font-mono font-bold text-neutral-400 uppercase tracking-wider flex items-center gap-1">
                          <Settings size={11} /> SESLENDİRME SEÇİMİ:
                        </span>
                        <div className="flex bg-neutral-950 p-0.5 rounded-md border border-neutral-850">
                          <button
                            type="button"
                            onClick={() => { setVoiceSynthesisMode('system'); stopAudio(); }}
                            className={`px-2 py-0.5 rounded text-[9px] font-extrabold transition-all ${voiceSynthesisMode === 'system' ? 'bg-indigo-650 text-white' : 'text-neutral-500 hover:text-neutral-300'}`}
                          >
                            Cihaz Sesi
                          </button>
                          <button
                            type="button"
                            onClick={() => { setVoiceSynthesisMode('ai'); stopAudio(); }}
                            className={`px-2 py-0.5 rounded text-[9px] font-extrabold transition-all ${voiceSynthesisMode === 'ai' ? 'bg-indigo-650 text-white' : 'text-neutral-500 hover:text-neutral-300'}`}
                          >
                            SırçaLM (Gerçekçi)
                          </button>
                        </div>
                      </div>

                      {/* Display active status or loading indicator */}
                      <div className="text-[10px] font-mono flex items-center gap-1.5 w-full sm:w-auto justify-end">
                        {isFetchingAiVoice ? (
                          <div className="flex items-center gap-1 text-indigo-400 font-bold animate-pulse shrink-0">
                            <Loader2 className="animate-spin" size={10} />
                            <span>AI Sentezleniyor (SırçaLM)...</span>
                          </div>
                        ) : voiceSynthesisMode === 'ai' ? (
                          <span className="text-emerald-400 bg-emerald-950/20 px-2 py-0.5 rounded border border-emerald-900/30 font-bold shrink-0">
                            ✨ SırçaLM Canlı Ses Aktif
                          </span>
                        ) : (
                          <span className="text-indigo-400 bg-indigo-950/20 px-2 py-0.5 rounded border border-indigo-900/30 font-bold shrink-0">
                            Cihaz Sentezi
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Sound waves visualization during play & Progress slider */}
                    <div className="flex items-center gap-3">
                      <span className="text-[10px] font-mono text-neutral-500">{activeTurnIndex + 1}</span>
                      <div className="flex-1 h-1.5 bg-neutral-800 rounded-full overflow-hidden relative border border-neutral-850">
                        <div 
                          className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-300" 
                          style={{ width: `${activePodcast.dialogue.length > 0 ? ((activeTurnIndex + 1) / activePodcast.dialogue.length) * 100 : 0}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-indigo-400 font-bold">TOTAL {activePodcast.dialogue.length} TUR</span>
                    </div>

                    {/* Integrated audio control buttons */}
                    <div className="flex items-center justify-between mt-1">
                      <button 
                        onClick={() => { stopAudio(); setActivePodcast(null); }}
                        className="text-xs font-black text-neutral-400 hover:text-white flex items-center gap-1 bg-neutral-950 px-3 py-1.5 rounded-full border border-neutral-850 hover:bg-neutral-800 transition-all font-mono"
                      >
                        ← YENİ ÜRETİM
                      </button>

                      {/* Center Players */}
                      <div className="flex items-center gap-3">
                        <button 
                          onClick={handleSkipBack}
                          disabled={activeTurnIndex <= 0}
                          className="w-8 h-8 rounded-full bg-neutral-850 border border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700 flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                        >
                          <SkipBack size={16} />
                        </button>
                        
                        <button 
                          onClick={togglePlayPause}
                          className="w-11 h-11 rounded-full bg-indigo-600 text-white flex items-center justify-center hover:bg-indigo-500 shadow-md shadow-indigo-600/20 active:scale-95 transition-all"
                        >
                          {isPlaying ? <Pause size={20} className="fill-white" /> : <Play size={20} className="fill-white translate-x-0.5" />}
                        </button>

                        <button 
                          onClick={handleSkipForward}
                          disabled={activeTurnIndex >= activePodcast.dialogue.length - 1}
                          className="w-8 h-8 rounded-full bg-neutral-850 border border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700 flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                        >
                          <SkipForward size={16} />
                        </button>
                      </div>

                      <button 
                        onClick={stopAudio}
                        className="w-8 h-8 rounded-full bg-neutral-850 border border-neutral-800 text-neutral-400 hover:text-red-400 hover:border-red-900/50 flex items-center justify-center transition-all"
                      >
                        <Square size={14} className="fill-current" />
                      </button>
                    </div>
                  </div>

                  {/* Transcript area (Double scrolling list of conversational dialogue turns) */}
                  <div className="flex-1 min-h-[320px] md:min-h-0 overflow-y-auto bg-neutral-900/40 border border-neutral-800 rounded-3xl p-4 flex flex-col gap-4 relative mb-0">
                    <div className="absolute top-3 left-1/2 transform -translate-x-1/2 bg-neutral-950/90 border border-neutral-800 rounded-full px-4 py-1 flex items-center gap-1.5 z-10 pointers-none shadow-md shadow-black/40">
                      <Volume2 size={12} className="text-indigo-400 animate-pulse" />
                      <span className="text-[10px] font-mono font-bold tracking-tight text-neutral-300">DERS SESLENDİRME TRANSKRİPTİ (TIKLAYIP ATLAYABİLİRSİNİZ)</span>
                    </div>

                    <div className="flex flex-col gap-4 mt-6 pt-2">
                      {activePodcast.dialogue.map((turn, index) => {
                        const isSpeakingThis = activeTurnIndex === index;
                        const isSpeakerA = turn.speakerId === 'A';
                        
                        return (
                          <div 
                            id={`dialogue-turn-${index}`}
                            key={index}
                            onClick={() => { setIsPlaying(true); isPlayingRef.current = true; playTurn(index); }}
                            className={`flex flex-col max-w-[85%] rounded-3xl p-4 cursor-pointer text-left transition-all ${isSpeakingThis ? 'border border-indigo-500 shadow-md ring-2 ring-indigo-500/15 bg-neutral-900 shadow-indigo-500/5' : 'bg-neutral-900/90 hover:bg-neutral-800 border border-transparent'} ${isSpeakerA ? 'self-start rounded-tl-sm' : 'self-end rounded-tr-sm'}`}
                          >
                            <div className="flex items-center gap-1.5 mb-1 bg-neutral-950/40 py-1 px-2.5 rounded-full w-fit">
                              <span className={`w-2 h-2 rounded-full ${isSpeakerA ? 'bg-indigo-500 shadow-indigo-500/50 shadow' : 'bg-orange-500 shadow-orange-500/50 shadow'} ${isSpeakingThis ? 'animate-ping' : ''}`} />
                              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-300">
                                {turn.speakerName}
                              </span>
                              <span className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded ${turn.type === 'verbatim' ? 'bg-indigo-950 text-indigo-300' : 'bg-orange-950 text-orange-300'}`}>
                                {turn.type === 'verbatim' ? 'KANUN OKUMA' : 'SÖZEL SENTEZ / TÜYOLAR'}
                              </span>
                            </div>
                            <p className={`text-xs md:text-sm leading-relaxed px-1 ${isSpeakingThis ? 'text-indigo-200 font-extrabold' : 'text-neutral-300'}`}>
                              {turn.text}
                            </p>
                          </div>
                        );
                      })}
                      <div ref={transcriptBottomRef} />
                    </div>
                  </div>

                </div>
              ) : (
                
                /* INPUT / SETUP SCREEN FOR THE PODCAST */
                <div className="flex-1 flex flex-col justify-between overflow-y-auto pr-1 text-left">
                  
                  {/* Top quick instructions */}
                  <div className="bg-neutral-900/80 border border-neutral-800 rounded-3xl p-4 sm:p-5 mb-4 shadow flex gap-4">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-950 border border-indigo-800 flex items-center justify-center text-indigo-400 shrink-0">
                      <Sparkles size={20} className="animate-pulse" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-neutral-100 flex items-center gap-1.5">Maddeleri & Kelimeleri Sesli Podcast'e Dönüştürün!</h4>
                      <p className="text-xs text-neutral-400 leading-relaxed mt-1">
                        Buraya fıkra fıkra kanun, ders özeti veya kelimeler girin. Yapay zekamız (<b>Mert Hoca & Deniz</b>) fıkraları cümle cümle okuyarak, ardına şifreler veren heyecanlı, akılda kalıcı bir sesli sınav muhabbeti hazırlayacaktır.
                      </p>
                    </div>
                  </div>

                  {/* Input area & prefil & file drop container */}
                  <div className="flex-1 flex flex-col gap-4">
                    
                    {/* Floating trigger tools */}
                    <div className="flex flex-col gap-3 bg-neutral-900 border border-neutral-800 p-4 rounded-3xl">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
                          <span className="text-[10px] font-mono font-bold text-neutral-400 uppercase tracking-widest">ÇALIŞMA VERİSİ GİRİŞİ PANELİ</span>
                        </div>
                        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                          {lessonContext && (
                            <button 
                              onClick={prefillFromLesson}
                              type="button"
                              className="flex-1 sm:flex-none justify-center bg-indigo-950/80 text-indigo-300 hover:bg-indigo-900 border border-indigo-800 px-3 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-all outline-none"
                            >
                              <Brain size={12} /> DERSİNİ PRE-FILL ET
                            </button>
                          )}
                          <button 
                            onClick={pasteFromClipboard}
                            type="button"
                            className="flex-1 sm:flex-none justify-center bg-emerald-950/80 text-emerald-300 hover:bg-emerald-900 border border-emerald-800 px-3 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-all outline-none"
                          >
                            📋 PANODAN METİN YAPIŞTIR
                          </button>
                          <button
                            onClick={toggleRecording}
                            disabled={isTranscribing}
                            type="button"
                            className={`flex-1 sm:flex-none justify-center px-3 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-all outline-none border ${
                              isRecording 
                                ? 'bg-red-500/20 shadow-[0_0_15px_rgba(239,68,68,0.5)] border-red-500/50 text-red-400 animate-pulse'
                                : 'bg-rose-950/80 border-rose-800 text-rose-300 hover:bg-rose-900'
                            }`}
                          >
                            {isTranscribing ? (
                              <><Loader2 size={12} className="animate-spin" /> İŞLENİYOR</>
                            ) : isRecording ? (
                              <><Square size={12} fill="currentColor" /> KAYDI BİTİR</>
                            ) : (
                              <><Mic size={12} /> SESLİ NOT KAYDET</>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* File OCR and Upload Zone */}
                      <div className="pt-3 border-t border-neutral-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                        <label className="bg-neutral-950 hover:bg-neutral-850 border border-neutral-800 text-neutral-300 px-4 py-2.5 rounded-xl text-[10px] font-bold flex items-center justify-center gap-2 cursor-pointer select-none transition-all sm:w-auto text-center">
                          <Upload size={12} /> DOSYADAN OKU (PDF/TXT/GÖRSEL)
                          <input type="file" onChange={handleFileUpload} accept=".txt,.pdf,.png,.jpg,.jpeg" className="hidden" />
                        </label>

                        {/* OCR SWITH CONTROLLER */}
                        <div className="flex items-center justify-between bg-neutral-950/60 p-2 rounded-xl border border-neutral-800 px-3 shadow-inner flex-1 max-w-full sm:max-w-xs">
                          <div className="flex flex-col text-left">
                            <span className="text-[9px] font-mono font-extrabold text-indigo-400 tracking-wider">YAPAY ZEKA VISION (OCR)</span>
                            <span className="text-[9px] text-neutral-400">Zor Pdf & Görselleri Optik Çözümle</span>
                          </div>
                          
                          <button
                            type="button"
                            onClick={() => setUseOCR(!useOCR)}
                            className={`w-9 h-5 rounded-full flex items-center p-0.5 cursor-pointer transition-colors duration-300 ${useOCR ? 'bg-indigo-650 justify-end' : 'bg-neutral-800 justify-start'}`}
                          >
                            <span className="w-3.5 h-3.5 bg-white rounded-full shadow-sm" />
                          </button>
                        </div>
                      </div>

                      {useOCR ? (
                        <div className="text-[10px] bg-indigo-950/40 border border-indigo-900 text-indigo-300 p-2.5 rounded-xl text-left flex items-start gap-1.5 mt-1">
                          <Sparkles size={12} className="text-indigo-400 shrink-0 mt-0.5 animate-pulse" />
                          <p>
                            <b>OCR Çözümleme Aktif</b>: Taranmış veya zor dökümanları, soru resimlerini ve kanun maddeleri içeren ekran görüntülerini yüklediğinizde, en gelişmiş Gemini Vision modellerimiz metinleri satır satır okur.
                          </p>
                        </div>
                      ) : (
                        <div className="text-[9px] text-neutral-500 text-left px-1">
                          💡 Dilerseniz zor PDF'ler veya ekran görüntüleri için <b>Yapay Zeka Vision (OCR)</b> özelliğini sağdan açabilirsiniz.
                        </div>
                      )}
                    </div>

                    {/* Text Field block */}
                    <div className="flex-1 relative border border-neutral-850 bg-neutral-950 rounded-3xl p-1 min-h-[140px] flex flex-col justify-between">
                      <textarea
                        value={podcastText}
                        onChange={e => setPodcastText(e.target.value)}
                        placeholder="Kanun fıkraları, ders notları veya kopyalamak istediğiniz kanun maddelerini buraya yapıştırın veya yazın... (Yukarıdaki 'Panodan Metin Yapıştır' veya 'Dosyadan Oku' butonlarını da kullanabilirsiniz!)"
                        className="w-full flex-1 p-3 bg-transparent outline-none focus:ring-0 text-xs md:text-sm text-neutral-300 leading-relaxed resize-none h-full"
                      />
                      <div className="px-3 py-1.5 border-t border-neutral-900 flex justify-between items-center text-[9px] font-mono text-neutral-500">
                        <span>METİN BOYUTU: {podcastText.length} / 100.000 KARAKTER</span>
                        <span className={podcastText.length > 100000 ? "text-rose-500 font-extrabold" : "text-neutral-500"}>
                          {podcastText.length > 100000 ? "⚠️ SINIR AŞILDI!" : "GÜVENLİ LİMİT"}
                        </span>
                      </div>
                    </div>

                    {/* Format controls panel (Single versus team modes & Voice synthesizers) */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      
                      {/* Left: format settings */}
                      <div className="bg-neutral-900 border border-neutral-850 p-4 rounded-3xl flex flex-col gap-2 text-left">
                        <span className="text-[10px] font-mono font-bold text-neutral-500 uppercase tracking-widest flex items-center gap-1"><Headphones size={12} /> KONUŞMACI YAPISI KURALI</span>
                        
                        <div className="grid grid-cols-2 bg-neutral-950 p-0.5 rounded-full border border-neutral-850 mt-1">
                          <button 
                            type="button"
                            onClick={() => setSpeakerCount(1)}
                            className={`py-2 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${speakerCount === 1 ? 'bg-indigo-600 text-white shadow' : 'text-neutral-400 hover:text-white'}`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                            1 Kişilik (Mert Hoca)
                          </button>
                          
                          <button 
                            type="button"
                            onClick={() => setSpeakerCount(2)}
                            className={`py-2 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${speakerCount === 2 ? 'bg-indigo-600 text-white shadow' : 'text-neutral-400 hover:text-white'}`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                            2 Kişilik (Deniz & Mert)
                          </button>
                        </div>
                        <p className="text-[10px] text-neutral-500 leading-relaxed mt-1">
                          {speakerCount === 2 
                            ? "Deniz kanun fıkrasını resmi ve kelimesi kelimesine okur, hemen ardından Mert Hoca mikrofonu devralıp samimi ders tüyoları verir."
                            : "Mert Hoca tek başına önce fıkrayı verbatim okur, ardından kendi kendine sanki karşısında siz varmışsınız gibi analiz edip anlatır."
                          }
                        </p>
                      </div>

                      {/* Center: Voice production quality standard */}
                      <div className="bg-neutral-900 border border-neutral-850 p-4 rounded-3xl flex flex-col gap-2 text-left">
                        <span className="text-[10px] font-mono font-bold text-neutral-500 uppercase tracking-widest flex items-center gap-1">
                          <Volume2 size={12} /> SES ÜRETİM STANDARDI
                        </span>
                        
                        <div className="grid grid-cols-2 bg-neutral-950 p-0.5 rounded-full border border-neutral-850 mt-1">
                          <button 
                            type="button"
                            onClick={() => { setVoiceSynthesisMode('system'); stopAudio(); }}
                            className={`py-2 rounded-full text-[10px] font-bold flex flex-col items-center justify-center transition-all ${voiceSynthesisMode === 'system' ? 'bg-indigo-650 text-white shadow' : 'text-neutral-400 hover:text-white'}`}
                          >
                            <span>Cihaz Sesleri</span>
                            <span className="text-[8px] opacity-75 font-normal">(Hızlı & Ücretsiz)</span>
                          </button>
                          
                          <button 
                            type="button"
                            onClick={() => { setVoiceSynthesisMode('ai'); stopAudio(); }}
                            className={`py-2 rounded-full text-[10px] font-bold flex flex-col items-center justify-center transition-all ${voiceSynthesisMode === 'ai' ? 'bg-indigo-650 text-white shadow' : 'text-neutral-400 hover:text-white'}`}
                          >
                            <span>Yapay Zeka (AI)</span>
                            <span className="text-[8px] opacity-75 font-normal">(SırçaLM Ses)</span>
                          </button>
                        </div>
                        <p className="text-[10px] text-neutral-500 leading-relaxed mt-1">
                          {voiceSynthesisMode === 'ai' 
                            ? "Gerçek canlı insanlar konuşuyormuş gibi, nefes alan ve kelime vurguları olan ultra-realistik stüdyo ses kalitesi üretir."
                            : "Cihazınızın dahili Türkçe sentezleyicisini kullanır. Kota harcamaz, anında seslendirir fakat robotik tondadır."
                          }
                        </p>
                      </div>

                      {/* Right: advanced selection */}
                      <div className="bg-neutral-900 border border-neutral-850 p-4 rounded-3xl flex flex-col gap-2 text-left">
                        <span className="text-[10px] font-mono font-bold text-neutral-500 uppercase tracking-widest flex items-center gap-1"><Settings size={12} /> MODEL ENTEGRASYONU</span>
                        <select 
                          value={selectedModel}
                          onChange={e => setSelectedModel(e.target.value)}
                          className="w-full mt-1.5 p-3 bg-neutral-950 border border-neutral-800 rounded-2xl text-[11px] font-mono font-bold outline-none text-white focus:border-indigo-600 cursor-pointer"
                        >
                          {UPLOADER_MODELS.map(m => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.desc})
                            </option>
                          ))}
                        </select>
                        <p className="text-[10px] text-neutral-500 leading-relaxed mt-1">
                          Bizim sistemimizdeki akıllı ses sentezleme scriptleri, seçeceğiniz gelişmiş modellerimiz vasıtasıyla yüksek derecede doğal ve sınav odaklı yazılır.
                        </p>
                      </div>

                    </div>

                    {/* Yapay Zeka Özel Komut Giriş Alanı */}
                    <div className="bg-neutral-900 border border-neutral-850 p-4 rounded-3xl flex flex-col gap-2 text-left mt-1">
                      <span className="text-[10px] font-mono font-bold text-neutral-400 uppercase tracking-widest flex items-center gap-1.5">
                        <Sparkles size={12} className="text-purple-400" /> YAPAY ZEKA PODCAST ÖZEL TALİMATLARI / KOMUTLARI (OPSİYONEL)
                      </span>
                      <p className="text-[9px] text-neutral-500 leading-relaxed mb-1">
                        Podcast veya anlatım oluşturulmadan önce yapay zekanın tarzını, odaklanacağı konuları veya yapacağı esprileri özelleştirecek ek komutlar girin:
                      </p>
                      <textarea
                        value={customPodcastRules}
                        onChange={e => setCustomPodcastRules(e.target.value)}
                        placeholder="Örn: 'Mert Hoca çok daha esprili ve neşeli olsun, her fıkradan sonra akılda kalıcı bir sınav şifresi (kodlama) versin. Önemli süreleri vurgulasın...'"
                        className="w-full h-20 p-3 bg-neutral-950 border border-neutral-800 focus:border-indigo-600 rounded-2xl text-xs text-neutral-300 placeholder-neutral-600 outline-none resize-none transition-all"
                      />
                      
                      {/* En Popüler Özel Komut Tavsiyeleri (Pills) */}
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const val = "Mert Hoca çok daha esprili, dinamik ve neşeli olsun.";
                            setCustomPodcastRules(prev => prev.includes(val) ? prev : (prev ? `${prev}\n${val}` : val));
                          }}
                          className="px-2 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-850 text-[10px] text-neutral-400 border border-neutral-800 hover:border-indigo-900 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          🎭 Çok Esprili Olsun
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const val = "Sırf ÖSYM sınav taktiklerine, şifrelerine ve pratik kodlamalara odaklansın.";
                            setCustomPodcastRules(prev => prev.includes(val) ? prev : (prev ? `${prev}\n${val}` : val));
                          }}
                          className="px-2 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-850 text-[10px] text-neutral-400 border border-neutral-800 hover:border-indigo-900 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          💡 Sınav Şifreleri / Kodlama
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const val = "Her kanun fıkrasından sonra Mert Hoca günlük hayattan akılda kalıcı, somut bir örnek versin.";
                            setCustomPodcastRules(prev => prev.includes(val) ? prev : (prev ? `${prev}\n${val}` : val));
                          }}
                          className="px-2 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-850 text-[10px] text-neutral-400 border border-neutral-800 hover:border-indigo-900 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          🏙️ Günlük Hayat Örnekleri
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const val = "Deniz, Mert Hoca'yı zorlayacak şekilde 'ÖSYM adayları buradan nasıl düşürür?' gibi provokatif sorular sorsun.";
                            setCustomPodcastRules(prev => prev.includes(val) ? prev : (prev ? `${prev}\n${val}` : val));
                          }}
                          className="px-2 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-850 text-[10px] text-neutral-400 border border-neutral-800 hover:border-indigo-900 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          ❓ Provokatif Sorular
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const val = "Daha hızlı, pratik ve seri bir anlatım tarzı benimsensin.";
                            setCustomPodcastRules(prev => prev.includes(val) ? prev : (prev ? `${prev}\n${val}` : val));
                          }}
                          className="px-2 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-850 text-[10px] text-neutral-400 border border-neutral-800 hover:border-indigo-900 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          ⚡ Akıcı & Seri Özet
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Processing triggers or status messages */}
                  <div className="mt-5 text-center flex flex-col items-center">
                    {parsingStatus && (
                      <div className="text-xs bg-neutral-900 border border-neutral-800 text-indigo-400 px-4 py-2 rounded-full font-mono mb-4 flex items-center gap-2 justify-center w-full max-w-sm">
                        <Loader2 className="animate-spin shrink-0" size={14} />
                        <span className="truncate">{parsingStatus}</span>
                      </div>
                    )}

                    <button
                      onClick={() => generatePodcast(undefined, true)}
                      disabled={!hasAiAccess || isGenerating || !podcastText.trim()}
                      className="w-full max-w-sm py-4 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-full font-black text-sm flex items-center justify-center gap-2 hover:from-indigo-500 hover:to-purple-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:scale-103 shadow-lg shadow-indigo-600/10 transition-all uppercase tracking-wider"
                      title={hasAiAccess ? "Yapay Zeka Podcasti Başlat" : "Yapay Zeka Kilitli (Yönetici İzni Gerekli)"}
                    >
                      {isGenerating ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          PODCAST YAPILANDIRILIYOR...
                        </>
                      ) : !hasAiAccess ? (
                        <>
                          <Lock size={16} />
                          Yapay Zeka Podcast (Kilitli)
                        </>
                      ) : (
                        <>
                          <Sparkles size={16} />
                          Yapay Zeka Podcasti Başlat!
                        </>
                      )}
                    </button>
                  </div>

                </div>
              )}

            </div>

          </div>
        )}

        {/* --- SIRÇA AI & QUESTGEN TAB LAYOUT --- */}
        {activeTab === 'chat' && (
          <div className="flex-1 flex flex-col overflow-hidden lg:flex-row bg-neutral-950/20">
            {/* Mobile-only Sub-tab Toggle Bar */}
            <div className={`lg:hidden shrink-0 ${
              showHeader
                ? 'block border-b border-neutral-850 p-2.5 bg-neutral-900 shadow-md'
                : 'hidden'
            }`}>
              <div className="flex gap-2 select-none w-full">
                <button
                  type="button"
                  onClick={() => setChatActiveSubTab('chat')}
                  className={`flex-1 py-2.5 text-center text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    chatActiveSubTab === 'chat'
                      ? 'bg-indigo-600 text-white shadow-lg'
                      : 'text-neutral-400 hover:text-white bg-neutral-950/40 border border-neutral-800/50'
                  }`}
                >
                  💬 Sırça AI Sohbet
                </button>
                <button
                  type="button"
                  onClick={() => setChatActiveSubTab('settings')}
                  className={`flex-1 py-2.5 text-center text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    chatActiveSubTab === 'settings'
                      ? 'bg-indigo-600 text-white shadow-lg'
                      : 'text-neutral-400 hover:text-white bg-neutral-950/40 border border-neutral-800/50'
                  }`}
                >
                  ⚙️ Sınav ve Soru Ayarları
                </button>
              </div>
            </div>

            {/* Left Column: Sırça AI Chat Room */}
            <div className={`flex-1 flex flex-col overflow-hidden relative border-r border-neutral-800/50 ${
              chatActiveSubTab === 'chat' ? 'flex' : 'hidden lg:flex'
            }`}>
              
              {/* Chat Session Indicator */}
              <div className="bg-neutral-900/60 p-3 px-4 border-b border-neutral-850 flex items-center justify-between shrink-0 select-none">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-[10px] font-mono font-black uppercase text-indigo-400 tracking-wider">Sırça AI Canlı Sohbet</span>
                  </div>
                  {chatMessages.length > 1 && (
                    <button
                      type="button"
                      onClick={handleClearChatHistory}
                      className="px-2 py-0.5 bg-red-950/40 hover:bg-rose-900/40 border border-rose-900/40 text-rose-400 hover:text-white text-[8px] uppercase font-black tracking-wider rounded-md hover:scale-103 active:scale-97 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                    >
                      <Trash2 size={8} /> Sohbeti Temizle
                    </button>
                  )}
                </div>
                {lessonContext?.title && (
                  <span className="text-[10px] bg-indigo-950/80 text-indigo-300 font-bold px-2 py-0.5 rounded-full border border-indigo-900 truncate max-w-xs">
                    Konu: {lessonContext.title}
                  </span>
                )}
              </div>

              {/* Chat Message History */}
              <div 
                ref={scrollChatRef}
                onScroll={handleChatScroll}
                onTouchStart={registerUserScrollInteraction}
                onTouchMove={registerUserScrollInteraction}
                onWheel={registerUserScrollInteraction}
                onMouseDown={registerUserScrollInteraction}
                className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4"
              >
                {chatMessages.map(msg => (
                  <div 
                    key={msg.id}
                    className={`flex items-start gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role !== 'user' && (
                      <div className="w-8 h-8 rounded-full bg-indigo-950 border border-indigo-800 flex items-center justify-center text-indigo-400 shrink-0 select-none">
                        <Bot size={15} />
                      </div>
                    )}

                    <div className="flex flex-col max-w-[80%]">
                      <div className={`p-3.5 rounded-2xl text-xs leading-relaxed select-text whitespace-pre-line ${
                        msg.role === 'user' 
                          ? 'bg-indigo-600 text-white rounded-tr-none' 
                          : 'bg-neutral-900 border border-neutral-800 text-neutral-200 rounded-tl-none'
                      }`}>
                        {msg.text}

                        {/* Attached images sent inside bubbles */}
                        {msg.images && msg.images.length > 0 && (
                          <div className="mt-3.5 grid grid-cols-2 gap-2">
                            {msg.images.map(img => (
                              <div key={img.id} className="relative rounded-lg overflow-hidden border border-white/10 aspect-video select-none">
                                <img 
                                  src={img.url} 
                                  alt={img.name} 
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover" 
                                />
                              </div>
                            ))}
                          </div>
                        )}

                        {msg.testId && (
                          <div className="mt-3 bg-neutral-950 border border-neutral-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 select-none">
                            <div className="flex items-center gap-2.5 text-left">
                              <div className="w-8 h-8 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                                <Sparkles size={14} className="animate-pulse" />
                              </div>
                              <div>
                                <p className="text-[10px] sm:text-xs font-black uppercase text-indigo-300 tracking-wider">İnteraktif Testiniz Hazır!</p>
                                <p className="text-[9px] text-neutral-400 mt-0.5">Sohbet kriterlerinizle hazırlanan testi hemen başlatın.</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (onTestGenerated && msg.testId) {
                                  onTestGenerated(msg.testId);
                                }
                              }}
                              className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-[9px] sm:text-[10px] tracking-wider uppercase rounded-lg shadow-md hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Play size={10} fill="currentColor" /> Testi Çözmeye Başla
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-4 mt-1 select-none">
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg.id)}
                          className="text-[8px] text-neutral-600 hover:text-rose-400 font-black tracking-wider uppercase transition-all cursor-pointer flex items-center gap-0.5 opacity-50 hover:opacity-100"
                          title="Bu mesajı sil"
                        >
                          <Trash2 size={8} /> Sil
                        </button>
                        <span className="text-[8px] text-neutral-500 font-mono">
                          {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    </div>

                    {msg.role === 'user' && (
                      <div className="w-8 h-8 rounded-full bg-indigo-950 border border-indigo-800 flex items-center justify-center text-indigo-200 shrink-0 select-none">
                        <User size={15} />
                      </div>
                    )}
                  </div>
                ))}

                {isChatGenerating && (
                  <div className="flex items-start gap-3 justify-start select-none">
                    <div className="w-8 h-8 rounded-full bg-indigo-950 border border-indigo-800 flex items-center justify-center text-indigo-400 shrink-0">
                      <Loader2 size={13} className="animate-spin" />
                    </div>
                    <div className="bg-neutral-900/60 border border-neutral-850 p-3 py-2 rounded-2xl rounded-tl-none flex items-center gap-2">
                      <span className="w-1.5 h-1.5 bg-neutral-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 bg-neutral-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 bg-neutral-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                )}
              </div>

              {/* Message Typing and Attach Zone */}
              <div className="p-4 border-t border-neutral-850/80 bg-neutral-900/40 shrink-0">
                {/* Attached Image Previews */}
                {chatUploadedImages.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-3 bg-neutral-950 border border-neutral-850/60 p-2 rounded-xl select-none">
                    {chatUploadedImages.map(img => (
                      <div key={img.id} className="relative w-12 h-12 rounded-lg overflow-hidden border border-neutral-800 shrink-0 group">
                        <img src={img.url} alt={img.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeChatUploadedImage(img.id)}
                          className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-rose-500 transition-opacity"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Main Input Form with anonymous configuration (Rule 9) */}
                <form 
                  autoComplete="off"
                  onSubmit={handleSendChatMessage}
                  className="flex items-center gap-2.5"
                >
                  <label className="w-10 h-10 rounded-xl bg-neutral-950 border border-neutral-800 flex items-center justify-center text-neutral-400 hover:text-white transition-colors cursor-pointer select-none shrink-0 hover:border-indigo-600/40">
                    <Image size={16} />
                    <input 
                      type="file" 
                      ref={chatFileInputRef}
                      onChange={handleChatImageUpload} 
                      accept="image/*" 
                      className="hidden" 
                    />
                  </label>

                  <input
                    type="text"
                    id="anon_id_field"
                    name="anon_input_field"
                    autoComplete="off"
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    placeholder={hasAiAccess ? "Sırça AI'a test kurallarınızı yazın (Örn: 20 soru TYT Kimya)..." : "Yapay Zeka kilitli (Yönetici izni gereklidir)..."}
                    className="flex-1 bg-neutral-950 border border-neutral-800 focus:border-indigo-600 outline-none p-3 px-4 rounded-xl text-xs sm:text-sm text-neutral-200 disabled:opacity-50"
                    disabled={!hasAiAccess || isChatGenerating}
                  />

                  <button
                    type="submit"
                    disabled={!hasAiAccess || isChatGenerating || (!chatInput.trim() && chatUploadedImages.length === 0)}
                    className="w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors shrink-0 shadow-lg shadow-indigo-600/10"
                  >
                    <Send size={15} />
                  </button>
                </form>
              </div>
            </div>

            {/* Right Column: Sınav/Soru Üretim Modülü */}
            <div className={`w-full lg:w-80 bg-neutral-900 p-4 border-t lg:border-t-0 flex flex-col gap-4 overflow-y-auto shrink-0 select-none ${
              chatActiveSubTab === 'settings' ? 'flex' : 'hidden lg:flex'
            }`}>
              <div className="text-left">
                <span className="text-[10px] font-mono font-black text-indigo-400 tracking-wider">SINAV & SORU ÜRETİM PANELİ</span>
                <p className="text-[10px] text-neutral-400 mt-0.5">Sohbette anlaştığınız kriterlere sadık soru seti oluşturun.</p>
              </div>

              {/* Custom Test Title */}
              <div className="flex flex-col gap-1.5 text-left bg-neutral-950/40 p-3 rounded-2xl border border-neutral-850">
                <span className="text-[9px] font-mono text-neutral-400 tracking-wide">TEST BAŞLIĞI</span>
                <input 
                  type="text"
                  value={chatTestName}
                  onChange={e => setChatTestName(e.target.value)}
                  placeholder="örn: Özel Sırça Testi"
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-600 font-bold"
                />
              </div>

              {/* Slider for question count */}
              <div className="flex flex-col gap-2 text-left bg-neutral-950/40 p-3 rounded-2xl border border-neutral-850">
                <div className="flex justify-between items-center text-[9px] font-mono text-neutral-400 tracking-wide">
                  <span>SORU ADEDİ</span>
                  <span className="text-indigo-400 font-extrabold text-xs">{chatQuestionCount} / 150 SORU</span>
                </div>
                <input 
                  type="range"
                  min="5"
                  max="150"
                  step="5"
                  value={chatQuestionCount}
                  onChange={e => setChatQuestionCount(parseInt(e.target.value))}
                  className="w-full accent-indigo-600 h-1.5 bg-neutral-800 rounded-full cursor-pointer mt-1"
                />
                <span className="text-[8px] text-neutral-500">Maksimum sınır 150 adettir. Güvenli paketleme ile hızlıca üretilir.</span>
              </div>

              {/* Sınav ve Deneme Türü select dropdowns */}
              <div className="grid grid-cols-2 gap-2 text-left">
                <div className="flex flex-col gap-1 bg-neutral-950/40 p-2.5 rounded-2xl border border-neutral-850">
                  <span className="text-[8px] font-mono text-neutral-400">SINAV TÜRÜ</span>
                  <select 
                    value={chatExamType}
                    onChange={e => setChatExamType(e.target.value)}
                    className="bg-transparent text-[10px] font-bold text-white border-none outline-none mt-1 cursor-pointer w-full select-none"
                  >
                    {EXAM_TYPES.map(e => (
                      <option key={e.id} value={e.id} className="bg-neutral-900">{e.name}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 bg-neutral-950/40 p-2.5 rounded-2xl border border-neutral-850">
                  <span className="text-[8px] font-mono text-neutral-400">DENEME TÜRÜ</span>
                  <select 
                    value={chatTrialType}
                    onChange={e => setChatTrialType(e.target.value)}
                    className="bg-transparent text-[10px] font-bold text-white border-none outline-none mt-1 cursor-pointer w-full select-none"
                  >
                    {TRIAL_TYPES.map(t => (
                      <option key={t.id} value={t.id} className="bg-neutral-900">{t.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Model selection */}
              <div className="flex flex-col gap-1.5 text-left bg-neutral-950/40 p-3 rounded-2xl border border-neutral-850">
                <span className="text-[9px] font-mono text-neutral-400">YAPAY ZEKA MODELİ</span>
                <select 
                  value={chatSelectedModel}
                  onChange={e => setChatSelectedModel(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl p-2.5 text-[10px] font-mono font-bold outline-none text-white cursor-pointer focus:border-indigo-600"
                >
                  {UPLOADER_MODELS.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.desc})
                    </option>
                  ))}
                </select>
              </div>

              {/* Progress Bar of Test Generation */}
              {isTestGenerating && (
                <div className="bg-indigo-950/50 border border-indigo-900 p-3 rounded-2xl text-left flex flex-col gap-1">
                  <div className="flex items-center gap-2 text-[10px] font-bold text-indigo-300">
                    <Loader2 size={12} className="animate-spin text-indigo-400" />
                    <span>{testGeneratingProgress}</span>
                  </div>
                  <div className="w-full bg-indigo-950 rounded-full h-1.5 mt-1.5 overflow-hidden">
                    <div className="bg-gradient-to-r from-indigo-500 to-purple-500 h-1.5 rounded-full animate-shimmer" style={{ width: '100%', backgroundSize: '200% 100%' }} />
                  </div>
                </div>
              )}

              {/* Build Action button */}
              <button
                type="button"
                onClick={handleGenerateTestFromChat}
                disabled={!hasAiAccess || isTestGenerating || isChatGenerating}
                className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white hover:from-indigo-500 hover:to-purple-500 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-md active:scale-98 disabled:opacity-40 disabled:cursor-not-allowed uppercase selection:bg-indigo-900 select-none cursor-pointer"
                title={hasAiAccess ? "İnteraktif Soru Üret" : "Yapay Zeka Kilitli (Yönetici İzni Gerekli)"}
              >
                {!hasAiAccess ? <Lock size={13} className="shrink-0" /> : <Sparkles size={13} className="shrink-0" />}
                {!hasAiAccess ? 'Soru Üretimi (Kilitli)' : 'İnteraktif Soru Üret!'}
              </button>

              {lastGeneratedTestId && (
                <button
                  type="button"
                  onClick={() => {
                    if (onTestGenerated && lastGeneratedTestId) {
                      onTestGenerated(lastGeneratedTestId);
                    }
                  }}
                  className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 text-white hover:from-emerald-500 hover:to-teal-500 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-lg active:scale-98 animate-pulse uppercase cursor-pointer"
                >
                  <Play size={13} className="shrink-0" fill="currentColor" />
                  Üretilen Testi Hemen Çöz!
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'slides' && (
          <div className="flex-1 min-h-0 bg-neutral-900 overflow-y-auto p-6 flex flex-col space-y-6">
            {selectedSlideshowId === null ? (
              <div className="max-w-4xl mx-auto w-full space-y-6 pb-12">
                <div className="flex flex-col space-y-1">
                  <h3 className="text-lg font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <Layers className="w-5 h-5 text-indigo-400" />
                    Slayt & PDF & PPTX Sunum Arşivi
                  </h3>
                  <p className="text-xs text-neutral-400 font-bold uppercase tracking-widest">
                    Bu ders için üretilmiş ders slaytları ve sunum dosyaları
                  </p>
                </div>

                {loadingSlideshows ? (
                  <div className="flex flex-col items-center justify-center py-12 space-y-3">
                    <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
                    <span className="text-xs text-neutral-400 font-bold uppercase tracking-wider">Slayt Kütüphanesi Yükleniyor...</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Default Lesson Slides */}
                    <button
                      type="button"
                      onClick={() => setSelectedSlideshowId('default')}
                      className="text-left bg-white/5 hover:bg-indigo-600/20 hover:border-indigo-500/50 border border-white/10 rounded-2xl p-5 hover:scale-[1.02] active:scale-95 transition-all flex flex-col justify-between group cursor-pointer"
                    >
                      <div className="space-y-2">
                        <div className="p-2.5 bg-indigo-500/10 rounded-xl w-fit group-hover:bg-indigo-500 group-hover:text-white transition-all text-indigo-400">
                          <Layers className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="block text-sm font-black text-white uppercase tracking-wider">{lessonContext?.title || "Varsayılan Slayt"}</span>
                          <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-1 block">Dersin Temel Sunum Slaytı</span>
                        </div>
                      </div>
                      <div className="mt-6 flex items-center justify-between w-full border-t border-white/5 pt-4">
                        <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest group-hover:text-indigo-300">SUNUMU BAŞLAT</span>
                        <ArrowRight className="w-3.5 h-3.5 text-neutral-500 group-hover:text-indigo-400 group-hover:translate-x-1 transition-all" />
                      </div>
                    </button>

                    {/* Custom Generated Slideshows */}
                    {slideshowTests.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedSlideshowId(item.id)}
                        className="text-left bg-white/5 hover:bg-emerald-600/20 hover:border-emerald-500/50 border border-white/10 rounded-2xl p-5 hover:scale-[1.02] active:scale-95 transition-all flex flex-col justify-between group cursor-pointer"
                      >
                        <div className="space-y-2">
                          <div className="p-2.5 bg-emerald-500/10 rounded-xl w-fit group-hover:bg-emerald-500 group-hover:text-white transition-all text-emerald-400">
                            <Layers className="w-5 h-5" />
                          </div>
                          <div>
                            <span className="block text-sm font-black text-white uppercase tracking-wider">{item.title}</span>
                            <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest mt-1 block">Yapay Zeka Özel Üretimi</span>
                          </div>
                        </div>
                        <div className="mt-6 flex items-center justify-between w-full border-t border-white/5 pt-4">
                          <span className="text-[10px] text-neutral-400 font-bold uppercase tracking-widest group-hover:text-emerald-300">
                            {item.slides?.length || 0} SLAYT • BAŞLAT
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-neutral-500 group-hover:text-emerald-400 group-hover:translate-x-1 transition-all" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 min-h-0 bg-neutral-900 overflow-hidden flex flex-col">
                <LessonSlideshow 
                  courseId={lessonContext?.courseId || "default_course"}
                  lessonId={lessonContext?.id || "general"}
                  lessonTitle={lessonContext?.title || "Konu Slaytları"}
                  lessonContent={lessonContext?.content || ""}
                  isAdmin={isAdmin}
                  testId={selectedSlideshowId === 'default' ? undefined : selectedSlideshowId}
                  onClose={() => setSelectedSlideshowId(null)}
                />
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
};
