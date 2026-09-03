import React, { useState, useRef, useEffect } from 'react';
import { 
  Bot, Send, Sparkles, X, Loader2, CheckCircle2, ChevronDown, 
  HelpCircle, Trash2, RotateCcw, AlertCircle, Copy, Check, 
  Plus, Play, Eye, BookOpen, MessageSquare, Zap, FileText,
  Square, ArrowUpRight, CheckCheck, FileDown, Layers
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { UPLOADER_MODELS, EXAM_TYPES, QUESTION_STYLES } from '../constants';
import { generateQuestionsFromContent } from '../services/geminiService';
import { formatExamText, cleanOptionText } from '../lib/textUtils';

export interface AdminAIChatAssistantProps {
  onAddGeneratedQuestions: (questions: any[], options?: { autoSave?: boolean }) => void;
  selectedCourse?: any;
  selectedLesson?: any;
  selectedTestTitle?: string;
  sourceContent?: string;
  onClose?: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  generatedQuestions?: any[];
  isStreaming?: boolean;
  progressInfo?: {
    current: number;
    target: number;
    batchIndex: number;
    totalBatches: number;
  };
  lastPromptContext?: {
    prompt: string;
    exam: string;
    style: string;
    courseTitle: string;
    lessonTitle: string;
  };
}

const COUNT_PRESETS = [5, 10, 15, 20, 30, 50, 100];

const QUICK_COMMANDS = [
  {
    label: '📰 Güncel Bilgiler (2025/2026)',
    prompt: '2025 ve 2026 yılı Türkiye ve Dünya gündemi, uluslararası zirveler, ödüller, önemli atamalar ve güncel gelişmelerden oluşan seçkin KPSS Güncel Bilgiler soruları hazırla.',
    exam: 'KPSS',
    style: 'INFO',
    count: 10
  },
  {
    label: '🏛️ Genel Kültür & Tarih/Coğrafya',
    prompt: 'Türk-İslam tarihi, Türkiye coğrafi özellikleri ve ilkler/enler üzerine detaylı çözümlü Genel Kültür soruları hazırla.',
    exam: 'Genel',
    style: 'MIX',
    count: 10
  },
  {
    label: '⚖️ Anayasa & Hukuk Temelleri',
    prompt: '1982 Anayasası temel haklar, yasama, yürütme ve idare hukuku ile ilgili sınav formatında sorular hazırla.',
    exam: 'KPSS',
    style: 'INFO',
    count: 10
  },
  {
    label: '🧠 Sözel Mantık & Muhakeme',
    prompt: 'Öncüllü (I, II, III), tablo ve sıralama akıl yürütmesi gerektiren üst düzey Sözel Mantık soruları hazırla.',
    exam: 'ALES',
    style: 'LOGIC',
    count: 5
  },
  {
    label: '🎯 20 Soruluk Karma KPSS Denemesi',
    prompt: 'KPSS Genel Yetenek - Genel Kültür müfredatına tam uyumlu Tarih, Coğrafya, Vatandaşlık ve Güncel Bilgilerden oluşan 20 soruluk karma deneme testi hazırla.',
    exam: 'KPSS',
    style: 'MIX',
    count: 20
  }
];

export const AdminAIChatAssistant: React.FC<AdminAIChatAssistantProps> = ({
  onAddGeneratedQuestions,
  selectedCourse,
  selectedLesson,
  selectedTestTitle,
  sourceContent,
  onClose
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: `Merhaba! Ben **Sırça AI Soru & İçerik Komuta Masası**.\n\nBana komut vererek dilediğiniz adette (5, 10, 20, 30, 50, 100 veya daha fazla) soru ürettirebilirsiniz:\n- *"2025-2026 Güncel Bilgiler alanında 20 adet soru hazırla."*\n- *"Bu konudan zor çeldiricili 30 KPSS sorusu üret."*\n- *"Kaynak metne bağlı kalarak 50 soru çıkar."*\n\nÜretilen tüm soruları kartlar halinde anlık görebilir, tek tıkla inceleyip testinize gönderebilir veya devam ettirebilirsiniz!`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);

  const [inputPrompt, setInputPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [selectedModelId, setSelectedModelId] = useState<string>('gemini-3-flash-preview');
  const [selectedExamType, setSelectedExamType] = useState<string>('KPSS');
  const [selectedQuestionStyle, setSelectedQuestionStyle] = useState<string>('MIX');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [useSourceContent, setUseSourceContent] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [addedBatchId, setAddedBatchId] = useState<string | null>(null);

  const abortGenerationRef = useRef<boolean>(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isGenerating]);

  // Extract question count from natural language text if user typed e.g. "20 soru", "50 adet", "30 tane soru"
  const extractCountFromText = (text: string): number | null => {
    const match = text.match(/(\d+)\s*(?:adet|tane)?\s*soru/i) || text.match(/(\d+)\s*(?:adet|tane)\b/i);
    if (match && match[1]) {
      const parsed = parseInt(match[1], 10);
      if (parsed > 0 && parsed <= 150) {
        return parsed;
      }
    }
    return null;
  };

  const handleSendPrompt = async (
    customPrompt?: string, 
    countOverride?: number, 
    examOverride?: string, 
    styleOverride?: string,
    existingContextToAppend?: any[]
  ) => {
    const textToSend = (customPrompt || inputPrompt).trim();
    if (!textToSend || isGenerating) return;

    // Determine target question count
    let targetCount = countOverride;
    if (!targetCount) {
      const extracted = extractCountFromText(textToSend);
      targetCount = extracted || questionCount;
    }
    targetCount = Math.max(1, Math.min(150, targetCount));

    const targetExam = examOverride || selectedExamType;
    const targetStyle = styleOverride || selectedQuestionStyle;

    abortGenerationRef.current = false;

    const userMsgId = 'user_' + Date.now();
    const assistantMsgId = 'assistant_' + Date.now();

    const courseTitle = selectedCourse?.title || 'Genel Konular';
    const lessonTitle = selectedLesson?.title || selectedTestTitle || 'Genel Kültür & Güncel Bilgiler';

    const lastPromptContext = {
      prompt: textToSend,
      exam: targetExam,
      style: targetStyle,
      courseTitle,
      lessonTitle
    };

    const initialGenerated = existingContextToAppend ? [...existingContextToAppend] : [];

    const newMessages: ChatMessage[] = [
      ...messages,
      {
        id: userMsgId,
        role: 'user',
        content: textToSend,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      },
      {
        id: assistantMsgId,
        role: 'assistant',
        content: `"${textToSend}" komutu doğrultusunda **${targetCount} adet soru** üretimi başlatılıyor...`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isStreaming: true,
        generatedQuestions: initialGenerated,
        progressInfo: {
          current: initialGenerated.length,
          target: targetCount,
          batchIndex: 1,
          totalBatches: Math.ceil(targetCount / 10)
        },
        lastPromptContext
      }
    ];

    setMessages(newMessages);
    if (!customPrompt) setInputPrompt('');
    setIsGenerating(true);

    try {
      // Chunking strategy: chunk size 10 questions per batch for high reliability & avoidance of token cutoffs
      const CHUNK_SIZE = 10;
      const totalBatches = Math.ceil(targetCount / CHUNK_SIZE);
      let accumulatedQuestions: any[] = [...initialGenerated];

      const sourceDocContext = useSourceContent && sourceContent && sourceContent.trim()
        ? `\n\n--- EK KAYNAK METİN / DERS NOTU ---\n${sourceContent.substring(0, 40000)}\n---------------------------------\n`
        : '';

      for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
        if (abortGenerationRef.current) {
          break;
        }

        const remainingToGenerate = targetCount - (accumulatedQuestions.length - initialGenerated.length);
        if (remainingToGenerate <= 0) break;

        const currentBatchCount = Math.min(CHUNK_SIZE, remainingToGenerate);
        const batchNum = batchIdx + 1;
        const startQNum = accumulatedQuestions.length + 1;
        const endQNum = accumulatedQuestions.length + currentBatchCount;

        // Update streaming message status
        setMessages(prev => prev.map(msg => {
          if (msg.id === assistantMsgId) {
            return {
              ...msg,
              content: totalBatches > 1 
                ? `🔄 **Paket ${batchNum}/${totalBatches} hazırlanıyor** (Sorular: ${startQNum}-${endQNum})...\nToplam hedef: **${targetCount} Soru** (Şu ana kadar hazır: **${accumulatedQuestions.length}**)`
                : `🔄 **${targetCount} adet soru** hazırlanıyor... Lütfen bekleyin.`,
              progressInfo: {
                current: accumulatedQuestions.length,
                target: targetCount,
                batchIndex: batchNum,
                totalBatches
              }
            };
          }
          return msg;
        }));

        const fullContentDirective = `KULLANICI KOMUTU / TALEP:
${textToSend}

HEDEF DERS: ${courseTitle}
HEDEF KONU: ${lessonTitle}
HEDEF SINAV TİPİ: ${targetExam}
HEDEF SORU STİLİ: ${targetStyle}
MEVCUT PAKET SIRASI: Paket ${batchNum}/${totalBatches} (Soru Sırası: ${startQNum} ile ${endQNum} arası)${sourceDocContext}

Lütfen bu komuta birebir uygun olarak tam ${currentBatchCount} adet çoktan seçmeli, şıkları (A, B, C, D, E) homojen dağılmış, detaylı çözümü (explanation) ve kanun/güncel olay referansı içeren, çeldiricileri güçlü sorular üret.`;

        const generated = await generateQuestionsFromContent(
          fullContentDirective,
          currentBatchCount,
          selectedModelId,
          targetExam,
          {
            courseTitle,
            lessonTitle,
            questionStyle: targetStyle,
            trialType: 'STANDARD',
            startIndex: startQNum,
            totalQuestions: targetCount,
            existingSharedQuestions: accumulatedQuestions
          }
        );

        if (generated && generated.length > 0) {
          const formattedBatch = generated.map((q: any, idx: number) => ({
            ...q,
            text: formatExamText(q.text),
            options: (q.options || []).map((opt: string) => cleanOptionText(opt)),
            explanation: formatExamText(q.explanation || ""),
            tempOrder: startQNum + idx,
            _genType: 'test'
          }));

          accumulatedQuestions = [...accumulatedQuestions, ...formattedBatch];

          // Live update message with accumulated questions
          setMessages(prev => prev.map(msg => {
            if (msg.id === assistantMsgId) {
              return {
                ...msg,
                generatedQuestions: accumulatedQuestions,
                progressInfo: {
                  current: accumulatedQuestions.length,
                  target: targetCount,
                  batchIndex: batchNum,
                  totalBatches
                }
              };
            }
            return msg;
          }));
        }

        // Polite pause between chunks to respect API rate limits
        if (batchIdx < totalBatches - 1 && !abortGenerationRef.current) {
          await new Promise(r => setTimeout(r, 1800));
        }
      }

      // Final message update
      setMessages(prev => prev.map(msg => {
        if (msg.id === assistantMsgId) {
          const count = accumulatedQuestions.length;
          const wasAborted = abortGenerationRef.current;
          return {
            ...msg,
            content: wasAborted
              ? `⏹️ Üretim durduruldu. Toplam **${count} adet etkileşimli soru** hazırlandı ve korundu.`
              : `🎉 Harika! Talebiniz üzerine **${count} adet seçkin soru** başarıyla tamamlandı.\nSoruları aşağıdan inceleyebilir, çözümlerini kontrol edebilir ve tek tıkla testinize ekleyebilirsiniz:`,
            generatedQuestions: accumulatedQuestions,
            isStreaming: false,
            lastPromptContext
          };
        }
        return msg;
      }));

    } catch (err: any) {
      console.error("[AdminAIChat] Error generating:", err);
      setMessages(prev => prev.map(msg => {
        if (msg.id === assistantMsgId) {
          return {
            ...msg,
            content: `⚠️ Soru üretimi sırasında bir aksaklık oluştu: ${err.message || 'Bilinmeyen hata'}.\n${msg.generatedQuestions && msg.generatedQuestions.length > 0 ? `(Şu ana kadar üretilen **${msg.generatedQuestions.length}** soru korundu.)` : ''}`,
            isStreaming: false
          };
        }
        return msg;
      }));
    } finally {
      setIsGenerating(false);
      abortGenerationRef.current = false;
    }
  };

  const handleAbort = () => {
    abortGenerationRef.current = true;
  };

  const handleGenerateMoreOnTopic = (lastMsg: ChatMessage, additionalCount: number) => {
    if (!lastMsg.lastPromptContext) return;
    const ctx = lastMsg.lastPromptContext;
    const prompt = `Devam Et: "${ctx.prompt}" konusunda daha önce üretilen sorulara ek olarak tamamen YENİ ve farklı ${additionalCount} adet soru daha hazırla.`;
    handleSendPrompt(prompt, additionalCount, ctx.exam, ctx.style);
  };

  const handleCopyQuestion = (q: any, id: string) => {
    const letters = ['A', 'B', 'C', 'D', 'E'];
    const optionsText = (q.options || []).map((opt: string, i: number) => `${letters[i]}) ${opt}`).join('\n');
    const correctLetter = letters[q.correctAnswer ?? 0] || 'A';
    const textToCopy = `${q.text?.replace(/<[^>]*>/g, '')}\n\n${optionsText}\n\nDoğru Cevap: ${correctLetter}\nÇözüm: ${q.explanation?.replace(/<[^>]*>/g, '')}`;
    
    navigator.clipboard.writeText(textToCopy);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopyAllQuestions = (questions: any[], msgId: string) => {
    if (!questions || questions.length === 0) return;
    const letters = ['A', 'B', 'C', 'D', 'E'];
    const fullText = questions.map((q, idx) => {
      const optionsText = (q.options || []).map((opt: string, i: number) => `${letters[i]}) ${opt}`).join('\n');
      const correctLetter = letters[q.correctAnswer ?? 0] || 'A';
      return `Soru ${idx + 1}:\n${q.text?.replace(/<[^>]*>/g, '')}\n\n${optionsText}\n\nDoğru Cevap: ${correctLetter}\nÇözüm: ${q.explanation?.replace(/<[^>]*>/g, '')}\n----------------------------------`;
    }).join('\n\n');

    navigator.clipboard.writeText(fullText);
    setCopiedId(msgId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleAddAllToTest = (questions: any[], msgId?: string, autoSave: boolean = false) => {
    if (!questions || questions.length === 0) return;
    onAddGeneratedQuestions(questions, { autoSave });
    if (msgId) {
      setAddedBatchId(msgId);
      setTimeout(() => setAddedBatchId(null), 3000);
    }
  };

  const handleAddSingleToTest = (q: any) => {
    onAddGeneratedQuestions([q]);
  };

  return (
    <div className="flex flex-col h-full bg-slate-900/95 text-slate-100 rounded-2xl border border-slate-700/80 shadow-2xl overflow-hidden backdrop-blur-xl">
      {/* Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-slate-900 via-indigo-950/80 to-slate-900 border-b border-slate-700/60 flex items-center justify-between">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-indigo-500 p-0.5 flex items-center justify-center shadow-md shadow-indigo-500/20">
            <div className="w-full h-full bg-slate-900 rounded-[10px] flex items-center justify-center">
              <Bot className="w-4 h-4 text-amber-400" />
            </div>
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-white">Sırça AI Soru Komuta Masası</h3>
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[9px] font-bold text-emerald-300">
                CANLI SOHBET & ÜRETİCİ
              </span>
            </div>
            <p className="text-[10px] text-slate-400 font-medium line-clamp-1">
              {selectedCourse?.title ? `${selectedCourse.title} › ` : ''}{selectedLesson?.title || 'Soru Üretimi'}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {sourceContent && sourceContent.trim().length > 0 && (
            <button
              onClick={() => setUseSourceContent(!useSourceContent)}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center space-x-1 transition-all border ${
                useSourceContent
                  ? 'bg-indigo-600 text-white border-indigo-400 shadow-sm'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
              title="Panodaki / Yükleyicideki kaynak metni soru üretiminde bağlam olarak kullan"
            >
              <FileText className="w-3 h-3" />
              <span className="hidden sm:inline">Kaynak Metni Dahil Et</span>
            </button>
          )}

          <button
            onClick={() => setShowSettings(!showSettings)}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center space-x-1 transition-all border ${
              showSettings 
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' 
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
            }`}
          >
            <Zap className="w-3 h-3 text-amber-400" />
            <span className="hidden sm:inline">Model & Ayarlar</span>
            <ChevronDown className={`w-3 h-3 transition-transform ${showSettings ? 'rotate-180' : ''}`} />
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title="Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Settings Bar Collapsible */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-slate-950/95 border-b border-slate-800 px-4 py-3 overflow-hidden text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              {/* Model */}
              <div>
                <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Model</label>
                <select
                  value={selectedModelId}
                  onChange={(e) => setSelectedModelId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-bold focus:outline-none focus:border-amber-500"
                >
                  {UPLOADER_MODELS.map(m => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>

              {/* Exam */}
              <div>
                <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Sınav Formatı</label>
                <select
                  value={selectedExamType}
                  onChange={(e) => setSelectedExamType(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-bold focus:outline-none focus:border-amber-500"
                >
                  {EXAM_TYPES.map(e => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              </div>

              {/* Style */}
              <div>
                <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Soru Stili</label>
                <select
                  value={selectedQuestionStyle}
                  onChange={(e) => setSelectedQuestionStyle(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-bold focus:outline-none focus:border-amber-500"
                >
                  {QUESTION_STYLES.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              {/* Count */}
              <div>
                <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Hedef Soru Adedi</label>
                <div className="flex items-center space-x-1.5">
                  <input
                    type="number"
                    min="1"
                    max="150"
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Math.max(1, Math.min(150, parseInt(e.target.value) || 10)))}
                    className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 font-bold text-center focus:outline-none focus:border-amber-500"
                  />
                  <span className="text-[10px] text-slate-400 font-bold">Soru (Maks 150)</span>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-[320px] max-h-[500px] scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-slate-900">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} space-y-1.5`}
          >
            <div className="flex items-center space-x-2 px-1">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">
                {msg.role === 'user' ? 'Yönetici' : 'Sırça AI'}
              </span>
              <span className="text-[9px] text-slate-500">{msg.timestamp}</span>
            </div>

            <div
              className={`max-w-[95%] sm:max-w-[88%] rounded-2xl p-4 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-tr-none shadow-md shadow-indigo-950/30'
                  : 'bg-slate-800/90 text-slate-200 border border-slate-700/80 rounded-tl-none shadow-sm'
              }`}
            >
              {msg.isStreaming ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2 text-amber-300 font-bold">
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span className="whitespace-pre-line">{msg.content}</span>
                    </div>
                    {isGenerating && (
                      <button
                        type="button"
                        onClick={handleAbort}
                        className="px-2.5 py-1 bg-red-600/80 hover:bg-red-600 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center space-x-1 transition-all"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Durdur</span>
                      </button>
                    )}
                  </div>

                  {msg.progressInfo && msg.progressInfo.totalBatches > 1 && (
                    <div className="w-full bg-slate-950/60 rounded-full h-2 overflow-hidden border border-slate-700/50">
                      <div 
                        className="bg-gradient-to-r from-amber-500 to-emerald-500 h-full transition-all duration-300"
                        style={{ 
                          width: `${Math.min(100, Math.round((msg.progressInfo.current / msg.progressInfo.target) * 100))}%` 
                        }}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="whitespace-pre-wrap font-sans">
                  {msg.content}
                </div>
              )}

              {/* Interactive Questions Rendering */}
              {msg.generatedQuestions && msg.generatedQuestions.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-700/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 p-2.5 rounded-xl border border-slate-700/80">
                    <div className="flex items-center space-x-2">
                      <span className="text-[11px] font-black uppercase text-amber-400 tracking-wider">
                        🎯 {msg.generatedQuestions.length} Soru Hazır
                      </span>
                      {addedBatchId === msg.id && (
                        <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-full text-[9px] font-bold flex items-center gap-1 animate-pulse">
                          <Check className="w-3 h-3" /> Teste Aktarıldı!
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => handleCopyAllQuestions(msg.generatedQuestions!, msg.id)}
                        className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[10px] font-bold border border-slate-600 flex items-center space-x-1 active:scale-95 transition-all"
                        title="Tüm soruları Word/Metin olarak panoya kopyala"
                      >
                        {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>Tümünü Kopyala</span>
                      </button>

                      <button
                        onClick={() => handleAddAllToTest(msg.generatedQuestions!, msg.id, false)}
                        className="px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-lg text-[10px] font-black uppercase tracking-wider shadow-md flex items-center space-x-1 active:scale-95 transition-all"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Tümünü Teste Ekle</span>
                      </button>
                    </div>
                  </div>

                  {/* List of Questions */}
                  <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-slate-900">
                    {msg.generatedQuestions.map((q: any, qIdx: number) => {
                      const letters = ['A', 'B', 'C', 'D', 'E'];
                      const correctIdx = q.correctAnswer ?? 0;
                      const qId = `${msg.id}_q_${qIdx}`;

                      return (
                        <div
                          key={qIdx}
                          className="bg-slate-900/90 p-3.5 rounded-xl border border-slate-700 hover:border-amber-500/50 transition-all space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center space-x-2">
                              <span className="w-5 h-5 rounded-md bg-amber-500/20 text-amber-300 font-black text-[10px] flex items-center justify-center shrink-0">
                                {qIdx + 1}
                              </span>
                              <span className="text-[9px] font-bold text-slate-400 uppercase">Çoktan Seçmeli</span>
                            </div>
                            
                            <div className="flex items-center space-x-1.5">
                              <button
                                onClick={() => handleCopyQuestion(q, qId)}
                                className="p-1 rounded bg-slate-800 text-slate-400 hover:text-white transition-colors"
                                title="Bu Soruyu Kopyala"
                              >
                                {copiedId === qId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                              </button>
                              <button
                                onClick={() => handleAddSingleToTest(q)}
                                className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[9px] font-black uppercase tracking-wider flex items-center space-x-1 transition-all"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>Teste Ekle</span>
                              </button>
                            </div>
                          </div>

                          {/* Question Text */}
                          <div 
                            className="text-xs text-slate-100 font-semibold leading-relaxed"
                            dangerouslySetInnerHTML={{ __html: q.text || '' }}
                          />

                          {/* Options */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                            {(q.options || []).map((opt: string, optIdx: number) => {
                              const isCorrect = optIdx === correctIdx;
                              return (
                                <div
                                  key={optIdx}
                                  className={`p-2 rounded-lg text-[11px] font-medium border flex items-center space-x-2 ${
                                    isCorrect 
                                      ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-200 font-bold' 
                                      : 'bg-slate-800/60 border-slate-700/60 text-slate-300'
                                  }`}
                                >
                                  <span className={`w-4 h-4 rounded text-[9px] font-black flex items-center justify-center shrink-0 ${
                                    isCorrect ? 'bg-emerald-500 text-slate-950' : 'bg-slate-700 text-slate-300'
                                  }`}>
                                    {letters[optIdx]}
                                  </span>
                                  <span className="truncate">{opt}</span>
                                </div>
                              );
                            })}
                          </div>

                          {/* Explanation */}
                          {q.explanation && (
                            <div className="mt-2 p-2.5 rounded-lg bg-indigo-950/40 border border-indigo-800/40 text-[10px] text-indigo-200 leading-relaxed">
                              <span className="font-bold text-amber-400 uppercase mr-1">💡 Çözüm:</span>
                              <span dangerouslySetInnerHTML={{ __html: q.explanation }} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Follow-up / Generate More Actions */}
                  {msg.lastPromptContext && !isGenerating && (
                    <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-1.5">
                      <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mr-1">
                        ➕ Bu Konudan Devam Et:
                      </span>
                      <button
                        type="button"
                        onClick={() => handleGenerateMoreOnTopic(msg, 5)}
                        className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-500/50 rounded-lg text-[10px] font-bold text-slate-300 hover:text-amber-300 transition-all flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3 text-amber-400" /> +5 Soru Daha
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGenerateMoreOnTopic(msg, 10)}
                        className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-500/50 rounded-lg text-[10px] font-bold text-slate-300 hover:text-amber-300 transition-all flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3 text-amber-400" /> +10 Soru Daha
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGenerateMoreOnTopic(msg, 20)}
                        className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-500/50 rounded-lg text-[10px] font-bold text-slate-300 hover:text-amber-300 transition-all flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3 text-amber-400" /> +20 Soru Daha
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick Count Selection Bar */}
      <div className="px-3 py-1.5 bg-slate-950 border-t border-slate-800/80 flex items-center space-x-1.5 overflow-x-auto no-scrollbar">
        <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 shrink-0 mr-1">
          Adet Seç:
        </span>
        {COUNT_PRESETS.map((cnt) => (
          <button
            key={cnt}
            type="button"
            onClick={() => setQuestionCount(cnt)}
            className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all shrink-0 border ${
              questionCount === cnt
                ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            {cnt} Soru
          </button>
        ))}
        <div className="flex items-center space-x-1 bg-slate-900 px-1.5 py-0.5 rounded-md border border-slate-700 shrink-0">
          <input
            type="number"
            min="1"
            max="150"
            value={questionCount}
            onChange={(e) => setQuestionCount(Math.max(1, Math.min(150, parseInt(e.target.value) || 10)))}
            className="w-10 bg-transparent text-[10px] font-bold text-amber-400 text-center focus:outline-none"
          />
          <span className="text-[9px] font-bold text-slate-400">Adet</span>
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="px-3 py-2 bg-slate-950/90 border-t border-slate-800 flex items-center space-x-2 overflow-x-auto no-scrollbar">
        <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 shrink-0">
          Hazır Şablonlar:
        </span>
        {QUICK_COMMANDS.map((cmd, idx) => (
          <button
            key={idx}
            onClick={() => handleSendPrompt(cmd.prompt, cmd.count, cmd.exam, cmd.style)}
            disabled={isGenerating}
            className="shrink-0 px-2.5 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-500/50 rounded-lg text-[10px] font-bold text-slate-300 hover:text-amber-300 transition-all disabled:opacity-50"
          >
            {cmd.label} ({cmd.count} Soru)
          </button>
        ))}
      </div>

      {/* Input Field */}
      <div className="p-3 bg-slate-900 border-t border-slate-800">
        <form 
          onSubmit={(e) => {
            e.preventDefault();
            handleSendPrompt();
          }}
          className="flex items-end gap-2"
        >
          <div className="flex-1 bg-slate-950 border border-slate-700 focus-within:border-amber-500 rounded-xl overflow-hidden transition-all">
            <textarea
              ref={textareaRef}
              rows={2}
              value={inputPrompt}
              onChange={(e) => setInputPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendPrompt();
                }
              }}
              placeholder={`Yapay zekaya komut verin (Örn: "2025/2026 Güncel Bilgilerden ${questionCount} adet zor soru hazırla")...`}
              disabled={isGenerating}
              className="w-full px-3 py-2 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none"
            />
          </div>

          {isGenerating ? (
            <button
              type="button"
              onClick={handleAbort}
              className="h-14 px-4 bg-red-600 hover:bg-red-500 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-1.5 shadow-lg shadow-red-950/50 transition-all shrink-0 active:scale-95 cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
              <span>Durdur</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputPrompt.trim()}
              className="h-14 px-4 bg-gradient-to-r from-amber-500 via-indigo-600 to-indigo-700 hover:from-amber-400 hover:to-indigo-600 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-1.5 shadow-lg shadow-indigo-950/50 disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0 active:scale-95 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Üret ({questionCount})</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
