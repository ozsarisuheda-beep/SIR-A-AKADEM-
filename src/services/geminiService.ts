import { GoogleGenAI, Type, Modality } from "@google/genai";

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

  const env = (import.meta as any).env || {};
  
  // Try various possible environment variable names
  // Priority: 1. Manual Override, 2. Universal User Key, 3. Build-injected process.env, 4. Runtime window variables
  const potentialKeys = [
    localStorage.getItem('CUSTOM_GEMINI_API_KEY'),
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KE, // Case for typo in user secrets
    env.VITE_GEMINI_API_KEY,
    (window as any).GEMINI_API_KEY,
    (window as any).env?.GEMINI_API_KEY,
    env.GEMINI_API_KEY,
    "AIzaSyCYTiml8rVniSBmPnAt48WbSS_HUNvAku4" // Universal fallback (lowest priority)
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
export const getAIStatus = () => {
  const key = getCleanApiKey();
  if (!key) return "ANAHTAR_EKLE";
  if (localStorage.getItem('CUSTOM_GEMINI_API_KEY')) return "MANUEL_AKTİF";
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
  
  // Rule 7 (Golden Rule) & Skill Mappings
  if (mid.includes('gemini-3-flash-preview-1500')) return 'gemini-3-flash-preview';
  if (mid.includes('gemini-3.1-pro')) return 'gemini-3.1-pro-preview';
  if (mid.includes('gemini-3.1-flash-lite')) return 'gemini-3.1-flash-lite';
  if (mid.includes('gemini-3.1-flash')) return 'gemini-3.1-flash-preview';
  if (mid.includes('gemini-3-flash') || mid === 'gemini-flash' || mid === 'gemini-3-flash-preview') return 'gemini-3-flash-preview';
  
  // 2.0 Series
  if (mid.includes('2.0') && mid.includes('pro')) return 'gemini-2.0-pro-exp-02-05';
  if (mid.includes('2.0') && mid.includes('flash')) return 'gemini-2.0-flash-exp';
  
  // Implicit mappings
  if (mid.includes('pro')) return 'gemini-3.1-pro-preview';
  if (mid.includes('lite')) return 'gemini-3.1-flash-lite';
  if (mid.includes('flash')) return 'gemini-3.1-flash-preview';
  
  // Legacy / Fallback
  if (mid.includes('1.5-flash')) return 'gemini-3.1-flash-preview'; // Map old to new
  if (mid.includes('1.5-pro')) return 'gemini-3.1-pro-preview'; // Map old to new
  
  if (mid.includes('vision') || mid.includes('image') || isVisionTask) {
    return 'gemini-3-flash-preview';
  }
  
  return modelId || 'gemini-3-flash-preview';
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

    const response = await ai.models.generateContent({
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

    if (errMsg.includes("exceeded") && errMsg.includes("quota") && errMsg.includes("minute")) {
      throw new Error("HIZ LİMİTİ (Rate Limit): Dakika başına istek sınırına ulaşıldı. 30 saniye bekleniyor...");
    }

    if (errMsg.includes("exceeded your current quota") || (errMsg.includes("quota") && errMsg.includes("exceeded") && !errMsg.includes("minute"))) {
      throw new Error("GÜNLÜK KOTA DOLDU: Seçtiğiniz modelin (Pro vb.) ücretsiz günlük istek limiti tamamen tükendi. Lütfen 'Modeller' menüsünden 'Flash' veya 'Flash Lite' modellerinden birini seçerek işleme devam edin.");
    }
    
    if (errMsg.includes("resource_exhausted") || errMsg.includes("429") || errMsg.includes("limit") || errMsg.includes("too many requests")) {
      throw new Error("HIZ LİMİTİ (Rate Limit): Dakika başına istek sınırına ulaşıldı. 30 saniye bekleniyor...");
    }

    if (errMsg.includes("model not found") || errMsg.includes("404")) {
      throw new Error(`Model bulunamadı: ${realModelId}. Lütfen ayarlardan farklı bir model seçin.`);
    }

    if (retries > 0 && !errMsg.includes("key") && !errMsg.includes("resource_exhausted") && !errMsg.includes("quota")) {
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
      return JSON.parse(responseText.substring(startIdx, endIdx + 1));
    }
    return [];
  } catch (error) {
    console.error("Vision error:", error);
    return [];
  }
}

export async function extractTextFromImages(images: string[], modelId: string = "gemini-3-flash-preview", customPrompt?: string): Promise<string> {
  try {
    const defaultPrompt = "Görsellerdeki tüm metinleri, başlıkları ve soruları olduğu gibi oku ve temiz bir metin olarak döndür. Eğer birden fazla görsel varsa aralarına --- ekle.";
    const parts: any[] = [{ text: customPrompt || defaultPrompt }];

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
  images?: string[]
): Promise<string> {
  const apiKey = getCleanApiKey();
  if (!apiKey) throw new Error("API_KEY_MISSING");

  const rateLimit = checkRateLimit(modelId);
  if (!rateLimit.allowed) throw new Error(rateLimit.message);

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
    // result is already an async generator
    for await (const chunk of (result as any).stream || (result as any)) {
      const chunkText = (chunk as any).text || chunk.candidates?.[0]?.content?.parts?.[0]?.text || "";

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

export async function generateQuestionsFromContent(content: string, count: number, modelId: string = "gemini-3-flash-preview", examType: string = "Genel", context?: { courseTitle?: string, lessonTitle?: string, questionStyle?: string, trialType?: string }): Promise<any[]> {
  try {
    const examPrompt = getExamSpecificPrompt(examType);
    const trialPrompt = context?.trialType === 'GENERAL' 
      ? `\nDENEME TÜRÜ: GENEL DENEME (TAM SINAV FORMATI)\nTALİMAT: Bu bir yapay zeka genel denemesidir! Sadece tek bir konuya bağlı kalma. ${examType} sınavının orijinal yapısına ve müfredat dağılımına (örneğin KPSS ise; Tarih, Coğrafya, Vatandaşlık dengesi vb.) sadık kalarak, sanki gerçek bir sınav kitapçığındaki ardışık sorularmış gibi, farklı branşlardan/konulardan tam ${count} adet soruyu dengeli bir şekilde üret. Girilen kaynak metni veya bilgiyi genel bir 'çerçeve' olarak gör, bunu farklı branşlara uyarla.\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): KPSS, ALES, DGS, TYT gibi sınavlarda Türkçe (Paragraf, Anlam Bilgisi), Sözel Mantık veya Sayısal Mantık branşlarından soru üretmen gerektiğinde kullanıcının kaynak metin vermesini BEKLEME! Kendi uzun, akademik ÖSYM tarzı okuma parçalarını, sözel mantık senaryolarını ve sayısal mantık örüntülerini tamamen baştan kurarak soruları üret.`
      : context?.trialType === 'BRANCH'
      ? `\nDENEME TÜRÜ: BRANŞ DENEMESİ\nTALİMAT: Seçilen dersin tüm konularını baştan sona kapsayan kapsamlı bir branş denemesi formatında tam ${count} soru üret. Sadece tek bir konuya değil, ilgili kursun/dersin tamamına yönelik tarama yap.\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): Eğer bu branş denemesi Türkçe, Sözel Mantık veya Sayısal Mantık ile ilgiliyse, kullanıcının metin vermesini beklemeden kendi uzun okuma parçalarını, senaryolarını ve mantıksal verilerini ÖSYM tarzında tamamen baştan yaratarak soruları üret.` 
      : '';
    const contextPrompt = context ? `KURS: ${context.courseTitle || ''}\nKONU: ${context.lessonTitle || ''}\n` : '';
    const stylePrompt = context?.questionStyle 
      ? getStyleSpecificPrompt(context.questionStyle)
      : '\nSORU TARZI: Karma / Mix (Farklı tarzlar kullanılabilir)\n';
    
    const isTurkish = (context?.courseTitle || '').toLocaleUpperCase('tr-TR').includes('TÜRKÇE') || (context?.lessonTitle || '').toLocaleUpperCase('tr-TR').includes('PARAGRAF');
    const turkishInstruction = isTurkish ? `\nALTIN KURAL (TÜRKÇE / PARAGRAF): Bu ders Türkçe veya Paragraf/Anlam Bilgisi ile ilgilidir. Üreteceğin soruların BÜYÜK BİR KISMI KESİNLİKLE ALES/KPSS/TYT tarzı UZUN OKUDUĞUNU ANLAMA (PARAGRAF) sorularından oluşmalıdır. Sadece dilbilgisi veya kısa soru sorma! Kaynak metin sadece kural veya kısa kelimeler içerse bile, sen o kuralları veya kavramları test eden uzun okuma parçalarını, diyalogları ve hikayeleri GEREKİRSE SIFIRDAN YAZIP onlara dayalı çoktan seçmeli sorular üretmelisin.` : '';
    
    const contentStr = content.trim();
    const noContentInstruction = contentStr === "" 
      ? `\nÖNEMLİ BİLGİ: Kullanıcı herhangi bir kaynak metin yüklemedi. Senden tamamen kendi bilgi birikimine dayanarak, seçilen konularla ve formatla uyumlu orijinal sorular üretmen bekleniyor. Gerekirse uzun okuma parçaları, mantıksal senaryolar ve bağlamlar da dahil her şeyi SIFIRDAN KENDİN YAZACAKSIN!` 
      : `\nKAYNAK METİN:\n${contentStr}\n\nLütfen sadece bu metne dayanarak ve metindeki bağlamı dışına çıkmadan öğretici sorular üret.`;

    const contents = [
      {
        role: "user",
        parts: [{ text: `${contextPrompt}${trialPrompt}${stylePrompt}${noContentInstruction}\n${turkishInstruction}\n\nToplam ${count} adet hedef formatta soru üret. 
        SINAV FORMATI: ${examType}
        ${examPrompt}

        GENEL KRİTİK KURALLAR: 
        1. Her soru tam 5 seçenekli (A, B, C, D, E) olmalıdır. Ancak 'options' dizisindeki elemanların içine ASLA "A)", "B)", "C)" gibi harf önekleri EKLEME! Sadece seçeneğin kendi metnini yaz (Doğru: "Bizans kaynaklarında", Yanlış: "A) Bizans kaynaklarında").
        2. 'correctAnswer' KARAR KRİTERİ: Bu değer KESİNLİKLE A şıkkı için 0, B şıkkı için 1, C şıkkı için 2, D şıkkı için 3, E şıkkı için 4 olmalıdır (0 tabanlı indeks). Aksi takdirde doğru yazdığın çözümle cevap anahtarı uyuşmaz ve öğrenciyi yanıltırsın.
        3. Tüm şıkların metin uzunlukları ve teknik derinlikleri birbirine çok yakın olmalıdır. 
        4. Doğru şık, yanlış şıklardan daha uzun veya daha detaylı gözükmemelidir (İpucu vermemeli).
        5. KAPSAMLI VE EKSİKSİZ TARAMA (HİÇBİR CÜMLEYİ KAÇIRMA): Kaynak metni başından sonuna kadar milimetrik olarak tara. Metindeki her bir cümleyi, üniteyi, konuyu ve detayı ayrı bir soruya dönüştür. İçerikteki her kavrama, her örneğe, her istisnaya mutlaka değin. Hiçbir bilgi kırıntısını es geçme.
        6. TEKRARA DÜŞME YASAĞI VE ÖZGÜNLÜK: Üreteceğin hiçbir soru bir diğerinin kopyası veya benzeri olmamalıdır! Farklı detaylardan, farklı açılardan ve farklı soru tiplerinden yararlan. Her sorunun numaralandırması ve konsepti tamamen eşsiz olmalı. Bir bilgiyi sorduysan, diğer bilgileri eşmeye devam et.
        7. SORU KALİTESİ VE ÇELDİRİCİLER: Kesinlikle tautolojik (kendi kendini cevaplayan) sorular sorma! Çeldiriciler (yanlış seçenekler) konuyla %100 doğrudan alakalı, çeldiriciliği güçlü ve mantıklı olmalıdır. Absürt veya bariz yanlış seçenekler uydurma.
        8. 'explanation' alanı öğrencinin hatasını anlayacağı ve konuyu öğreneceği şekilde detaylı, samimi ve profesyonel bir dille çözüm yapmalıdır.
        9. ÜST DÜZEY FORMATLAMA: Soru kökünde yer alan kritik anahtar kelimeleri (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka <b><u>...</u></b> etiketleri içine alarak (hem kalın hem altı çizili) döndür.
        10. GÖRSEL/ŞEKİLLİ SORULAR (Ara sıra kullan!): Sistem SVG haritalarını ve grafiklerini doğrudan çalıştırır. Sadece görsel (harita, mantık tablosu, geometri vb.) GEREKTİREN sorularda, sorunun metnini yazdıktan sonra metnin (text) içine doğrudan <svg viewBox="0 0 200 200" ...>...</svg> kodları ekleyerek kendi şeklini çizebilirsin. Kullanıcı hem sorunun metnini hem çizimi açıkça görmeli. LaTeX denklemleri (%...%, $...$) kullan. DİKKAT: BÜTÜN SORULARI ŞEKİLLİ YAPMA! Çoğunlukla standart metin soruları üret, sadece konunun gerçekten gerektirdiği durumlarda görsel ekle.
        11. KESİN SORU SAYISI: Senden TAM OLARAK ${count} TANE soru üretmen isteniyor. Bu sayıya KESİNLİKLE UYMALISIN! Eksik veya fazla üretme.` }]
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
    return JSON.parse(responseText || "[]");
  } catch (error: any) {
    console.error("Generate questions error:", error);
    throw error;
  }
}

export async function generateMaterialsFromContent(
  content: string, 
  count: number, 
  type: 'flashcard' | 'mnemonic' | 'story',
  modelId: string = "gemini-3-flash-preview", 
  context?: { courseTitle?: string, lessonTitle?: string, englishLevel?: string, examType?: string, isTopicOnly?: boolean, isVocabularyOnly?: boolean },
  images?: string[]
): Promise<any[]> {
  try {
    const englishLevelStr = context?.englishLevel ? `İNGİLİZCE SEVİYESİ: ${context.englishLevel}\n` : '';
    const examTypeStr = context?.examType ? `HEDEF SINAV FORMATI: ${context.examType}\n` : '';
    const contextPrompt = context ? `KURS: ${context.courseTitle || ''}\nKONU: ${context.lessonTitle || ''}\n${englishLevelStr}${examTypeStr}` : '';
    
    let systemInstruction = "";
    let responseSchema: any = {};

    if (type === 'flashcard') {
      systemInstruction = `
        Sen profesyonel bir 'Flashcard' hazırlama uzmanısın. 
        Görevin: Kaynak metinden veya görsellerden en önemli kavramları, tanımları veya soruları seçip 'Ön Yüz' ve 'Arka Yüz' olarak flashcardlar oluşturmaktır.
        
        KURALLAR:
        1. Ön yüz (front) merak uyandıran bir soru veya kavram olmalı.
        2. Arka yüz (back) öz, net ve öğretici bir açıklama olmalı.
        3. Metnin veya görselin en can alıcı noktalarına odaklan.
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
        2. Şifre (code) akılda kalıcı, eğlenceli veya kısaltma (akrostiş vb.) içeren kodlama olmalı.
        3. Açıklama (description) kodun nasıl kullanılacağını ve asıl bilgiyi açıklamalı.
      `;
      responseSchema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            code: { type: Type.STRING },
            description: { type: Type.STRING }
          },
          required: ["title", "code", "description"]
        }
      };
    }

    const typeName = type === 'flashcard' ? 'Flashcard' : (type === 'story' ? 'Hikaye (sadece 1 adet)' : 'Şifreli Öğrenme Kartı (Mnemonic)');
    const parts: any[] = [{ text: `${contextPrompt}KAYNAK METİN/İÇERİK:\n${content}\n\nLütfen bu içeriğe dayanarak ${type === 'story' ? 'sadece 1 adet Hikaye' : `${count} adet ${typeName}`} üret.` }];

    if (images && images.length > 0) {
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

    const contents = [{ role: "user", parts }];

    const generationConfig = {
      responseMimeType: "application/json",
      responseSchema
    };

    const responseText = await callGeminiDirect(contents, systemInstruction, modelId, generationConfig);
    return JSON.parse(responseText || "[]");
  } catch (error: any) {
    console.error(`Generate ${type} error:`, error);
    throw error;
  }
}

export async function generateQuestionsFromImages(images: string[], count: number, modelId: string = "gemini-3-flash-preview", examType: string = "Genel", context?: { courseTitle?: string, lessonTitle?: string, questionStyle?: string, trialType?: string }): Promise<any[]> {
  try {
    const examPrompt = getExamSpecificPrompt(examType);
    const trialPrompt = context?.trialType === 'GENERAL' 
      ? `\nDENEME TÜRÜ: GENEL DENEME (TAM SINAV FORMATI)\nTALİMAT: Bu bir yapay zeka genel denemesidir! Sadece tek bir konuya bağlı kalma. ${examType} sınavının orijinal yapısına ve müfredat dağılımına (örneğin KPSS ise; Tarih, Coğrafya, Vatandaşlık dengesi vb.) sadık kalarak, sanki gerçek bir sınav kitapçığındaki ardışık sorularmış gibi, farklı branşlardan/konulardan tam ${count} adet soruyu dengeli bir şekilde üret. Görsellerdeki bilgileri genel bir çerçeve olarak kullan.\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): KPSS, ALES, DGS, TYT gibi sınavlarda Türkçe (Paragraf, Anlam Bilgisi), Sözel Mantık veya Sayısal Mantık branşlarından soru üretmen gerektiğinde kullanıcının kaynak metin vermesini BEKLEME! Kendi uzun, akademik ÖSYM tarzı okuma parçalarını, sözel mantık senaryolarını ve sayısal mantık örüntülerini tamamen baştan kurarak soruları üret.`
      : context?.trialType === 'BRANCH'
      ? `\nDENEME TÜRÜ: BRANŞ DENEMESİ\nTALİMAT: Seçilen dersin tüm konularını baştan sona kapsayan kapsamlı bir branş denemesi formatında tam ${count} soru üret. Sadece tek bir konuya değil, ilgili kursun/dersin tamamına yönelik tarama yap.\n\nÖZEL KURAL (BAĞIMSIZ ÜRETİM): Eğer bu branş denemesi Türkçe, Sözel Mantık veya Sayısal Mantık ile ilgiliyse, kullanıcının metin vermesini beklemeden kendi uzun okuma parçalarını, senaryolarını ve mantıksal verilerini ÖSYM tarzında tamamen baştan yaratarak soruları üret.` 
      : '';
    const contextPrompt = context ? `KURS: ${context.courseTitle || ''}\nKONU: ${context.lessonTitle || ''}\n` : '';
    const stylePrompt = context?.questionStyle 
      ? getStyleSpecificPrompt(context.questionStyle)
      : '\nSORU TARZI: Karma / Mix (Farklı tarzlar kullanılabilir)\n';
    
    const isTurkish = (context?.courseTitle || '').toLocaleUpperCase('tr-TR').includes('TÜRKÇE') || (context?.lessonTitle || '').toLocaleUpperCase('tr-TR').includes('PARAGRAF');
    const turkishInstruction = isTurkish ? `\nALTIN KURAL (TÜRKÇE / PARAGRAF): Bu ders Türkçe veya Paragraf/Anlam Bilgisi ile ilgilidir. Üreteceğin soruların BÜYÜK BİR KISMI KESİNLİKLE ALES/KPSS/TYT tarzı UZUN OKUDUĞUNU ANLAMA (PARAGRAF) sorularından oluşmalıdır. Sadece dilbilgisi veya kısa soru sorma! Kaynak metin/görsel sadece kural veya kısa kelimeler içerse bile, sen o kuralları veya kavramları test eden uzun okuma parçalarını, diyalogları ve hikayeleri GEREKİRSE SIFIRDAN YAZIP onlara dayalı çoktan seçmeli sorular üretmelisin.\n` : '';

    const parts: any[] = [{ text: `${contextPrompt}${trialPrompt}${stylePrompt}Aşağıdaki görselleri analiz ederek ve konuyu anlayarak toplam ${count} adet öğretici soru üret. \n${turkishInstruction}
    SINAV FORMATI: ${examType}
    ${examPrompt}

    GENEL KRİTİK KURALLAR: 
    1. Her soru tam 5 seçenekli (A, B, C, D, E) olmalıdır. Ancak 'options' dizisindeki elemanların içine ASLA "A)", "B)", "C)" gibi harf önekleri EKLEME! Sadece seçeneğin kendi metnini yaz.
    2. 'correctAnswer' KARAR KRİTERİ: Bu değer KESİNLİKLE A şıkkı için 0, B şıkkı için 1, C şıkkı için 2, D şıkkı için 3, E şıkkı için 4 olmalıdır (0 tabanlı indeks). Aksi takdirde doğru yazdığın çözümle cevap anahtarı uyuşmaz ve öğrenciyi yanıltırsın.
    3. Tüm şıklar yapıca ve uzunlukça benzer olmalıdır.
    4. Soru metni ('text' alanı) yazım kurallarına uygun olmalıdır.
    5. Konu dışına çıkıp alakasız sorular ÜRETME. Eğer görselle alakalı matematik sorusu ise direkt görsele odaklan. Görseldeki tüm verileri (sayılar, denklem, metin, geometri) TEK TEK İNCELE. Biri dahi eksik olursa soru çözülemez!
    6. 'difficulty' alanı 1 ile 5 arasında olmalıdır (1: Çok Kolay, 3: Orta, 5: Çok Zor). Ürettiğin zorluk derecelerini kararlı dağıt.
    7. SORU KALİTESİ VE ÇELDİRİCİLER: Kesinlikle tautolojik (kendi kendini cevaplayan) sorular sorma! Çeldiriciler (yanlış seçenekler) konuyla %100 doğrudan alakalı, çeldiriciliği güçlü ve mantıklı olmalıdır. Absürt veya bariz yanlış seçenekler uydurma.
    8. 'explanation' alanı öğrencinin hatasını anlayacağı ve konuyu öğreneceği şekilde detaylı, öğretici ve samimi bir dille çözüm yapmalıdır.
    9. ÜST DÜZEY FORMATLAMA: Soru kökünde yer alan kritik anahtar kelimeleri (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka <b><u>...</u></b> etiketleri içine alarak (hem kalın hem altı çizili) döndür.
    10. GÖRSEL/ŞEKİLLİ SORULAR (Ara sıra kullan!): Sistem SVG haritalarını ve grafiklerini doğrudan çalıştırır. Sadece görsel (harita, mantık tablosu, geometri vb.) GEREKTİREN sorularda, sorunun metnini yazdıktan sonra metnin (text) içine doğrudan <svg viewBox="0 0 200 200" ...>...</svg> kodları ekleyerek kendi şeklini çizebilirsin. Kullanıcı hem sorunun metnini hem çizimi açıkça görmeli. LaTeX denklemleri (%...%, $...$) kullan. DİKKAT: BÜTÜN SORULARI ŞEKİLLİ YAPMA! Çoğunlukla standart metin soruları üret, sadece konunun gerçekten gerektirdiği durumlarda görsel ekle.
    11. DOĞALLIK, ÖZGÜNLÜK VE DEĞİŞKENLİK: Soruların ve seçeneklerin yapay zeka tarafından üretildiği KESİNLİKLE belli olmamalıdır! Mekanik, robotik veya sürekli aynı şablonla başlayan (tekdüze) cümlelerden kaçın. İfadeleri tamamen doğal, insansı ve özgün bir sınav yazarı kaleminden çıkmış gibi kurgula.
    12. KESİN SORU SAYISI: Senden TAM OLARAK ${count} TANE soru üretmen isteniyor. Bu sayıya KESİNLİKLE UYMALISIN! Eksik veya fazla üretme.` }];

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
    return JSON.parse(responseText || "[]");
  } catch (error: any) {
    console.error("Generate questions from images error:", error);
    throw error;
  }
}

export async function generateSpeech(text: string, voice: string = 'Aoide'): Promise<string> {
  const apiKey = getCleanApiKey();
  if (!apiKey) {
    throw new Error("API_KEY_MISSING: Ses üretimi için API anahtarı bulunamadı.");
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice as any }
          }
        }
      }
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    
    if (!base64Audio) {
      throw new Error("API ses verisi döndürmedi.");
    }
    return base64Audio;
  } catch (error: any) {
    console.error("generateSpeech error:", error);
    throw error;
  }
}

function getExamSpecificPrompt(examType: string): string {
  const genericDeepAnalysis = "\nDERİN ANALİZ VE MATEMATİKSEL HASSASİYET: Kaynak metindeki her bir cümleyi tek tek oku. Bir cümlenin soruya dönüşme potansiyelini 'ÖSYM Algoritmasına' göre hesapla. Kota dostu olmak için sadece yüksek kaliteli ve 'çıkma ihtimali tescilli' sorulara odaklan.";

  switch (examType) {
    case 'KPSS':
      return `KPSS (Kamu Personel Seçme Sınavı) formatında; teknik bilgiye dayalı, ÖSYM standartlarında çeldiricileri güçlü sorular hazırla. Öncüllü (I-II-III) ve "Yalnız I, I ve II" gibi karmaşık muhakeme sorularına ağırlık ver. Ayrıca bağlam temelli (hikayeleştirilmiş veya bir metne/örneğe dayalı) soruları da kesinlikle sürece dahil et; ÖSYM son yıllarda bu tarz bağlam temelli muhakeme sorularını da sormaktadır. Bilgi: KPSS GY-GK testi toplam 120 sorudan oluşur.${genericDeepAnalysis}`;
    case 'MİSYON':
      return `Emniyet Misyon Koruma sınavı formatında; protokol kuralları, silah bilgisi, güncel mevzuat ve operasyonel mantık ağırlıklı sorular hazırla. Sınav ruhuna uygun, net ve tartışmasız bilgi içeren sorular olsun. Bilgi: Misyon Koruma sınavı genellikle 100 sorudan oluşur.${genericDeepAnalysis}`;
    case 'MİSYON-ING':
      return `Misyon Koruma İngilizce Sınavı formatında; emniyet, diplomasi, güvenlik terminolojisi ve genel İngilizce dil bilgisi odaklı, B1-B2 zorluğunda, mesleki senaryo ve çeviri sorularını da içeren çoktan seçmeli sorular hazırla.${genericDeepAnalysis}`;
    case 'PAEM':
      return `PAEM ve Komiser Yardımcılığı formatında; Ceza Muhakemesi, Anayasa, Polis Mevzuatı ve İnsan Hakları odaklı, rütbe terfi sınavı ciddiyetinde profesyonel sorular hazırla. Bilgi: Bu sınavlar genellikle 100 soru içermektedir.${genericDeepAnalysis}`;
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
      return `AYT (Alan Yeterlilik Testi) Sayısal formatında; Matematik ve Fen Bilimleri (Fizik, Kimya, Biyoloji) derslerinin ileri düzey akademik kazanımlarına odaklanan, derin bilgi ve işlem becerisi gerektiren sorular hazırla.${genericDeepAnalysis}`;
    case 'AYT-SOZ':
      return `AYT (Alan Yeterlilik Testi) Sözel formatında; Türk Dili ve Edebiyatı, Tarih-1, Coğrafya-1, Tarih-2, Coğrafya-2, Felsefe Grubu ve Din Kültürü derslerinin akademik derinliğine ve yorum gücüne odaklanan sorular hazırla.${genericDeepAnalysis}`;
    case 'AYT-EA':
      return `AYT (Alan Yeterlilik Testi) Eşit Ağırlık formatında; Matematik, Türk Dili ve Edebiyatı, Tarih-1 ve Coğrafya-1 derslerinin müfredatına uygun, hem sayısal mantık hem de sözel derinlik gerektiren dengeli sorular hazırla.${genericDeepAnalysis}`;
    case 'ALES':
      return `ALES (Akademik Personel ve Lisansüstü Eğitimi Giriş Sınavı) formatında; üst düzey mantıksal akıl yürütme, sözel mantık ve sayısal mantık becerilerini ölçen, akademik metin analizi gerektiren "paragraf içinde mantık" odaklı sorular hazırla.${genericDeepAnalysis}`;
    case 'DGS':
      return `DGS (Dikey Geçiş Sınavı) formatında; temel matematik ve Türkçe becerilerini ölçen ama hız ve pratiklik gerektiren, sayısal ve sözel mantık sorularıyla zenginleştirilmiş sorular hazırla.${genericDeepAnalysis}`;
    case 'HAKIMLIK':
      return `Hakimlik ve Savcılık Sınavı (Adli-İdari Yargı) formatında; anayasa, idare, ceza, medeni hukuk ve usul yasaları odaklı, kanun maddelerinin yorumlanmasına ve somut olay analizine dayalı son derece profesyonel hukuk soruları hazırla.${genericDeepAnalysis}`;
    case 'HMGS':
      return `HMGS (Hukuk Mesleklerine Giriş Sınavı) formatında; hukuk fakültesi mezunu seviyesinde, hukukun temel ilkeleri ve temel yasalar üzerindeki yetkinliği ölçen, yeni tip ÖSYM hukuk soruları hazırla.${genericDeepAnalysis}`;
    case 'ÖABT':
      return `ÖABT (Öğretmenlik Alan Bilgisi Testi) formatında; ilgili branşın (Matematik, Türk Dili, Fen vb.) en derin akademik ayrıntılarına ve alan eğitimi (pedagoji) yöntemlerine odaklanan "uzmanlık" seviyesinde sorular hazırla.${genericDeepAnalysis}`;
    default:
      return `Genel akademik standartlarda, her cümleyi titizlikle analiz ederek konunun özünü kavratan kaliteli sorular hazırla.${genericDeepAnalysis}`;
  }
}

function getStyleSpecificPrompt(styleName: string): string {
  if (styleName.includes('Yeni Nesil')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Yeni Nesil (Beceri Temelli)
TALİMAT: "Nedir?", "Kimdir?" gibi doğrudan bilgi soran eski tip sorular KESİNLİKLE YASAKTIR!
YÖNTEM:
1. Bilgiyi günlük hayattan bir senaryoya, bir diyaloğa, bir gazete haberine veya bir probleme uyarla.
2. Öğrenci sadece bilgiyi hatırlamasın, o bilgiyi kullanarak çözüme ulaşsın.
3. ÖRNEK: "Aşağıdakilerden hangisi suyun kaynama noktasıdır?" YERİNE, "Yüksek rakımlı bir dağa tırmanan Ahmet, suyun daha erken kaynadığını fark etmiştir. Ahmet'in yaşadığı bu durumun temel sebebi aşağıdakilerden hangisidir?" şeklinde sor.
4. Öncüllüyse, öncüllerde veriler ver, şıklarda çıkarımlar iste.\n`;
  } else if (styleName.includes('Mantık')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Mantık ve Muhakeme
TALİMAT: Formül veya ezber bilgi sormak YASAKTIR! Sorular bir bulmaca, bir mantık yürütme oyunu veya bir akıl yürütme süreci olmalıdır.
YÖNTEM:
1. Öğrenciye kuralları / parametreleri öncül olarak ver (Örn: "Bir komiserin atama öncelikleri şunlardır...").
2. Ardından spesifik bir vaka ver (Örn: "A, B ve C ilçelerine...").
3. Çıkarım yapmasını iste.
4. ÖRNEK SORU KÖKÜ: "Verilen bilgilere ve yasal sınırlamalara göre, aşağıdaki atama seçeneklerinden hangisi mantıksal olarak imkansızdır?" 
5. Sadece okuduğunu anlayan ve adım adım mantık kurabilen kişinin çözebileceği bir yapı kur.\n`;
  } else if (styleName.includes('Analiz')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Analiz ve Sentez
TALİMAT: Parça parça bilgileri birleştirip, aralarındaki ilişkiyi veya çelişkiyi bulduran sorular hazırla.
YÖNTEM:
1. İki farklı kural, durum veya metin parçası sun.
2. "Bu iki durum birlikte değerlendirildiğinde..." veya "Verilen öncüllerdeki ortak nokta..." gibi bağlayıcı kökler kullan.
3. ÖRNEK: "Ahmet XYZ suçundan, Mehmet ise ABC suçundan yargılanmaktadır... Bu iki farklı durum analiz edildiğinde her ikisi için uygulanacak ortak kanun maddesinin yansıması aşağıdakilerden hangisidir?"\n`;
  } else if (styleName.includes('Vaka')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Vaka / Senaryo
TALİMAT: Teorik bilgileri gerçek dünya simülasyonlarına (Vakalara / Olaylara) dönüştür. Doğrudan tanım sormak YASAKTIR!
YÖNTEM:
1. Mutlaka bir Olay Örgüsü (Case) yarat: "Polis Memuru Ayşe, saat 03:00'te devriye sırasında şüpheli bir durumla karşılaşır..."
2. Yasal kuralları, konudaki teorik bilgileri bu olay örgüsüne yedir.
3. "Bu senaryoda Ayşe'nin öncelikli olarak yapması gereken yasal işlem nedir?" veya "Olayın devamında meydana gelen X durumu, hangi kuralın ihlali sayılır?" şeklinde uygulamalı sorular sor.
4. Çeldiriciler, "gerçek hayatta mantıklı görünen ama yasal/teorik olarak yanlış olan" inandırıcı eylemler olsun.\n`;
  } else if (styleName.includes('Bilgi') || styleName.includes('Kazanım')) {
    return `\n*** DİKKAT: KESİN SORU TARZI KURALI ***
SEÇİLEN SORU TARZI: Bilgi / Kazanım
TALİMAT: Doğrudan ve net bir şekilde müfredattaki teknik bilgiyi veya kavramı ölç.
YÖNTEM:
1. Öğrencinin konunun en kilit noktasını (maddeyi, kavramı, tarihi, formülü, oranı) doğrudan bilip bilmediğini test et.
2. Karmaşıklıktan uzak, sade ve anlaşılır soru kökleri kullan.
3. ÖRNEK: "5237 sayılı Türk Ceza Kanunu'na göre, X suçunun temel cezası aşağıdakilerden hangisidir?"
4. Çeldiriciler, konuyla çok ilgili benzer kavramlar veya oranlar olmalıdır.\n`;
  } else {
    return '\nSORU TARZI: Karma / Mix (Farklı tarzlar kullanılabilir. Bazen doğrudan bilgi, bazen senaryo, bazen yeni nesil soru üret.)\n';
  }
}

export async function extractSingleQuestionFromText(text: string, modelId: string = "gemini-3-flash-preview"): Promise<any> {
  const schema = {
    type: "object",
    properties: {
      text: { type: "string" },
      options: { 
        type: "array", 
        items: { type: "string" },
        description: "Must be exactly 5 options (A, B, C, D, E)."
      },
      correctAnswer: { type: "integer", description: "0 for A, 1 for B, 2 for C, 3 for D, 4 for E" },
      explanation: { type: "string" }
    },
    required: ["text", "options", "correctAnswer", "explanation"]
  };

  const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
  const response = await ai.models.generateContent({
    model: modelId,
    contents: [
      {
        role: "user",
        parts: [{ text: `Aşağıdaki metni analiz et ve içindeki çoktan seçmeli soruyu JSON formatında çıkar.\n\nMETİN:\n${text}` }]
      }
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: schema as any,
      temperature: 0.1
    }
  });

  const responseText = response.text;
  if (!responseText) throw new Error("Yapay zeka yanıt döndürmedi.");
  return JSON.parse(responseText);
}

export async function generateKidsStory(
  prompt: string, 
  modelId: string = "gemini-3-flash-preview"
): Promise<{ title: string, content: string, characters: string[] }> {
  const schema = {
    type: "object",
    properties: {
      title: { type: "string" },
      content: { type: "string", description: "Formatlı, neşeli, emojili çocuk masalı. Paragraf paragraf olmalı." },
      characters: { 
        type: "array", 
        items: { type: "string" }
      }
    },
    required: ["title", "content", "characters"]
  };

  const ai = new GoogleGenAI({ apiKey: getCleanApiKey() });
  const response = await ai.models.generateContent({
    model: modelId,
    contents: [
      {
        role: "user",
        parts: [{ text: `3-5 yaşındaki çocuklar için çok neşeli, eğitici bir masal yaz. Seçilen tema/karakterler: ${prompt}. Metin emojilerle desteklensin.` }]
      }
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: schema as any,
      temperature: 0.7
    }
  });

  const responseText = response.text;
  if (!responseText) throw new Error("Yapay zeka yanıt döndürmedi.");
  return JSON.parse(responseText);
}


