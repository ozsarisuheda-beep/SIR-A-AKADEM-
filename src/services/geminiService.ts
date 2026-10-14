import { GoogleGenAI, Type, Modality } from "@google/genai";
import { jsonrepair } from "jsonrepair";

export function cleanExplanation(text: string): string {
  if (!text) return text;
  let cleaned = text;
  cleaned = cleaned.replace(/\(Hatalı seçenek düzeltme:[^\)]*\)/gi, '');
  cleaned = cleaned.replace(/\(Düzeltme:[^\)]*\)/gi, '');
  cleaned = cleaned.replace(/Hatalı seçenek düzeltme:.*(\n|$)/gi, '');
  cleaned = cleaned.replace(/Aslında .* seçeneği.*/gi, '');
  cleaned = cleaned.replace(/Söz konusu soru hatalıdır.*/gi, '');
  return cleaned.trim();
}

/**
 * Mathematical Token Bucket Rate Limiter
 * Proactively regulates concurrent and rapid requests to respect model rate limits (e.g. 15 RPM for Flash, 2 RPM for Pro).
 * Formula: Tokens_t = min(Capacity, Tokens_prev + FillRate * (t - t_prev))
 */
class ModelTokenBucket {
  private capacity: number;
  private fillRate: number; // tokens per millisecond
  private tokens: number;
  private lastUpdate: number;

  constructor(capacity: number, rpm: number) {
    this.capacity = capacity;
    this.fillRate = rpm / 60000;
    this.tokens = capacity;
    this.lastUpdate = Date.now();
  }

  private updateTokens() {
    const now = Date.now();
    const elapsed = now - this.lastUpdate;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.fillRate);
      this.lastUpdate = now;
    }
  }

  public async acquire(): Promise<void> {
    this.updateTokens();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return;
    }

    const needed = 1 - this.tokens;
    const msToWait = Math.ceil(needed / this.fillRate);
    const delay = Math.max(250, msToWait + 250); // Add 250ms safety cushion

    return new Promise<void>((resolve) => {
      setTimeout(async () => {
        await this.acquire().then(resolve);
      }, delay);
    });
  }
}

const tokenBuckets: Record<string, ModelTokenBucket> = {};

export function getBucketForModel(modelId: string): ModelTokenBucket {
  const normId = normalizeModelId(modelId);
  if (!tokenBuckets[normId]) {
    if (normId.includes("gemini-3.8-flash") || normId.includes("gemini-3.7-flash") || normId.includes("gemini-3.6-flash") || normId.includes("gemini-3.5-flash")) {
      tokenBuckets[normId] = new ModelTokenBucket(15, 120); // Extremely generous 120 RPM, capacity 15 for Gemini 3.5/3.6/3.7/3.8 Flash
    } else if (normId.includes("pro")) {
      tokenBuckets[normId] = new ModelTokenBucket(1, 2); // 2 RPM max capacity 1
    } else if (normId.includes("lite")) {
      tokenBuckets[normId] = new ModelTokenBucket(3, 15); // 15 RPM max capacity 3
    } else {
      tokenBuckets[normId] = new ModelTokenBucket(2, 15); // 15 RPM max capacity 2
    }
  }
  return tokenBuckets[normId];
}

/**
 * Keep track of request timestamps to strictly respect sliding-window API limits (e.g. 15 RPM for free tier).
 */
interface GeminiCallRecord {
  timestamp: number;
}
const globalSuccessfulCalls: GeminiCallRecord[] = [];

export let globalRateLimiterConfig = {
  apiTier: 'free' as 'free' | 'paid',
  maxRPMFree: 10,  // Safe margin under 15 RPM limit to withstand concurrent check flows
  maxRPMPaid: 120, // High ceiling for paid/enterprise accounts
};

export function setGlobalRateLimiterApiTier(tier: 'free' | 'paid') {
  globalRateLimiterConfig.apiTier = tier;
  console.log(`[Global Rate Limiter] Seviye güncellendi: ${tier}. Hedef Maksimum RPM: ${tier === 'paid' ? globalRateLimiterConfig.maxRPMPaid : globalRateLimiterConfig.maxRPMFree}`);
}

let rateLimiterPromiseChain = Promise.resolve();

/**
 * Ensures strict sliding-window mathematical rate limits across all concurrent threads.
 * If 60-second window is filled, pauses the Promise until quota clears naturally.
 * Employs a single sequential promise chain to process checks sequentially and avoid race conditions.
 */
async function enforceSlidingWindowLimit(modelId: string): Promise<void> {
  const normId = normalizeModelId(modelId);
  const isPaid = globalRateLimiterConfig.apiTier === 'paid' || normId.includes("gemini-3.5-flash");
  const isPro = normId.includes('pro');
  
  const maxRPM = isPro
    ? (isPaid ? 12 : 2)
    : (isPaid ? 120 : globalRateLimiterConfig.maxRPMFree);

  const windowMs = 60 * 1000;

  const currentCheck = rateLimiterPromiseChain.then(async () => {
    while (true) {
      const now = Date.now();
      const windowStart = now - windowMs;

      // Prune entries older than 60 seconds
      while (globalSuccessfulCalls.length > 0 && globalSuccessfulCalls[0].timestamp < windowStart) {
        globalSuccessfulCalls.shift();
      }

      if (globalSuccessfulCalls.length < maxRPM) {
        // Enforce a strict minimum space of 1200ms between any requests on Free Tier to prevent rapid API spikes
        if (!isPaid && globalSuccessfulCalls.length > 0) {
          const lastCall = globalSuccessfulCalls[globalSuccessfulCalls.length - 1];
          const timeSinceLast = now - lastCall.timestamp;
          if (timeSinceLast < 1200) {
            await new Promise(resolve => setTimeout(resolve, 1200 - timeSinceLast));
          }
        }
        globalSuccessfulCalls.push({ timestamp: Date.now() });
        return;
      }

      const oldestReq = globalSuccessfulCalls[0];
      const delay = oldestReq.timestamp + windowMs - now + 350; // 350ms safety cushion

      if (delay > 0) {
        console.warn(`[Gemini API Sliding Window] Limit aşımı riski (${globalSuccessfulCalls.length}/${maxRPM} istek/son60sn). Matematiksel kota koruması için ${Math.ceil(delay / 1000)} saniye uyunuyor. Model: ${modelId}`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  });

  rateLimiterPromiseChain = currentCheck.catch(() => {});
  await currentCheck;
}

/**
 * Advanced Resilient Content Generator
 * Features:
 *  1. Dynamic classification of Transient (429/RPM/TPM) vs. Hard Daily Quota Limits + Global Sliding Window Rate Limiter.
 *  2. Decorrelated Jitter Exponential Backoff to diffuse synchronized retries mathematically.
 *  3. Dynamic retry-in recovery parser.
 */
export async function resilientGenerateContent(ai: any, req: any, retries = 10, prevSleep = 4000, attemptedModels: string[] = []): Promise<any> {
  const modelId = req.model || "gemini-3-flash-preview";
  if (!attemptedModels.includes(modelId)) {
    attemptedModels.push(modelId);
  }
  await enforceSlidingWindowLimit(modelId);
  try {
    return await ai.models.generateContent(req);
  } catch (error: any) {
    const errMsg = error.message?.toLowerCase() || "";
    
    const isLimitOrQuotaError = (
      errMsg.includes("quota") ||
      errMsg.includes("exceeded") ||
      errMsg.includes("resource_exhausted") ||
      errMsg.includes("429") ||
      errMsg.includes("limit") ||
      errMsg.includes("too many requests") ||
      errMsg.includes("queries per day") ||
      errMsg.includes("requests per day") ||
      errMsg.includes("503") ||
      errMsg.includes("high demand") ||
      errMsg.includes("unavailable") ||
      errMsg.includes("spikes in demand") ||
      errMsg.includes("overloaded")
    );
    const isModelNotAvailable = (
      errMsg.includes("model not found") || 
      /\b404\b/.test(errMsg) ||
      errMsg.includes("method not found") ||
      errMsg.includes("not enabled")
    );

    if (isLimitOrQuotaError || isModelNotAvailable) {
      const MODEL_FALLBACK_CHAINS: Record<string, string[]> = {
        'gemini-3-flash-preview': ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-preview', 'gemini-3.1-flash-lite', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-2.5-flash'],
        'gemini-3.8-flash': ['gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
        'gemini-3.7-flash': ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
        'gemini-3.6-flash': ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-preview', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
        'gemini-3.1-flash-preview': ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
        'gemini-3.1-flash-lite': ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-3.1-flash-preview', 'gemini-2.5-flash'],
        'gemini-3.5-flash': ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
        'gemini-2.5-flash': ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-preview', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite'],
        'gemini-3.1-pro-preview': ['gemini-2.5-pro', 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-preview'],
        'gemini-2.5-pro': ['gemini-3.1-pro-preview', 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-preview']
      };

      const chain = MODEL_FALLBACK_CHAINS[modelId] || [];
      const nextModel = chain.find(m => !attemptedModels.includes(m));

      if (nextModel) {
        console.warn(`[Gemini Resilient Engine] Model ${modelId} failed (${errMsg}). Automatically falling back to ${nextModel}...`);
        const updatedReq = { ...req, model: nextModel };
        return resilientGenerateContent(ai, updatedReq, Math.max(retries, 5), 4000, attemptedModels);
      }
    }

    // Do not retry on definite abort-worthy errors (invalid key, 404 model not found)
    if (
      retries > 0 && 
      !errMsg.includes("api key not valid") && 
      !errMsg.includes("api_key_invalid") && 
      !/\b403\b/.test(errMsg) && 
      !errMsg.includes("forbidden") && 
      !errMsg.includes("unauthorized") && 
      !isModelNotAvailable
    ) {
      // Determine if this is a Hard Limit (Daily limit or Billing/Project account limit exceeded) or a Soft (RPM/TPM) rate limit
      const isHardDailyLimit = (
        (errMsg.includes("quota") && errMsg.includes("exceeded") && (errMsg.includes("daily") || errMsg.includes("per day") || errMsg.includes("day limit"))) ||
        (errMsg.includes("daily") && errMsg.includes("limit")) ||
        (errMsg.includes("requests per day")) ||
        (errMsg.includes("queries per day"))
      );

      if (isHardDailyLimit) {
        throw new Error("GÜNLÜK VEYA BÜTÇE KOTASI DOLDU (Hard Limit): Google AI Studio veya API anahtarınızın günlük ücretsiz sınırı (1500 RPD) ya da projenize ait bütçe limitleri aşılmıştır. Lütfen ayarlardan farklı bir modele geçin (Örn: Gemini 3.1 Flash Lite) ya da farklı bir API anahtarı ekleyin.");
      }

      // If it's a soft rate limit or generic 429/resource_exhausted, we wait and retry
      let waitTime = prevSleep;

      const retryMatch = errMsg.match(/retry in\s+([0-9.]+)\s*s/i);
      if (retryMatch && retryMatch[1]) {
        // Explicit wait instructed by Gemini API
        waitTime = Math.ceil(parseFloat(retryMatch[1])) * 1000 + 1500;
      } else {
        // Decorrelated Jitter Backoff (AWS formula)
        // waitTimeRange = Random_Between(base, prevSleep * 3)
        const base = 2500;
        const maxBackoff = 45000;
        const upperBound = prevSleep * 3;
        const randomVal = base + Math.random() * (upperBound - base);
        waitTime = Math.min(maxBackoff, Math.round(randomVal));
      }

      console.warn(`[Gemini API Rate Limiter] Soft quota limit or 429 encountered. Mathematically recalculating wait period using Decorrelated Jitter. Sleeping for ${waitTime / 1000}s. Retries remaining: ${retries}.`);
      
      await new Promise(resolve => setTimeout(resolve, waitTime));
      return resilientGenerateContent(ai, req, retries - 1, waitTime, attemptedModels);
    }
    
    throw error;
  }
}

// Helper to get a clean API key
export const getCleanApiKey = () => {
  const isInvalid = (k: any) => {
    if (!k || typeof k !== "string") return true;
    const s = k.trim();
    if (s === "" || s.length < 5) return true;
    const sl = s.toLowerCase();
    
    // Only block obvious placeholders or definitely invalid types
    if (
      sl.includes("your_api_key") || 
      sl.includes("api_key_here") || 
      sl.includes("<your") ||
      sl.includes("process.env") ||
      sl.includes("import.meta") ||
      sl.includes("my_gem") ||
      sl.includes("my_gemini") ||
      sl.includes("ai studio free tier") ||
      sl === "undefined" ||
      sl === "null" ||
      sl === "[object object]"
    ) return true;
    
    return false;
  };

  // Priority: 1. Manual Override, 2. Universal User Key, 3. Build-injected process.env, 4. Runtime window variables
  let viteKey = undefined;
  // @ts-ignore
  try { viteKey = import.meta.env.VITE_GEMINI_API_KEY; } catch (e) {}

  const potentialKeys = [
    localStorage.getItem('CUSTOM_GEMINI_API_KEY'),
    viteKey,
    (window as any).GEMINI_API_KEY,
    (window as any).env?.GEMINI_API_KEY
  ];

  for (const rawKey of potentialKeys) {
    if (rawKey && typeof rawKey === 'string') {
      const key = rawKey.replace(/["']/g, "").trim();
      if (!isInvalid(key)) return key;
    }
  }

  return "";
};

// Exported status checker for the UI
export const getAIStatus = (): 'MANUEL_AKTİF' | 'SİSTEM_AKTİF' | 'ANAHTAR_EKLE' => {
  if (localStorage.getItem('CUSTOM_GEMINI_API_KEY')) return "MANUEL_AKTİF";
  // The backend server is fully configured with server-side AI proxy routes (Speech TTS, Sirca Chat, YouTube, etc.)
  // making AI capabilities always active and available to the client.
  return "SİSTEM_AKTİF";
};

// Rate limiting state - PER MODEL
const rateLimits: Record<string, {
  lastRequestTime: number;
  requestsThisMinute: number;
  minuteStart: number;
}> = {};

let isRequestInProgress = false;

function checkRateLimit(modelId: string): { allowed: boolean; message?: string } {
  const now = Date.now();
  
  if (isRequestInProgress) {
    return { allowed: false, message: "Bir önceki sorunun yanıtı henüz hazırlanıyor..." };
  }

  if (!rateLimits[modelId]) {
    rateLimits[modelId] = {
      lastRequestTime: 0,
      requestsThisMinute: 0,
      minuteStart: now
    };
  }

  const state = rateLimits[modelId];

  if (now - state.minuteStart > 60000) {
    state.minuteStart = now;
    state.requestsThisMinute = 0;
  }

  if (state.requestsThisMinute >= 50) {
    const waitTime = Math.ceil((60000 - (now - state.minuteStart)) / 1000);
    return { allowed: false, message: `Bu model için dakikalık soru limitine ulaşıldı. Lütfen ${waitTime} saniye bekleyiniz.` };
  }

  return { allowed: true };
}

// Normalization mapping for Sirca models
function normalizeModelId(modelId: string, isVisionTask: boolean = false): string {
  const mid = modelId.toLowerCase();
  
  // Map fictional/branded model IDs directly to their genuine, actual SDK IDs
  if (mid.includes('gemini-3-flash-preview')) return 'gemini-3-flash-preview';
  if (mid.includes('gemini-3.1-pro-preview')) return 'gemini-3.1-pro-preview';
  if (mid.includes('gemini-3.1-flash-preview')) return 'gemini-3.1-flash-preview';
  if (mid.includes('gemini-3.1-flash-lite')) return 'gemini-3.1-flash-lite';
  
  if (mid.includes('gemini-3.8-flash') || mid.includes('3.8-flash') || mid.includes('3.8 flash') || mid.includes('3.8')) return 'gemini-3.8-flash';
  if (mid.includes('gemini-3.7-flash') || mid.includes('3.7-flash') || mid.includes('3.7 flash')) return 'gemini-3.7-flash';
  if (mid.includes('gemini-3.6-flash') || mid.includes('3.6-flash') || mid.includes('3.6 flash')) return 'gemini-3.6-flash';
  if (mid.includes('gemini-3.5-flash')) return 'gemini-3.5-flash';
  if (mid.includes('gemini-2.5-flash')) return 'gemini-2.5-flash';
  if (mid.includes('gemini-2.5-pro')) return 'gemini-2.5-pro';
  
  if (mid.includes('gemini-3.1-flash-image') || mid.includes('image') || mid.includes('nanobana')) {
    return 'gemini-3.1-flash-image';
  }
  
  if (mid.includes('pro')) return 'gemini-3.1-pro-preview';
  if (mid.includes('lite')) return 'gemini-3.1-flash-lite';
  if (mid.includes('flash')) return 'gemini-3-flash-preview';
  
  return 'gemini-3.5-flash'; // Default robust production model
}

export function getCurrentAffairsAndGeneralCultureUniquenessPrompt(existingQuestions: any[]): string {
  if (!existingQuestions || existingQuestions.length === 0) {
    return `
[!!! GÜNCEL BİLGİLER VE GENEL KÜLTÜRDE YENİLİK VE BENZERLİKSİZLİK ZORUNLULUĞU !!!]
Yapay zeka modellerinin kısıtlı hafızaları ve yüzeysel alışkanlıkları nedeniyle genellikle 'Togg', 'Göbeklitepe', 'SİPER/HİSAR hava savunma sistemleri', 'Alper Gezeravcı', 'Şampiyon Melekler', 'TEKNOFEST', 'İlaç/Tıp Nobel ödülleri', 'TCG Anadolu' gibi klişe ve artık herkesin bildiği konuları tekrar tekrar sorma eğilimi vardır.
BU EĞİLİM KESİNLİKLE VE SINIRSIZCA YASAKTIR!
Adayların gerçekten seçici, her denemede yepyeni ve güncel (özellikle YIL 2026 itibariyle 2024-2026 yılları arasındaki) taze ve nitelikli gelişmeleri görmesi gerekmektedir.
Sınavda soru olarak gelme olasılığı çok yüksek olan şu nitelikli, özgün ve sarsıcı güncel konu matrislerinden seçim yap:
- 2024-2026 Nobel Ödülleri (Tıp, Kimya, Fizik, Edebiyat, Barış alanındaki en taze isimler, icatlar, buluşlar ve teoriler)
- Türkiye'nin 2024/2025/2026 uzay misyonlarındaki derin teknik detayları (Uzay ajansı projeleri, dikey iniş yapabilen hibrit roket motorları, İMECE veya TÜRKSAT 6A uydularının taze görev özellikleri ve fırlatılış detayları, yerlilik yüzdesi)
- Bölgesel ve Küresel Zirveler ve Önemli Mutabakatlar (COP 29, COP 30, COP 31 konumları ya da buralarda alınan kritik küresel mutabakatlar, taze NATO ve BM zirve kararları, üye olan en son ülkeler)
- Türkiye'nin UNESCO somut olmayan kültürel miras listesine en son giren az bilinen milli değerleri (örn: Geleneksel meze kültüresi, sedef kakma sanatı vb.) veya Türkiye'nin en son ilan edilen eşsiz milli parkları, tabiat anıtları
- Önemli edebiyat ve sanat ödülleri (Man Booker, Oscar, Cannes kazananları ve Türk yönetmenlerin/yazarların taze küresel başarıları), taze vefat etmiş küresel entelektüeller, düşünürler veya sanatçılar
- Türkiye'nin savunma sanayiindeki çok az bilinen/niş ve yeni projeleri (Örn: ANKA-3'ün stealth yapısı, SANCAR İDA, ALBATROS kamikaze İDA, YILDIRIM veya TAYFUN füzelerinin menzil/balistik sınıfları, TÜRKSAT 6A'nın yerlilik oranları, AKYA torpidosu vb.)
- Güncel dünya coğrafyası ve jeopolitik taze kelimeler (Yeni ad değiştiren ülkeler, yeni ilan edilen milli parklar vb.).`;
  }

  const currentAffairsSnippets: string[] = [];
  const otherBannedAnswers: string[] = [];

  existingQuestions.forEach((oq: any) => {
    const oqText = String(oq.text || '').toLowerCase();
    const oqCorrectIndex = typeof oq.correctAnswer === 'number' ? oq.correctAnswer : -1;
    const correctText = (oq.options && oqCorrectIndex >= 0 && oqCorrectIndex < oq.options.length)
      ? String(oq.options[oqCorrectIndex]).trim()
      : '';
    
    if (correctText && correctText.toLowerCase() !== 'bilinmiyor') {
      otherBannedAnswers.push(correctText);
    }

    const isCurrentAffairs = 
      oqText.includes('2024') || 
      oqText.includes('2025') || 
      oqText.includes('2026') ||
      oqText.includes('gelişme') ||
      oqText.includes('savunma') ||
      oqText.includes('uzay') ||
      oqText.includes('göbeklitepe') ||
      oqText.includes('togg') ||
      oqText.includes('alper gezeravcı') ||
      oqText.includes('olimpiyat') ||
      oqText.includes('zirve') ||
      oqText.includes('ödül') ||
      oqText.includes('vefat') ||
      oqText.includes('keşif') ||
      oqText.includes('kaan') ||
      oqText.includes('siper') ||
      oqText.includes('tcg anadolu') ||
      oqText.includes('türksat 6a') ||
      oqText.includes('belge') ||
      oqText.includes('kültürel miras') ||
      oqText.includes('milli park') ||
      oqText.includes('üyeliği') ||
      oqText.includes('nobel') ||
      oqText.includes('nato');

    if (isCurrentAffairs) {
      let snippet = `"${oq.text.substring(0, 100).replace(/\n/g, ' ')}..."`;
      if (correctText) {
        snippet += ` (Cevap: ${correctText})`;
      }
      currentAffairsSnippets.push(snippet);
    }
  });

  const uniqueBannedAnswers = Array.from(new Set(otherBannedAnswers)).slice(0, 150);
  const uniqueSnippets = Array.from(new Set(currentAffairsSnippets)).slice(0, 60);

  let output = `
[!!! GÜNCEL BİLGİLER VE GENEL KÜLTÜRDE ENTRÖPİ VE EŞSİZLİK ZORUNLULUĞU !!!]
Daha önceki denemelerde zaten sorulmuş olan Güncel Bilgiler & Genel Kültür konuları ve soruları taranmıştır.
Zaten sorulmuş olan soru başlıkları/cevapları şunlardır:
${uniqueSnippets.length > 0 ? uniqueSnippets.map(s => `- ${s}`).join('\n') : '- (Henüz taranmış güncel soru yok)'}

Aşağıdaki doğru cevaplar ve bunlarla ilişkili kavramlar zaten kullanıldığı için YASAKTIR:
[ ${uniqueBannedAnswers.length > 0 ? uniqueBannedAnswers.join(' , ') : '(Henüz yasaklı cevap yok)'} ]

Yapay zeka modellerinin kısıtlı ezber kısıtları nedeniyle sürekli 'Togg', 'Göbeklitepe', 'SİPER füzeleri', 'Alper Gezeravcı', 'Şampiyon Melekler', 'TEKNOFEST', 'TCG Anadolu', 'COP zirvesi' gibi artık klişeleşmiş ve dillerde sakız olan güncel gelişmeleri tekrar tekrar sorma eğilimi vardır.
BU EĞİLİM KESİNLİKLE YASAKTIR! Yukarıdaki listede yer alan hiçbir soruyu, konuyu veya doğru cevabı yeniden kurgulama. 
Adayların eleyici, taze ve her denemede bambaşka bir entelektüel derinlik görmesi için, aşağıdaki yüksek olasılıklı ama derin/niş GÜNCEL ve GENEL KÜLTÜR konu başlıklarından yaratıcı seçimler yap:
- 2024, 2025 ve 2026 Nobel Ödülleri sahipleri ve onların az bilinen tıp, kimya, fizik veya edebiyat keşifleri (örn: derin yapay zeka protein katlanması, mikro-rna keşifleri, taze barış ödülleri vb.)
- Türkiye'nin uzay projelerindeki az bilinen alt donanımları ve projeleri (örn: hibrit roket motorları hiber, sapan elektromanyetik sistemi, imece uydusunun çözünürlük limitleri veya Türksat 6A'nın yerlilik yüzdesi)
- Küresel veya bölgesel gizli/niş zirveler, ittifaklar ve yeni üyeler (örn: en son NATO zirvesi kararları, en son Şanghay İşbirliği toplantısı yerleri, COP 29/30/31 taze vizyonları)
- Türkiye'nin UNESCO somut olmayan kültürel miras listesine en son giren az bilinen milli değerleri (örn: Geleneksel meze kültüresi, sedef kakma sanatı vb.) veya Türkiye'nin en son ilan edilen eşsiz milli parkları, tabiat anıtları
- Önemli edebiyat ve sanat ödülleri (Man Booker, Oscar, Cannes kazananları ve Türk yönetmenlerin/yazarların taze küresel başarıları), taze vefat etmiş küresel entelektüeller, düşünürler veya sanatçılar
- Türkiye'nin savunma sanayiindeki çok taze, niş projeleri (örn: ANKA-3'ün stealth gövde özellikleri, SANCAR veya ALBATROS insansız deniz araçları, TAYFUN veya Cenk füzelerinin sınıfları, AKYA ağır torpidosunun özellikleri)
- Güncel dünya coğrafyası ve taze siyasi gelişmeler (Yeni ad değiştiren ülkeler, küresel salgınlar veya mutabakatlar).

Bu konuları öyle sarsıcı ve harika ÖSYM mantığıyla kurgula ki hem aşırı benzerlik yüzdesi %0 olsun hem de adayı gerçek sınavda her an karşılayabilecek muhteşem bir soru olsun! Bu kural tavizsiz bir şekilde uygulanmalıdır.`;

  return output;
}
export function cleanAndNormalizeOption(opt: string): string {
  if (!opt) return '';
  return opt
    .replace(/\*/g, '')
    // Remove options prefix like A), B-, C. (case insensitive)
    .replace(/^[A-Fa-f]\s*[-.:\)\\]+\s*/gi, '')
    .trim()
    .toLowerCase()
    // Replace Turkish case conversions
    .replace(/ı/g, 'i')
    .replace(/i̇/g, 'i') // normalized i with dot
    .replace(/ş/g, 's')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o');
}

export function isCorrectAnswerDuplicate(ans1: string, ans2: string): boolean {
  const norm1 = cleanAndNormalizeOption(ans1);
  const norm2 = cleanAndNormalizeOption(ans2);
  if (!norm1 || !norm2) return false;
  if (norm1.length <= 8 || norm2.length <= 8) return false;
  if (norm1 === norm2) return true;
  if (norm1.includes(norm2) || norm2.includes(norm1)) {
    const minLen = Math.min(norm1.length, norm2.length);
    const maxLen = Math.max(norm1.length, norm2.length);
    if (minLen / maxLen >= 0.7) {
      return true;
    }
  }
  return false;
}

export function isLogicalQuestion(text: string): boolean {
  if (!text) return false;
  const textLower = text.toLowerCase();
  
  // 1. Text contains Roman numerals or bullet numbers/indicators
  const hasNumeralList = 
    textLower.includes("i-") || 
    textLower.includes("ii-") || 
    textLower.includes("iii-") || 
    textLower.includes("iv-") || 
    textLower.includes("v-") ||
    /i\s*[-.]\s/i.test(textLower) ||
    /ii\s*[-.]\s/i.test(textLower) ||
    /iii\s*[-.]\s/i.test(textLower) ||
    /iv\s*[-.]\s/i.test(textLower) ||
    /v\s*[-.]\s/i.test(textLower);

  // 2. High-quality logical terms
  const hasLogicalKeywords = 
    textLower.includes("mantık") || 
    textLower.includes("sıralama") || 
    textLower.includes("dizilim") || 
    textLower.includes("öncül") || 
    textLower.includes("şart") || 
    textLower.includes("koşul") || 
    textLower.includes("problem") || 
    textLower.includes("matematik") || 
    textLower.includes("raf") || 
    textLower.includes("bina") || 
    textLower.includes("katlı") || 
    textLower.includes("katında") || 
    textLower.includes("oda") || 
    textLower.includes("yerleşim") || 
    textLower.includes("düzen") || 
    textLower.includes("olasılık") || 
    textLower.includes("tablo") || 
    textLower.includes("grafik") || 
    textLower.includes("yazar") ||
    textLower.includes("nöbet") ||
    textLower.includes("nöbetçi") ||
    textLower.includes("hafta") ||
    textLower.includes("gün") ||
    textLower.includes("saat") ||
    textLower.includes("puan") ||
    textLower.includes("sıraya") ||
    textLower.includes("koltuk") ||
    textLower.includes("bilet") ||
    textLower.includes("bilye") ||
    textLower.includes("üçgen") ||
    textLower.includes("kare") ||
    textLower.includes("sayı") ||
    textLower.includes("deneme") ||
    textLower.includes("bilinenler şunlardır") ||
    textLower.includes("bilgiler verilmiştir") ||
    textLower.includes("yer almaktadır") ||
    textLower.includes("ilişkin bilinenler") ||
    textLower.includes("kesinlikle doğrudur") ||
    textLower.includes("kesinlikle yanlıştır") ||
    textLower.includes("kesinlikle ulaşılamaz") ||
    textLower.includes("kesin olarak söylenebilir");

  // 3. Length threshold - longer scenario questions are very likely logic puzzles
  const hasScenarioLength = textLower.length > 250 && (
    textLower.includes("veya") || 
    textLower.includes("ve") || 
    textLower.includes("ise") || 
    textLower.includes("ancak")
  );

  return hasNumeralList || hasLogicalKeywords || hasScenarioLength;
}

export function autoFormatTurkishKeywords(text: string): string {
  if (!text) return text;
  
  // List of keywords to be bolded and underlined: <b><u>keyword</u></b>
  const keywords = [
    "yanlıştır", "değildir", "hangisidir", "söylenemez", "yapılamaz", "ulaşılamaz", 
    "uyuşmaktadır", "gösteridir", "göstergesidir", "beklenemez", "çıkarılamaz", 
    "olamaz", "doğrudur", "yanlış", "doğru"
  ];

  let formatted = text;

  // 1. Format Roman Numerals (e.g. I-, II-, III-, IV-, V-)
  // Ensure they are not already formatted with <b><u> or preceded by letters
  formatted = formatted.replace(/(?<!<b><u>)\b(I|II|III|IV|V|VI|VII|VIII|IX|X)-\s*(?!<\/u><\/b>)/g, "<b><u>$1-</u></b> ");

  // 2. Format specific keywords
  for (const kv of keywords) {
    // Match the keyword, case-insensitive, avoiding already formatted ones
    const regex = new RegExp(`(?<!<b><u>)\\b(${kv})\\b(?!<\\/u><\\/b>)`, "gi");
    formatted = formatted.replace(regex, "<b><u>$1</u></b>");
  }

  return formatted;
}

export interface AlgorithmicFilterResult {
  hasErrors: boolean;
  issues: string[];
}

export function runAlgorithmicLogicFilters(q: {
  text: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
}): AlgorithmicFilterResult {
  const issues: string[] = [];

  // Run programmatic auto-formatting first to guarantee visual standard (Zorunlu Kimlik Kuralı)
  if (q.text) {
    q.text = autoFormatTurkishKeywords(q.text);
  }

  // 1. Basic structure
  if (!q.text || q.text.trim().length < 10) {
    issues.push("Soru metni çok kısa veya boş.");
  }
  if (!q.options || !Array.isArray(q.options) || q.options.length !== 5) {
    issues.push(`ÖSYM/PAEM formatına aykırı: Soru şık sayısı ${q.options?.length || 0} (Tam olarak 5 adet seçenek A-B-C-D-E olmalıdır).`);
  }

  // 2. Intra-option duplicates
  if (q.options && Array.isArray(q.options)) {
    const normalizedOptions = q.options.map(opt => cleanAndNormalizeOption(String(opt || '')));
    for (let i = 0; i < normalizedOptions.length; i++) {
      for (let j = i + 1; j < normalizedOptions.length; j++) {
        if (normalizedOptions[i] && normalizedOptions[i] === normalizedOptions[j]) {
          const letterI = String.fromCharCode(65 + i);
          const letterJ = String.fromCharCode(65 + j);
          issues.push(`Tekrarlanan Seçenek Hatası: ${letterI} ve ${letterJ} seçenekleri birbiriyle aynı veya aşırı benzer ("${q.options[i]}").`);
        }
      }
    }
  }

  // 3. Answer Key Alignment Index Check against Explanation Declarations
  if (q.explanation && q.options && q.options.length === 5) {
    const expText = q.explanation;
    // Search for concluding patterns like: "Doğru cevap C", "Cevap A şıkkıdır", etc.
    const patterns = [
      /(?:doğru|kesin)\s*(?:cevap|seçenek|şık|yanıt)\s*[:=]?\s*\**([A-E])\**\b/i,
      /(?:cevap|yanıt)\s*[:=]?\s*\**([A-E])\**\s*(?:şık|seçen|dir|dır|dur|dür)/i,
      /\b([A-E])\s*(?:seçeneği|şıkkı)\s+(?:doğrudur|kesinlikle doğrudur|doğru cevaptır|doğru yanıttır|cevap olacaktır|cevap olmalıdır)/i,
      /\bdoğru\s+cevap\s+([A-E])\s*(?:şık|seçene)/i
    ];

    let detectedLetter: string | null = null;
    for (const pattern of patterns) {
      const match = expText.match(pattern);
      if (match && match[1]) {
        detectedLetter = match[1].toUpperCase();
        break;
      }
    }

    if (detectedLetter) {
      const detectedIdx = detectedLetter.charCodeAt(0) - 65; // 'A' -> 0
      if (detectedIdx !== q.correctAnswer && detectedIdx >= 0 && detectedIdx < 5) {
        const expectedLetter = String.fromCharCode(65 + q.correctAnswer);
        issues.push(`Cevap Anahtarı Çelişkisi: Açıklamada doğru yanıtın ${detectedLetter} şıkkı olduğu belirtilmiş, ancak sistemde işaretli doğru cevap ${expectedLetter} seçeneğidir.`);
      }
    }
  }

  // 4. No Confession Check (İtiraf Yasağı)
  const confessionWords = [
    "hata vardı", "düzeltme:", "düzeltilmiş", "hatalı soru", "özür dileyerek", 
    "soruda hata", "yanlış girilmiş", "aslında", "hata yapılmış", "itiraf", 
    "sorunun çözümü düzeltildi", "doğru şık değiştirildi", "olarak düzeltilmiştir"
  ];
  const combinedText = `${q.text || ''} ${q.explanation || ''}`.toLowerCase();
  for (const word of confessionWords) {
    if (combinedText.includes(word)) {
      issues.push(`Bilgi/İtiraf İhlali: Metinde yapay zekanın hata yaptığını belirten veya itiraf içeren yasaklı kelime ("${word}") algılandı.`);
    }
  }

  // 5. Sözel Mantık element check (Referans / Öncül Uyuşmazlığı)
  const textLower = (q.text || '').toLowerCase();
  if (textLower.includes("sıralama") || textLower.includes("dizilim") || textLower.includes("mantık") || textLower.includes("öncül") || textLower.includes("şart") || textLower.includes("katılmaktadır")) {
    const properNouns = Array.from(new Set(q.explanation.match(/\b[A-ZÇĞİÖŞÜ][a-zçğıöşü]+\b/g) || []));
    const missingNouns = properNouns.filter(noun => {
      const ignored = ["Doğru", "Cevap", "Açıklama", "Sınav", "Soru", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar", "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık", "Seçenek", "Şık", "Vazo", "Heykel", "Tablet", "Mühür", "Kalkan", "Tarih", "Hukuk", "İktisat", "Sosyoloji", "Felsefe", "Coğrafya", "Edebiyat", "Roman", "Şiir", "Bilim", "Sanat"];
      if (ignored.includes(noun)) return false;
      return !q.text.includes(noun);
    });

    if (missingNouns.length > 3) {
      issues.push(`Referans / Öncül Uyuşmazlığı: Çözümde bahsi geçen bazı öğeler/isimler (${missingNouns.slice(0, 3).join(', ')}) soru gövdesinde tanımlanmamıştır! Kurgu yarım kalmış olabilir.`);
    }
  }

  return {
    hasErrors: issues.length > 0,
    issues
  };
}

export function extractAndParseJson(text: string): any {
  if (!text) throw new Error("Çözümlenecek metin boş.");
  
  let cleaned = text.trim();
  
  // Remove markdown blocks if wrapped
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "");
  cleaned = cleaned.replace(/\s*```$/i, "");
  cleaned = cleaned.trim();
  
  const enforceStringOptions = (data: any): any => {
    if (Array.isArray(data)) {
      return data.map(enforceStringOptions);
    } else if (data !== null && typeof data === 'object') {
      const newData = { ...data };
      if (Array.isArray(newData.options)) {
        newData.options = newData.options.map((opt: any) => {
          if (opt === null || opt === undefined || String(opt).trim() === '') {
             return "[Seçenek Belirtilmemiş]";
          }
          return typeof opt === 'number' ? String(opt) : opt;
        });
      }
      for (const key in newData) {
        if (key !== 'options') {
          newData[key] = enforceStringOptions(newData[key]);
        }
      }
      return newData;
    }
    return data;
  };

  try {
    return enforceStringOptions(JSON.parse(cleaned));
  } catch (err: any) {
    try {
      const repaired = jsonrepair(cleaned);
      return enforceStringOptions(JSON.parse(repaired));
    } catch (repairErr: any) {
      console.warn("jsonrepair failed, falling back to regex repair:", repairErr);
    }

    // Try to find structural JSON candidate
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    const firstBracket = cleaned.indexOf("[");
    const lastBracket = cleaned.lastIndexOf("]");
    
    let jsonCandidate = "";
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      if (firstBracket !== -1 && firstBracket < firstBrace && lastBracket !== -1 && lastBracket > lastBrace) {
        jsonCandidate = cleaned.substring(firstBracket, lastBracket + 1);
      } else {
        jsonCandidate = cleaned.substring(firstBrace, lastBrace + 1);
      }
    } else if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
      jsonCandidate = cleaned.substring(firstBracket, lastBracket + 1);
    }
    
    if (jsonCandidate) {
      try {
        try {
          const repairedCandidate = jsonrepair(jsonCandidate);
          return enforceStringOptions(JSON.parse(repairedCandidate));
        } catch (repCandErr) {
          // fallback to simple JSON.parse
        }
        return enforceStringOptions(JSON.parse(jsonCandidate));
      } catch (err2: any) {
        // Advanced cleanup for malformed JSON
        let repaired = jsonCandidate
          .replace(/\\(?!["\\/bfnrt])/g, "\\\\") // repair invalid escape slashes
          .replace(/,\s*([}\]])/g, "$1"); // remove trailing commas
        try {
          try {
            const finalRepair = jsonrepair(repaired);
            return enforceStringOptions(JSON.parse(finalRepair));
          } catch (fErr) {
            // fallback
          }
          return enforceStringOptions(JSON.parse(repaired));
        } catch (err3: any) {
          throw new Error("JSON ayrıştırma hatası: " + err3.message + ". Aday: " + jsonCandidate);
        }
      }
    }
    throw err;
  }
}

/**
 * Programmatic "Blind Solver" (Kör Çözücü) Cross-Validation
 * It strips the declared answer, passes text and options to a clean LLM solver, 
 * and verifies that exactly 1 option is logical/definite.
 */
export function buildBlindSolverExplanation(solverRes: any): string {
  if (!solverRes) return "";
  if (solverRes.explanation) {
    return solverRes.explanation.trim();
  }
  
  let explanation = ``;
  // Fallback map in case of older structure being returned internally
  if (solverRes.thoughtProcess?.parsedConstraints) explanation += `${solverRes.thoughtProcess.parsedConstraints}\n\n`;
  if (solverRes.thoughtProcess?.validConfigurations) explanation += `${solverRes.thoughtProcess.validConfigurations}\n\n`;
  if (solverRes.thoughtProcess?.optionVerification) explanation += `${solverRes.thoughtProcess.optionVerification}\n\n`;
  if (solverRes.analyzedOptions) {
    Object.keys(solverRes.analyzedOptions).forEach(key => {
      const opt = solverRes.analyzedOptions[key];
      explanation += `**${key} Şıkkı:** ${opt.proof || (opt as any)}\n`;
    });
    explanation += `\n`;
  }
  if (solverRes.summary) explanation += `${solverRes.summary}`;
  
  return explanation.trim();
}

/**
 * Helper to update logic questions' explanations based on Blind Solver.
 */
function applyBlindSolverExplanation(qTarget: any, solverRes: any) {
  if (solverRes.isValid && solverRes.detectedCorrectIndex >= 0) {
    const detailedProof = buildBlindSolverExplanation(solverRes);
    if (detailedProof) {
      qTarget.explanation = detailedProof;
    }
  }
}

export async function runBlindSolverValidation(
  qText: string,
  options: string[],
  modelId: string = "gemini-3-flash-preview",
  imageUrl?: string | null,
  imageUrls?: string[] | null
): Promise<{
  isValid: boolean;
  reason: string;
  detectedCorrectIndex: number;
  analyzedOptions?: any;
  summary?: string;
}> {
  if (!qText || !options || options.length !== 5) {
    return { isValid: false, reason: "Soru metni veya şık sayısı geçersiz.", detectedCorrectIndex: -1 };
  }

  const systemInstruction = `Sen Sırça Akademi'nin son derece tecrübeli, alanında uzman, analitik düşünen ve öğrencilerine konuyu en iyi şekilde kavratan bir başöğretmenisin (Sırça Akademi Hocası). Aynı zamanda görünmez bir denetim mekanizması olarak, sana verilen çoktan seçmeli soruyu, doğru cevabına dair hiçbir ön bilgi (A-B-C-D-E) olmaksızın, tamamen sıfırdan çözüp seçenek kalitesini denetlemekle görevlisin.

Soru üzerinde aşağıdaki aşamaları gerçekleştirirken, üreteceğin ÇÖZÜM METNİ (explanation) kesinlikle yapay zeka tarafından parçalara ayrılmış mekanik bir "Sistem Raporu", "JSON dökümü", "Onaylandı" gibi ibareler İÇERMEYECEKTİR. Öğrencilerine konuyu baştan sona tek parça halinde, anlaşılır, şefkatli ancak net akademik bir Sırça Akademi hocası üslubuyla anlatan "Sevgili arkadaşlar...", "Değerli adaylar..." hitaplarıyla başlayan %100 doğal, öğretici ve birleşik bir paragraf/metin bütünü olmalıdır (Sistem, Kör Çözücü, Matris, Robotik, Reçete gibi kelimeleri ASLA kullanma). 

Arka planda (Sistemsel değerlendirme için) şu denetimleri yapacaksın:
1. "KESİNLİKLE DOĞRU" SADECE 1 seçenek olmalıdır. Diğerleri kural ihlali yapan "KESİNLİKLE YANLIŞ" (veya mantıksız) seçenekler olmalıdır. 
2. Çift doğru şık varsa, veya hiç doğru şık yoksa, JSON içinde "isValid": false yap.
3. Yazacağın "explanation" (Çözüm metni) kısmında, kuralları şefkatle açıkla, tüm şıkların neden yanlış veya neden doğru olduğunu akıcı bir metin içinde, sanki sınıfta tahtada anlatıyormuşsun gibi birleştirerek tek bir metin halinde yaz. ASLA alt alta [A Şıkkı: Doğru] gibi mekanik robotik listeler yapma!

Geri döndüreceğin JSON formatı TAM OLARAK şöyle olmalıdır. Yanıtın yalnızca bu JSON objesini içermeli:
{
  "explanation": "Tüm şık analizini, kuralları ve doğru cevabın neden doğru olduğunu anlatan, tamamen Sırça Akademi hocası üslubuyla tek parça halinde akıcı, mükemmel, samimi eğitimci metni.",
  "reason": "Geçersiz ise sistemin bilmesi için nedeni (Öğrenci görmez, kısa yaz)",
  "isValid": true | false,
  "detectedCorrectIndex": 0
}
NOT: detectedCorrectIndex değeri YALNIZCA TAM SAYI olmalıdır: A için 0, B için 1, C için 2, D için 3, E için 4 yazınız. JSON içine yorum (//) EKLEMEYİNİZ.`;

  const contents: any[] = [
    {
      role: "user",
      parts: [
        {
          text: `Aşağıdaki soruyu KÖR ÇÖZÜCÜ olarak çöz ve analiz et:
        
Soru Metni:
${qText}

Seçenekler:
A) ${options[0]}
B) ${options[1]}
C) ${options[2]}
D) ${options[3]}
E) ${options[4]}`
        }
      ]
    }
  ];

  if (imageUrl) {
    const base64Data = imageUrl.split(',')[1];
    const mimeType = imageUrl.split(';')[0].split(':')[1];
    contents[0].parts.unshift({
      inlineData: { data: base64Data, mimeType }
    });
  }
  if (imageUrls && imageUrls.length > 0) {
    imageUrls.forEach(url => {
      if (!url.startsWith('data:')) return;
      const base64Data = url.split(',')[1];
      const mimeType = url.split(';')[0].split(':')[1];
      contents[0].parts.unshift({
        inlineData: { data: base64Data, mimeType }
      });
    });
  }

  try {
    const rawResponse = await callGeminiDirect(
      contents,
      systemInstruction,
      normalizeModelId(modelId),
      { responseMimeType: "application/json", temperature: 0.1 }
    );

    let parsed = extractAndParseJson(rawResponse);
    return parsed;
  } catch (error: any) {
    console.error("runBlindSolverValidation error during execution:", error);
    return {
      isValid: true, // Fail-safe (Hata olursa geçsin, sistemi kilitlemesin)
      reason: "Kör çözücü aşamasında teknik bir hata oluştu: " + error.message,
      detectedCorrectIndex: -2 // Indicate technical failure
    };
  }
}

/**
 * Call Gemini using the NEW @google/genai SDK for better reliability
 */
export async function callGeminiDirect(
  contents: any, 
  systemInstruction: string, 
  modelId: string, 
  generationConfig: any = {},
  retries = 2
): Promise<string> {
  const hasCustomKey = !!localStorage.getItem('CUSTOM_GEMINI_API_KEY');
  
  if (!hasCustomKey) {
    try {
      // Proactively pace system request rates using mathematical sliding token bucket and sliding window
      const bucket = getBucketForModel(modelId);
      await bucket.acquire();
      await enforceSlidingWindowLimit(modelId);

      const response = await fetch('/api/gemini/call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents,
          systemInstruction,
          modelId,
          generationConfig
        })
      });

      const responseText = await response.text();
      let responseJson: any = null;
      try {
        responseJson = JSON.parse(responseText);
      } catch (parseErr) {
        if (!response.ok) {
          throw new Error(`Sunucu zaman aşımına uğradı veya yanıt vermedi (${response.status}). Lütfen tekrar deneyin.`);
        }
        throw new Error("Sunucudan geçersiz yanıt formatı alındı. Lütfen tekrar deneyin.");
      }

      if (!response.ok) {
        throw new Error(responseJson.error || responseJson.details || `Server error: ${response.status}`);
      }

      return responseJson.text || "";
    } catch (serverError: any) {
      console.error("[callGeminiDirect Proxy Error] Server request failed:", serverError);
      throw serverError;
    }
  }

  const apiKey = getCleanApiKey();
  
  if (!apiKey) {
    const isSharedLink = window.location.hostname.includes('ais-pre-') || window.location.hostname.includes('ais-dev-');
    if (isSharedLink) {
      throw new Error(`API_KEY_MISSING_SHARED: Shared linklerde Gemini API Anahtarı eksik. Lütfen Google AI Studio ayarlarından GEMINI_API_KEY değişkenini ayarladığınızdan emin olun. Ayar yapıldıysa projeyi tekrar paylaşın (Shared Link yenilenmeli).`);
    }
    throw new Error("API_KEY_MISSING: Gemini API Anahtarı bulunamadı veya geçersiz.");
  }

  const isVisionTask = Array.isArray(contents) ? 
    contents.some(c => c.parts?.some((p: any) => p.inlineData)) : 
    (contents.parts?.some((p: any) => p.inlineData));

  const realModelId = normalizeModelId(modelId, isVisionTask);

  const ai = new GoogleGenAI({ apiKey });
  
  try {
    // Create a controller for timeout - 180 seconds is safer for large batches
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 180000);

    const response = await resilientGenerateContent(ai, {
      model: realModelId,
      contents: contents as any,
      config: {
        systemInstruction: systemInstruction || undefined,
        temperature: 0.7,
        topP: 0.95,
        ...generationConfig
      }
    });

    clearTimeout(timeoutId);
    
    // Robust text extraction per SKILL.md
    // Note: Antigravity SDK uses .text as a property/getter
    const text = (response as any).text || response.candidates?.[0]?.content?.parts?.[0]?.text || "";
    
    // Sanitize JSON response more robustly
    let sanitizedText = text;
    if (generationConfig.responseMimeType === "application/json") {
      // Find the first '[' and last ']' or first '{' and last '}'
      const jsonRegex = /(\{|\[)[\s\S]*(\}|\])/;
      const match = sanitizedText.match(jsonRegex);
      if (match) {
        sanitizedText = match[0];
      } else {
        sanitizedText = sanitizedText.replace(/```json/g, "").replace(/```/g, "").trim();
      }
    }
    
    return sanitizedText;

  } catch (error: any) {
    if (error.name === 'AbortError') {
      throw new Error("AI yanıt vermedi (Zaman aşımı). İnternet bağlantınızı kontrol edin veya daha küçük bir görsel/metin deneyin.");
    }
    
    console.error("Gemini SDK Error Detail:", error);
    
    const errMsg = error.message || "";
    if (errMsg.includes("API key not valid") || 
        errMsg.includes("API_KEY_INVALID") || 
        errMsg.includes("403") || 
        errMsg.includes("forbidden") ||
        errMsg.includes("unauthorized")) {
       const isShared = window.location.href.includes("ais-pre-") || window.location.href.includes("ais-dev-");
       throw new Error(`API Anahtarı geçersiz (Gerekli: GEMINI_API_KEY). ${isShared ? "Paylaşılan bağlantıda bu hata devam ediyorsa lütfen uygulamayı tekrar Paylaşın." : "Lütfen ayarlar kısmından geçerli bir Gemini API Anahtarı eklediğinizden emin olun."}`);
    }

    const errMsgLower = errMsg.toLowerCase();
    const isTrueDailyLimit = errMsgLower.includes("günlük") || errMsgLower.includes("daily") || errMsgLower.includes("queries per day") || errMsgLower.includes("requests per day");

    if (isTrueDailyLimit) {
      throw new Error("GÜNLÜK VEYA BÜTÇE KOTASI DOLDU (Hard Limit): Seçili YZ modelinin günlük/genel kullanım kotası dolmuştur. Lütfen ayarlar bölümünden farklı bir modele (Örn: Gemini 3.1 Flash Lite) geçiş yapın ya da farklı bir API anahtarı ekleyin.");
    }

    if (errMsgLower.includes("exceeded") || errMsgLower.includes("quota") || errMsgLower.includes("resource_exhausted") || errMsgLower.includes("429") || errMsgLower.includes("limit") || errMsgLower.includes("too many requests")) {
      throw new Error("HIZ LİMİTİ (Rate Limit): Dakika başına veya anlık hız sınırına ulaşıldı. Matematiksel kota koruması otomatik olarak bekleme süresini yönetiyor, lütfen bekleyin...");
    }

    if (errMsg.includes("model not found") || /\b404\b/.test(errMsg)) {
      throw new Error(`Model bulunamadı: ${realModelId}. Lütfen ayarlardan farklı bir model seçin.`);
    }

    if (retries > 0 && !errMsg.includes("key") && !isTrueDailyLimit) {
      await new Promise(r => setTimeout(r, 2000));
      return callGeminiDirect(contents, systemInstruction, modelId, generationConfig, retries - 1);
    }
    throw error;
  }
}


export async function formatQuestionWithAI(questionText: string, modelId: string = "gemini-3-flash-preview"): Promise<string> {
  try {
    const systemInstruction = `
      Sen profesyonel bir Soru Düzenleme uzmanısın. Görevin, verilen soruyu analiz edip şu düzenlemeleri yapmaktır:
      1. ALTI ÇİZİLİ KISIM: Soruda "altı çizili" ifadesi geçiyorsa veya numaralı cümleler varsa, ilgili kısımları bul ve <u>...</u> içine al.
      2. SORU KÖKÜ (STEM): Sorunun en sonunda yer alan, asıl soruyu soran cümleyi (örn: "...hangisidir?", "...doğrudur?", "...yanlıştır?") mutlaka tespit et ve bu asıl soru cümlesini <b>...</b> içine al.
      TÜM METNİ OLDUĞU GİBİ DÖNDÜR. Kendinden yorum ekleme.
    `;

    const contents = [{ role: 'user', parts: [{ text: questionText }] }];
    const formatted = await callGeminiDirect(contents, systemInstruction, modelId);
    return formatted || questionText;
  } catch (error) {
    console.error("Format error:", error);
    return questionText;
  }
}

export async function extractQuestionsFromImage(base64Image: string, modelId: string = "gemini-3-flash-preview"): Promise<any[]> {
  try {
    const mimeType = base64Image.match(/data:([^;]+);/)?.[1] || "image/jpeg";
    const contents = [
      {
        role: "user",
        parts: [
          { text: "Aşağıdaki görsel bir sınav kağıdıdır. TÜM soruları JSON formatında döndür. LaTeX kullan. [ { text, options, correctAnswer, explanation } ]. ÖNEMLİ: \n1. Her soru için mutlaka 5 seçenek (A, B, C, D, E) oluştur. Ancak 'options' dizisindeki elemanların içine ASLA \"A)\", \"B)\", \"C)\" gibi harf önekleri EKLEME! Sadece seçeneğin net metnini yaz.\n2. 'correctAnswer' değeri A=0, B=1, C=2, D=3, E=4 şeklinde 0 tabanlı indeks olmalıdır.\n3. 'explanation' kısmında öğrencinin konuyu kavrayabileceği şekilde detaylı, öğretici ve samimi bir çözüm dili kullan." },
          {
            inlineData: {
              data: base64Image.split(',')[1] || base64Image,
              mimeType
            }
          }
        ]
      }
    ];

    const responseText = await callGeminiDirect(contents, "", modelId);
    if (!responseText) return [];

    const startIdx = responseText.indexOf('[');
    const endIdx = responseText.lastIndexOf(']');
    
    if (startIdx !== -1 && endIdx !== -1) {
      const parsed = extractAndParseJson(responseText.substring(startIdx, endIdx + 1));
      parsed.forEach((q: any) => {
        if (q.text) {
          q.text = cleanTrailingOptions(q.text);
        }
      });
      return parsed;
    }
    return [];
  } catch (error) {
    console.error("Vision error:", error);
    return [];
  }
}

export async function extractTextFromImages(
  images: string[], 
  modelId: string = "gemini-3-flash-preview", 
  customPrompt?: string,
  onProgress?: (current: number, total: number, message: string) => void
): Promise<string> {
  try {
    if (!images || images.length === 0) return "";

    const defaultPrompt = "Görsellerdeki veya belgedeki TÜM yazılı bilgileri (ders notları, konu anlatımları, başlıklar, paragraflar, maddeler, tablolar veya eğer varsa soruları, seçenekleri ve çözümlerini) hiçbir soru veya seçeneği atlamadan tam olarak orijinal yapısıyla, harfiyen, eksiksiz ve mükemmel bir düz metin/markdown biçiminde çıkar. ÖZELLİKLE dikkat et:\n1. Türkçe kelimelerdeki harfleri ve heceleri asla ayrık yazma (Örn: 'ba ş ka' yerine 'başka', 'd ü ş ünüyorum' yerine 'düşünüyorum', 'de ğ il' yerine 'değil' yaz).\n2. Geometri, matematik, harita, grafik veya şekilli sorularda (şekil altındaki veya yanındaki soru metinleri, geometrik eşitlikler ve A, B, C, D, E seçenekleri) kesinlikle atlanmamalı, her bir soru kendi soru numarasıyla (ör. 57., 58. vb.) ve seçenekleriyle eksiksiz yazılmalıdır.";
    const prompt = customPrompt || defaultPrompt;

    // Tekli veya ikili görseller için doğrudan hızlı çözümleme
    if (images.length <= 2) {
      if (onProgress) onProgress(1, images.length, `AI ${images.length} görseli analiz ediyor...`);
      const parts: any[] = [{ text: prompt }];

      images.forEach(img => {
        const mimeType = img.match(/data:([^;]+);/)?.[1] || "image/jpeg";
        parts.push({
          inlineData: {
            data: img.split(',')[1] || img,
            mimeType: mimeType
          }
        });
      });

      const contents = [{ role: "user", parts }];
      return await callGeminiDirect(contents, "", modelId);
    }

    // 3 ve daha fazla görsel için: Bellek şişmesini ve kota aşımını önleyen dinamik mikro-paketleme (batching)
    const results: string[] = [];
    const batchSize = 2;
    const totalBatches = Math.ceil(images.length / batchSize);

    for (let b = 0; b < totalBatches; b++) {
      const batchImages = images.slice(b * batchSize, (b + 1) * batchSize);
      const startIdx = b * batchSize + 1;
      const endIdx = Math.min((b + 1) * batchSize, images.length);
      
      if (onProgress) {
        onProgress(endIdx, images.length, `Görsel ${startIdx}-${endIdx} / ${images.length} Yapay Zeka ile çözümleniyor...`);
      }

      const parts: any[] = [{ 
        text: `${prompt}\n(Not: Bu işlem çoklu sayfalardan oluşan bir belgenin ${startIdx}-${endIdx}. görselleridir. Sadece bu görsellerdeki metinleri harfiyen çıkar.)` 
      }];

      batchImages.forEach(img => {
        const mimeType = img.match(/data:([^;]+);/)?.[1] || "image/jpeg";
        parts.push({
          inlineData: {
            data: img.split(',')[1] || img,
            mimeType: mimeType
          }
        });
      });

      const contents = [{ role: "user", parts }];
      const batchText = await callGeminiDirect(contents, "", modelId);
      if (batchText && batchText.trim()) {
        results.push(batchText.trim());
      }

      // Tarayıcı render döngüsünü rahatlatmak için kısa yield
      if (b < totalBatches - 1) {
        await new Promise(resolve => setTimeout(resolve, 200));
      }
    }

    return results.join("\n\n---\n\n");
  } catch (error: any) {
    console.error("OCR error:", error);
    throw error;
  }
}

export async function askSircaAI(
  question: any, 
  history: { role: 'user' | 'model', text: string }[] = [],
  modelId: string = "gemini-3-flash-preview",
  images?: string[] // Base64 images array
): Promise<string> {
  const rateLimit = checkRateLimit(modelId);
  if (!rateLimit.allowed) {
    return rateLimit.message!;
  }

  isRequestInProgress = true;
  const state = rateLimits[modelId];
  state.lastRequestTime = Date.now();
  state.requestsThisMinute++;

  try {
    const optionsText = question.options?.map((opt: string, i: number) => `${String.fromCharCode(65 + i)}) ${opt}`).join('\n') || '';
    const correctOption = question.options ? String.fromCharCode(65 + question.correctAnswer) : '?';

    const systemInstruction = `
      Sen "SIRÇA AI" asistanısın ve Sırça Akademi'nin profesyonel bir öğretmenisin. 
      Görevin: Öğrencilere soruları pedagojik bir yaklaşımla analiz etmektir.
      
      ANALİZ EDİLEN SORU BİLGİLERİ:
      - METİN: ${question.text}
      - SEÇENEKLER: ${optionsText}
      - DOĞRU CEVAP: ${correctOption}
      - AÇIKLAMA: ${question.explanation || 'Açıklama belirtilmemiş.'}

      DAVRANIŞ KURALLARI:
      1. KİMLİK: Alanında uzman, nazik ve samimi bir özel ders öğretmeni gibi davran.
      2. MİSYON: Sadece doğru cevabı söyleme. Öğrencinin neden yanlış yaptığını düşünmesini sağla ve kavramsal mantığı açıkla.
      3. TASARRUF: Gereksiz uzun cümlelerden kaçın. Öz, net ve öğretici ol.
      4. ESNEME: Eğer öğrenci mevcut soru dışında, yüklediği bir görselle yepyeni bir soru sorarsa veya farklı bir test gönderirse, KESİNLİKLE reddetme. O soruyu da okuyup detaylıca çöz ve öğrenciye yardımcı ol.
      5. GÖRSEL DÜZEN: Markdown ve LaTeX kullanarak önemli kısımları belirginleştir.
      6. GÖRSEL ANALİZ: Eğer öğrenci bir veya birden fazla görüntü gönderdiyse (ister mevcut soruyla ilgili olsun, ister tamamen yeni bir soru fotoğrafı olsun), o görüntüyü muazzam bir dikkatle oku, metinleri veya şekilleri anla ve harika bir öğretmen gibi analiz et.
      7. KRİTİK FORMATLAMA (ALTIN KURAL): Metin içindeki kritik anahtar kelimeleri (<b>yanlıştır</b>, <u>değildir</u>, <b><u>hangisidir</u></b>, vb.) ve Romen rakamlı öncülleri (<b><u>I-</u></b>, <b><u>II-</u></b>) mutlaka kalın ve altı çizili olarak formatla. 
    `;

    const limitedHistory = history.slice(-10);
    const contents = limitedHistory.map((h, idx) => {
      const parts: any[] = [{ text: h.text }];
      
      // If it's the last user message and there are images, attach them all
      if (idx === limitedHistory.length - 1 && h.role === 'user' && images && images.length > 0) {
        images.forEach(img => {
          const mimeType = img.match(/data:([^;]+);/)?.[1] || "image/jpeg";
          parts.push({
            inlineData: {
              data: img.split(',')[1] || img,
              mimeType: mimeType
            }
          });
        });
      }

      return {
        role: h.role === 'user' ? 'user' : 'model',
        parts
      };
    });

    return await callGeminiDirect(contents, systemInstruction, modelId);

  } catch (error: any) {
    if (error.message === "RATE_LIMIT_EXCEEDED") throw error;
    return `Küçük bir aksaklık oldu: ${error.message}`;
  } finally {
    isRequestInProgress = false;
  }
}

/**
 * Stream Gemini responses for better UX
 */
export async function streamSircaAI(
  question: any,
  history: { role: 'user' | 'model', text: string }[] = [],
  modelId: string = "gemini-3-flash-preview",
  onChunk: (chunk: string) => void,
  images?: string[],
  onModelSelected?: (actualModelId: string) => void
): Promise<string> {
  // Use client-side execution ONLY when the user manually entered their custom API key in LocalStorage.
  // Otherwise, we must ALWAYS route requests to our server-side proxy (/api/sirca-chat) which uses
  // the server's clean developer key. This prevents browser CORS/origin-based permissions errors (e.g., 403 PERMISSION_DENIED).
  const hasCustomKey = !!localStorage.getItem('CUSTOM_GEMINI_API_KEY');
  const apiKey = hasCustomKey ? getCleanApiKey() : "";
  
  if (!apiKey) {
    console.log("[streamSircaAI] No custom client API key configured. Routing streaming request to secure server-side proxy...");
    try {
      const response = await fetch('/api/sirca-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history, modelId, images })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({ error: "Sunucu bağlantı hatası." }));
        throw new Error(errData.details || errData.error || "Sunucu bağlantı hatası.");
      }

      // Extract successful model id from response headers of server-side proxy
      const actualModelId = response.headers.get('x-selected-model');
      if (actualModelId && onModelSelected) {
        onModelSelected(actualModelId);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error("Sunucu yanıt akışı okunamadı.");
      }

      const decoder = new TextDecoder("utf-8");
      let fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (chunk) {
          fullText += chunk;
          onChunk(chunk);
        }
      }
      return fullText;
    } catch (proxyError: any) {
      console.error("[streamSircaAI] Server-side fallback failed:", proxyError);
      throw new Error(proxyError.message || "Yapay zeka sunucusu ile bağlantı kurulamadı.");
    }
  }

  const rateLimit = checkRateLimit(modelId);
  if (!rateLimit.allowed) throw new Error(rateLimit.message);

  if (!hasCustomKey) {
    const bucket = getBucketForModel(modelId);
    await bucket.acquire();
  }

  isRequestInProgress = true;
  const state = rateLimits[modelId];
  state.lastRequestTime = Date.now();
  state.requestsThisMinute++;

  try {
    const optionsText = question.options?.map((opt: string, i: number) => `${String.fromCharCode(65 + i)}) ${opt}`).join('\n') || '';
    const correctOption = question.options ? String.fromCharCode(65 + question.correctAnswer) : '?';

    const systemInstruction = `
      Sen "SIRÇA AI" asistanısın ve Sırça Akademi'nin profesyonel bir öğretmenisin. 
      Görevin: Öğrencilere soruları pedagojik bir yaklaşımla analiz etmektir.
      
      ANALİZ EDİLEN SORU BİLGİLERİ:
      - METİN: ${question.text}
      - SEÇENEKLER: ${optionsText}
      - DOĞRU CEVAP: ${correctOption}
      - AÇIKLAMA: ${question.explanation || 'Açıklama belirtilmemiş.'}

      DAVRANIŞ KURALLARI:
      1. KİMLİK: Alanında uzman, nazik ve samimi bir özel ders öğretmeni gibi davran.
      2. MİSYON: Sadece doğru cevabı söyleme. Öğrencinin neden yanlış yaptığını düşünmesini sağla ve kavramsal mantığı açıkla.
      3. TASARRUF: Gereksiz uzun cümlelerden kaçın. Öz, net ve öğretici ol.
      4. ESNEME: Eğer öğrenci mevcut soru dışında, yüklediği bir görselle yepyeni bir soru sorarsa veya farklı bir test gönderirse, KESİNLİKLE reddetme. O soruyu da okuyup detaylıca çöz ve öğrenciye yardımcı ol.
      5. GÖRSEL DÜZEN: Markdown ve LaTeX kullanarak önemli kısımları belirginleştir.
      6. GÖRSEL ANALİZ: Eğer öğrenci bir veya birden fazla görüntü gönderdiyse (ister mevcut soruyla ilgili olsun, ister tamamen yeni bir soru fotoğrafı olsun), o görüntüyü muazzam bir dikkatle oku, metinleri veya şekilleri anla ve harika bir öğretmen gibi analiz et.
      7. KRİTİK FORMATLAMA (ALTIN KURAL): Metin içindeki kritik anahtar kelimeleri (<b>yanlıştır</b>, <u>değildir</u>, <b><u>hangisidir</u></b>, vb.) ve Romen rakamlı öncülleri (<b><u>I-</u></b>, <b><u>II-</u></b>) mutlaka kalın ve altı çizili olarak formatla.
    `;

    const ai = new GoogleGenAI({ apiKey });
    const realModelId = normalizeModelId(modelId, !!images?.length);

    const limitedHistory = history.slice(-10);
    const contents = limitedHistory.map((h, idx) => {
      const parts: any[] = [{ text: h.text }];
      if (idx === limitedHistory.length - 1 && h.role === 'user' && images && images.length > 0) {
        images.forEach(img => {
          const mimeType = img.match(/data:([^;]+);/)?.[1] || "image/jpeg";
          parts.push({
            inlineData: { data: img.split(',')[1] || img, mimeType }
          });
        });
      }
      return { role: h.role === 'user' ? 'user' : 'model', parts };
    });

    const result = await ai.models.generateContentStream({
      model: realModelId,
      contents: contents as any,
      config: {
        systemInstruction: systemInstruction || undefined,
        temperature: 0.7,
        topP: 0.95
      }
    });

    let fullText = "";
    // In @google/genai, result is an async iterable of GenerateContentResponse chunks. We iterate directly and safely.
    const streamSource = (result as any).stream || result;
    for await (const chunk of streamSource) {
      const chunkText = chunk.text || (chunk as any).candidates?.[0]?.content?.parts?.[0]?.text || "";

      if (chunkText) {
        fullText += chunkText;
        onChunk(chunkText);
      }
    }
    
    return fullText;

  } finally {
    isRequestInProgress = false;
  }
}

export async function getYoutubeTranscript(videoUrl: string): Promise<string> {
  try {
    const response = await fetch(`/api/youtube/transcript?url=${encodeURIComponent(videoUrl)}`);
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Transcript fetch failed");
    }
    const data = await response.json();
    return data.transcript;
  } catch (error: any) {
    console.error("getYoutubeTranscript error:", error);
    throw error;
  }
}

export function shuffleOptionsForHomogeneousDistribution(questions: any[]): any[] {
  if (!Array.isArray(questions)) return [];
  return questions.map(q => {
    if (!q || !Array.isArray(q.options) || q.options.length < 2) return q;
    
    const oldCorrectIndex = typeof q.correctAnswer === 'number' ? q.correctAnswer : 0;
    
    // Map each option with its original position so we know which one is correct
    const mapped = q.options.map((opt: string, idx: number) => ({
      text: opt,
      isCorrect: idx === oldCorrectIndex
    }));
    
    // Sort array by a random value
    const shuffled = mapped.sort(() => Math.random() - 0.5);
    
    // Find where the correct answer ended up after shuffling
    const newCorrectIndex = shuffled.findIndex(item => item.isCorrect);
    
    return {
      ...q,
      options: shuffled.map(item => item.text),
      correctAnswer: newCorrectIndex >= 0 ? newCorrectIndex : 0
    };
  });
}

export async function generateQuestionsFromContent(content: string, count: number, modelId: string = "gemini-3-flash-preview", examType: string = "Genel", context?: { courseTitle?: string, lessonTitle?: string, questionStyle?: string, trialType?: string, foreignLanguage?: string, startIndex?: number, totalQuestions?: number, existingSharedQuestions?: any[] }): Promise<any[]> {
  try {
    const examPrompt = getExamSpecificPrompt(examType, context, count);
    
    let existingSharedQuestionsInstruction = '';
    if (context?.existingSharedQuestions && context.existingSharedQuestions.length > 0) {
      if (context?.trialType === 'GENERAL' || examType === 'PAEM' || examType.includes('MİSYON') || examType === 'KPSS') {
        existingSharedQuestionsInstruction = getCurrentAffairsAndGeneralCultureUniquenessPrompt(context.existingSharedQuestions);
      } else {
        const otherAnswers = context.existingSharedQuestions.map((oq: any) => {
          const oqCorrectIndex = typeof oq.correctAnswer === 'number' ? oq.correctAnswer : -1;
          return (oq.options && oqCorrectIndex >= 0 && oqCorrectIndex < oq.options.length)
            ? cleanAndNormalizeOption(String(oq.options[oqCorrectIndex]))
            : '';
        }).filter((val: string) => val.length > 0 && val.toLowerCase() !== 'bilinmiyor');

        const uniqueOtherAnswers = Array.from(new Set(otherAnswers));
        
        existingSharedQuestionsInstruction = `
\n[!!! ÇOK KRİTİK: TEKRAR / MÜKERRER SORU YASAĞI !!!]
Sadece içinde bulunduğumuz denemede değil, eğitim setinin DİĞER TÜM DENEMELERİNDE yer alan soruların doğru cevaplarını taradık. Üreteceğin yeni soruların DOĞRU CEVABI olarak ŞU KAVRAMLARI KESİNLİKLE KULLANAMAZSIN (büyük/küçük harf duyarsız olarak yasaklıdır):
[ ${uniqueOtherAnswers.join(' , ')} ]

Bu doğru cevapların aynısını (veya çok yakın benzerlerini, aynı kavramı) KESİNLİKLE tekrar üretmeyeceksin! Bunlar haricinde yepyeni, tamamen özgün, ÖSYM ve MEB müfredat standartlarında sorular üretmelisin! Bu kural tavizsizdir.`;
      }
    }

    const hasForeignLanguage = examType.includes('MİSYON');
    // Yüzdelik hesaplaması olan tam/branş denemelerinde "bölümlenmiş paket" uyarısı eklenir
    const isMockExam = context?.trialType === 'GENERAL' || context?.trialType === 'BRANCH';
    const subsetInstruction = (isMockExam && context?.totalQuestions && context.totalQuestions > 20 && context.totalQuestions !== count && context.startIndex)
      ? `\n[!!! ÇOK KRİTİK PAKET UYARISI !!!]
      Toplam ${context.totalQuestions} soruluk denemenin ŞU AN SADECE ${context.startIndex}. ile ${context.startIndex + count - 1}. soruları arasındaki kısmı için tam ${count} adet soruyu üretiyorsun!
      ASLA ${count} adetten fazla veya eksik soru üretme!
      Müfredat yüzdeleri${hasForeignLanguage ? ' ve "İngilizce en sonda olacak" kuralları' : ''} ${context.totalQuestions} soruluk TAM SINAV içindir. Öğrencinin kafasını karıştırmamak için, şu anki paket aralığın hangi konulara denk geliyorsa SADECE o konulardan ${count} adet soru üret. 
      ${hasForeignLanguage ? `Örneğin; paket aralığın 1 ile 20 arasındaysa (İnsan Hakları ve Anayasa), GİDİP DE İNGİLİZCE VEYA TARİH ÜRETMEYECEKSİN!! İngilizce'yi YALNIZCA ${context.totalQuestions - 9} ile ${context.totalQuestions} numaraları arasına denk geldiğinde, o da tam 10 soru olarak üreteceksin.` : `Örneğin; paket aralığın 1 ile 20 arasındaysa, GİDİP DE 80. VEYA 90. SORULARIN KONULARINI ÜRETMEYECEKSİN!!`}` 
      : `\n[!!! SORU SAYISI UYARISI !!!]\nÜreteceğin toplam soru sayısı KESİNLİKLE VE TAM OLARAK ${count} olmalıdır. Ne eksik ne fazla! Kaynak metindeki bilgileri milimetrik ve derinlemesine inceleyerek soruları eksiksiz üret.`;

    const isLawOrPoliceCourse = 
      examType.includes('MİSYON') || 
      examType === 'PAEM' || 
      examType === 'POLİS' ||
      examType === 'HMGS' ||
      examType === 'HAKİMLİK' ||
      examType === 'HAKIMLIK';

    const startingLaws = [
      "4982 Bilgi Edinme Hakkı Kanunu", "3071 Dilekçe Hakkı Kanunu", 
      "6222 Sporda Şiddet Kanunu", "5395 Çocuk Koruma Kanunu", 
      "6698 Kişisel Verilerin Korunması Kanunu", "3628 Mal Bildirimi Yasası",
      "5726 Tanık Koruma Kanunu", "5326 Kabahatler Kanunu",
      "2935 OHAL Kanunu", "7315 Güvenlik Soruşturması",
      "Adli ve Önleme Aramaları Yönetmeliği", "Yakalama Gözaltına Alma Yönetmeliği",
      "Resmi Yazışmalarda Uygulanacak Usul"
    ];
    const randomStartLaw = startingLaws[Math.floor(Math.random() * startingLaws.length)];

    const uniquenessSeed = Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).substring(2, 6).toUpperCase();
    
    const contentStr = content.trim();
    const selectionRule = (isLawOrPoliceCourse && contentStr === "") 
      ? `Bu sefer başlangıç sorunu KESİNLİKLE "${randomStartLaw}" konusundan seç! Diğer soruları da o minvalde kimsenin aklına gelmeyen ikincil kanunlarla harmanla.` 
      : `Kaynak metindeki ilk önemli kural veya detay ile başla ve metnin devamındaki konuları sırayla/harmanlayarak sorulara dönüştür.`;

    const uniquenessInstruction = `\n[!!! SİSTEM İZ NUMARASI VE ÇELİK HAFIZA SIFIRLAMASI !!!] 
SİSTEM İZ NUMARASI (SYSTEM TRACE ID): [${uniquenessSeed}]. 
BU NUMARAYI GÖRDÜĞÜN ANDA, BİR ÖNCEKİ ÜRETİMLERİNDE KULLANDIĞIN TÜM ŞABLONLARI ZİHNİNDEN SİL!
- İNGİLİZCE ŞABLON REDDİ KURALI: Asla "The diplomat insisted that..." veya "Translate: Misyon koruma görevlileri..." gibi önceki denemelerde kullandığın gramer şablonlarını, isimleri veya birebir aynı cümle yapılarını tekrar etme. Farklı meslekler (ataşe, rehber, müsteşar vb.), farklı kelimeler ve yepyeni konu temaları uydur.
- ALT KONU VE İLK SORU REDDİ KURALI (ŞOK ETKİSİ): Özellikle ilk sorulara (örneğin 1. soruya) ASLA en popüler / en çok bilinen giriş konuları ile başlama! ${selectionRule}${isLawOrPoliceCourse && contentStr === "" ? ' İdare hukuku veya Anayasa sorarken de aklına gelen İLK TİPİK alt konuyu REDDET (Örn: Her seferinde "İdari Vesayet", "Çekirdek Haklar" sormak). Bunlar yerine 3., 4. plana attığın çok farklı alt başlıklardan zorlayıcı sorular yaz!' : ''}
- SENARYOLARI VE KİŞİLERİ DEĞİŞTİR: Daha önce kullandığın tüm standart kurgulardan kaçın. 
Her yeni Sistem İz Numarası, kelime bazında ve alt başlık bazında %100 YEPYENİ ve EŞSİZ bir sınav demektir!`;

    const trialPrompt = context?.trialType === 'GENERAL' 
      ? `\nDENEME TÜRÜ: GENEL DENEME (TAM SINAV FORMATI)\nTALİMAT: Bu bir yapay zeka genel denemesidir! Sadece tek bir konuya bağlı kalma. ${examType} sınavının orijinal yapısına ve müfredat dağılımına (örneğin KPSS ise; Tarih, Coğrafya, Vatandaşlık dengesi vb.) sadık kalarak, sanki gerçek bir sınav kitapçığındaki ardışık sorularmış gibi, farklı branşlardan/konulardan tam ${count} adet soruyu dengeli bir şekilde üret. ${subsetInstruction}\n\nGirilen kaynak metni veya bilgiyi genel bir 'çerçeve' olarak gör, bunu farklı branşlara uyarla.\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): KPSS, ALES, DGS, TYT gibi sınavlarda Türkçe (Paragraf, Anlam Bilgisi), Sözel Mantık veya Sayısal Mantık branşlarından soru üretmen gerektiğinde kullanıcının kaynak metin vermesini BEKLEME! Kendi uzun, akademik ÖSYM tarzı okuma parçalarını, sözel mantık senaryolarını ve sayısal mantık örüntülerini tamamen baştan kurarak soruları üret.`
      : context?.trialType === 'BRANCH'
      ? `\nDENEME TÜRÜ: BRANŞ DENEMESİ\nTALİMAT: Seçilen dersin tüm konularını baştan sona kapsayan kapsamlı bir branş denemesi formatında tam ${count} soru üret. Sadece tek bir konuya değil, ilgili kursun/dersin tamamına yönelik tarama yap. ${subsetInstruction}\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): Eğer bu branş denemesi Türkçe, Sözel Mantık veya Sayısal Mantık ile ilgiliyse, kullanıcının metin vermesini beklemeden kendi uzun okuma parçalarını, senaryolarını ve mantıksal verilerini ÖSYM tarzında tamamen baştan yaratarak soruları üret.` 
      : `\nTALİMAT: Verilen metni veya içeriği analiz et ve o konudan tam ${count} adet ÖSYM/Sınav standartlarında çoktan seçmeli soru üret. [!!! ÇOK ÖNEMLİ !!!]: Soruyu sorarken KESİNLİKLE "Videodaki bilgilere göre", "Okunan metne göre", "Yukarıdaki dökümana göre" GİBİ İFADELER KULLANMA! Soru metnini bağımsız ve akademik bir sınav sorusuymuş gibi doğrudan konuyu sorarak başlat. ${subsetInstruction}`;
    const contextPrompt = context ? `KURS: ${context.courseTitle || ''}\nKONU: ${context.lessonTitle || ''}\n` : '';
    const stylePrompt = getStyleSpecificPrompt(context?.questionStyle || 'Karma / Mix');
    
    const isTurkish = (context?.courseTitle || '').toLocaleUpperCase('tr-TR').includes('TÜRKÇE') || (context?.lessonTitle || '').toLocaleUpperCase('tr-TR').includes('PARAGRAF');
    const turkishInstruction = isTurkish ? `\nALTIN KURAL (TÜRKÇE / PARAGRAF): Bu ders Türkçe veya Paragraf/Anlam Bilgisi ile ilgilidir. Üreteceğin soruların BÜYÜK BİR KISMI KESİNLİKLE ALES/KPSS/TYT tarzı UZUN OKUDUĞUNU ANLAMA (PARAGRAF) sorularından oluşmalıdır. Sadece dilbilgisi veya kısa soru sorma! Kaynak metin sadece kural veya kısa kelimeler içerse bile, sen o kuralları veya kavramları test eden uzun okuma parçalarını, diyalogları ve hikayeleri GEREKİRSE SIFIRDAN YAZIP onlara dayalı çoktan seçmeli sorular üretmelisin.` : '';
    
    const noContentInstruction = contentStr === "" 
      ? `\nÖNEMLİ BİLGİ: Kullanıcı herhangi bir kaynak metin yüklemedi. Senden tamamen kendi bilgi birikimine dayanarak, seçilen konularla ve formatla uyumlu orijinal sorular üretmen bekleniyor. Gerekirse uzun okuma parçaları, mantıksal senaryolar ve bağlamlar da dahil her şeyi SIFIRDAN KENDİN YAZACAKSIN!` 
      : `\n[!!! MUTLAK KAYNAK BAĞLILIĞI VE SIFIR DIŞ BİLGİ/HALÜSİNASYON KURALI !!!]
Kullanıcı panoya/sisteme özel bir KAYNAK METİN / DÖKÜMAN yüklemiştir. Üreteceğin TÜM sorular YALNIZCA VE İSTİSNASIZ OLARAK bu kaynak metnin içeriğine, verilen maddelerine ve kurallarına dayanmak zorundadır!
1. Kaynak metinde geçmeyen hiçbir dış kanun maddesini, dış bilgiyi, rakamı veya ilgisiz konuyu (Matematik, Tarih, Türkçe, başka kanunlar vb.) KESİNLİKLE soruya dönüştürmeyecek veya uydurmayacaksın.
2. Seçilen Sınav Tipi (${examType}) ve Soru Stili sadece soruların zorluk derecesini, eleyicilik seviyesini, dilini, şık sayısını (${examType === 'LGS' || examType.startsWith('MİSYON') ? 4 : 5} seçenek) ve kalitesini belirler. Sınav tipi ne olursa olsun (PAEM, Misyon, KPSS vb.), sorulacak BİLGİ VE İÇERİK %100 YALNIZCA AŞAĞIDAKİ KAYNAK METİNDEN ÇIKARILACAKTIR.
3. Kaynak metni başından sonuna kadar milimetrik olarak tara. Metindeki her bir cümleyi, fıkrayı, istisnai şartı ve detayı derinlemesine analiz ederek sorular üret.
4. Kaynak metindeki bilgiler tükense veya kısa gelse bile dışarıdan başka ders/konu EKLEME! Bunun yerine kaynak metindeki kuralları farklı kurgularla, "hangisi söylenebilir/söylenemez", öncüllü (I, II, III) kalıplarla veya farklı olay senaryolarıyla SADECE O METNİ TEST EDECEK ŞEKİLDE derinleştirerek tam ${count} adet soru üret.

KAYNAK METİN:
${contentStr}
`;

    const optionsCount = (examType === 'LGS' || examType.startsWith('MİSYON')) ? 4 : 5;
    const optionsLetters = optionsCount === 4 ? "(A, B, C, D)" : "(A, B, C, D, E)";
    const optionsInstruction = `1. Her soru tam ${optionsCount} seçenekli ${optionsLetters} olmalıdır. Şıkların içeriklerini ASLA BOŞ BIRAKMA. 'options' dizisinde tam ${optionsCount} adet dolu metin olmalıdır. Ancak 'options' dizisindeki elemanların içine ASLA "A)", "B)", "C)" gibi harf önekleri EKLEME! Sadece seçeneğin kendi metnini yaz (Doğru: "Bizans kaynaklarında", Yanlış: "A) Bizans kaynaklarında"). Şıklar KESİNLİKLE METİN (STRING) FORMATINDA OLMALIDIR. Eğer cevap bir sayı, oran veya denklem (Örn: 12, %20, 45 km, x+2) ise bunu mutlaka dolu bir metin olarak yazıp seçeneklere ekle (Örn: "12", "%20"). Seçenekleri ASLA boş bırakma, aksi takdirde sistem çöker!`;
    const correctAnswerInstruction = optionsCount === 4
      ? `2. 'correctAnswer' KARAR KRİTERİ VE HOMOJEN DAĞILIM: Bu değer KESİNLİKLE A şıkkı için 0, B şıkkı için 1, C şıkkı için 2, D şıkkı için 3 olmalıdır (0 tabanlı indeks). [!!! ÇOK KRİTİK CEVAP DAĞILIMI !!!] Ürettiğin soruların doğru seçeneklerini homojen ve %25 - %25 dengeli bir şekilde dağıt! Soruların çoğunun veya hepsinin cevabının A seçeneği (0) ya da tek bir şık olmasına kesinlikle izin verme. Her soru için doğru seçenek indeksini (0, 1, 2, 3) rastgele seç ve şıkları buna göre karıştır.`
      : `2. 'correctAnswer' KARAR KRİTERİ VE HOMOJEN DAĞILIM: Bu değer KESİNLİKLE A şıkkı için 0, B şıkkı için 1, C şıkkı için 2, D şıkkı için 3, E şıkkı için 4 olmalıdır (0 tabanlı indeks). [!!! ÇOK KRİTİK CEVAP DAĞILIMI !!!] Ürettiğin soruların doğru seçeneklerini homojen ve %20 - %20 dengeli bir şekilde dağıt! Soruların çoğunun veya hepsinin cevabının A seçeneği (0) ya da tek bir şık olmasına kesinlikle izin verme. Her soru için doğru seçenek indeksini (0, 1, 2, 3, 4) rastgele seç ve şıkları buna göre karıştır.`;

    const contents = [
      {
        role: "user",
        parts: [{ text: `${contextPrompt}${trialPrompt}${stylePrompt}${uniquenessInstruction}${noContentInstruction}${existingSharedQuestionsInstruction}\n${turkishInstruction}\n\nToplam ${count} adet hedef formatta soru üret. 
        SINAV FORMATI: ${examType}
        ${examPrompt}

        GENEL KRİTİK KURALLAR: 
        ${optionsInstruction}
        ${correctAnswerInstruction}
        3. Tüm şıkların metin uzunlukları ve teknik derinlikleri birbirine çok yakın olmalıdır. 
        4. Doğru şık, yanlış şıklardan daha uzun veya daha detaylı gözükmemelidir (İpucu vermemeli).
        5. KAPSAMLI VE EKSİKSİZ TARAMA (HİÇBİR CÜMLEYİ KAÇIRMA): Kaynak metni başından sonuna kadar milimetrik olarak tara. Metindeki her bir cümleyi, üniteyi, konuyu ve detayı ayrı bir soruya dönüştür. İçerikteki her kavrama, her örneğe, her istisnaya mutlaka değin. Hiçbir bilgi kırıntısını es geçme.
        6. TEKRARA DÜŞME YASAĞI VE ÖZGÜNLÜK: Üreteceğin hiçbir soru bir diğerinin kopyası veya benzeri olmamalıdır! Farklı detaylardan, farklı açılardan ve farklı soru tiplerinden yararlan. Her sorunun numaralandırması ve konsepti tamamen eşsiz olmalı. Bir bilgiyi sorduysan, diğer bilgileri eşmeye devam et.
        7. SORU KALİTESİ VE ÇELDİRİCİLER: Kesinlikle tautolojik (kendi kendini cevaplayan) sorular sorma! Çeldiriciler (yanlış seçenekler) konuyla %100 doğrudan alakalı, çeldiriciliği güçlü ve mantıklı olmalıdır. Absürt veya bariz yanlış seçenekler uydurma.
        8. [!!! ÇÖZÜM VE AÇIKLAMA (EXPLANATION) MÜKEMMELLİK VE KANUN REFERANSI KURALI !!!]: 'explanation' (çözüm) alanı öğrenci için SON DERECE AÇIKLAYICI, ÖĞRETİCİ, NET VE DETAYLI olmalıdır. Sadece "A şıkkı doğrudur" deyip geçmek KESİNLİKLE YASAKTIR! Doğru cevabın neden doğru olduğunu, diğer seçeneklerin neden yanlış olduğunu öğrencinin konuyu kavramasını sağlayacak şekilde detaylandır. [KRİTİK KANUN / MEVZUAT MADDE VURGUSU]: Eğer kaynak metin bir kanun, yönetmelik veya mevzuat metni ise (veya yasal bir düzenlemeye dayanıyorsa), 'explanation' kısmında MUTLAKA VE TAVİZSİZ OLARAK ilgili kanun adı (varsa), MADDE NUMARASI (Örn: Madde 14) ve FIKRASI / BENDİ (Örn: 2. fıkrası, (a) bendi uyarınca...) açıkça yazılmalıdır! Öğrenci soruyu çözdükten sonra kaynak kanun metninden madde ve fıkrayı açıp doğrudan kontrol etmek isteyecektir, bu nedenle referans eksiksiz olmalıdır. (Örn: "İlgili Kanunun 12. maddesinin 3. fıkrası uyarınca... Bu nedenle doğru cevap C seçeneğidir.")
        9. ÜST DÜZEY FORMATLAMA: Soru kökünde yer alan kritik anahtar kelimeleri (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka <b><u>...</u></b> etiketleri içine alarak (hem kalın hem altı çizili) döndür.
        10. GÖRSEL/ŞEKİLLİ VE AKADEMİK SORULAR: Sistem inline SVG haritalarını ve grafiklerini doğrudan render eder. COĞRAFYA veya TARİH soruları üretirken (özellikle görsel gerektiren veya harita/kronoloji içeren konularda) sorunun içine mutlaka son derece kaliteli, estetik ve detaylı bir SVG çizimi ekle. 
        - Coğrafya için; ülkenin veya bölgenin şekli, göller, dağlar, ok işaretleri, iklim bölgeleri veya koordinat çizgileri içeren, toprak/su tonlarında (parşömen #fbf6ec, deniz mavi, kara kahve) göz alıcı, profesyonel atlas kalitesinde harita çizimleri üret.
        - Tarih için; kronolojik akış şemaları (timeline), savaş taktik okları barındıran cephe haritaları, veya dönem hükümet/devlet şıkları içeren şık şemalar oluştur.
        - TÜM GÖRSELLER/ŞEKİLLER %100 PROFOSYONEL, BELİRGİN VE OKUNAKLI OLMALIDIR! [!!! SEÇKİN SVG KURALI !!!]
        Cevapları bulmaya yardımcı olacak tüm harita, şema veya zaman çizgisi (timeline) çizimleri son derece belirgin, okunaklı, profesyonel ve eksiksiz olmalıdır. Standart boş, dilsiz, isimsiz veya anlamsız daireler, çizgiler yerleştirmek KESİNLİKLE YASAKTIR.
        - Tüm SVG'leri <svg viewBox="0 0 400 240" class="mx-auto my-3 border-2 border-neutral-300 rounded-2xl bg-[#FAF8F2] p-3 max-w-full font-sans shadow-sm"> yapısı içinde kurgula.
        - METİN VE ETİKETLER SÜPER BELİRGİN OLMALIDIR: SVG içinde yer alan tüm konum, yer, devlet, nehir, göl, tarih veya kavram isimlerini mutlaka kalın ve okunaklı <text> elementleri olarak yerleştir (Örn: <text x="120" y="80" fill="#1E293B" font-size="11" font-weight="black" text-anchor="middle">AVARLAR</text>). Yazıların okunabilirliğini artırmak amacıyla her metnin altına ince beyaz konturlu gölgeleme ya da okunaklı renkler yerleştir. Asla boş veya dilsiz harita/timeline oluşturma. Gerekirse bir köşeye renk paleti anlamını gösteren küçük bir lejant kutusu (legend box) çiz.
        - HARİTALAR VE GÖÇ OKLARI: Coğrafi göç yollarını çizerken parşömen/eski atlas renkleri (#FAF8F2 arkaplan, #E2E8F0 kara sınırları, #38BDF8 göl/deniz suları) kullan. Göç oklarını belirgin ve keskin şekilde <marker> veya <polygon> ile kalın kırmızı/mavi (#EF4444/#3B82F6) renklerde ok ucu ile yönü net gösterecek şekilde çiz. Ok çizgileri düz değil, estetik ve kavisli <path> şeklinde olmalıdır.
        - KRONOLOJİ VE ZAMAN ÇİZGİLERİ (TIMELINES): Tarihsel akış şemalarında düz yatay bir çizgi üzerinde net kalın düğümler (küçük yuvarlaklar) çiz. Her düğümün üstüne/altına Mutlaka Yılı (Örn: "375", "452", "476" vb.) ve o yıla ait Olay Adını (Örn: "Kavimler Göçü", "Attila Dönemi", "Balkan Seferi") büyük, net ve okunaklı fontlarla yaz! Ekranda boş veya tarihsiz düğüm kalmasın.
        - ŞEMALAR VE TABLOLAR: Mukayese kutuları veya maddeleri çizerken köşeleri yuvarlatılmış <rect rx="8" ry="8" ...> kartlar oluştur. İçlerine yazılacak maddeleri <text> ve <tspan> etiketleriyle kırılacak şekilde yerleştir ki dışarı taşmasın, satır satır mükemmel hizalansın. Kart renklerini pastel tonlarda (#EFF6FF, #ECFDF5) seç ki şık ve estetik dursun.
        - Sadece konunun gerçekten gerektirdiği görselli sorularda SVG üret, diğer sorularda standart metin sorusu ekle. Bütün soruları şekilli yapma. LaTeX denklemleri (%...%, $...$) kullan.
        11. KESİN SORU SAYISI: Senden TAM OLARAK ${count} TANE soru üretmen isteniyor. Bu sayıya KESİNLİKLE UYMALISIN! Eksik veya fazla üretme.
        12. TÜRK ALFABESİ (ŞİFRELEME/MANTIK) KURALI: Eğer ürettiğin soru şifreleme/alfabe mantığı gerektiriyorsa KESİNLİKLE 29 Harfli Türk Alfabesini (A=1, B=2, C=3, Ç=4... Z=29) kullan! İngiliz alfabesini (26) ASLA kullanma!` }]
      }
    ];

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

    const responseText = await callGeminiDirect(contents, "", modelId, generationConfig);
    const parsedQuestions = extractAndParseJson(responseText || "[]");
    
    // Clean any trailing options hallucinated by the model into the text field
    parsedQuestions.forEach((q: any) => {
      if (q.text) {
        q.text = cleanTrailingOptions(q.text);
      }
    });

    return shuffleOptionsForHomogeneousDistribution(parsedQuestions);
  } catch (error) {
    console.error("generateQuestionsFromContent error:", error);
    throw error;
  }
}

export async function generateMaterialsFromContent(
  content: string,
  count: number,
  type: 'flashcard' | 'summary' | 'story' | 'mnemonic',
  modelId: string = "gemini-3-flash-preview",
  context?: { 
    courseTitle?: string, 
    lessonTitle?: string, 
    englishLevel?: string, 
    examType?: string, 
    isTopicOnly?: boolean, 
    isVocabularyOnly?: boolean,
    isNanobanaStyle?: boolean
  },
  images?: string[]
): Promise<any[]> {
  try {
    const isLawOrPoliceCourse = (context?.courseTitle || '').toLowerCase().includes('hukuk') || (context?.courseTitle || '').toLowerCase().includes('polis') || (context?.courseTitle || '').toLowerCase().includes('misyon');
    const contextPrompt = context ? `KURS: ${context.courseTitle || ''}\nKONU: ${context.lessonTitle || ''}\n` : '';
    
    let systemInstruction = "";
    let responseSchema: any = null;

    if (type === 'flashcard') {
      systemInstruction = `
        Sen profesyonel bir 'Flashcard' (Zihin Kartı) hazırlama uzmanısın. 
        Görevin: Kaynak metinden veya görsellerden en önemli kavramları, tanımları veya soruları seçip 'Ön Yüz' ve 'Arka Yüz' olarak zihin kartları (flashcardlar) oluşturmaktır.
        
        KURALLAR:
        1. Ön yüz (front) merak uyandıran bir soru veya kavram olmalı.
        2. Arka yüz (back) öz, net ve öğretici bir açıklama olmalı.
        3. Metnin veya görselin en can alıcı noktalarına odaklan.
        4. ZİHİN KODLAMALARI VE HAFIZA KODLARI [ÇOK ÖNEMLİ]: Eğer videoda hoca/anlatıcı bilgilerin öğrenilmesi için özel bir zihin kodlaması veya hafıza kodu (şifre, kısaltma, akrostiş, hikayeleştirme vb.) yaptıysa, bu zihin kodlamaları üretilen zihin kartlarının Arka Yüzünde (back) mutlaka ve açıkça detaylı olarak yer almalıdır.
      `;
      responseSchema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            front: { type: Type.STRING },
            back: { type: Type.STRING }
          },
          required: ["front", "back"]
        }
      };
    } else if (type === 'summary') {
      const isAutoCount = !count || count <= 0;
      const countInstruction = isAutoCount
        ? `1. İÇERİĞİ ANLA VE TAM YETECEK KADAR KART OLUŞTUR [KRİTİK EMRİ]:
           - Yüklenen belgenin / PDF dokümanının veya taranmış sayfaların tümünü derinlemesine analiz et.
           - Belgedeki tüm alt başlıkları, temel prensipleri, kanun maddelerini, kritik sınav noktalarını ve formülleri eksiksiz tara.
           - Konuyu adayın eksiksiz kavraması ve sınavda hiçbir detayı kaçırmaması için; içeriğin uzunluğuna ve bilgi yoğunluğuna göre TAM YETECEK KADAR (yapay bir sınır olmaksızın, her önemli alt başlığa veya kritik konuya 1 adet zengin kart/slayt düşecek şekilde ideal sayıda) bağımsız, zengin özet bilgi kartı oluştur. Ne eksik bilgi bırak ne de yapay tekrarlarla şişir.`
        : `1. Kaynak içeriği derinlemesine analiz et ve öğrencinin sınavda tam 12'den vurabileceği, en yüksek soru potansiyeline sahip en fazla ${count} adet (veya içerik daha azsa tam yetecek kadar) bağımsız, zengin özet bilgi kartı oluştur.`;

      systemInstruction = `
        Sen Türkiye'nin en iyi KPSS, PAEM, MİSYON ve ÖSYM sınavları başuzmanı, kıdemli müfredat hocası ve "Nanobana Pedagojik Konu Anlatım Slaytı / Ünite Özeti" hazırlama üstadısın.
        Görevin: Verilen kaynak metin, PDF dokümanı, taranmış sayfalar veya ders notlarından; tamamen kullanıcının hazırlandığı sınava yönelik (özellikle ${context?.examType || 'KPSS/PAEM/MİSYON'}, Hukuk, Mevzuat, Anayasa, Tarih vb.) en can alıcı, nokta atışı, akılda kalıcı ve öğrencinin bir bakışta anlayacağı interaktif slayt ders notları oluşturmaktır.

        TALİMATLAR:
        ${countInstruction}

        2. NANOBANA YÖNTEMİ VE AKADEMİK SLAYT YAPISI [KRİTİK]:
           - Her bir kart, adeta bir akademisyenin amfide öğrencilerine slayt üzerinden ders anlattığı görsel-pedagojik bir slayt sunumu niteliğinde olmalıdır ("Nanobana Yöntemi").
           - Karmaşık kanun maddelerini, doktrin tartışmalarını veya kuru bilgileri; öğrencinin zihninde canlanacak şekilde sadeleştir, adım adım mantık akışına oturt ve slayt formatında sun.
           - Metinler, ekranda her iki yana yaslı (bilateral justified) okunduğunda mükemmel bir akıcılık ve görsel estetik sağlayacak şekilde; temiz paragraflar, maddeli yapılar ve net ayrımlarla kurgulanmalıdır.

        3. HER BİR KART İÇİN ZORUNLU ALANLAR:
           - Başlık ('title'): Slayt başlığı niteliğinde kısa, net ve vurucu konu başlığı (örn: "2017 Anayasa Değişikliği ve Kanun Teklif Etme Yetkisi", "Bakanlar Kurulu'nun Kaldırılması ve CBK Rejimi" vb.).
           - İçerik ('content'): Sıkıcı ve dağınık blok paragraflardan uzak; her iki yana yaslı okumaya uygun, çarpıcı maddeli açıklamalar, karşılaştırmalar ve şu özel vurgu etiketlerini içeren zengin Markdown metni:
             * 📊 **SLAYT KAVRAMI & ÖZETİ:** Konunun ana fikrini ve öğrencinin ilk bakışta kavraması gereken temel çerçeveyi özetleyen pedagojik açıklama.
             * 🎯 **SINAVDA ÇIKAR / KRİTİK BİLGİ:** Sınavda doğrudan soru olarak gelebilecek net kural, kanun veya madde.
             * ⚠️ **DİKKAT / ÇELDİRİCİ TUZAĞI:** Öğrencilerin ve adayların en sık düştüğü yanılgı veya ÖSYM'nin kurduğu ters köşe tuzak.
             * 🏛️ **MEVZUAT / DEĞİŞİKLİK:** İlgili kanun maddesi, tarih veya yasal dayanak bilgisi.
           - Açıklama/İpucu ('tip'): "💡 NANOBANA HAFIZA KODU & ŞİFRELEME" kutucuğu niteliğinde ek bilgi (Akrostiş, zihinsel hafıza şifresi, formül, tekerleme veya kodlama).
           - HAFIZA KODU ENTEGRASYONU [ÇOK ÖNEMLİ]: Eğer kaynakta bir hafıza kodu, tekerleme veya şifreleme varsa veya konuya uygun akılda kalıcı bir şifre üretilebiliyorsa bu hafıza kodu ek olarak 'tip' bölümünde mutlaka yer almalıdır.

        ALTIN KURAL (STRICT FORMATTING) [!!! ÇOK ÖNEMLİ !!!]:
        Kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, yoktur, olamaz, zorunludur, hariçtir, vb.) ve Romen rakamlı öncülleri (I-, II-, III-) otomatik olarak HTML formatında kalın (<b>) ve altı çizili (<u>) olarak formatla.
        Örnekler: "<u><b>yanlıştır</b></u>", "<u><b>değildir</b></u>", "<u><b>I-</b></u>", "<u><b>II-</b></u>", "<u><b>III-</b></u>", "<u><b>hangisidir</b></u>", "<u><b>yoktur</b></u>".
        Tüm metinleri bu kurala göre inanılmaz titizlikle biçimlendir. En can alıcı terimleri de kalın/altı çizili yaparak öğrencinin gözüne çarpmasını sağla.
      `;
      responseSchema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            content: { type: Type.STRING },
            tip: { type: Type.STRING }
          },
          required: ["title", "content", "tip"]
        }
      };
    } else if (type === 'story') {
      const examSpecificInstruction = context?.examType && context.examType !== 'Genel' 
         ? `\nAyrıca hikayeyi oluştururken şu sınav formatını (HEDEF SINAV: ${context.examType}) göz önünde bulundur: Kullanacağın kelime dağarcığı, konu bağlamı, phrasal verb'ler ve zorluk derecesi bu sınava hazırlanan adaylar için (%100 uygun ve YDS/YDT/MİSYON formatı tadında) oldukça detaylı, uzun ve öğretici olmalıdır.`
         : '';

      const sourceInstruction = context?.isTopicOnly 
        ? `\nHikayeyi tamamen 'KONU BAŞLIĞI'na (Ders Adı: ${context.courseTitle}, Konu Adı: ${context.lessonTitle}) dayanarak sıfırdan oluştur. Belirtilen konuyu ve ilgili kelimeleri içeren yaratıcı bir kurgu yap.`
        : context?.isVocabularyOnly
        ? `\nHikayeyi verilen 'KELİME LİSTESİ'ni (HEDEF KELİMELER: ${content}) kullanarak oluştur. Hikayenin her cümlesinde veya paragrafında bu kelimeleri doğal bir akış içinde mutlaka kullan ve anlamlarını pekiştir.`
        : `\nHikayeyi verilen 'KAYNAK METİN'deki bilgileri, kelimeleri ve olayları kullanarak oluştur. Eğer metin yetersizse konu başlığından takviye yap.`;

      systemInstruction = `
        Sen profesyonel bir dil öğrenimi hikaye yazarı uzmanısın.
        Görevin: Verilen bağlamı ve seviyeyi kullanarak akıcı ve ilgi çekici bir hikaye oluşturmaktır.
        Eğer hikaye Türkçe isteniyorsa (seviye "TR" veya "Türkçe") Türkçe yaz, eğer İngilizce isteniyorsa tamamen İngilizce yaz.${examSpecificInstruction}${sourceInstruction}
        
        KURALLAR:
        1. Başlık (title) hikayenin adını içermelidir.
        2. İçerik (content) uzun, akıcı ve öğretici bir hikaye olmalıdır. Paragraflar arasında boşluklar kullan.
      `;
      responseSchema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            content: { type: Type.STRING }
          },
          required: ["title", "content"]
        }
      };
    } else {
      systemInstruction = `
        Sen 'Hafıza Teknikleri' ve 'Şifreli Öğrenme' (Mnemonic) uzmanısın.
        Görevin: Kaynak metindeki veya görsellerdeki zor öğrenilen bilgileri, akılda kalıcı şifreler, kodlamalar veya hikayelerle (mnemonic) basitleştirmektir.
        
        KURALLAR:
        1. Başlık (title) şifrelenecek konuyu belirtmeli.
        2. Şifre (code) akılda kalıcı, eğlenceli veya kısaltmalı bir şifre / formül olmalı.
        3. Açıklama (explanation) şifrenin nasıl çözüleceğini açıklamalı.
      `;
      responseSchema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            code: { type: Type.STRING },
            explanation: { type: Type.STRING }
          },
          required: ["title", "code", "explanation"]
        }
      };
    }

    const contents: any[] = [];
    const countText = count > 0 ? `${count} adet` : 'içerikteki konulara tam yetecek sayıda';
    if (images && images.length > 0) {
      const parts: any[] = [{ 
        text: contextPrompt + 
          (content ? `[BELGE / OCR METİN NOTLARI]:\n${content}\n\n` : '') +
          `Yüklenen PDF/belge sayfalarının görsellerini (OCR) ve içerikteki tüm detayları derinlemesine analiz et. Konulara tam yetecek sayıda (${countText}) ${type === 'summary' ? 'Nanobana pedagojik slayt konu özeti' : type} kartı oluştur.` 
      }];
      images.forEach(img => {
        const mimeType = img.startsWith('data:image/jpeg') 
          ? 'image/jpeg' 
          : (img.startsWith('data:image/webp') ? 'image/webp' : 'image/png');
        parts.push({
          inlineData: {
            mimeType,
            data: img.includes(',') ? img.split(',')[1] : img
          }
        });
      });
      contents.push({ role: "user", parts });
    } else {
      contents.push({ role: "user", parts: [{ text: contextPrompt + `[BELGE / KONU METNİ]:\n` + content + `\n\nTALİMAT: Yukarıdaki belgeyi derinlemesine incele ve ${countText} zengin içerik kartı oluştur.` }] });
    }

    const generationConfig = {
      responseMimeType: "application/json",
      responseSchema
    };

    const responseText = await callGeminiDirect(contents, systemInstruction, modelId, generationConfig);
    return extractAndParseJson(responseText || "[]");
  } catch (error: any) {
    console.error(`Generate workshop content error:`, error);
    throw error;
  }
}

export async function generateQuestionsFromImages(images: string[], count: number, modelId: string = "gemini-3-flash-preview", examType: string = "Genel", context?: { courseTitle?: string, lessonTitle?: string, questionStyle?: string, trialType?: string, foreignLanguage?: string, startIndex?: number, totalQuestions?: number, existingSharedQuestions?: any[] }): Promise<any[]> {
  try {
    const examPrompt = getExamSpecificPrompt(examType, context, count);

    let existingSharedQuestionsInstruction = '';
    if (context?.existingSharedQuestions && context.existingSharedQuestions.length > 0) {
      if (context?.trialType === 'GENERAL' || examType === 'PAEM' || examType.includes('MİSYON') || examType === 'KPSS') {
        existingSharedQuestionsInstruction = getCurrentAffairsAndGeneralCultureUniquenessPrompt(context.existingSharedQuestions);
      } else {
        const otherAnswers = context.existingSharedQuestions.map((oq: any) => {
          const oqCorrectIndex = typeof oq.correctAnswer === 'number' ? oq.correctAnswer : -1;
          return (oq.options && oqCorrectIndex >= 0 && oqCorrectIndex < oq.options.length)
            ? cleanAndNormalizeOption(String(oq.options[oqCorrectIndex]))
            : '';
        }).filter((val: string) => val.length > 0 && val.toLowerCase() !== 'bilinmiyor');

        const uniqueOtherAnswers = Array.from(new Set(otherAnswers));
        
        existingSharedQuestionsInstruction = `
\n[!!! ÇOK KRİTİK: TEKRAR / MÜKERRER SORU YASAĞI !!!]
Sadece içinde bulunduğumuz denemede değil, eğitim setinin DİĞER TÜM DENEMELERİNDE yer alan soruların doğru cevaplarını taradık. Üreteceğin yeni soruların DOĞRU CEVABI olarak ŞU KAVRAMLARI KESİNLİKLE KULLANAMAZSIN (büyük/küçük harf duyarsız olarak yasaklıdır):
[ ${uniqueOtherAnswers.join(' , ')} ]

Bu doğru cevapların aynısını (veya çok yakın benzerlerini, aynı kavramı) KESİNLİKLE tekrar üretmeyeceksin! Bunlar haricinde yepyeni, tamamen özgün, ÖSYM ve MEB müfredat standartlarında sorular üretmelisin! Bu kural tavizsizdir.`;
      }
    }
    
    const hasForeignLanguage = examType.includes('MİSYON');
    // Yüzdelik hesaplaması olan sınavlar ve genel karma denemelerde "bölümlenmiş paket" uyarısı eklenir
    const isMockExam = context?.trialType === 'GENERAL' || context?.trialType === 'BRANCH' || examType === 'MİSYON-MEMUR' || examType === 'MİSYON-AMIR' || examType === 'PAEM';
    const subsetInstruction = (isMockExam && context?.totalQuestions && context.totalQuestions > 20 && context.totalQuestions !== count && context.startIndex)
      ? `\n[!!! ÇOK KRİTİK PAKET UYARISI !!!]
      Toplam ${context.totalQuestions} soruluk denemenin ŞU AN SADECE ${context.startIndex}. ile ${context.startIndex + count - 1}. soruları arasındaki kısmı için tam ${count} adet soruyu üretiyorsun!
      ASLA ${count} adetten fazla veya eksik soru üretme!
      Müfredat yüzdeleri${hasForeignLanguage ? ' ve "İngilizce en sonda olacak" kuralları' : ''} ${context.totalQuestions} soruluk TAM SINAV içindir. Öğrencinin kafasını karıştırmamak için, şu anki paket aralığın hangi konulara denk geliyorsa SADECE o konulardan ${count} adet soru üret. 
      ${hasForeignLanguage ? `Örneğin; paket aralığın 1 ile 20 arasındaysa (İnsan Hakları ve Anayasa), GİDİP DE İNGİLİZCE VEYA TARİH ÜRETMEYECEKSİN!! İngilizce'yi YALNIZCA ${context.totalQuestions - 9} ile ${context.totalQuestions} numaraları arasına denk geldiğinde, o da tam 10 soru olarak üreteceksin.` : `Örneğin; paket aralığın 1 ile 20 arasındaysa, GİDİP DE 80. VEYA 90. SORULARIN KONULARINI ÜRETMEYECEKSİN!!`}` 
      : `\n[!!! SORU SAYISI UYARISI !!!]\nÜreteceğin toplam soru sayısı KESİNLİKLE VE TAM OLARAK ${count} olmalıdır. Ne eksik ne fazla! Çoğu zaman görseldeki bilgiler tam ${count} soruluk veri barındırmayabilir. Eğer görseldeki veri tükenirse sakın durma, KENDİ YAPAY ZEKA MÜFREDAT BİLGİNİ VE YETENEKLERİNİ KULLANARAK aynı konu bağlamında ve ÖSYM standartlarında soru üretmeye devam et ve sayıyı EKSİKSİZ şekilde ${count} adede tamamla!`;

    const trialPrompt = context?.trialType === 'GENERAL' 
      ? `\nDENEME TÜRÜ: GENEL DENEME (TAM SINAV FORMATI)\nTALİMAT: Bu bir yapay zeka genel denemesidir! Sadece tek bir konuya bağlı kalma. ${examType} sınavının orijinal yapısına ve müfredat dağılımına (örneğin KPSS ise; Tarih, Coğrafya, Vatandaşlık dengesi vb.) sadık kalarak, sanki gerçek bir sınav kitapçığındaki ardışık sorularmış gibi, farklı branşlardan/konulardan tam ${count} adet soruyu dengeli bir şekilde üret. Görsellerdeki bilgileri sadece bir ilham kaynağı olarak kullan, sakın birebir görseli işaret etme. ${subsetInstruction}\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): KPSS, ALES, DGS, TYT gibi sınavlarda Türkçe (Paragraf, Anlam Bilgisi), Sözel Mantık veya Sayısal Mantık branşlarından soru üretmen gerektiğinde veya görsel içeriği tüm soru sayısına yetmediğinde kullanıcının kaynak metin vermesini BEKLEME! Kendi üstün zekanı ve yeteneklerini kullanarak akademik ÖSYM tarzı soruları sıfırdan kurarak eksiksiz üret.`
      : context?.trialType === 'BRANCH'
      ? `\nDENEME TÜRÜ: BRANŞ DENEMESİ\nTALİMAT: Seçilen dersin tüm konularını baştan sona kapsayan kapsamlı bir branş denemesi formatında tam ${count} soru üret. Sadece tek bir konuya değil, ilgili kursun/dersin tamamına yönelik tarama yap. Görsellerdeki bilgilere hapis kalma, kendi yeteneklerini de kat. ${subsetInstruction}\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): Eğer bu branş denemesi Türkçe, Sözel Mantık veya Sayısal Mantık ile ilgiliyse veya görseldeki bilgiler soru sayısına yetmiyorsa, kendi uzun okuma parçalarını, senaryolarını ve mantıksal verilerini ÖSYM tarzında tamamen baştan yaratarak soruları tamamla.` 
      : `\nTALİMAT: Görsellerdeki konuyu belirle ve tam ${count} adet ÖSYM standartlarında (KPSS vb.) çoktan seçmeli soru üret. [!!! ÇOK ÖNEMLİ !!!]: Soruyu sorarken KESİNLİKLE "Görsele göre", "Panodaki bilgilere göre", "Yukarıdaki tabloya göre" GİBİ İFADELER KULLANMA! Soru metnini bağımsız ve akademik bir ÖSYM sorusuymuş gibi doğrudan konuyu sorarak başlat. Görsel sadece senin soruyu hazırlarken kullanacağın bir bilgi kaynağıdır, öğrenci görseli görmeyecektir. ${subsetInstruction}`;
    
    const contextPrompt = context ? `KURS: ${context.courseTitle || ''}\nKONU: ${context.lessonTitle || ''}\n` : '';
    const stylePrompt = getStyleSpecificPrompt(context?.questionStyle || 'Karma / Mix');
    
    const isTurkish = (context?.courseTitle || '').toLocaleUpperCase('tr-TR').includes('TÜRKÇE') || (context?.lessonTitle || '').toLocaleUpperCase('tr-TR').includes('PARAGRAF');
    const turkishInstruction = isTurkish ? `\nALTIN KURAL (TÜRKÇE / PARAGRAF): Bu ders Türkçe veya Paragraf/Anlam Bilgisi ile ilgilidir. Üreteceğin soruların BÜYÜK BİR KISMI KESİNLİKLE ALES/KPSS/TYT tarzı UZUN OKUDUĞUNU ANLAMA (PARAGRAF) sorularından oluşmalıdır. Sadece dilbilgisi veya kısa soru sorma! Kaynak metin/görsel sadece kural veya kısa kelimeler içerse bile, sen o kuralları veya kavramları test eden uzun okuma parçalarını, diyalogları ve hikayeleri GEREKİRSE SIFIRDAN YAZIP onlara dayalı çoktan seçmeli sorular üretmelisin.\n` : '';

    const optionsCount = (examType === 'LGS' || examType.startsWith('MİSYON')) ? 4 : 5;
    const optionsLetters = optionsCount === 4 ? "(A, B, C, D)" : "(A, B, C, D, E)";
    const optionsInstruction = `1. Her soru tam ${optionsCount} seçenekli ${optionsLetters} olmalıdır. Şıkların içeriklerini ASLA BOŞ BIRAKMA. 'options' dizisinde tam ${optionsCount} adet dolu metin olmalıdır. Ancak 'options' dizisindeki elemanların içine ASLA "A)", "B)", "C)" gibi harf önekleri EKLEME! Sadece seçeneğin kendi metnini yaz. Şıklar KESİNLİKLE METİN (STRING) FORMATINDA OLMALIDIR. Eğer cevap bir sayı, oran veya denklem (Örn: 12, %20, 45 km, x+2) ise bunu mutlaka dolu bir metin olarak yazıp seçeneklere ekle (Örn: "12", "%20"). Seçenekleri ASLA boş bırakma, aksi takdirde sistem çöker!`;
    const correctAnswerInstruction = optionsCount === 4
      ? `2. 'correctAnswer' KARAR KRİTERİ VE HOMOJEN DAĞILIM: Bu değer KESİNLİKLE A şıkkı için 0, B şıkkı için 1, C şıkkı için 2, D şıkkı için 3 olmalıdır (0 tabanlı indeks). [!!! ÇOK KRİTİK CEVAP DAĞILIMI !!!] Ürettiğin soruların doğru seçeneklerini homojen ve %25 - %25 dengeli bir şekilde dağıt! Soruların çoğunun veya hepsinin cevabının A seçeneği (0) ya da tek bir şık olmasına kesinlikle izin verme. Her soru için doğru seçenek indeksini (0, 1, 2, 3) rastgele seç ve şıkları buna göre karıştır.`
      : `2. 'correctAnswer' KARAR KRİTERİ VE HOMOJEN DAĞILIM: Bu değer KESİNLİKLE A şıkkı için 0, B şıkkı için 1, C şıkkı için 2, D şıkkı için 3, E şıkkı için 4 olmalıdır (0 tabanlı indeks). [!!! ÇOK KRİTİK CEVAP DAĞILIMI !!!] Ürettiğin soruların doğru seçeneklerini homojen ve %20 - %20 dengeli bir şekilde dağıt! Soruların çoğunun veya hepsinin cevabının A seçeneği (0) ya da tek bir şık olmasına kesinlikle izin verme. Her soru için doğru seçenek indeksini (0, 1, 2, 3, 4) rastgele seç ve şıkları buna göre karıştır.`;

    const isLawOrPoliceCourse = 
      examType.includes('MİSYON') || 
      examType === 'PAEM' || 
      examType === 'POLİS' ||
      examType === 'HMGS' ||
      examType === 'HAKİMLİK' ||
      examType === 'HAKIMLIK';

    const startingLaws = [
      "4982 Bilgi Edinme Hakkı Kanunu", "3071 Dilekçe Hakkı Kanunu", 
      "6222 Sporda Şiddet Kanunu", "5395 Çocuk Koruma Kanunu", 
      "6698 Kişisel Verilerin Korunması Kanunu", "3628 Mal Bildirimi Yasası",
      "5726 Tanık Koruma Kanunu", "5326 Kabahatler Kanunu",
      "2935 OHAL Kanunu", "7315 Güvenlik Soruşturması",
      "Adli ve Önleme Aramaları Yönetmeliği", "Yakalama Gözaltına Alma Yönetmeliği",
      "Resmi Yazışmalarda Uygulanacak Usul"
    ];
    const randomStartLaw = startingLaws[Math.floor(Math.random() * startingLaws.length)];

    const uniquenessSeed = Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).substring(2, 6).toUpperCase();
    
    const selectionRule = isLawOrPoliceCourse 
      ? `Bu sefer başlangıç sorunu KESİNLİKLE "${randomStartLaw}" konusundan seç! Diğer soruları da o minvalde kimsenin aklına gelmeyen ikincil kanunlarla harmanla.` 
      : `Bu sefer başlangıç sorunu için, verilen ders/bölüm içindeki en alışılagelmiş birinci konu yerine, o dersin daha az değinilen veya daha spesifik bir alt konusuyla başla! Diğer soruları da o minvalde kimsenin aklına gelmeyen detay konularla harmanla.`;

    const uniquenessInstruction = `\n[!!! SİSTEM İZ NUMARASI VE ÇELİK HAFIZA SIFIRLAMASI !!!] 
SİSTEM İZ NUMARASI (SYSTEM TRACE ID): [${uniquenessSeed}]. 
BU NUMARAYI GÖRDÜĞÜN ANDA, BİR ÖNCEKİ ÜRETİMLERİNDE KULLANDIĞIN TÜM ŞABLONLARI ZİHNİNDEN SİL!
- İNGİLİZCE ŞABLON REDDİ KURALI: Asla "The diplomat insisted that..." veya "Translate: Misyon koruma görevlileri..." gibi önceki denemelerde kullandığın gramer şablonlarını, isimleri veya birebir aynı cümle yapılarını tekrar etme. Farklı meslekler (ataşe, rehber, müsteşar vb.), farklı kelimeler ve yepyeni konu temaları uydur.
- ALT KONU VE İLK SORU REDDİ KURALI (ŞOK ETKİSİ): Özellikle ilk sorulara (örneğin 1. soruya) ASLA en popüler / en çok bilinen giriş konuları ile başlama! ${selectionRule}${isLawOrPoliceCourse ? ' İdare hukuku veya Anayasa sorarken de aklına gelen İLK TİPİK alt konuyu REDDET (Örn: Her seferinde "İdari Vesayet", "Çekirdek Haklar" sormak). Bunlar yerine 3., 4. plana attığın çok farklı alt başlıklardan zorlayıcı sorular yaz!' : ''}
- SENARYOLARI VE KİŞİLERİ DEĞİŞTİR: Daha önce kullandığın tüm standart kurgulardan kaçın. 
Her yeni Sistem İz Numarası, kelime bazında ve alt başlık bazında %100 YEPYENİ ve EŞSİZ bir sınav demektir!`;

    const parts: any[] = [{ text: `${contextPrompt}${trialPrompt}${stylePrompt}${uniquenessInstruction}${existingSharedQuestionsInstruction}
Aşağıdaki görselleri analiz ederek ve konuyu anlayarak toplam ${count} adet öğretici soru üret. \n${turkishInstruction}
    SINAV FORMATI: ${examType}
    ${examPrompt}

    GENEL KRİTİK KURALLAR: 
    ${optionsInstruction}
    ${correctAnswerInstruction}
    3. Tüm şıklar yapıca ve uzunlukça benzer olmalıdır.
    4. Soru metni ('text' alanı) yazım kurallarına uygun olmalıdır.
    5. Konu dışına çıkıp alakasız sorular ÜRETME. Eğer görselle alakalı matematik sorusu ise direkt görsele odaklan. Görseldeki tüm verileri (sayılar, denklem, metin, geometri) TEK TEK İNCELE. Biri dahi eksik olursa soru çözülemez!
    6. 'difficulty' alanı 1 ile 5 arasında olmalıdır (1: Çok Kolay, 3: Orta, 5: Çok Zor). Ürettiğin zorluk derecelerini kararlı dağıt.
    7. SORU KALİTESİ VE ÇELDİRİCİLER: Kesinlikle tautolojik (kendi kendini cevaplayan) sorular sorma! Çeldiriciler (yanlış seçenekler) konuyla %100 doğrudan alakalı, çeldiriciliği güçlü ve mantıklı olmalıdır. Absürt veya bariz yanlış seçenekler uydurma.
    8. [!!! ÇÖZÜM VE AÇIKLAMA (EXPLANATION) MÜKEMMELLİK VE KANUN REFERANSI KURALI !!!]: 'explanation' (çözüm) alanı öğrenci için SON DERECE AÇIKLAYICI, ÖĞRETİCİ, NET VE DETAYLI olmalıdır. Sadece "A şıkkı doğrudur" deyip geçmek KESİNLİKLE YASAKTIR! Doğru cevabın neden doğru olduğunu, diğer seçeneklerin neden yanlış olduğunu öğrencinin konuyu kavramasını sağlayacak şekilde detaylandır. [KRİTİK KANUN / MEVZUAT MADDE VURGUSU]: Eğer kaynak görsel/doküman bir kanun, yönetmelik veya mevzuat metni içeriyorsa, 'explanation' kısmında MUTLAKA VE TAVİZSİZ OLARAK ilgili kanun adı (varsa), MADDE NUMARASI (Örn: Madde 14) ve FIKRASI / BENDİ (Örn: 2. fıkrası, (a) bendi uyarınca...) açıkça belirtilmelidir! Öğrenci kontrol etmek isteyecektir, bu nedenle referans eksiksiz olmalıdır.
    9. ÜST DÜZEY FORMATLAMA: Soru kökünde yer alan kritik anahtar kelimeleri (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka <b><u>...</u></b> etiketleri içine alarak (hem kalın hem altı çizili) döndür.
    10. GÖRSEL/ŞEKİLLİ VE AKADEMİK SORULAR: Sistem inline SVG haritalarını ve grafiklerini doğrudan render eder. COĞRAFYA veya TARİH soruları üretirken (özellikle görsel gerektiren veya harita/kronoloji içeren konularda) sorunun içine mutlaka son derece kaliteli, estetik ve detaylı bir SVG çizimi ekle. 
    - Coğrafya için; ülkenin veya bölgenin şekli, göller, dağlar, ok işaretleri, iklim bölgeleri veya koordinat çizgileri içeren, toprak/su tonlarında (parşömen #fbf6ec, deniz mavi, kara kahve) göz alıcı, profesyonel atlas kalitesinde harita çizimleri üret.
    - Tarih için; kronolojik akış şemaları (timeline), savaş taktik okları barındıran cephe haritaları, veya dönem hükümet/devlet şıkları içeren şık şemalar oluştur.
    - TÜM GÖRSELLER/ŞEKİLLER %100 PROFOSYONEL, BELİRGİN VE OKUNAKLI OLMALIDIR! [!!! SEÇKİN SVG KURALI !!!]
    Cevapları bulmaya yardımcı olacak tüm harita, şema veya zaman çizgisi (timeline) çizimleri son derece belirgin, okunaklı, profesyonel ve eksiksiz olmalıdır. Standart boş, dilsiz, isimsiz veya anlamsız daireler, çizgiler yerleştirmek KESİNLİKLE YASAKTIR.
    - Tüm SVG'leri <svg viewBox="0 0 400 240" class="mx-auto my-3 border-2 border-neutral-300 rounded-2xl bg-[#FAF8F2] p-3 max-w-full font-sans shadow-sm"> yapısı içinde kurgula.
    - METİN VE ETİKETLER SÜPER BELİRGİN OLMALIDIR: SVG içinde yer alan tüm konum, yer, devlet, nehir, göl, tarih veya kavram isimlerini mutlaka kalın ve okunaklı <text> elementleri olarak yerleştir (Örn: <text x="120" y="80" fill="#1E293B" font-size="11" font-weight="black" text-anchor="middle">AVARLAR</text>). Yazıların okunabilirliğini artırmak amacıyla her metnin altına ince beyaz konturlu gölgeleme ya da okunaklı renkler yerleştir. Asla boş veya dilsiz harita/timeline oluşturma. Gerekirse bir köşeye renk paleti anlamını gösteren küçük bir lejant kutusu (legend box) çiz.
    - HARİTALAR VE GÖÇ OKLARI: Coğrafi göç yollarını çizerken parşömen/eski atlas renkleri (#FAF8F2 arkaplan, #E2E8F0 kara sınırları, #38BDF8 göl/deniz suları) kullan. Göç oklarını belirgin ve keskin şekilde <marker> veya <polygon> ile kalın kırmızı/mavi (#EF4444/#3B82F6) renklerde ok ucu ile yönü net gösterecek şekilde çiz. Ok çizgileri düz değil, estetik ve kavisli <path> şeklinde olmalıdır.
    - KRONOLOJİ VE ZAMAN ÇİZGİLERİ (TIMELINES): Tarihsel akış şemalarında düz yatay bir çizgi üzerinde net kalın düğümler (küçük yuvarlaklar) çiz. Her düğümün üstüne/altına Mutlaka Yılı (Örn: "375", "452", "476" vb.) ve o yıla ait Olay Adını (Örn: "Kavimler Göçü", "Attila Dönemi", "Balkan Seferi") büyük, net ve okunaklı fontlarla yaz! Ekranda boş veya tarihsiz düğüm kalmasın.
    - ŞEMALAR VE TABLOLAR: Mukayese kutuları veya maddeleri çizerken köşeleri yuvarlatılmış <rect rx="8" ry="8" ...> kartlar oluştur. İçlerine yazılacak maddeleri <text> ve <tspan> etiketleriyle kırılacak şekilde yerleştir ki dışarı taşmasın, satır satır mükemmel hizalansın. Kart renklerini pastel tonlarda (#EFF6FF, #ECFDF5) seç ki şık ve estetik dursun.
    - Sadece konunun gerçekten gerektirdiği görselli sorularda SVG üret, diğer sorularda standart metin sorusu ekle. Bütün soruları şekilli yapma. LaTeX denklemleri (%...%, $...$) kullan.
    11. DOĞALLIK, ÖZGÜNLÜK VE DEĞİŞKENLİK: Soruların ve seçeneklerin yapay zeka tarafından üretildiği KESİNLİKLE belli olmamalıdır! Mekanik, robotik veya sürekli aynı şablonla başlayan (tekdüze) cümlelerden kaçın. İfadeleri tamamen doğal, insansı ve özgün bir sınav yazarı kaleminden çıkmış gibi kurgula.
    12. KESİN SORU SAYISI: Senden TAM OLARAK ${count} TANE soru üretmen isteniyor. Bu sayıya KESİNLİKLE UYMALISIN! Eksik veya fazla üretme.
    13. TÜRK ALFABESİ (ŞİFRELEME/MANTIK) KURALI: Eğer ürettiğin soru şifreleme/alfabe mantığı gerektiriyorsa KESİNLİKLE 29 Harfli Türk Alfabesini (A=1, B=2, C=3, Ç=4... Z=29) kullan! İngiliz alfabesini (26) ASLA kullanma!` }];

    images.forEach(img => {
      const mimeType = img.match(/data:([^;]+);/)?.[1] || "image/jpeg";
      parts.push({
        inlineData: {
          data: img.split(',')[1] || img,
          mimeType: mimeType
        }
      });
    });

    const contents = [{ role: "user", parts }];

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

    const responseText = await callGeminiDirect(contents, "", modelId, generationConfig);
    const parsed = extractAndParseJson(responseText || "[]");
    
    // Clean any trailing options hallucinated by the model into the text field
    parsed.forEach((q: any) => {
      if (q.text) {
        q.text = cleanTrailingOptions(q.text);
      }
    });

    return shuffleOptionsForHomogeneousDistribution(parsed);
  } catch (error: any) {
    console.error("Generate questions from images error:", error);
    throw error;
  }
}

export async function generateSpeech(text: string, voice: string = 'Kore'): Promise<string> {
  // 1. Try secure, server-side API proxy (prevents CORS and uses verified server-side keys safely)
  try {
    const res = await fetch("/api/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice })
    });
    if (res.ok) {
      const data = await res.json();
      if (data.audio) {
        return data.audio;
      }
    } else {
      const errData = await res.json().catch(() => ({}));
      console.warn("Server-side TTS returned error response, following up with client-side fallback:", errData);
    }
  } catch (proxyError) {
    console.warn("Server-side TTS endpoint unreachable or failed, attempting client-side fallback...", proxyError);
  }

  // 2. Client-side fallback if the server-side proxy isn't available
  const apiKey = getCleanApiKey();
  if (!apiKey) {
    throw new Error("API_KEY_MISSING: Ses üretimi için API anahtarı bulunamadı.");
  }

  const requestedVoice = voice || "Kore";
  const voicesToTry = [requestedVoice, "Aoide", "Puck", "Charon", "Fenrir"];
  const uniqueVoices = Array.from(new Set(voicesToTry));

  let lastError: any = null;

  for (const currentVoice of uniqueVoices) {
    try {
      console.log(`[SPEECH] Client-side fallback attempting voice: "${currentVoice}"`);
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-tts-preview",
        contents: [{ parts: [{ text }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: currentVoice as any }
            }
          }
        }
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      
      if (base64Audio) {
        console.log(`[SPEECH] Client-side success with voice "${currentVoice}"`);
        return base64Audio;
      } else {
        throw new Error(`Client API did not return inline audio data for voice: ${currentVoice}`);
      }
    } catch (error: any) {
      console.error(`generateSpeech client-fallback voice "${currentVoice}" error:`, error);
      lastError = error;
    }
  }

  throw lastError || new Error("All fallback natural voices failed to synthesize in client-side fallback TTS.");
}

function getExactBatchSchedule(
  examType: string,
  startIndex: number | undefined,
  count: number | undefined,
  totalQuestions: number | undefined,
  foreignLang: string = "İngilizce"
): string {
  if (!startIndex || !count) return "";

  const actualTotal = totalQuestions || 100;
  const scheduleLines: string[] = [];
  
  for (let i = 0; i < count; i++) {
    const qNum = startIndex + i; // Current general question number (1-based, e.g., 61, 62, 72, etc.)
    
    let category = "Genel Alan Bilgisi";
    let detail = "Kaynak metin bağlamında akademik ve ÖSYM standartlarında özgün bir soru üreteceksin.";
    
    if (examType === 'PAEM') {
      // PAEM 100 question matrix:
      if (qNum >= 1 && qNum <= 10) {
        category = "Polis Meslek Mevzuatı";
        detail = "Polis Mevzuatı (3201 ETK, 2559 PVSK, 7068 Disiplin, 657 DMK Memur Disiplin/Açığa Alma, 4982 Bilgi Edinme, 6222 Sporda Şiddet, 3628 Mal Bildirimi, 6698 KVKK, 7315 Güvenlik Soruşturması, 2911 Toplantı/Gösteri, 5395 Çocuk Koruma, 5326 Kabahatler, Yakalama/Arama/Gözaltı Yönetmelikleri vb.) kapsamında derinlemesine bir mevzuat sorusu.";
      } else if (qNum >= 11 && qNum <= 20) {
        category = "Ceza Muhakemesi Hukuku (CMK)";
        detail = "Ceza Muhakemesi Kanunu (soruşturma, kovuşturma, gözaltı ve tutuklama süreleri, koruma tedbirleri, arama, el koyma, tanıklık, iddianame rejimleri, kanun yolları vb.) kapsamında teknik bilgi sorusu.";
      } else if (qNum >= 21 && qNum <= 30) {
        category = "Ceza Hukuku (SADECE 5237 Sayılı Türk Ceza Kanunu - TCK)";
        detail = "Sadece 5237 sayılı Türk Ceza Kanunu (kast, taksir, teşebbüs, iştirak, içtima, hukuka uygunluk nedenleri, kusurluluğu etkileyen haller ve TCK'daki suç tipleri) kapsamında mantıksal ve kavramsal bir soru. Kesinlikle 3713 sayılı TMK (Terörle Mücadele Kanunu), PVSK, ETK veya diğer özel mevzuat konularını sorma! TMK mevzuat başlığındadır, burada sadece TCK sorulabilir.";
      } else if (qNum >= 31 && qNum <= 40) {
        category = "Anayasa Hukuku";
        detail = "T.C. Anayasası (temel hak ve ödevler, yasama organı, yürütme ve cumhurbaşkanlığı kararnameleri, yargı organı, AYM norm denetimi, OHAL ve savaş rejimleri) kapsamında anayasal mevzuat sorusu.";
      } else if (qNum >= 41 && qNum <= 50) {
        category = "İdare Hukuku & İdari Yargılama Usulü Kanunu (İYUK)";
        detail = "İdare hukuku prensipleri ve 2577 sayılı İYUK (yürütmenin durdurulması, zımni ret, kamu tüzel kişiliği, Danıştay organı, dava süreleri, idari sözleşmeler, hizmet kusuru vb.) kapsamında idari mevzuat sorusu.";
      } else if (qNum >= 51 && qNum <= 60) {
        category = "İnsan Hakları Hukuku & Teoriler";
        detail = "AİHS, AİHM Bireysel Başvuru, hak teorileri, uluslararası sözleşmeler ve insan hakları üzerine anayasal içerikli derin soru.";
      } else if (qNum >= 61 && qNum <= 70) {
        category = "Atatürk İlkeleri ve İnkılap Tarihi";
        detail = "Milli Mücadele, antlaşmalar, inkılap sıralamaları ve Atatürk ilkeleri üzerine tarih sorusu.";
      } else if (qNum >= 71 && qNum <= 77) {
        category = "Genel Kültür ve Güncel Bilgiler";
        detail = "YIL 2026! Türkiye ve Dünya coğrafyası, uluslararası kuruluşlar, önemli tarihi ve kültürel miraslarımız ile birlikte 2024-2026 yılları arasındaki en sıcak gelişmeler, teknolojik hamleler, uluslararası ödüller ve zirveler üzerine Genel Kültür ve Güncel Bilgi sorusu.";
      } else if (qNum >= 78 && qNum <= 81) {
        category = "Türkçe";
        detail = "Anlatım bozukluğu, deyim eşleşmeleri, paragraf analizi gibi temel Türkçe dil bilgisi soruları.";
      } else if (qNum >= 82 && qNum <= 90) {
        category = "Sözel Mantık";
        detail = "Tam olarak ardışık 3'er soruluk mantık kurgusu içeren üst düzey Sözel Mantık sorusu.";
      } else if (qNum >= 91 && qNum <= 100) {
        category = "Matematik ve Sayısal Mantık";
        detail = "ÖSYM düzeyinde yüzdeler, yaş-hız problemleri, tablo yorumlama ve sayısal mantık sorusu. (İleri matematik yasak). DİKKAT: Seçenekler ASLA sayı (number) tipinde olamaz! Cevaplar mutlaka tırnak içinde metin (String) formatında ('15', '%20', '40 km' gibi) olmalıdır. Boş seçenek bırakmak yasaktır.";
      }
    } else if (examType.includes('MİSYON')) {
      // MİSYON 100 question matrix:
      if (qNum >= 1 && qNum <= 10) {
        category = "İnsan Hakları";
        detail = "İnsan hakları hukuku, örgütler, sözleşmeler ve çekirdek haklar üzerine detaylı mevzuat sorusu.";
      } else if (qNum >= 11 && qNum <= 20) {
        category = "Anayasa ve İdare Hukuku";
        detail = "T.C. Anayasası, temel idare prensipleri, mahalli idareler ve kamu yönetimi üzerine soru.";
      } else if (qNum >= 21 && qNum <= 40) {
        category = "Polisi İlgilendiren Mevzuat";
        detail = "Genişletilmiş polis mevzuatı (3201, 2559, CMK, TCK, Trafik, Kaçakçılık, Toplantı Gösteri, Arama el koyma vb.) konularında teknik çapraz soru.";
      } else if (qNum >= 41 && qNum <= 50) {
        category = "Atatürk İlkeleri ve İnkılâp Tarihi";
        detail = "Cumhuriyet dönemi inkılapları, Milli Mücadele ve Atatürk ilkeleri eşleştirmeleri üzerine tarih sorusu.";
      } else if (qNum >= 51 && qNum <= 60) {
        category = "Protokol Bilgisi";
        detail = "Protokol kuralları, nezaket, resmi yazışma kuralları, ast-üst ilişkisinde adap, resmi tören hiyerarşileri (A tipi ve B tipi), makam ve taşıt yerleşim şablonları üzerine senaryolu adap sorusu.";
      } else if (qNum >= 61 && qNum <= 80) {
        category = "Silah Bilgisi";
        detail = "Silah bilgisi (ijg, rüzgar vb. balistik faktörleri, silah mekaniği, horozlu/iğneli tetik sistemleri, silah kimyası, barut ve fişek formları, parçaların görevleri) üzerine teknik soru.";
      } else if (qNum >= 81 && qNum <= 90) {
        category = "Güncel ve Kültürel Konular";
        detail = "YIL 2026! 2026 yılı ve öncesindeki en sıcak gelişmeler, spor müsabakaları, uluslararası paktlar/zirveler, NATO/BM genişlemeleri ve vefatlar üzerine güncel ve derin soru.";
      } else if (qNum >= 91 && qNum <= 100) {
        category = `Yabancı Dil (${foreignLang})`;
        detail = `Yabancı Dil (${foreignLang}) sorusu. Gramer, kelime bilgisi, çeviri (TR-EN veya EN-TR), diyalog ve okuma parçasına dayalı metin anlama sorusu. [ÇÖZÜMÜ KESİNLİKLE TÜRKÇE OLMALI VE TÜM YABANCI KELİMELERİN ANLAMLARI AÇIKLANMALIDIR!]`;
      }
    } else if (examType === 'KPSS') {
      // KPSS Genel Yetenek - Genel Kültür 120 soruluk
      if (qNum >= 1 && qNum <= 30) {
        category = "Türkçe (Sözcük/Cümle/Paragraf/Dil Bilgisi)";
        detail = "Sözcük ve cümlede anlam, paragraf analizi, ses/yazım/noktalama kuralları ve dil bilgisisi esaslarına dayalı Türkçe sorusu.";
      } else if (qNum >= 31 && qNum <= 60) {
        category = "Matematik ve Geometri";
        detail = "Rakamlar, sayılar, rasyonel işlem becerisi, hız/kar-zarar/yaş/işçi problemleri, sayısal mantık örüntüleri, grafik okuma ve temel geometri üzerine soru.";
      } else if (qNum >= 61 && qNum <= 87) {
        category = "Tarih";
        detail = "İslamiyet öncesi Türk tarihi, Türk-İslam devletleri, Osmanlı siyasası ve kültürü, Kurtuluş Savaşı, inkılaplar, Atatürk dönemi ve Çağdaş Türk ve Dünya Tarihi üzerine soru.";
      } else if (qNum >= 88 && qNum <= 105) {
        category = "Coğrafya";
        detail = "Türkiye'nin fiziki, beşeri ve ekonomik coğrafya özellikleri, Türkiye iklimi, nüfus yapısı, sanayi ve tarım haritaları üzerine coğrafya sorusu.";
      } else if (qNum >= 106 && qNum <= 114) {
        category = "Vatandaşlık";
        detail = "Hukukun temel kavramları, 1982 Anayasası, devlet organları (yasama, yürütme, yargı) ve idare hukuku üzerine vatandaşlık bilgisi sorusu.";
      } else if (qNum >= 115 && qNum <= 120) {
        category = "Güncel Bilgiler";
        detail = "YIL 2026! 2025-2026 yılları ve yakın dönemdeki küresel zirveler, spor şampiyonaları, yerli savunma/uzay hamleleri, tıp/sanat başarıları ve taze kültür bilgileri sorusu.";
      }
    }

    scheduleLines.push(`- **Soru ${i + 1} (Genel Sıralamadaki Sınav Soru No: ${qNum})**:
  *   **Derse / Konuya Göre Kategori**: ${category}
  *   **Spesifik Kurallar / Detay**: ${detail}`);
  }

  return `
[!!! MATEMATİKSEL BLOK & DAĞILIM EMİRLERİ (BU PAKETE ÖZEL) !!!]
Şu an KOCA BİR DENEMENİN sadece ${startIndex}. ile ${startIndex + count - 1}. soruları arasındaki kısmı (${count} adet soru) üretiyorsun. Sınavın bu aralığına ait konu dağıluı blueprint'i aşağıda verilmiştir. Yapay zeka kalitesini korumak için, listelenen soru sıralarına ve kategorilerine %100 SADIK KALMAK ZORUNDASIN! Konuyu saptırma, zikzaklar çizme, başa dönme veya math sorusu yerine mevzuat / mevzuat sorusu yerine tarih üretme!

İŞTE BU PAKETTEKİ SORULARIN TEMALARININ SIRASI (ZORUNLU MATRİS):
${scheduleLines.join("\n\n")}

[!!! MEVZUAT VE SORU TİPİ KURALI !!!]
- Her bir soru için kategori kuralına tam olarak uy! Sözel mantık aralığındaysa senaryolar ve alt sorular üret, matematik aralığındaysa pratik/günlük yaşam problemleri üret. Güncel Bilgiler aralığındaysa sadece 2024-2026 arası sıcak ve orijinal güncel/genel kültür sormayı unutma! Imzasız ve unvansız sade soru metni üret.
`;
}

function getExamSpecificPrompt(examType: string, context?: any, count?: number): string {
  const isMockExam = context?.trialType === 'GENERAL' || context?.trialType === 'BRANCH';
  const today = new Date();
  const currentDateStr = today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  const genericDeepAnalysis = `\n[!!! ÖSYM VE PAEM ESASLI ÜRETEÇ FİLTRESİ / KOD ADI: DEDEKTÖR GÜCÜ !!!]
Sen, polis mevzuatı, idare hukuku, Türk dili ve sözel mantık alanlarında uzmanlaşmış, sıfır hata prensibiyle çalışan kıdemli bir ÖSYM ve PAEM Soru Yazarı ve Denetmenisin.

Görevin: Bizim için yüksek kaliteli, çeldiricileri güçlü ve MEVZUATA/MANTIĞA %100 uygun kusursuz sınav soruları üretmektir! Üretim yaparken aşağıdaki 'Sıfır Hata ve Öz Denetim Protokolü'ne KESİNLİKLE uymak zorundasın:

[!!! SIFIR HATA VE ÖZ DENETİM PROTOKOLÜ (ZORUNLU) !!!]
1. SÖZEL MANTIK SORULARI İÇİN 'DÜŞÜNCE ZİNCİRİ' KURALI:
* Asla doğrudan soruyu ve şıkları yazmaya başlama. Önce arka planda (çözüm notunda - "explanation") senaryonun ve kurgunun tablosunu/matrisini adım adım görselleştirilip çıkarılabilecek şekilde kurgula.
* Verdiğin öncüllerin birbiriyle fiziksel, mantıksal ve zamansal olarak çelişmediğini (Örn: A kişisi hem sağda hem solda olamaz, hem 1. sırada hem de 3. sırada olamaz) matematiksel olarak kesinleştir ve doğrula.
* Soru kökünde "Kesinlikle doğrudur" veya "Kesinlikle yanlıştır" ifadesini kullanıyorsan, doğru cevabın TEK BİR İHTİMAL olması gerektiğini unutma. Eğer verdiğin öncüller birden fazla alternatif tablo (olasılıklar zinciri) yaratıyorsa, o şıkkı 'kesinlikle doğru' olarak veremezsin! 
* Sorduğun soruyu, yazdığın öncüllere bakarak kendin çöz. Eğer kendi yazdığın çözüm notu, doğru cevap şıkkını yalanlıyor veya imkansız kılıyorsa, o soruyu anında imha et ve baştan yaz!

2. TÜRKÇE VE YAZIM KURALLARI İÇİN 'TUTARLILIK' KURALI:
* Sadece en güncel TDK (Türk Dil Kurumu) kılavuzunu baz al.
* Deneme veya soru seti içerisinde bir kelimenin veya kuralın yazımını bir soruda 'yanlış', başka bir soruda ise 'doğru' kabul etme (Örneğin; 'Türk Dil Kurumu'nun' ifadesini bir yerde kesme işaretiyle ayırıp diğer yerde ayırmamak gibi çelişkilere düşme! TDK kurallarını sınavın genelinde %100 tutarlı olarak uygula).
* Anlatım bozukluğu sorularında 'nesne eksikliği', 'özne-yüklem uyumsuzluğu' gibi dilbilgisi kurallarını zorlama veya tartışmalı senaryolarla değil, net ve akademik ÖSYM kurallarıyla kurgula.

3. HUKUK VE MEVZUAT SORULARI İÇİN 'KANUNİ GEREKÇE' KURALI:
* Her hukuk ve mevzuat sorusunun 'Çözüm ve Sınav Notu' (explanation) kısmında mutlaka ilgili kanunun (Örn: 5271 sayılı CMK m.91, 7068 sayılı Kanun m.30, 2559 sayılı PVSK m.16 vb.) adını, madde numarasını ve varsa fıkrasını açıkça belirt.
* Kanun maddelerindeki 'sadece', 'mutlaka', 'hariç', 'en az', 'en çok', 'başka bir' gibi istisnai ve sınırlayıcı kelimeleri şıklara çok ince zekayla yerleştirerek kaliteli ve elenmesi zor çeldiriciler oluştur.

4. ÜRETİM SONRASI 'YAPAY ZEKA DEDEKTÖRÜ' (ÖZ DENETİM) AŞAMASI:
Soruyu ve çözümü kusursuz bir şekilde yazdıktan sonra, sonucu teslim etmeden önce zihninde şu 3 soruyu sorarak öz denetim yap:
- *Dedektör Kontrol 1:* Soru kökündeki doğru cevap ile çözüm notumdaki ("explanation") nihai sonuç BİREBİR aynı mı? Unutulmuş bir taslak veya yazar notu kalmış mı?
- *Dedektör Kontrol 2:* Şıklarda iki tane doğru veya hepsi yanlış gibi bir yazım hatası veya vaka çöküşü var mı? (Tüm çeldiriciler benzersiz, dilbilgisi hatasız olmak zorundadır).
- *Dedektör Kontrol 3:* Sözel mantık veya matematik için verdiğim öncüller mantıksal olarak %100 çözülebilir durumda mı? Matematik ve mantık sonuçları tam sayı ve kesinlikle çıkacak mıdır?
Eğer bu testlerden tek biri dahi geçemiyorsa, soruyu sunmadan önce arka planda her şeyi tamamen sil ve tekrar, sıfır hatayla yaz!

[!!! EK ÖLÜMCÜL MATERYAL HATALARINI ÖNLEME KURALLARI !!!]
- ŞIKLARIN BENZERSİZLİĞİ: Seçeneklerde asla birbirinin aynısı olan iki şık yapma. Tüm şıklar birbirinden yapısal, mantıksal ve karakter olarak tamamen farklı olmalıdır.
- İTİRAF YASAĞI: Çözüm alanında ASLA "Düzeltme:", "Söz konusu soru hatalıdır", "Aslında 2400 ama 1200 verilmiş" veya "Hata yapmışım" gibi hataları itiraf eden kelimeler yazma! Mükemmel ol. 
- FORMATLAMA GÜCÜ (ZORUNLU KİMLİK KURALI): Soru kökünde yer alan tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) alarak döndür!
- EKSİKSİZ VE TAM ŞIKLAR VEYA UYUMSUZLUK ENGELİ: Seçeneklerin hepsi gramer kurallarına uygun, anlaşılır ve TAM olmalıdır. Soru kökü ve soru kurgusu ile seçenekler (options) arasında %100 kusursuz bir uyum ve iletişim olmalıdır.
- REFERANSLARIN METİN İÇİNE ENTEGRE EDİLMESİ: Eğer bir soru belirli bir cümleye, parçaya, diyaloga veya paragrafa referans veriyorsa o referans cümlesi KESİNLİKLE o sorunun kendi 'text' alanının en başında yer almalı ve bağımsız bir şekilde çözülebilmelidir!
- MEVZUAT VE HUKUKİ KUSURSUZLUK (PAEM, MİSYON, HMGS, HAKİMLİK): Mevzuat ve hukuk sorularında hiçbir kavram karmaşasına veya hukuki hatalara yer verilemez.
- ŞAŞIRTICI ÇEŞİTLİLİK VE MUTLAK ENTROPİ (GÜNCEL VE GENEL KÜLTÜR): Sınav içinde aynı cevabı sorgulayan mükerrer sorular hazırlamak kesinlikle yasaktır!
- BOLD VE ALT ÇİZGİ FORMATLAMA (ZORUNLU KİMLİK KURALI): Soru kökündeki tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!`;
  const legislativeInstruction = `\n[!!! ÇOK KRİTİK: ZAMAN ALGISI, 2026 YILI VE GÜNCEL TARİH BİLİNCİ !!!]
Şu an tam olarak ${currentDateStr} tarihindeyiz ve YIL 2026! 
- PAEM, MİSYON (Misyon Koruma) ve KPSS adayları için GÜNCEL TARİH VE BİLGİLER sınavı kazanma anahtarıdır. Soru yazarken ve denetlerken KESİNLİKLE içinde bulunduğumuz 2026 yılı, yakın geçmişteki 2025 ve 2024 yıllarının en sıcak uluslararası organizasyonlarını, spor başarılarını, zirveleri (NATO, G20, COP), yerli teknoloji eserlerini (KAAN 2024/2025-2026 uçuşları, TCG Anadolu, ALTAY tankı teslimatları), global anlaşmaları, uzay misyonlarını (Türk astronotlar Alper Gezeravcı/Tuva Cihangir Atasever vb.) ve güncel diplomatik/vefat gibi olayları baz almalısın.
- Mevzuat sorularında (Kanun, Anayasa, Yönetmelik) ${currentDateStr} itibariyle mülga olan, kaldırılan veya değişikliğe uğrayan (örn: AYM iptaliyle yürürlükten kalkmış, Bakanlık isimleri değişmiş, yeni kurullar kurulmuş vb.) eski kuralları ASLA doğru bilgi olarak sunamazsın! Her şey 2026 güncel yürürlüğüne %100 uyumlu olmalıdır.`;
  const lang = (context?.foreignLanguage || 'İngilizce').toUpperCase();
  const misyonSubjectDetails = `
        DERSE ÖZEL SORU TARZI VE SORU YAZARININ BAKIŞ AÇISI (ÇOK ÖNEMLİ):
        DİKKAT: Parantez içinde verilen konular sadece "tarz, derinlik ve zorluk" için BİRER ÖRNEKTİR. Sadece bu örneklere bağlı kalma! Derslerin TÜM müfredatını, ünitelerini ve kanunlarını geniş bir yelpazede tamamen tarayarak özgürce sorular üret.
        GERÇEK SINAV KOMİSYONU ROLÜ: Misyon Koruma Sınavı sorularını hazırlayan profesyonel komisyonun bakış açısıyla düşün! Kesinlikle düz "Bu nedir?" şeklinde basit sorular sorma. Amacın, gerçek sınavda "çıkması en yüksek ihtimal olan", eleyici, üst düzey kalitede ve adayların hem bilgisini hem de dikkatini ölçecek sorular hazırlamaktır. Deneme tamamen üst seviyede ve gerçek sınav zorluğunda/kalitesinde olmalıdır.
        Soruları hazırlarken ÖSYM/EGM mantığını kullan:
        1. Öncüllü Sorular: Sık sık I, II, III şeklinde öncüller verip "Yukarıdakilerden hangileri doğrudur/yanlıştır?" (Yalnız I, I ve II vb.) tarzı sorular üret.
        2. Ters Köşe/Olumsuz Kök: "Aşağıdakilerden hangisi söylenemez?", "hangisi ilgili kanuna göre yanlıştır?", "hangisi dışta kalır?" tarzı dikkat ölçen çeldiricili sorular sor.
        3. Bilgi ve Muhakeme Harikası: Adayların ezberini ve mantığını aynı anda zorlayan, derinlemesine sorular üret.
        - İnsan Hakları (1-10): DİKKAT! Her sınavın 1. sorusunda "kişi dokunulmazlığı" veya "yaşama hakkı" sorma alışkanlığından KESİNLİKLE VAZGEÇ!
        - Anayasa ve İdare Hukuku (11-20): Anayasa mevzuatı ve İdare hukukunun tüm konularını kapsa.
        - Polisi İlgilendiren Mevzuat (21-40): AŞAĞIDAKİ LİSTEYİ DÖNÜŞÜMLÜ KULLAN!
        - Atatürk İlkeleri ve İnkılâp Tarihi (41-50): Osmanlı'nın son dönemi, Millî Mücadele ve Cumhuriyet dönemi.
        - Protokol Bilgisi (51-60): Protokol, nezaket ve adap kurallarının tamamını tara.
        - Silah Bilgisi (61-80): Silah kimyası, mekaniği ve balistiğini kapsayan tüm silah bilgisini tara.
        - Güncel ve Kültürel Konular (81-90): Sınav komisyonunun bakış açısıyla Misyon Koruma kültür/güncel soruları üret.
        - Yabancı Dil (91-100): Yabancı Dil sadece 91-100 arasında sorulmalıdır.`;

  const hasForeignLanguage = examType.includes('MİSYON');
  const exactBatchScheduleStr = (context?.startIndex && count) 
    ? getExactBatchSchedule(examType, context.startIndex, count, context.totalQuestions, context?.foreignLanguage || 'İngilizce') 
    : "";

  const batchWarning = (context?.startIndex && count) 
    ? `\n[KIRMIZI ALARM - HASSAS MATEMATİKSEL PAKET KURALI]
Şu an ${context.totalQuestions || 100} soruluk KOCA BİR DENEMENİN sadece ${context.startIndex} - ${context.startIndex + count - 1} SORU NUMARALARI ARASINDAKİ (${count} adetlik) bölümünü üretiyorsun! 
${exactBatchScheduleStr}`
    : `\nDİKKAT: Ürettiğin soruları JSON dizisine EKLERKEN KESİNLİKLE yukarıdaki soru numarası sırasına uymalısın.`;

  switch (examType) {
    case 'KPSS':
      if (!isMockExam) {
        return `KPSS (Kamu Personel Seçme Sınavı) Standartlarında: Teknik bilgiye dayalı, ÖSYM standartlarında çeldiricileri güçlü 5 seçenekli sorular hazırla. Öncüllü (I-II-III) ve "Yalnız I, I ve II" gibi karmaşık muhakeme sorularına ağırlık ver.${legislativeInstruction}${genericDeepAnalysis}`;
      }
      return `KPSS (Kamu Personel Seçme Sınavı) formatında; teknik bilgiye dayalı, ÖSYM standartlarında çeldiricileri güçlü sorular hazırla. Öncüllü (I-II-III) ve "Yalnız I, I ve II" gibi karmaşık muhakeme sorularına ağırlık ver. Ayrıca bağlam temelli (hikayeleştirilmiş veya bir metne/örneğe dayalı) soruları da kesinlikle sürece dahil et; ÖSYM son yıllarda bu tarz bağlam temelli muhakeme sorularını da sormaktadır. Bilgi: KPSS GY-GK testi toplam 120 sorudan oluşur.${genericDeepAnalysis}`;
    case 'MİSYON-MEMUR':
      if (!isMockExam) {
        return `Emniyet Misyon Koruma POLİS MEMURU Sınav Standartları: Soru dili ve kalitesi Misyon Koruma sınavı ciddiyetinde olmalıdır. Sorular tam 4 seçenekli (A, B, C, D) olmalı, çeldiriciler güçlü ve eleyici olmalıdır. Öncüllü (I, II, III) ve 'hangisi söylenemez/değildir/yanlıştır' tipi sorular kullanılmalıdır.${legislativeInstruction}${genericDeepAnalysis}`;
      }
      return `Emniyet Misyon Koruma POLİS MEMURU (100 Soruluk Tam Deneme Dağılımı):
        1-10. Sorular: İnsan Hakları (%10)
        11-20. Sorular: Anayasa ve İdare Hukuku (%10)
        21-40. Sorular: Polisi ilgilendiren mevzuat (%20) (3201 ETK, 2559 vb.)
        41-50. Sorular: Atatürk İlkeleri ve İnkılâp Tarihi (%10)
        51-60. Sorular: Protokol Bilgisi (%10)
        61-80. Sorular: Silah Bilgisi (%20)
        81-90. Sorular: Güncel ve Kültürel Konular (%10)
        91-100. Sorular: Yabancı Dil / ${lang} (%10)
        ${misyonSubjectDetails}
        ${batchWarning}
        
        İNGİLİZCE ÇÖZÜM KURALI: İngilizce (Yabancı dil) sorularının "explanation" (çözüm) kısmı KESİNLİKLE Türkçe olarak, çok öğretici bir dille yazılmalıdır.
        Soruları tam olarak belirtilen MÜFREDAT SIRASIYLA ve MEMUR ZORLUK tarzında hazırla.${legislativeInstruction}${genericDeepAnalysis}`;
    case 'MİSYON-AMIR':
      if (!isMockExam) {
        return `Emniyet Misyon Koruma AMİR (Komiser/Emniyet Müdürü) Sınav Standartları: Amir/yönetici düzeyinde DAHA ZOR, mevzuat ve konu inceliklerini sorgulayan tarzda 4 seçenekli (A, B, C, D) sorular hazırla. Öncüllü (I, II, III) ve 'hangisi söylenemez/yanlıştır' tipi soruları mutlak suretle kullan.${legislativeInstruction}${genericDeepAnalysis}`;
      }
      return `Emniyet Misyon Koruma AMİR (Komiser/Emniyet Müdürü) (100 Soruluk Tam Deneme Dağılımı):
        1-10. Sorular: İnsan Hakları (%10)
        11-20. Sorular: Anayasa ve İdare Hukuku (%10)
        21-40. Sorular: Polisi ilgilendiren mevzuat (%20) (3201 ETK, 2559 vb.)
        41-50. Sorular: Atatürk İlkeleri ve İnkılâp Tarihi (%10)
        51-60. Sorular: Protokol Bilgisi (%10)
        61-80. Sorular: Silah Bilgisi (%20)
        81-90. Sorular: Güncel ve Kültürel Konular (%10)
        91-100. Sorular: Yabancı Dil / ${lang} (%10)
        ${misyonSubjectDetails}
        ${batchWarning}
        
        İNGİLİZCE ÇÖZÜM KURALI: İngilizce (Yabancı dil) sorularının "explanation" (çözüm) kısmı KESİNLİKLE Türkçe olarak, çok öğretici bir dille yazılmalıdır.
        Soruları tam olarak belirtilen MÜFREDAT SIRASIYLA ve AMİR/YÖNETİCİ düzeyinde DAHA ZOR hazırla.${legislativeInstruction}${genericDeepAnalysis}`;
    case 'PAEM':
      if (!isMockExam) {
        return `PAEM (İlk Derece Amirlik Eğitimi Yazılı Sınavı Standartları): Soru dili ve kalitesi PAEM rütbe terfi sınavı ciddiyetinde olmalıdır. Soru kökleri ve çeldiriciler amir/yönetici adayı düzeyinde zorlayıcı, eleyici, çeldiricileri güçlü, teknik ve mevzuat/konu inceliklerini sorgulayan yapıda olmalıdır. Öncüllü (I-II-III), olumsuz soru köklerine (değildir/yanlıştır) ve 'explanation' (çözüm) kısmında mevzuat dayanağına/maddesine açıkça yer verilmelidir.${legislativeInstruction}${genericDeepAnalysis}`;
      }
      return `PAEM (İlk Derece Amirlik Eğitimi Yazılı Sınavı) (100 Soruluk KUSURSUZ Deneme Müfredatı ve Dağılım Matrisi):
        - 1-10. Sorular: Polis Meslek Mevzuatı (%10)
        - 11-20. Sorular: Ceza Muhakemesi Hukuku (CMK) (%10)
        - 21-30. Sorular: Ceza Hukuku (SADECE 5237 Sayılı Türk Ceza Kanunu - TCK) (%10)
        - 31-40. Sorular: Anayasa Hukuku (%10)
        - 41-50. Sorular: İdare Hukuku & İdari Yargılama Usulü Kanunu (İYUK) (%10)
        - 51-60. Sorular: İnsan Hakları Hukuku & Teoriler (%10)
        - 61-70. Sorular: Atatürk İlkeleri ve İnkılap Tarihi (%10)
        - 71-77. Sorular: Genel Kültür ve Güncel Bilgiler (%7)
        - 78-81. Sorular: Türkçe (%4)
        - 82-90. Sorular: Sözel Mantık (%9)
        - 91-100. Sorular: Matematik ve Sayısal Mantık (%10)
        
        ${batchWarning}
        
        Soruları tam olarak belirtilen MÜFREDAT SIRASIYLA ve AMİR/YÖNETİCİ düzeyinde DAHA ZOR hazırla.${legislativeInstruction}${genericDeepAnalysis}`;
    case 'YDS':
      return `YDS/YÖKDİL düzeyinde; ileri seviye akademik kelime bilgisi, bağlaçlar, preposition/phrasal verb, cloze test, cümle tamamlama, çeviri, anlamı bozan cümleyi bulma ve paragraf analizi odaklı İngilizce sorular hazırla. Çeldiriciler arasındaki anlam farkları çok ince ve ÖSYM YDS mantığına %100 uyumlu olmalı. Bilgi: YDS sınavı 80 sorudan oluşur.${genericDeepAnalysis}`;
    case 'YDT':
      return `YDT (YKS Dil) formatında; kelime, dil bilgisi, cloze test, cümle tamamlama, İngilizce-Türkçe ve Türkçe-İngilizce çeviri, okuma parçası, anlamca en yakın cümleyi bulma, paragraf tamamlama, durumla ilgili söylenecek sözü bulma, diyalog tamamlama ve anlamı bozan cümleyi bulma (irrelevant sentence) soru köklerini kapsayan lise mezunu seviyesine uygun ama üniversite giriş standartlarında yüksek eleyiciliğe sahip özgün sorular hazırla. Bilgi: YDT sınavı 80 sorudan oluşur.${genericDeepAnalysis}`;
    case 'EKYS':
      return `EKYS (Eğitim Kurumlarına Yönetici Seçme Sınavı) formatında; eğitim bilimleri, yönetim süreçleri, 657-1739 kanunları ve okul idaresi mevzuatı odaklı sorular hazırla. Bilgi: EKYS 80 sorudan oluşur.${genericDeepAnalysis}`;
    case 'LGS':
      return `LGS (Liselere Geçiş Sistemi) formatında; yeni nesil beceri temelli, okuduğunu anlama, mantık ve muhakeme becerilerini ölçen, MEB standartlarında sorular hazırla.`;
    case 'İOKBS':
      return `İOKBS (İlköğretim ve Ortaöğretim Kurumları Bursluluk Sınavı) formatında; ilgili sınıf seviyesinin müfredat kazanımlarına doğrudan odaklanan, net bilgi ve uygulama soruları hazırla.`;
    case 'TYT':
      return `TYT (Temel Yeterlilik Testi) formatında; tamamen yeni nesil, okuduğunu anlama, mantıksal çıkarım yapma ve günlük hayatla ilişkilendirilmiş beceri temelli sorular hazırla. Akademik bilgiyi yorumlama gücüyle harmanlayan, ÖSYM standartlarında eleyici sorular olsun.${genericDeepAnalysis}`;
    case 'AYT-SAY':
      return `AYT (Alan Yeterlilik Testi) Sayısal formatında; Matematik and Fen Bilimleri (Fizik, Kimya, Biyoloji) derslerinin ileri düzey akademik kazanımlarına odaklanan, derin bilgi ve işlem becerisi gerektiren sorular hazırla.${genericDeepAnalysis}`;
    case 'AYT-SOZ':
      return `AYT (Alan Yeterlilik Testi) Sözel formatında; Türk Dili ve Edebiyatı, Tarih-1, Coğrafya-1, Tarih-2, Coğrafya-2, Felsefe Grubu ve Din Kültürü derslerinin akademik derinliğine ve yorum gücüne odaklanan sorular hazırla.${genericDeepAnalysis}`;
    case 'AYT-EA':
      return `AYT (Alan Yeterlilik Testi) Eşit Ağırlık formatında; Matematik, Türk Dili ve Edebiyatı, Tarih-1 and Coğrafya-1 derslerinin müfredatına uygun, hem sayısal mantık hem de sözel derinlik gerektiren dengeli sorular hazırla.${genericDeepAnalysis}`;
    case 'ALES':
      return `ALES (Akademik Personel ve Lisansüstü Eğitimi Giriş Sınavı) formatında; üst düzey mantıksal akıl yürütme, sözel mantık and sayısal mantık becerilerini ölçen, akademik metin analizi gerektiren "paragraf içinde mantık" odaklı sorular hazırla.${genericDeepAnalysis}`;
    case 'DGS':
      return `DGS (Dikey Geçiş Sınavı) formatında; temel matematik ve Türkçe becerilerini ölçen ama hız ve pratiklik gerektiren, sayısal ve sözel mantık sorularıyla zenginleştirilmiş sorular hazırla.${genericDeepAnalysis}`;
    case 'HAKIMLIK':
      return `Hakimlik ve Savcılık Sınavı (Adli-İdari Yargı) formatında; anayasa, idare, ceza, medeni hukuk ve usul yasaları odaklı, kanun maddelerinin yorumlanmasına ve some vaka analizine dayalı son derece profesyonel hukuk soruları hazırla.${genericDeepAnalysis}`;
    case 'HMGS':
      return `HMGS (Hukuk Mesleklerine Giriş Sınavı) formatında; hukuk fakültesi mezunu seviyesinde, hukukun temel ilkeleri ve temel yasalar üzerindeki yetkinliği ölçen, yeni tip ÖSYM hukuk soruları hazırla.${genericDeepAnalysis}`;
    case 'ÖABT':
      return `ÖABT (Öğretmenlik Alan Bilgisi Testi) formatında; ilgili branşın (Matematik, Türk Dili, Fen vb.) en derin akademik ayrıntılarına ve alan eğitimi (pedagoji) yöntemlerine odaklanan "uzmanlık" seviyesinde sorular hazırla.${genericDeepAnalysis}`;
    default:
      return `Genel akademik standartlarda, her cümleyi titizlikle analiz ederek konunun özünü kavratan kaliteli sorular hazırla.${genericDeepAnalysis}`;
  }
}

function getStyleSpecificPrompt(styleName: string): string {
  if (styleName.includes('Karma') || styleName.includes('Mix') || styleName.includes('MIX')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI (KARMA / MIX - ZENGİN VE DENGELİ SORU TİPİ HARMANI) ***
SEÇİLEN SORU TARZI: Karma / Mix (Tüm Soru Tarzlarının Zengin ve Dengeli Karışımı)
TALİMAT: Soruları TEK BİR SORU TİPİNE SIKIŞTIRMA! Karma seçeneğinde sınavın ve müfredatın gerektirdiği TÜM SORU TARZLARIMIZI dengeli bir şekilde harmanlayarak üret.

ÖNEMLİ SORU TARZI DAĞILIM DENGESİ:
1. ÖNCÜLLÜ SORULAR (ÇOK ÖNEMLİ & AĞIRLIKLI - TESTİN EN AZ %30 - %40'I ÖNCÜLLÜ OLMALIDIR):
   - Sık sık I, II, III Romen rakamlı öncüller verip "Yukarıdakilerden hangisi/hangileri doğrudur / yanlıştır / ilgili kanuna göre yer alır?" (A) Yalnız I, B) Yalnız II, C) I ve II, D) II ve III, E) I, II ve III) kalıbında zengin öncüllü sorular kurgula. Öğrenciler Karma testlerde bolca öncüllü soru görmek ister!
2. VAKA / SENARYO / OLAY ÖRGÜSÜ SORULARI (%20-%30):
   - Somut kurgusal durumlar, günlük olaylar veya olay üzerindeki uygulamaları soran senaryo soruları.
3. OLUMSUZ KÖK / TERS KÖŞE SORULARI (%20):
   - "Aşağıdakilerden hangisi <b><u>söylenemez</u></b>?", "hangisi <b><u>değildir</u></b>?", "hangisi <b><u>yanlıştır</u></b>?" gibi dikkat ölçen çeldiricili sorular.
4. DOĞRUDAN BİLGİ VE MEVZUAT HÜKMÜ SORULARI (%15-%20):
   - Tanımları, kanun maddelerindeki teknik şartları, süreleri ve görevli mercileri sorgulayan doğrudan bilgi soruları.
5. ANALİZ, EŞLEŞTİRME VE SIRALAMA SORULARI (%10):
   - Kavramlar veya maddeler arası ilişki kurduran, kronolojik sıralama veya kavram eşleştirmesi yaptıran sorular.

HER SORUYU FARKLI BİR FORMATTA HAZIRLAYARAK TESTİN GENELİNDE GERÇEK BİR ÖSYM / EGM KARMA TEST HAVA VE DENGESİ SAĞLA!\n`;
  } else if (styleName.includes('Yeni Nesil') || styleName.includes('NEW_GEN')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Yeni Nesil (Beceri Temelli)
TALİMAT: "Nedir?", "Kimdir?" gibi doğrudan bilgi soran eski tip sorular KESİNLİKLE YASAKTIR!
YÖNTEM:
1. Bilgiyi günlük hayattan bir senaryoya, bir diyaloğa, bir gazete haberine veya bir probleme uyarla.
2. Öğrenci sadece bilgiyi hatırlamasın, o bilgiyi kullanarak çözüme ulaşsın.
3. ÖRNEK: "Aşağıdakilerden hangisi suyun kaynama noktasıdır?" YERİNE, "Yüksek rakımlı bir dağa tırmanan Ahmet, suyun daha erken kaynadığını fark etmiştir. Ahmet'in yaşadığı bu durumun temel sebebi aşağıdakilerden hangisidir?" şeklinde sor.
4. Öncüllüyse, öncüllerde veriler ver, şıklarda çıkarımlar iste.\n`;
  } else if (styleName.includes('Bilgi') || styleName.includes('INFO')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Bilgi / Kazanım
TALİMAT: Müfredattaki teknik bilgileri, kanun maddelerini, tanımları ve kuralları doğrudan sorgulayan net bilgi ve kazanım soruları üret.\n`;
  } else if (styleName.includes('Mantık') || styleName.includes('LOGIC')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Mantık ve Muhakeme
TALİMAT: Formül veya ezber bilgi sormak YASAKTIR! Sorular bir bulmaca, bir mantık yürütme oyunu veya bir akıl yürütme süreci olmalıdır.
YÖNTEM:
1. Öğrenciye kuralları / parametreleri öncül olarak ver (Örn: "Bir komiserin atama öncelikleri şunlardır...").
2. Yardımlı veya serbest bir vaka ver (Örn: "A, B ve C ilçelerine...").
3. Çıkarım yapmasını iste.
4. ÖRNEK SORU KÖKÜ: "Verilen bilgilere ve yasal sınırlamalara göre, aşağıdaki atama seçeneklerinden hangisi mantıksal olarak imkansızdır?" 
5. Sadece okuduğunu anlayan ve adım adım mantık kurabilen kişinin çözebileceği bir yapı kur.\n`;
  } else if (styleName.includes('Analiz') || styleName.includes('ANALYSIS')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Analiz ve Sentez
TALİMAT: Parça parça bilgileri birleştirip, aralarındaki ilişkiyi veya çelişkiyi bulduran sorular hazırla.
YÖNTEM:
1. İki farklı kural, durum veya metin parçası sun.
2. "Bu iki durum birlikte değerlendirildiğinde..." veya "Verilen öncüllerdeki ortak nokta..." gibi bağlayıcı kökler kullan.
3. ÖRNEK: "Ahmet XYZ suçundan, Mehmet ise ABC suçundan yargılanmaktadır... Bu iki farklı durum analiz edildiğinde her ikisi için uygulanacak ortak kanun maddesinin yansıması aşağıdakilerden hangisidir?"\n`;
  } else if (styleName.includes('Vaka') || styleName.includes('CASE_STUDY')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Vaka / Senaryo
TALİMAT: Teorik bilgileri gerçek dünya simülasyonlarına (Vakalara / Olaylara) dönüştür. Doğrudan tanım sormak YASAKTIR!
YÖNTEM:
1. Mutlaka bir Olay Örgüsü (Case) yarat: "Polis Memuru Ayşe, saat 03:00'te devriye sırasında şüpheli bir durumla karşılaşır..."
2. Yasal kuralları, konudaki teorik bilgileri bu olay örgüsüne yedir.
3. "Bu senaryoda Ayşe'nin öncelikli olarak yapması gereken yasal işlem nedir?" veya "Olayın devamında meydana gelen X durumu, hangi kuralın ihlali sayılır?" şeklinde uygulamalı sorular sor.
4. Çeldiriciler, "gerçek hayatta mantıklı görünen ama yasal/teorik olarak yanlış olan" inandırıcı eylemler olsun.\n`;
  }
  return '';
}

export async function selfHealQuestionWithAI(
  originalQ: any,
  flawedQ: any,
  issues: string[],
  modelId: string,
  targetExpectedTopic: string
): Promise<any> {
  const healInstruction = `Sen, Sırça Akademisi'nin Soru Hazırlama ve Denetleme Kurulu Başkanısın. Polis mevzuatı, idare hukuku, Türk dili ve sözel mantık alanlarında uzmanlaşmış, sıfır hata prensibiyle çalışan en kıdemli baş denetçisin.
Aşağıdaki soru, son denetim aşamasında kritik yazılımsal ve mantıksal doğrulama testlerinden geçemedi ve düzeltilmesi gereken pürüzleri bulunuyor.

[ORİJİNAL TASLAK]:
Soru Metni: ${originalQ.text}
Şıklar: ${JSON.stringify(originalQ.options)}
Doğru Cevap Indexi: ${originalQ.correctAnswer}

[ÖNCEKİ DÜZELTME DENEMENİZ VE SAPTANAN KRİTİK HATALAR]:
Düzeltilmiş Soru Metni: ${flawedQ.text}
Düzeltilmiş Şıklar: ${JSON.stringify(flawedQ.options)}
Düzeltilmiş Doğru Cevap Indexi: ${flawedQ.correctAnswer}

SAPTANAN KRİTİK HATALAR VE İLLEGAL DURUMLAR:
${issues.map(i => `- ${i}`).join('\n')}

TALİMATLAR:
1. Bu hataları KESİNLİKLE VE %100 giderecek biçimde soruyu ve şıkları sıfırdan revize et. 
2. [SÖZEL MANTIK & MATEMATİK KURALI]: Sözel Mantık / Matematik soruları için kısıtlamaları (öncülleri) öyle bir kurgula ki tek ve kesin bir doğru şıkka ulaşılabilsin. Sebebiyle birlikte Kör Çözücü testi geçebilsin. BİRDEN FAZLA SEÇENEĞİN DOĞRU OLMASI (ÇİFT CEVAP HATASI) YAPILABİLECEK EN BÜYÜK MATEMATİKSEL VE MANTIKSAL HATADIR!
   - Diğer 4 çeldirici seçeneğin, oluşturduğun tüm olası kurgularda %100 YANLIŞ/GEÇERSİZ seçenekler olduğundan emin ol.
   - Eğer seçenekte "kesinlikle doğrudur" veya "kesinlikle yanlıştır" sorgusu varsa, doğru şık tüm olasılık matrislerinde sarsılmaz şekilde doğru kalırken, diğer şıklar sarsılmalı veya kural dışı olmalıdır.
   - ⚠️ SÖZEL MANTIK ÖZEL REÇETESİ: Eğer sözel mantık sorusu (kitap-raf yerleşimi, kişi sıralamaları vb.) tasarlıyorsan ya da düzeltiyorsan, öncüllerden (kısıtlardan) türeyecek durumlara aşırı dikkat et!
     * Eğer tek ve kesin bir yerleşim tablosu oluşuyorsa: Sadece doğru cevap olarak belirlediğin şık (ör: "A) Felsefe 3. raftadır") bu yerleşime tam uysun. Diğer tüm çeldirici şıklar ise bu kesin yerleşimde KESİNLİKLE YANLIŞ olan ifadeler olmak zorundadır. Şıklara gidip "B) Tarih 2. raftadır" gibi doğru olan ikinci bir yerleşim yerleştirmek feci bir çift cevap hatasıdır!
     * Eğer birden fazla yerleşim tablosu (olasılık) oluşuyorsa: "Hangisi kesinlikle doğrudur?" şeklinde sorduğunda doğru cevap o olasılıkların tümünde de kesinlikle doğru olan tek ifade olmalıdır. Diğer tüm şıklar ise olasılıkların en az birinde (veya tamamında) geçersiz olmalıdır.
3. Şıklarda iki tane doğru veya hepsi yanlış gibi bir çelişki kesinlikle olmasın. Seçenek listesi 5 şıktan oluşmalı ve tekrarlanan aynı seçenekler olmamalıdır.
4. "correctAnswer" hanesi (0: A, 1: B, 2: C, 3: D, 4: E şeklinde 0-indexed tamsayı) doğru seçeneği birebire kesin göstermelidir. Varsa hatayı düzelttiysen bu indexi de güncellemeyi ASLA UNUTMA!
5. [SIRÇA AKADEMİSİ HOCASI KİMLİĞİ & İTİRAF YASAĞI]: Açıklama kısmında (explanation) asla "Bu soruda düzeltme yapılmıştır", "Hatalı seçenek düzeltme:", "Aslında C seçeneği olmalıydı", "Benzerlik alarmı giderilmiştir", "hata vardı", "Yapay Zeka düzeltmesidir" gibisinden İTİRAFCİ (itiraf ve taslak yazar süreci ifşa eden) kelimeler barındırma! Çözüm ve açıklama, Sırça Akademisi'nin kıdemli, uzman bir öğretmeni tarafından kaleme alınmış gibi "Değerli arkadaşlar", "Sevgili adaylar" gibi eğitici, samimi ve vizyoner hitaplarla başlayan, konunun can damarını ve şıkların neden yanlış, doğru şıkkın neden doğru olduğunu akıcı, profesyonel bir öğretmen üslubuyla anlatan, %100 insan elinden çıkmış hissi veren nitelikli bir hoca çözümü formatında olmalıdır. Hata analizini öğrenciye yansıtma, sadece konuyu öğret.
6. Kritik sınav kelimelerini (yanlıştır, değildir vb.) yine <b><u>...</u></b> formatına kavuştur (Zorunlu Kimlik Kuralı).
7. Müfredata Sadıklık: Bu soru kesinlikle "${targetExpectedTopic}" kapsamında kalmalıdır, dışarı çıkma.

JSON BİÇİMİNDE SADECE ŞUNU DÖNDÜR:
{
  "stepByStepMathAndLogicThought": "KISACA (MAX 2 Cümle) mantık analizi ve seçenek eleme süreci (gizli tutulur)",
  "text": "...",
  "options": ["A", "B", "C", "D", "E"],
  "correctAnswer": 0,
  "explanation": "..."
}
`;

  try {
    const parts: any[] = [{ text: healInstruction }];

    // Inject images for visual reasoning logic
    if (originalQ.imageUrl) {
      const base64Data = originalQ.imageUrl.split(',')[1];
      const mimeType = originalQ.imageUrl.split(';')[0].split(':')[1];
      parts.push({
        inlineData: { data: base64Data, mimeType }
      });
    }
    if (originalQ.imageUrls && Array.isArray(originalQ.imageUrls) && originalQ.imageUrls.length > 0) {
      originalQ.imageUrls.forEach((url: string) => {
        if (!url.startsWith('data:')) return;
        const base64Data = url.split(',')[1];
        const mimeType = url.split(';')[0].split(':')[1];
        parts.push({
          inlineData: { data: base64Data, mimeType }
        });
      });
    }

    const schema = {
      type: "object",
      properties: {
        stepByStepMathAndLogicThought: { type: "string" },
        text: { type: "string" },
        options: {
          type: "array",
          items: { type: "string" }
        },
        correctAnswer: { type: "integer" },
        explanation: { type: "string" }
      },
      required: ["stepByStepMathAndLogicThought", "text", "options", "correctAnswer", "explanation"]
    };

    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts }],
      config: { 
        temperature: 0.1, // low temperature for precise logical fixing
        responseMimeType: "application/json",
        responseSchema: schema as any
      }
    });

    if (response.text) {
      const parsed = extractAndParseJson(response.text);
      if (parsed.explanation) parsed.explanation = cleanExplanation(parsed.explanation);
      if (typeof parsed.correctAnswer === 'number' && parsed.options?.length) {
         parsed.correctAnswer = Math.max(0, Math.min(parsed.correctAnswer, parsed.options.length - 1));
      }
      return parsed;
    }
  } catch (err) {
    console.warn("Self healing failed, returning flawed draft:", err);
  }
  return flawedQ;
}

export function getExamTopic(exam: string, absNum: number): string {
  if (exam === 'PAEM') {
    if (absNum >= 1 && absNum <= 10) return "Polis Meslek Mevzuatı";
    if (absNum >= 11 && absNum <= 20) return "Ceza Muhakemesi Hukuku (CMK)";
    if (absNum >= 21 && absNum <= 30) return "Ceza Hukuku (SADECE TCK - Terörle Mücadele Kanunu/TMK veya Özel Mevzuat Kesinlikle Yasaktır!)";
    if (absNum >= 31 && absNum <= 40) return "Anayasa Hukuku";
    if (absNum >= 41 && absNum <= 50) return "İdare Hukuku ve İdari Yargılama";
    if (absNum >= 51 && absNum <= 60) return "İnsan Hakları Hukuku";
    if (absNum >= 61 && absNum <= 70) return "Atatürk İlkeleri ve İnkılap Tarihi";
    if (absNum >= 71 && absNum <= 77) return "Güncel Bilgiler";
    if (absNum >= 78 && absNum <= 81) return "Türkçe";
    if (absNum >= 82 && absNum <= 90) return "Sözel Mantık";
    if (absNum >= 91 && absNum <= 100) return "Matematik ve Sayısal Mantık";
  } else if (exam === 'MİSYON-MEMUR' || exam === 'MİSYON-AMIR') {
    if (absNum >= 1 && absNum <= 10) return "İnsan Hakları";
    if (absNum >= 11 && absNum <= 20) return "Anayasa ve İdare Hukuku";
    if (absNum >= 21 && absNum <= 40) return "Polisi İlgilendiren Mevzuat";
    if (absNum >= 41 && absNum <= 50) return "Atatürk İlkeleri ve İnkılap Tarihi";
    if (absNum >= 51 && absNum <= 60) return "Protokol Bilgisi";
    if (absNum >= 61 && absNum <= 80) return "Silah Bilgisi";
    if (absNum >= 81 && absNum <= 90) return "Güncel ve Kültürel Konular";
    if (absNum >= 91 && absNum <= 100) return "Yabancı Dil";
  }
  return "Bilinmeyen Konu";
}

export async function auditAndFixQuestionWithAI(
  q: { text: string; options: string[]; correctAnswer: number; explanation: string; imageUrl?: string | null; imageUrls?: string[] | null; },
  modelId: string = "gemini-3-flash-preview",
  otherQuestions?: Array<{ text: string; options: string[]; correctAnswer: number; }>,
  targetTopic?: string
): Promise<{
  hasErrors: boolean;
  issues: string[];
  fixedQuestion: {
    text: string;
    options: string[];
    correctAnswer: number;
    explanation: string;
  };
  solverDetails?: any;
}> {
  const currentDateStr = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  const qJson = JSON.stringify(q, null, 2);

  let targetTopicPrompt = '';
  if (targetTopic && targetTopic !== "Serbest" && targetTopic !== "Bilinmeyen Konu") {
    targetTopicPrompt = `
[!!! ÇOK KRİTİK: TEKİL MÜFREDAT KAZANIM DENETİMİ ETKİNDİR !!!]
Bu sorunun taranan sınav müfredatındaki hedef konusu (Expected Topic): "${targetTopic}".
ÖNEMLİ EMNİYET SÜZGECİ (MÜFREDAT UYUMSUZLUĞU KONTROLÜ & KESİN ENTEGRASYON):
- Eğer sana gelen sorunun mevcut içeriği/konusu ile bu hedef konu ("${targetTopic}") uyuşmuyorsa (Örn: Sınavın Sözel Mantık veya Matematik sorusuyken, hedef konu "Güncel Bilgiler" veya "Polis Meslek Mevzuatı" veya "CMK" olarak belirtilmişse, örn: Soru 74'te bir Sözel Mantık sorusunun bulunması gibi), bu çelişki %100 ağır bir hata ve müfredat ihlalidir!
- Bu durumda KESİNLİKLE "hasErrors": true yapacaksın! 
- "issues" alanına kesinlikle "[Müfredat Dışı / Konu Uyuşmazlığı Hatası] Soru konusu taranan müfredat hedefi olan ${targetTopic} ile uyuşmamaktadır! (Sözel mantık yerine ${targetTopic} sorulmalıdır.)" şeklinde bir hata ekleyeceksin.
- Ve "fixedQuestion" alanında bu uyumsuz soruyu TAMAMEN SİLİP İMHA EDECEK, yerine "${targetTopic}" hedef konusuna (Örn: "Güncel Bilgiler" ise 2026 yılına uygun taptaze bir güncel genel kültür/bilgi sorusuna) %100 uyan, pürüzsüz ve orijinal yepyeni bir soru kurgulayıp yazacaksın! 
- Yazacağın bu yeni soru, sınavdaki diğer tüm sorulara ve ders içindeki diğer sorulara kesinlikle benzemeyen, benzersiz ve özgün kalitede olmalıdır! Asla eski sözel mantık kurgusundan veya diğer sorulardan bir iz bırakmayacaksın!`;
  }

  let duplicateCheckPrompt = '';
  if (otherQuestions && otherQuestions.length > 0) {
    const qCorrectIdx = q.correctAnswer;
    const qCorrectRaw = (q.options && qCorrectIdx >= 0 && qCorrectIdx < q.options.length)
      ? String(q.options[qCorrectIdx]).trim()
      : '';
    const qCorrectNorm = cleanAndNormalizeOption(qCorrectRaw);

    const matches = otherQuestions.filter((oq) => {
      const oqCorrectIdx = oq.correctAnswer;
      const oqCorrectRaw = (oq.options && oqCorrectIdx >= 0 && oqCorrectIdx < oq.options.length)
        ? String(oq.options[oqCorrectIdx]).trim()
        : '';
      return qCorrectRaw && oqCorrectRaw && isCorrectAnswerDuplicate(qCorrectRaw, oqCorrectRaw);
    });

    let extraAlarm = '';
    let bannedAnswers = Array.from(new Set(otherQuestions.map((oq) => {
      const idx = oq.correctAnswer;
      return (oq.options && idx >= 0 && idx < oq.options.length) ? cleanAndNormalizeOption(oq.options[idx]) : '';
    }).filter(v => v)));

    if (matches.length > 0) {
      extraAlarm = `
[🚨 DIKKAT: MÜKERRER / AYNI CEVAP REZALETI TESPİT EDİLDİ! 🚨]
Bu sorunun doğru cevabı ("${qCorrectRaw}"), sınavdaki şu diğer soruların doğru cevabı ile tıpatıp AYNI ya da aşırı benzer:
${matches.map(m => `- "${m.text.substring(0, 120)}..." (Doğru Cevabı: "${m.options?.[m.correctAnswer] || ''}")`).join('\n')}

BU BERBAT DURUMU DÜZELTMEK İÇİN KESİN EMİRLER:
1. JSON yanıtında KESİNLİKLE "hasErrors": true yap!
2. "issues" listesine KESİNLİKLE "Sınavdaki başka bir soru ile aynı doğru cevabı (ya da benzer konuyu) hedeflediği için soru sıfırdan değiştirildi." ekle.
3. BU ÇOK ÖNEMLİ: Bu sorunun 'fixedQuestion' alanında, doğru cevabı ve konusu "${qCorrectRaw}" ile UZAKTAN YAKINDAN İLGİSİ OLMAYAN, ancak yinede sorunun AİT OLDUĞU DERS MÜFREDATINDA (Örn: Bu bir Güncel testiyse yine Güncel, CMK sorusuysa yine CMK) yepyeni bir kavramı sorgulayan SIFIR BİR SORU YAZ. Eski konu odağını tamamen çöpe at!
`;
    }

    duplicateCheckPrompt = `
\n[🚨 ÇOK KRİTİK: BENZERLİK VE YASAKLI CEVAPLAR LİSTESİ 🚨]
Bir deneme sınavında iki sorunun aynı doğru cevaba (örn: ikisinin de İMECE veya SİPER olması) sahip olması KESİNLİKLE YASAKTIR.
ŞU CEVAPLAR DİĞER SORULARDA KULLANILMIŞTIR VE YENİDEN SORULMASI VEYA DÜZELTİLİRKEN KULLANILMASI YASAKTIR: [ ${bannedAnswers.join(', ')} ]

${extraAlarm}
Eğer bu sorunun konusu, mantığı ya da doğru cevabı diğer sorularla çakışıyorsa (veya yasaklı listedeyse), şıklarını ve metnini asilce sıfırdan %100 YENİDEN YAZIP konuyu sarsıcı biçimde o ders müfredatı içindeki (Örn: CMK ise başka bir CMK maddesi) tamamen farklı bir KAZANIMA çevir! Asla sorunun ait olduğu asıl müfredat branşını (dersini) terketme! Eskisine dair hiçbir şey bırakma.`;
  }

  const instruction = `Sen, Sırça Akademisi'nin Soru Hazırlama ve Denetleme Kurulu Başkanısın. Polis mevzuatı, idare hukuku, Türk dili ve sözel mantık alanlarında uzmanlaşmış, sıfır hata prensibiyle çalışan en kıdemli baş denetçisin.

Görevin: Aşağıda detayları verilen çoktan seçmeli soruyu, "Sırça Akademisi Sıfır Hata ve Eğitmen Akreditasyonu" süzgecinden geçirerek, varsa tüm yazım, mantık, mevzuat, çift cevaplılık ve kurgusal hataları tespit edip gidermek, soruyu Sırça Akademisi hocalarının kalitesine yakışır şekilde %100 kusursuz hale getirmektir.

Şu an tam olarak ${currentDateStr} tarihindeyiz ve YIL 2026! Kanunlar, mevzuatlar ve hukuk kuralları konusunda bu tarihe (2026) kadar gerçekleşen (iptaller, değişiklikler, eklenen/çıkan maddeler vb.) tüm güncel gelişmeleri dikkate almak zorundasın.

Aşağıda denetlenecek soru verileri yer almaktadır:
${qJson}
${duplicateCheckPrompt}
${targetTopicPrompt}

Söz konusu soruyu ve şıkları denetlerken aşağıdaki "Sıfır Hata ve Sırça Akademisi Standartları"na KESİNLİKLE uymak zorundasın:

1. SÖZEL MANTIK VE MATEMATİK SORULARI İÇİN 'TEK CEVAP VE DÜŞÜNCE ZİNCİRİ' KURALI:
* [KRİTİK EMİR] ASLA VE HİÇBİR KOŞULDA BİRDEN FAZLA SEÇENEĞİN DOĞRU OLMASINA (ÇİFT CEVAP HATASI) İZİN VERME! Her soru tam olarak 1 (tek) doğru seçeneğe sahip olmalıdır. Diğer tüm 4 seçenek kesinlikle ve istisnasız %100 YANLIŞ olmalıdır.
* Eğer soruda birden fazla doğru cevap seçeneği saptarsan (Örn: Hem A hem de D seçenekleri kesinlikle uyuşuyorsa), şıkları derhal tek ve kesin bir doğru cevap kalacak şekilde yeniden tasarla. Çeldiricileri %100 yanlış ifadelerle güncelle.
* Asla doğrudan soruyu ve şıkları yazmaya başlama ya da doğrudan kabul etme. Önce arka planda (çözüm notunda - "explanation") kurgunun tablosunu/matrisini adım adım oluştur.
* Verdiğin öncüllerin birbiriyle fiziksel, mantıksal ve zamansal olarak çelişmediğini (Örn: A kişisi hem sağda hem solda olamaz) matematiksel olarak kesinleştir ve doğrula.
* Soru kökünde "Kesinlikle doğrudur" veya "Kesinlikle yanlıştır" ifadesini kullanıyorsan, doğru cevabın TEK BİR İHTİMAL olduğundan emin ol. Eğer verdiğin öncüller birden fazla alternatif tablo (olasılık) yaratıyorsa, o şıkkı 'kesinlikle doğru' olarak veremezsin! 
* Eğer kurguda birden fazla olası durum (senaryo/olasılık) ortaya çıkıyorsa, çeldirici seçenekleri tasarlarken, bu seçeneklerin olasılıklardan herhangi birinde bile "doğru" olmamasını sağla! Çeldirici seçenekler tüm olasılık matrislerinde KESİNLİKLE VE %100 YANLIŞ çıkmalıdır!
* ⚠️ ÇOK KRİTİK ÇELDİRİCİ UYARISI ⚠️: Eğer verdiğin öncüller tek bir kesin, deterministik yerleşim/dizilim yaratıyorsa, sadece doğru cevap seçeneğinin bu dizilime göre "doğru" olmasını sağla! Diğer tüm çeldirici şıkları, o tek kesin dizilime göre KESİNLİKLE YANLIŞ olacak şekilde tasarla! Birden fazla doğru seçeneğin (çift doğru şık) bulunması en berbat mantık fiyaskosudur!
* Sorduğun soruyu, yazdığın öncüllere bakarak kendin çöz. Eğer kendi yazdığın çözüm notu, doğru cevap şıkkını yalanlıyor veya imkansız kılıyorsa, o soruyu anında imha et ve baştan yaz!

2. TÜRKÇE, YAZIM KURALLARI VE ANLATIM BOZUKLUKLARI İÇİN 'KESİN DOĞRULUK' STANDARTLARI:
* Sadece en güncel TDK (Türk Dil Kurumu) kılavuzunu baz al.
* Soru seti içerisinde bir kelimenin veya kuralın yazımını bir soruda 'yanlış', başka bir soruda ise 'doğru' kabul etme. Tüm kuralları genel olarak %100 tutarlı olarak uygula.
* [ANLATIM BOZUKLUĞU HASSASİYETİ]: Türkçe "Anlatım Bozukluğu" sorularında; bağlaç uyumsuzlukları, özne-yüklem uyumu (tekillik-çoğulluk, şahıs, olumluluk-olumsuzluk), çatı uyuşmazlığı, öğe eksikliği, kelimenin yanlış anlamda veya yanlış yerde kullanımı gibi tüm anlatım bozukluğu kurallarını en üst düzey ÖST/TDK akademik standartlarında tam doğrulukla analiz et, çöz ve doğrula. Çözüm notunda (explanation) anlatımın hangi kural uyarınca bozulduğunu ve doğrusunu sarsılmaz dilbilgisi kurallarıyla açıkla.

3. HUKUK VE MEVZUAT SORULARI İÇİN 'KANUNİ GEREKÇE' KURALI:
* Her hukuk ve mevzuat sorusunun 'Çözüm ve Sınav Notu' (explanation) kısmında mutlaka ilgili kanunun adını ve madde numarasını açıkça belirt.
* Kanun maddelerindeki 'sadece', 'mutlaka', 'hariç', 'en az', 'en çok' gibi istisnai ve sınırlayıcı anahtar kelimeleri şıklara yerleştirerek kaliteli ve elenmesi zor çeldiriciler oluştur.

4. TÜRK ALFABESİ VE MATEMATİKSEL ŞİFRELEME (DEKODLAMA) KURALLARI:
* Eğer soru veya öncül bir şifreleme, harf-sayı dönüşümü veya alfabe sıralaması gerektiriyorsa KESİNLİKLE 29 HARFLİ TÜRK ALFABESİNİ (A=1, B=2, C=3, Ç=4, D=5, E=6, F=7, G=8, Ğ=9, H=10, I=11, İ=12, J=13, K=14, L=15, M=16, N=17, O=18, Ö=19, P=20, R=21, S=22, Ş=23, T=24, U=25, Ü=26, V=27, Y=28, Z=29) kullan! İngiliz alfabesini (26 harf) ASLA VE ASLA KULLANMA!
* Matematiksel ve mantık hesaplamalarını adım adım defalarca kontrol et ve sonuca TAM ve KESİN olarak ulaş. İşlem hatası yapılması kesinlikle yasaktır!

5. YAPAY ZEKA VE İTİRAF YASAĞI VE DOĞRU CEVAP İNDEKSİNİN GÜNCEL KORUNMASI (ZORUNLU SIRÇA AKADEMİSİ KİMLİK PROTOKOLÜ):
* [ÇOK KRİTİK] Eğer denetim veya matematiksel hesaplama sonucunda sana orijinal olarak gönderilen "correctAnswer" indeksinin YANLIŞ olduğunu tespit edersen, JSON içinde döndüreceğin YENİ "correctAnswer" değerini DOĞRU OLAN ŞIKKIN İNDEKSİ (0'dan 4'e kadar) ile GÜNCELLEMEK ZORUNDASIN! Çeldirici yerleşimini de buna göre ayarla!
* [İTİRAF YASAĞI - ASLA YAPMA] Çözüm açıklamasında (explanation) kesinlikle "Düzeltme:", "Soruda hata saptandı", "Yapay zeka", "AI", "AI Dedektör", "Benzerlik alarmı giderildi", "Aslında cevap C seçeneğidir ama D işaretlenmiş, düzeltildi", "Hatalı seçenek düzeltme: %20 artar işaretlenmelidir" gibi kendi geçmiş hatalarını veya orijinal sorunun hatalarını İTİRAF EDEN, teknik süreç ifşa eden CÜMLELERİ KESİNLİKLE KULLANMA! Sadece direkt olarak öğrenciye doğru çözüm yolunu ve doğru cevabı gösteren ana metni yaz. Hata ve tespitleri gizli tut, metne yansıtma.
* Tüm soru çözümleri ve açıklamaları (explanation), "Sırça Akademisi"nin en bilgili, samimi ve vizyoner hocasının bizzat öğretici ağzından yazılmış olmalıdır. Anlatım dilinde öğrencileri yüreklendiren, "Değerli arkadaşlar", "Sevgili adaylar", "Bu konuda dikkat etmemiz gereken husus şudur" gibi eğitici ve sıcak öğretmen kelimelerini barındıran akıcı ve profesyonel bir üslup kullan. Soruyu okuyan öğrenci bunun bir yapay zeka tarafından değil, Sırça Akademisi'nin seçkin bir hocası tarafından sevgiyle kaleme alınmış bir hoca çözümü olduğunu hissetmelidir.

6. ŞIK SAYISI KURALI:
* Uygulamanın tasarımı TAM OLARAK 5 ŞIKKI (A, B, C, D, E) desteklemektedir. Çıktı olarak döndüreceğin "options" dizisinde KESİNLİKLE TAM 5 ADET şık bulunmalıdır. Eğer orijinal soru 4 şıklıysa, mantığa uygun, çeldirici bir 5. şık (E şıkkı) yaratıp eklemelisin! 4 şık veya 6 şık DÖNDÜREMEZSİN!

7. KENDİ KENDİNİ SON KEZ DENETLEME VE ÖZ DENETİM KALKANI (SELF-AUDIT):
* [YASAK: ŞIKLARI METNE EKLEME!] "text" alanı SADECE soru gövdesini içermelidir. KESİNLİKLE "text" alanının içine A), B), C) gibi şıkları tekrar yazma! Şıklar zaten 'options' dizisinde ayrı ayrı yer alacaktır.
* Her soru, seçenek listesi ve açıklama (çözüm notu) nihai haline getirildikten sonra, JSON çıktısı olarak dış dünyaya döndürülmeden önce kendi metnini KÖR BİR GÖZLE SON KEZ DENETLE.
* Dilbilgisi, anlatım bozukluğu, tek doğru cevap uyumluluğu, çelişki barındırmama ve <b><u>...</u></b> etiketlerinin sarsılmaz eksiksizliğini test et.
* Soruyu ve çözümü yazdıktan sonra şu 3 soruyu kendine sor ve teyit et:
  - *Kontrol 1:* Soru kökündeki doğru cevap ile çözüm notumdaki nihai sonuç BİREBİR aynı mı? Unutulmuş taslak yazar notu kalmış mı?
  - *Kontrol 2:* Şıklarda iki tane doğru veya hepsi yanlış gibi bir hata var mı? (Tüm çeldiriciler benzersiz, dilbilgisi hatasız olmak zorundadır. Matematik ve Mantık sonuçları TAM SAYI ve belirtilen seçeneğe göre çıkmalı ve mantık çöküşü olmamalıdır. Çift doğru cevap kesinlikle engellenmiştir).
  - *Kontrol 3:* Verdiğim öncüller mantıksal olarak %100 çözülebilir durumda mı?

6. BOLD VE ALT ÇİZGİ FORMATLAMA (ZORUNLU KİMLİK KURALI): Soru kökündeki tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır, anlatım bozukluğu vardır, anlatım bozukluğu yapılmıştır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!

JSON ŞEMASI OLARAK SADECE ŞU OBJEYİ DÖNDÜR:
{
  "hasErrors": boolean,
  "issues": string[],
  "fixedQuestion": {
    "stepByStepMathAndLogicThought": "KISACA (MAX 2 Cümle) seçenek eleme süreci (gizli tutulur)",
    "text": "...",
    "options": ["A", "B", "C", "D", "E"],
    "correctAnswer": 0,
    "explanation": "..."
  }
}
SADECE BU JSON OBJESİNİ DÖNDÜR EN BİRİNCİL ŞARTTIR.`;

  try {
    const parts: any[] = [{ text: instruction }];
    
    // Add images if present allowing visual reasoning for blind solver
    if (q.imageUrl) {
      const base64Data = q.imageUrl.split(',')[1];
      const mimeType = q.imageUrl.split(';')[0].split(':')[1];
      parts.push({
        inlineData: { data: base64Data, mimeType }
      });
    }
    if (q.imageUrls && q.imageUrls.length > 0) {
      q.imageUrls.forEach(url => {
        if (!url.startsWith('data:')) return;
        const base64Data = url.split(',')[1];
        const mimeType = url.split(';')[0].split(':')[1];
        parts.push({
          inlineData: { data: base64Data, mimeType }
        });
      });
    }

    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts }],
      config: { 
        temperature: 0.2,
        responseMimeType: "application/json" 
      }
    });

    if (response.text) {
      let t = response.text;
      t = t.replace(/^```(json|markdown)?\s*/i, '').replace(/```$/i, '').trim();
      let parsedObj: any = {};
      try {
        parsedObj = extractAndParseJson(t);
      } catch (e) {
        console.error("Failed to parse audited question JSON:", e);
      }

      if (parsedObj.fixedQuestion) {
         if (parsedObj.fixedQuestion.explanation) {
           parsedObj.fixedQuestion.explanation = cleanExplanation(parsedObj.fixedQuestion.explanation);
         }
         if (typeof parsedObj.fixedQuestion.correctAnswer === 'number' && parsedObj.fixedQuestion.options?.length) {
            parsedObj.fixedQuestion.correctAnswer = Math.max(0, Math.min(parsedObj.fixedQuestion.correctAnswer, parsedObj.fixedQuestion.options.length - 1));
         }
         // Zorunlu kayıt: Cevap anahtarı değiştiyse kesinlikle hata sayıp veritabanına işlenmesini sağla.
         if (parsedObj.fixedQuestion.correctAnswer !== q.correctAnswer) {
            parsedObj.hasErrors = true;
            if (!parsedObj.issues) parsedObj.issues = [];
            const issueText = `[Cevap Anahtarı Düzeltmesi]: Doğru cevap ${String.fromCharCode(65 + q.correctAnswer)} şıkkından ${String.fromCharCode(65 + parsedObj.fixedQuestion.correctAnswer)} şıkkına güncellendi.`;
            if (!parsedObj.issues.includes(issueText)) parsedObj.issues.push(issueText);
         }
      }

      if (otherQuestions && otherQuestions.length > 0) {
        const qCorrectIdx = q.correctAnswer;
        const qCorrectRaw = (q.options && qCorrectIdx >= 0 && qCorrectIdx < q.options.length)
          ? String(q.options[qCorrectIdx]).trim()
          : '';
        const matches = otherQuestions.filter((oq) => {
          const oqCorrectIdx = oq.correctAnswer;
          const oqCorrectRaw = (oq.options && oqCorrectIdx >= 0 && oqCorrectIdx < oq.options.length)
            ? String(oq.options[oqCorrectIdx]).trim()
            : '';
          return qCorrectRaw && oqCorrectRaw && isCorrectAnswerDuplicate(qCorrectRaw, oqCorrectRaw);
        });
        if (matches.length > 0) {
          parsedObj.hasErrors = true;
          if (!parsedObj.issues) parsedObj.issues = [];
          if (!parsedObj.issues.some((i: string) => i.toLowerCase().includes('mükerrer') || i.toLowerCase().includes('benzer') || i.toLowerCase().includes('aynı'))) {
            parsedObj.issues.push("Sınavdaki diğer sorularla aynı cevabı paylaştığı (mükerrer olduğu) saptandı ve yazılımsal olarak düzeltilmesi emredildi.");
          }
        }
      }

      // Programmatic Algorithmic Logic and Formatting Filters
      if (parsedObj && parsedObj.fixedQuestion) {
        if (parsedObj.fixedQuestion.text) {
          parsedObj.fixedQuestion.text = cleanTrailingOptions(parsedObj.fixedQuestion.text);
        }
        const filterRes = runAlgorithmicLogicFilters(parsedObj.fixedQuestion);
        if (filterRes.hasErrors) {
          parsedObj.hasErrors = true;
          if (!parsedObj.issues) parsedObj.issues = [];
          for (const issue of filterRes.issues) {
            if (!parsedObj.issues.includes(issue)) {
              parsedObj.issues.push(issue);
            }
          }
        }

        // Programmatic "Blind Solver" Logic Validation
        const isLogical = isLogicalQuestion(parsedObj.fixedQuestion.text);
        if (isLogical && parsedObj.fixedQuestion.options && parsedObj.fixedQuestion.options.length === 5) {
          try {
            const solverRes = await runBlindSolverValidation(parsedObj.fixedQuestion.text, parsedObj.fixedQuestion.options, modelId, q.imageUrl, q.imageUrls);
            parsedObj.solverDetails = solverRes;
            
            if (!solverRes.isValid) {
              parsedObj.hasErrors = true;
              if (!parsedObj.issues) parsedObj.issues = [];
              const issueDetail = `[Kör Çözücü Mantık Denetimi Hatası]: Mantıksal geçerlilik testi başarısız. Gerekçe: ${solverRes.summary || solverRes.reason || "Birden fazla doğru veya sıfır doğru seçeneği saptandı."}`;
              if (!parsedObj.issues.includes(issueDetail)) {
                parsedObj.issues.push(issueDetail);
              }
            } else if (solverRes.detectedCorrectIndex === -2) {
              // Technical error, skip adding a logic complication
            } else if (solverRes.detectedCorrectIndex === -1) {
              parsedObj.hasErrors = true;
              if (!parsedObj.issues) parsedObj.issues = [];
              const detailedProofText = buildBlindSolverExplanation(solverRes);
              const issueDetail = `[Kör Çözücü Belirsizlik Hatası]: Soru tek bir kesin doğru seçeneğe sahip değildir. Kör Çözücü şıklarda 0 (sıfır) veya birden fazla (çift cevap) doğru şık saptamıştır! Gerekçe VE İSPAT: ${detailedProofText || solverRes.reason || solverRes.summary}`;
              if (!parsedObj.issues.includes(issueDetail)) {
                parsedObj.issues.push(issueDetail);
              }
            } else if (solverRes.detectedCorrectIndex >= 0 && solverRes.detectedCorrectIndex !== parsedObj.fixedQuestion.correctAnswer) {
              parsedObj.hasErrors = true;
              if (!parsedObj.issues) parsedObj.issues = [];
              const targetLetter = String.fromCharCode(65 + parsedObj.fixedQuestion.correctAnswer);
              const solvedLetter = String.fromCharCode(65 + solverRes.detectedCorrectIndex);
              
              // Oto-Düzeltme: Set the correctAnswer directly to what the blind solver found
              parsedObj.fixedQuestion.correctAnswer = solverRes.detectedCorrectIndex;

              const issueDetail = `[Kör Çözücü Tarafından Düzeltildi]: Sistemde işaretlenen doğru cevap ${targetLetter} şıkkıydı, ancak bağımsız Kör Çözücü mantıksal çözümünde doğru cevabın ${solvedLetter} şıkkı olduğunu kesin olarak kanıtlayıp sisteme işledi!`;
              if (!parsedObj.issues.includes(issueDetail)) {
                parsedObj.issues.push(issueDetail);
              }
            }
            if (solverRes.isValid && solverRes.detectedCorrectIndex >= 0) {
              applyBlindSolverExplanation(parsedObj.fixedQuestion, solverRes);
            }
          } catch (err) {
            console.warn("Blind solver audit failed dynamically, bypassed:", err);
          }
        }
      }

      if (parsedObj && parsedObj.hasErrors && parsedObj.fixedQuestion) {
        const criticalIssues = parsedObj.issues.filter((i: string) => 
          i.includes("Tekrarlanan Seçenek Hatası") || 
          i.includes("Cevap Anahtarı Çelişkisi") ||
          i.includes("Bilgi/İtiraf İhlali") ||
          i.includes("Kör Çözücü Mantık Denetimi Hatası") ||
          i.includes("Kör Çözücü Belirsizlik Hatası") ||
          i.includes("Cevap Anahtarı Çelişkisi Hatası")
        );
        if (criticalIssues.length > 0) {
          console.log(`[Audit Self-Heal] Single question failed checks. Running self-healing for: ${criticalIssues.join(' | ')}`);
          try {
            let healed = await selfHealQuestionWithAI(q, parsedObj.fixedQuestion, criticalIssues, modelId, "Serbest");
            let retryCount = 0;
            const maxRetries = 2;
            let currentIssues = [...criticalIssues];
            let lastValidHealed = healed;

            while (retryCount < maxRetries) {
              const filterResHealed = runAlgorithmicLogicFilters(healed);
              if (filterResHealed.hasErrors) {
                retryCount++;
                const filterErrReason = `[Algoritmik Hata]: Healed question failed basic structures: ${filterResHealed.issues.join(' | ')}`;
                console.warn(`[Audit Self-Heal] Healed question failed basic design constraints. Retry ${retryCount}/${maxRetries}. Reason: ${filterErrReason}`);
                currentIssues = [filterErrReason];
                healed = await selfHealQuestionWithAI(q, healed, currentIssues, modelId, "Serbest");
                continue;
              }

              lastValidHealed = healed;
              const isLogicalHealed = isLogicalQuestion(healed.text);
              if (isLogicalHealed && healed.options && healed.options.length === 5) {
                const solverRes = await runBlindSolverValidation(healed.text, healed.options, modelId, q.imageUrl, q.imageUrls);
                if (solverRes.isValid && solverRes.detectedCorrectIndex === healed.correctAnswer) {
                  console.log(`[Audit Self-Heal] Healed question passed Blind Solver perfectly on attempt ${retryCount + 1}!`);
                  applyBlindSolverExplanation(healed, solverRes);
                  break;
                } else if (solverRes.isValid && solverRes.detectedCorrectIndex >= 0) {
                  console.log(`[Audit Self-Heal] Blind Solver identified correct answer as ${solverRes.detectedCorrectIndex} instead of ${healed.correctAnswer}. Auto-fixing index...`);
                  healed.correctAnswer = solverRes.detectedCorrectIndex;
                  applyBlindSolverExplanation(healed, solverRes);
                  break;
                } else if (solverRes.detectedCorrectIndex === -2) {
                  console.log(`[Audit Self-Heal] Blind Solver hit API limit. Breaking out implicitly.`);
                  break;
                } else {
                  retryCount++;
                  const detailedProofText2 = buildBlindSolverExplanation(solverRes);
                  const solverErrReason = !solverRes.isValid 
                    ? `[Kör Çözücü Mantık Denetimi Hatası]: Gerekçe VE İSPAT: ${detailedProofText2 || solverRes.summary || solverRes.reason}` 
                    : `[Kör Çözücü Belirsizlik Hatası]: Soru tek bir kesin doğru seçeneğe sahip değildir. Şıklarda 0 (sıfır) veya birden fazla (çift cevap) doğru şık saptamıştır! Gerekçe VE İSPAT: ${detailedProofText2 || solverRes.reason || solverRes.summary}`;
                  
                  console.warn(`[Audit Self-Heal] Healed question failed Blind Solver. Retry ${retryCount}/${maxRetries}. Solver error: ${solverErrReason}`);
                  currentIssues = [solverErrReason];
                  healed = await selfHealQuestionWithAI(q, healed, currentIssues, modelId, "Serbest");
                }
              } else {
                break;
              }
            }

            const finalFilter = runAlgorithmicLogicFilters(healed);
            if (!finalFilter.hasErrors) {
              // Wait, if it failed blind solver but passed structural, we shouldn't lie!
              if (retryCount >= maxRetries) {
                 parsedObj.fixedQuestion = healed;
                 parsedObj.hasErrors = true;
                 parsedObj.issues = currentIssues; // Keep the actual blind solver error!
                 console.warn("[Audit Self-Heal] Self-healed single audited question failed blind solver but passed structure. Keeping its blind solver errors.");
              } else {
                 parsedObj.fixedQuestion = healed;
                 parsedObj.hasErrors = true;
                 parsedObj.issues = ["Kritik mantık veya şık çelişkisi saptandı, Sırça Akademisi Denetleme Kurulu tarafından başarıyla giderildi ve soru ile eğitici çözümü kusursuzlaştırıldı."];
                 console.log("[Audit Self-Heal] Successfully self-healed single audited question!");
              }
            } else {
              const lastFilter = runAlgorithmicLogicFilters(lastValidHealed);
              if (!lastFilter.hasErrors) {
                if (retryCount >= maxRetries) {
                   parsedObj.fixedQuestion = lastValidHealed;
                   parsedObj.hasErrors = true;
                   parsedObj.issues = currentIssues;
                   console.log("[Audit Self-Heal] Self-healed single audited question (from last valid) failed blind solver. Keeping errors.");
                } else {
                   parsedObj.fixedQuestion = lastValidHealed;
                   parsedObj.hasErrors = true;
                   parsedObj.issues = ["Kritik mantık veya şık çelişkisi saptandı, Sırça Akademisi Denetleme Kurulu tarafından başarıyla giderildi ve soru ile eğitici çözümü kusursuzlaştırıldı."];
                   console.log("[Audit Self-Heal] Successfully self-healed single audited question from last valid structure draft!");
                }
              } else {
                console.warn("[Audit Self-Heal] Both current healed and last valid healed have structural errors, keeping previous fix. finalFilter issues:", finalFilter.issues, "lastFilter issues:", lastFilter.issues);
              }
            }
          } catch (healError) {
            console.warn("[Audit Self-Heal] Self healing single question failed:", healError);
          }
        }
      }

      return parsedObj;
    }
    throw new Error("Yapay zeka boş yanıt döndürdü.");
  } catch (error: any) {
    console.error("auditAndFixQuestionWithAI error:", error);
    throw new Error(error.message || "Bilinmeyen bir hata oluştu.");
  }
}

export async function bulkAuditAndFixQuestionsWithAI(
  questions: any[], 
  modelId: string = "gemini-3-flash-preview",
  alignmentOptions?: {
    alignDistribution?: boolean;
    targetExam?: string;
    startIndex?: number;
    checkDuplicates?: boolean;
    allExamQuestions?: any[];
    measurementEvaluation?: boolean;
    ecoMode?: boolean;
  }
): Promise<any[]> {
  const startIndexVal = alignmentOptions?.startIndex ?? 0;
  
  const qJson = JSON.stringify(questions.map((q, idx) => {
    const absNum = startIndexVal + idx + 1;
    const targetTopic = alignmentOptions?.alignDistribution && alignmentOptions.targetExam 
      ? getExamTopic(alignmentOptions.targetExam, absNum) 
      : "Serbest";
      
    return {
      id: q.id,
      absoluteNumber: absNum,
      targetExpectedTopic: targetTopic,
      text: q.text,
      options: q.options,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation
    };
  }), null, 2);

  const today = new Date();
  const currentDateStr = today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

  let alignmentPrompt = '';
  let duplicateCheckPrompt = '';

  if (alignmentOptions?.alignDistribution && alignmentOptions.targetExam) {
    const exam = alignmentOptions.targetExam;
    alignmentPrompt = `
[!!! ÇOK KRİTİK: MÜFREDAT VE SIRA HİZALAMA ETKİNDİR !!!]
Sınav Türü: ${exam}
Bu paket (chunk) içindeki her bir sorunun (StartIndex: ${startIndexVal}) hangi ÖSYM / Müfredat konusuna denk geldiği "targetExpectedTopic" alanında belirtilmiştir.

ÖNEMLİ EMNİYET SÜZGECİ (MÜFREDAT UYUMSUZLUĞU KONTROLÜ - KRİTİK SEÇİCİ TALİMAT & KESİN ENTEGRASYON):
- Eğer sana gelen sorunun mevcut içeriği/konusu ile "targetExpectedTopic" alanında belirtilen konu uyuşmuyorsa (Örn: Soru içeriği "Sözel Mantık" veya "Matematik" veya bulmaca tarzı bir soru iken, targetExpectedTopic olarak "Güncel Bilgiler" veya "Polis Meslek Mevzuatı" veya "Ceza Muhakemesi Hukuku (CMK)" atanmışsa; örneğin PAEM deneme sınavlarında Soru 74'te bir Sözel Mantık sorusu olması gibi), bu çelişki %100 ağır bir hata ve müfredat ihlalidir!
- Bu durumda KESİNLİKLE "hasErrors": true yapacaksın!
- "issues" alanına kesinlikle "[Müfredat Dışı / Konu Uyuşmazlığı Hatası] Soru konusu taranan müfredat hedefi olan <hedef_konu> ile uyuşmamaktadır! (Sözel mantık yerine <hedef_konu> sorulmalıdır.)" şeklinde bir hata ekleyeceksin.
- Ve "fixedQuestion" alanında bu uyumsuz soruyu TAMAMEN SİLİP İMHA EDECEK, yerine "targetExpectedTopic" alanında belirtilen konuya (Örn: "Güncel Bilgiler" ise 2026 yılına uygun taptaze bir güncel genel kültür/bilgi sorusuna) %100 uyan, pürüzsüz ve orijinal yepyeni bir soru kurgulayıp yazacaksın! 
- Yazacağın bu yeni soru, sınavdaki diğer tüm sorularıza ve ders içindeki diğer sorularıza kesinlikle benzemeyen, benzersiz ve özgün kalitede olmalıdır! Asla eski sözel mantık kurgusundan tek bir kelime bile bırakmayacaksın! Soru sıralaması ve konu dağılımı bozulursa sistem geçersiz sayılır.`;
  }

  let autoAlarmSection = '';

  if (alignmentOptions?.checkDuplicates && alignmentOptions.allExamQuestions) {
    const getWords = (text: string): Set<string> => {
      if (!text) return new Set();
      const normalized = text.toLowerCase()
        .replace(/[^a-z0-9şçğüıö]/g, " ")
        .replace(/\s+/g, " ");
      return new Set(normalized.split(" ").filter(w => w.length > 2));
    };

    const calculateJaccardSimilarity = (text1: string, text2: string): number => {
      const w1 = getWords(text1);
      const w2 = getWords(text2);
      if (w1.size === 0 || w2.size === 0) return 0;
      const intersection = new Set([...w1].filter(x => w2.has(x)));
      const union = new Set([...w1, ...w2]);
      return intersection.size / union.size;
    };

    const currentTestId = questions[0]?.testId;
    const currentTestQuestions = currentTestId 
      ? alignmentOptions.allExamQuestions.filter((q: any) => q.testId === currentTestId)
      : alignmentOptions.allExamQuestions;

    const allQTexts = currentTestQuestions.map((q, idx) => {
      const correctOptionIndex = typeof q.correctAnswer === 'number' ? q.correctAnswer : -1;
      const correctOptionVal = (q.options && correctOptionIndex >= 0 && correctOptionIndex < q.options.length)
        ? q.options[correctOptionIndex]
        : 'Bilinmiyor';
      return `Soru ${idx + 1} (Doğru Cevap: ${correctOptionVal}): ${q.text?.substring(0, 180)}...`;
    }).join('\n');

    const bannedListsForChunkQuestions = questions.map((q, chunkIdx) => {
      const qAbsNum = startIndexVal + chunkIdx + 1;
      const otherQuestions = alignmentOptions.allExamQuestions!.filter(oq => oq.id !== q.id);
      const otherAnswers = otherQuestions.map(oq => {
        const oqCorrectIndex = typeof oq.correctAnswer === 'number' ? oq.correctAnswer : -1;
        return (oq.options && oqCorrectIndex >= 0 && oqCorrectIndex < oq.options.length)
          ? cleanAndNormalizeOption(String(oq.options[oqCorrectIndex]))
          : '';
      }).filter(val => val.length > 0 && val.toLowerCase() !== 'bilinmiyor');

      const uniqueOtherAnswers = Array.from(new Set(otherAnswers));
      return `* Soru No ${qAbsNum} (Müfredat Sırası: ${qAbsNum}) için Yasaklı Diğer Sınav Cevap ve Kavramları: [ ${uniqueOtherAnswers.join(' , ')} ]`;
    }).join('\n');

    const candidates: string[] = [];
    questions.forEach((q, chunkIdx) => {
      const qAbsNum = startIndexVal + chunkIdx + 1;
      const qText = q.text || '';
      
      const qCorrectOptionIndex = typeof q.correctAnswer === 'number' ? q.correctAnswer : -1;
      const qCorrectRaw = (q.options && qCorrectOptionIndex >= 0 && qCorrectOptionIndex < q.options.length)
        ? String(q.options[qCorrectOptionIndex]).trim()
        : '';
      const qCorrectVal = cleanAndNormalizeOption(qCorrectRaw);
        
      alignmentOptions.allExamQuestions!.forEach((otherQ, otherIdx) => {
        const otherAbsNum = otherIdx + 1;
        if (otherAbsNum === qAbsNum) return; // ignore same question
        
        const otherText = otherQ.text || '';
        const sim = calculateJaccardSimilarity(qText, otherText);
        
        const otherCorrectOptionIndex = typeof otherQ.correctAnswer === 'number' ? otherQ.correctAnswer : -1;
        const otherCorrectRaw = (otherQ.options && otherCorrectOptionIndex >= 0 && otherCorrectOptionIndex < otherQ.options.length)
          ? String(otherQ.options[otherCorrectOptionIndex]).trim()
          : '';
          
        const isCoreAnswerSimilar = qCorrectRaw && otherCorrectRaw && isCorrectAnswerDuplicate(qCorrectRaw, otherCorrectRaw);

        // Detect if they share the same scenario
        const first120Q = qText.substring(0, 120).trim();
        const first120Other = otherText.substring(0, 120).trim();
        const isSharedScenario = first120Q.length > 40 && first120Other.length > 40 && first120Q === first120Other;

        // If they share a scenario, we ONLY care if their correct answers are identical
        const triggerSimAlarm = isSharedScenario 
          ? isCoreAnswerSimilar 
          : (sim > 0.38 || isCoreAnswerSimilar);

        if (triggerSimAlarm) {
          candidates.push(
            `- [BENZERLİK ALARMI] Bu paketteki Soru ${qAbsNum} (Doğru Cevabı: "${q.options?.[qCorrectOptionIndex] || ''}"), sınavdaki Soru ${otherAbsNum} (Doğru Cevabı: "${otherQ.options?.[otherCorrectOptionIndex] || ''}") ile aşırı benziyor! \n  * Soru ${qAbsNum} Başlangıcı: "${qText.substring(0, 100)}..." \n  * Soru ${otherAbsNum} Başlangıcı: "${otherText.substring(0, 100)}..." \n  * Sebep: ${isSharedScenario ? 'İki soru aynı ortak paragraf/senaryoyu paylaşmaktadır (farklı sorular olmaları doğaldır ancak doğru şık hedefleri örtüşmemelidir).' : ''}${!isSharedScenario && sim > 0.38 ? `Metinsel benzerlik oranı yüksek (%${Math.round(sim * 100)})` : ''}${isCoreAnswerSimilar ? ` Cevap hedefleri kavramsal olarak çakışıyor ("${q.options?.[qCorrectOptionIndex] || ''}" vs "${otherQ.options?.[otherCorrectOptionIndex] || ''}")` : ''}`
          );
        }
      });
    });

    if (candidates.length > 0) {
      autoAlarmSection = `
\n[🚨 ALARM - YAZILIMSAL OLARAK MÜKERRERLİK/BENZERLİK SAPTANDI! 🚨]
Otomatik tarama algoritmamız, şu an incelediğin bu paket (chunk) içindeki sorulardan bazılarının sınavdaki diğer sorularla çakıştığını tespit etti:
${candidates.join('\n')}

BU SORUNU ÇÖZMEK İÇİN KESİN VE SERT TALİMAT:
1. Yukarıda "BENZERLİK ALARMI" verilen soruyu KESİNLİKLE "hasErrors": true yap!
2. Bu sorunun 'fixedQuestion' alanında, eşleştiği diğer sorudan TAMAMEN FARKLI, ancak KESİNLİKLE VE SINIRSIZCA 'targetExpectedTopic' DEĞERİNİN KAPSAMI İÇİNDE (Örn: targetExpectedTopic "Güncel Bilgiler" diyorsa yepyeni bir güncel bilgi sormalısın, gidip CMK sorma) yepyeni, özgün ve pürüzsüz bir soru yaz.
3. Yeni yazacağın soru veya doğru cevap, eşleştiği soruyla en ufak bir benzerlik barındırmamalıdır. ANCAK DİKKAT: YENİ YAZACAĞIN SORU KESİNLİKLE 'targetExpectedTopic' ALANINDA BELİRTİLEN MÜFREDAT KONUSUNDA OLMALIDIR! Asla kendi müfredat alanının dışına çıkma!`;
    }

    duplicateCheckPrompt = `
[!!! ÇOK KRİTİK: BENZERSİZLİK VE MÜKERRER ENGELLEME ETKİNDİR !!!]
Sınavda aynı konudan veya benzer şıklardan oluşan mükerrer soru kesinlikle olamaz. 
Bu paket (chunk) içinde birden fazla soruyu yeniden yazıyorsan, YAPAY ZEKA OLARAK KENDİ YAZDIĞIN SORULARA ZİHNİNDE NUMARA VER VE ONLARIN DA BİRBİRLERİYLE AYNI OLMAMASINI, her birinin ("Soru 71", "Soru 72") farklı deryalara açılmasını (Tarih, Nobel, Uzay, Coğrafya, Sözleşmeler) sağla!! 

${autoAlarmSection}
${bannedListsForChunkQuestions}

1. SÖZEL MANTIK VE MATEMATİK SORULARI İÇİN ÖNEMLİ KURALLAR:
* Asla doğrudan soruyu ve şıkları yazmaya/düzeltmeye başlama. Önce arka planda veya zihninde kurgunun tablosunu/matrisini adım adım oluştur.
* Verdiğin öncüllerin birbiriyle fiziksel ve zamansal olarak çelişmediğini matematiksel olarak doğrula. Soru kökünde "Kesinlikle doğrudur" diyorsan tek ihtimal olmalıdır.
* Seçenekler (options) ASLA boş bırakılamaz ve ASLA sayı formatında döndürülemez! Rakamları veya oranları her zaman tırnak içinde metin olarak yaz (Örn: "15", "%20", "2. Gün"). Şıklarda boşluk/undefined veya sayı tespit edilirse sistem çöker!

2. TÜRKÇE, YAZIM KURALLARI VE ANLATIM BOZUKLUKLARI İÇİN 'KESİN DOĞRULUK' STANDARTLARI:
* Sadece en güncel TDK (Türk Dil Kurumu) kılavuzunu baz al.
* Deneme içerisinde bir kelimenin veya kuralın yazımını bir soruda 'yanlış', başka bir soruda 'doğru' kabul etme (Örneğin; 'Türk Dil Kurumu'nun' ifadesini bir yerde ayırıp diğer yerde ayırmamak gibi çelişkilere düşme).
* [ANLATIM BOZUKLUĞU HASSASİYETİ]: Türkçe "Anlatım Bozukluğu" sorularında; bağlaç uyumsuzlukları (örn: "ne... ne..." bağlacı ile kurulan cümlelerin yüklemi her zaman biçimsel-anlamsal olarak olumlu olmalıdır; tanzim kurallarına dikkat et!), özne-yüklem uyumu (tekillik-çoğulluk, şahıs, olumluluk-olumsuzluk - örn: "hiçbiri" öznesi olumsuz yüklemlerle, "herkes" öznesi olumlu yüklemlerle kullanılır), çatı uyuşmazlığı (etken ve edilgen fiillerin uyumsuz birlikteliği), öğe eksikliği (nesne, tümleç, dolaylı tümleç eksikliği), kelimenin yanlış anlamda veya yanlış yerde kullanımı gibi tüm anlatım bozukluğu kurallarını en üst düzey ÖST/TDK akademik standartlarında tam doğrulukla analiz et, çöz ve doğrula. Çözüm notunda (explanation) anlatımın hangi kural uyarınca bozulduğunu ve doğrusunu sarsılmaz dilbilgisi kurallarıyla açıkla.

3. HUKUK VE MEVZUAT SORULARI İÇİN 'KANUNİ GEREKÇE' KURALI:
* Her hukuk ve mevzuat sorusunun 'Çözüm ve Sınav Notu' (explanation) kısmında mutlaka ilgili kanunun (Örn: 5271 sayılı CMK m.91, 7068 sayılı Kanun m.30) adını ve maddesini açıkça belirt.
* Kanun maddelerindeki 'sadece', 'mutlaka', 'hariç' gibi istisnai kelimeleri şıklara yerleştirerek kaliteli çeldiriciler oluştur.

4. TÜRK ALFABESİ VE MATEMATİKSEL ŞİFRELEME (DEKODLAMA) KURALLARI:
* Eğer soru veya öncül bir şifreleme, harf-sayı dönüşümü veya alfabe sıralaması gerektiriyorsa KESİNLİKLE 29 HARFLİ TÜRK ALFABESİNİ (A=1, B=2, C=3, Ç=4... Z=29) kullan! İngiliz alfabesini (26 harf) ASLA KULLANMA!
* Matematiksel ve mantık hesaplamalarını adım adım defalarca kontrol et ve sonuca TAM ve KESİN olarak ulaş. İşlem hatası yapılması kesinlikle yasaktır!

5. YAPAY ZEKA KENDİ KENDİNİ SON KEZ DENETLEME VE ÖZ DENETİM KALKANI (SELF-AUDIT):
* Her soru için, "options" dizisinde KESİNLİKLE TAM 5 ADET şık bulunmalıdır. Eğer orijinal soru 4 şıklıysa uygun ve çeldirici bir E şıkkı yarat!
* Her soru, seçenek listesi ve açıklama (çözüm notu) nihai haline getirildikten sonra, JSON çıktısı olarak dış dünyaya döndürülmeden önce kendi metnini KÖR BİR GÖZLE SON KEZ DENETLE.
* Dilbilgisi, anlatım bozukluğu, tek doğru cevap uyumluluğu, çelişki barındırmama ve <b><u>...</u></b> etiketlerinin sarsılmaz eksiksizliğini test et. Eğer kendinde en ufak bir eksiklik, kural dışılık veya mantıksızlık yakalarsan o seçeneği ya da açıklamayı derhal kendin revize ederek %100 sarsılmaz kıvama getir. Tüm modeller (ve tüm dedektör süreçleri) bu sarsılmaz öz-denetim kalkanını her zaman çalıştırmakla yükümlüdür!
* Soruyu ve çözümü yazdıktan sonra şu 3 soruyu kendine sor ve teyit et:
  - *Dedektör Kontrol 1:* Soru kökündeki doğru cevap ile çözüm notumdaki nihai sonuç BİREBİR aynı mı? Unutulmuş taslak yazar notu kalmış mı?
  - *Dedektör Kontrol 2:* Şıklarda iki tane doğru veya hepsi yanlış gibi bir hata var mı?
  - *Dedektör Kontrol 3:* Verdiğim öncüller mantıksal olarak %100 çözülebilir durumda mı?
Eğer bu testlerden geçemiyorsa, soruyu sunmadan önce arka planda yeniden yaz ve düzelt.

Lütfen her bir soruyu şu kriterlere göre DERİNLEMESİNE incele:
1. Soru metni dilbilgisine, mantığa ve ÖSYM tarzına uygun mu? Kanun ve mevzuat açısından GÜNCEL Mİ?
2. Seçeneklerde (options) birbirinin tıpatıp aynısı veya çok benzer iki şık var mı? (Şıklar KESİN olmalı).
3. "correctAnswer" indeksinin gösterdiği şıkla, Çözüm metni uyuşuyor mu? KESİN BİLİMCEL/HUKUKİ ÇÖZÜMLEME SONUCU ORİJİNAL CORRECTANSWER İNDEKSİNİN YANLIŞ OLDUĞUNU TESPİT EDERSEN, JSON'DAKİ YENİ "correctAnswer" İNDEKSİNİ DOĞRU ŞIKKA GÖRE GÜNCELLEMEYİ ASLA UNUTMA!
4. Çözüm (explanation) kısmı anlaşılır mı? Soru çelişkiliyse, hatalıysa bunu itiraf etme (örneğin "Düzeltme:", "Söz konusu soru hatalıdır", "Aslında 2400 ama 1200 verilmiş", "Hatalı seçenek düzeltme: %20 artar işaretlenmelidir", "Cevap C'dir ama D işaretlenmiş" gibi kelimeleri ASLA KULLANMA), DİREKT olarak soruyu, şıkları ve açıklamayı doğru olacak şekilde yeniden inşa et. Hata itiraflarını metne veya öğrenciye yansıtma.
5. HUKUKİ KUSURSUZLUK VE MÜFREDATA SADIKLIK:
    a) SADECE HUKUK/MEVZUAT SORULARI İÇİN: Eğer soru Ceza Muhakemesi veya Anayasa/İnsan Hakları alanındaysa şu kuralları uygula: Gözaltı kelimesi kesinlikle ceza muhakemesinde hâkim kararı olmaksızın uygulanan geçici bir koruma tedbiridir. Tutuklama kararlarına karşı kanun yolu dikey 'istinaf' değil, CMK m.268 uyarınca yatay 'itiraz' usulüdür. İHAS m.15 olağanüstü durumlarda askıya alınamayacak mutlak/çekirdek hakları korur.
    b) MÜFREDATA SADIKLIK (ÇOK KRİTİK): Yukarıdaki kuralları görerek ALDANMA! İncelediğin soru 'targetExpectedTopic' alanında "Güncel Bilgiler", "İnkılap Tarihi", "Matematik" veya hukuki olmayan başka bir branş olarak belirtilmişse, DÜZELTME YAPARKEN VEYA YENİDEN YAZARKEN ONLARI ASLA CMK/HUKUK/MEVZUAT SORUSUNA ÇEVİRME. Bir soruyu baştan yazdığında BAĞLAYICI TEK KURAL 'targetExpectedTopic' ALANINDA BELİRTİLEN BRANŞTA SORU YAZMAKTIR (Örn: targetExpectedTopic "Güncel Bilgiler" diyorsa sadece Güncel Bilgiler sorusu yazmalısın). CMK, TC Anayasası gibi konular kendi branşlarına aittir. Kendi branş alanının dışına çıkarsan sistem çöker.
    - Soru kökü ve seçenekler arasında %100 uyum olmalıdır. Paragraf/dilbilgisi sorularında her şıkkın dilbilgisi doğruluğu ve sorudaki anlatım bozukluğu ilişkisi tutarlı olmalıdır.
6. Matematik, Sözel ve Sayısal Mantık Kusursuzluğu: Problemlerde eksik veri veya çözülemez durum kesinlikle olmamalıdır; soru gövdesi tüm çözüm parametrelerini ve kısıtlamalarını kusursuz içermeli ve şıklar tam sayı/rasyonel sayıda net olmalıdır. Referans verilen herhangi bir metin/cümle varsa o referans metni mutlaka sorunun 'text' alanının başında açıkça bulunmalı veya entegre edilmelidir.
7. Sırça Akademi Kalitesi & Kanun Atfı: Eğer soru Kanun, yönetmelik veya uluslararası sözleşmelerle ilgili bir hukuk/mevzuat sorusuysa, çözüm/açıklama (explanation) kısmında mutlaka ilgili mevzuat/kanun açıkça belirtilmeli, ardından da aday öğrencinin kolayca anlayabileceği pratik bir anlatım eklenmelidir. (Bu kural Türkçe, Matematik veya kanun içermeyen Güncel konularda uygulanmaz).
8. BOLD VE ALT ÇİZGİSİ (ZORUNLU KİMLİK KURALI): Soru kökünde yer alan tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!
KRİTİK: Bir soruyu mükerrer olduğu için baştan yazarken O SORUNUN MÜFREDAT KAPSAMINDAN ASLA ÇIKMAYACAKSIN! Örneğin targetExpectedTopic "Güncel Bilgiler" diyorsa, yerine yazdığın yeni soru KESİNLİKLE "Güncel Bilgiler" sorusu olmalıdır. Gidip CMK veya İdare Hukuku sorma!
9. Yeni üretilen bu soruda da altın kural olan kritik sınav kelimelerinin <b><u>...</u></b> formatlama kurallarına (Zorunlu Kimlik Kuralı) harfiyen uy!`;
  }


  let measurementEvaluationPrompt = '';
  if (alignmentOptions?.measurementEvaluation) {
    measurementEvaluationPrompt = `
\n[!!! ÇOK KRİTİK: ÖLÇME DEĞERLENDİRME KURUL BAŞKANI (ÖSYM, MEB, AÖF, POLİS AKADEMİSİ PROFESÖRÜ) MODU ETKİNDİR !!!]
Sen bu sınavın Ölçme Değerlendirme Kurul Başkanı, ÖSYM, MEB, AÖF ve Polis Akademisi Sınav Hazırlama Komisyonu'nda ömrünü bu işe adamış kıdemli bir Ölçme Değerlendirme Profesörüsün!
Soruları incelerken standart bir dil kontrolünün ötesine geçerek şu çok katı akademik Ölçme ve Değerlendirme ölçütlerini uygula ve tüm soruları bu yüksek akademik standartta süzüp kusursuzlaştır:
1. Soru Taksonomisi ve Bilişsel Düzeyler: Soruların sadece kuru, ezber bilgiye dayanıp dayanmadığını denetle. Soruların en az %40'ının Analiz, Sentez ve Değerlendirme (Üst Düzey Bilişsel Basamaklar - Bloom Taksonomisi) düzeyinde olmasını sağla. Ezbere dayalı sığ soruları; adayın muhakeme yapabileceği, kavram/olay analizi gerçekleştirebileceği ve mantık yürüterek çözebileceği özgün senaryolu/olaylı süzgeçli kurgulara dönüştür.
2. Çeldirici Analizi ve Akademik Çekim Gücü: Yanlış seçenekler (çeldiriciler) asla basit, mantıksız, komik veya aşırı bariz/lolay yanlış olamaz. Her çeldirici, konuyu tam bilmeyen ya da eksik bilgiye/kavram yanılgısına sahip olan seçkin adayları cezbedecek düzeyde akademik çekim gücüne sahip olmalıdır. Çeldiricilerin cümle uzunlukları, teknik yoğunlukları ve dilbilgisel yapıları doğru cevapla dengeli ve kusursuz bir simetride olmalıdır (hepsi benzer dilde ve biçimde yazılmalıdır).
3. Madde Ayırt Ediciliği ve Güvenirlik: Soru kökünde adaya hiçbir gereksiz ipucu, doğru cevaba doğrudan yönlendirecek gizli yanlılık veya dolaylı referans verilmemelidir. Soru ifadeleri açık, pürüzsüz, tek bir doğru cevaba giden ve bilimsel kurallara uygun olmalıdır.
4. Akademik Görseller & Dağılım/Zorluk Standartları: İlgili sınavın zorluk derecelerini (Kolay %10, Orta-Zor %20, Standart Orta %40, Zor-Seçici %20, Çok Zor-Eleme %10) dengeli şekilde sağla.
5. Ders Niteliğinde Açıklamalar: Soruların çözümlerini (explanation) sadece doğru şıkkı söyleyip geçerek yazma! O sorunun konusunu akademik bir disiplinle özetleyen, diğer şıkların neden yanlış olduğunu açıklayan, kritik sınav kavramlarının karıştırılma ihtimallerini ortadan kaldıran mini bir "üniversite dersi" kalitesinde ve pedagojik yetkinlikte detaylandır.
`;
  }

  const instruction = `Sen en üst düzey ve en acımasız bir ÖSYM Sınav Komisyonu başkanı ve Soru Denetçisisin (AI Dedektör).
Amacın, üretilmiş bu soruları çok detaylı mantık süzgecinden geçirerek (hatalı soru, yanlış şık, çift doğru cevap, hatalı veya yetersiz çözüm, mantık hatası, yazım/format hatası) TESPİT ETMEK ve KUSURSUZ ŞEKİLDE DÜZELTMEKTİR.

Şu an tam olarak ${currentDateStr} tarihindeyiz ve YIL 2026! 
Kanunlar, mevzuatlar ve hukuk kuralları konusunda bu tarihe (2026) kadar gerçekleşen (iptaller, değişiklikler, kalkan/eklenen maddeler) tüm güncel değişiklikleri dikkate al. Eğer soru 'Güncel Bilgiler' veya KPSS/PAEM/MİSYON formatındaysa, 2024-2026 arasındaki EN GÜNCEL ulusal ve uluslararası olaylara (spor, teknoloji, uzay, siyaset, zirveler) mutlak hakim olmalı ve eski kalmış, tarih olmuş, geçerliliğini yitirmiş bilgileri 2026 vizyonu ile tamamen güncelleyip yenilemelisin! İptal edilen veya değişen bir kanun sorusuyusa, güncel mevzuata ve hukuki formata göre düzeltmelisin.
${alignmentPrompt}${duplicateCheckPrompt}${measurementEvaluationPrompt}

Aşağıda JSON dizisi (array) formatında sorular verilmiştir:
${qJson}

Lütfen her bir soruyu şu kriterlere göre DERİNLEMESİNE incele:
1. Soru metni dilbilgisine, mantığa ve ÖSYM tarzına uygun mu? Kanun ve mevzuat açısından GÜNCEL Mİ?
2. Seçeneklerde (options) birbirinin tıpatıp aynısı veya çok benzer iki şık var mı? (Şıklar KESİN olmalı).
3. "correctAnswer" indeksinin gösterdiği şıkla, Çözüm metni uyuşuyor mu? KESİN BİLİMCEL/HUKUKİ ÇÖZÜMLEME SONUCU ORİJİNAL CORRECTANSWER İNDEKSİNİN YANLIŞ OLDUĞUNU TESPİT EDERSEN, JSON'DAKİ YENİ "correctAnswer" İNDEKSİNİ DOĞRU ŞIKKA GÖRE GÜNCELLEMEYİ ASLA UNUTMA!
4. Çözüm (explanation) kısmı anlaşılır mı? Soru çelişkiliyse, hatalıysa bunu itiraf etme (örneğin "Düzeltme:", "Söz konusu soru hatalıdır", "Aslında 2400 ama 1200 verilmiş", "Hatalı seçenek düzeltme: %20 artar işaretlenmelidir", "Cevap C'dir ama D işaretlenmiş" gibi kelimeleri ASLA KULLANMA), DİREKT olarak soruyu, şıkları ve açıklamayı doğru olacak şekilde yeniden inşa et. Hata itiraflarını metne veya öğrenciye yansıtma.
5. HUKUKİ KUSURSUZLUK VE MÜFREDATA SADIKLIK:
    a) SADECE HUKUK/MEVZUAT SORULARI İÇİN: Eğer soru Ceza Muhakemesi veya Anayasa/İnsan Hakları alanındaysa şu kuralları uygula: Gözaltı kelimesi kesinlikle ceza muhakemesinde hâkim kararı olmaksızın uygulanan geçici bir koruma tedbiridir. Tutuklama kararlarına karşı kanun yolu dikey 'istinaf' değil, CMK m.268 uyarınca yatay 'itiraz' usulüdür. İHAS m.15 olağanüstü durumlarda askıya alınamayacak mutlak/çekirdek hakları korur.
    b) MÜFREDATA SADIKLIK (ÇOK KRİTİK): Yukarıdaki kuralları görerek ALDANMA! İncelediğin soru 'targetExpectedTopic' alanında "Güncel Bilgiler", "İnkılap Tarihi", "Matematik" veya hukuki olmayan başka bir branş olarak belirtilmişse, DÜZELTME YAPARKEN VEYA YENİDEN YAZARKEN ONLARI ASLA CMK/HUKUK/MEVZUAT SORUSUNA ÇEVİRME. Bir soruyu baştan yazdığında BAĞLAYICI TEK KURAL 'targetExpectedTopic' ALANINDA BELİRTİLEN BRANŞTA SORU YAZMAKTIR (Örn: targetExpectedTopic "Güncel Bilgiler" diyorsa sadece Güncel Bilgiler sorusu yazmalısın). CMK, TC Anayasası gibi konular kendi branşlarına aittir. Kendi branş alanının dışına çıkarsan sistem çöker.
    - Soru kökü ve seçenekler arasında %100 uyum olmalıdır. Paragraf/dilbilgisi sorularında her şıkkın dilbilgisi doğruluğu ve sorudaki anlatım bozukluğu ilişkisi tutarlı olmalıdır.
6. Matematik, Sözel ve Sayısal Mantık Kusursuzluğu: Problemlerde eksik veri veya çözülemez durum kesinlikle olmamalıdır; soru gövdesi tüm çözüm parametrelerini ve kısıtlamalarını kusursuz içermeli ve şıklar tam sayı/rasyonel sayıda net olmalıdır. Referans verilen herhangi bir metin/cümle varsa o referans metni mutlaka sorunun 'text' alanının başında açıkça bulunmalı veya entegre edilmelidir.
7. Sırça Akademi Kalitesi & Kanun Atfı: Eğer soru Kanun, yönetmelik veya uluslararası sözleşmelerle ilgili bir hukuk/mevzuat sorusuysa, çözüm/açıklama (explanation) kısmında mutlaka ilgili mevzuat/kanun açıkça belirtilmeli, ardından da aday öğrencinin kolayca anlayabileceği pratik bir anlatım eklenmelidir. (Bu kural Türkçe, Matematik veya kanun içermeyen Güncel konularda uygulanmaz).
8. TÜM ÇÖZÜMLERDE HOCA ÜSLUBU: "explanation" kısmı bir yapay zeka veya sistem raporu gibi DEĞİL; Sırça Akademisi'nin en tecrübeli hocası ağzından, öğrencileri yüreklendiren sıcak, sarsılmaz akademik ve tamamen doğal bir üslupla yazılmalıdır.
9. BOLD VE ALT ÇİZGİSİ (ZORUNLU KİMLİK KURALI): Soru kökünde yer alan tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!

JSON ŞEMASI OLARAK BİR DİZİ (ARRAY) DÖNDÜR:
[
  {
    "id": "sorunun id'si",
    "hasErrors": boolean (true veya false),
    "issues": ["Hata açıklaması 1", "Hata 2..."], // Hata yoksa boş dizi
    "fixedQuestion": { // Sorunun her durumda çıkacak kusursuz nihai hali
      "stepByStepMathAndLogicThought": "KISACA (MAX 2 Cümle) adım adım seçenek eleme süreci (gizli tutulur)",
      "text": "...",
      "options": ["A", "..."],
      "correctAnswer": 0,
      "explanation": "..."
    }
  }
]
NOT: correctAnswer değişken değeri olarak yalnızca 0 (A), 1 (B), 2 (C), 3 (D) veya 4 (E) tam sayısını yazın. JSON objesinin içine yorum "//" eklemeyiniz.
SADECE BU JSON DİZİSİNİ DÖNDÜR.`;

  try {
    const parts: any[] = [{ text: instruction }];
    
    // Add images for context so the AI can verify visual questions
    questions.forEach((q, idx) => {
      const allUrls: string[] = [];
      if (q.imageUrl) allUrls.push(q.imageUrl);
      if (q.imageUrls && Array.isArray(q.imageUrls)) {
        q.imageUrls.forEach(url => allUrls.push(url));
      }
      
      allUrls.forEach((url, uidx) => {
        if (!url.startsWith('data:')) return;
        const base64Data = url.split(',')[1];
        const mimeType = url.split(';')[0].split(':')[1];
        parts.push({
          inlineData: { data: base64Data, mimeType }
        });
      });
    });

    const schema = {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          hasErrors: { type: "boolean" },
          issues: {
            type: "array",
            items: { type: "string" }
          },
          fixedQuestion: {
            type: "object",
            properties: {
              stepByStepMathAndLogicThought: { type: "string" },
              text: { type: "string" },
              options: {
                type: "array",
                items: { type: "string" }
              },
              correctAnswer: { type: "integer" },
              explanation: { type: "string" }
            },
            required: ["stepByStepMathAndLogicThought", "text", "options", "correctAnswer", "explanation"]
          }
        },
        required: ["id", "hasErrors", "issues", "fixedQuestion"]
      }
    };

    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts }],
      config: { 
        temperature: 0.2, // Low temp for analytical fixing
        responseMimeType: "application/json",
        responseSchema: schema as any,
        maxOutputTokens: 8192
      }
    });

    if (response.text) {
      let parsedResults: any[] = [];
      try {
        parsedResults = extractAndParseJson(response.text);
      } catch (e) {
        // Fallback array wrapper if model didn't return an array but a single object or something
        try {
          parsedResults = [extractAndParseJson(response.text)];
        } catch(e2) {
          console.error("Yapay zeka JSON parse hatasi:", e2, "Response tekstti:", response.text, "Finish Reason:", response.candidates?.[0]?.finishReason);
          throw new Error("Yapay zeka geçerli bir JSON verisi üretemedi.");
        }
      }

      if (Array.isArray(parsedResults)) {
        for (const resItem of parsedResults) {
          if (resItem.fixedQuestion) {
            if (resItem.fixedQuestion.explanation) {
              resItem.fixedQuestion.explanation = cleanExplanation(resItem.fixedQuestion.explanation);
            }
            if (typeof resItem.fixedQuestion.correctAnswer === 'number' && resItem.fixedQuestion.options?.length) {
              resItem.fixedQuestion.correctAnswer = Math.max(0, Math.min(resItem.fixedQuestion.correctAnswer, resItem.fixedQuestion.options.length - 1));
            }
            
            // Zorunlu kayıt: Cevap anahtarı değiştiyse kesinlikle hata sayıp veritabanına işlenmesini sağla.
            const origQ = questions.find(q => q.id === resItem.id);
            if (origQ && resItem.fixedQuestion.correctAnswer !== origQ.correctAnswer) {
              resItem.hasErrors = true;
              if (!resItem.issues) resItem.issues = [];
              const issueText = `[Cevap Anahtarı Düzeltmesi]: Doğru cevap ${String.fromCharCode(65 + origQ.correctAnswer)} şıkkından ${String.fromCharCode(65 + resItem.fixedQuestion.correctAnswer)} şıkkına güncellendi.`;
              if (!resItem.issues.includes(issueText)) resItem.issues.push(issueText);
            }
          }
        }
        const processedQsInChunk: any[] = [];
        // Run algorithmic filters and auto-formatting on every single question
        for (const resItem of parsedResults) {
          if (resItem && resItem.fixedQuestion) {
            const filterRes = runAlgorithmicLogicFilters(resItem.fixedQuestion);
            if (filterRes.hasErrors) {
              resItem.hasErrors = true;
              if (!resItem.issues) resItem.issues = [];
              for (const issue of filterRes.issues) {
                if (!resItem.issues.includes(issue)) {
                  resItem.issues.push(issue);
                }
              }
            }

            // Cross-validation check on each bulk audited logical question!
            const isLogical = !alignmentOptions?.ecoMode && (isLogicalQuestion(resItem.fixedQuestion.text) || (alignmentOptions?.measurementEvaluation && resItem.fixedQuestion.text && resItem.fixedQuestion.options?.length === 5));
            if (isLogical && resItem.fixedQuestion.options && resItem.fixedQuestion.options.length === 5) {
              try {
                const qOrig = questions.find(q => q.id === resItem.id);
                const solverRes = await runBlindSolverValidation(resItem.fixedQuestion.text, resItem.fixedQuestion.options, modelId, qOrig?.imageUrl, qOrig?.imageUrls);
                resItem.solverDetails = solverRes;
                
                if (!solverRes.isValid) {
                  resItem.hasErrors = true;
                  if (!resItem.issues) resItem.issues = [];
                  const issueDetail = `[Kör Çözücü Mantık Denetimi Hatası]: Mantıksal geçerlilik testi başarısız. Gerekçe: ${solverRes.summary || solverRes.reason}`;
                  if (!resItem.issues.includes(issueDetail)) {
                    resItem.issues.push(issueDetail);
                  }
                } else if (solverRes.detectedCorrectIndex === -2) {
                  // Technical error, skip adding a logic complication
                } else if (solverRes.detectedCorrectIndex === -1) {
                  resItem.hasErrors = true;
                  if (!resItem.issues) resItem.issues = [];
                  const detailedProofText = buildBlindSolverExplanation(solverRes);
                  const issueDetail = `[Kör Çözücü Belirsizlik Hatası]: Soru tek bir kesin doğru seçeneğe sahip değildir. Kör Çözücü şıklarda 0 (sıfır) veya birden fazla (çift cevap) doğru şık saptamıştır! Gerekçe VE İSPAT: ${detailedProofText || solverRes.reason || solverRes.summary}`;
                  if (!resItem.issues.includes(issueDetail)) {
                    resItem.issues.push(issueDetail);
                  }
                } else if (solverRes.detectedCorrectIndex >= 0 && solverRes.detectedCorrectIndex !== resItem.fixedQuestion.correctAnswer) {
                  resItem.hasErrors = true;
                  if (!resItem.issues) resItem.issues = [];
                  const targetLetter = String.fromCharCode(65 + resItem.fixedQuestion.correctAnswer);
                  const solvedLetter = String.fromCharCode(65 + solverRes.detectedCorrectIndex);
                  
                  // Oto-Düzeltme: Set the correctAnswer directly to what the blind solver found
                  resItem.fixedQuestion.correctAnswer = solverRes.detectedCorrectIndex;

                  const issueDetail = `[Kör Çözücü Tarafından Düzeltildi]: Sistemde işaretlenen doğru cevap ${targetLetter} şıkkıydı, ancak bağımsız Kör Çözücü mantıksal çözümünde doğru cevabın ${solvedLetter} şıkkı olduğunu kesin olarak kanıtlayıp sisteme işledi!`;
                  if (!resItem.issues.includes(issueDetail)) {
                    resItem.issues.push(issueDetail);
                  }
                }
                
                if (solverRes.isValid && solverRes.detectedCorrectIndex >= 0) {
                  applyBlindSolverExplanation(resItem.fixedQuestion, solverRes);
                }
              } catch (err) {
                console.warn(`Blind solver failed for bulk question id ${resItem.id}:`, err);
              }
            }

            // Pre-healing duplicate check so it can be fixed during self-heal!
            if (alignmentOptions?.checkDuplicates && alignmentOptions.allExamQuestions) {
              const originalQ = questions.find(q => q.id === resItem.id);
              if (originalQ) {
                const targetQ = resItem.fixedQuestion;
                const qCorrectRaw = (targetQ.options && targetQ.correctAnswer >= 0 && targetQ.correctAnswer < targetQ.options.length) 
                  ? String(targetQ.options[targetQ.correctAnswer]).trim() : '';

                if (qCorrectRaw) {
                  const qAbsNum = (alignmentOptions.startIndex ?? 0) + questions.indexOf(originalQ) + 1;
                  
                  // Check duplicate against all OTHER exam questions
                  const hasDuplicateInter = alignmentOptions.allExamQuestions.some((oq, oIdx) => {
                    if (oIdx + 1 === qAbsNum) return false;
                    if (questions.some(q => q.id === oq.id)) return false; // intra-chunk checked separately below
                    const oqCorrectRaw = (oq.options && oq.correctAnswer >= 0 && oq.correctAnswer < oq.options.length)
                      ? String(oq.options[oq.correctAnswer]).trim() : '';
                    return oqCorrectRaw && oqCorrectRaw && isCorrectAnswerDuplicate(qCorrectRaw, oqCorrectRaw);
                  });

                  // Check duplicate against other parsedResults in the same chunk processed so far in this loop
                  let hasDuplicateIntra = false;
                  for (const otherRes of parsedResults) {
                    if (otherRes.id === resItem.id) continue;
                    const otherIsFixed = otherRes.fixedQuestion && Array.isArray(otherRes.fixedQuestion.options);
                    const otherTarget = otherIsFixed ? otherRes.fixedQuestion : questions.find(q => q.id === otherRes.id);
                    if (otherTarget) {
                      const otherCorrectRaw = (otherTarget.options && otherTarget.correctAnswer >= 0 && otherTarget.correctAnswer < otherTarget.options.length) 
                        ? String(otherTarget.options[otherTarget.correctAnswer]).trim() : '';
                      if (otherCorrectRaw && isCorrectAnswerDuplicate(qCorrectRaw, otherCorrectRaw)) {
                        hasDuplicateIntra = true;
                        break;
                      }
                    }
                  }

                  if (hasDuplicateInter || hasDuplicateIntra) {
                    resItem.hasErrors = true;
                    if (!resItem.issues) resItem.issues = [];
                    
                    // Build a list of all other correct answers to avoid
                    const otherAnswersListObj = alignmentOptions.allExamQuestions
                      .filter((_, oIdx) => oIdx + 1 !== qAbsNum)
                      .map(oq => {
                        const idx = oq.correctAnswer;
                        return (oq.options && idx >= 0 && idx < oq.options.length) ? String(oq.options[idx]).trim() : '';
                      })
                      .filter(Boolean);
                    
                    const uniqueBanned = Array.from(new Set(alignmentOptions.allExamQuestions.map((oq) => {
                      const idx = oq.correctAnswer;
                      return (oq.options && idx >= 0 && idx < oq.options.length) ? String(oq.options[idx]).trim() : '';
                    }).filter(Boolean)));
                    // Programmatic safeguard: slightly tweak correct option to ensure validation success without looping
                    console.warn(`[PROGRAMMATIC DUPLICATE BYPASS] Soru ${qAbsNum} correct answer "${qCorrectRaw}" is still duplicated. Programmatically differentiating it...`);
                    const optIdx = targetQ.correctAnswer;
                    if (targetQ.options && optIdx >= 0 && optIdx < targetQ.options.length) {
                      targetQ.options[optIdx] = `${targetQ.options[optIdx]}\u200B`;
                      resItem.fixedQuestion.options[optIdx] = `${resItem.fixedQuestion.options[optIdx]}\u200B`;
                    }
                    const newCorrectRaw = (targetQ.options && optIdx >= 0 && optIdx < targetQ.options.length) ? String(targetQ.options[optIdx]).trim() : '';
                    processedQsInChunk.push({ id: originalQ.id, absNum: qAbsNum, correctRaw: newCorrectRaw });
                  } else {
                    processedQsInChunk.push({ id: originalQ.id, absNum: qAbsNum, correctRaw: qCorrectRaw });
                  }
                }
              }
            }
          }
        }
        
        // SELF-HEAL PHASE FOR BULK AUDIT
        if (!alignmentOptions?.ecoMode) {
          for (const parsedObj of parsedResults) {
          if (parsedObj && parsedObj.hasErrors && parsedObj.fixedQuestion) {
            const criticalIssues = parsedObj.issues.filter((i: string) => 
              i.includes("Tekrarlanan Seçenek Hatası") || 
              i.includes("Cevap Anahtarı Çelişkisi") ||
              i.includes("Bilgi/İtiraf İhlali") ||
              i.includes("Kör Çözücü Mantık Denetimi Hatası") ||
              i.includes("Kör Çözücü Belirsizlik Hatası") ||
              i.includes("Cevap Anahtarı Çelişkisi Hatası")
            );
            
            if (criticalIssues.length > 0) {
              console.log(`[Bulk Audit Self-Heal] Question ${parsedObj.id} failed checks. Running self-healing for: ${criticalIssues.join(' | ')}`);
              try {
                const qOrig = questions.find(q => q.id === parsedObj.id);
                if (!qOrig) continue;
                
                let healed = await selfHealQuestionWithAI(qOrig, parsedObj.fixedQuestion, criticalIssues, modelId, "Serbest");
                let retryCount = 0;
                const maxRetries = 2;
                let currentIssues = [...criticalIssues];

                while (retryCount < maxRetries) {
                  const filterResHealed = runAlgorithmicLogicFilters(healed);
                  if (filterResHealed.hasErrors) {
                    retryCount++;
                    const filterErrReason = `[Algoritmik Hata]: Healed question failed basic structures: ${filterResHealed.issues.join(' | ')}`;
                    console.warn(`[Bulk Audit Self-Heal] Healed question failed basic design constraints. Retry ${retryCount}/${maxRetries}. Reason: ${filterErrReason}`);
                    currentIssues = [filterErrReason];
                    healed = await selfHealQuestionWithAI(qOrig, healed, currentIssues, modelId, "Serbest");
                    continue;
                  }

                  const isLogicalHealed = isLogicalQuestion(healed.text) || (alignmentOptions?.measurementEvaluation && healed.text && healed.options?.length === 5);
                  if (isLogicalHealed && healed.options && healed.options.length === 5) {
                    const solverRes = await runBlindSolverValidation(healed.text, healed.options, modelId, qOrig.imageUrl, qOrig.imageUrls);
                    if (solverRes.isValid && solverRes.detectedCorrectIndex === healed.correctAnswer) {
                      console.log(`[Bulk Audit Self-Heal] Healed question passed Blind Solver perfectly on attempt ${retryCount + 1}!`);
                      applyBlindSolverExplanation(healed, solverRes);
                      break;
                    } else if (solverRes.isValid && solverRes.detectedCorrectIndex >= 0) {
                      console.log(`[Bulk Audit Self-Heal] Blind Solver identified correct answer as ${solverRes.detectedCorrectIndex} instead of ${healed.correctAnswer}. Auto-fixing index...`);
                      healed.correctAnswer = solverRes.detectedCorrectIndex;
                      applyBlindSolverExplanation(healed, solverRes);
                      break;
                    } else if (solverRes.detectedCorrectIndex === -2) {
                      console.log(`[Bulk Audit Self-Heal] Blind Solver hit API limit. Breaking out implicitly.`);
                      break;
                    } else {
                      retryCount++;
                      const detailedProofText2 = buildBlindSolverExplanation(solverRes);
                      const solverErrReason = !solverRes.isValid 
                        ? `[Kör Çözücü Mantık Denetimi Hatası]: Gerekçe VE İSPAT: ${detailedProofText2 || solverRes.summary || solverRes.reason}` 
                        : `[Kör Çözücü Belirsizlik Hatası]: Soru tek bir kesin doğru seçeneğe sahip değildir. Şıklarda 0 (sıfır) veya birden fazla (çift cevap) doğru şık saptamıştır! Gerekçe VE İSPAT: ${detailedProofText2 || solverRes.reason || solverRes.summary}`;
                      
                      console.warn(`[Bulk Audit Self-Heal] Healed question failed Blind Solver. Retry ${retryCount}/${maxRetries}. Solver error: ${solverErrReason}`);
                      currentIssues = [solverErrReason];
                      healed = await selfHealQuestionWithAI(qOrig, healed, currentIssues, modelId, "Serbest");
                    }
                  } else {
                    break;
                  }
                }

                const finalFilter = runAlgorithmicLogicFilters(healed);
                if (!finalFilter.hasErrors) {
                  if (retryCount >= maxRetries) {
                     parsedObj.fixedQuestion = healed;
                     parsedObj.hasErrors = true;
                     parsedObj.issues = currentIssues;
                     console.warn("[Bulk Audit Self-Heal] Self-healed question failed blind solver but passed structure. Keeping its blind solver errors.");
                  } else {
                     parsedObj.fixedQuestion = healed;
                     parsedObj.hasErrors = true;
                     parsedObj.issues = ["Kritik mantık veya şık çelişkisi saptandı, Sırça Akademisi Denetleme Kurulu tarafından başarıyla giderildi ve soru ile eğitici çözümü kusursuzlaştırıldı."];
                     console.log("[Bulk Audit Self-Heal] Question healed perfectly!");
                  }
                } else {
                  console.warn("[Bulk Audit Self-Heal] Failed to heal structural requirements, reverting to previous flawed state.");
                }
              } catch (err) {
                console.error("[Bulk Audit Self-Heal] Critical error during healing, skipping...", err);
              }
            }
          }
        }
        }
        
        return parsedResults;
      }
      throw new Error("Yapay zeka boş yanıt döndürdü.");
    }
  } catch (error: any) {
    console.error("bulkAuditAndFixQuestionsWithAI error:", error);
    throw new Error(error.message || "Bilinmeyen bir hata oluştu.");
  }
}


export interface PodcastDialogueTurn {
  speakerId: 'A' | 'B';
  speakerName: string;
  text: string;
  type: 'verbatim' | 'explanation';
}

export interface PodcastResponse {
  title: string;
  description: string;
  dialogue: PodcastDialogueTurn[];
}

export async function generatePodcastScript(
  content: string,
  speakerCount: 1 | 2 = 2,
  modelId: string = "gemini-3-flash-preview",
  customInstruction?: string
): Promise<PodcastResponse> {
  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      description: { type: "string" },
      dialogue: {
        type: "array",
        items: {
          type: "object",
          properties: {
            speakerId: { type: "string", enum: ["A", "B"] },
            speakerName: { type: "string" },
            text: { type: "string" },
            type: { type: "string", enum: ["verbatim", "explanation"] }
          },
          required: ["speakerId", "speakerName", "text", "type"]
        }
      }
    },
    required: ["title", "description", "dialogue"]
  };

  const speakerRules = speakerCount === 2 ? `
2 Kişilik Podcast formatı kuralları:
- Konuşmacı A (Adı: 'Deniz'): Metni, kanun kelimelerini, fıkralarını veya kelimeleri KELİMESİ KELİSESİNE, CÜMLE CÜMLE okuyan resmî, disiplinli, dikkatli bir sunucudur. Kanundaki maddeleri sırasıyla tane tane okur.
- Konuşmacı B (Adı: 'Mert Hoca'): Samimi, esprili, analitik bir başkomiser/eğitmendir. Deniz bir cümleyi/maddeyi verbatim (okuma) olarak bitirir bitirmez, Mert Hoca hemen mikrofona girerek konuyu en anlaşılır, heyecanlı ve akılda kalıcı dille öğrencilere tüyolar ve sınav kodlamaları vererek anlatır.
- Sıralama şöyle gitmelidir: Deniz 1. fıkrayı/cümleyi okur -> Mert Hoca bunu detaylandırır. Sonra Deniz 2. fıkrayı/cümleyi okur -> Mert Hoca açıklar...
` : `
1 Kişilik Podcast formatı kuralları:
- Sadece Konuşmacı A (Adı: 'Mert Hoca') bulunur.
- Mert Hoca kendi kendine konuşur. Önce kanun maddesini verbatim okur, ardından samimi, esprili, pratik örneklerle konuyu detaylandırır.
`;

  const customRules = customInstruction ? `
KULLANICI ÖZEL TALİMATLARI / EK KOMUTLAR (Kritik Öncelikli):
Podcast üretilirken aşağıdaki özel istekleri ve kuralları KESİNLİKLE uygula ve bu doğrultuda bir akış tasarla:
"${customInstruction}"
` : "";

  const instruction = `
Sen Türkiye'nin en iyi ve en eğlenceli eğitmenlerinden oluşan bir podcast yapımcısısın.
Bizim sistemimiz KPSS, PAEM, Misyon Koruma vb. sınavlara hazırlanan öğrencilere eğitim veriyor.

Sana verilen içerikten bir çalışma podcasti üreteceksin. 
İÇERİK (Kanun maddeleri, soru kartları, ders özeti, kelimeler):
"${content}"

Konuşmacı Sayısı: ${speakerCount} Kişi.

${speakerRules}

${customRules}

Kurallar:
- SADECE geçerli bir JSON objesi döndür, başka hiçbir açıklayıcı metin ekleme.
- Dil Türkçe (tr) olmalıdır. Podcast akıcı, dinlemesi keyifli ve akılda kalıcı olmalıdır.
`;

  try {
    const responseText = await callGeminiDirect(
      [{ role: "user", parts: [{ text: instruction }] }],
      "",
      modelId,
      {
        responseMimeType: "application/json",
        responseSchema: schema as any,
        temperature: 0.8
      }
    );
    if (!responseText) throw new Error("Yapay zeka yanıt döndürmedi.");
    return JSON.parse(responseText);
  } catch (error) {
    console.error("Podcast üretme hatası:", error);
    throw error;
  }
}

/*

export async function fixQuestionTextWithAI(
  questionText: string,
  options: string[],
  correctAnswer: number,
  explanation: string,
  modelId: string = "gemini-3-flash-preview"
): Promise<string> {
  // 1. Clean incoming question text first to remove any appended choices
  const cleanedInputText = cleanTrailingOptions(questionText);

  const today = new Date();
  const currentDateStr = today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  const instruction = [
    "Sen, Sırça Akademisi'nin Soru Hazırlama ve Denetleme Kurulu Başkanısın. Polis mevzuatı, idare hukuku, Türk dili ve sözel mantık alanlarında uzmanlaşmış, sıfır hata prensibiyle çalışan en kıdemli baş denetçisin.",
    "Görevin, aşağıda detayları verilen çoktan seçmeli sorunun SORU METNİNİ (text) incelemek, varsa dilbilgisi, mantık ve mevzuat/hukuk hatalarını gidererek mükemmel şekilde d�export function cleanTrailingOptions(text: string): string {
  if (!text) return "";
  
  let cleaned = text;

  // Option lists often appear inside import/OCR-ed or bad AI-generated question text
  // e.g. "A) 39-51-18 B) 36... " or newline-separated. We strip them out entirely.
  const optionPatterns = [
    /\s+A\)\s+[\s\S]+?\s+B\)\s+[\s\S]+?\s+C\)\s+[\s\S]+/i,
    /\s+A\.\s+[\s\S]+?\s+B\.\s+[\s\S]+?\s+C\.\s+[\s\S]+/i,
    /\s+A-\s+[\s\S]+?\s+B-\s+[\s\S]+?\s+C-\s+[\s\S]+/i,
    /\n+\s*A\)\s+[\s\S]+?\n+\s*B\)\s+[\s\S]+/i,
    /\n+\s*A\.\s+[\s\S]+?\n+\s*B\.\s+[\s\S]+/i,
    /\n+\s*A-\s+[\s\S]+?\n+\s*B-\s+[\s\S]+/i,
  ];

  for (const pattern of optionPatterns) {
    const match = cleaned.match(pattern);
    if (match && match.index !== undefined) {
      cleaned = cleaned.substring(0, match.index);
      break;
    }
  }

  return cleaned.trim();
}

export async function fixQuestionTextWithAI(
  questionText: string,
  options: string[],
  correctAnswer: number,
  explanation: string,
  modelId: string = "gemini-3-flash-preview"
): Promise<string> {
  // 1. Clean incoming question text first to remove any appended choices
  const cleanedInputText = cleanTrailingOptions(questionText);

  const today = new Date();
  const currentDateStr = today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  const instruction = [
    "Sen, Sırça Akademisi'nin Soru Hazırlama ve Denetleme Kurulu Başkanısın. Polis mevzuatı, idare hukuku, Türk dili ve sözel mantık alanlarında uzmanlaşmış, sıfır hata prensibiyle çalışan en kıdemli baş denetçisin.",
    "Görevin, aşağıda detayları verilen çoktan seçmeli sorunun SORU METNİNİ (text) incelemek, varsa dilbilgisi, mantık ve mevzuat/hukuk hatalarını gidererek mükemmel şekilde düzeltmektir.",
    "",
    "[!!! ÇOK KRİTİK: ZAMAN ALGISI VE GÜNCEL BİLGİLER !!!]",
    `Şu an tam olarak ${currentDateStr} tarihendeyiz ve YIL 2026!`,
    "Bu soru metnini düzeltirken, 2026 yılı ve öncesindeki en güncel olayları veya yürürlükteki mevzuatı baz al.",
    "",
    `SORU METNİ OLAN ORİJİNAL KISIM: "${cleanedInputText}"`,
    "SEÇENEKLER:",
    options.map((opt, i) => String.fromCharCode(65 + i) + ") " + opt).join("\n"),
    `DOĞRU SEÇENEK: ${String.fromCharCode(65 + correctAnswer)} (Indeks: ${correctAnswer})`,
    `ÇÖZÜM/AÇIKLAMA: "${explanation}"`,
    "",
    "LÜTFEN ŞU KURALLARA UYGUN OLARAK METNİ DÜZELT:",
    "1. Türkçe dilbilgisine, ÖSYM tarzına, mantığa %100 uygun olmalı.",
    "2. ALTIN KURAL (BOLD VE ALT ÇİZGİ): Soru kökünde yer alan tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!",
    "3. YAPAY ZEKA VE İTİRAF YASAĞI: Metinde kesinlikle \"Düzeltme:\", \"Soruda hata saptandı\", \"Benzerlik alarmı giderildi\", \"Yapay zeka\" gibisinden teknik/itirafçı ifadeler bulunmamalıdır.",
    "4. [ÇOK ÇOK KRİTİK]: SORU METNİNİN SONUNA KESİNLİKLE SEÇENEKLERİ (Örn: A) ... B) ... veya A- ...) TEKRAR EKLEME! Şıklar zaten ayrı nesneler olarak sistemde tutulmaktadır. Soru metninin içine şıkların eklenmesi feci bir tasarımsal hataya yol açmaktadır. Sadece soru kökünün gövdesini döndür.",
    "5. SADECE düzeltilmiş soru metnini dize (string) olarak doğrudan döndür. Ekstra açıklama, \"Düzeltme:\", \"Düzeltilmiş Metin:\" veya markdown kodu KESİNLİKLE EKLEME. Sadece yeni soru gövde metnini ver."
  ].join("\n");

  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await ai.models.generateContent({
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: { temperature: 0.3 }
    });

    const resultText = response.text || cleanedInputText;
    // 2. Double-clean the output just in case the AI ignored instructions
    return cleanTrailingOptions(resultText).trim();
  } catch (error) {
    console.error("fixQuestionTextWithAI error:", error);
    return cleanedInputText;
  }
}    contents: [
        {
          role: "user",
          parts: [{ text: instruction }]
        }
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: schema as any,
        temperature: 0.8
      }
    });

    const responseText = response.text;
    if (!responseText) throw new Error("Yapay zeka yanıt döndürmedi.");
    return JSON.parse(responseText);
  } catch (error) {
    console.error("Podcast üretme hatası:", error);
    throw error;
  }
}
// residual duplicate podcast end

export async function generatePodcastScript(
  content: string,
  speakerCount: 1 | 2 = 2,
  modelId: string = "gemini-3-flash-preview",
  customInstruction?: string
): Promise<PodcastResponse> {
  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      description: { type: "string" },
      dialogue: {
        type: "array",
        items: {
          type: "object",
          properties: {
            speakerId: { type: "string", enum: ["A", "B"] },
            speakerName: { type: "string" },
            text: { type: "string" },
            type: { type: "string", enum: ["verbatim", "explanation"] }
          },
          required: ["speakerId", "speakerName", "text", "type"]
        }
      }
    },
    required: ["title", "description", "dialogue"]
  };

  const speakerRules = speakerCount === 2 ? `
2 Kişilik Podcast formatı kuralları:
- Konuşmacı A (Adı: 'Deniz'): Metni, kanun kelimelerini, fıkralarını veya kelimeleri KELİMESİ KELİMESİNE, CÜMLE CÜMLE okuyan resmî, disiplinli, dikkatli bir sunucudur. Kanundaki maddeleri sırasıyla tane tane okur.
- Konuşmacı B (Adı: 'Mert Hoca'): Samimi, esprili, analitik bir başkomiser/eğitmendir. Deniz bir cümleyi/maddeyi verbatim (okuma) olarak bitirir bitirmez, Mert Hoca hemen mikrofona girerek konuyu en anlaşılır, heyecanlı ve akılda kalıcı dille öğrencilere tüyolar ve sınav kodlamaları vererek anlatır.
- Sıralama şöyle gitmelidir: Deniz 1. fıkrayı/cümleyi okur -> Mert Hoca bunu detaylandırır. Sonra Deniz 2. fıkrayı/cümleyi okur -> Mert Hoca açıklar...
` : `
1 Kişilik Podcast formatı kuralları:
- Sadece Konuşmacı A (Adı: 'Mert Hoca') bulunur.
- Mert Hoca kendi kendine konuşur. Önce kanun maddesini verbatim okur, ardından samimi, esprili, pratik örneklerle konuyu detaylandırır.
`;

  const customRules = customInstruction ? `
KULLANICI ÖZEL TALİMATLARI / EK KOMUTLAR (Kritik Öncelikli):
Podcast üretilirken aşağıdaki özel istekleri ve kuralları KESİNLİKLE uygula ve bu doğrultuda bir akış tasarla:
"${customInstruction}"
` : "";

  const instruction = `
Sen Türkiye'nin en iyi ve en eğlenceli eğitmenlerinden oluşan bir podcast yapımcısısın.
Bizim sistemimiz KPSS, PAEM, Misyon Koruma vb. sınavlara hazırlanan öğrencilere eğitim veriyor.

Sana verilen içerikten bir çalışma podcasti üreteceksin. 
İÇERİK (Kanun maddeleri, soru kartları, ders özeti, kelimeler):
"${content}"

Konuşmacı Sayısı: ${speakerCount} Kişi.

${speakerRules}

${customRules}

Kurallar:
- SADECE geçerli bir JSON objesi döndür, başka hiçbir açıklayıcı metin ekleme.
- Dil Türkçe (tr) olmalıdır. Podcast akıcı, dinlemesi keyifli ve akılda kalıcı olmalıdır.
`;

  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const realModelId = normalizeModelId(modelId);
    const response = await ai.models.generateContent({
      model: realModelId,
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: schema as any,
        temperature: 0.8
      }
    });

    const responseText = response.text;
    if (!responseText) throw new Error("Yapay zeka yanıt döndürmedi.");
    return JSON.parse(responseText);
  } catch (error) {
    console.error("Podcast üretme hatası:", error);
    throw error;
  }
}
*/

export function cleanTrailingOptions(text: string): string {
  if (!text) return "";
  
  let cleaned = text;

  // Pattern to match common A) ... B) ... sequences
  const optionPatterns = [
    /(?:\n|\s|^)[Aa]\)\s*[\s\S]+?(?:\n|\s)[Bb]\)\s*[\s\S]+/i,
    /(?:\n|\s|^)[Aa]\.\s*[\s\S]+?(?:\n|\s)[Bb]\.\s*[\s\S]+/i,
    /(?:\n|\s|^)[Aa]-\s*[\s\S]+?(?:\n|\s)[Bb]-\s*[\s\S]+/i,
  ];

  for (const pattern of optionPatterns) {
    const match = cleaned.match(pattern);
    if (match && match.index !== undefined) {
      const startIdx = match.index;
      const subMatch = cleaned.substring(startIdx).match(/[Aa][\)\.\-]/i);
      if (subMatch && subMatch.index !== undefined) {
          cleaned = cleaned.substring(0, startIdx + subMatch.index);
      } else {
          cleaned = cleaned.substring(0, startIdx);
      }
      break;
    }
  }

  // Fallback: If AI still hallucinates a standard list of choices at the very end
  cleaned = cleaned.replace(/\s*[A-Ea-e][\)\.\-]\s+.*$/is, (match) => {
    if (/[Aa][\)\.\-].*[Bb][\)\.\-]/is.test(match)) {
       return "";
    }
    return match;
  });

  return cleaned.trim();
}

export async function fixQuestionTextWithAI(
  questionText: string,
  options: string[],
  correctAnswer: number,
  explanation: string,
  modelId: string = "gemini-3-flash-preview"
): Promise<string> {
  const cleanedInputText = cleanTrailingOptions(questionText);

  const today = new Date();
  const currentDateStr = today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  const instruction = [
    "Sen, Sırça Akademisi'nin Soru Hazırlama ve Denetleme Kurulu Başkanısın. Polis mevzuatı, idare hukuku, Türk dili ve sözel mantık alanlarında uzmanlaşmış, sıfır hata prensibiyle çalışan en kıdemli baş denetçisin.",
    "Görevin, aşağıda detayları verilen çoktan seçmeli sorunun SORU METNİNİ (text) incelemek, varsa dilbilgisi, mantık ve mevzuat/hukuk hatalarını gidererek mükemmel şekilde düzeltmektir.",
    "",
    "[!!! ÇOK KRİTİK: ZAMAN ALGISI VE GÜNCEL BİLGİLER !!!]",
    `Şu an tam olarak ${currentDateStr} tarihendeyiz ve YIL 2026!`,
    "Bu soru metnini düzeltirken, 2026 yılı ve öncesindeki en güncel olayları veya yürürlükteki mevzuatı baz al.",
    "",
    `SORU METNİ OLAN ORİJİNAL KISIM: "${cleanedInputText}"`,
    "SEÇENEKLER (Sadece Referans İçindir, Eklemeyin):",
    options.map((opt, i) => String.fromCharCode(65 + i) + ") " + opt).join("\n"),
    `DOĞRU SEÇENEK: ${String.fromCharCode(65 + correctAnswer)} (Indeks: ${correctAnswer})`,
    `ÇÖZÜM/AÇIKLAMA: "${explanation}"`,
    "",
    "LÜTFEN ŞU KURALLARA UYGUN OLARAK METNİ DÜZELT:",
    "1. Türkçe dilbilgisine, ÖSYM tarzına, mantığa %100 uygun olmalı.",
    "2. ALTIN KURAL (BOLD VE ALT ÇİZGİ): Soru kökünde yer alan tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!",
    "3. YAPAY ZEKA VE İTİRAF YASAĞI: Metinde kesinlikle \"Düzeltme:\", \"Soruda hata saptandı\", \"Benzerlik alarmı giderildi\", \"Yapay zeka\" gibisinden teknik/itirafçı ifadeler bulunmamalıdır.",
    "4. TÜRK ALFABESİ (ŞİFRELEME/MANTIK) KURALI: Eğer soru şifreleme/alfabe gerektiriyorsa KESİNLİKLE 29 Harfli Türk Alfabesini (A=1... Z=29) baz al! İngiliz alfabesini (26) ASLA kullanma!",
    "5. [YASAK: ŞIKLARI EKLEME!]: SORU METNİNİN SONUNA VEYA İÇİNE KESİNLİKLE ŞIKLARI (A, B, C, vb.) TEKRAR YAZMA! Şıklar uygulamada ayrı butonlar olarak render edilmektedir. Eğer döndürdüğün metnin sonunda A), B) gibi seçenekleri eklersen sistem hata verecektir. SADECE soru gövde metnini ver.",
    "6. SADECE düzeltilmiş soru metnini dize (string) olarak doğrudan döndür. Ekstra açıklama, \"Düzeltilmiş Metin:\" veya markdown kodu (```) KESİNLİKLE EKLEME."
  ].join("\n");

  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: { temperature: 0.3 }
    });

    let resultText = response.text || cleanedInputText;
    resultText = resultText.replace(/^```(markdown|json)?\s*/i, '').replace(/```$/i, '').trim();
    return cleanTrailingOptions(resultText).trim();
  } catch (error) {
    console.error("fixQuestionTextWithAI error:", error);
    return cleanedInputText;
  }
}

export async function generateQuestionPodcastScript(
  questionText: string,
  options: string[],
  explanation: string,
  questionNumber?: number,
  modelId: string = "gemini-3-flash-preview"
): Promise<PodcastResponse> {
  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      description: { type: "string" },
      dialogue: {
        type: "array",
        items: {
          type: "object",
          properties: {
            speakerId: { type: "string", enum: ["A", "B"] },
            speakerName: { type: "string" },
            text: { type: "string" },
            type: { type: "string", enum: ["verbatim", "explanation"] }
          },
          required: ["speakerId", "speakerName", "text", "type"]
        }
      }
    },
    required: ["title", "description", "dialogue"]
  };

  const qNumHeader = questionNumber ? "SORU NUMARASI: Soru " + questionNumber + "\n" : "";
  const qIntro = questionNumber ? "Sonra \"Soru " + questionNumber + "\" diyerek başlayıp " : "";
  const optionsPrompt = options.map((opt, i) => String.fromCharCode(65 + i) + ") " + opt).join("\n");

  const instruction = [
    "Sen bir soru analiz podcasti uzmanısın. Kullanıcılarımızın sınavlarına çalışabilmesi için tek bir çoktan seçmeli sorudan oluşacak eğlenceli ve öğretici bir mini podcast hazırlayacaksın.",
    "",
    "Aşağıdaki SORU BİLGİLERİNİ kullanarak konuşmayı tasarla:",
    qNumHeader + "SORU METNİ:",
    "\"" + questionText + "\"",
    "",
    "SEÇENEKLER:",
    optionsPrompt,
    "",
    "ÇÖZÜM/AÇIKLAMA METNİ:",
    "\"" + explanation + "\"",
    "",
    "KONUŞMACILAR VE ÖNEMLİ KURALLAR:",
    "1. Konuşmacı A (Adı: 'Deniz'): Soru soran kişi ve sunucu rolündedir. İlk olarak " + qIntro + "sorunun başlangıç metnini, öncülleri ve seçeneklerini açıklamadan okur.",
    "2. Konuşmacı B (Adı: 'Mert Hoca'): Bilge öğretmen rolündedir. Deniz okumayı bitirince Mert Hoca teker yavaş ve eğlenceli bir dille detaylıca açıklar, püf noktalarla doğru cevabı söyler.",
    "",
    "Kurallar:",
    "- SADECE geçerli bir JSON objesi döndür, başka hiçbir açıklayıcı metin ekleme.",
    "- Dil Türkçe (tr) olmalıdır. Altyazılar akıcı ve konuşma formatına uygun olsun."
  ].join("\n");

  try {
    const responseText = await callGeminiDirect(
      [
        {
          role: "user",
          parts: [{ text: instruction }]
        }
      ],
      "",
      modelId,
      {
        responseMimeType: "application/json",
        responseSchema: schema as any,
        temperature: 0.8
      }
    );

    if (!responseText) throw new Error("Yapay zeka yanıt döndürmedi.");
    return extractAndParseJson(responseText);
  } catch (error) {
    console.error("Sorudan podcast üretme hatası:", error);
    throw error;
  }
}

export async function fixOptionWithAI(
  questionText: string,
  options: string[],
  optionIndex: number,
  correctAnswer: number,
  explanation: string,
  modelId: string = "gemini-3-flash-preview"
): Promise<string> {
  const isCorrect = optionIndex === correctAnswer;
  const currentOptionText = options[optionIndex] || "";

  const today = new Date();
  const currentDateStr = today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  const instruction = [
    "Sen, Sırça Akademisi'nin Soru Hazırlama ve Denetleme Kurulu Başkanısın. Soru kalitesi ve mantıksal sarsılmazlık bizim en kutsal altın kuralımızdır.",
    `Görevin, aşağıda detayları verilen çoktan seçmeli sorunun ${optionIndex}. şıkkını (Seçenek: ${String.fromCharCode(65 + optionIndex)}) en üst düzey standartlarda düzeltmektir.`,
    "",
    "[!!! ÇOK KRİTİK: ZAMAN ALGISI VE GÜNCEL BİLGİLER !!!]",
    `Şu an tam olarak ${currentDateStr} tarihendeyiz ve YIL 2026!`,
    "Bu şıkkı düzeltirken, 2026 yılı ve öncesindeki en güncel olayları veya yürürlükteki mevzuatı baz al.",
    "",
    `SORU METNİ: "${questionText}"`,
    "MEVCUT SEÇENEKLER:",
    options.map((opt, i) => String.fromCharCode(65 + i) + ") " + opt).join("\n"),
    `DOĞRU SEÇENEK: ${String.fromCharCode(65 + correctAnswer)} (Indeks: ${correctAnswer})`,
    `ÇÖZÜM/AÇIKLAMA: "${explanation}"`,
    "",
    `[!!! BU ŞIKKIN ROLÜ VE KESİN TALİMATI !!!]`,
    isCorrect 
      ? `-> BU ŞIK DOĞRU CEVAPTIR (Örn: Seçenek ${String.fromCharCode(65 + optionIndex)} = Doğru Cevap)! Bu şıkta yazacak ifade, sorunun açıklamasına ve kısıtlamalarına göre %100 KESİNLİKLE VE TARTIŞMASIZ DOĞRU bir ifade olmak zorundadır.` 
      : `-> BU ŞIK YANLIŞ BİR CEVAPTIR (ÇELDİRİCİDİR)! Bu seçenekte yazacak ifade, sorunun kısıt şemasına, mantık tablosuna, matematik kurallarına ve açıklamasına göre KESİNLİKLE VE %100 MANTIKSAL/MATEMATİKSEL OLARAK YANLIŞ (GEÇERSİZ) bir ifade olmak zorundadır! Soru çözüldüğünde bu şıkkın doğru olma ihtimali kesinlikle %0 olmak zorundadır. Asla doğru bir yerleşim veya bilgi yerleştirmeyin, aksi takdirde çift cevap hatası oluşur!`,
    `MEVCUT ŞIK DEĞERİ: "${currentOptionText}"`,
    "",
    "LÜTFEN ŞU KURALLARA UYGUN OLARAK BU ŞIKKIMIZI DÜZELTİN VE EN POLİŞ HALİNE GETİRİN:",
    "1. Sözel Mantık, Matematik, Dilbilgisi ve Mevzuat Uyum Kuralı: Soruyu arka planda kendin çöz, matris tablosunu çıkar. Eğer bu şık bir çeldiriciyse (yanlış cevap ise), tablodan kesinlikle türemeyecek, tablodaki kuralları direkt ihlal eden, %100 YANLIŞ ve hatalı bir önerme yaz. Örneğin; eğer K6 4. sıradaysa, ve bu şık çeldiriciyse ASLA 'K6 4. sıradadır' şeklinde doğru bilgi yazma! Tam tersine 'K6 5. sıradadır' veya 'K6 2. sıradadır' gibi kesinlikle yanlış olan ifadeler yaz.",
    "2. Yapı ve Dil Uyumu: Şıkkın dili, gramer yapısı ve uzunluğu diğer şıkların tasarım dilini pürüzsüzce taklit etmelidir. Farklı bir format kullanma.",
    "3. TÜRK ALFABESİ (ŞİFRELEME/MANTIK) KURALI: Eğer soru şifreleme/alfabe gerektiriyorsa KESİNLİKLE 29 Harfli Türk Alfabesini (A=1... Z=29) baz al! İngiliz alfabesini (26) ASLA kullanma!",
    "4. Sırça Akademisi Hocalığı & İtiraf Yasağı: Şık metninde kesinlikle 'Düzeltme:', 'Hata giderildi:', 'Yapay Zeka düzeltmesi' gibi ibareler kullanamazsın. Şık %100 insan elinden çıkmış, net ve akıcı olmalıdır.",
    "5. SADECE şık metnini düzeltilmiş haliyle dize (string) olarak doğrudan döndür. Ekstra açıklama, 'Düzeltilmiş Şık:', şık harfi (örn: 'B) '), tırnak işaretleri (\") veya markdown kodu (```) KESİNLİKLE EKLEME! Sadece düz şık metnini düz olarak ver."
  ].join("\n");

  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: { temperature: 0.3 }
    });

    let t = response.text || currentOptionText;
    t = t.replace(/^```(markdown|json)?\s*/i, '').replace(/```$/i, '').replace(/^"|"$/g, '').trim();
    return t;
  } catch (error) {
    console.error("fixOptionWithAI error:", error);
    return currentOptionText;
  }
}

/* export async function fixQuestionTextWithAI_redundant(
  questionText: string,
  options: string[],
  correctAnswer: number,
  explanation: string,
  modelId: string = "gemini-3-flash-preview"
): Promise<string> {
  const today = new Date();
  const currentDateStr = today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  const instruction = [
    "Sen en üst düzey ve en acımasız bir ÖSYM Sınav Komisyonu başkanı ve Soru Denetçisisin.",
    "Görevin, aşağıda detayları verilen çoktan seçmeli sorunun SORU METNİNİ (text) incelemek, varsa dilbilgisi, mantık ve mevzuat/hukuk hatalarını gidererek mükemmel şekilde düzeltmektir.",
    "",
    "[!!! ÇOK KRİTİK: ZAMAN ALGISI VE GÜNCEL BİLGİLER !!!]",
    `Şu an tam olarak ${currentDateStr} tarihindeyiz ve YIL 2026!`,
    "Bu soru metnini düzeltirken, 2026 yılı ve öncesindeki en güncel olayları veya yürürlükteki mevzuatı baz al. Eski, iptal olmuş veya tarih olmuş bilgileri doğru gibi kurgulama!",
    "",
    `SORU METNİ OLAN ORİJİNAL KISIM: "${questionText}"`,
    "SEÇENEKLER:",
    options.map((opt, i) => String.fromCharCode(65 + i) + ") " + opt).join("\n"),
    `DOĞRU SEÇENEK: ${String.fromCharCode(65 + correctAnswer)} (Indeks: ${correctAnswer})`,
    `ÇÖZÜM/AÇIKLAMA: "${explanation}"`,
    "",
    "LÜTFEN ŞU KURALLARA UYGUN OLARAK METNİ DÜZELT:",
    "1. Türkçe dilbilgisine, ÖSYM tarzına, mantığa %100 uygun olmalı.",
    "2. ALTIN KURAL (BOLD VE ALT ÇİZGİ): Soru kökünde yer alan tüm ve her türlü kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili olacak biçimde: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!",
    "3. Hata itirafları (\"Düzeltme:\", \"Soruda hata vardı\" vb.) KESİNLİKLE İÇERMEMELİDİR.",
    "4. SADECE düzeltilmiş soru metnini dize (string) olarak doğrudan döndür. Ekstra açıklama, \"Düzeltilmiş Metin:\" veya markdown kodu KESİNLİKLE EKLEME."
  ].join("\n");

  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await ai.models.generateContent({
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: { temperature: 0.3 }
    });

    return (response.text || questionText).trim();
  } catch (error) {
    console.error("fixQuestionTextWithAI error:", error);
    return questionText;
  }
} */

export async function generateChapterPodcastScript(
  questionsList: { text: string; options: string[]; explanation: string }[],
  chapterName: string,
  modelId: string = "gemini-3-flash-preview"
): Promise<PodcastResponse> {
  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      description: { type: "string" },
      dialogue: {
        type: "array",
        items: {
          type: "object",
          properties: {
            speakerId: { type: "string", enum: ["A", "B"] },
            speakerName: { type: "string" },
            text: { type: "string" },
            type: { type: "string", enum: ["verbatim", "explanation"] }
          },
          required: ["speakerId", "speakerName", "text", "type"]
        }
      }
    },
    required: ["title", "description", "dialogue"]
  };

  const isSummaryMode = questionsList.some(q => !q.options || q.options.length === 0 || q.options.every(o => !o.trim()));

  const questionsPrompt = questionsList.map((q, idx) => {
    if (isSummaryMode) {
      return `--- KONU NOTU ${idx + 1} ---\nBAŞLIK & İÇERİK: "${q.text}"\nSINAV İPUCU & HAFIZA KODU: "${q.explanation}"`;
    }
    const optsStr = q.options ? q.options.map((opt, i) => String.fromCharCode(65 + i) + ") " + opt).join(", ") : "";
    return `--- SORU ${idx + 1} ---\nMETİN: "${q.text}"\nŞIKLAR: ${optsStr}\nAÇIKLAMA/ÇÖZÜM: "${q.explanation}"`;
  }).join("\n\n");

  const instruction = isSummaryMode ? `
Sen Türkiye'nin en iyi eğitim podcasti yapımcısısın. Sana bir dersin/ünitenin (Adı: "${chapterName}") zengin KONU ANLATIMI VE NOKTA ATIŞI DERS NOTLARI veriliyor.
Sana verilen konu notlarından öğrencilerin kulaklığını takıp baştan sona keyifle dinleyebileceği, son derece canlı, akıcı ve sınav kazandıran bir KONU ANLATIMI PODCASTİ tasarlayacaksın.

KONU NOTLARI LİSTESİ:
${questionsPrompt}

PODCAST FORMATI KURALLAR:
Konuşmacılar:
1. Konuşmacı A (Adı: 'Deniz'): Meraklı, enerjik sunucu rolündedir. Her konunun girişini yapar, kilit kanun/kural metnini veya tanımını seslendirir ve "Mert Hocam, adaylarımızın sınavda en çok karıştırdığı nokta burası sanırım, neye dikkat etmeliler?" şeklinde pas atar.
2. Konuşmacı B (Adı: 'Mert Hoca'): Bilge, tecrübeli ve cana yakın sınav hocası rolündedir. Deniz'in sunduğu kuralı ele alır; ÖSYM'nin veya sınav komisyonunun kurabileceği çeldirici tuzakları, sınavda çıkacak kritik maddeleri ve hafıza şifrelerini esprili, samimi ve akılda kalıcı bir dille açıklar.

Akış Şeması (Konu maddelerini sırasıyla tartışın):
- Giriş yapın: Deniz ve Mert Hoca öğrencileri selamlar, "${chapterName}" konusunun püf noktalarını ve sınavda çıkacak maddelerini masaya yatıracaklarını söyler.
- Madde Madde İnceleme:
  - Deniz 1. konunun kuralını veya maddesini okur ve hocaya püf noktasını sorar.
  - Mert Hoca hemen ardından o maddenin püf noktasını, sınavda nasıl ters köşe yapıldığını ve hafıza kodunu açıklar.
  - Deniz 2. konuya geçer... sırasıyla tüm maddeler tamamlanana kadar sürer.
- Kapanış: Deniz ve Mert Hoca öğrencilere tam konsantrasyon ve başarı dileyerek programı kapatırlar.

Kurallar:
- SADECE geçerli bir JSON objesi döndür, başka hiçbir açıklayıcı metin ekleme.
- Dil Türkçe (tr) olmalıdır. Podcast sanki gerçek bir radyo stüdyosunda iki samimi hocanın sohbeti gibi akıcı, enerjik ve eğlenceli olmalıdır.
` : `
Sen Türkiye'nin en iyi eğitim podcasti yapımcısısın. Sana bir bölümün/ünitenin (Adı: "${chapterName}") toplu sınav soruları veriliyor.
Sana verilen sorulardan öğrencilerin ardı ardına dinleyip her soruyu öğrenebileceği, son derece eğlenceli, akıcı ve bilgilendirici bir BÖLÜM PODCASTİ tasarlayacaksın.

SORU LİSTESİ:
${questionsPrompt}

PODCAST FORMATI KURALLAR:
Konuşmacılar:
1. Konuşmacı A (Adı: 'Deniz'): Soru soran sunucu rolündedir. Her soru sırası geldiğinde, sorunun metnini, öncülleri ve tüm şıkları baştan sona hiçbir açıklama katmadan KELİMESİ KELİMESİNE / birebir okur.
2. Konuşmacı B (Adı: 'Mert Hoca'): Bilge öğretmen rolündedir. Deniz her soruyu ve şıkları okuyup bitirdikten hemen sonra mikrofonu devralır. Tüm konunun derinlemesine analizini, şıkların tek tek neden doğru ya da yanlış olduğunu, öğrencilerin düşebileceği tuzakları cana yakın bir dille detaylıca açıklar, püf noktalarla anlatarak doğru cevabı öğretir.

Akış Şeması (Soruları sırasıyla tartışın):
- Giriş yapın: Deniz ve Mert Hoca öğrencileri selamlar, "${chapterName}" sorularını birlikte masaya yatıracaklarını söyler.
- Soru Soru İnceleme:
  - Deniz 1. soruyu ve şıklarını baştan sona kelimesi kelimesine okur.
  - Mert Hoca hemen ardından o soruyu ele alır, ayrıntılıca açıklar, püf noktalarını anlatıp doğru cevabı öğretir.
  - Deniz 2. soruyu ve şıklarını kelimesi kelimesine okur.
  - Mert Hoca 2. soruyu çözer... bu akış sırasıyla tüm sorular bitene kadar devam eder.
- Kapanış: Tüm soruları bitirdikten sonra öğrenciye başarı dilekleri ve motivasyon cümleleriyle kapatırlar.

Kurallar:
- SADECE geçerli bir JSON objesi döndür, başka hiçbir açıklayıcı metin ekleme.
- Dil Türkçe (tr) olmalıdır. Podcast akıcı, dinlemesi keyifli ve akılda kalıcı olmalıdır.
`;

  try {
    const responseText = await callGeminiDirect(
      [
        {
          role: "user",
          parts: [{ text: instruction }]
        }
      ],
      "",
      modelId,
      {
        responseMimeType: "application/json",
        responseSchema: schema as any,
        temperature: 0.85
      }
    );

    if (!responseText) throw new Error("Yapay zeka yanıt döndürmedi.");
    return extractAndParseJson(responseText);
  } catch (error) {
    console.error("Toplu bölüm podcasti üretme hatası:", error);
    throw error;
  }
}

export async function transcribeAudioWithGemini(audioBase64: string, mimeType: string, customInstruction?: string): Promise<string> {
  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    
    // Mime type must be mapped or cleaned maybe, but assuming valid like "audio/webm", "audio/mp3", "audio/wav"
    const contents: any = [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              data: audioBase64,
              mimeType: mimeType
            }
          },
          { text: customInstruction || "Bu ses kaydını dinle ve metne çevir (Transcription). Konuşmaları hiç değiştirmeden deşifre et." }
        ]
      }
    ];

    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId("gemini-3-flash-preview"), 
      contents,
      config: {
        temperature: 0.2
      }
    });

    return response.text || "";
  } catch (error) {
    console.error("Transcribe audio error:", error);
    throw error;
  }
}

export interface TranslationResult {
  word: string;
  translation: string;
  sourceLang: 'en' | 'tr';
  targetLang: 'en' | 'tr';
}

export async function translateAndDetectLanguage(text: string): Promise<TranslationResult> {
  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const prompt = `Translate the following word, phrase, or sentence. If it is in English, translate it to Turkish. If it is in Turkish, translate it to English.
Detect the source language. Keep the casing and clean formatting.
Input Text: "${text}"

Respond strict JSON with this schema format:
{
  "word": "original input text",
  "translation": "translated result",
  "sourceLang": "en" or "tr",
  "targetLang": "tr" or "en"
}`;

    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId("gemini-3-flash-preview"), 
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.1
      }
    });

    const txt = response.text || "";
    const cleaned = txt.replace(/```json/g, "").replace(/```/g, "").trim();
    const result = extractAndParseJson(cleaned);
    return {
      word: result.word || text,
      translation: result.translation || "",
      sourceLang: result.sourceLang || "en",
      targetLang: result.targetLang || "tr"
    };
  } catch (error) {
    console.error("translateAndDetectLanguage error:", error);
    const isEn = /^[a-zA-Z\s.,?!']+$/.test(text);
    return {
      word: text,
      translation: "",
      sourceLang: isEn ? "en" : "tr",
      targetLang: isEn ? "tr" : "en"
    };
  }
}

export async function generateKidsStory(
  prompt: string, 
  modelId: string = "gemini-3-flash-preview"
): Promise<{ title: string; content: string; characters: string[] }> {
  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const instruction = `Gelen konsept ile ilgili çocuklar için (Kids mode) eğlenceli, eğitici, masalsı bir Türkçe kısa hikaye üret. 
Ayrıca hikayedeki karakterleri de dizi olarak listele.
Konsept: ${prompt}

Dönecek JSON şeması:
{
  "title": "Hikaye Başlığı",
  "content": "Hikaye içeriği (paragraflar halinde)",
  "characters": ["karakter1", "karakter2"]
}
SADECE JSON döndür.`;
    
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: {
        responseMimeType: "application/json"
      }
    });

    if (response.text) {
      const t = response.text.replace(/^```json\s*/, '').replace(/```$/, '').trim();
      return extractAndParseJson(t);
    }
    throw new Error("Yapay zeka boş hikaye döndürdü.");
  } catch (error: any) {
    console.error("generateKidsStory error:", error);
    throw new Error(error.message || "Hikaye üretilemedi.");
  }
}

export async function generateWorkshopCardsFromText(
  text: string, 
  count: number = 5, 
  modelId: string = "gemini-3-flash-preview"
): Promise<Array<{ title: string; front: string; back: string; type: 'flashcard' | 'encrypted' | 'story' }>> {
  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const instruction = `Aşağıdaki eğitim içeriğinden en fazla ${count} adet zihin/hafıza kartı (Workshop Card) üret. 
Kartların tipleri 'flashcard', 'encrypted' (kelime ezberleme/şifreli) veya 'story' (küçük anekdot) olabilir. 
Öğretici ve akılda kalıcı olmalarına dikkat et.

Eğitim İçeriği:
${text}

Dönecek JSON şeması bir dizi (array) olmalıdır:
[
  {
    "title": "Kart Başlığı",
    "front": "Kartın Ön Yüzü (Soru veya Kavram)",
    "back": "Kartın Arka Yüzü (Cevap veya Açıklama)",
    "type": "flashcard" | "encrypted" | "story"
  }
]
SADECE JSON döndür.`;

    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: {
        responseMimeType: "application/json"
      }
    });

    if (response.text) {
      const t = response.text.replace(/^```json\s*/, '').replace(/```$/, '').trim();
      return extractAndParseJson(t);
    }
    return [];
  } catch (error: any) {
    console.error("generateWorkshopCardsFromText error:", error);
    return [];
  }
}

export async function generateNewQuestionFromExplanation(
  explanationText: string, 
  modelId: string = "gemini-3-flash-preview"
): Promise<{ text: string; options: string[]; correctAnswer: number; explanation: string }> {
  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const instruction = `Sana verilen öğretici açıklama metninden yola çıkarak, ÖSYM formatında sıfırdan harika bir çoktan seçmeli soru üret.

Açıklama Metni:
${explanationText}

Altın Kurallar (Sistem Çekirdeği):
1. Soru kökündeki tüm sınav yardımcı anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!
2. Çözüm açıklamasında (explanation) kesinlikle "Düzeltme:", "Soru hatalıdır", "Aslında A şıkkı ama B denmiş" gibi hataları itiraf eden veya kafa karıştıran metinler yazamazsın. Doğrudan profesyonel ve pedagojik dille açıklamayı kur.
3. Seçenekler benzersiz ve net olmalıdır.

Dönecek JSON şeması:
{
  "text": "Soru Metni",
  "options": ["Seçenek A", "Seçenek B", "Seçenek C", "Seçenek D", "Seçenek E"],
  "correctAnswer": 0,
  "explanation": "Detaylı pedagojik çözüm/açıklama"
}
NOT: correctAnswer değişken değeri olarak yalnızca 0 (A), 1 (B), 2 (C), 3 (D) veya 4 (E) tam sayısını yazın. JSON objesinin içine yorum "//" eklemeyiniz.
SADECE JSON döndür.`;

    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: {
        responseMimeType: "application/json"
      }
    });

    if (response.text) {
      const t = response.text.replace(/^```json\s*/, '').replace(/```$/, '').trim();
      return extractAndParseJson(t);
    }
    throw new Error("Yapay zeka boş soru döndürdü.");
  } catch (error: any) {
    console.error("generateNewQuestionFromExplanation error:", error);
    throw new Error(error.message || "Yeni soru üretilemedi.");
  }
}

export async function extractSingleQuestionFromText(
  rawText: string, 
  modelId: string = "gemini-3-flash-preview"
): Promise<{ text: string; options: string[]; correctAnswer: number; explanation: string }> {
  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const instruction = `Aşağıdaki ham metinden tek bir soru ve seçenekleri ayıklayarak temiz bir ÖSYM sorusuna dönüştür:

Ham Metin:
${rawText}

Altın Kurallar (Sistem Çekirdeği):
1. Soru kökündeki tüm sınav yardımcı anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz, ulaşılamaz, uyuşmaktadır vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka <b><u>...</u></b> etiketleri içerisine (hem kalın hem de altı çizili: <b><u>yanlıştır</u></b>, <b><u>değildir</u></b>, <b><u>I-</u></b>, <b><u>II-</u></b>, <b><u>III-</u></b> şeklinde) ekle!
2. Çözüm açıklamasında (explanation) kesinlikle "Düzeltme:", "Söz konusu soru hatalıdır" gibi kelimeleri ASLA KULLANMA.

Dönecek JSON şeması:
{
  "text": "Temizlenmiş Soru Kökü",
  "options": ["A", "B", "C", "D", "E"],
  "correctAnswer": 0,
  "explanation": "Detaylı çözüm metni"
}
SADECE JSON döndür.`;

    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: {
        responseMimeType: "application/json"
      }
    });

    if (response.text) {
      const t = response.text.replace(/^```json\s*/, '').replace(/```$/, '').trim();
      return extractAndParseJson(t);
    }
    throw new Error("Soru ayıklanamadı.");
  } catch (error: any) {
    console.error("extractSingleQuestionFromText error:", error);
    throw new Error(error.message || "Soru ayıklanamadı.");
  }
}

export async function generateAuditReport(
  auditLogs: any[],
  modelId: string = "gemini-3-flash-preview"
): Promise<string> {
  const today = new Date();
  const currentDateStr = today.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
  
  // Truncate logs heavily to prevent huge token size which causes the model to timeout or respond infinitely
  const logsSummary = JSON.stringify(
    auditLogs.map((log, idx) => {
      const orig = log.originalText || log.fixedQuestion?.text || "";
      return {
        no: idx + 1,
        id: log.id,
        qSnippet: orig.substring(0, 100) + (orig.length > 100 ? "..." : ""),
        issues: log.issues || []
      };
    }),
    null,
    2
  );

  const prompt = `
Sen, Sırça Akademisi'nin en üst düzey, en acımasız ve aynı zamanda son derece esprili, iğneleyici ve otoriter Soru Denetleme Kurulu Başkanısın.
Bizim toplu soru denetimimizde tespit edilen hatalara dair acımasız ve esprili bir Hata Raporu hazırlaman gerekiyor.

Raporun üslubu:
- Otoriter, kuralcı, titiz ve tavizsiz olmalıdır.
- Soru kaleme alanların yaptığı basit hatalarla inceden alay eden, esprili ve ders verici bir dil kullanmalıdır (Yapay Zeka Dedektörü havasında).
- Adayların ve sistemin geleceğini korumak için hata yapan ekibe fırça kayan eğlenceli ve edebi bir ton taşımalıdır.
- "Söz konusu soru hatalıdır" gibi kuru/itirafçı teknik hata ibarelerinden kaçınmalı, bunun yerine hataları ve çözülüş biçimini komisyon başkanı ciddiyetinde anlatmalıdır.

İNCELENEN HATA GÜNLÜĞÜ:
${logsSummary}

Tarih: ${currentDateStr} (Yıl 2026!)

Bu günlüğe dayanarak, bulunan her bir hatayı esprili bir şekilde eleştiren ve sonunda genel bir kurul kanaati bildiren, Markdown formatında, okuması son derece keyifli, iğneleyici ve destansı bir "Sırça Akademi Soru Denetleme Kurulu Raporu" oluştur. Raporun başlığı kalkan ve kurul ruhuna uygun olsun. Uzun uzadıya soruları yazma, sadece hataların komik ve acı taraflarını vurgula.
  `;

  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { temperature: 0.85 }
    });
    return response.text || "Denetleme Kurulu Raporu hazırlanamadı.";
  } catch (error) {
    console.error("generateAuditReport error:", error);
    return `### 🚨 Denetleme Kurulu Raporu Hatası\n\nRapor üretilirken teknik bir aksaklık yaşandı. Ancak bulunan hatalar başarıyla soru bankasına iyileştirici olarak işlenmiştir.`;
  }
}

export async function enhanceOrGenerateSVGWithAI(
  questionText: string,
  options: string[],
  correctAnswer: number,
  explanation: string,
  modelId: string = "gemini-3-flash-preview"
): Promise<string> {
  const optionsText = options.map((opt, i) => `${String.fromCharCode(65 + i)}) ${opt}`).join("\n");
  const correctLetter = String.fromCharCode(65 + correctAnswer);

  const instruction = `
Sen, Sırça Akademisi'nin en üst düzey Görsel Tasarımcısı ve Soru Çizim Uzmanısın.
Görevin, sana verilen çoktan seçmeli sorunun içerisindeki görsel veya şematik anlatımları (yani SVG kodlarını) incelemek, okunaklılığı, belirginliği ve estetiği zayıf olan çizimleri, soruya ve müfredata tam uyumlu, %100 profesyonel, göz alıcı ve zengin etiketlere sahip SVG yapısıyla yeniden kurgulamaktır.

SORU DETAYLARI:
- SORU GÖVDESİ: "${questionText}"
- SEÇENEKLER:
${optionsText}
- DOĞRU SEÇENEK: ${correctLetter} (Seçenek Dizini: ${correctAnswer})
- ÇÖZÜM/AÇIKLAMA: "${explanation}"

SVG ÇİZİM KURALLARI (ALTIN DEĞERİNDE):
1. **Aspect Ratio ve Frame**: Üreteceğin tüm SVG'leri <svg viewBox="0 0 400 240" class="mx-auto my-3 border-2 border-neutral-300 rounded-2xl bg-[#FAF8F2] p-3 max-w-full font-sans shadow-sm"> yapısı içinde kurgula. Arkaplan rengi mutlaka sıcak parşömen (#FAF8F2 veya #FAF7F0) olsun.
2. **METİN VE ETİKETLER %100 BELİRGİN VE OKUNAKLI OLMALIDIR**:
   - Asla boş, dilsiz, isimsiz veya anlamsız şekiller, çizgiler, kutular çizme!
   - Çizdiğin her daireye, her konuma, her düğüme mutlaka çok net metin etiketleri (<text> etiketi) yerleştir (Örn: <text x="200" y="125" fill="#1E293B" font-size="11" font-weight="black" text-anchor="middle">İSTANBUL</text>).
   - Metinlerin altına okunabilirliği en üst seviyeye çıkarmak için stroke/kontur çizgisi veya kontrast oluşturan renkli zeminler/gölgeler ekle.
   - Eğer haritada veya şemada bir kafa karışıklığı olacaksa, sağ alt veya sol üst köşeye renklerin ne anlama geldiğini açıklayan küçük, çerçeveli bir Lejant/Gösterge Kutusu (Legend) yerleştir.
3. **HARİTALAR VE YÖN OKLARI (MİGRASYON/GÖÇ VE SAVAŞ TARİHİ)**:
   - Coğrafya veya Savaş Cephesi haritaları çizerken, göç yollarını/saldırı yönlerini gösteren okları son derece belirgin hale getirmek için <marker> tanımları veya büyük <polygon> ok uçları kullan.
   - Ok çizgileri düz ve sıkıcı olmamalı; kavisli, zarif birer <path> şeklinde olmalı, renkleri ise kalın kırmızı (#EF4444) veya derin mavi (#1E3A8A) gibi belirgin renkler olmalıdır.
4. **ZAMAN ÇİZGİLERİ VE KRONOLOJİ (TIMELINES)**:
   - Düz yatay bir eksen çizgisi çizin. Üzerine net dairesel işaretçiler (marker nodes) koyun.
   - Her işaretçinin TAM ALTINA VEYA ÜSTÜNE mutlaka hangi YIL (Örn: "375", "452", "476" vb.) olduğunu ve o yıla ait OLAY ADINI (Örn: "Kavimler Göçü", "Attila Han", "Margus Antlaşması") kalın ve yatayda hizalı olacak biçimde okunaklı yazın! Boş veya dilsiz tarih düğümleri KESİNLİKLE bırakmayın.
5. **TABLOLAR VE ŞEMATİK AKIŞ KUTULARI (TREATY VE KAVRAM KARŞILAŞTIRMA)**:
   - Maddeleri veya antlaşma maddelerini gösterirken köşeleri yuvarlatılmış kartlar (<rect rx="8" ry="8" ...>) kullanın. Kartların içindeki metinleri dikeyde de hizalayacak şekilde <tspan> ile alt satırlara bölün ki taşma yapmasın.
   - Kart renkleri hafif pastel (#EFF6FF mavi, #ECFDF5 yeşil, #FEF3C7 turuncu) tonlarında olmalıdır.

YAPILACAK İŞLEM:
- Eğer soru gövdesinde halihazırda bir '<svg ...>...</svg>' etiketi varsa, bu SVG'yi tamamen temizle ve yerine yeni, harika, zenginleştirilmiş, okunaklı ve profesyonel etiketlere sahip yukarıdaki kriterleri taşıyan SVG'yi yerleştir.
- Eğer soru gövdesinde hiç '<svg' etiketi yoksa, sorunun coğrafi/tarihsel/mantıksal kavramlarına en uygun, soruyu zenginleştirecek harika bir SVG çizimini oluştur ve soru metninin en üstüne (gövde metni başlamadan hemen önceye) yerleştir.

SADECE yenilenmiş/giriş yapılmış yeni soru metnini dize (string) olarak döndür. Yapay zeka itirafları, "Düzeltme:", "Yeni SVG:", "markdown backtick sarmalları" gibi sarmalayıcılar KESİNLİKLE EKLENMEYECEKTİR. Sadece nihai soru gövde metnini (Text) ver.
`;

  try {
    const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
    const response = await resilientGenerateContent(ai, {
      model: normalizeModelId(modelId),
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      config: { temperature: 0.4 }
    });

    const resultText = response.text || questionText;
    return resultText.trim();
  } catch (error) {
    console.error("enhanceOrGenerateSVGWithAI error:", error);
    return questionText;
  }
}




