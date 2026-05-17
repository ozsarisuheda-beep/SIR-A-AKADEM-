import React, { useState, useEffect, useRef } from 'react';
import { db, auth, handleFirestoreError, OperationType, isQuotaExceeded } from '../firebase';
import { collection, onSnapshot, query, orderBy, deleteDoc, doc, where, getDocs, limit } from 'firebase/firestore';
import { Question } from '../types';
import { Trash2, CheckCircle, XCircle, HelpCircle, Sparkles, BookOpen, RotateCcw, ChevronDown, ChevronRight, Folder, Volume2, Square, Play, Pause } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { safeMarkdownComponents } from '../lib/markdownUtils';
import 'katex/dist/katex.min.css';
import { formatExamText, cleanOptionText } from '../lib/textUtils';

interface LessonWrongAnswers {
  id: string;
  lessonId: string;
  lessonTitle: string;
  updatedAt: string;
  questions: (Question & { savedAt: string })[];
}

interface WrongAnswersProps {
  userProfile: any;
}

function WrongQuestionItem({ 
  question, 
  idx, 
  group, 
  showAnswers, 
  toggleAnswer, 
  handleDelete, 
  cleanText, 
  cleanOptionText 
}: any) {
  const [speechState, setSpeechState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [playbackRate, setPlaybackRate] = useState(1);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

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

      let rawText = question.text.replace(/[*#_`]/g, '') + ".\n\n";
      if (question.options) {
        question.options.forEach((opt: string, i: number) => {
          const optionPrefix = detectedLang === 'en-US' ? `Option ${String.fromCharCode(65 + i)}:` : `${String.fromCharCode(65 + i)} şıkkı:`;
          rawText += optionPrefix + " " + opt.replace(/[*#_`]/g, '') + ".\n\n";
        });
      }

      let textToRead = rawText;
      const originalSelection = window.getSelection()?.toString().trim();
      
      if (originalSelection && originalSelection.length > 0) {
        const selectionSanitized = originalSelection.replace(/[*#_`]/g, '').trim();

        const index = rawText.indexOf(selectionSanitized);
        if (index !== -1) {
          textToRead = rawText.substring(index);
        } else {
          const normalizeStr = (s: string) => s.replace(/\s+/g, ' ').toLowerCase();
          const normalizedRaw = normalizeStr(rawText);
          const normalizedSel = normalizeStr(selectionSanitized);
          
          const lowerIndex = normalizedRaw.indexOf(normalizedSel);
          if (lowerIndex !== -1) {
              const percentage = lowerIndex / normalizedRaw.length;
              const approxIndex = Math.floor(rawText.length * percentage);
              textToRead = approxIndex >= 0 && approxIndex < rawText.length ? rawText.substring(approxIndex) : selectionSanitized;
          } else {
            textToRead = selectionSanitized;
          }
        }
      }

      const utterance = new SpeechSynthesisUtterance(textToRead);
      utteranceRef.current = utterance;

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
    setSpeechState('idle');
  };

  const handleRateChange = () => {
    const rates = [0.75, 1, 1.25, 1.5, 2];
    const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length;
    const newRate = rates[nextIdx];
    setPlaybackRate(newRate);
    
    if (speechState !== 'idle' && utteranceRef.current) {
        window.speechSynthesis.cancel();
        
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
    <motion.div 
      key={question.id}
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      className="bg-white p-8 rounded-[2.5rem] border border-neutral-100 shadow-sm space-y-6 relative group overflow-hidden"
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center space-x-2">
          <span className="bg-red-600 text-white px-3 py-1 rounded-lg font-black text-[10px] uppercase tracking-widest">Soru {idx + 1}</span>
          
          <button 
            onMouseDown={(e) => e.preventDefault()}
            onClick={handlePlayPause}
            className={`p-1.5 rounded-lg border ${speechState === 'playing' ? 'bg-blue-50 border-blue-200 text-blue-500' : speechState === 'paused' ? 'bg-yellow-50 border-yellow-200 text-yellow-600' : 'bg-neutral-50 border-neutral-200 text-neutral-400 hover:text-neutral-600'} transition-all duration-75 active:scale-90 flex items-center justify-center shadow-sm`}
            title={speechState === 'playing' ? "Duraklat" : speechState === 'paused' ? "Devam Et" : "Seçili Yerden veya Baştan Sesli Oku"}
          >
            {speechState === 'playing' ? <Pause className="w-4 h-4" /> : speechState === 'paused' ? <Play className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          
          {speechState !== 'idle' && (
            <button 
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleStop}
              className="p-1.5 rounded-lg border bg-red-50 border-red-200 text-red-500 hover:bg-red-100 transition-all duration-75 active:scale-90 flex items-center justify-center shadow-sm"
              title="Başa Dön / Kapat"
            >
              <Square className="w-4 h-4" />
            </button>
          )}
          
          <button
            onClick={handleRateChange}
            className="px-2 py-1 bg-neutral-50 border border-neutral-200 text-neutral-500 hover:text-neutral-700 rounded-lg text-[10px] font-bold transition-all duration-75 active:scale-95 shadow-sm"
            title="Okuma Hızı"
          >
            {playbackRate}x
          </button>
        </div>
        <button 
          onClick={() => handleDelete(group.id, question.id)}
          className="p-2 text-neutral-300 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all duration-75 active:scale-90"
          title="Listeden Kaldır"
        >
          <Trash2 className="w-5 h-5" />
        </button>
      </div>

      <div className="prose prose-neutral max-w-none prose-p:leading-relaxed prose-p:text-neutral-800 prose-p:text-sm md:prose-p:text-lg prose-strong:text-neutral-900 text-justify">
        <ReactMarkdown 
          remarkPlugins={[remarkMath]}
          rehypePlugins={[rehypeRaw, rehypeKatex]}
          components={safeMarkdownComponents}
        >
          {formatExamText(question.text)}
        </ReactMarkdown>
      </div>

      <div className="grid gap-3">
        {question.options.map((option: string, oIdx: number) => {
          const isCorrect = oIdx === question.correctAnswer;
          
          return (
            <div
              key={oIdx}
              className={`flex items-center p-4 rounded-2xl border-2 text-left ${
                isCorrect 
                  ? 'bg-green-50 border-green-500 text-green-900' 
                  : 'bg-neutral-50 border-neutral-100 opacity-70'
              }`}
            >
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs mr-4 shrink-0 shadow-sm ${
                isCorrect ? 'bg-green-500 text-white shadow-green-200' : 'bg-neutral-200 text-neutral-400'
              }`}>
                {String.fromCharCode(65 + oIdx)}
              </div>
              <span className={`font-bold flex-1 text-sm leading-tight text-justify ${isCorrect ? 'text-green-800' : 'text-neutral-500'}`}>
                <ReactMarkdown 
                  remarkPlugins={[remarkMath]}
                  rehypePlugins={[rehypeRaw, rehypeKatex]}
                  components={safeMarkdownComponents}
                >
                  {cleanOptionText(option)}
                </ReactMarkdown>
              </span>
              {isCorrect && <CheckCircle className="w-5 h-5 ml-auto text-green-500" />}
            </div>
          );
        })}
      </div>

      <div className="pt-4 mt-4 border-t border-dashed border-neutral-200">
        <button 
          onClick={() => toggleAnswer(question.id)}
          className="w-full flex items-center justify-between p-4 bg-blue-50/50 hover:bg-blue-50 text-blue-600 rounded-2xl font-bold uppercase tracking-widest text-[10px] transition-all duration-75 active:scale-98 border border-blue-100/50"
        >
          <div className="flex items-center space-x-2">
            <Sparkles className="w-4 h-4" />
            <span>ÇÖZÜMÜ GÖSTER / GİZLE</span>
          </div>
          {showAnswers[question.id] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>

        <AnimatePresence>
          {showAnswers[question.id] && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-4 p-6 bg-blue-50/30 rounded-2xl border border-blue-100/50 prose prose-blue max-w-none prose-p:text-sm prose-p:text-neutral-700 prose-p:leading-relaxed prose-p:font-bold prose-p:text-justify font-inter">
                <ReactMarkdown 
                  remarkPlugins={[remarkMath]}
                  rehypePlugins={[rehypeRaw, rehypeKatex]}
                  components={safeMarkdownComponents}
                >
                  {formatExamText(question.explanation || 'Bu soru için açıklama bulunmuyor.')}
                </ReactMarkdown>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export default function WrongAnswers({ userProfile }: WrongAnswersProps) {
  const [lessonGroups, setLessonGroups] = useState<LessonWrongAnswers[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedLessons, setExpandedLessons] = useState<Record<string, boolean>>({});
  const [showAnswers, setShowAnswers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!userProfile?.uid) {
      setLoading(false);
      return;
    }

    // Fetch only when userProfile changes or on first mount
    // Using a manual fetch or a cleaner approach to avoid N+1 reading in a real-time listener
    const fetchWrongAnswers = async () => {
      if (!userProfile?.uid || isQuotaExceeded) {
        setLoading(false);
        return;
      }
      try {
        const q = query(
          collection(db, 'user_wrong_answers'),
          where('userId', '==', userProfile.uid),
          limit(50)
        );
        
        const snapshot = await getDocs(q);
        const groups: LessonWrongAnswers[] = [];
        
        // Use Promise.all to fetch subcollections in parallel instead of one-by-one in a loop
        const groupPromises = snapshot.docs.map(async (groupDoc) => {
          const data = groupDoc.data();
          const questionsSnap = await getDocs(query(collection(groupDoc.ref, 'questions'), limit(100)));
          let questions = questionsSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));
          
          if (questions.length > 0) {
            questions.sort((a, b) => {
              const timeA = a.savedAt ? new Date(a.savedAt).getTime() : 0;
              const timeB = b.savedAt ? new Date(b.savedAt).getTime() : 0;
              return timeB - timeA;
            });
            
            return {
              id: groupDoc.id,
              lessonId: data.lessonId,
              lessonTitle: data.lessonTitle,
              updatedAt: data.updatedAt,
              questions
            };
          }
          return null;
        });

        const results = await Promise.all(groupPromises);
        results.forEach(res => {
          if (res) groups.push(res);
        });
        
        groups.sort((a, b) => {
          const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
          const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
          return timeB - timeA;
        });

        setLessonGroups(groups);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'user_wrong_answers groups');
      } finally {
        setLoading(false);
      }
    };

    fetchWrongAnswers();
  }, [userProfile?.uid]);

  const handleDelete = async (lessonGroupId: string, questionId: string) => {
    if (!auth.currentUser) return;
    try {
      await deleteDoc(doc(db, 'user_wrong_answers', lessonGroupId, 'questions', questionId));
      
      setLessonGroups(prev => {
        const next = [...prev];
        const groupIdx = next.findIndex(g => g.id === lessonGroupId);
        if (groupIdx > -1) {
            next[groupIdx].questions = next[groupIdx].questions.filter(q => q.id !== questionId);
            if (next[groupIdx].questions.length === 0) {
                next.splice(groupIdx, 1);
            }
        }
        return next;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `user_wrong_answers/${lessonGroupId}/questions/${questionId}`);
    }
  };

  const toggleLesson = (id: string) => {
    setExpandedLessons(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleAnswer = (id: string) => {
    setShowAnswers(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const cleanText = (text: string) => formatExamText(text);
  const cleanOptionTextLocal = (text: string) => cleanOptionText(text);

  if (loading) {
    return (
      <div className="py-24 text-center text-neutral-400 font-black uppercase tracking-widest">
        Yükleniyor...
      </div>
    );
  }

  const totalQuestions = lessonGroups.reduce((acc, group) => acc + group.questions.length, 0);

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl font-black tracking-tighter uppercase text-neutral-900">Yanlış Sorularım</h1>
          <p className="text-neutral-500 font-bold tracking-wide mt-1 uppercase text-xs">Ders bazlı gruplandırılmış yanlış cevapların.</p>
        </div>
        <div className="bg-red-50 text-red-600 px-6 py-3 rounded-2xl font-black text-xs uppercase tracking-widest border border-red-100">
          {totalQuestions} SORU
        </div>
      </div>

      {lessonGroups.length === 0 ? (
        <div className="py-32 text-center bg-white rounded-[3rem] border border-neutral-100 shadow-sm space-y-6">
          <div className="w-20 h-20 bg-emerald-50 rounded-3xl flex items-center justify-center text-emerald-600 mx-auto">
            <CheckCircle className="w-10 h-10" />
          </div>
          <div>
            <h3 className="text-2xl font-black tracking-tighter uppercase text-neutral-900">Harika!</h3>
            <p className="text-neutral-400 font-bold tracking-wide uppercase text-[10px] mt-2">Henüz yanlış cevapladığın bir soru bulunmuyor.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {lessonGroups.map((group) => (
            <div key={group.id} className="space-y-4">
              <button 
                onClick={() => toggleLesson(group.id)}
                className="w-full flex items-center justify-between p-6 bg-white rounded-3xl border border-neutral-100 shadow-sm hover:shadow-md transition-all duration-75 active:scale-98 group"
              >
                <div className="flex items-center space-x-4">
                  <div className="w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center text-red-600">
                    <Folder className="w-6 h-6" />
                  </div>
                  <div className="text-left">
                    <h3 className="font-black text-sm uppercase tracking-tight text-neutral-900">{group.lessonTitle}</h3>
                    <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">
                      {group.questions.length} Yanlış Soru • Son güncelleme: {new Date(group.updatedAt).toLocaleDateString('tr-TR')}
                    </p>
                  </div>
                </div>
                {expandedLessons[group.id] ? <ChevronDown className="w-5 h-5 text-neutral-400" /> : <ChevronRight className="w-5 h-5 text-neutral-400" />}
              </button>

              <AnimatePresence>
                {expandedLessons[group.id] && (
                  <motion.div 
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="space-y-4 overflow-hidden pl-4 md:pl-8 border-l-2 border-red-100 ml-6"
                  >
                    {group.questions.map((question, idx) => (
                      <WrongQuestionItem
                        key={question.id}
                        question={question}
                        idx={idx}
                        group={group}
                        showAnswers={showAnswers}
                        toggleAnswer={toggleAnswer}
                        handleDelete={handleDelete}
                        cleanText={cleanText}
                        cleanOptionText={cleanOptionText}
                      />
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
