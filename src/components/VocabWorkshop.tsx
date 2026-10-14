import React, { useState, useEffect, useRef, useMemo } from 'react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, collectionGroup, addDoc, deleteDoc, doc, updateDoc, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { 
  Sparkles, 
  Gamepad2, 
  Search, 
  Plus, 
  Trash2, 
  Edit3,
  Brain, 
  BookOpen, 
  Check, 
  X, 
  RotateCcw, 
  Volume2, 
  Layers, 
  HelpCircle, 
  Puzzle, 
  ChevronRight,
  Bookmark,
  Languages,
  CheckCircle,
  Clock,
  ArrowLeft,
  Loader2,
  ArrowUpDown,
  Shuffle,
  Trophy,
  Flame,
  FolderPlus,
  Folder,
  Copy,
  CheckCheck,
  CheckSquare,
  Square,
  Play,
  Zap,
  Target
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface VocabWorkshopProps {
  userProfile: any;
  onBack?: () => void;
}

interface WordItem {
  id: string;
  word: string;
  translation: string;
  category?: string;
  example?: string;
  isPersonal?: boolean;
  notebookId?: string;
  notebookName?: string;
}

interface PersonalNotebook {
  id: string;
  name: string;
  createdAt?: any;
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

export default function VocabWorkshop({ userProfile, onBack }: VocabWorkshopProps) {
  const [activeTab, setActiveTab] = useState<'words' | 'games'>('words');
  const cacheKeySuffix = userProfile?.uid || 'guest';
  
  // High-speed Instant Caching: load cached words instantly in 0ms!
  const [globalWords, setGlobalWords] = useState<WordItem[]>(() => {
    try {
      const saved = localStorage.getItem('sirca_vocab_global_cache');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [lessonWords, setLessonWords] = useState<WordItem[]>(() => {
    try {
      const saved = localStorage.getItem('sirca_vocab_lesson_cache');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [personalWords, setPersonalWords] = useState<WordItem[]>(() => {
    try {
      const saved = localStorage.getItem(`sirca_vocab_personal_cache_${cacheKeySuffix}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isLoading, setIsLoading] = useState(() => {
    try {
      const hasPersonal = localStorage.getItem(`sirca_vocab_personal_cache_${cacheKeySuffix}`);
      const hasGlobal = localStorage.getItem('sirca_vocab_global_cache');
      const hasLesson = localStorage.getItem('sirca_vocab_lesson_cache');
      return !(hasPersonal || hasGlobal || hasLesson);
    } catch {
      return true;
    }
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [wordTypeFilter, setWordTypeFilter] = useState<'all' | 'global' | 'personal'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'alphabetical' | 'alphabetical-desc'>('newest');
  
  // Notebook states
  const [notebooks, setNotebooks] = useState<PersonalNotebook[]>(() => {
    try {
      const saved = localStorage.getItem(`sirca_vocab_notebooks_cache_${cacheKeySuffix}`);
      return saved ? JSON.parse(saved) : [{ id: 'default', name: 'Genel Defter' }];
    } catch {
      return [{ id: 'default', name: 'Genel Defter' }];
    }
  });
  const [selectedNotebook, setSelectedNotebook] = useState<PersonalNotebook | null>(null);
  const [showAddNotebookModal, setShowAddNotebookModal] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState('');
  const [notebookAddStatus, setNotebookAddStatus] = useState<{ type: 'success' | 'error' | null; message: string }>({ type: null, message: '' });

  // Word creation state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newWord, setNewWord] = useState({ word: '', translation: '', category: 'Kelime', example: '', notebookId: 'default' });
  const [addStatus, setAddStatus] = useState<{ type: 'success' | 'error' | null; message: string }>({ type: null, message: '' });
  const [dictionaryData, setDictionaryData] = useState<any>(null);

  // Word editing state
  const [editingWord, setEditingWord] = useState<WordItem | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editStatus, setEditStatus] = useState<{ type: 'success' | 'error' | null; message: string }>({ type: null, message: '' });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isTranslatingEdit, setIsTranslatingEdit] = useState(false);
  const [copiedWordId, setCopiedWordId] = useState<string | null>(null);

  // Game states
  const [activeGame, setActiveGame] = useState<'flashcards' | 'matching' | 'quiz' | null>(null);
  const [quizFinished, setQuizFinished] = useState(false);
  const [mismatchedIds, setMismatchedIds] = useState<string[]>([]);
  
  // Translation & Grammar classification states
  const [isTranslatingWord, setIsTranslatingWord] = useState(false);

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
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=${encodeURIComponent(enExample)}`;
      const res = await fetch(transUrl, { signal: controller.signal }).catch(() => null);
      clearTimeout(timeoutId);
      if (res && res.ok) {
        const data = await res.json();
        if (data && data[0]) {
          trExample = data[0].map((s: any) => s[0] || '').join('').trim();
        }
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
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2000);
        const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`, {
          signal: controller.signal
        }).catch(() => null);
        clearTimeout(timeoutId);
        if (res && res.ok) {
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

              if (fallbackCategory === 'Kelime' || fallbackCategory === 'Diğer') {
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

  const handleCategoryChange = async (selectedCat: string) => {
    setNewWord(prev => ({
      ...prev,
      category: selectedCat
    }));
    const example = await generateSmartExampleWithTeaching(newWord.word, selectedCat, newWord.translation, dictionaryData);
    setNewWord(prev => ({
      ...prev,
      example: example
    }));
  };

  const handleTranslationChange = async (newTranslation: string) => {
    const detectedCat = detectGrammarCategory(newWord.word, newTranslation, 'en');
    const catToUse = textCategories.includes(detectedCat) ? detectedCat : newWord.category;
    setNewWord(prev => ({
      ...prev,
      translation: newTranslation,
      category: catToUse
    }));
    const example = await generateSmartExampleWithTeaching(newWord.word, catToUse, newTranslation, dictionaryData);
    setNewWord(prev => ({
      ...prev,
      example: example
    }));
  };

  useEffect(() => {
    if (!showAddModal) {
      setDictionaryData(null);
    }
  }, [showAddModal]);

  // Real-time automatic translation with 650ms debounce
  useEffect(() => {
    if (!showAddModal || !newWord.word.trim()) {
      return;
    }

    const timer = setTimeout(async () => {
      setIsTranslatingWord(true);
      try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(newWord.word.trim())}`;
        const response = await fetch(url);
        const data = await response.json();
        
        if (data && data[0]) {
          const detected = (data[2] || 'en').toLowerCase();
          let translationText = data[0].map((s: any) => s[0] || '').join('');
          
          let sourceLang = detected;
          let targetLang = 'tr';

          if (detected === 'tr') {
            const flipUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(newWord.word.trim())}`;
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
          const detectedCat = detectGrammarCategory(newWord.word.trim(), cleanedTranslation, sourceLang);
          
          const englishWord = sourceLang === 'en' ? newWord.word.trim() : cleanedTranslation;
          const dictRes = await fetchExampleAndCategory(englishWord, detectedCat);
          const finalExample = await generateSmartExampleWithTeaching(
            englishWord, 
            textCategories.includes(dictRes.category) ? dictRes.category : 'Kelime', 
            cleanedTranslation, 
            dictRes.rawData
          );
          
          setDictionaryData(dictRes.rawData || null);
          setNewWord(prev => ({
            ...prev,
            translation: cleanedTranslation,
            category: textCategories.includes(dictRes.category) ? dictRes.category : 'Kelime',
            example: finalExample
          }));
        }
      } catch (e: any) {
        console.error("Auto translate error in workshop:", e);
      } finally {
        setIsTranslatingWord(false);
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [newWord.word, showAddModal]);

  const handleWorkshopAutoTranslate = async () => {
    if (!newWord.word.trim()) {
      alert("Lütfen önce bir kelime, deyim veya cümle yazın.");
      return;
    }
    setIsTranslatingWord(true);
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(newWord.word.trim())}`;
      const response = await fetch(url);
      const data = await response.json();
      
      if (data && data[0]) {
        const detected = (data[2] || 'en').toLowerCase();
        let translationText = data[0].map((s: any) => s[0] || '').join('');
        
        let sourceLang = detected;
        let targetLang = 'tr';

        if (detected === 'tr') {
          const flipUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=en&dt=t&q=${encodeURIComponent(newWord.word.trim())}`;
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
        const detectedCat = detectGrammarCategory(newWord.word.trim(), cleanedTranslation, sourceLang);
        
        const englishWord = sourceLang === 'en' ? newWord.word.trim() : cleanedTranslation;
        const dictRes = await fetchExampleAndCategory(englishWord, detectedCat);
        const finalExample = await generateSmartExampleWithTeaching(
          englishWord, 
          textCategories.includes(dictRes.category) ? dictRes.category : 'Kelime', 
          cleanedTranslation, 
          dictRes.rawData
        );
        
        setDictionaryData(dictRes.rawData || null);
        setNewWord(prev => ({
          ...prev,
          translation: cleanedTranslation,
          category: textCategories.includes(dictRes.category) ? dictRes.category : 'Kelime',
          example: finalExample
        }));
      }
    } catch (e: any) {
      console.error("Workshop manual translate error:", e);
      alert("Otomatik çeviri başarısız oldu: " + (e.message || e));
    } finally {
      setIsTranslatingWord(false);
    }
  };
  
  // Flashcards state
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [activeFlashcardWords, setActiveFlashcardWords] = useState<WordItem[]>([]);

  // Matching game state
  const [matchingCards, setMatchingCards] = useState<any[]>([]);
  const [selectedCard, setSelectedCard] = useState<any>(null);
  const [matchedIds, setMatchedIds] = useState<string[]>([]);
  const [matchingMoves, setMatchingMoves] = useState(0);
  const [matchingTime, setMatchingTime] = useState(0);
  const [matchingPoints, setMatchingPoints] = useState(0);
  const [isTimerActive, setIsTimerActive] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Quiz state
  const [quizQuestions, setQuizQuestions] = useState<any[]>([]);
  const [currentQuizIndex, setCurrentQuizIndex] = useState(0);
  const [selectedQuizAnswer, setSelectedQuizAnswer] = useState<number | null>(null);
  const [isAnswerRevealed, setIsAnswerRevealed] = useState(false);
  const [quizScore, setQuizScore] = useState({ correct: 0, wrong: 0, points: 0, streak: 0, maxStreak: 0 });

  // Custom word selection & mobile pagination states
  const [selectedWordIds, setSelectedWordIds] = useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [visibleCount, setVisibleCount] = useState(40);
  const [gameSourceTitle, setGameSourceTitle] = useState('');

  const toggleWordSelection = (id: string) => {
    setSelectedWordIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const textCategories = ["Fiil", "İsim", "Sıfat", "Zarf", "Phrasal Verb", "Cümle", "Sıfat Tamlaması", "İsim Tamlaması", "Kelime", "Diğer"];

  // Fetch words with high-speed caching & sync (full bank, no truncation)
  useEffect(() => {
    // 1. Fetch Global Vocabulary (up to 10,000 words maximum allowed by Firestore)
    const qGlobal = query(collection(db, 'global_vocabulary'), limit(10000));
    const unsubGlobal = onSnapshot(qGlobal, (snapshot) => {
      const words = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      } as WordItem));
      setGlobalWords(words);
      try {
        localStorage.setItem('sirca_vocab_global_cache', JSON.stringify(words));
      } catch (e) {}
      setIsLoading(false);
    }, (error) => {
      console.error("Global Vocabulary load error:", error);
      setIsLoading(false);
    });

    // 2. Fetch Course & Lesson Vocabulary across all lessons (collectionGroup)
    let unsubLesson = () => {};
    try {
      const qLesson = query(collectionGroup(db, 'vocabulary'), limit(10000));
      unsubLesson = onSnapshot(qLesson, (snapshot) => {
        const lWords = snapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            ...data,
            isPersonal: false
          } as WordItem;
        });
        setLessonWords(lWords);
        try {
          localStorage.setItem('sirca_vocab_lesson_cache', JSON.stringify(lWords));
        } catch (e) {}
      }, (error) => {
        console.warn("Lesson vocabulary load error (collectionGroup):", error);
      });
    } catch (e) {
      console.warn("collectionGroup setup error:", e);
    }

    // 3. Fetch Personal Vocabulary (if logged in)
    let unsubPersonal = () => {};
    let unsubNotebooks = () => {};

    if (userProfile?.uid) {
      const qPersonal = query(collection(db, 'users', userProfile.uid, 'personal_vocabulary'), limit(5000));
      unsubPersonal = onSnapshot(qPersonal, (snapshot) => {
        const pWords = snapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            ...data,
            isPersonal: true,
            notebookId: data.notebookId || 'default',
            notebookName: data.notebookName || 'Genel Defter'
          } as WordItem;
        });
        setPersonalWords(pWords);
        try {
          localStorage.setItem(`sirca_vocab_personal_cache_${userProfile.uid}`, JSON.stringify(pWords));
        } catch (e) {}
        setIsLoading(false);
      }, (error) => {
        console.error("Personal Vocabulary load error:", error);
        setIsLoading(false);
      });

      const qNotebooks = query(collection(db, 'users', userProfile.uid, 'personal_notebooks'), orderBy('createdAt', 'desc'));
      unsubNotebooks = onSnapshot(qNotebooks, (snapshot) => {
        const fetched = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        } as PersonalNotebook));
        
        const hasDefault = fetched.some(f => f.id === 'default' || f.name.toLowerCase() === 'genel defter');
        const list = hasDefault ? fetched : [{ id: 'default', name: 'Genel Defter', createdAt: '' }, ...fetched];
        setNotebooks(list);
        try {
          localStorage.setItem(`sirca_vocab_notebooks_cache_${userProfile.uid}`, JSON.stringify(list));
        } catch (e) {}
      }, (error) => {
        console.error("Personal Notebooks load error:", error);
        setNotebooks([{ id: 'default', name: 'Genel Defter' }]);
      });
    } else {
      setNotebooks([{ id: 'default', name: 'Genel Defter' }]);
      setIsLoading(false);
    }

    return () => {
      unsubGlobal();
      unsubLesson();
      unsubPersonal();
      unsubNotebooks();
    };
  }, [userProfile?.uid]);

  // Get active word list (notebook specific or all)
  const mergedWords = useMemo(() => {
    let pool: WordItem[];
    if (selectedNotebook) {
      pool = personalWords.filter(docSnap => (docSnap.notebookId || 'default') === selectedNotebook.id);
    } else {
      pool = [...personalWords, ...globalWords, ...lessonWords];
    }

    // Deduplicate: merge words that have identical word AND translation
    // Preserves polysemous entries with distinct translations and extracts fallback fields
    const uniqueMap = new Map<string, WordItem>();
    pool.forEach(w => {
      const rawWord = ((w.word || (w as any).term || (w as any).title || (w as any).english || '') as string).trim();
      const rawTr = ((w.translation || (w as any).turkish || (w as any).meaning || (w as any).definition || '') as string).trim();
      if (!rawWord) return;
      const key = `${rawWord.toLowerCase()}:::${rawTr.toLowerCase()}`;
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, {
          ...w,
          word: rawWord,
          translation: rawTr,
          category: (w.category || (w as any).type || 'Kelime').trim(),
          example: (w.example || (w as any).sentence || '').trim()
        });
      }
    });
    return Array.from(uniqueMap.values());
  }, [selectedNotebook, personalWords, globalWords, lessonWords]);

  // High-performance memoized filters & sorting
  const filteredWords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result = mergedWords.filter(item => {
      const matchesSearch = !q || 
        item.word.toLowerCase().includes(q) || 
        item.translation.toLowerCase().includes(q) ||
        (item.example && item.example.toLowerCase().includes(q));
      
      const matchesCat = selectedCategory === 'all' || item.category === selectedCategory;
      
      let matchesType = true;
      if (!selectedNotebook) {
        if (wordTypeFilter === 'global') matchesType = !item.isPersonal;
        if (wordTypeFilter === 'personal') matchesType = !!item.isPersonal;
      }

      return matchesSearch && matchesCat && matchesType;
    });

    if (sortBy === 'alphabetical') {
      result.sort((a, b) => a.word.localeCompare(b.word));
    } else if (sortBy === 'alphabetical-desc') {
      result.sort((a, b) => b.word.localeCompare(a.word));
    }

    return result;
  }, [mergedWords, searchQuery, selectedCategory, wordTypeFilter, selectedNotebook, sortBy]);

  // Unique categories list from words
  const categoriesPresent = useMemo(() => {
    return Array.from(new Set(mergedWords.map(w => w.category).filter(Boolean))) as string[];
  }, [mergedWords]);

  // Speak Word via Web Speech API
  const speakWord = (text: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 0.85;
      window.speechSynthesis.speak(utterance);
    }
  };

  // Handle Add custom word
  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    const wordClean = newWord.word.trim();
    const transClean = newWord.translation.trim();
    if (!wordClean || !transClean) {
      setAddStatus({ type: 'error', message: 'Lütfen kelime ve Türkçe anlam alanlarını doldurun.' });
      return;
    }

    try {
      const targetNotebookId = selectedNotebook ? selectedNotebook.id : newWord.notebookId;
      const targetNotebook = notebooks.find(b => b.id === targetNotebookId);
      const targetNotebookName = targetNotebook ? targetNotebook.name : 'Genel Defter';

      const data = {
        word: wordClean,
        translation: transClean,
        category: newWord.category || 'Kelime',
        example: newWord.example.trim(),
        createdAt: new Date().toISOString(),
        createdBy: userProfile?.uid || 'guest',
        notebookId: targetNotebookId,
        notebookName: targetNotebookName,
        isPersonal: true
      };

      if (userProfile?.uid) {
        const docRef = await addDoc(collection(db, 'users', userProfile.uid, 'personal_vocabulary'), data);
        const newItem: WordItem = { id: docRef.id, ...data };
        setPersonalWords(prev => [newItem, ...prev.filter(p => p.id !== docRef.id)]);
      } else {
        const guestId = `guest_w_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const newItem: WordItem = { id: guestId, ...data };
        setPersonalWords(prev => {
          const updated = [newItem, ...prev];
          try {
            localStorage.setItem('sirca_vocab_personal_cache_guest', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
      }
      
      setAddStatus({ type: 'success', message: 'Kelimeniz başarıyla atölyenize eklendi!' });
      setNewWord({ word: '', translation: '', category: 'Kelime', example: '', notebookId: selectedNotebook ? selectedNotebook.id : 'default' });
      setTimeout(() => {
        setShowAddModal(false);
        setAddStatus({ type: null, message: '' });
      }, 900);
    } catch (err: any) {
      console.error(err);
      setAddStatus({ type: 'error', message: 'Kayıt sırasında bir hata oluştu: ' + (err.message || '') });
    }
  };

  // Handle Add personal notebook
  const handleAddNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameClean = newNotebookName.trim();
    if (!nameClean) {
      setNotebookAddStatus({ type: 'error', message: 'Lütfen bir defter adı girin.' });
      return;
    }
    
    try {
      const data = {
        name: nameClean,
        createdAt: new Date().toISOString()
      };

      if (userProfile?.uid) {
        const docRef = await addDoc(collection(db, 'users', userProfile.uid, 'personal_notebooks'), data);
        const newBook: PersonalNotebook = { id: docRef.id, ...data };
        setNotebooks(prev => [...prev, newBook]);
      } else {
        const guestBookId = `guest_nb_${Date.now()}`;
        const newBook: PersonalNotebook = { id: guestBookId, ...data };
        setNotebooks(prev => {
          const updated = [...prev, newBook];
          try {
            localStorage.setItem('sirca_vocab_notebooks_cache_guest', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
      }
      
      setNotebookAddStatus({ type: 'success', message: 'Defteriniz başarıyla oluşturuldu!' });
      setNewNotebookName('');
      setTimeout(() => {
        setShowAddNotebookModal(false);
        setNotebookAddStatus({ type: null, message: '' });
      }, 900);
    } catch (err: any) {
      console.error(err);
      setNotebookAddStatus({ type: 'error', message: 'Kayıt sırasında teknik hata oluştu: ' + (err.message || '') });
    }
  };

  // Handle Delete personal notebook
  const handleDeleteNotebook = async (e: React.MouseEvent, bookId: string, bookName: string) => {
    e.stopPropagation();
    if (bookId === 'default') {
      alert('Varsayılan "Genel Defter" silinemez.');
      return;
    }
    if (!confirm(`"${bookName}" defterini silmek istediğinize emin misiniz? Defter silindiğinde içerisindeki kelimeler silinmez, "Genel Defter"e taşınır.`)) return;

    try {
      if (userProfile?.uid && !bookId.startsWith('guest_')) {
        const { writeBatch, getDocs, where } = await import('firebase/firestore');
        const batch = writeBatch(db);
        
        const qWords = query(
          collection(db, 'users', userProfile.uid, 'personal_vocabulary'), 
          where('notebookId', '==', bookId)
        );
        const docsSnap = await getDocs(qWords);
        docsSnap.docs.forEach(docSnap => {
          batch.update(docSnap.ref, {
            notebookId: 'default',
            notebookName: 'Genel Defter'
          });
        });
        await batch.commit();

        await deleteDoc(doc(db, 'users', userProfile.uid, 'personal_notebooks', bookId));
      } else {
        // Guest mode notebook deletion
        setPersonalWords(prev => {
          const updated = prev.map(w => w.notebookId === bookId ? { ...w, notebookId: 'default', notebookName: 'Genel Defter' } : w);
          try {
            localStorage.setItem('sirca_vocab_personal_cache_guest', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
        setNotebooks(prev => {
          const updated = prev.filter(b => b.id !== bookId);
          try {
            localStorage.setItem('sirca_vocab_notebooks_cache_guest', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
      }

      if (selectedNotebook?.id === bookId) {
        setSelectedNotebook(null);
      }
    } catch (err) {
      console.error("Delete notebook error:", err);
      alert("Defter silinirken bir hata oluştu.");
    }
  };

  // Handle Rename personal notebook
  const handleRenameNotebook = async (e: React.MouseEvent, bookId: string, currentName: string) => {
    e.stopPropagation();
    if (bookId === 'default') {
      alert('Varsayılan "Genel Defter" adı değiştirilemez.');
      return;
    }
    const newName = prompt("Defterin yeni adı ne olsun?", currentName);
    if (!newName || !newName.trim() || newName.trim() === currentName) return;

    try {
      if (userProfile?.uid && !bookId.startsWith('guest_')) {
        const { doc, updateDoc, writeBatch, getDocs, where } = await import('firebase/firestore');
        
        await updateDoc(doc(db, 'users', userProfile.uid, 'personal_notebooks', bookId), {
          name: newName.trim()
        });

        const batch = writeBatch(db);
        const qWords = query(
          collection(db, 'users', userProfile.uid, 'personal_vocabulary'),
          where('notebookId', '==', bookId)
        );
        const docsSnap = await getDocs(qWords);
        docsSnap.docs.forEach(docSnap => {
          batch.update(docSnap.ref, {
            notebookName: newName.trim()
          });
        });
        await batch.commit();
      } else {
        // Guest mode rename
        setNotebooks(prev => {
          const updated = prev.map(b => b.id === bookId ? { ...b, name: newName.trim() } : b);
          try {
            localStorage.setItem('sirca_vocab_notebooks_cache_guest', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
        setPersonalWords(prev => {
          const updated = prev.map(w => w.notebookId === bookId ? { ...w, notebookName: newName.trim() } : w);
          try {
            localStorage.setItem('sirca_vocab_personal_cache_guest', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
      }

      if (selectedNotebook?.id === bookId) {
        setSelectedNotebook(prev => prev ? { ...prev, name: newName.trim() } : null);
      }
    } catch (err) {
      console.error("Rename notebook error:", err);
      alert("Defter yeniden adlandırılırken bir hata oluştu.");
    }
  };

  // Start editing word
  const handleStartEdit = (item: WordItem) => {
    setEditingWord({
      ...item,
      notebookId: item.notebookId || 'default'
    });
    setShowEditModal(true);
    setEditStatus({ type: null, message: '' });
  };

  // Auto-translate inside Edit Modal
  const handleTranslateEditingWord = async () => {
    if (!editingWord || !editingWord.word.trim()) return;
    setIsTranslatingEdit(true);
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(editingWord.word.trim())}`;
      const response = await fetch(url);
      const data = await response.json();
      if (data && data[0]) {
        const detected = (data[2] || 'en').toLowerCase();
        let translationText = data[0].map((s: any) => s[0] || '').join('').replace(/<\/?[^>]+(>|$)/g, "").trim();
        const detectedCat = detectGrammarCategory(editingWord.word.trim(), translationText, detected);
        setEditingWord(prev => prev ? {
          ...prev,
          translation: translationText,
          category: textCategories.includes(detectedCat) ? detectedCat : prev.category
        } : null);
      }
    } catch (e) {
      console.error("Translate edit error:", e);
    } finally {
      setIsTranslatingEdit(false);
    }
  };

  // Copy word and translation to clipboard with visual feedback
  const handleCopyWord = (e: React.MouseEvent, item: WordItem) => {
    e.stopPropagation();
    const textToCopy = `${item.word} - ${item.translation}${item.example ? ` (${item.example})` : ''}`;
    navigator.clipboard.writeText(textToCopy);
    setCopiedWordId(item.id);
    setTimeout(() => {
      setCopiedWordId(prev => (prev === item.id ? null : prev));
    }, 1500);
  };

  // Save edited word to Firestore
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWord || !editingWord.word.trim() || !editingWord.translation.trim()) {
      setEditStatus({ type: 'error', message: 'Lütfen kelime ve Türkçe anlam alanlarını doldurun.' });
      return;
    }
    if (!userProfile?.uid) {
      setEditStatus({ type: 'error', message: 'Oturum açmanız gerekiyor.' });
      return;
    }

    setIsSavingEdit(true);
    try {
      const targetNotebookId = editingWord.notebookId || 'default';
      const targetNotebook = notebooks.find(b => b.id === targetNotebookId);
      const targetNotebookName = targetNotebook ? targetNotebook.name : 'Genel Defter';

      if (editingWord.isPersonal) {
        if (userProfile?.uid && !editingWord.id.startsWith('guest_')) {
          await updateDoc(doc(db, 'users', userProfile.uid, 'personal_vocabulary', editingWord.id), {
            word: editingWord.word.trim(),
            translation: editingWord.translation.trim(),
            category: editingWord.category || 'Kelime',
            example: (editingWord.example || '').trim(),
            notebookId: targetNotebookId,
            notebookName: targetNotebookName,
            updatedAt: new Date().toISOString()
          });
        } else {
          // Guest update
          setPersonalWords(prev => {
            const updated = prev.map(w => w.id === editingWord.id ? {
              ...w,
              word: editingWord.word.trim(),
              translation: editingWord.translation.trim(),
              category: editingWord.category || 'Kelime',
              example: (editingWord.example || '').trim(),
              notebookId: targetNotebookId,
              notebookName: targetNotebookName,
              updatedAt: new Date().toISOString()
            } : w);
            try {
              localStorage.setItem('sirca_vocab_personal_cache_guest', JSON.stringify(updated));
            } catch (e) {}
            return updated;
          });
        }
      } else if (userProfile?.role === 'admin') {
        await updateDoc(doc(db, 'global_vocabulary', editingWord.id), {
          word: editingWord.word.trim(),
          translation: editingWord.translation.trim(),
          category: editingWord.category || 'Kelime',
          example: (editingWord.example || '').trim(),
          updatedAt: new Date().toISOString()
        });
      }

      setEditStatus({ type: 'success', message: 'Kelime başarıyla güncellendi!' });
      setTimeout(() => {
        setShowEditModal(false);
        setEditingWord(null);
        setEditStatus({ type: null, message: '' });
      }, 700);
    } catch (err: any) {
      console.error("Save edit error:", err);
      setEditStatus({ type: 'error', message: 'Güncelleme hatası: ' + (err.message || '') });
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Delete word (personal or admin global)
  const handleDeletePersonalWord = async (itemOrId: WordItem | string) => {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.id;
    const isPersonal = typeof itemOrId === 'string' ? true : (itemOrId.isPersonal ?? true);
    if (!confirm('Bu kelimeyi silmek istediğinize emin misiniz?')) return;
    try {
      if (isPersonal) {
        if (userProfile?.uid && !id.startsWith('guest_')) {
          await deleteDoc(doc(db, 'users', userProfile.uid, 'personal_vocabulary', id));
        } else {
          setPersonalWords(prev => {
            const updated = prev.filter(w => w.id !== id);
            try {
              localStorage.setItem('sirca_vocab_personal_cache_guest', JSON.stringify(updated));
            } catch (e) {}
            return updated;
          });
        }
      } else if (userProfile?.role === 'admin') {
        await deleteDoc(doc(db, 'global_vocabulary', id));
      }
    } catch (err) {
      console.error(err);
      alert('Silme esnasında bir hata meydana geldi.');
    }
  };

  // Active game words resolver
  const resolveGamePool = (customPool?: WordItem[]) => {
    if (customPool && customPool.length > 0) return customPool;
    if (selectedWordIds.size > 0) {
      const selected = mergedWords.filter(w => selectedWordIds.has(w.id));
      if (selected.length > 0) return selected;
    }
    return filteredWords;
  };

  const getSourceLabel = (pool: WordItem[]) => {
    if (selectedWordIds.size > 0) return `Seçilen ${selectedWordIds.size} Özel Kelime`;
    if (selectedNotebook) return `"${selectedNotebook.name}" Defteri (${pool.length} Kelime)`;
    if (selectedCategory !== 'all') return `"${selectedCategory}" Kategorisi (${pool.length} Kelime)`;
    if (wordTypeFilter === 'personal') return `Kişisel Kelimelerim (${pool.length} Kelime)`;
    if (searchQuery.trim()) return `Arama Sonuçları (${pool.length} Kelime)`;
    return `Tüm Kelime Haznesi (${pool.length} Kelime)`;
  };

  // --- FLASHCARDS ENGINE ---
  const startFlashcards = (customPool?: WordItem[]) => {
    const pool = resolveGamePool(customPool);
    if (pool.length === 0) {
      alert("Flaşkart oynamak için listenizde en az 1 kelime olmalıdır!");
      return;
    }
    setActiveFlashcardWords(pool);
    setFlashcardIndex(0);
    setIsFlipped(false);
    setGameSourceTitle(getSourceLabel(pool));
    setActiveGame('flashcards');
  };

  // --- MATCHING GAME ENGINE (UPGRADED) ---
  const startMatchingGame = (customPool?: WordItem[]) => {
    const pool = resolveGamePool(customPool);
    if (pool.length < 2) {
      alert("Eşleştirme oyunu oynamak için listenizde en az 2 kelime olması gerekir!");
      return;
    }

    // Pick up to 8 pairs dynamically
    const pairCount = Math.min(8, pool.length);
    const shuffled = [...pool].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, pairCount);

    // Create cards: English and Turkish pairs
    const cards: any[] = [];
    selected.forEach(w => {
      cards.push({ id: `en-${w.id}`, wordId: w.id, text: w.word, lang: 'en' });
      cards.push({ id: `tr-${w.id}`, wordId: w.id, text: w.translation, lang: 'tr' });
    });

    // Shuffle cards
    setMatchingCards(cards.sort(() => 0.5 - Math.random()));
    setSelectedCard(null);
    setMatchedIds([]);
    setMismatchedIds([]);
    setMatchingMoves(0);
    setMatchingTime(0);
    setMatchingPoints(0);
    setIsTimerActive(true);
    setGameSourceTitle(getSourceLabel(pool));
    setActiveGame('matching');
  };

  useEffect(() => {
    if (isTimerActive) {
      timerRef.current = setInterval(() => {
        setMatchingTime(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isTimerActive]);

  const handleCardClick = (card: any) => {
    if (matchedIds.includes(card.wordId) || mismatchedIds.length > 0) return;
    if (selectedCard && selectedCard.id === card.id) {
      setSelectedCard(null);
      return;
    }

    if (!selectedCard) {
      setSelectedCard(card);
    } else {
      const nextMoves = matchingMoves + 1;
      setMatchingMoves(nextMoves);
      
      if (selectedCard.lang !== card.lang && selectedCard.wordId === card.wordId) {
        // Matched!
        const nextMatched = [...matchedIds, card.wordId];
        setMatchedIds(nextMatched);
        setSelectedCard(null);
        if (nextMatched.length === matchingCards.length / 2) {
          setIsTimerActive(false);
          const pairs = matchingCards.length / 2;
          const extraMoves = Math.max(0, nextMoves - pairs);
          const timePenalty = Math.floor(matchingTime / 2);
          const pts = Math.max(30, Math.round(100 - (extraMoves * 7) - timePenalty));
          setMatchingPoints(pts);
        }
      } else {
        // Mis-matched: Flash visually then clear
        setMismatchedIds([selectedCard.id, card.id]);
        setTimeout(() => {
          setMismatchedIds([]);
          setSelectedCard(null);
        }, 550);
      }
    }
  };

  // --- QUIZ ENGINE (UPGRADED WITH POINTS & COMBO) ---
  const startQuizGame = (customPool?: WordItem[], customCount?: number) => {
    const pool = resolveGamePool(customPool);
    if (pool.length < 2) {
      alert("Sınav modu için listenizde en az 2 kelime olması gerekir!");
      return;
    }

    const testPool = [...pool].sort(() => 0.5 - Math.random());
    const limitCount = customCount || (selectedWordIds.size > 0 ? selectedWordIds.size : Math.min(testPool.length, 25));
    const questions: any[] = [];

    // Distractor backup pool from all words
    const allKnownDistractors = Array.from(new Set(mergedWords.map(w => w.translation).filter(Boolean)));
    const genericDistractors = [
      "Mükemmel, kusursuz",
      "Geliştirmek, artırmak",
      "Farkında olmak",
      "Başarmak, elde etmek",
      "Karşılaştırmak",
      "Önemli, kayda değer"
    ];

    for (let i = 0; i < limitCount; i++) {
      const word = testPool[i];
      const otherWords = pool.filter(w => w.id !== word.id);
      let distractors: string[] = otherWords.sort(() => 0.5 - Math.random()).slice(0, 3).map(w => w.translation);

      if (distractors.length < 3) {
        for (const extra of [...allKnownDistractors, ...genericDistractors]) {
          if (extra !== word.translation && !distractors.includes(extra)) {
            distractors.push(extra);
            if (distractors.length === 3) break;
          }
        }
      }

      const options = [
        { text: word.translation, isCorrect: true },
        ...distractors.map(d => ({ text: d, isCorrect: false }))
      ].sort(() => 0.5 - Math.random());

      questions.push({
        word: word.word,
        text: word.word,
        correctAnswer: options.findIndex(o => o.isCorrect),
        options: options.map(o => o.text),
        wordItem: word
      });
    }

    setQuizQuestions(questions);
    setCurrentQuizIndex(0);
    setSelectedQuizAnswer(null);
    setIsAnswerRevealed(false);
    setQuizScore({ correct: 0, wrong: 0, points: 0, streak: 0, maxStreak: 0 });
    setQuizFinished(false);
    setGameSourceTitle(getSourceLabel(pool));
    setActiveGame('quiz');
  };

  const handleSelectQuizAnswer = (optionIdx: number) => {
    if (isAnswerRevealed) return;
    setSelectedQuizAnswer(optionIdx);
    setIsAnswerRevealed(true);
    
    const currentQ = quizQuestions[currentQuizIndex];
    if (optionIdx === currentQ.correctAnswer) {
      setQuizScore(prev => {
        const nextStreak = prev.streak + 1;
        const comboBonus = nextStreak >= 5 ? 10 : nextStreak >= 3 ? 5 : 0;
        const earned = 10 + comboBonus;
        return {
          ...prev,
          correct: prev.correct + 1,
          points: prev.points + earned,
          streak: nextStreak,
          maxStreak: Math.max(prev.maxStreak, nextStreak)
        };
      });
    } else {
      setQuizScore(prev => ({
        ...prev,
        wrong: prev.wrong + 1,
        streak: 0
      }));
    }
  };

  const handleNextQuiz = () => {
    if (currentQuizIndex + 1 < quizQuestions.length) {
      setCurrentQuizIndex(prev => prev + 1);
      setSelectedQuizAnswer(null);
      setIsAnswerRevealed(false);
    } else {
      setQuizFinished(true);
    }
  };

  // Keyboard navigation for Flashcards
  useEffect(() => {
    const flashPool = activeFlashcardWords.length > 0 ? activeFlashcardWords : filteredWords;
    if (activeGame !== 'flashcards' || flashPool.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;

      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        setIsFlipped(prev => !prev);
      } else if (e.key === 'ArrowRight') {
        setIsFlipped(false);
        setFlashcardIndex(prev => (prev + 1) % flashPool.length);
      } else if (e.key === 'ArrowLeft') {
        setIsFlipped(false);
        setFlashcardIndex(prev => (prev - 1 + flashPool.length) % flashPool.length);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeGame, activeFlashcardWords, filteredWords]);

  return (
    <div className="w-full min-h-screen bg-neutral-950 text-white pb-32">
      
      {/* 1. ATÖLYE GÖRKEMLİ HEADER */}
      <div className="relative bg-gradient-to-b from-indigo-950 via-neutral-950 to-neutral-950 pt-20 pb-10 px-4 select-none">
        <div className="absolute top-0 left-0 w-full h-[50%] bg-gradient-to-b from-indigo-600/10 to-transparent blur-3xl pointer-events-none" />
        
        <div className="max-w-4xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 relative z-10">
          <div>
            <div className="flex items-center space-x-3 mb-2 justify-center md:justify-start">
              <span className="bg-indigo-500/10 text-indigo-400 font-black text-[10px] md:text-xs px-3 py-1 rounded-full uppercase tracking-widest border border-indigo-500/20 shadow-lg">
                {selectedNotebook ? 'KELİME DEFTERİ' : 'SIRCÂ AKADEMİ'}
              </span>
              <div className="h-1.5 w-1.5 bg-neutral-700 rounded-full" />
              <span className="text-neutral-400 font-bold text-[9px] md:text-[10px] uppercase tracking-wider">
                {selectedNotebook ? 'Bireysel Defter Modu' : 'Bireysel Çalışma Modu'}
              </span>
            </div>
            
            <h1 className="text-3xl sm:text-4xl md:text-6xl font-black text-center md:text-left bg-gradient-to-r from-white via-neutral-100 to-indigo-300 bg-clip-text text-transparent uppercase tracking-tight leading-none">
              {selectedNotebook ? selectedNotebook.name : 'Kelime Atölyesi'}
            </h1>
            <p className="text-neutral-400 text-center md:text-left text-xs sm:text-sm font-semibold max-w-lg mt-2 tracking-wide leading-relaxed">
              {selectedNotebook 
                ? `"${selectedNotebook.name}" defterinizdeki kelimelerle çalışın ve kendinizi deftere özel kurgularla test edin.`
                : "Zengin akademik kelime hazneleri, flaşkartlar, eşleştirme kurguları ve yapay zeka destekli sınama oyunları ile hafızanı güçlendir!"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={() => {
                setNewWord(prev => ({ ...prev, notebookId: selectedNotebook ? selectedNotebook.id : 'default' }));
                setShowAddModal(true);
              }}
              className="px-5 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-widest rounded-2xl transition-all shadow-xl shadow-indigo-600/15 active:scale-95 flex items-center gap-2 border border-indigo-500/30 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Kelimeni Ekle
            </button>
            {selectedNotebook ? (
              <button
                onClick={() => setSelectedNotebook(null)}
                className="px-5 py-3.5 bg-white/5 hover:bg-white/10 text-neutral-300 text-xs font-black uppercase tracking-widest rounded-2xl transition-all border border-white/10 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Tüm Defterlerim
              </button>
            ) : onBack && (
              <button
                onClick={onBack}
                className="px-5 py-3.5 bg-white/5 hover:bg-white/10 text-neutral-300 text-xs font-black uppercase tracking-widest rounded-2xl transition-all border border-white/10 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Dersler
              </button>
            )}
          </div>
        </div>

        {/* STATS BAR (CLICKABLE INTERACTIVE SHORTCUTS) */}
        <div className="max-w-4xl mx-auto grid grid-cols-3 gap-3 md:gap-4 mt-10 bg-neutral-900/60 p-3 md:p-5 rounded-[2rem] border border-white/5 backdrop-blur-md">
          <button
            onClick={() => {
              setSelectedNotebook(null);
              setWordTypeFilter('all');
              setSelectedCategory('all');
              setSearchQuery('');
              setActiveTab('words');
            }}
            title="Tüm kelimeleri listele ve hazırla"
            className="flex flex-col items-center justify-center p-2.5 text-center rounded-2xl hover:bg-white/10 active:scale-95 transition-all cursor-pointer group"
          >
            <span className="text-[10px] text-neutral-400 group-hover:text-indigo-300 font-black uppercase tracking-widest transition-colors">
              {selectedNotebook ? 'DEFTERDEKİ KELİME' : 'TÜM KELİMELER'}
            </span>
            <span className="text-2xl md:text-4xl font-extrabold text-indigo-400 mt-1">{mergedWords.length}</span>
            <span className="text-[9px] text-neutral-500 font-bold mt-0.5">Tümünü Seç & Oyna</span>
          </button>
          
          <button
            onClick={() => {
              setSelectedNotebook(null);
              setWordTypeFilter('personal');
              setSelectedCategory('all');
              setActiveTab('words');
            }}
            title="Yalnızca kişisel kelimelerimi filtrele"
            className="flex flex-col items-center justify-center p-2.5 text-center rounded-2xl border-x border-white/5 hover:bg-white/10 active:scale-95 transition-all cursor-pointer group"
          >
            <span className="text-[10px] text-neutral-400 group-hover:text-emerald-300 font-black uppercase tracking-widest transition-colors">
              {selectedNotebook ? 'DEFTER AYRINTISI' : 'KİŞİSEL KELİMEM'}
            </span>
            <span className="text-2xl md:text-4xl font-extrabold text-emerald-400 mt-1">
              {selectedNotebook ? 'Özel' : personalWords.length}
            </span>
            <span className="text-[9px] text-neutral-500 font-bold mt-0.5">Kişisel Oyna</span>
          </button>

          <button
            onClick={() => {
              const el = document.getElementById('category-filter-bar');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
              setActiveTab('words');
            }}
            title="Kategorilere göre filtrele"
            className="flex flex-col items-center justify-center p-2.5 text-center rounded-2xl hover:bg-white/10 active:scale-95 transition-all cursor-pointer group"
          >
            <span className="text-[10px] text-neutral-400 group-hover:text-amber-300 font-black uppercase tracking-widest transition-colors">
              KATEGORİLER
            </span>
            <span className="text-2xl md:text-4xl font-extrabold text-amber-400 mt-1">{categoriesPresent.length || 1}</span>
            <span className="text-[9px] text-neutral-500 font-bold mt-0.5">Kategori Seç</span>
          </button>
        </div>
      </div>

      {/* KELİME DEFTERLERİ SEKSİYONU */}
      {!activeGame && !selectedNotebook && (
        <div className="max-w-4xl mx-auto px-4 mt-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center space-x-2">
              <BookOpen className="w-5 h-5 text-indigo-400" />
              <h2 className="text-sm font-black uppercase tracking-wider text-neutral-300">
                Kelime Defterlerim
              </h2>
            </div>
            <button
              onClick={() => setShowAddNotebookModal(true)}
              className="px-3 py-1.5 bg-indigo-500/10 hover:bg-indigo-500/25 border border-indigo-500/20 text-indigo-400 text-[10px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              Defter Oluştur
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            {notebooks.map(book => {
              const count = book.id === 'default' 
                ? personalWords.filter(w => !w.notebookId || w.notebookId === 'default').length
                : personalWords.filter(w => w.notebookId === book.id).length;

              return (
                <motion.div
                  key={book.id}
                  whileHover={{ y: -3 }}
                  onClick={() => setSelectedNotebook(book)}
                  className="bg-neutral-900 border border-white/5 rounded-[2rem] p-5 hover:border-indigo-500/30 hover:bg-neutral-900/80 transition-all cursor-pointer flex flex-col justify-between group relative shadow-lg"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center space-x-3">
                      <div className={`p-3 rounded-2xl ${book.id === 'default' ? 'bg-amber-500/10 border border-amber-500/20 text-amber-400' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'}`}>
                        <Bookmark className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-extrabold text-sm text-neutral-100 group-hover:text-white uppercase transition-colors">
                          {book.name}
                        </h3>
                        <p className="text-[10px] text-neutral-400 font-bold mt-1 uppercase tracking-wide">
                          {count} Kelime
                        </p>
                      </div>
                    </div>
                    {book.id !== 'default' && (
                      <div className="flex items-center space-x-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={(e) => handleRenameNotebook(e, book.id, book.name)}
                          className="w-8 h-8 rounded-xl bg-white/5 hover:bg-indigo-500/20 text-neutral-400 hover:text-indigo-400 flex items-center justify-center transition-colors cursor-pointer"
                          title="Yeniden Adlandır"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => handleDeleteNotebook(e, book.id, book.name)}
                          className="w-8 h-8 rounded-xl bg-white/5 hover:bg-red-500/20 text-neutral-400 hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                          title="Defteri Sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  
                  <div className="flex items-center justify-between mt-4 pt-3 border-t border-white/5 text-[10px] font-black uppercase tracking-wider text-neutral-500 group-hover:text-indigo-400 transition-colors">
                    <span>Defteri Aç</span>
                    <ChevronRight className="w-3.5 h-3.5 transform group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}

      {/* AKTİF DEFTER BANNERI (Eğer bir defter seçildiyse) */}
      {!activeGame && selectedNotebook && (
        <div className="max-w-4xl mx-auto px-4 mt-6">
          <div className="bg-gradient-to-r from-indigo-950/60 via-neutral-900 to-indigo-900/40 border border-indigo-500/30 rounded-3xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xl backdrop-blur-md">
            <div className="flex items-center space-x-3.5">
              <div className="p-3 bg-indigo-500/20 border border-indigo-500/30 text-indigo-400 rounded-2xl shrink-0">
                <Bookmark className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-[9px] bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded font-black uppercase tracking-wider">
                    Aktif Defter
                  </span>
                  <span className="text-xs text-neutral-400 font-bold">
                    {mergedWords.length} Kelime
                  </span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-white uppercase tracking-tight mt-0.5">
                  {selectedNotebook.name}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setNewWord(prev => ({ ...prev, notebookId: selectedNotebook.id }));
                  setShowAddModal(true);
                }}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-md shadow-indigo-600/20"
              >
                <Plus className="w-3.5 h-3.5" />
                Bu Deftere Kelime Ekle
              </button>
              {selectedNotebook.id !== 'default' && (
                <>
                  <button
                    onClick={(e) => handleRenameNotebook(e, selectedNotebook.id, selectedNotebook.name)}
                    className="p-2.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-xl transition-colors cursor-pointer"
                    title="Defter Adını Düzenle"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={(e) => handleDeleteNotebook(e, selectedNotebook.id, selectedNotebook.name)}
                    className="p-2.5 bg-neutral-800 hover:bg-red-600/40 text-neutral-300 hover:text-red-400 rounded-xl transition-colors cursor-pointer"
                    title="Defteri Sil"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                onClick={() => setSelectedNotebook(null)}
                className="px-3.5 py-2.5 bg-white/5 hover:bg-white/10 text-neutral-300 text-xs font-black uppercase tracking-wider rounded-xl transition-all border border-white/10 cursor-pointer"
              >
                Tüm Defterler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAMES AND MAIN SWITCH TABS */}
      {!activeGame ? (
        <div className="max-w-4xl mx-auto px-4 mt-6">
          <div className="flex border-b border-white/5 mb-6">
            <button
              onClick={() => setActiveTab('words')}
              className={`flex-1 py-4 text-center font-black text-xs uppercase tracking-widest border-b-2 transition-all ${
                activeTab === 'words' ? 'border-indigo-500 text-white' : 'border-transparent text-neutral-400 hover:text-white'
              }`}
            >
              📚 Kelimelerim & Kartlarım ({filteredWords.length})
            </button>
            <button
              onClick={() => setActiveTab('games')}
              className={`flex-1 py-4 text-center font-black text-xs uppercase tracking-widest border-b-2 transition-all ${
                activeTab === 'games' ? 'border-emerald-500 text-white hover:text-emerald-300' : 'border-transparent text-neutral-400 hover:text-white'
              }`}
            >
              🎮 Eğitim & Oyun Alanı (Bireysel)
            </button>
          </div>

          {/* TAB 1: ITEMS GALLERY AND SEARCH */}
          {activeTab === 'words' && (
            <div className="space-y-6">
              
              {/* Filter controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-neutral-900/40 p-4 rounded-3xl border border-white/5">
                {/* Search inputs */}
                <div className="relative sm:col-span-2 md:col-span-2">
                  <Search className="absolute left-4 top-3.5 w-4 h-4 text-neutral-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Kelime, anlam veya cümlede ara..."
                    className="w-full bg-neutral-950 border border-white/5 pl-11 pr-10 py-3 rounded-2xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-white placeholder-neutral-500"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3.5 top-3.5 text-neutral-500 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Word source select */}
                <div>
                  <select
                    value={wordTypeFilter}
                    onChange={(e) => setWordTypeFilter(e.target.value as any)}
                    className="w-full bg-neutral-950 border border-white/5 p-3 rounded-2xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-neutral-300 cursor-pointer"
                  >
                    <option value="all">Kaynak: Tüm Kelimeler</option>
                    <option value="global">Kaynak: Sırça Akademi Listesi</option>
                    <option value="personal">Kaynak: Kendi Kelimelerim</option>
                  </select>
                </div>

                {/* Sort select */}
                <div>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as any)}
                    className="w-full bg-neutral-950 border border-white/5 p-3 rounded-2xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-neutral-300 cursor-pointer"
                  >
                    <option value="newest">Sıralama: En Yeni</option>
                    <option value="alphabetical">Sıralama: A-Z (İngilizce)</option>
                    <option value="alphabetical-desc">Sıralama: Z-A (İngilizce)</option>
                  </select>
                </div>
              </div>

              {/* Quick Category Filter Pills */}
              {categoriesPresent.length > 0 && (
                <div id="category-filter-bar" className="flex items-center gap-1.5 overflow-x-auto pb-1 select-none scroll-mt-24">
                  <button
                    onClick={() => setSelectedCategory('all')}
                    className={`px-3 py-1.5 rounded-xl font-black uppercase tracking-wider text-[10px] shrink-0 transition-all cursor-pointer ${
                      selectedCategory === 'all'
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                        : 'bg-neutral-900 border border-white/5 text-neutral-400 hover:text-white hover:bg-neutral-800'
                    }`}
                  >
                    Tümü ({mergedWords.length})
                  </button>
                  {categoriesPresent.map(cat => {
                    const catCount = mergedWords.filter(w => w.category === cat).length;
                    return (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3 py-1.5 rounded-xl font-black uppercase tracking-wider text-[10px] shrink-0 transition-all cursor-pointer ${
                          selectedCategory === cat
                            ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                            : 'bg-neutral-900 border border-white/5 text-neutral-400 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        {cat} ({catCount})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* ACTIONABLE GAME & MULTI-SELECT QUICK LAUNCH BAR */}
              <div className="bg-gradient-to-r from-neutral-900 via-indigo-950/40 to-neutral-900 p-4 md:p-5 rounded-3xl border border-indigo-500/25 shadow-xl space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-white/5 pb-3">
                  <div className="flex items-center space-x-2">
                    <Zap className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
                    <span className="text-xs font-black uppercase tracking-wider text-white">
                      {selectedWordIds.size > 0 
                        ? `Seçilen ${selectedWordIds.size} Özel Kelime` 
                        : selectedNotebook 
                          ? `"${selectedNotebook.name}" (${filteredWords.length} Kelime)`
                          : selectedCategory !== 'all'
                            ? `"${selectedCategory}" (${filteredWords.length} Kelime)`
                            : `Tüm Liste (${filteredWords.length} Kelime)`}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => {
                        setIsSelectionMode(prev => !prev);
                        if (isSelectionMode) setSelectedWordIds(new Set());
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                        isSelectionMode 
                          ? 'bg-amber-500 text-neutral-950 shadow-md shadow-amber-500/20' 
                          : 'bg-white/5 hover:bg-white/10 text-neutral-300 border border-white/10'
                      }`}
                    >
                      {isSelectionMode ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                      <span>{isSelectionMode ? 'Seçim Modu Açık' : 'Kelimeleri Seç'}</span>
                    </button>

                    {isSelectionMode && (
                      <>
                        <button
                          onClick={() => setSelectedWordIds(new Set(filteredWords.map(w => w.id)))}
                          className="px-2.5 py-1.5 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 text-[10px] font-black uppercase tracking-wider rounded-xl transition-all cursor-pointer"
                        >
                          Tümünü Seç ({filteredWords.length})
                        </button>
                        {selectedWordIds.size > 0 && (
                          <button
                            onClick={() => setSelectedWordIds(new Set())}
                            className="px-2.5 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-[10px] font-black uppercase tracking-wider rounded-xl transition-all cursor-pointer"
                          >
                            Temizle
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* 3 Game Launch Buttons with live counts */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    onClick={() => startFlashcards()}
                    className="p-3.5 bg-indigo-600/20 hover:bg-indigo-600 border border-indigo-500/30 hover:border-indigo-400 text-indigo-300 hover:text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center space-x-2 active:scale-95 cursor-pointer shadow-md group"
                  >
                    <Layers className="w-4 h-4 text-indigo-400 group-hover:text-white group-hover:rotate-12 transition-transform" />
                    <span>🎴 Flaşkart Başlat</span>
                  </button>

                  <button
                    onClick={() => startMatchingGame()}
                    className="p-3.5 bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/30 hover:border-emerald-400 text-emerald-300 hover:text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center space-x-2 active:scale-95 cursor-pointer shadow-md group"
                  >
                    <Puzzle className="w-4 h-4 text-emerald-400 group-hover:text-white group-hover:scale-110 transition-transform" />
                    <span>🧩 Eşleştirme Oyna</span>
                  </button>

                  <button
                    onClick={() => startQuizGame()}
                    className="p-3.5 bg-amber-600/20 hover:bg-amber-600 border border-amber-500/30 hover:border-amber-400 text-amber-300 hover:text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center space-x-2 active:scale-95 cursor-pointer shadow-md group"
                  >
                    <Trophy className="w-4 h-4 text-amber-400 group-hover:text-white group-hover:animate-bounce transition-transform" />
                    <span>🏆 Puanlı Test Başlat</span>
                  </button>
                </div>
              </div>

              {/* Loader */}
              {isLoading && (
                <div className="flex flex-col items-center justify-center py-20 text-indigo-400">
                  <RotateCcw className="w-8 h-8 animate-spin" />
                  <span className="text-xs font-black uppercase tracking-widest mt-4">Kelimeler Yükleniyor...</span>
                </div>
              )}

              {/* Empty state */}
              {!isLoading && filteredWords.length === 0 ? (
                <div className="bg-neutral-900/30 p-10 sm:p-14 text-center rounded-[2.5rem] border border-white/5 space-y-4">
                  <Languages className="w-12 h-12 text-neutral-600 mx-auto" />
                  <h3 className="text-lg font-black uppercase tracking-tight text-neutral-300">
                    {selectedNotebook ? `"${selectedNotebook.name}" Defterinde Kelime Yok` : 'Hiç Kelime Bulunamadı'}
                  </h3>
                  <p className="text-neutral-500 text-xs max-w-sm mx-auto font-medium leading-relaxed">
                    {selectedNotebook 
                      ? 'Bu deftere henüz bir kelime eklemediniz. Aşağıdaki butonla hemen bu deftere yeni kelime ekleyebilirsiniz.' 
                      : 'Arama kriterlerinizi değiştirmeyi deneyin ya da "Kelimeni Ekle" butonu ile atölyenize ilk kelimenizi kaydedin!'}
                  </p>
                  <div>
                    <button
                      onClick={() => {
                        setNewWord(prev => ({ ...prev, notebookId: selectedNotebook ? selectedNotebook.id : 'default' }));
                        setShowAddModal(true);
                      }}
                      className="px-5 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-lg shadow-indigo-600/20 inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      {selectedNotebook ? 'Bu Deftere Kelime Ekle' : 'Kelimeni Ekle'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {filteredWords.slice(0, visibleCount).map((item) => {
                      const isSelected = selectedWordIds.has(item.id);

                      return (
                        <motion.div
                          key={item.id}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          onClick={() => {
                            if (isSelectionMode) {
                              toggleWordSelection(item.id);
                            }
                          }}
                          className={`bg-neutral-900 border rounded-[2rem] p-5 sm:p-6 transition-all flex flex-col justify-between group relative ${
                            isSelected 
                              ? 'border-amber-500/70 bg-amber-500/5 ring-1 ring-amber-500/40 shadow-lg shadow-amber-500/10' 
                              : 'border-white/5 hover:border-indigo-500/20 hover:bg-neutral-900/80'
                          } ${isSelectionMode ? 'cursor-pointer' : ''}`}
                        >
                          {/* Selection Checkbox */}
                          {isSelectionMode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWordSelection(item.id);
                              }}
                              className="absolute top-4 left-4 z-10 p-1 text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-5 h-5 text-amber-400" />
                              ) : (
                                <Square className="w-5 h-5 text-neutral-600 hover:text-neutral-400" />
                              )}
                            </button>
                          )}

                          {/* Card Action Buttons */}
                          <div className="absolute top-4 right-4 flex items-center space-x-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-all z-10" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => speakWord(item.word)}
                              title="Telif ve Telaffuz"
                              className="w-8 h-8 bg-neutral-800 hover:bg-indigo-600 hover:text-white text-neutral-400 rounded-xl flex items-center justify-center transition-all cursor-pointer"
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={(e) => handleCopyWord(e, item)}
                              title="Kelime ve Anlamı Kopyala"
                              className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                                copiedWordId === item.id 
                                  ? 'bg-emerald-600 text-white' 
                                  : 'bg-neutral-800 hover:bg-emerald-600 hover:text-white text-neutral-400'
                              }`}
                            >
                              {copiedWordId === item.id ? (
                                <CheckCheck className="w-3.5 h-3.5 text-white" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {(item.isPersonal || userProfile?.role === 'admin') && (
                              <button
                                onClick={() => handleStartEdit(item)}
                                title="Kelimeyi Düzenle"
                                className="w-8 h-8 bg-neutral-800 hover:bg-amber-600 hover:text-white text-neutral-400 rounded-xl flex items-center justify-center transition-all cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(item.isPersonal || userProfile?.role === 'admin') && (
                              <button
                                onClick={() => handleDeletePersonalWord(item)}
                                title="Kelimeyi Sil"
                                className="w-8 h-8 bg-neutral-800 hover:bg-red-600 hover:text-white text-neutral-400 rounded-xl flex items-center justify-center transition-all cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className={isSelectionMode ? 'pl-8' : ''}>
                            {/* Word Details */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`text-[8px] font-black uppercase tracking-widest px-2.5 py-1 rounded-md ${
                                item.isPersonal ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                              }`}>
                                {item.isPersonal ? 'KİŞİSEL' : 'AKADEMİK'}
                              </span>
                              {item.category && (() => {
                                let catColor = 'bg-neutral-800 text-neutral-300';
                                if (item.category === 'Fiil') catColor = 'bg-sky-500/15 text-sky-300 border border-sky-500/25';
                                else if (item.category === 'İsim') catColor = 'bg-amber-500/15 text-amber-300 border border-amber-500/25';
                                else if (item.category === 'Sıfat') catColor = 'bg-purple-500/15 text-purple-300 border border-purple-500/25';
                                else if (item.category === 'Zarf') catColor = 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25';
                                else if (item.category === 'Phrasal Verb') catColor = 'bg-rose-500/15 text-rose-300 border border-rose-500/25';
                                else if (item.category === 'Cümle') catColor = 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25';
                                return (
                                  <span className={`text-[8px] px-2 rounded-md py-1 font-black uppercase tracking-wider ${catColor}`}>
                                    {item.category}
                                  </span>
                                );
                              })()}
                              {item.isPersonal && item.notebookName && !selectedNotebook && (
                                <span className="text-[8px] bg-neutral-800/80 text-neutral-400 border border-white/5 px-2 rounded-md py-1 font-bold uppercase tracking-wider flex items-center gap-1">
                                  <Bookmark className="w-2.5 h-2.5 text-indigo-400" />
                                  {item.notebookName}
                                </span>
                              )}
                            </div>

                            <h3 className="text-xl md:text-2xl font-black mt-3 text-white uppercase tracking-tight flex items-center gap-2">
                              {item.word}
                            </h3>
                            <p className="text-emerald-400 font-extrabold text-sm mt-1 uppercase tracking-tight">
                              {item.translation}
                            </p>

                            {item.example && (() => {
                              const parsed = parseExample(item.example);
                              return (
                                <div className="mt-4 pt-3 border-t border-white/5 text-left space-y-2">
                                  {parsed.en && (
                                    <div className="flex items-start gap-1.5 justify-between">
                                      <p className="text-xs text-neutral-300 italic font-semibold leading-relaxed flex-1">
                                        "{parsed.en}"
                                      </p>
                                      <button
                                        onClick={(e) => { e.stopPropagation(); speakWord(parsed.en); }}
                                        className="p-1 rounded bg-white/5 hover:bg-neutral-800 text-neutral-400 hover:text-indigo-400 transition-colors cursor-pointer shrink-0"
                                        title="Cümleyi Seslendir"
                                      >
                                        <Volume2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                  {parsed.tr && (
                                    <p className="text-xs text-emerald-400 font-medium leading-relaxed">
                                      Anlamı: {parsed.tr}
                                    </p>
                                  )}
                                  {parsed.note && (
                                    <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-[10px] text-indigo-300 font-bold leading-relaxed flex items-start gap-1.5 mt-2">
                                      <span className="shrink-0">💡</span>
                                      <span>{parsed.note}</span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>

                  {/* Mobile-optimized Pagination / Load More */}
                  {filteredWords.length > visibleCount && (
                    <div className="flex items-center justify-center gap-3 pt-4 pb-2">
                      <button
                        onClick={() => setVisibleCount(prev => prev + 50)}
                        className="px-6 py-3 bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-95 cursor-pointer inline-flex items-center gap-2"
                      >
                        <span>Daha Fazla Göster ({visibleCount} / {filteredWords.length})</span>
                        <ChevronRight className="w-4 h-4 rotate-90" />
                      </button>
                      <button
                        onClick={() => setVisibleCount(filteredWords.length)}
                        className="px-4 py-3 bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
                      >
                        Tümünü Aç
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Floating Action Bar for Selected Words */}
              {selectedWordIds.size > 0 && (
                <div className="fixed bottom-20 sm:bottom-8 left-4 right-4 max-w-xl mx-auto z-40 bg-neutral-900/95 backdrop-blur-xl border border-amber-500/50 p-3.5 rounded-3xl shadow-[0_10px_40px_rgba(0,0,0,0.8)] flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-5 duration-200">
                  <div className="flex items-center space-x-2 pl-2">
                    <Target className="w-5 h-5 text-amber-400 shrink-0" />
                    <div>
                      <span className="text-xs font-black text-white uppercase block leading-tight">
                        {selectedWordIds.size} KELİME SEÇİLDİ
                      </span>
                      <button
                        onClick={() => setSelectedWordIds(new Set())}
                        className="text-[10px] text-red-400 hover:underline font-bold"
                      >
                        Vazgeç & Temizle
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => startFlashcards()}
                      className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-md"
                    >
                      🎴 Flaşkart
                    </button>
                    <button
                      onClick={() => startMatchingGame()}
                      className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-md"
                    >
                      🧩 Eşleştirme
                    </button>
                    <button
                      onClick={() => startQuizGame()}
                      className="px-3 py-2 bg-amber-500 hover:bg-amber-400 text-neutral-950 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-md"
                    >
                      🏆 Sınav
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ACTIVE GAMES DASHBOARD */}
          {activeTab === 'games' && (
            <div className="space-y-6">
              
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                
                {/* Game Card 1: Flashcards */}
                <div className="bg-neutral-900 border border-white/5 rounded-[2.5rem] p-6 hover:border-indigo-500/30 hover:shadow-2xl hover:shadow-indigo-500/5 transition-all text-center flex flex-col justify-between">
                  <div>
                    <div className="w-14 h-14 bg-indigo-500/10 rounded-2xl border border-indigo-500/20 flex items-center justify-center mx-auto mb-6">
                      <Layers className="w-7 h-7 text-indigo-400" />
                    </div>
                    <h3 className="text-lg font-black uppercase tracking-tight">
                      {selectedNotebook ? `${selectedNotebook.name} Flaşkartları` : 'Eğitici Flaşkartlar'}
                    </h3>
                    <p className="text-neutral-400 text-xs mt-2 leading-relaxed font-bold">
                      {selectedNotebook 
                        ? `"${selectedNotebook.name}" defterindeki kelimeleri hafıza kartları yöntemiyle hızlıca ezberle!`
                        : 'Özel hafıza kartlarını çift yönlü çevirerek öğrenmeni pekiştir, kelimeleri seslendir!'}
                    </p>
                  </div>
                  <button
                    onClick={() => startFlashcards()}
                    className="w-full mt-6 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer shadow-md shadow-indigo-600/20 active:scale-98"
                  >
                    {selectedWordIds.size > 0 ? `SEÇİLENLERLE BAŞLAT (${selectedWordIds.size})` : selectedNotebook ? 'DEFTERİ BAŞLAT' : 'KARTLARI BAŞLAT'}
                  </button>
                </div>

                {/* Game Card 2: Matching Game */}
                <div className="bg-neutral-900 border border-white/5 rounded-[2.5rem] p-6 hover:border-emerald-500/30 hover:shadow-2xl hover:shadow-emerald-500/5 transition-all text-center flex flex-col justify-between">
                  <div>
                    <div className="w-14 h-14 bg-emerald-500/10 rounded-2xl border border-emerald-500/20 flex items-center justify-center mx-auto mb-6">
                      <Puzzle className="w-7 h-7 text-emerald-400" />
                    </div>
                    <h3 className="text-lg font-black uppercase tracking-tight">
                      {selectedNotebook ? `${selectedNotebook.name} Eşleştirme` : 'Eşleştirme Oyunu'}
                    </h3>
                    <p className="text-neutral-400 text-xs mt-2 leading-relaxed font-bold">
                      {selectedNotebook
                        ? `"${selectedNotebook.name}" kelimelerini ve Türkçe anlamlarını zamana karşı en hızlı şekilde eşleştir!`
                        : 'İngilizce kelimeleri ve Türkçe anlamlarını zamana karşı en hızlı şekilde eşleştir!'}
                    </p>
                  </div>
                  <button
                    onClick={() => startMatchingGame()}
                    className="w-full mt-6 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer shadow-md shadow-emerald-600/20 active:scale-98"
                  >
                    {selectedWordIds.size > 0 ? `SEÇİLENLERLE EŞLEŞTİR (${selectedWordIds.size})` : selectedNotebook ? 'EŞLEŞTİRMEYİ BAŞLAT' : 'OYUNU BAŞLAT'}
                  </button>
                </div>

                {/* Game Card 3: Quiz Mode */}
                <div className="bg-neutral-900 border border-white/5 rounded-[2.5rem] p-6 hover:border-amber-500/30 hover:shadow-2xl hover:shadow-amber-500/5 transition-all text-center flex flex-col justify-between">
                  <div>
                    <div className="w-14 h-14 bg-amber-500/10 rounded-2xl border border-amber-500/20 flex items-center justify-center mx-auto mb-6">
                      <HelpCircle className="w-7 h-7 text-amber-400" />
                    </div>
                    <h3 className="text-lg font-black uppercase tracking-tight">
                      {selectedNotebook ? `${selectedNotebook.name} Puanlı Sınavı` : 'Puanlı Mini Test'}
                    </h3>
                    <p className="text-neutral-400 text-xs mt-2 leading-relaxed font-bold">
                      {selectedNotebook
                        ? `"${selectedNotebook.name}" defterinden dinamik olarak üretilen çoktan seçmeli mini test ile kendini sınat!`
                        : 'Mevcut kelimelerden dinamik olarak üretilen çoktan seçmeli mini test ile kendini sınat!'}
                    </p>
                  </div>
                  <button
                    onClick={() => startQuizGame()}
                    className="w-full mt-6 py-3.5 bg-amber-500 hover:bg-amber-400 text-neutral-950 rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer shadow-md shadow-amber-500/20 active:scale-98"
                  >
                    {selectedWordIds.size > 0 ? `SEÇİLENLERLE SINAV (${selectedWordIds.size})` : selectedNotebook ? 'DEFTER SINAVINI BAŞLAT' : 'SINAVI BAŞLAT'}
                  </button>
                </div>

              </div>

            </div>
          )}

        </div>
      ) : (
        /* GAME SESSION PORTAL */
        <div className="max-w-2xl mx-auto px-4 mt-6">
          <div className="flex items-center justify-between mb-6">
            <button
              onClick={() => {
                setActiveGame(null);
                setIsTimerActive(false);
              }}
              className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-neutral-400 hover:text-white rounded-xl flex items-center gap-1.5 text-xs font-black uppercase transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              ATÖLYEYE GÖZ AT
            </button>
            <div className="font-bold text-xs uppercase text-neutral-400">
              {gameSourceTitle ? (
                <span>Eğitim: <span className="text-amber-400 font-black">{gameSourceTitle}</span> • <span className="text-indigo-400 font-black">{activeGame === 'flashcards' ? 'Flaşkartlar' : activeGame === 'matching' ? 'Eşleştirme Oyunu' : 'Puanlı Sınav'}</span></span>
              ) : (
                <span>Eğitim: <span className="text-indigo-400 font-black">{selectedNotebook ? `${selectedNotebook.name} ` : ''}{activeGame === 'flashcards' ? 'Flaşkartları' : activeGame === 'matching' ? 'Eşleştirme Oyunu' : 'Mini Sınavı'}</span></span>
              )}
            </div>
          </div>

          <AnimatePresence mode="wait">
            {/* 1. FLASHCARDS SCREEN */}
            {activeGame === 'flashcards' && (() => {
              const flashPool = activeFlashcardWords.length > 0 ? activeFlashcardWords : filteredWords;
              const currentWord = flashPool[flashcardIndex];

              return (
                <motion.div
                  key="flash"
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="space-y-4"
                >
                  {/* Sleek progress bar */}
                  <div className="w-full bg-neutral-900 rounded-full h-1.5 overflow-hidden border border-white/5">
                    <div 
                      className="bg-gradient-to-r from-indigo-500 to-indigo-400 h-full rounded-full transition-all duration-300"
                      style={{ width: `${Math.round(((flashcardIndex + 1) / Math.max(1, flashPool.length)) * 100)}%` }}
                    />
                  </div>

                  <div className="perspective-1000">
                    <motion.div
                      animate={{ rotateY: isFlipped ? 180 : 0 }}
                      transition={{ type: "spring", stiffness: 260, damping: 20 }}
                      style={{ transformStyle: "preserve-3d" }}
                      onClick={() => setIsFlipped(!isFlipped)}
                      className="relative w-full h-[280px] sm:h-[350px] cursor-pointer"
                    >
                      {/* FRONT */}
                      <div 
                        style={{ backfaceVisibility: "hidden" }}
                        className="absolute inset-0 bg-neutral-900 border border-white/5 rounded-[3rem] p-8 flex flex-col justify-between items-center text-center shadow-2xl"
                      >
                        <span className="text-[10px] font-black tracking-widest text-[#6366f1] uppercase">İNGİLİZCE KELİME</span>
                        
                        <div className="space-y-3">
                          <h2 className="text-3xl md:text-5xl font-black uppercase text-white leading-tight">
                            {currentWord?.word}
                          </h2>
                          {currentWord?.category && (
                            <span className="inline-block text-[9px] bg-neutral-800 text-neutral-400 px-3 py-1 rounded-full font-black uppercase tracking-wider">
                              {currentWord?.category}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col items-center space-y-1.5">
                          <div className="flex items-center space-x-2">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                speakWord(currentWord?.word);
                              }}
                              className="w-10 h-10 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 rounded-full flex items-center justify-center transition-all shadow-lg cursor-pointer"
                            >
                              <Volume2 className="w-5 h-5" />
                            </button>
                            <span className="text-neutral-500 text-[10px] font-black uppercase">({flashcardIndex + 1} / {flashPool.length})</span>
                          </div>
                          <span className="text-neutral-500 text-[9px] font-bold uppercase tracking-wider">Çevirmek için dokunun 👆</span>
                        </div>
                      </div>

                      {/* BACK */}
                      <div 
                        style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
                        className="absolute inset-0 bg-neutral-900 border border-emerald-500/20 rounded-[3rem] p-8 flex flex-col justify-between items-center text-center shadow-2xl"
                      >
                        <span className="text-[10px] font-black tracking-widest text-emerald-400 uppercase">TÜRKÇE ANLAMI</span>
                        
                        <div className="space-y-4">
                          <h2 className="text-3xl md:text-4xl font-black uppercase text-emerald-400 leading-tight">
                            {currentWord?.translation}
                          </h2>
                          {currentWord?.example && (() => {
                            const parsed = parseExample(currentWord.example);
                            return (
                              <div className="space-y-2 max-w-sm text-center">
                                {parsed.en && (
                                  <div className="flex items-center justify-center gap-1.5 max-w-sm mx-auto">
                                    <p className="text-xs text-neutral-300 italic font-semibold leading-relaxed">
                                      "{parsed.en}"
                                    </p>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); speakWord(parsed.en); }}
                                      className="p-1 rounded bg-white/5 hover:bg-neutral-800 text-neutral-400 hover:text-indigo-400 transition-colors cursor-pointer shrink-0"
                                      title="Cümleyi Seslendir"
                                    >
                                      <Volume2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                                {parsed.tr && (
                                  <p className="text-xs text-emerald-400 font-semibold leading-relaxed">
                                    ({parsed.tr})
                                  </p>
                                )}
                                {parsed.note && (
                                  <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-[9px] text-indigo-300 font-bold leading-relaxed flex items-start text-left gap-1 mt-1 mx-auto max-w-xs">
                                    <span className="shrink-0">💡</span>
                                    <span>{parsed.note}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        <span className="text-neutral-500 text-[10px] font-black uppercase">Tıklayarak Cevabı Kapat</span>
                      </div>
                    </motion.div>
                  </div>

                  {/* CONTROLS */}
                  <div className="flex items-center justify-between gap-3">
                    <button
                      onClick={() => {
                        setIsFlipped(false);
                        setFlashcardIndex(prev => (prev - 1 + flashPool.length) % flashPool.length);
                      }}
                      className="flex-1 py-4 bg-neutral-900 hover:bg-neutral-800 text-white rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all cursor-pointer"
                    >
                      Önceki Kart
                    </button>
                    <button
                      onClick={() => {
                        setIsFlipped(false);
                        setFlashcardIndex(Math.floor(Math.random() * flashPool.length));
                      }}
                      title="Rastgele Karıştır"
                      className="px-4 py-4 bg-neutral-900 hover:bg-neutral-800 text-indigo-400 hover:text-white rounded-2xl font-black text-xs transition-all active:scale-95 cursor-pointer border border-white/5"
                    >
                      <Shuffle className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        setIsFlipped(false);
                        setFlashcardIndex(prev => (prev + 1) % flashPool.length);
                      }}
                      className="flex-1 py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all cursor-pointer shadow-lg shadow-indigo-600/20"
                    >
                      Sonraki Kart
                    </button>
                  </div>
                </motion.div>
              );
            })()}

            {/* 2. MATCHING GAME SCREEN */}
            {activeGame === 'matching' && (
              <motion.div
                key="matching"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {/* Score bar */}
                <div className="grid grid-cols-2 gap-4 bg-neutral-900/60 p-4 rounded-2xl border border-white/5">
                  <div className="text-center">
                    <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">TOPLAM HAMLE</span>
                    <span className="text-xl font-black text-indigo-400">{matchingMoves}</span>
                  </div>
                  <div className="text-center border-l border-white/5">
                    <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">GEÇEN SÜRE</span>
                    <span className="text-xl font-black text-emerald-400">{matchingTime} saniye</span>
                  </div>
                </div>

                {matchingCards.length > 0 && matchedIds.length === matchingCards.length / 2 ? (
                  <div className="bg-neutral-900/40 p-8 rounded-[2.5rem] border border-emerald-500/20 text-center space-y-4 shadow-2xl">
                    <CheckCircle className="w-16 h-16 text-emerald-400 mx-auto animate-bounce" />
                    <h3 className="text-2xl font-black uppercase tracking-tight text-white">MÜKEMMEL EŞLEŞTİRME!</h3>
                    <p className="text-neutral-400 text-sm font-semibold max-w-sm mx-auto leading-relaxed">
                      Tebrikler! {matchingCards.length / 2} kelimeyi başarıyla eşleştirdiniz.
                    </p>

                    <div className="grid grid-cols-3 gap-3 max-w-md mx-auto bg-neutral-950/60 p-4 rounded-2xl border border-white/5">
                      <div className="text-center">
                        <span className="text-[10px] text-amber-400 font-black uppercase tracking-wider block">KAZANILAN PUAN</span>
                        <span className="text-2xl font-black text-amber-400">+{matchingPoints}</span>
                      </div>
                      <div className="text-center border-x border-white/5">
                        <span className="text-[10px] text-indigo-400 font-black uppercase tracking-wider block">HAMLE</span>
                        <span className="text-2xl font-black text-white">{matchingMoves}</span>
                      </div>
                      <div className="text-center">
                        <span className="text-[10px] text-emerald-400 font-black uppercase tracking-wider block">SÜRE</span>
                        <span className="text-2xl font-black text-white">{matchingTime}s</span>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                      <button
                        onClick={() => startMatchingGame()}
                        className="px-6 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer shadow-lg shadow-emerald-600/20"
                      >
                        Tekrar Oyna
                      </button>
                      <button
                        onClick={() => {
                          setActiveGame(null);
                          setIsTimerActive(false);
                        }}
                        className="px-6 py-3.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer"
                      >
                        Atölyeye Dön
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {matchingCards.map(card => {
                      const isMatched = matchedIds.includes(card.wordId);
                      const isSelected = selectedCard?.id === card.id;
                      const isMismatched = mismatchedIds.includes(card.id);

                      let cardStyle = 'bg-neutral-900 border-white/5 text-white hover:border-neutral-700 hover:bg-neutral-900/80 cursor-pointer';
                      if (isMatched) {
                        cardStyle = 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400/50 cursor-not-allowed opacity-40';
                      } else if (isMismatched) {
                        cardStyle = 'bg-red-500/25 border-red-500 text-red-300 animate-pulse scale-95 shadow-lg shadow-red-500/20';
                      } else if (isSelected) {
                        cardStyle = 'bg-indigo-600 border-indigo-400 text-white shadow-lg shadow-indigo-600/30 scale-102 ring-2 ring-indigo-400';
                      }

                      return (
                        <button
                          key={card.id}
                          onClick={() => handleCardClick(card)}
                          disabled={isMatched}
                          className={`p-4 min-h-[75px] rounded-2xl border flex items-center justify-center text-center font-black text-xs md:text-sm uppercase tracking-tight transition-all active:scale-95 ${cardStyle}`}
                        >
                          {card.text}
                        </button>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {/* 3. QUIZ SCREEN */}
            {activeGame === 'quiz' && (
              quizFinished ? (
                <motion.div
                  key="quiz-finished"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-neutral-900 border border-white/5 p-8 rounded-[2.5rem] text-center space-y-6 shadow-2xl"
                >
                  <div className="w-20 h-20 bg-amber-500/10 border border-amber-500/30 rounded-3xl flex items-center justify-center mx-auto text-amber-400 shadow-xl shadow-amber-500/10">
                    <Trophy className="w-10 h-10 animate-bounce" />
                  </div>
                  <div>
                    <h3 className="text-2xl sm:text-3xl font-black uppercase text-white tracking-tight">
                      SINAV TAMAMLANDI!
                    </h3>
                    <p className="text-neutral-400 text-xs sm:text-sm font-semibold mt-1">
                      {gameSourceTitle ? `${gameSourceTitle} üzerinden sınandınız.` : selectedNotebook ? `"${selectedNotebook.name}" defterinizdeki kelimelerle sınandınız.` : 'Genel kelime haznenizden sınandınız.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-3 max-w-md mx-auto bg-neutral-950/60 p-4 rounded-2xl border border-white/5">
                    <div className="text-center">
                      <span className="text-[10px] text-amber-400 font-black uppercase tracking-wider block">TOPLAM PUAN</span>
                      <span className="text-2xl font-black text-amber-400">{quizScore.points}</span>
                    </div>
                    <div className="text-center border-x border-white/5">
                      <span className="text-[10px] text-emerald-400 font-black uppercase tracking-wider block">DOĞRU</span>
                      <span className="text-2xl font-black text-white">{quizScore.correct}</span>
                    </div>
                    <div className="text-center">
                      <span className="text-[10px] text-red-400 font-black uppercase tracking-wider block">YANLIŞ</span>
                      <span className="text-2xl font-black text-white">{quizScore.wrong}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-4 text-xs font-bold text-neutral-400">
                    {quizScore.maxStreak >= 2 && (
                      <span className="px-3 py-1 bg-amber-500/10 text-amber-300 rounded-full border border-amber-500/20">
                        🔥 En Yüksek Seri: {quizScore.maxStreak}x
                      </span>
                    )}
                    <span className="px-3 py-1 bg-indigo-500/10 text-indigo-300 rounded-full border border-indigo-500/20">
                      🎯 Başarı Oranı: %{Math.round((quizScore.correct / Math.max(1, quizQuestions.length)) * 100)}
                    </span>
                  </div>

                  <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-bold leading-relaxed max-w-md mx-auto">
                    {quizScore.correct === quizQuestions.length
                      ? "🌟 Kusursuz Başarı! Tüm kelimeleri eksiksiz ve doğru yanıtladınız."
                      : quizScore.correct >= Math.ceil(quizQuestions.length * 0.7)
                        ? "👏 Harika Sonuç! Kelime bilginiz ve refleksleriniz oldukça güçlü."
                        : "💪 İyi bir pratik oldu! Yanlış yaptığınız kelimeleri tekrar çözerek pekiştirebilirsiniz."}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                    <button
                      onClick={() => startQuizGame()}
                      className="px-6 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer shadow-lg shadow-indigo-600/20"
                    >
                      Tekrar Çöz
                    </button>
                    <button
                      onClick={() => {
                        setActiveGame(null);
                        setQuizFinished(false);
                      }}
                      className="px-6 py-3.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer"
                    >
                      Atölyeye Dön
                    </button>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="quiz"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="space-y-6"
                >
                  {/* Score badge bar */}
                  <div className="flex items-center justify-between bg-neutral-900/60 px-5 py-3 rounded-2xl border border-white/5">
                    <div className="flex items-center space-x-2">
                      <span className="text-[10px] text-neutral-400 font-black uppercase tracking-widest">
                        SORU {currentQuizIndex + 1} / {quizQuestions.length}
                      </span>
                      {quizScore.streak >= 2 && (
                        <span className="text-[10px] bg-amber-500/20 border border-amber-500/30 text-amber-300 px-2 py-0.5 rounded-full font-black flex items-center gap-1 animate-pulse">
                          🔥 {quizScore.streak}x SERİ
                        </span>
                      )}
                    </div>
                    <div className="flex items-center space-x-3 text-xs font-bold font-mono">
                      <span className="text-amber-400 font-black">⭐️ {quizScore.points} P</span>
                      <span className="text-neutral-600">•</span>
                      <span className="text-emerald-400">✓ {quizScore.correct}</span>
                      <span className="text-neutral-600">•</span>
                      <span className="text-red-400">✗ {quizScore.wrong}</span>
                    </div>
                  </div>

                  <div className="bg-neutral-900 border border-white/5 p-6 sm:p-8 rounded-[2.5rem] space-y-6 shadow-xl">
                    {/* Speaker and word */}
                    <div className="flex flex-col items-center text-center space-y-3">
                      <button
                        onClick={() => speakWord(quizQuestions[currentQuizIndex].word)}
                        className="w-12 h-12 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 rounded-full flex items-center justify-center transition-all cursor-pointer"
                      >
                        <Volume2 className="w-5 h-5 animate-pulse" />
                      </button>
                      <span className="text-[9px] text-[#818cf8] font-black uppercase tracking-widest">Bu Kelimenin Türkçe Anlamı Nedir?</span>
                      <h2 className="text-3xl md:text-5xl font-black uppercase text-white tracking-tighter">
                        {quizQuestions[currentQuizIndex].word}
                      </h2>
                    </div>

                    {/* Options */}
                    <div className="grid grid-cols-1 gap-3 pt-4">
                      {quizQuestions[currentQuizIndex].options.map((opt: string, optIdx: number) => {
                        const isCorrectAnswer = optIdx === quizQuestions[currentQuizIndex].correctAnswer;
                        const isSelectedAnswer = optIdx === selectedQuizAnswer;
                        
                        let btnStyle = 'bg-neutral-950 border-white/5 text-white hover:border-neutral-700';
                        if (isAnswerRevealed) {
                          if (isCorrectAnswer) btnStyle = 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400';
                          else if (isSelectedAnswer) btnStyle = 'bg-red-500/15 border-red-500/30 text-red-500';
                          else btnStyle = 'bg-neutral-950/40 border-transparent text-neutral-500 active:scale-100 cursor-not-allowed';
                        }

                        return (
                          <button
                            key={optIdx}
                            disabled={isAnswerRevealed}
                            onClick={() => handleSelectQuizAnswer(optIdx)}
                            className={`w-full p-4 rounded-2xl border text-left font-semibold text-sm transition-all flex items-center justify-between active:scale-98 ${btnStyle} ${!isAnswerRevealed ? 'cursor-pointer' : ''}`}
                          >
                            <span className="flex items-center space-x-3">
                              <span className="font-bold text-xs uppercase text-neutral-500">{['A', 'B', 'C', 'D'][optIdx]})</span>
                              <span>{opt}</span>
                            </span>
                            
                            {isAnswerRevealed && isCorrectAnswer && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                            {isAnswerRevealed && isSelectedAnswer && !isCorrectAnswer && <X className="w-4 h-4 text-red-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {isAnswerRevealed && (
                    <button
                      onClick={handleNextQuiz}
                      className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-black text-xs uppercase tracking-widest transition-all shadow-xl shadow-indigo-600/10 cursor-pointer"
                    >
                      {currentQuizIndex + 1 < quizQuestions.length ? 'Sonraki Soru' : 'Sınavı Tamamla'}
                    </button>
                  )}
                </motion.div>
              )
            )}
          </AnimatePresence>
        </div>
      )}

      {/* --- ADD WORD MODAL --- */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-neutral-950/80 backdrop-blur-md" onClick={() => setShowAddModal(false)} />
            
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-neutral-900 border border-white/10 w-full max-w-md rounded-[2.5rem] p-6 sm:p-8 relative z-10 text-left overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/5 pb-4 mb-6">
                <div className="flex items-center space-x-2.5">
                  <Bookmark className="w-5 h-5 text-indigo-400" />
                  <h3 className="text-lg font-black uppercase tracking-tight text-white">YENİ KELİME EKLE</h3>
                </div>
                <button
                  onClick={() => setShowAddModal(false)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-neutral-400 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAddWord} className="space-y-4">
                
                <div>
                  <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2 flex items-center justify-between">
                    <span>YABANCI KELİME (WORD / EN)</span>
                    <button
                      type="button"
                      onClick={handleWorkshopAutoTranslate}
                      disabled={isTranslatingWord || !newWord.word.trim()}
                      className="text-[9px] font-black text-indigo-400 hover:text-indigo-300 uppercase flex items-center underline ml-2 cursor-pointer disabled:text-neutral-600 transition-colors"
                    >
                      {isTranslatingWord ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin mr-1" />
                          Çevriliyor...
                        </>
                      ) : (
                        <>
                          <Languages className="w-3 h-3 mr-1" />
                          OTOMATİK ÇEVİR & ALGILA
                        </>
                      )}
                    </button>
                  </label>
                  <input
                    type="text"
                    required
                    value={newWord.word}
                    onChange={(e) => setNewWord({ ...newWord, word: e.target.value })}
                    placeholder="E.g., Benevolent"
                    className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-white shadow-inner placeholder-neutral-600 focus:border-indigo-500 transition-all"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2">TÜRKÇE ANLAMI (TRANSLATION / TR)</label>
                  <input
                    type="text"
                    required
                    value={newWord.translation}
                    onChange={(e) => handleTranslationChange(e.target.value)}
                    placeholder={isTranslatingWord ? "Sırça Translate ile çevriliyor..." : "E.g., Yardımsever, iyiliksever"}
                    className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-white shadow-inner placeholder-neutral-600 focus:border-indigo-500 transition-all"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2">KATEGORİ</label>
                    <select
                      value={newWord.category}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-xs focus:ring-2 focus:ring-indigo-500 outline-none text-neutral-300"
                    >
                      {textCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2 font-black">KELİME DEFTERİ</label>
                    <select
                      value={selectedNotebook ? selectedNotebook.id : newWord.notebookId}
                      disabled={!!selectedNotebook}
                      onChange={(e) => setNewWord({ ...newWord, notebookId: e.target.value })}
                      className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-xs focus:ring-2 focus:ring-indigo-500 outline-none text-neutral-300 disabled:opacity-50"
                    >
                      {selectedNotebook ? (
                        <option value={selectedNotebook.id}>{selectedNotebook.name}</option>
                      ) : (
                        notebooks.map(book => <option key={book.id} value={book.id}>{book.name}</option>)
                      )}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2">ÖRNEK CÜMLE (OPSİYONEL)</label>
                  <textarea
                    value={newWord.example}
                    onChange={(e) => setNewWord({ ...newWord, example: e.target.value })}
                    placeholder="A benevolent donor helped feed families..."
                    rows={2}
                    className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-semibold text-xs focus:ring-2 focus:ring-indigo-500 outline-none text-white shadow-inner placeholder-neutral-600 resize-none"
                  />
                </div>

                {addStatus.type && (
                  <div className={`p-4 rounded-xl text-center font-bold text-xs ${
                    addStatus.type === 'success' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'
                  }`}>
                    {addStatus.message}
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-4 mt-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer"
                >
                  KAYDET VE ATÖLYEYE EKLE
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* --- ADD NOTEBOOK MODAL --- */}
      <AnimatePresence>
        {showAddNotebookModal && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-neutral-950/80 backdrop-blur-md" onClick={() => setShowAddNotebookModal(false)} />
            
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-neutral-900 border border-white/10 w-full max-w-sm rounded-[2.5rem] p-6 sm:p-8 relative z-10 text-left overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/5 pb-4 mb-6">
                <div className="flex items-center space-x-2.5">
                  <BookOpen className="w-5 h-5 text-indigo-400" />
                  <h3 className="text-lg font-black uppercase tracking-tight text-white">YENİ DEFTER OLUŞTUR</h3>
                </div>
                <button
                  onClick={() => setShowAddNotebookModal(false)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-neutral-400 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAddNotebook} className="space-y-4">
                <div>
                  <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2 font-black">Defter İsmi</label>
                  <input
                    type="text"
                    required
                    value={newNotebookName}
                    onChange={(e) => setNewNotebookName(e.target.value)}
                    placeholder="E.g., YDS Hazırlık, Almanca Kelimeler..."
                    className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-white shadow-inner placeholder-neutral-600"
                  />
                </div>

                {notebookAddStatus.type && (
                  <div className={`p-4 rounded-xl text-center font-bold text-xs ${
                    notebookAddStatus.type === 'success' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'
                  }`}>
                    {notebookAddStatus.message}
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-4 mt-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer"
                >
                  DEFTERİ OLUŞTUR
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* --- EDIT WORD MODAL --- */}
      <AnimatePresence>
        {showEditModal && editingWord && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-neutral-950/80 backdrop-blur-md" onClick={() => setShowEditModal(false)} />
            
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-neutral-900 border border-white/10 w-full max-w-md rounded-[2.5rem] p-6 sm:p-8 relative z-10 text-left overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/5 pb-4 mb-6">
                <div className="flex items-center space-x-2.5">
                  <Edit3 className="w-5 h-5 text-amber-400" />
                  <h3 className="text-lg font-black uppercase tracking-tight text-white">KELİMEYİ DÜZENLE</h3>
                </div>
                <button
                  onClick={() => setShowEditModal(false)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-neutral-400 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-4">
                <div>
                  <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2 flex items-center justify-between">
                    <span>YABANCI KELİME (WORD / EN)</span>
                    <button
                      type="button"
                      onClick={handleTranslateEditingWord}
                      disabled={isTranslatingEdit || !editingWord.word.trim()}
                      className="text-[9px] font-black text-indigo-400 hover:text-indigo-300 uppercase flex items-center underline ml-2 cursor-pointer disabled:text-neutral-600 transition-colors"
                    >
                      {isTranslatingEdit ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin mr-1" />
                          Çevriliyor...
                        </>
                      ) : (
                        <>
                          <Languages className="w-3 h-3 mr-1" />
                          OTOMATİK ÇEVİR & ALGILA
                        </>
                      )}
                    </button>
                  </label>
                  <input
                    type="text"
                    required
                    value={editingWord.word}
                    onChange={(e) => setEditingWord({ ...editingWord, word: e.target.value })}
                    className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-white shadow-inner placeholder-neutral-600 focus:border-indigo-500 transition-all"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2">TÜRKÇE ANLAMI (TRANSLATION / TR)</label>
                  <input
                    type="text"
                    required
                    value={editingWord.translation}
                    onChange={(e) => setEditingWord({ ...editingWord, translation: e.target.value })}
                    className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-sm focus:ring-2 focus:ring-indigo-500 outline-none text-white shadow-inner placeholder-neutral-600 focus:border-indigo-500 transition-all"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2">KATEGORİ</label>
                    <select
                      value={editingWord.category || 'Kelime'}
                      onChange={(e) => setEditingWord({ ...editingWord, category: e.target.value })}
                      className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-xs focus:ring-2 focus:ring-indigo-500 outline-none text-neutral-300"
                    >
                      {textCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2 font-black">DEFTERİ DEĞİŞTİR</label>
                    <select
                      value={editingWord.notebookId || 'default'}
                      disabled={!editingWord.isPersonal}
                      onChange={(e) => setEditingWord({ ...editingWord, notebookId: e.target.value })}
                      className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-bold text-xs focus:ring-2 focus:ring-indigo-500 outline-none text-neutral-300 disabled:opacity-50"
                    >
                      {notebooks.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] text-neutral-400 font-black uppercase tracking-widest block mb-2">ÖRNEK CÜMLE (OPSİYONEL)</label>
                  <textarea
                    value={editingWord.example || ''}
                    onChange={(e) => setEditingWord({ ...editingWord, example: e.target.value })}
                    rows={2}
                    className="w-full bg-neutral-950 border border-white/5 p-3.5 rounded-xl font-semibold text-xs focus:ring-2 focus:ring-indigo-500 outline-none text-white shadow-inner placeholder-neutral-600 resize-none"
                  />
                </div>

                {editStatus.type && (
                  <div className={`p-4 rounded-xl text-center font-bold text-xs ${
                    editStatus.type === 'success' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'
                  }`}>
                    {editStatus.message}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="w-full py-4 mt-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer flex items-center justify-center space-x-2 disabled:opacity-50"
                >
                  {isSavingEdit ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>KAYDEDİLİYOR...</span>
                    </>
                  ) : (
                    <span>GÜNCELLEMEYİ KAYDET</span>
                  )}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
