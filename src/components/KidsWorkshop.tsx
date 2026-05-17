import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Puzzle, BookOpen, Music, ChevronLeft } from 'lucide-react';
import { UserProfile } from '../types';

interface KidsWorkshopProps {
  userProfile: UserProfile | null;
  onBack: () => void;
}

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Puzzle, BookOpen, Music, ChevronLeft, Loader2, Play, Volume2 } from 'lucide-react';
import { UserProfile } from '../types';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, query, orderBy, onSnapshot, addDoc, serverTimestamp, deleteDoc, doc } from 'firebase/firestore';
import { generateKidsStory } from '../services/geminiService';
import { UPLOADER_MODELS } from '../constants';

interface KidsWorkshopProps {
  userProfile: UserProfile | null;
  onBack: () => void;
}

function StoriesMode({ userProfile }: { userProfile: UserProfile | null }) {
  const [stories, setStories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showGenerateMenu, setShowGenerateMenu] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [selectedModel, setSelectedModel] = useState(UPLOADER_MODELS[0].id);
  const [isGenerating, setIsGenerating] = useState(false);
  const [readingStory, setReadingStory] = useState<any | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'kids_stories'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(q, (snap) => {
      setStories(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setIsLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'kids_stories');
      setIsLoading(false);
    });
    return () => unsub();
  }, []);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setIsGenerating(true);
    try {
      const storyData = await generateKidsStory(prompt, selectedModel);
      await addDoc(collection(db, 'kids_stories'), {
        title: storyData.title,
        content: storyData.content,
        characters: storyData.characters,
        createdBy: userProfile?.uid,
        createdAt: serverTimestamp()
      });
      setShowGenerateMenu(false);
      setPrompt('');
    } catch (err: any) {
      alert("Hata oluştu: " + err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const deleteStory = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm("Emin misiniz?")) return;
    await deleteDoc(doc(db, 'kids_stories', id));
  };

  const playStory = (text: string) => {
    window.speechSynthesis.cancel();
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'tr-TR';
    utterance.rate = 0.8;
    utterance.pitch = 1.2;
    utterance.onend = () => setIsPlaying(false);
    setIsPlaying(true);
    window.speechSynthesis.speak(utterance);
  };

  if (readingStory) {
    return (
      <div className="bg-white p-6 md:p-10 rounded-3xl shadow-sm border border-neutral-100 relative">
        <button 
          onClick={() => { window.speechSynthesis.cancel(); setIsPlaying(false); setReadingStory(null); }}
          className="absolute top-6 left-6 p-2 bg-neutral-100 rounded-full hover:bg-neutral-200"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
        <div className="text-center mt-6 md:mt-0 mb-8">
          <BookOpen className="w-16 h-16 text-emerald-500 mx-auto mb-4" />
          <h2 className="text-3xl font-black text-neutral-800">{readingStory.title}</h2>
          <div className="flex justify-center flex-wrap gap-2 mt-4">
            {readingStory.characters?.map((c: string, idx: number) => (
              <span key={idx} className="px-3 py-1 bg-emerald-100 text-emerald-700 rounded-full text-xs font-bold uppercase">{c}</span>
            ))}
          </div>
        </div>
        
        <div className="bg-emerald-50/50 p-6 rounded-2xl mb-8 whitespace-pre-wrap text-lg md:text-xl font-medium text-neutral-700 leading-relaxed max-w-3xl mx-auto shadow-inner">
          {readingStory.content}
        </div>

        <div className="flex justify-center">
          <button 
            onClick={() => playStory(readingStory.content)}
            className={`flex items-center space-x-3 px-8 py-4 rounded-full font-black text-white shadow-lg transition-transform hover:scale-105 active:scale-95 ${isPlaying ? 'bg-amber-500 shadow-amber-500/30' : 'bg-emerald-500 shadow-emerald-500/30'}`}
          >
            <Volume2 className="w-6 h-6" />
            <span>{isPlaying ? 'Durdur' : 'Sesli Dinle'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-neutral-800">Hikaye Atölyesi</h2>
          <p className="text-neutral-500">Sihirli masallara hoş geldin!</p>
        </div>
        <button 
          onClick={() => setShowGenerateMenu(!showGenerateMenu)}
          className="px-6 py-3 bg-emerald-100 text-emerald-700 rounded-xl font-bold hover:bg-emerald-200 transition-colors shrink-0 whitespace-nowrap"
        >
          + Yeni Yapay Zeka Hikayesi
        </button>
      </div>

      <AnimatePresence>
        {showGenerateMenu && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="bg-emerald-50 border border-emerald-100 p-6 rounded-2xl space-y-4 mb-6">
              <input 
                type="text" 
                placeholder="Örn: 3 yaş için diş fırçalamayı sevdiren Keloğlan hikayesi..."
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                className="w-full p-4 rounded-xl border-dashed border-2 border-emerald-200 focus:outline-none focus:border-emerald-400 focus:ring-4 focus:ring-emerald-400/20 transition-all font-medium text-lg placeholder-emerald-300"
              />
              <div className="flex flex-col md:flex-row items-stretch md:items-center gap-4">
                 <select 
                   value={selectedModel} 
                   onChange={e => setSelectedModel(e.target.value)}
                   className="flex-grow p-4 rounded-xl border border-emerald-200 focus:outline-none focus:ring-4 focus:ring-emerald-400/20 appearance-none bg-white font-bold text-emerald-800"
                 >
                   {UPLOADER_MODELS.map(m => (
                     <option key={m.id} value={m.id}>{m.name} - {m.desc}</option>
                   ))}
                 </select>
                 <button 
                   onClick={handleGenerate}
                   disabled={isGenerating || !prompt.trim()}
                   className="md:w-auto w-full px-8 py-4 bg-emerald-500 text-white rounded-xl font-black shrink-0 hover:bg-emerald-600 active:scale-95 transition-all disabled:opacity-50 disabled:active:scale-100 flex items-center justify-center gap-2"
                 >
                   {isGenerating ? <><Loader2 className="w-5 h-5 animate-spin" /> Üretiliyor...</> : 'Oluştur 🪄'}
                 </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {isLoading ? (
          <div className="col-span-full py-20 flex justify-center"><Loader2 className="w-10 h-10 text-emerald-300 animate-spin" /></div>
        ) : stories.length === 0 ? (
          <div className="col-span-full py-20 text-center text-neutral-400">Henüz hikaye bulunmuyor.</div>
        ) : (
          stories.map(story => (
            <div 
              key={story.id} 
              onClick={() => setReadingStory(story)}
              className="bg-white p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] border-2 border-transparent hover:border-emerald-200 transition-all cursor-pointer group hover:-translate-y-1"
            >
              <div className="w-16 h-16 bg-emerald-100 text-emerald-500 rounded-2xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform shadow-inner">
                <BookOpen className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-neutral-800 mb-2 truncate">{story.title}</h3>
              <p className="text-neutral-500 text-sm line-clamp-2 mb-4 leading-relaxed">{story.content}</p>
              
              <div className="flex items-center justify-between mt-auto">
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 flex items-center gap-1">
                  <Play className="w-3 h-3" /> Oku
                </span>
                {userProfile?.role === 'admin' && (
                  <button 
                    onClick={(e) => deleteStory(e, story.id)}
                    className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    Sil
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

    </div>
  );
}

const WORDS = [
  { word: "KEDİ", syllables: ["KE", "Dİ"], emoji: "🐱" },
  { word: "KÖPEK", syllables: ["KÖ", "PEK"], emoji: "🐶" },
  { word: "ELMA", syllables: ["EL", "MA"], emoji: "🍎" },
  { word: "BALIK", syllables: ["BA", "LIK"], emoji: "🐟" },
  { word: "GÜNEŞ", syllables: ["GÜ", "NEŞ"], emoji: "☀️" },
  { word: "ARABA", syllables: ["A", "RA", "BA"], emoji: "🚗" },
  { word: "KUŞ", syllables: ["KUŞ"], emoji: "🐦" },
  { word: "AĞAÇ", syllables: ["A", "ĞAÇ"], emoji: "🌳" }
];

const toTRLower = (str: string) => {
  return str.replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase();
};

const getPhonetic = (char: string) => {
  const c = toTRLower(char);
  const phoneticMap: Record<string, string> = {
    'b': 'bı', 'c': 'cı', 'ç': 'çı', 'd': 'dı', 'f': 'fı', 'g': 'gı', 'ğ': 'ğ', 'h': 'hı', 'j': 'jı', 
    'k': 'kı', 'l': 'lı', 'm': 'mı', 'n': 'nı', 'p': 'pı', 'r': 'rı', 's': 'sı', 'ş': 'şı', 't': 'tı', 
    'v': 'vı', 'y': 'yı', 'z': 'zı'
  };
  return phoneticMap[c] || c;
};

function ABCMode() {
  const [currentWordIndex, setCurrentWordIndex] = useState(0);
  const [placedLetters, setPlacedLetters] = useState<string[]>([]);
  const [celebrate, setCelebrate] = useState(false);
  const [teacherMessage, setTeacherMessage] = useState("Harfleri birleştirerek kelimeleri bulalım! Hazır mısın?");

  const current = WORDS[currentWordIndex];
  const targetLetters = current.word.split("");

  const syllableData = React.useMemo(() => {
    let currentIndex = 0;
    return current.syllables.map(s => {
      const start = currentIndex;
      const end = currentIndex + s.length - 1;
      currentIndex += s.length;
      return { text: s, start, end };
    });
  }, [current]);

  const [scrambled, setScrambled] = useState<string[]>([]);

  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    const shuffled = [...current.word.split("")].sort(() => Math.random() - 0.5);
    setScrambled(shuffled);
    setPlacedLetters([]);
    setCelebrate(false);
    setTeacherMessage(`${current.word} kelimesini yazalım! Sorduğum sese dokun.`);
    speakTeacher(`${toTRLower(current.word)} kelimesini yazalım! Sorduğum sese dokun.`);
  }, [currentWordIndex, current.word]);

  const speakTeacher = (text: string, onEndCallback?: () => void) => {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'tr-TR';
    utterance.rate = 0.8;
    utterance.pitch = 1.3;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => {
      setIsSpeaking(false);
      onEndCallback && onEndCallback();
    };
    utterance.onerror = () => {
      setIsSpeaking(false);
      onEndCallback && onEndCallback();
    };
    window.speechSynthesis.speak(utterance);
  };

  const handleLetterClick = (letter: string, idx: number) => {
    if (isSpeaking || window.speechSynthesis.speaking) return;

    const nextRequired = targetLetters[placedLetters.length];
    
    if (letter === nextRequired) {
      const newPlaced = [...placedLetters, letter];
      setPlacedLetters(newPlaced);
      
      const newScrambled = [...scrambled];
      newScrambled.splice(idx, 1);
      setScrambled(newScrambled);

      const justAssignedIndex = newPlaced.length - 1;
      const attachedSyllable = syllableData.find(s => s.end === justAssignedIndex);

      if (newPlaced.length === targetLetters.length) {
        const goToNext = () => {
          setTimeout(() => {
            if (currentWordIndex < WORDS.length - 1) {
              setCurrentWordIndex(prev => prev + 1);
            } else {
               setCurrentWordIndex(0);
            }
          }, 1000);
        };

        if (attachedSyllable && attachedSyllable.start < attachedSyllable.end) {
          const lettersInSyllable = newPlaced.slice(attachedSyllable.start, attachedSyllable.end + 1);
          const writtenLetters = lettersInSyllable.join(" ve ");
          const spokenLetters = lettersInSyllable.map(getPhonetic).join(" ve ");
          
          const spokenWord = toTRLower(current.word);
          const spokenSyllable = toTRLower(attachedSyllable.text);
          
          const msg = `${writtenLetters} birleşti, ${attachedSyllable.text} oldu! Ve kelimemiz: ${current.word}!`;
          const spokenMsg = `${spokenLetters} birleşti... ${spokenSyllable} oldu. Ve kelimemiz: ${spokenWord}!`;
          
          setTeacherMessage(msg);
          speakTeacher(spokenMsg, goToNext);
        } else {
          const spokenWord = toTRLower(current.word);
          const msg = `Harika! Kelimemiz: ${current.word}!`;
          const spokenMsg = `Harika... Kelimemiz: ${spokenWord}!`;
          
          setTeacherMessage(msg);
          speakTeacher(spokenMsg, goToNext);
        }
        
        setCelebrate(true);
      } else if (attachedSyllable) {
        if (attachedSyllable.start < attachedSyllable.end) {
          const lettersInSyllable = newPlaced.slice(attachedSyllable.start, attachedSyllable.end + 1);
          const writtenLetters = lettersInSyllable.join(" ve ");
          const spokenLetters = lettersInSyllable.map(getPhonetic).join(" ve ");
          const spokenSyllable = toTRLower(attachedSyllable.text);
          
          const msg = `Aferin! ${writtenLetters} birleşti, ${attachedSyllable.text} oldu!`;
          const spokenMsg = `Aferin! ${spokenLetters} birleşti... ${spokenSyllable} oldu!`;
          
          setTeacherMessage(msg);
          speakTeacher(spokenMsg);
        } else {
          const spoken = getPhonetic(letter);
          const msg = `Süper! Bu ${letter} sesi.`;
          const spokenMsg = `Süper! Bu ${spoken} sesi.`;
          setTeacherMessage(msg);
          speakTeacher(spokenMsg);
        }
      } else {
        const spoken = getPhonetic(letter);
        const msg = `Dikkatli dinle: ${letter}`;
        const spokenMsg = `Doğru yoldasın! ${spoken} sesi.`;
        setTeacherMessage(msg);
        speakTeacher(spokenMsg);
      }
    } else {
      const soundWritten = letter;
      const reqSoundWritten = nextRequired;
      const spoken = getPhonetic(letter);
      const reqSpoken = getPhonetic(nextRequired);
      
      const errExpl = `A a... O dokunduğun ${soundWritten} sesi. Acaba ${reqSoundWritten} sesini bulabilir misin?`;
      const spokenErr = `A a. O dokunduğun ${spoken} sesi. Acaba ${reqSpoken} sesini bulabilir misin?`;
      setTeacherMessage(errExpl);
      speakTeacher(spokenErr);
    }
  };

  return (
    <div className="bg-white p-6 md:p-12 rounded-3xl shadow-sm border border-neutral-100 flex flex-col items-center min-h-[60vh] relative overflow-hidden">
      {celebrate && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="absolute inset-0 pointer-events-none flex items-center justify-center bg-white/90 z-20 overflow-hidden"
        >
          {/* Confetti particles */}
          {Array.from({ length: 30 }).map((_, i) => (
            <motion.div
              key={i}
              className="absolute w-3 h-3 md:w-5 md:h-5 rounded-full"
              style={{
                backgroundColor: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'][Math.floor(Math.random() * 5)],
                left: `${Math.random() * 100}%`,
                top: `-10%`
              }}
              animate={{
                y: ['0vh', '100vh'],
                rotate: [0, 360],
                x: [`${Math.random() * 20 - 10}vw`, `${Math.random() * 40 - 20}vw`]
              }}
              transition={{
                duration: 2 + Math.random() * 2,
                repeat: Infinity,
                ease: "linear"
              }}
            />
          ))}
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: [1, 1.2, 1] }}
            transition={{ repeat: Infinity, duration: 1 }}
            className="text-center z-30"
          >
            <span className="text-8xl">{current.emoji}</span>
            <h2 className="text-5xl font-black text-blue-500 mt-4 animate-bounce">HARİKA!</h2>
            <p className="text-3xl font-bold text-neutral-700 mt-2">{current.word}</p>
          </motion.div>
        </motion.div>
      )}

      {/* Teacher Assistant Header */}
      <div className="w-full flex justify-center mb-8 relative z-10 w-full max-w-2xl">
        <div className="bg-blue-50 border-2 border-blue-100 rounded-3xl p-4 md:p-6 flex items-start md:items-center space-x-4 w-full shadow-inner transform transition-all hover:scale-105">
          <div className="text-4xl md:text-5xl animate-bounce">🦉</div>
          <div className="flex-grow">
            <p className="text-blue-800 font-bold text-sm md:text-lg italic">&quot;{teacherMessage}&quot;</p>
          </div>
        </div>
      </div>

      <div className="text-center mb-4">
        <span className="text-7xl md:text-8xl drop-shadow-md">{current.emoji}</span>
      </div>

      <div className="flex justify-center gap-2 md:gap-4 mb-16 flex-wrap">
        {targetLetters.map((char, i) => {
          const isPlaced = i < placedLetters.length;
          return (
            <div 
              key={i} 
              className={`w-14 h-16 md:w-20 md:h-24 rounded-2xl flex items-center justify-center text-3xl md:text-5xl font-black shadow-inner transition-all duration-300 ${isPlaced ? 'bg-blue-500 text-white shadow-blue-500/50 scale-110' : 'bg-neutral-100 text-neutral-300 border-b-4 border-neutral-200'}`}
            >
              {isPlaced ? char : ''}
            </div>
          );
        })}
      </div>

      <div className="flex justify-center gap-3 md:gap-6 flex-wrap mt-auto">
        <AnimatePresence>
          {scrambled.map((char, i) => (
            <motion.button
              key={`${char}-${i}`}
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0, opacity: 0 }}
              disabled={isSpeaking}
              whileHover={{ scale: 1.1, y: -5 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => handleLetterClick(char, i)}
              className={`w-16 h-16 md:w-20 md:h-20 bg-amber-300 hover:bg-amber-400 text-amber-900 rounded-2xl md:rounded-3xl flex items-center justify-center text-3xl md:text-4xl font-black shadow-[0_8px_0_#d97706] active:shadow-[0_0px_0_#d97706] active:translate-y-2 transition-all cursor-pointer ${isSpeaking ? 'opacity-50 cursor-not-allowed scale-95' : ''}`}
            >
              {char}
            </motion.button>
          ))}
        </AnimatePresence>
      </div>
      
      <div className="w-full flex justify-between mt-12 relative z-10 w-full max-w-2xl px-4">
         <button 
           disabled={isSpeaking}
           onClick={() => setCurrentWordIndex(prev => prev > 0 ? prev - 1 : WORDS.length - 1)}
           className={`px-6 py-3 rounded-xl bg-neutral-100 text-neutral-500 font-bold transition-transform ${isSpeaking ? 'opacity-50 cursor-not-allowed' : 'hover:bg-neutral-200 active:scale-95'}`}
         >
           Önceki
         </button>
         <button 
           disabled={isSpeaking}
           onClick={() => setCurrentWordIndex(prev => prev < WORDS.length - 1 ? prev + 1 : 0)}
           className={`px-6 py-3 rounded-xl bg-neutral-100 text-neutral-500 font-bold transition-transform ${isSpeaking ? 'opacity-50 cursor-not-allowed' : 'hover:bg-neutral-200 active:scale-95'}`}
         >
           Sonraki
         </button>
      </div>
    </div>
  );
}

function NumbersMode() {
  const NUMBERS = Array.from({ length: 10 }, (_, i) => i + 1);

  const playSound = (text: string) => {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'tr-TR';
    utterance.rate = 0.8;
    utterance.pitch = 1.4;
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="bg-white p-6 md:p-12 rounded-3xl shadow-sm border border-neutral-100 flex flex-col items-center min-h-[60vh] relative overflow-hidden">
      <div className="text-center mb-12">
        <span className="text-6xl md:text-8xl font-black text-purple-500 drop-shadow-sm mb-4 block">1 2 3</span>
        <h2 className="text-2xl font-bold text-neutral-800">Sayıları Öğrenelim</h2>
        <p className="text-neutral-500 mt-2">Sayılara dokun ve seslerini dinle!</p>
      </div>

      <div className="flex justify-center gap-4 md:gap-6 flex-wrap max-w-2xl">
        {NUMBERS.map(num => (
          <motion.button
            key={num}
            whileHover={{ scale: 1.1, y: -5 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => playSound(num.toString())}
            className="w-20 h-20 md:w-24 md:h-24 bg-purple-100 hover:bg-purple-200 text-purple-600 rounded-3xl flex items-center justify-center text-4xl md:text-5xl font-black shadow-[0_8px_0_#d8b4fe] active:shadow-[0_0px_0_#d8b4fe] active:translate-y-2 transition-all cursor-pointer"
          >
            {num}
          </motion.button>
        ))}
      </div>
    </div>
  );
}

export default function KidsWorkshop({ userProfile, onBack }: KidsWorkshopProps) {

  const [activeMode, setActiveMode] = useState<'menu' | 'abc' | 'stories' | 'numbers'>('menu');


  if (!userProfile?.hasKidsWorkshopAccess && userProfile?.role !== 'admin') {
    return (
      <div className="flex flex-col items-center justify-center h-full pt-32 p-8 text-center">
        <Puzzle className="w-20 h-20 text-neutral-200 mb-6" />
        <h2 className="text-2xl font-black text-neutral-800 mb-2">Erişim Kapalı</h2>
        <p className="text-neutral-500 max-w-md">
          Çocuk atölyesine erişiminiz bulunmuyor. Lütfen yönetici ile iletişime geçin.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 pb-32">
      <div className="flex items-center space-x-4 mb-8">
        {activeMode !== 'menu' && (
          <button 
            onClick={() => setActiveMode('menu')}
            className="p-2 bg-white rounded-full shadow-sm hover:bg-neutral-50"
          >
            <ChevronLeft className="w-6 h-6 text-neutral-600" />
          </button>
        )}
        <div className="flex items-center space-x-3">
          <div className="p-3 bg-amber-100 rounded-2xl text-amber-600 shadow-sm">
            <Puzzle className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-neutral-900 leading-none">Çocuk Atölyesi</h1>
            <p className="text-sm text-neutral-500 font-medium mt-1">Eğlenerek Öğrenelim!</p>
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {activeMode === 'menu' && (
          <motion.div 
            key="menu"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
          >
            <button 
              onClick={() => setActiveMode('abc')}
              className="bg-white p-6 rounded-3xl shadow-sm border border-neutral-100 flex flex-col items-center justify-center space-y-4 hover:shadow-md transition-all group"
            >
              <div className="w-20 h-20 bg-blue-100 text-blue-500 rounded-3xl shadow-inner flex items-center justify-center transform group-hover:scale-110 transition-transform">
                <span className="text-4xl font-black">ABC</span>
              </div>
              <h3 className="font-bold text-neutral-800 text-lg">Kelime Birleştirme</h3>
              <p className="text-sm text-neutral-500 text-center">Harfleri birleştir, kelimeleri ve sesleri öğren!</p>
            </button>

            <button 
              onClick={() => setActiveMode('stories')}
              className="bg-white p-6 rounded-3xl shadow-sm border border-neutral-100 flex flex-col items-center justify-center space-y-4 hover:shadow-md transition-all group"
            >
              <div className="w-20 h-20 bg-emerald-100 text-emerald-500 rounded-3xl shadow-inner flex items-center justify-center transform group-hover:scale-110 transition-transform">
                <BookOpen className="w-10 h-10" />
              </div>
              <h3 className="font-bold text-neutral-800 text-lg">Hikaye Atölyesi</h3>
              <p className="text-sm text-neutral-500 text-center">Eğitici hikayeler dinle ve izle!</p>
            </button>

            <button 
              onClick={() => setActiveMode('numbers')}
              className="bg-white p-6 rounded-3xl shadow-sm border border-neutral-100 flex flex-col items-center justify-center space-y-4 hover:shadow-md transition-all group"
            >
              <div className="w-20 h-20 bg-purple-100 text-purple-500 rounded-3xl shadow-inner flex items-center justify-center transform group-hover:scale-110 transition-transform">
                <span className="text-4xl font-black">123</span>
              </div>
              <h3 className="font-bold text-neutral-800 text-lg">Sayıları Öğren</h3>
              <p className="text-sm text-neutral-500 text-center">Rakamlarla tanışıp saymayı öğrenelim!</p>
            </button>
          </motion.div>
        )}

        {activeMode === 'abc' && (
          <motion.div 
            key="abc"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
          >
            <ABCMode />
          </motion.div>
        )}

        {activeMode === 'stories' && (
          <motion.div 
            key="stories"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
          >
            <StoriesMode userProfile={userProfile} />
          </motion.div>
        )}

        {activeMode === 'numbers' && (
          <motion.div 
            key="numbers"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
          >
            <NumbersMode />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
