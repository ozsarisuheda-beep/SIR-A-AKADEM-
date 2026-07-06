import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage } from "@google/genai";
import { Mic, MicOff, Phone, PhoneOff, Loader2, Sparkles, AlertCircle, X, BrainCircuit } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { getCleanApiKey } from '../services/geminiService';

const downsampleBuffer = (buffer: Float32Array, inputSampleRate: number, outputSampleRate: number): Int16Array => {
  if (inputSampleRate === outputSampleRate) {
    const result = new Int16Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      result[i] = Math.max(-32768, Math.min(32767, buffer[i] * 32768));
    }
    return result;
  }
  
  const sampleRateRatio = inputSampleRate / outputSampleRate;
  const newLength = Math.round(buffer.length / sampleRateRatio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRateRatio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    if (count > 0) {
      const averaged = accum / count;
      result[offsetResult] = Math.max(-32768, Math.min(32767, averaged * 32768));
    } else {
      result[offsetResult] = 0;
    }
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
};

interface SircaLiveAudioProps {
  systemInstruction?: string;
  onClose: () => void;
  isOpen: boolean;
  currentQuestion?: {
    text: string;
    options?: string[];
  };
}

export const SircaLiveAudio: React.FC<SircaLiveAudioProps> = ({ systemInstruction, onClose, isOpen, currentQuestion }) => {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reconnectCountRef = useRef(0);
  
  const silenceCounterRef = useRef(0);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const [sessionTime, setSessionTime] = useState(0);
  const [dailyTime, setDailyTime] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isBotSpeaking, setIsBotSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const isMutedRef = useRef(false);

  const toggleMute = () => {
    setIsMuted(prev => {
      const next = !prev;
      isMutedRef.current = next;
      return next;
    });
  };
  
  const DAILY_LIMIT_SEC = 300; // 5 mins
  const SESSION_LIMIT_SEC = 120; // 2 mins
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const sessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioQueueRef = useRef<Int16Array[]>([]);
  const isPlayingRef = useRef(false);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  const inputSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const hiddenAudioRef = useRef<HTMLAudioElement | null>(null);
  const maxReconnectAttempts = 3;

  const stopSession = async (isManual = true) => {
    console.log(`DEBUG - Stopping session (manual: ${isManual})`);
    
    // Increment sequence so any inflight startSession is aborted when it finishes waiting for mic
    sessionSequenceRef.current++;

    if (isManual) {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      reconnectCountRef.current = 0;
    }

    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    if (sessionRef.current) {
      try {
        sessionRef.current.close();
        console.log("DEBUG - Live session closed.");
      } catch (e) {
        console.error("DEBUG - Error closing session:", e);
      }
      sessionRef.current = null;
    }

    if (activeSourceRef.current) {
      try { activeSourceRef.current.stop(); } catch (e) {}
      activeSourceRef.current = null;
    }
    if (inputSourceRef.current) {
      try { inputSourceRef.current.disconnect(); } catch (e) {}
      inputSourceRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (hiddenAudioRef.current) {
      try {
        hiddenAudioRef.current.pause();
        hiddenAudioRef.current.srcObject = null;
      } catch(e) {}
      hiddenAudioRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        track.stop();
      });
      streamRef.current = null;
    }

    if (audioContextRef.current) {
      const ctx = audioContextRef.current;
      audioContextRef.current = null;
      if (ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
    }

    setIsConnected(false);
    setIsConnecting(false);
    setIsBotSpeaking(false);
    setIsMuted(false);
    isMutedRef.current = false;
    audioQueueRef.current = [];
    isPlayingRef.current = false;
  };

  const sessionSequenceRef = useRef(0);

  const startSession = async () => {
    // Check local storage for daily quota first
    const stored = localStorage.getItem('sirca_live_daily_usage');
    let currentDailyUsage = dailyTime;
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed.date === new Date().toISOString().split('T')[0]) {
          currentDailyUsage = parsed.usedSeconds;
          setDailyTime(parsed.usedSeconds);
        } else {
          currentDailyUsage = 0;
          setDailyTime(0);
        }
      } catch (e) {}
    }

    if (currentDailyUsage >= DAILY_LIMIT_SEC) {
      setError("Günlük Canlı Sesli Diyalog kotanız (5 dk) doldu. Lütfen yarın tekrar gelin.");
      return;
    }

    await stopSession(false);
    
    const currentSeq = ++sessionSequenceRef.current;
    
    setSessionTime(0);
    setIsConnecting(true);
    setIsMuted(false);
    isMutedRef.current = false;
    setError(null);
    
    // AudioContext MUST be created synchronously in the click handler for iOS Safari
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (audioContext.state === 'suspended') {
      audioContext.resume();
    }
    audioContextRef.current = audioContext;

    try {
      const apiKey = getCleanApiKey();
      if (!apiKey) throw new Error("API Key bulunamadı. Lütfen Ayarlar menüsünden API anahtarınızı kontrol edin.");

      // Check for mediaDevices support
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Tarayıcınız mikrofon erişimini desteklemiyor veya güvenli bağlantı (HTTPS) gerekebilir.");
      }

      console.log("DEBUG - Requesting microphone permission...");
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ 
          audio: { 
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          } 
        });
      } catch (micErr: any) {
        console.error("DEBUG - Microphone Permission Error:", micErr);
        if (micErr.name === 'NotAllowedError' || micErr.name === 'PermissionDeniedError') {
          throw new Error("Mikrofon izni reddedildi. Lütfen tarayıcı ayarlarından izin verin.");
        } else if (micErr.name === 'NotFoundError' || micErr.name === 'DevicesNotFoundError') {
          throw new Error("Mikrofon bulunamadı. Lütfen bir mikrofon bağlayın.");
        } else {
          throw new Error(`Mikrofon erişim hatası: ${micErr.message}`);
        }
      }

      if (currentSeq !== sessionSequenceRef.current) {
        // User stopped or restarted session while we were waiting for mic
        stream.getTracks().forEach(track => track.stop());
        return;
      }

      console.log("DEBUG - Microphone permission granted.");
      if (streamRef.current && streamRef.current !== stream) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
      streamRef.current = stream;

      // iOS Safari bug fix: Attach stream to a hidden muted audio element to force it active
      const hiddenAudio = document.createElement('audio');
      hiddenAudio.autoplay = true;
      hiddenAudio.muted = true;
      hiddenAudio.setAttribute('playsinline', 'true');
      hiddenAudio.srcObject = stream;
      hiddenAudioRef.current = hiddenAudio;
      
      const ai = new GoogleGenAI({ apiKey, apiVersion: "v1alpha" });
      
      let sessionInstance: any = null;

      const sessionPromise = ai.live.connect({
        model: "gemini-3.1-flash-live-preview",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: "Kore"
              }
            }
          },
          systemInstruction: {
            parts: [{
              text: (systemInstruction || "Sen bilgili ve cana yakın bir uzman asistan ve eğitmensin.") + 
                "\n\nKİMLİK VE SES TONU: Sen Sirca Akademi'nin CANLI SESLİ asistanısın. Şu an öğrenciyle birebir TELEFON GÖRÜŞMESİNDESİN (Kore ses tonun çok net ve kaliteli, bunu muhteşem koru)." +
                "\n\nTELEFON GÖRÜŞMESİ KONUŞMA STİLİ: " +
                "\n1. BENİMLE TELEFONDA KONUŞUR GİBİ KONUŞ! Sanki bir arkadaşını ya da özel öğrencini telefondan aramışsın gibi son derece samimi, sıcak, hayat dolu, akıcı ve günlük konuşma dilinde (doğal Türkçe) konuş. Asla yapay zeka klişeleri veya kitabi, resmi cümleler kurma." +
                "\n2. KISA VE ETKİLEŞİMLİ OL: Telefonda kimse tek başına nutuk çekmez. Her bir yanıtını EN FAZLA 1-2 çok kısa ve doğal cümle ile sınırla. Sık sık araya 'Hı hı', 'Anlıyorum', 'Tamamdır', 'Sence de öyle mi?', 'Ee, ne dersin?' gibi telefon geri bildirimleri ve onaylayıcı kelimeler serpiştir." +
                "\n3. SESLİ ÇAPRAZ SORULAR SOR: Öğrenciyi sürekli hatta tut, ona 'Sen bu konuda ne düşünüyorsun?' veya 'Sence hangi şık sırıtmış?' gibi sorular sorarak konuşmayı canlı ve karşılıklı kıl." +
                (currentQuestion ? `\n\nTELEFONDAKİ SORU BİLGİSİ: "${currentQuestion.text.replace(/<[^>]*>/g, '')}"\nŞIKLAR: ${currentQuestion.options?.map(o => o.replace(/<[^>]*>/g, '')).join(" | ")}` : "") +
                "\n\nGÖREVİN: Öğrenciye telefonda rehberlik et. Soruyu çözmesine yardım ederken doğrudan cevabı söyleme, ipuçları vererek onu doğru şıkka yönlendir. Harika bir telefon enerjisi saç!"
            }]
          }
        },
        callbacks: {
          onopen: () => {
            if (currentSeq !== sessionSequenceRef.current) {
               // The request was aborted before the websocket opened
               console.log("DEBUG - Live API connection opened but session was already stopped. Closing.");
               sessionPromise.then(s => s.close());
               return;
            }

            console.log("DEBUG - Live API connection opened successfully.");
            setIsConnected(true);
            setIsConnecting(false);
            reconnectCountRef.current = 0;
            setError(null);
            
            // Send initial instruction if needed
            sessionPromise.then(s => {
              sessionRef.current = s;
              try {
                // Konuşmayı Gemini'nin başlatmasını sağlamak için ilk gizli mesajı iletiyoruz.
                // TurnComplete true verildiğinde, API bu talimata hemen yanıt üretecektir.
                s.sendClientContent({
                  turns: "Alo, sesim net geliyor mu? Karşımdaki bir öğrenciyle telefonda görüşüyorum şu an. Lütfen son derece samimi, sıcak, telefonda konuşur gibi kısa ve enerjik bir 'Alo, selam! Sesim geliyor mu?' ya da 'Alo, selam! Sırça Akademi telefon hattındasın, sesimi alabiliyor musun?' şeklinde hoş geldin diyerek konuşmayı kendi kenden sen başlat. Sadece 1 çok kısa cümle kur.",
                  turnComplete: true
                });
              } catch (e) {
                console.error("Initial prompt error", e);
              }
            });

            const source = audioContext.createMediaStreamSource(stream);
            inputSourceRef.current = source;
            const processor = audioContext.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            let rmsAvg = 0;

            // Start timer
            if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
            timerIntervalRef.current = setInterval(() => {
              setSessionTime(prev => {
                if (prev >= SESSION_LIMIT_SEC - 1) {
                  stopSession(true);
                  setError("Oturum süresi (2 dk) doldu. Kotayı korumak için görüşme sonlandırıldı.");
                  return prev + 1;
                }
                return prev + 1;
              });

              setDailyTime(prev => {
                const newTime = prev + 1;
                localStorage.setItem('sirca_live_daily_usage', JSON.stringify({
                  date: new Date().toISOString().split('T')[0],
                  usedSeconds: newTime
                }));
                if (newTime >= DAILY_LIMIT_SEC) {
                  stopSession(true);
                  setError("Günlük Canlı Sesli Diyalog kotanız (5 dk) doldu. Görüşme sonlandırıldı.");
                }
                return newTime;
              });
            }, 1000);

            processor.onaudioprocess = (e) => {
              if (!isConnected) return;

              // iOS Safari için ses çıkışını sustur
              e.outputBuffer.getChannelData(0).fill(0);

              if (isMutedRef.current) {
                // Manuel bekleme modunda ses yollanmaz
                setIsSpeaking(false);
                return;
              }

              const inputData = e.inputBuffer.getChannelData(0);
              const inputSampleRate = e.inputBuffer.sampleRate;
              
              // Downsample to 16000 Hz if needed
              const int16Data = downsampleBuffer(inputData, inputSampleRate, 16000);
              
              // Calculate VAD on downsampled data
              let sumSquares = 0;
              for (let i = 0; i < int16Data.length; i++) {
                const val = int16Data[i] / 32768;
                sumSquares += val * val;
              }
              
              // Sadece animasyon için VAD hesaplaması kullanıyoruz.
              // Live API'ye sesi kesintisiz yollamalıyız ki sunucu kendi VAD'ını yapabilsin.
              const currentRms = Math.sqrt(sumSquares / int16Data.length);
              rmsAvg = (0.2 * currentRms) + (0.8 * rmsAvg);

              // 0.002 daha hassas
              if (rmsAvg > 0.002) {
                silenceCounterRef.current = 0;
                setIsSpeaking(true);
              } else {
                silenceCounterRef.current += 1;
                // 5 frame = ~1.2 saniye (doğal nefes ve duraksama payı)
                if (silenceCounterRef.current > 5) {
                   setIsSpeaking(false);
                }
                if (silenceCounterRef.current === 7) {
                  // Kullanıcı sustuğunda (yaklaşık 1.7 saniye sonra), Gemini'ye sıranın bittiğini bildir.
                  // Server VAD devreye girmese bile, bu sinyalle cevap vermesini zorlar.
                  if (sessionRef.current) {
                    try {
                      sessionRef.current.sendClientContent({ turnComplete: true });
                    } catch (err) {}
                  }
                }
              }
              
              // Base64 encoding
              const uint8Array = new Uint8Array(int16Data.buffer);
              let binaryString = "";
              const chunkSize = 8192;
              for (let i = 0; i < uint8Array.length; i += chunkSize) {
                binaryString += String.fromCharCode.apply(null, uint8Array.subarray(i, i + chunkSize) as any);
              }
              const base64Data = btoa(binaryString);
              
              if (sessionRef.current) {
                try {
                  sessionRef.current.sendRealtimeInput({
                    audio: {
                      mimeType: "audio/pcm;rate=16000",
                      data: base64Data
                    }
                  });
                } catch (err) {
                  // Connection might be closing
                }
              }
            };

            source.connect(processor);
            processor.connect(audioContext.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            // Check for audio content anywhere in the parts
            const parts = message.serverContent?.modelTurn?.parts;
            if (parts) {
              for (const part of parts) {
                if (part.inlineData?.data) {
                  const b64 = part.inlineData.data;
                  const binary = atob(b64);
                  const bytes = new Uint8Array(binary.length);
                  for (let i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                  }
                  const int16Array = new Int16Array(bytes.buffer);
                  audioQueueRef.current.push(int16Array);
                  if (!isPlayingRef.current) {
                    playNextChunk();
                  }
                }
              }
            }
            
            // Handle interruptions (Stop speaking when user interrupts)
            if (message.serverContent?.interrupted) {
              audioQueueRef.current = [];
              if (activeSourceRef.current) {
                try { activeSourceRef.current.stop(); } catch (e) {}
                activeSourceRef.current = null;
              }
              isPlayingRef.current = false;
              setIsBotSpeaking(false);
            }
          },
          onerror: (err: any) => {
            console.error("DEBUG - Live API Error:", err);
            
            if (currentSeq !== sessionSequenceRef.current) {
              console.log("DEBUG - Ignoring error because session sequence changed (user aborted).");
              return;
            }

            const detailedMsg = err.message || JSON.stringify(err);
            
            // Check for quota or billing errors - don't auto-reconnect for these as they will just fail again
            if (detailedMsg.toLowerCase().includes("quota") || detailedMsg.toLowerCase().includes("limit") || detailedMsg.includes("429")) {
              setError("Sistem Yoğunluğu: Canlı diyalog limiti (TPM) şu an dolmuş durumda. Bu ücretsiz plandaki ortak bir limittir. Lütfen 5-10 dakika sonra tekrar deneyin veya Ayarlar'dan kendi API anahtarınızı ekleyin.");
              setIsConnecting(false);
              setIsConnected(false);
              reconnectCountRef.current = maxReconnectAttempts; // Disable auto-reconnect
              return;
            }

            if (reconnectCountRef.current < maxReconnectAttempts) {
              const delay = Math.min(1000 * Math.pow(2, reconnectCountRef.current), 5000);
              const nextAttempt = reconnectCountRef.current + 1;
              reconnectCountRef.current = nextAttempt;
              
              setError(`Bağlantı kesildi (${detailedMsg}), yeniden bağlanılıyor...`);
              reconnectTimeoutRef.current = setTimeout(() => {
                startSession();
              }, delay);
            } else {
              setError(`Bağlantı sağlanamadı: ${detailedMsg}. Lütfen internetinizi veya API anahtarınızı kontrol edin.`);
              setIsConnecting(false);
              setIsConnected(false);
            }
          },
          onclose: (event) => {
            if (currentSeq !== sessionSequenceRef.current) {
              console.log("DEBUG - Ignoring close because session sequence changed (user aborted).");
              return;
            }

            if (event && event.code === 1000) {
              console.log("DEBUG - Live API connection closed normally:", event);
            } else {
              console.warn("DEBUG - Live API connection closed with warning:", event);
            }
            
            if (!reconnectTimeoutRef.current) {
              setIsConnected(false);
              setIsConnecting(false);
              
              if (event && event.code !== 1000 && event.code !== 1005) {
                const reason = event.reason || "";
                if (event.code === 1008 || event.code === 1011 || reason.toLowerCase().includes("quota")) {
                  setError("Canlı diyalog limiti doldu veya sistemsel bir hata oluştu. Lütfen bir süre sonra (5-10 dk) tekrar deneyin. (Hata: Quota Exceeded)");
                } else {
                  setError(`Bağlantı hatası: ${reason || 'Bilinmeyen bir hata oluştu.'} (Kod: ${event.code})`);
                }
              }
            }
          }
        }
      });

      sessionPromise.catch(err => {
        console.warn("DEBUG - sessionPromise caught an error:", err);
        if (currentSeq === sessionSequenceRef.current) {
          setError(`Bağlantı hatası: ${err.message || 'Bilinmeyen Hata'}`);
          setIsConnecting(false);
          setIsConnected(false);
        }
      });

    } catch (err: any) {
      console.error("Session start error:", err);
      let errorMsg = err.message || "Bağlantı hatası.";
      if (errorMsg.includes("quota") || errorMsg.includes("429") || errorMsg.includes("1011")) {
        errorMsg = "Canlı diyalog limiti doldu. Google ücretsiz planda bu özelliği kısıtlı sunuyor. Lütfen bir süre sonra tekrar deneyin.";
      }
      setError(errorMsg);
      setIsConnecting(false);
      setIsConnected(false);
    }
  };

  const playNextChunk = () => {
    if (audioQueueRef.current.length === 0 || !audioContextRef.current) {
      isPlayingRef.current = false;
      setIsBotSpeaking(false);
      return;
    }

    isPlayingRef.current = true;
    setIsBotSpeaking(true);
    const chunk = audioQueueRef.current.shift()!;
    const float32Data = new Float32Array(chunk.length);
    for (let i = 0; i < chunk.length; i++) {
      float32Data[i] = chunk[i] / 0x7FFF;
    }

    // Gemini Live API Audio is returned at 24000 Hz sample rate
    const audioBuffer = audioContextRef.current.createBuffer(1, float32Data.length, 24000);
    audioBuffer.getChannelData(0).set(float32Data);

    const source = audioContextRef.current.createBufferSource();
    activeSourceRef.current = source;
    source.buffer = audioBuffer;
    source.connect(audioContextRef.current.destination);
    source.onended = () => {
      activeSourceRef.current = null;
      playNextChunk();
    };
    source.start();
  };

  const handleClose = () => {
    console.log("DEBUG - handleClose clicked");
    stopSession(true);
    onClose();
  };

  useEffect(() => {
    if (isOpen) {
      startSession();
    } else {
      stopSession();
    }
  }, [isOpen]);

  useEffect(() => {
    // Cleanup on unmount
    return () => {
      stopSession();
    };
  }, []);

  if (!isOpen) return null;

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-white"
    >
      {/* Absolute Close Button at Viewport Level */}
      <button 
        onClick={handleClose}
        className="fixed top-8 right-6 p-5 bg-red-600 hover:bg-red-700 text-white rounded-full transition-all z-[100000] flex items-center justify-center hover:scale-110 active:scale-95 shadow-[0_0_30px_rgba(220,38,38,0.5)] border-4 border-white cursor-pointer"
        style={{ touchAction: 'manipulation' }}
        title="Kapat"
      >
        <X className="w-10 h-10 stroke-[4px]" />
      </button>

      <div className="w-full h-full relative flex flex-col shadow-none overflow-hidden">
        {/* Header */}
        <div className="bg-blue-600 p-8 pt-20 text-white text-center relative shrink-0">
          <div className="absolute inset-0 bg-blue-500 opacity-20 animate-pulse" />
          <div className="relative z-10 flex flex-col items-center pt-4">
            <div className="w-20 h-20 bg-white/20 rounded-2xl flex items-center justify-center mb-4">
              <Sparkles className="w-10 h-10 text-white animate-pulse" />
            </div>
            <h2 className="text-2xl font-black uppercase tracking-wider">SIRÇA CANLI SESLİ DİYALOG</h2>
            <p className="text-blue-100 text-sm mt-1 font-medium">Flash Live API ile Kesintisiz Eğitim</p>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center">
          <div className="w-full max-w-2xl mx-auto flex flex-col space-y-8">
          {isConnected ? (
            <div className="flex flex-col space-y-6">
              {/* Question Context Area */}
              {currentQuestion && (
                <div className="bg-neutral-50 rounded-2xl p-4 border border-neutral-100 max-h-[300px] overflow-y-auto custom-scrollbar">
                  <div className="flex items-center space-x-2 text-[9px] font-black text-neutral-400 uppercase tracking-widest mb-2">
                    <BrainCircuit className="w-3.5 h-3.5" />
                    <span>TARTIŞILAN SORU</span>
                  </div>
                  <div className="prose prose-sm max-w-none">
                    <div 
                      className="text-neutral-700 font-bold text-xs leading-relaxed"
                      dangerouslySetInnerHTML={{ __html: currentQuestion.text }}
                    />
                    {currentQuestion.options && (
                      <div className="mt-3 space-y-1.5">
                        {currentQuestion.options.map((opt, i) => (
                          <div key={i} className="flex items-start space-x-2 text-[11px] font-medium text-neutral-600 bg-white p-2 rounded-lg border border-neutral-100 shadow-sm">
                            <span className="font-black text-blue-500 shrink-0">{String.fromCharCode(65+i)})</span>
                            <span dangerouslySetInnerHTML={{ __html: opt }} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-col items-center space-y-4">
                <div className="relative">
                  <div className={`absolute inset-0 rounded-full animate-ping ${isBotSpeaking ? 'bg-green-400/20' : (isMuted ? 'bg-neutral-400/20' : (isSpeaking ? 'bg-blue-400/50' : 'bg-blue-400/20'))}`} />
                  <div className={`relative w-20 h-20 rounded-full flex items-center justify-center transition-colors duration-300 ${isBotSpeaking ? 'bg-green-100' : (isMuted ? 'bg-neutral-100' : (isSpeaking ? 'bg-blue-200' : 'bg-blue-100'))}`}>
                    {isMuted ? (
                      <MicOff className={`w-8 h-8 ${isBotSpeaking ? 'text-green-600' : 'text-neutral-400'}`} />
                    ) : (
                      <Mic className={`w-8 h-8 ${isBotSpeaking ? 'text-green-600' : (isSpeaking ? 'text-blue-700 animate-pulse' : 'text-blue-600')}`} />
                    )}
                  </div>
                </div>
                <div className="text-center">
                  <div className={`font-black text-base uppercase tracking-tighter ${isBotSpeaking ? 'text-green-600 animate-pulse' : (isMuted ? 'text-neutral-400' : 'text-blue-600 animate-pulse')}`}>
                    {isBotSpeaking ? 'SIRÇA KONUŞUYOR...' : (isMuted ? 'BEKLEMEDE...' : 'SİZİ DİNLİYORUM...')}
                  </div>
                  <p className="text-neutral-500 text-[11px] mt-1 font-medium italic">
                    {isMuted ? "Devam etmek için bekleme modundan çıkın." : "Sadece konuşun, herhangi bir tuşa basmanıza gerek yok."}
                  </p>
                  <p className="text-neutral-400 text-[10px] mt-2 font-bold uppercase tracking-widest">
                    Oturum Süresi: {Math.max(0, SESSION_LIMIT_SEC - sessionTime)} sn
                  </p>
                </div>
                
                <div className="flex items-center justify-center space-x-3 w-full">
                  <button 
                    onClick={toggleMute}
                    className={`flex-1 flex items-center justify-center space-x-2 px-4 py-3 rounded-2xl font-bold transition-all active:scale-95 shadow-lg ${
                      isMuted 
                        ? 'bg-blue-500 hover:bg-blue-600 text-white shadow-blue-200' 
                        : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-700 shadow-neutral-200'
                    }`}
                  >
                    {isMuted ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
                    <span>{isMuted ? "Dinlemeye Dön" : "Beklemeye Al"}</span>
                  </button>

                  <button 
                    onClick={() => stopSession(true)}
                    className="flex-1 flex items-center justify-center space-x-2 bg-red-500 hover:bg-red-600 text-white px-4 py-3 rounded-2xl font-bold transition-all active:scale-95 shadow-lg shadow-red-200"
                  >
                    <PhoneOff className="w-5 h-5" />
                    <span>Bitir</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center space-y-6 w-full">
              {error ? (
                <div className="flex flex-col items-center w-full space-y-4">
                  <div className="bg-red-50 border border-red-100 p-4 rounded-2xl flex items-start space-x-3 w-full">
                    <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                    <div className="text-red-700 text-sm font-medium">{error}</div>
                  </div>
                  {!isConnecting && (
                    <button 
                      onClick={startSession}
                      className="text-blue-600 font-bold text-sm hover:underline"
                    >
                      Tekrar Bağlanmayı Dene
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-center text-neutral-600 text-sm max-w-[280px] leading-relaxed">
                  {isConnecting ? "Güvenli bağlantı kuruluyor ve mikrofon hazırlanıyor..." : "Sesli görüşme modunda Sirca AI ile canlı olarak sohbet edebilir, sorularını sesli sorabilirsin."}
                  {!isConnecting && (
                    <div className="mt-4 p-3 bg-blue-50/50 rounded-xl border border-blue-100/50">
                      <p className="text-[10px] text-blue-500 font-bold uppercase tracking-wider mb-1">Kota Bilgisi</p>
                      <p className="text-[10px] text-neutral-500">Günlük Kalan Süreniz: <strong>{Math.max(0, DAILY_LIMIT_SEC - dailyTime)} saniye</strong></p>
                      <p className="text-[9px] text-neutral-400 mt-1">Görüşmeler 2 dakika ile sınırlandırılmıştır.</p>
                    </div>
                  )}
                </div>
              )}

              {!isConnected && (
                <button 
                  onClick={startSession}
                  disabled={isConnecting}
                  className={`flex items-center space-x-3 px-10 py-5 rounded-3xl font-black text-lg transition-all active:scale-95 shadow-xl ${
                    isConnecting 
                      ? 'bg-neutral-100 text-neutral-400 cursor-not-allowed shadow-none' 
                      : 'bg-blue-600 text-white hover:bg-blue-700 shadow-blue-200'
                  }`}
                >
                  {isConnecting ? (
                    <>
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span>BAĞLANIYOR...</span>
                    </>
                  ) : (
                    <>
                      <Phone className="w-6 h-6" />
                      <span>CANLI SOHBETİ BAŞLAT</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
          </div>
        </div>

        {/* Footer info */}
        <div className="bg-neutral-50 p-6 border-t border-neutral-100 flex items-center justify-center space-x-2 text-xs text-neutral-400 font-bold uppercase tracking-widest shrink-0">
          <BrainCircuit className="w-4 h-4" />
          <span>Gemini 3.1 Flash Live API</span>
        </div>
      </div>
    </motion.div>
  );
};
