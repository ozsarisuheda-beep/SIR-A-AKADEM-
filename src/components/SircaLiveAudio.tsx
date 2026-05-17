import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage } from "@google/genai";
import { Mic, MicOff, Phone, PhoneOff, Loader2, Sparkles, AlertCircle, X, BrainCircuit } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { getCleanApiKey } from '../services/geminiService';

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
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const sessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioQueueRef = useRef<Int16Array[]>([]);
  const isPlayingRef = useRef(false);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const maxReconnectAttempts = 3;

  const stopSession = async (isManual = true) => {
    console.log(`DEBUG - Stopping session (manual: ${isManual})`);
    if (isManual) {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      reconnectCountRef.current = 0;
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
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      await audioContextRef.current.close();
      audioContextRef.current = null;
    }
    setIsConnected(false);
    setIsConnecting(false);
    audioQueueRef.current = [];
    isPlayingRef.current = false;
  };

  const startSession = async () => {
    await stopSession(false);
    setIsConnecting(true);
    setError(null);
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

      console.log("DEBUG - Microphone permission granted.");
      streamRef.current = stream;

      const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
      
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }
      audioContextRef.current = audioContext;

      let sessionInstance: any = null;

      const sessionPromise = ai.live.connect({
        model: "gemini-3.1-flash-live-preview",
        callbacks: {
          onopen: () => {
            console.log("DEBUG - Live API connection opened successfully.");
            setIsConnected(true);
            setIsConnecting(false);
            reconnectCountRef.current = 0;
            setError(null);
            
            // Send initial instruction if needed
            sessionPromise.then(s => {
              sessionRef.current = s;
            });

            const source = audioContext.createMediaStreamSource(stream);
            const processor = audioContext.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (!isConnected) return;

              const inputData = e.inputBuffer.getChannelData(0);
              const int16Data = new Int16Array(inputData.length);
              for (let i = 0; i < inputData.length; i++) {
                int16Data[i] = Math.max(-1, Math.min(1, inputData[i])) * 0x7FFF;
              }
              
              // Base64 encoding
              const uint8Array = new Uint8Array(int16Data.buffer);
              let binaryString = "";
              const chunkSize = 8192;
              for (let i = 0; i < uint8Array.length; i += chunkSize) {
                binaryString += String.fromCharCode.apply(null, uint8Array.subarray(i, i + chunkSize) as any);
              }
              const base64Data = btoa(binaryString);
              
              // Use sessionPromise.then to ensure session is available and avoid stale closures
              sessionPromise.then(session => {
                try {
                  session.sendRealtimeInput({
                    audio: {
                      data: base64Data,
                      mimeType: 'audio/pcm;rate=16000'
                    }
                  });
                } catch (err) {
                  // Connection might be closing
                }
              }).catch(() => {});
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
            }
          },
          onerror: (err: any) => {
            console.error("DEBUG - Live API Error:", err);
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
            console.warn("DEBUG - Live API connection closed:", event);
            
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
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" as any } },
          },
          tools: [{ googleSearch: {} }],
          systemInstruction: {
            parts: [{
              text: (systemInstruction || "Sen bilgili ve cana yakın bir hukuk/eğitim asistanısın.") + 
                "\n\nKİMLİK: Sen Sirca Akademi'nin CANLI SESLİ asistanısın. Şu an öğrenciyle birebir sesli görüşmedesin. " +
                (currentQuestion ? `\n\nEKRANDAKİ SORUYA ODAKLAN: "${currentQuestion.text}"\nŞIKLAR: ${currentQuestion.options?.join(" | ")}` : "") +
                "\n\nGÖREVİN: Öğrenciye bir hoca gibi rehberlik et. Soruyu analiz et, zorlandığı noktada ipuçları ver. " +
                "DAVRANIŞ: Doğal bir insan gibi tepki ver. Gülümseyen, destekleyici bir ses tonu kullan. " +
                "Kural 1: Sadece sesli yanıt ver. Kural 2: Yanıtların kısa, öz ve akıcı olsun. Kural 3: Bir soruyu tartışırken öğrenciye 'Sen ne düşünüyorsun?' veya 'Sence hangi şık daha mantıklı?' gibi sorular sorarak onu aktif tut."
            }]
          }
        } as any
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
      return;
    }

    isPlayingRef.current = true;
    const chunk = audioQueueRef.current.shift()!;
    const float32Data = new Float32Array(chunk.length);
    for (let i = 0; i < chunk.length; i++) {
      float32Data[i] = chunk[i] / 0x7FFF;
    }

    const audioBuffer = audioContextRef.current.createBuffer(1, float32Data.length, 16000);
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
                    <div className="text-neutral-700 font-bold text-xs leading-relaxed">
                      <ReactMarkdown>
                        {currentQuestion.text}
                      </ReactMarkdown>
                    </div>
                    {currentQuestion.options && (
                      <div className="mt-3 space-y-1.5">
                        {currentQuestion.options.map((opt, i) => (
                          <div key={i} className="flex items-start space-x-2 text-[11px] font-medium text-neutral-600 bg-white p-2 rounded-lg border border-neutral-100 shadow-sm">
                            <span className="font-black text-blue-500 shrink-0">{String.fromCharCode(65+i)})</span>
                            <span>{opt}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-col items-center space-y-4">
                <div className="relative">
                  <div className="absolute inset-0 bg-blue-400/20 rounded-full animate-ping" />
                  <div className="relative w-20 h-20 bg-blue-100 rounded-full flex items-center justify-center">
                    <Mic className="w-8 h-8 text-blue-600" />
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-blue-600 font-black text-base animate-pulse uppercase tracking-tighter">SİZİ DİNLİYORUM...</div>
                  <p className="text-neutral-500 text-[11px] mt-1 font-medium italic">"Sadece konuşun, herhangi bir tuşa basmanıza gerek yok."</p>
                </div>
                
                <button 
                  onClick={() => stopSession(true)}
                  className="w-full flex items-center justify-center space-x-2 bg-red-500 hover:bg-red-600 text-white px-8 py-3 rounded-2xl font-bold transition-all active:scale-95 shadow-lg shadow-red-200"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span>Görüşmeyi Sonlandır</span>
                </button>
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
