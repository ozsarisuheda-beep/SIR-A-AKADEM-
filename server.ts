import express from "express";
import path from "path";
import { YoutubeTranscript } from 'youtube-transcript';
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", env: process.env.NODE_ENV });
  });

  // API Route for YouTube Transcript
  app.get("/api/youtube/transcript", async (req, res) => {
    let videoUrl = req.query.url as string;
    if (!videoUrl) {
      return res.status(400).json({ error: "URL is required" });
    }

    try {
      videoUrl = videoUrl.trim();
      
      const getYoutubeId = (url: string) => {
        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
        const match = url.match(regExp);
        if (match && match[2].length === 11) return match[2];
        if (url.length === 11 && !url.includes('/') && !url.includes('.')) return url;
        try {
          const u = new URL(url.includes('://') ? url : `https://${url}`);
          return u.searchParams.get('v') || url;
        } catch (e) {
          return url;
        }
      };
      
      const cleanId = getYoutubeId(videoUrl);
      console.log(`[TRANSCRIPT] Attempting fetch for: ${cleanId}`);
      
      const fetchTranscriptWithLanguageFallback = async (id: string) => {
        const targets = [
          { lang: 'tr', label: 'Turkish' },
          { lang: 'en', label: 'English' },
          { lang: 'de', label: 'German' },
          { lang: 'fr', label: 'French' },
          { lang: 'es', label: 'Spanish' },
          { lang: '', label: 'Default/Auto' }
        ];

        let lastError: any = null;
        let foundAny = false;

        for (const target of targets) {
          try {
            console.log(`[TRANSCRIPT] Trying ${target.label} (${target.lang || 'default'})...`);
            const config = target.lang ? { lang: target.lang } : undefined;
            const transcript = await YoutubeTranscript.fetchTranscript(id, config);
            if (transcript && transcript.length > 0) {
              return { transcript, lang: target.lang || 'auto' };
            }
          } catch (e: any) {
            lastError = e;
            const msg = e.message?.toLowerCase() || '';
            console.log(`[TRANSCRIPT] ${target.label} catch: ${msg}`);
          }
        }

        // Final attempt: If we haven't found anything, try to at least explain WHY
        if (lastError && lastError.message) {
            const m = lastError.message.toLowerCase();
            if (m.includes('disabled') || m.includes('not available')) {
                throw new Error("Videonun altyazıları (manuel veya otomatik) kapalı/bulunmuyor.");
            }
        }
        
        throw new Error("Altyazı alınamadı: Bu videoda erişilebilir bir altyazı dosyası bulunamadı.");
      };

      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error("YouTube request timed out")), 25000)
      );

      const result = await Promise.race([
        fetchTranscriptWithLanguageFallback(cleanId), 
        timeoutPromise
      ]) as { transcript: any[], lang: string };
      
      const { transcript, lang } = result;
      
      if (!transcript || transcript.length === 0) {
        throw new Error("Video altyazısı bulunamadı.");
      }

      // Cleanup text
      let fullText = transcript
        .map(t => t.text)
        .join(' ')
        .replace(/\[\w+\]/g, '') 
        .replace(/\(\w+\)/g, '') 
        .replace(/\s+/g, ' ')
        .trim();
      
      const apiKey = process.env.GEMINI_API_KEY || "AIzaSyCYTiml8rVniSBmPnAt48WbSS_HUNvAku4"; // fallback for internal use if env fails

      // LOGIC: If not Turkish, translate it via Gemini
      if (lang !== 'tr' && fullText.length > 50) {
        console.log(`[TRANSCRIPT] Non-Turkish transcript (${lang}) detected. Translating...`);
        try {
          const ai = new GoogleGenAI({ apiKey });
          
          const prompt = `Aşağıdaki YouTube videosu altyazılarını (transcript) en doğal, akıcı ve profesyonel şekilde TÜRKÇE diline çevir. 
          Sadece çeviriyi döndür. Metindeki özel terimleri, tonu ve bağlamı koru.
          
          Metin şudur:
          
          ${fullText.substring(0, 8000)}
          `;

          const translateResult = await ai.models.generateContent({
            model: "gemini-3-flash-preview",
            contents: [{ parts: [{ text: prompt }] }]
          });
          
          const translatedText = (translateResult as any).text || translateResult.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (translatedText && translatedText.length > 20) {
            fullText = translatedText;
            console.log(`[TRANSCRIPT] Translation success!`);
          }
        } catch (transErr: any) {
          console.error(`[TRANSCRIPT] Translation failed, returning original:`, transErr.message);
          // Fallback to original if translation fails
        }
      }

      console.log(`[TRANSCRIPT] Success: ${fullText.substring(0, 50)}...`);
      res.json({ transcript: fullText, sourceLang: lang });
    } catch (error: any) {
      console.error("[TRANSCRIPT] Error:", error.message);
      
      let message = "Altyazı alınamadı";
      const errLower = error.message?.toLowerCase() || "";
      
      if (errLower.includes("only allowed to fetch")) message = "YouTube erişim engeli (Bölgesel kısıtlama)";
      else if (errLower.includes("disabled")) message = "Bu videonun altyazıları kapalı.";
      else if (errLower.includes("timed out")) message = "YouTube yanıt vermedi (Zaman aşımı).";
      else if (errLower.includes("could not find")) message = "Videonun altyazısı bulunamadı.";
      
      res.status(500).json({ 
        error: message, 
        details: error.message,
        suggestion: "Videonun YouTube'da altyazıları olduğunu (CC simgesi) kontrol edin veya farklı bir video deneyin."
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[SERVER] Started successfully`);
    console.log(`[SERVER] Mode: ${process.env.NODE_ENV || 'development'}`);
    console.log(`[SERVER] Port: ${PORT}`);
    console.log(`[SERVER] URL: http://0.0.0.0:${PORT}`);
  });
}

startServer();
