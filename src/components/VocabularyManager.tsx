import React, { useState } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded, updateContentVersion } from '../firebase';
import { collection, addDoc, deleteDoc, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { callGeminiDirect } from '../services/geminiService';
import { Course, Lesson, Vocabulary } from '../types';
import { Plus, Trash2, Edit2, Upload, Languages, Sparkles, Loader2, AlertCircle, ArrowUp, ArrowDown, CheckCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Type } from "@google/genai";

interface VocabularyManagerProps {
  selectedCourse: Course | null;
  selectedLesson: Lesson | null;
  vocabulary: Vocabulary[];
}

export default function VocabularyManager({ selectedCourse, selectedLesson, vocabulary }: VocabularyManagerProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [isBulkAdding, setIsBulkAdding] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [useAi, setUseAi] = useState(true);
  const [newWord, setNewWord] = useState({ word: '', translation: '', category: '', example: '' });
  const [editingId, setEditingId] = useState<string | null>(null);

  const handleAutoEnrich = async () => {
    if (!selectedCourse || !selectedLesson || vocabulary.length === 0) return;
    if (!confirm(`${vocabulary.length} kelimeyi AI ile düzenlemek ve zenginleştirmek istiyor musunuz?`)) return;

    setIsTranslating(true);
    try {
      const path = `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`;
      const batchLimit = 10;
      let successCount = 0;
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

      for (let i = 0; i < vocabulary.length; i += batchLimit) {
        const chunk = vocabulary.slice(i, i + batchLimit);
        const contents = [{
          parts: [{
            text: `Aşağıdaki İngilizce-Türkçe kelime listesini zenginleştir.
            1. Varsa yıldızları (**) temizle.
            2. Kategoriyi (fiil, sıfat vb.) belirle.
            3. Basit bir İngilizce örnek cümle ekle.
            Return ONLY a JSON array. Fields: id, word, category, translation, example. Do not wrap in markdown tags like \`\`\`json.
            
            Kelimeler:
            ${chunk.map(v => `ID: ${v.id} | ${v.word} - ${v.translation}`).join('\n')}`
          }]
        }];

        const response = await callGeminiDirect(contents, "", 'gemini-3-flash-preview', {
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
        });

        if (response) {
          const enrichedData = JSON.parse(response);
          const batch = writeBatch(db);
          enrichedData.forEach((item: any) => {
            const vRef = doc(db, path, item.id);
            batch.update(vRef, {
              word: item.word.replace(/[*_#~`]/g, '').trim(),
              category: item.category.replace(/[*_#~`]/g, '').trim(),
              translation: item.translation.replace(/[*_#~`]/g, '').trim(),
              example: item.example.replace(/[*_#~`]/g, '').trim()
            });
          });
          await batch.commit();
          successCount += enrichedData.length;
        }
        
        if (i + batchLimit < vocabulary.length) {
          await delay(3000); // Wait 3 seconds to avoid rate limiting
        }
      }
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
      alert(`${successCount} kelime düzenlendi.`);
    } catch (err: any) {
      alert("Hata: " + err.message);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleAdd = async () => {
    if (!selectedCourse || !selectedLesson || !newWord.word || !newWord.translation) return;

    try {
      const path = `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`;
      await addDoc(collection(db, path), {
        ...newWord,
        courseId: selectedCourse.id,
        lessonId: selectedLesson.id,
        order: vocabulary.length
      });
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
      setNewWord({ word: '', translation: '', category: '', example: '' });
      setIsAdding(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`);
    }
  };

  const handleUpdate = async (id: string, data: Partial<Vocabulary>) => {
    if (!selectedCourse || !selectedLesson) return;
    try {
      const path = `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`;
      await updateDoc(doc(db, path, id), data);
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
      setEditingId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary/${id}`);
    }
  };

  const handleDelete = async (id: string) => {
    if (!selectedCourse || !selectedLesson) return;
    try {
      const path = `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`;
      await deleteDoc(doc(db, path, id));
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary/${id}`);
    }
  };

  const handleBulkUpload = async () => {
    if (!selectedCourse || !selectedLesson || !bulkText) return;

    setIsTranslating(true);
    try {
      const path = `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`;
      
      const parseContent = (text: string) => {
        const items: { word: string; translation: string; example?: string }[] = [];
        
        // 1. Normalize the text
        const normalizedText = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        
        // 2. Find all potential separators
        const sepRegex = /\s*[–—:]\s*|\s+-\s+/g;
        const separatorPositions: { index: number; length: number }[] = [];
        let match;
        while ((match = sepRegex.exec(normalizedText)) !== null) {
          separatorPositions.push({ index: match.index, length: match[0].length });
        }

        const headerKeywords = /^(?:UNIT|PART|SECTION|BÖLÜM|SAYFA|ÜNİTE|VOCATIONAL|COMPREHENSIVE|LIST|REPORTING|----------------|=========)/i;

        for (let i = 0; i < separatorPositions.length; i++) {
          const sep = separatorPositions[i];
          
          // --- FIND WORD START (Look Backwards) ---
          // The "Golden Rule" for this dataset: English words start with an Uppercase letter 
          // and are preceded by a space or newline.
          let wordStart = 0;
          
          // Search backwards from the separator for the start of the English word
          // We look for the last Uppercase letter that is preceded by a non-letter (space, newline, paren)
          let bestWordStart = sep.index;
          for (let j = sep.index - 1; j >= 1; j--) {
            const char = normalizedText[j];
            const prevChar = normalizedText[j-1];
            
            // Check if current char is Uppercase English letter
            if (/[A-Z]/.test(char)) {
              // If preceded by space, newline, or closing parenthesis, this is a likely start
              if (/[\s\n)]/.test(prevChar)) {
                // Check if this "word" is a header keyword
                const potentialWord = normalizedText.substring(j, sep.index).trim();
                if (!headerKeywords.test(potentialWord)) {
                  bestWordStart = j;
                  // We found the most likely start, but keep looking back for multi-word terms
                  // like "Minor injuries" - but wait, "Minor" starts with M. 
                  // If we find another Uppercase before this one, it might be part of the same term.
                }
              }
            }
            
            // If we hit a separator from a previous entry, we must stop
            if (i > 0) {
              const prevSep = separatorPositions[i-1];
              if (j <= prevSep.index + prevSep.length) break;
            }
          }
          wordStart = bestWordStart;
          
          let word = normalizedText.substring(wordStart, sep.index).trim();

          // --- FIND TRANSLATION END (Look Forwards) ---
          let transEnd = normalizedText.length;
          
          if (i < separatorPositions.length - 1) {
            const nextSep = separatorPositions[i+1];
            
            // The translation ends where the NEXT word starts.
            // We use the same logic: find the WordStart of the next separator.
            let nextWordStart = nextSep.index;
            for (let j = nextSep.index - 1; j >= sep.index + sep.length + 1; j--) {
              const char = normalizedText[j];
              const prevChar = normalizedText[j-1];
              if (/[A-Z]/.test(char) && /[\s\n)]/.test(prevChar)) {
                const potentialNextWord = normalizedText.substring(j, nextSep.index).trim();
                if (!headerKeywords.test(potentialNextWord)) {
                  nextWordStart = j;
                }
              }
            }
            transEnd = nextWordStart;
          } else {
            const nextNewline = normalizedText.indexOf('\n', sep.index + sep.length);
            if (nextNewline !== -1) transEnd = nextNewline;
          }
          
          let translation = normalizedText.substring(sep.index + sep.length, transEnd).trim();
          
          // --- VALIDATION ---
          if (!word || !translation) continue;
          if (headerKeywords.test(word)) continue;
          if (word.length > 50) continue;
          // English words in this list shouldn't have Turkish specific chars
          if (/[çğışüöÇĞİŞÜÖ]/.test(word)) continue;

          // Extract description in parentheses
          let example = "";
          const descMatch = translation.match(/\(([^)]+)\)/);
          if (descMatch) {
            example = descMatch[1].trim();
            translation = translation.replace(descMatch[0], '').trim();
          }
          
          // Final cleanup
          translation = translation.replace(/\s+$/, '').trim();

          if (word && translation) {
            items.push({ word, translation, example });
          }
        }
        
        return items.filter((item, index, self) => 
          index === self.findIndex((t) => t.word === item.word && t.translation === item.translation)
        );
      };

      let finalItems: { word: string; translation: string; example?: string }[] = [];

      if (useAi) {
        try {
          const lines = bulkText.split('\n');
          const chunkSize = 250; 
          const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

          for (let i = 0; i < lines.length; i += chunkSize) {
            const chunkLines = lines.slice(i, i + chunkSize).join('\n');
            if (!chunkLines.trim()) continue;

            const contents = [{
              parts: [{
                text: `Create English-Turkish flashcards from the following list. 
                The list might contain headers and separators, please ignore them.
                CRITICAL INSTRUCTION: Extract ONLY genuine English vocabulary words that are meant to be learned. DO NOT extract conversational text, headers, intro sentences, or instructions (e.g., "Metin içerisinde yer alan...", "Here are the words").
                The format is usually 'Word - Translation (Description)'.
                
                For each item, provide:
                1. 'word': The English word or phrase.
                2. 'translation': The Turkish translation.
                3. 'example': Use the description in parentheses if provided, otherwise create a short, helpful example sentence in English using the word.
                
                Return ONLY a JSON array of objects.
                IGNORE headers, titles, instructions, numbers, or conversational text. Exclude anything that is not a real vocabulary entry.
                
                List:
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
                    example: { type: Type.STRING },
                    category: { type: Type.STRING }
                  },
                  required: ["word", "translation", "example"]
                }
              }
            };

            let success = false;
            let retries = 3;
            while (!success && retries > 0) {
              try {
                const text = await callGeminiDirect(contents, "", "gemini-3-flash-preview", generationConfig);
                if (text) {
                   try {
                     const parsedChunk = JSON.parse(text);
                     finalItems = [...finalItems, ...parsedChunk];
                     success = true;
                   } catch (e) {
                     console.error("Failed to parse chunk", e);
                     success = true; // Mark as success to skip infinite retry
                   }
                } else {
                   success = true; // Empty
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
              await delay(4000); 
            }
          }
        } catch (aiError: any) {
          console.error('AI Translation error:', aiError);
          alert(`Yapay Zeka Analiz Hatası: İşlem yarıda kesildi. (${aiError.message})`);
          setIsTranslating(false);
          return;
        }
      } else {
        finalItems = parseContent(bulkText);
      }

      if (finalItems.length === 0) {
        alert('Hiç kelime ayrıştırılamadı. Lütfen formatı kontrol edin (Kelime - Çeviri şeklinde olmalı).');
        setIsTranslating(false);
        return;
      }

      if (isQuotaExceeded) {
        alert('Günlük Firebase kotası dolduğu için şu an kayıt yapılamıyor.');
        setIsTranslating(false);
        return;
      }

      const batchLimit = 450;
      for (let i = 0; i < finalItems.length; i += batchLimit) {
        if (isQuotaExceeded) break;
        const batch = writeBatch(db);
        const chunk = finalItems.slice(i, i + batchLimit);
        
        chunk.forEach((item, index) => {
          if (!item.word) return;
          const newDocRef = doc(collection(db, path));
          batch.set(newDocRef, {
            word: item.word,
            translation: item.translation || "",
            example: item.example || "",
            courseId: selectedCourse.id,
            lessonId: selectedLesson.id,
            order: vocabulary.length + i + index
          });
        });

        await batch.commit();
      }
      await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);

      setBulkText('');
      setIsBulkAdding(false);
    } catch (error: any) {
      handleFirestoreError(error, OperationType.WRITE, `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`);
    } finally {
      setIsTranslating(false);
    }
  };

  const moveItem = async (index: number, direction: 'up' | 'down') => {
    if (!selectedCourse || !selectedLesson) return;
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= vocabulary.length) return;

    const batch = writeBatch(db);
    const path = `courses/${selectedCourse.id}/lessons/${selectedLesson.id}/vocabulary`;
    
    batch.update(doc(db, path, vocabulary[index].id), { order: newIndex });
    batch.update(doc(db, path, vocabulary[newIndex].id), { order: index });

    await batch.commit();
    await updateContentVersion(`courses/${selectedCourse.id}/lessons/${selectedLesson.id}`);
  };

  if (!selectedCourse || !selectedLesson) {
    return (
      <div className="bg-white rounded-[3rem] p-12 text-center border border-neutral-100 shadow-xl">
        <Languages className="w-16 h-16 text-neutral-200 mx-auto mb-6" />
        <h2 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase mb-2">Kelime Yönetimi</h2>
        <p className="text-neutral-500 text-[10px] font-bold uppercase tracking-widest">
          Lütfen önce bir kurs ve konu seçin.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="bg-white rounded-[3rem] p-8 border border-neutral-100 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
          <div>
            <h2 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase">Kelime Kartları</h2>
            <p className="text-neutral-500 text-[10px] font-bold uppercase tracking-widest mt-1">
              {selectedLesson.title} • {vocabulary.length} Kelime
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button 
              onClick={handleAutoEnrich}
              disabled={isTranslating || vocabulary.length === 0}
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
              className="flex-1 sm:flex-none flex items-center justify-center space-x-2 bg-neutral-900 text-white px-4 md:px-6 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-800 transition-all shadow-lg shadow-neutral-900/20"
            >
              <Plus className="w-4 h-4" />
              <span>Yeni Kelime</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {vocabulary.map((item, index) => (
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
                    <div className="text-xl font-black tracking-tighter text-neutral-900 uppercase">{item.word}</div>
                    {item.category && (
                      <span className="px-2 py-0.5 bg-neutral-100 text-neutral-500 rounded-lg font-black text-[8px] uppercase tracking-widest">
                        {item.category}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-neutral-500 uppercase tracking-wide">{item.translation}</div>
                  {item.example && (
                    <div className="mt-3 p-3 bg-neutral-100/50 border-l-4 border-indigo-500 rounded-r-xl">
                      <p className="text-[11px] font-medium text-neutral-600 italic">
                        "{item.example}"
                      </p>
                    </div>
                  )}
                </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Add/Edit Modal */}
      <AnimatePresence>
        {(isAdding || editingId) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/40 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[3rem] w-full max-w-lg p-10 shadow-2xl border border-neutral-100"
            >
              <h3 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase mb-8">
                {editingId ? 'Kelimeyi Düzenle' : 'Yeni Kelime Ekle'}
              </h3>
              <div className="space-y-6">
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Kelime (İngilizce)</label>
                  <input 
                    type="text"
                    value={(editingId ? vocabulary.find(v => v.id === editingId)?.word : newWord.word) || ""}
                    onChange={(e) => editingId ? handleUpdate(editingId, { word: e.target.value }) : setNewWord({ ...newWord, word: e.target.value })}
                    className="w-full px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-neutral-900 outline-none transition-all font-bold"
                    placeholder="E.g. Apple"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Kategori (Fiil, Sıfat vb.)</label>
                  <input 
                    type="text"
                    value={(editingId ? vocabulary.find(v => v.id === editingId)?.category : newWord.category) || ""}
                    onChange={(e) => editingId ? handleUpdate(editingId, { category: e.target.value }) : setNewWord({ ...newWord, category: e.target.value })}
                    className="w-full px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-neutral-900 outline-none transition-all font-bold"
                    placeholder="E.g. Verb"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Anlamı (Türkçe)</label>
                  <input 
                    type="text"
                    value={(editingId ? vocabulary.find(v => v.id === editingId)?.translation : newWord.translation) || ""}
                    onChange={(e) => editingId ? handleUpdate(editingId, { translation: e.target.value }) : setNewWord({ ...newWord, translation: e.target.value })}
                    className="w-full px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-neutral-900 outline-none transition-all font-bold"
                    placeholder="E.g. Elma"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-2">Örnek Cümle (Opsiyonel)</label>
                  <textarea 
                    value={(editingId ? vocabulary.find(v => v.id === editingId)?.example : newWord.example) || ""}
                    onChange={(e) => editingId ? handleUpdate(editingId, { example: e.target.value }) : setNewWord({ ...newWord, example: e.target.value })}
                    className="w-full px-6 py-4 bg-neutral-50 border border-neutral-100 rounded-2xl focus:ring-2 focus:ring-neutral-900 outline-none transition-all font-bold h-24 resize-none"
                    placeholder="E.g. I like eating apples."
                  />
                </div>
                <div className="flex space-x-4 pt-4">
                  <button 
                    onClick={() => { setIsAdding(false); setEditingId(null); }}
                    className="flex-1 px-6 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest text-neutral-500 hover:bg-neutral-50 transition-all"
                  >
                    İptal
                  </button>
                  <button 
                    onClick={editingId ? () => setEditingId(null) : handleAdd}
                    className="flex-1 bg-neutral-900 text-white px-6 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-800 transition-all shadow-lg shadow-neutral-900/20"
                  >
                    {editingId ? 'Tamam' : 'Ekle'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {/* Bulk Add Modal */}
        {isBulkAdding && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/40 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[3rem] w-full max-w-2xl p-10 shadow-2xl border border-neutral-100"
            >
              <div className="flex items-center justify-between mb-8">
                <h3 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase">Toplu Kelime Yükle</h3>
                <div className="flex items-center space-x-4">
                  <button 
                    onClick={() => setUseAi(!useAi)}
                    className={`flex items-center space-x-2 px-3 py-1 rounded-full transition-all ${useAi ? 'text-emerald-600 bg-emerald-50' : 'text-neutral-400 bg-neutral-100'}`}
                  >
                    <Sparkles className={`w-3 h-3 ${useAi ? 'animate-pulse' : ''}`} />
                    <span className="text-[8px] font-black uppercase tracking-widest">{useAi ? 'AI Aktif' : 'AI Kapalı'}</span>
                  </button>
                </div>
              </div>
              
              <div className="space-y-6">
                <div className="bg-blue-50 p-6 rounded-3xl border border-blue-100">
                  <div className="flex items-start space-x-4">
                    <AlertCircle className="w-5 h-5 text-blue-600 mt-1" />
                    <div className="text-[10px] text-blue-900 font-bold leading-relaxed uppercase tracking-wide">
                      Aşağıdaki formatlardan birini kullanabilirsiniz:<br/>
                      1. <span className="font-black">Kelime veya Cümle</span> (AI otomatik çevirir - Sağ üstten AI'yı kapatabilirsiniz)<br/>
                      2. <span className="font-black">İngilizce : Türkçe</span> (Manuel yükleme - AI Gerekmez)<br/>
                      3. <span className="font-black">İngilizce - Türkçe</span> (Manuel yükleme - AI Gerekmez)<br/>
                      <span className="text-[8px] opacity-70 mt-2 block">* AI anahtarı hatalıysa sadece manuel ( : veya - içeren) satırlar yüklenir.</span>
                    </div>
                  </div>
                </div>

                <textarea 
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  className="w-full px-6 py-6 bg-neutral-50 border border-neutral-100 rounded-3xl focus:ring-2 focus:ring-neutral-900 outline-none transition-all font-bold h-64 resize-none"
                  placeholder="Her satıra bir kelime gelecek şekilde yazın..."
                />

                <div className="flex space-x-4">
                  <button 
                    onClick={() => setIsBulkAdding(false)}
                    className="flex-1 px-6 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest text-neutral-500 hover:bg-neutral-50 transition-all"
                  >
                    İptal
                  </button>
                  <button 
                    disabled={isTranslating || !bulkText}
                    onClick={handleBulkUpload}
                    className="flex-1 bg-neutral-900 text-white px-6 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-800 transition-all shadow-lg shadow-neutral-900/20 disabled:opacity-50 flex items-center justify-center space-x-3"
                  >
                    {isTranslating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>İşleniyor...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle className="w-4 h-4" />
                        <span>{useAi && bulkText.split('\n').some(l => !l.includes(':') && !l.includes('-')) ? 'Yükle ve Çevir' : 'Yükle'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
