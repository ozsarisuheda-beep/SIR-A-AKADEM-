import express from "express";
import path from "path";
import { YoutubeTranscript } from 'youtube-transcript';
import { GoogleGenAI, Modality, Type } from "@google/genai";
import dotenv from "dotenv";
import fs from "fs";
import https from "https";

dotenv.config();

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

async function scrapeYoutubeCaptions(id: string) {
  try {
    console.log(`[SCRAPER] Scraping watch page for ID: ${id}`);
    const res = await fetch(`https://www.youtube.com/watch?v=${id}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36",
        "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7"
      }
    });
    if (!res.ok) {
      throw new Error(`Scraper request failed status=${res.status}`);
    }
    const html = await res.text();
    
    const playerResponseMatch = html.match(/ytInitialPlayerResponse\s*=\s*({[\s\S]*?});/);
    let captionTracks: any[] = [];
    
    if (playerResponseMatch) {
      try {
        const parsed = JSON.parse(playerResponseMatch[1]);
        captionTracks = parsed?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      } catch (e) {
        console.error("[SCRAPER] JSON.parse of player response failed, trying regex fallback");
      }
    }
    
    if (captionTracks.length === 0) {
      const match = html.match(/"captionTracks":\s*(\[.*?\])/);
      if (match) {
        try {
          captionTracks = JSON.parse(match[1]);
        } catch (e) {
          console.error("[SCRAPER] Regex JSON.parse failed");
        }
      }
    }
    
    if (captionTracks.length === 0) {
      console.log("[SCRAPER] No captionTracks found in HTML.");
      return null;
    }
    
    console.log(`[SCRAPER] Found ${captionTracks.length} tracks:`, captionTracks.map(t => `${t.languageCode} (${t.kind || 'manual'})`));
    
    const findTrack = (langCode: string, isAutomatic = false) => {
      return captionTracks.find(t => 
        t.languageCode === langCode && 
        (isAutomatic ? t.kind === 'asr' : t.kind !== 'asr')
      );
    };
    
    let selectedTrack = findTrack('tr', false) || 
                        findTrack('tr', true) || 
                        findTrack('en', false) || 
                        findTrack('en', true) ||
                        captionTracks.find(t => t.languageCode === 'de') ||
                        captionTracks.find(t => t.languageCode === 'fr') ||
                        captionTracks.find(t => t.languageCode === 'es') ||
                        captionTracks[0];
                        
    if (!selectedTrack || !selectedTrack.baseUrl) {
      console.log("[SCRAPER] Selected track or baseUrl missing.");
      return null;
    }
    
    console.log(`[SCRAPER] Selected caption track: ${selectedTrack.languageCode} (${selectedTrack.kind || 'manual'})`);
    
    const capRes = await fetch(selectedTrack.baseUrl);
    if (!capRes.ok) throw new Error("Failed to fetch subtitle track Xml");
    
    const xmlText = await capRes.text();
    
    const tags = xmlText.match(/<text[^>]*>([\s\S]*?)<\/text>/gi);
    if (!tags || tags.length === 0) {
      console.log("[SCRAPER] Subtitle XML parsed but returned 0 text items.");
      return null;
    }
    
    const decodeHtmlEntities = (str: string) => {
      return str
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&#246;/g, 'ö')
        .replace(/&#220;/g, 'Ü')
        .replace(/&#252;/g, 'ü')
        .replace(/&#199;/g, 'Ç')
        .replace(/&#231;/g, 'ç')
        .replace(/&#286;/g, 'Ğ')
        .replace(/&#287;/g, 'ğ')
        .replace(/&#304;/g, 'İ')
        .replace(/&#305;/g, 'ı')
        .replace(/&#350;/g, 'Ş')
        .replace(/&#351;/g, 'ş');
    };
    
    const fullText = tags
      .map(tag => {
        const contentMatch = tag.match(/<text[^>]*>([\s\S]*?)<\/text>/i);
        return contentMatch ? decodeHtmlEntities(contentMatch[1]) : "";
      })
      .filter(t => t.trim().length > 0)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
      
    return {
      text: fullText,
      lang: selectedTrack.languageCode
    };
  } catch (err: any) {
    console.error("[SCRAPER] Scrape failed:", err.message);
    return null;
  }
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  const normalizeModelIdLocal = (mId: string): string => {
    const mid = (mId || "").toLowerCase();
    
    // Map fictional/branded model IDs directly to their genuine, actual SDK IDs
    if (mid.includes('gemini-3-flash-preview')) return 'gemini-3-flash-preview';
    if (mid.includes('gemini-3.1-pro-preview')) return 'gemini-3.1-pro-preview';
    if (mid.includes('gemini-3.1-flash-preview')) return 'gemini-3.1-flash-preview';
    if (mid.includes('gemini-3.1-flash-lite')) return 'gemini-3.1-flash-lite';
    
    if (mid.includes('gemini-3.8-flash') || mid.includes('3.8')) return 'gemini-3.8-flash';
    if (mid.includes('gemini-3.7-flash') || mid.includes('3.7')) return 'gemini-3.7-flash';
    if (mid.includes('gemini-3.6-flash') || mid.includes('3.6')) return 'gemini-3.6-flash';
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
  };

  const getOrDownloadFont = async (fileName: string, cdnUrls: string[]): Promise<Buffer> => {
    const fontsDir = path.join(process.cwd(), 'public', 'fonts');
    if (!fs.existsSync(fontsDir)) {
      try {
        fs.mkdirSync(fontsDir, { recursive: true });
      } catch (err) {
        console.warn("[FONTS] Error creating fonts folder:", err);
      }
    }
    const localPath = path.join(fontsDir, fileName);
    if (fs.existsSync(localPath)) {
      try {
        const stats = fs.statSync(localPath);
        if (stats.size > 5000) {
          return fs.readFileSync(localPath);
        }
      } catch (err) {
        console.warn(`[FONTS] Error reading local font file ${fileName}:`, err);
      }
    }

    for (const url of cdnUrls) {
      try {
        console.log(`[FONTS] Downloading ${fileName} from remote CDN: ${url}`);
        const fontRes = await fetch(url);
        if (fontRes.ok) {
          const arrayBuffer = await fontRes.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);
          if (buffer.length > 5000) {
            fs.writeFileSync(localPath, buffer);
            console.log(`[FONTS] Successfully cached ${fileName} locally to disk.`);
            return buffer;
          }
        }
      } catch (e: any) {
        console.warn(`[FONTS] Failed to fetch ${fileName} from ${url}:`, e.message);
      }
    }
    throw new Error(`Font ${fileName} could not be downloaded.`);
  };

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", env: process.env.NODE_ENV });
  });

  // Explicit PWA Manifest endpoints for WebAPK / Bubblewrap tooling & Browsers
  const sendManifest = (req: express.Request, res: express.Response) => {
    const manifestPath = path.join(process.cwd(), 'public', 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(manifestPath);
    }
    const webmanifestPath = path.join(process.cwd(), 'public', 'manifest.webmanifest');
    if (fs.existsSync(webmanifestPath)) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(webmanifestPath);
    }
    return res.status(404).json({ error: "Manifest not found" });
  };

  app.get("/manifest.json", sendManifest);
  app.get("/manifest.webmanifest", sendManifest);
  
  // Explicit PWA Icon Handlers to guarantee WebAPK icon fetch
  app.get("/pwa-144x144.png", (req, res) => {
    const iconPath = path.join(process.cwd(), 'public', 'pwa-144x144.png');
    if (fs.existsSync(iconPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(iconPath);
    }
    res.status(404).send("Icon not found");
  });

  app.get("/pwa-192x192.png", (req, res) => {
    const iconPath = path.join(process.cwd(), 'public', 'pwa-192x192.png');
    if (fs.existsSync(iconPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(iconPath);
    }
    res.status(404).send("Icon not found");
  });

  app.get("/pwa-maskable-192x192.png", (req, res) => {
    const iconPath = path.join(process.cwd(), 'public', 'pwa-maskable-192x192.png');
    if (fs.existsSync(iconPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(iconPath);
    }
    res.status(404).send("Icon not found");
  });

  app.get("/pwa-512x512.png", (req, res) => {
    const iconPath = path.join(process.cwd(), 'public', 'pwa-512x512.png');
    if (fs.existsSync(iconPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(iconPath);
    }
    res.status(404).send("Icon not found");
  });

  app.get("/pwa-maskable-512x512.png", (req, res) => {
    const iconPath = path.join(process.cwd(), 'public', 'pwa-maskable-512x512.png');
    if (fs.existsSync(iconPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(iconPath);
    }
    res.status(404).send("Icon not found");
  });

  app.get("/apple-touch-icon.png", (req, res) => {
    const iconPath = path.join(process.cwd(), 'public', 'apple-touch-icon.png');
    if (fs.existsSync(iconPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(iconPath);
    }
    res.status(404).send("Icon not found");
  });

  app.get("/icon.svg", (req, res) => {
    const iconPath = path.join(process.cwd(), 'public', 'icon.svg');
    if (fs.existsSync(iconPath)) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.sendFile(iconPath);
    }
    res.status(404).send("Icon not found");
  });

  app.get("/service-worker.js", (req, res) => {
    const swPath = path.join(process.cwd(), 'public', 'sw.js');
    if (fs.existsSync(swPath)) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.sendFile(swPath);
    }
    res.status(404).send("// sw not found");
  });
  app.get("/sw.js", (req, res) => {
    const swPath = path.join(process.cwd(), 'public', 'sw.js');
    if (fs.existsSync(swPath)) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.sendFile(swPath);
    }
    res.status(404).send("// sw not found");
  });

  // Fonts Proxy
  app.get("/api/fonts/roboto-regular", async (req, res) => {
    try {
      const urls = [
        "https://cdn.jsdelivr.net/npm/roboto-fontface@0.10.0/fonts/roboto/Roboto-Regular.ttf",
        "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/static/Roboto-Regular.ttf",
        "https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/static/Roboto-Regular.ttf",
        "https://fonts.gstatic.com/s/roboto/v32/KFOmCnqEu92Fr1Mu4mxKKTU1Kg.ttf"
      ];
      const buffer = await getOrDownloadFont("Roboto-Regular.ttf", urls);
      res.setHeader("Content-Type", "font/ttf");
      res.setHeader("Access-Control-Allow-Origin", "*");
      return res.send(buffer);
    } catch (err: any) {
      console.error("[FONTS] regular error:", err.message);
      res.status(500).send(err.message);
    }
  });

  app.get("/api/fonts/roboto-bold", async (req, res) => {
    try {
      const urls = [
        "https://cdn.jsdelivr.net/npm/roboto-fontface@0.10.0/fonts/roboto/Roboto-Bold.ttf",
        "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/static/Roboto-Bold.ttf",
        "https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/static/Roboto-Bold.ttf",
        "https://fonts.gstatic.com/s/roboto/v32/KFOlCnqEu92Fr1Mu4mxPjUtdCsNo.ttf"
      ];
      const buffer = await getOrDownloadFont("Roboto-Bold.ttf", urls);
      res.setHeader("Content-Type", "font/ttf");
      res.setHeader("Access-Control-Allow-Origin", "*");
      return res.send(buffer);
    } catch (err: any) {
      console.error("[FONTS] bold error:", err.message);
      res.status(500).send(err.message);
    }
  });

  app.get("/api/fonts/roboto-italic", async (req, res) => {
    try {
      const urls = [
        "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/static/Roboto-Italic.ttf",
        "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/static/Roboto-Italic.ttf",
        "https://fonts.gstatic.com/s/roboto/v32/KFOkCnqEu92Fr1Mu51xIIzc.ttf"
      ];
      const buffer = await getOrDownloadFont("Roboto-Italic.ttf", urls);
      res.setHeader("Content-Type", "font/ttf");
      res.setHeader("Access-Control-Allow-Origin", "*");
      return res.send(buffer);
    } catch (err: any) {
      console.error("[FONTS] italic error:", err.message);
      res.status(500).send(err.message);
    }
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

      // Fetch YouTube Video Metadata via Official data API key
      const ytApiKey = process.env.YOUTUBE_API_KEY;
      let videoMetadata: { title: string; description: string; tags: string[] } | null = null;
      
      if (ytApiKey) {
        try {
          console.log(`[TRANSCRIPT] Fetching YouTube metadata via API for: ${cleanId}`);
          const metaRes = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${cleanId}&key=${ytApiKey}`);
          if (metaRes.ok) {
            const metaData = await metaRes.json() as any;
            if (metaData && metaData.items && metaData.items.length > 0) {
              const snippet = metaData.items[0].snippet;
              videoMetadata = {
                title: snippet.title || "",
                description: snippet.description || "",
                tags: snippet.tags || []
              };
              console.log(`[TRANSCRIPT] Successfully fetched metadata: "${videoMetadata.title}"`);
            } else {
              console.log(`[TRANSCRIPT] YouTube API returned empty items list.`);
            }
          } else {
            console.log(`[TRANSCRIPT] YouTube API responded with error code: ${metaRes.status}`);
          }
        } catch (metaErr: any) {
          console.error(`[TRANSCRIPT] Failed to fetch YouTube metadata:`, metaErr.message);
        }
      }

      // PUBLIC WATCH PAGE METADATA SCRAPER FALLBACK
      if (!videoMetadata) {
        try {
          console.log(`[TRANSCRIPT] No API key or API call failed. Trying public watch page web scrap for: ${cleanId}...`);
          const scrapRes = await fetch(`https://www.youtube.com/watch?v=${cleanId}`, {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36",
              "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7"
            }
          });
          if (scrapRes.ok) {
            const html = await scrapRes.text();
            let title = "";
            const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i) || 
                               html.match(/<meta\s+name="title"\s+content="([\s\S]*?)"/i) || 
                               html.match(/<meta\s+property="og:title"\s+content="([\s\S]*?)"/i);
            if (titleMatch) {
              title = titleMatch[1].replace(/\s*-?\s*YouTube$/gi, "").trim();
            }
            
            let description = "";
            const descMatch = html.match(/<meta\s+name="description"\s+content="([\s\S]*?)"/i) || 
                              html.match(/<meta\s+property="og:description"\s+content="([\s\S]*?)"/i);
            if (descMatch) {
              description = descMatch[1].trim();
            }
            
            if (title) {
              const decodeHtmlEntities = (str: string) => {
                return str
                  .replace(/&amp;/g, "&")
                  .replace(/&lt;/g, "<")
                  .replace(/&gt;/g, ">")
                  .replace(/&quot;/g, '"')
                  .replace(/&#39;/g, "'");
              };
              videoMetadata = {
                title: decodeHtmlEntities(title),
                description: decodeHtmlEntities(description),
                tags: []
              };
              console.log(`[TRANSCRIPT] Web scrap metadata success: "${videoMetadata.title}"`);
            }
          }
        } catch (scrapErr: any) {
          console.error(`[TRANSCRIPT] Public scrape for metadata failed:`, scrapErr.message);
        }
      }
      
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

        // Try our native custom watch page scraper as final transcript attempt
        try {
          console.log(`[TRANSCRIPT] YoutubeTranscript library failed. Trying native scrape fallback...`);
          const scraped = await scrapeYoutubeCaptions(id);
          if (scraped && scraped.text && scraped.text.length > 50) {
            console.log(`[TRANSCRIPT] Native scrape fallback succeeded!`);
            return {
              transcript: [{ text: scraped.text }],
              lang: scraped.lang || "tr"
            };
          }
        } catch (scrapedErr: any) {
          console.error(`[TRANSCRIPT] Native scrape fallback failed:`, scrapedErr.message);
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

      let result: { transcript: any[], lang: string } | null = null;
      try {
        result = await Promise.race([
          fetchTranscriptWithLanguageFallback(cleanId), 
          timeoutPromise
        ]) as { transcript: any[], lang: string };
      } catch (transcriptError: any) {
        console.log(`[TRANSCRIPT] Subtitle extraction failed:`, transcriptError.message);
        
        // --- GOLDEN FALLBACK: Sadece metadata + yapay zeka ---
        if (videoMetadata) {
          console.log(`[TRANSCRIPT] Initiating Golden Fallback with metadata details...`);
          const apiKey = process.env.GEMINI_API_KEY;
          const ai = new GoogleGenAI({ apiKey });
          
          const prompt = `Aşağıdaki video altyazıları kapalı veya çekilemedi. Ancak öğretim amaçlı, bu video başlığı ve detaylı açıklaması doğrultusunda kapsamlı ve zengin bir Türkçe eğitim içeriği, konu özeti ve ders notu hazırlamanı istiyoruz. 
          
          Bu eğitim içeriği, KPSS / Akademik düzeyinde sorular üretilmesine uygun zengin bilgi ve öğretici detaylar (tarihler, kanun maddeleri, can alıcı kavramlar, neden-sonuç hükümleri vb.) barındırmalıdır.
          
          Lütfen en az 300-500 kelimelik oldukça detaylı ve derinlemesine bir Konu Anlatımı / Ders Notu hazırlayarak döndür. 
          Başına mutlaka şu bilgiyi içeren bir uyarı notu ekle: 
          "⚠️ Bu videonun altyazıları doğrudan çekilemediğinden, video başlığı ("${videoMetadata.title}") ve açıklamaları yapay zeka ile analiz edilerek kapsamlı bir ders içeriği ve konu özeti oluşturulmuştur."
          
          Video Bilgileri:
          BAŞLIK: ${videoMetadata.title}
          AÇIKLAMA: ${videoMetadata.description}
          ETİKETLER: ${(videoMetadata.tags || []).join(", ")}
          `;

          try {
            const geminiResult = await ai.models.generateContent({
              model: "gemini-3.5-flash",
              contents: [{ parts: [{ text: prompt }] }]
            });
            const generatedContent = (geminiResult as any).text || geminiResult.candidates?.[0]?.content?.parts?.[0]?.text || "";
            if (generatedContent && generatedContent.length > 50) {
              console.log(`[TRANSCRIPT] Fallback content generated successfully!`);
              return res.json({ transcript: generatedContent, sourceLang: "tr", isFallback: true });
            }
          } catch (geminiError: any) {
            console.error(`[TRANSCRIPT] Failed to generate fallback content via Gemini:`, geminiError.message);
          }
        }
        
        // If fallback also failed or not possible, propagate original error
        throw transcriptError;
      }
      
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
      
      const apiKey = process.env.GEMINI_API_KEY; // fallback for internal use if env fails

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
            model: "gemini-3.5-flash",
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

      // Format text with metadata at top if available
      if (videoMetadata) {
        fullText = `### 🎥 Video Bilgileri
- **Başlık:** ${videoMetadata.title}
- **Açıklama:** ${videoMetadata.description.substring(0, 800)}${videoMetadata.description.length > 800 ? '...' : ''}

---

### 📝 Video Altyazı ve Çeviri İçeriği
${fullText}`;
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

  // Performance metrics and dynamic cooldown tracking for Gemini models
  const apiModelPerformanceStats: Record<string, { successes: number; failures: number; lastFailureTime: number; hardQuotaUntil?: number; highDemandUntil?: number }> = {};

  // Mathematical Bayesian success probability calculator with Laplace smoothing & Exponential weight-decay cooldown
  const calculateModelSuccessProbability = (modelId: string): number => {
    const mid = (modelId || "").toLowerCase();
    const stats = apiModelPerformanceStats[modelId] || { successes: 5, failures: 0, lastFailureTime: 0 };

    // If model is currently in hard quota or high demand spike suppression window, return minimum probability
    if ((stats.hardQuotaUntil && Date.now() < stats.hardQuotaUntil) ||
        (stats.highDemandUntil && Date.now() < stats.highDemandUntil)) {
      return 0.01;
    }
    
    // Choose base weights based on realistic tier limit tolerances and platform resilience
    let baseWeight = 0.95;
    if (mid.includes('3.8-flash')) baseWeight = 0.99; // Latest, robust production Flash endpoint
    else if (mid.includes('3.5-flash')) baseWeight = 0.97;
    else if (mid.includes('3-flash-preview')) baseWeight = 0.96; // Official core default
    else if (mid.includes('lite')) baseWeight = 0.96; // Lite models
    else if (mid.includes('2.5-flash')) baseWeight = 0.95;
    else if (mid.includes('3.7-flash') || mid.includes('3.6-flash')) baseWeight = 0.88; // Lower base weight so 3.8 and 3-flash-preview take priority over preview spikes
    else if (mid.includes('pro')) baseWeight = 0.85; // Pro models have tighter rate limits
    
    // Bayesian Laplace Smoothing: P(Success) = (Successes + Alpha) / (Successes + Failures + Beta)
    const alpha = 1.0;
    const beta = 2.0;
    const rawProbability = (stats.successes + alpha) / (stats.successes + stats.failures + beta);

    // Cooldown weight-decay penalty (recovers dynamically as time progresses since last error)
    let cooldownPenalty = 1.0;
    if (stats.lastFailureTime > 0) {
      const elapsed = Date.now() - stats.lastFailureTime;
      const decayHalfLife = 120000; // 2 minutes half life
      cooldownPenalty = 1.0 - Math.exp(-elapsed / decayHalfLife);
      if (cooldownPenalty < 0.05) cooldownPenalty = 0.05; // probability bound floor
    }

    const finalProb = rawProbability * baseWeight * cooldownPenalty;
    return Math.min(Math.max(finalProb, 0.01), 0.99); // bound-clamp probability to [1%, 99%]
  };

  // Secure API Proxy for Sırça AI chat queries. Safeguards API keys and resolves A54/offline missing key issues.
  app.post("/api/sirca-chat", async (req, res) => {
    const { question, history, modelId, images } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error("[SERVER_CHAT] GEMINI_API_KEY is missing on server system variables.");
      res.status(500).json({ error: "API_KEY_MISSING", details: "Sırça Sunucusunda API Anahtarı bulunamadı." });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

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

      const limitedHistory = (history || []).slice(-10);
      const contents = limitedHistory.map((h: any, idx: number) => {
        const parts: any[] = [{ text: h.text }];
        if (idx === limitedHistory.length - 1 && h.role === 'user' && images && images.length > 0) {
          images.forEach((img: string) => {
            const mimeType = img.match(/data:([^;]+);/)?.[1] || "image/jpeg";
            parts.push({
              inlineData: { data: img.split(',')[1] || img, mimeType }
            });
          });
        }
        return { role: h.role === 'user' ? 'user' : 'model', parts };
      });

      // Assemble all potential Gemini candidate models for robust failover
      const availableModels = [
        'gemini-3-flash-preview',
        'gemini-3.8-flash',
        'gemini-3.5-flash',
        'gemini-3.1-flash-preview',
        'gemini-3.1-flash-lite',
        'gemini-3.1-pro-preview',
        'gemini-3.7-flash',
        'gemini-3.6-flash',
        'gemini-2.5-flash',
        'gemini-2.5-pro',
        'gemini-3.1-flash-image'
      ];

      const activeReqModel = modelId || 'gemini-3-flash-preview';
      const reqProb = calculateModelSuccessProbability(activeReqModel);
      let fallbackChain: string[];

      if (reqProb >= 0.35) {
        // Requested model is healthy or hasn't recently failed with quota exhaustion
        const otherModels = availableModels.filter(m => m.toLowerCase() !== activeReqModel.toLowerCase());
        otherModels.sort((a, b) => calculateModelSuccessProbability(b) - calculateModelSuccessProbability(a));
        fallbackChain = [activeReqModel, ...otherModels];
      } else {
        // Requested model recently failed with 429/quota exhaustion and is cooling down.
        // Sort all models dynamically so working models are tried first without incurring 429 delays.
        const allCandidates = Array.from(new Set([activeReqModel, ...availableModels]));
        allCandidates.sort((a, b) => calculateModelSuccessProbability(b) - calculateModelSuccessProbability(a));
        fallbackChain = allCandidates;
      }
      console.log(`[SERVER_CHAT] Active mathematical fallback scheduler chain generated:`, fallbackChain);

      let activeStreamSource: any = null;
      let firstChunkText = "";
      let successfulModel = "";
      let accumulatedErrors: string[] = [];
      const triedNormalizedModels = new Set<string>();

      for (const candidate of fallbackChain) {
        const realModelId = normalizeModelIdLocal(candidate);
        
        // Mathematical redundancy bypass: if we've already tried this concrete API endpoint, don't execute it again under a different name!
        if (triedNormalizedModels.has(realModelId)) {
          console.log(`[SERVER_CHAT] Mathematical redundancy bypass: Skipping duplicate candidate "${candidate}" since its normalized model "${realModelId}" was already attempted in this request chain.`);
          continue;
        }
        triedNormalizedModels.add(realModelId);

        let attemptSuccess = false;
        const maxRetriesPerModel = 1; // 1 retry before falling back to next working model quickly

        for (let attempt = 0; attempt <= maxRetriesPerModel; attempt++) {
          try {
            console.log(`[SERVER_CHAT] Attempting model: "${candidate}" (Normalized: "${realModelId}"), attempt ${attempt + 1}/${maxRetriesPerModel + 1}`);
            
            const result = await ai.models.generateContentStream({
              model: realModelId,
              contents: contents as any,
              config: {
                systemInstruction: systemInstruction || undefined,
                temperature: 0.7,
                topP: 0.95
              }
            });

            const stream = (result as any).stream || result;
            const asyncIterator = stream[Symbol.asyncIterator]();
            const firstIteration = await asyncIterator.next();

            if (!firstIteration.done) {
              const firstChunk = firstIteration.value;
              firstChunkText = firstChunk.text || firstChunk.candidates?.[0]?.content?.parts?.[0]?.text || "";
              activeStreamSource = asyncIterator;
              successfulModel = candidate;

              // Increment successful performance tracking score
              if (!apiModelPerformanceStats[candidate]) {
                apiModelPerformanceStats[candidate] = { successes: 5, failures: 0, lastFailureTime: 0 };
              }
              apiModelPerformanceStats[candidate].successes++;
              
              console.log(`[SERVER_CHAT] Generation streaming successfully initialized using: "${candidate}"`);
              attemptSuccess = true;
              break; // Succeeded! Break loop of attempts.
            } else {
              throw new Error("Boş akış yanıtı döndü.");
            }
          } catch (err: any) {
            const errMsg = (err.message || "").toLowerCase();

            const isHighDemand = (
              errMsg.includes("503") ||
              errMsg.includes("high demand") ||
              errMsg.includes("unavailable") ||
              errMsg.includes("spikes in demand") ||
              errMsg.includes("overloaded") ||
              errMsg.includes("temporarily")
            );

            if (isHighDemand) {
              console.warn(`[SERVER_CHAT] Model "${candidate}" is experiencing high demand / 503. Switching immediately to next fallback candidate...`);
            } else {
              console.warn(`[SERVER_CHAT] Model "${candidate}" attempt ${attempt + 1} failed with error: "${err.message}"`);
            }

            const isHardQuota = (
              errMsg.includes("free_tier_requests") ||
              errMsg.includes("limit: 20") ||
              errMsg.includes("limit: 0") ||
              (errMsg.includes("quota") && (
                errMsg.includes("per day") || 
                errMsg.includes("perday") || 
                errMsg.includes("daily") || 
                errMsg.includes("perprojectpermodel")
              ))
            );

            const isTransient = (
              errMsg.includes("429") ||
              errMsg.includes("resource_exhausted") ||
              errMsg.includes("quota") ||
              errMsg.includes("rate limit") ||
              errMsg.includes("too many requests") ||
              errMsg.includes("limit")
            );

            const isPermanent = (
              errMsg.includes("api key not valid") ||
              errMsg.includes("api_key_invalid") ||
              errMsg.includes("403") ||
              errMsg.includes("forbidden") ||
              errMsg.includes("unauthorized") ||
              errMsg.includes("model not found") ||
              errMsg.includes("404") ||
              isHardQuota ||
              isHighDemand
            );

            // Register immediate performance failure for our model probability calculator
            if (!apiModelPerformanceStats[candidate]) {
              apiModelPerformanceStats[candidate] = { successes: 5, failures: 0, lastFailureTime: 0 };
            }
            apiModelPerformanceStats[candidate].failures += (isHardQuota || isHighDemand) ? 5 : 1;
            apiModelPerformanceStats[candidate].lastFailureTime = Date.now();
            if (isHardQuota) {
              apiModelPerformanceStats[candidate].hardQuotaUntil = Date.now() + 15 * 60 * 1000;
            }
            if (isHighDemand) {
              apiModelPerformanceStats[candidate].highDemandUntil = Date.now() + 10 * 60 * 1000;
            }

            if (isHighDemand) {
              accumulatedErrors.push(`${candidate}: High demand / 503`);
              break; // Do not waste time retrying 503 high demand; jump immediately to next candidate!
            }

            if (isTransient && attempt < maxRetriesPerModel && !isPermanent) {
              // Decorrelated jitter sleep (e.g. 1s to 2s)
              const sleepTime = 1000 + Math.random() * 1000;
              console.warn(`[SERVER_CHAT] Transient quota exception on "${candidate}". Backing off mathematically for ${sleepTime.toFixed(0)}ms before trying model again...`);
              await new Promise(resolve => setTimeout(resolve, sleepTime));
            } else {
              // Non-retryable error, or retries exhausted. Go to next candidate model in fallback chain.
              accumulatedErrors.push(`${candidate} (Attempt ${attempt + 1}): ${err.message}`);
              break;
            }
          }
        }

        if (attemptSuccess) {
          break; // Fully succeeded with this candidate, break fallback chain.
        }
      }

      if (!activeStreamSource) {
        console.error("[SERVER_CHAT] All model candidate attempts failed in scheduler chain.");
        throw new Error(`Sırça AI Kota limitleri aşıldı ve tüm yedek modeller denendi. Detaylı hatalar: ${accumulatedErrors.join(" | ")}`);
      }

      // Stream successfully established! Send headers alongside our active successful model ID
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Transfer-Encoding', 'chunked');
      res.setHeader('x-selected-model', successfulModel);

      // Write out pre-cached first chunk immediately
      if (firstChunkText) {
        res.write(firstChunkText);
      }

      // Stream remainder chunked data
      while (true) {
        const { done, value } = await activeStreamSource.next();
        if (done) break;
        const chunkText = value.text || value.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (chunkText) {
          res.write(chunkText);
        }
      }
      res.end();
    } catch (err: any) {
      console.error("[SERVER_CHAT] Full fallback-chain failed:", err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: "Sohbet sunucusunda kalıcı bir hata oluştu.", details: err.message });
      } else {
        res.write(`\n\n[Kritik Hata: ${err.message}]`);
        res.end();
      }
    }
  });

  // Secure general Gemini API call proxy for client requests (keeps API key secure server-side)
  app.post("/api/gemini/call", async (req, res) => {
    const { contents, systemInstruction, modelId, generationConfig } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error("[SERVER_GEMINI_CALL] GEMINI_API_KEY is missing on server system variables.");
      res.status(500).json({ error: "API_KEY_MISSING", details: "Sırça Sunucusunda API Anahtarı bulunamadı." });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const requestedModel = modelId || "gemini-3-flash-preview";
      const availableModels = [
        'gemini-3-flash-preview',
        'gemini-3.1-pro-preview',
        'gemini-3.1-flash-preview',
        'gemini-3.1-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.5-pro',
        'gemini-3.5-flash',
        'gemini-3.8-flash'
      ];

      const isLockedHardQuota = (apiModelPerformanceStats[requestedModel]?.hardQuotaUntil || 0) > Date.now();
      let fallbackChain: string[];

      if (!isLockedHardQuota) {
        // Requested model is not locked in hard quota: always try requested model first!
        const otherModels = availableModels.filter(m => m.toLowerCase() !== requestedModel.toLowerCase());
        otherModels.sort((a, b) => calculateModelSuccessProbability(b) - calculateModelSuccessProbability(a));
        fallbackChain = [requestedModel, ...otherModels];
      } else {
        // Requested model is currently locked in hard quota cooldown.
        const otherModels = availableModels.filter(m => m.toLowerCase() !== requestedModel.toLowerCase());
        otherModels.sort((a, b) => calculateModelSuccessProbability(b) - calculateModelSuccessProbability(a));
        fallbackChain = [...otherModels, requestedModel];
      }
      console.log(`[SERVER_GEMINI_CALL] Active Bayesian fallback chain generated:`, fallbackChain);

      let successText = "";
      let lastError: any = null;
      let attemptSuccess = false;
      let successfulModel = "";
      const triedNormalizedModels = new Set<string>();

      for (const candidate of fallbackChain) {
        const realModelId = normalizeModelIdLocal(candidate);

        // Mathematical redundancy bypass: if we've already tried this concrete API endpoint, don't execute it again under a different name!
        if (triedNormalizedModels.has(realModelId)) {
          console.log(`[SERVER_GEMINI_CALL] Mathematical redundancy bypass: Skipping duplicate candidate "${candidate}" since its normalized model "${realModelId}" was already attempted in this request chain.`);
          continue;
        }
        triedNormalizedModels.add(realModelId);

        console.log(`[SERVER_GEMINI_CALL] Trying model candidate: "${candidate}" (Normalized: "${realModelId}")`);
        
        let modelAttemptSuccess = false;
        const maxRetries = 1; // 1 quick retry for transient errors, switch to fallback quickly
        const candidateTimeoutMs = 45000; // 45s strict timeout per candidate attempt to prevent 504 Gateway Timeouts

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            const callPromise = ai.models.generateContent({
              model: realModelId,
              contents: contents,
              config: {
                systemInstruction: systemInstruction || undefined,
                temperature: 0.7,
                topP: 0.95,
                ...generationConfig
              }
            });

            const timeoutPromise = new Promise((_, reject) => {
              setTimeout(() => reject(new Error(`Model "${realModelId}" zaman aşımına uğradı (${candidateTimeoutMs / 1000}s)`)), candidateTimeoutMs);
            });

            const response = await Promise.race([callPromise, timeoutPromise]) as any;

            successText = (response as any).text || response.candidates?.[0]?.content?.parts?.[0]?.text || "";
            attemptSuccess = true;
            modelAttemptSuccess = true;
            successfulModel = candidate;

            // Increment successful performance tracking score
            if (!apiModelPerformanceStats[candidate]) {
              apiModelPerformanceStats[candidate] = { successes: 5, failures: 0, lastFailureTime: 0 };
            }
            apiModelPerformanceStats[candidate].successes++;

            console.log(`[SERVER_GEMINI_CALL] Generation successfully completed using: "${candidate}" (Normalized: "${realModelId}")`);
            break; // Succeeded with this model, break the attempt loop!
          } catch (err: any) {
            lastError = err;
            const errMsg = (err.message || "").toLowerCase();

            const isTimeout = (
              errMsg.includes("zaman aşımı") ||
              errMsg.includes("timed out") ||
              errMsg.includes("timeout") ||
              errMsg.includes("abort")
            );

            const isHighDemand = (
              isTimeout ||
              errMsg.includes("503") ||
              errMsg.includes("high demand") ||
              errMsg.includes("unavailable") ||
              errMsg.includes("spikes in demand") ||
              errMsg.includes("overloaded") ||
              errMsg.includes("temporarily")
            );

            if (isTimeout) {
              console.warn(`[SERVER_GEMINI_CALL] Model "${realModelId}" 45s içinde yanıt vermedi (zaman aşımı). Diğer modele hızla geçiliyor...`);
            } else if (isHighDemand) {
              console.warn(`[SERVER_GEMINI_CALL] Model "${realModelId}" is experiencing 503 high demand. Switching immediately to next fallback candidate...`);
            } else {
              console.warn(`[SERVER_GEMINI_CALL] Model "${realModelId}" attempt ${attempt + 1} failed: "${err.message}"`);
            }

            const isHardQuota = (
              errMsg.includes("free_tier_requests") ||
              errMsg.includes("limit: 20") ||
              errMsg.includes("limit: 0") ||
              (errMsg.includes("quota") && (
                errMsg.includes("per day") || 
                errMsg.includes("perday") || 
                errMsg.includes("daily") || 
                errMsg.includes("perprojectpermodel")
              ))
            );

            // Register immediate performance failure for our model probability calculator
            if (!apiModelPerformanceStats[candidate]) {
              apiModelPerformanceStats[candidate] = { successes: 5, failures: 0, lastFailureTime: 0 };
            }
            apiModelPerformanceStats[candidate].failures += (isHardQuota || isHighDemand) ? 5 : 1;
            apiModelPerformanceStats[candidate].lastFailureTime = Date.now();
            if (isHardQuota) {
              apiModelPerformanceStats[candidate].hardQuotaUntil = Date.now() + 15 * 60 * 1000;
            }
            if (isHighDemand) {
              apiModelPerformanceStats[candidate].highDemandUntil = Date.now() + 10 * 60 * 1000;
            }

            if (isHighDemand) {
              break; // Proceed immediately to next candidate in fallback chain!
            }

            const isTransient = (
              errMsg.includes("429") ||
              errMsg.includes("resource_exhausted") ||
              errMsg.includes("quota") ||
              errMsg.includes("rate limit") ||
              errMsg.includes("too many requests") ||
              errMsg.includes("limit")
            );

            const isPermanent = (
              errMsg.includes("api key not valid") ||
              errMsg.includes("api_key_invalid") ||
              errMsg.includes("403") ||
              errMsg.includes("forbidden") ||
              errMsg.includes("unauthorized") ||
              errMsg.includes("model not found") ||
              errMsg.includes("404") ||
              isHardQuota ||
              isHighDemand
            );

            if (isTransient && attempt < maxRetries && !isPermanent) {
              const minSleep = 1000;
              const prevSleep = attempt === 0 ? 1000 : Math.pow(2, attempt) * 1000;
              let backoffDelay = Math.min(8000, minSleep + Math.random() * (prevSleep * 2 - minSleep));
              
              const waitMatch = errMsg.match(/retry in\s+([0-9.]+)\s*s/i);
              if (waitMatch && waitMatch[1]) {
                backoffDelay = Math.min(5000, Math.ceil(parseFloat(waitMatch[1])) * 1000 + 500);
              }
              
              console.warn(`[SERVER_GEMINI_CALL] Transient limit encountered on "${realModelId}". Sleeping for ${backoffDelay.toFixed(0)}ms before retrying (Attempt ${attempt + 1}/${maxRetries})...`);
              await new Promise(resolve => setTimeout(resolve, backoffDelay));
            } else {
              break; // Go to next model in the fallback chain or fail
            }
          }
        }

        if (modelAttemptSuccess) {
          break; // Fully succeeded, break fallbackChain!
        }
      }

      if (attemptSuccess) {
        res.json({ text: successText });
      } else {
        throw lastError || new Error("Maksimum deneme sınırına ulaşıldı.");
      }
    } catch (err: any) {
      console.error("[SERVER_GEMINI_CALL] All retry attempts failed for proxy. Final error:", err);
      res.status(500).json({ error: err.message || "Bilinmeyen bir hata oluştu." });
    }
  });

  // API Route for Text-to-Speech (TTS) using Gemini 3.1 Flash (Audio Modality)
  app.post("/api/speech", async (req, res) => {
    const { text, voice } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Text is required" });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const ai = new GoogleGenAI({ apiKey });
    
    const requestedVoice = voice || "Kore";
    // Setup a robust list of fallback voices (female & male options)
    const voicesToTry = [requestedVoice, "Aoide", "Puck", "Charon", "Fenrir"];
    const uniqueVoices = Array.from(new Set(voicesToTry));

    let lastError: any = null;
    let base64Audio: string | undefined = undefined;
    let successfulVoice: string = requestedVoice;

    for (const currentVoice of uniqueVoices) {
      try {
        console.log(`[SPEECH] Attempting speech synthesis with voice: "${currentVoice}" for text: "${text.substring(0, 40)}..."`);
        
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

        base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio) {
          successfulVoice = currentVoice;
          console.log(`[SPEECH] Success with voice "${currentVoice}"`);
          break;
        } else {
          throw new Error(`Google Gemini API did not return inline audio data for voice: ${currentVoice}`);
        }
      } catch (err: any) {
        console.warn(`[SPEECH] Failed to synthesize with voice "${currentVoice}":`, err.message || err);
        lastError = err;
      }
    }

    if (base64Audio) {
      res.json({ audio: base64Audio, voice: successfulVoice });
    } else {
      console.error("[SPEECH] TTS Generation Error (All fallback voices failed):", lastError?.message || lastError);
      res.status(500).json({ 
        error: "Yapay zeka ses sentezleme başarısız oldu.", 
        details: lastError?.message || String(lastError) 
      });
    }
  });

  // Dynamic academic fallback SVG generator to guarantee stunning legibility and zero-failure SLA
  const generateElegantFallbackSVG = (
    promptStr: string,
    aspectRatioStr?: string,
    slideTitle?: string,
    slideBlocks?: any[],
    slideTip?: string
  ): string => {
    const escapeXML = (str: string): string => {
      return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
    };

    // 1. Parse or Retrieve Title
    let titleText = slideTitle || "AKADEMİK ANALİZ REHBERİ";
    if (!slideTitle) {
      const titleMatch = promptStr.match(/Konu:\s*["']?([^"\n\r]+)["']?/i) || promptStr.match(/SLAYT BAŞLIĞI:\s*["']?([^"\n\r]+)["']?/i);
      if (titleMatch) {
        titleText = titleMatch[1].trim();
      } else {
        const firstLine = promptStr.split("\n")[0].trim();
        if (firstLine && firstLine.length > 5) {
          titleText = firstLine.replace(/["']/g, "").replace(/^Konu:\s*/i, "").replace(/^Ders Konusu:\s*/i, "");
        }
      }
    }
    if (titleText.length > 65) {
      titleText = titleText.substring(0, 62) + "...";
    }

    // 2. Parse or Retrieve Blocks
    let blocks = slideBlocks || [];
    if (blocks.length === 0) {
      const bulletLines = promptStr.split("\n");
      const parsedBullets: string[] = [];
      for (const line of bulletLines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("-") || trimmed.startsWith("*") || /^\d+[\).]\s*/.test(trimmed)) {
          const content = trimmed.replace(/^[-*\d.)\s]+/, "").trim();
          if (content && content.length > 2 && !content.toUpperCase().includes("TALİMAT")) {
            parsedBullets.push(content);
          }
        }
      }
      if (parsedBullets.length > 0) {
        const mid = Math.ceil(parsedBullets.length / 2);
        blocks = [
          { heading: "TEORİK VE TARİHİ ALTYAPI", bullets: parsedBullets.slice(0, mid) },
          { heading: "OLAYLAR VE DEĞERLENDİRME", bullets: parsedBullets.slice(mid) }
        ];
      } else {
        blocks = [
          { heading: "KRİTİK GELİŞMELER", bullets: ["Dönemin sosyo-politik dengelerinin detaylı ve kapsamlı analizi.", "Tarih müfredatında yer alan can alıcı saptamalar."] },
          { heading: "NİHAİ SONUÇ VE ETKİLER", bullets: ["Gelecek nesillere aktarılan önemli dersler ve çıkarımlar.", "Soru potansiyeli yüksek kritik öncüllü detaylar."] }
        ];
      }
    }

    // Default dimensions for standard historical cards
    let width = 800;
    let height = 600;

    // Word wrapping SVG column helper
    const renderTextColumn = (
      heading: string,
      bullets: string[],
      x: number,
      startY: number,
      colWidth: number,
      textColor = "#1e293b",
      headerColor = "#78350f"
    ): string => {
      let currentY = startY;
      let svgHtml = "";
      
      // Render heading in serif
      svgHtml += `
        <text x="${x}" y="${currentY}" fill="${headerColor}" font-family="Georgia, Cambria, serif" font-size="11" font-weight="900" letter-spacing="0.5">${escapeXML(heading.toUpperCase())}</text>
        <line x1="${x}" y1="${currentY + 5}" x2="${x + colWidth - 10}" y2="${currentY + 5}" stroke="${headerColor}" stroke-opacity="0.35" stroke-width="1.2" />
      `;
      currentY += 22;

      // Wrap bullets
      bullets.forEach((bullet) => {
        const cleanBullet = bullet.replace(/<[^>]*>/g, "").replace(/[*_#`]/g, "").trim();
        const bulletPrefix = "• ";
        const phrase = bulletPrefix + cleanBullet;
        const words = phrase.split(/\s+/);
        
        let line = "";
        const maxLineChars = Math.floor(colWidth / 5.6);
        const linesForThisBullet: string[] = [];
        
        words.forEach((word) => {
          if ((line + " " + word).trim().length <= maxLineChars) {
            line = (line + " " + word).trim();
          } else {
            if (line) linesForThisBullet.push(line);
            line = "  " + word;
          }
        });
        if (line) linesForThisBullet.push(line);

        linesForThisBullet.slice(0, 4).forEach((bulletLine, lIdx) => {
          svgHtml += `
            <text x="${x}" y="${currentY}" fill="${textColor}" font-family="system-ui, -apple-system, sans-serif" font-size="8.5" font-weight="${lIdx === 0 ? "600" : "400"}" opacity="0.95">${escapeXML(bulletLine)}</text>
          `;
          currentY += 12;
        });
        currentY += 4;
      });

      return svgHtml;
    };

    // 3. Theme dynamic graphics based on Title keywords
    const titleLower = titleText.toLowerCase();
    let graphicSvg = "";

    if (titleLower.includes("savaş") || titleLower.includes("balkan") || titleLower.includes("harita") || titleLower.includes("dünya") || titleLower.includes("cephe") || titleLower.includes("antlaşma")) {
      // Dynamic Map Style Artwork Component
      graphicSvg = `
        <!-- Retro Tactical Map Component -->
        <g transform="translate(285, 175)">
          <rect x="0" y="0" width="230" height="260" rx="8" fill="#fcf6e7" stroke="#8c775a" stroke-width="1.2" />
          
          <!-- Map grids -->
          <path d="M 0 50 L 230 50 M 0 100 L 230 100 M 0 150 L 230 150 M 0 200 L 230 200 M 0 250 L 230 250" fill="none" stroke="#e6dbca" stroke-width="0.5" />
          <path d="M 40 0 L 40 260 M 80 0 L 80 260 M 120 0 L 120 260 M 160 0 L 160 260 M 200 0 L 200 260" fill="none" stroke="#e6dbca" stroke-width="0.5" />
          
          <!-- Coastline Hatchings -->
          <path d="M 20 60 Q 40 45 80 50 T 110 90 T 140 100 T 180 130 T 210 170" fill="none" stroke="#9a7f5a" stroke-width="2.2" />
          <path d="M 10 55 L 14 50 M 30 50 L 33 45 M 50 48 L 52 42 T 130 103" stroke="#e2d6c3" stroke-width="0.7"/>
          <path d="M 30 140 C 60 130, 90 150, 120 120 C 150 100, 180 110, 210 90" fill="none" stroke="#5c4530" stroke-width="1" stroke-dasharray="3,3" />

          <!-- Continent Labels -->
          <circle cx="80" cy="40" r="14" fill="#deb887" stroke="#704214" stroke-width="0.8" opacity="0.6"/>
          <text x="80" y="43" text-anchor="middle" font-family="Georgia, serif" font-size="7" font-weight="bold" fill="#3f2715">ROMANYA</text>

          <circle cx="35" cy="110" r="14" fill="#deb887" stroke="#704214" stroke-width="0.8" opacity="0.6"/>
          <text x="35" y="113" text-anchor="middle" font-family="Georgia, serif" font-size="6.5" font-weight="bold" fill="#3f2715">SIRBİS.</text>

          <circle cx="65" cy="220" r="14" fill="#deb887" stroke="#704214" stroke-width="0.8" opacity="0.6"/>
          <text x="65" y="223" text-anchor="middle" font-family="Georgia, serif" font-size="6.5" font-weight="bold" fill="#3f2715">YUNAN.</text>

          <!-- Ottoman Sovereign Region -->
          <rect x="135" y="150" width="75" height="40" rx="4" fill="#eddcb7" stroke="#8a633a" stroke-dasharray="1.5" stroke-width="1.2" />
          <text x="172" y="165" text-anchor="middle" font-family="Georgia, serif" font-size="7.5" font-weight="bold" fill="#800000">OSMANLI</text>
          <text x="172" y="175" text-anchor="middle" font-family="Georgia, serif" font-size="5.5" font-weight="bold" fill="#800000">EDİRNE CEPZ.</text>

          <!-- Combat Explosive Marker -->
          <path d="M 125,125 L 128,118 L 135,123 L 131,130 L 137,135 L 129,136 L 125,142 L 122,136 L 114,135 L 120,130 L 116,123 Z" fill="#b91c1c" stroke="#5c0606" stroke-width="0.8" />
          <text x="125" y="112" text-anchor="middle" font-family="system-ui, sans-serif" font-size="5.5" font-weight="bold" fill="#991b1b">KIRKLARELİ</text>
          
          <!-- Movement Arrows -->
          <path d="M 90 60 Q 110 85 118 112" fill="none" stroke="#b91c1c" stroke-width="2" marker-end="url(#arrow)" />
          <path d="M 50 115 Q 85 125 115 127" fill="none" stroke="#b91c1c" stroke-width="2" marker-end="url(#arrow)" />
          <path d="M 75 200 Q 100 165 118 132" fill="none" stroke="#b91c1c" stroke-width="2" marker-end="url(#arrow)" />

          <!-- Antique Map Compass Rose -->
          <g transform="translate(195, 45)">
            <circle cx="0" cy="0" r="14" fill="none" stroke="#7a6348" stroke-width="0.8" />
            <line x1="0" y1="-18" x2="0" y2="18" stroke="#800000" stroke-width="1" />
            <line x1="-18" y1="0" x2="18" y2="0" stroke="#800000" stroke-width="1" />
            <polygon points="0,-18 -3,-4 0,-1 3,-4" fill="#800000" />
            <polygon points="0,18 -3,4 0,1 3,4" fill="#5c4c37" />
            <text x="0" y="-21" text-anchor="middle" font-family="Georgia, serif" font-size="6.5" font-weight="bold" fill="#3f2715">K</text>
          </g>

          <!-- Title badge -->
          <rect x="15" y="228" width="130" height="22" rx="3" fill="#f2ead5" stroke="#7d674b" stroke-width="0.8" />
          <text x="80" y="241" text-anchor="middle" font-family="Georgia, serif" font-size="6.5" font-weight="bold" fill="#4a361c">BALKAN VE KAFKAS ASKERİ HAREKATI</text>
        </g>
      `;
    } else if (titleLower.includes("baskın") || titleLower.includes("darbe") || titleLower.includes("babıali") || titleLower.includes("ittihat") || titleLower.includes("hükümet") || titleLower.includes("saray") || titleLower.includes("sadrazam") || titleLower.includes("paşa")) {
      // Sublime Porte Palace Gate Entrance
      graphicSvg = `
        <!-- Sublime Porte Palace Gate Facade -->
        <g transform="translate(285, 175)">
          <rect x="0" y="0" width="230" height="260" rx="8" fill="#fcf6e7" stroke="#b09875" stroke-width="1.2" />
          
          <g transform="translate(35, 75)">
            <!-- Gate Archways -->
            <path d="M 10 70 A 70 70 0 0 1 150 70" fill="none" stroke="#7a6750" stroke-width="3" />
            <path d="M 0 71 Q 80 40 160 71" fill="none" stroke="#6b5944" stroke-width="4" />
            
            <!-- Left Pillar -->
            <rect x="5" y="70" width="16" height="105" fill="#e0d5be" stroke="#6b5944" stroke-width="1.2" />
            <line x1="9" y1="75" x2="9" y2="170" stroke="#b6a88e" stroke-width="0.8" />
            <line x1="17" y1="75" x2="17" y2="170" stroke="#9d8f76" stroke-width="0.8" />
            <rect x="1" y="65" width="24" height="6" rx="1" fill="#7a6750" />
            <rect x="1" y="175" width="24" height="8" rx="1" fill="#7a6750" />

            <!-- Right Pillar -->
            <rect x="139" y="70" width="16" height="105" fill="#e0d5be" stroke="#6b5944" stroke-width="1.2" />
            <line x1="143" y1="75" x2="143" y2="170" stroke="#b6a88e" stroke-width="0.8" />
            <line x1="151" y1="75" x2="151" y2="170" stroke="#9d8f76" stroke-width="0.8" />
            <rect x="135" y="65" width="24" height="6" rx="1" fill="#7a6750" />
            <rect x="135" y="175" width="24" height="8" rx="1" fill="#7a6750" />

            <!-- Wooden Palace Doors -->
            <rect x="25" y="72" width="55" height="103" fill="#dfd6c0" stroke="#7a6750" stroke-width="1" />
            <rect x="80" y="72" width="55" height="103" fill="#e2d9c4" stroke="#7a6750" stroke-width="1" />
            <path d="M 29 80 A 10 10 0 0 1 49 80 M 34 80 L 34 165 M 44 80 L 44 165" fill="none" stroke="#7a6750" stroke-width="0.8" />
            <path d="M 111 80 A 10 10 0 0 1 131 80 M 116 80 L 116 165 M 126 80 L 126 165" fill="none" stroke="#7a6750" stroke-width="0.8" />
            
            <circle cx="74" cy="120" r="3.5" fill="#b45309" stroke="#7a6750" stroke-width="0.5" />
            <circle cx="86" cy="120" r="3.5" fill="#b45309" stroke="#7a6750" stroke-width="0.5" />

            <!-- BÂB-I ÂLÎ Banner -->
            <rect x="35" y="24" width="90" height="18" rx="3" fill="#f7f1df" stroke="#b45309" stroke-width="1" />
            <text x="80" y="36" text-anchor="middle" font-family="Georgia, serif" font-size="7.5" font-weight="900" fill="#7c2d12" letter-spacing="1">BÂB-I ÂLÎ KAPISI</text>
          </g>

          <!-- Crossed Weapons Medallion -->
          <g transform="translate(115, 100)">
            <line x1="-35" y1="25" x2="35" y2="-25" stroke="#334155" stroke-width="2" stroke-linecap="round" />
            <line x1="35" y1="25" x2="-35" y2="-25" stroke="#334155" stroke-width="2" stroke-linecap="round" />
            <circle cx="0" cy="0" r="16" fill="url(#brassGrad)" stroke="#b45309" stroke-width="1.5" />
            <path d="M -3 -4 A 5 5 0 1 0 4 3 A 6 6 0 1 1 -3 -4" fill="#ffffff" />
          </g>
          
          <text x="115" y="245" text-anchor="middle" font-family="Georgia, serif" font-size="7.5" font-weight="bold" fill="#4a3b2c">MAKRA: BASKIN VE SADRAZAM TEVKİFİ</text>
        </g>
      `;
    } else if (titleLower.includes("nedenler") || titleLower.includes("silahlanma") || titleLower.includes("sanayi") || titleLower.includes("blok") || titleLower.includes("sömürge") || titleLower.includes("suikast") || titleLower.includes("itilaf") || titleLower.includes("ittifak")) {
      // 3D Academic Plaques (WW1 theme)
      graphicSvg = `
        <!-- High-End 3D Plaques Graphic and Flame Motif -->
        <g transform="translate(285, 175)">
          <rect x="0" y="0" width="230" height="260" rx="8" fill="#fcf6e7" stroke="#bda17a" stroke-width="1.2" />
          
          <path d="M 40 100 L 95 100 L 150 120" fill="none" stroke="#7a5c3e" stroke-width="1.5" stroke-dasharray="3,3" />
          <path d="M 60 170 L 115 170 L 170 150" fill="none" stroke="#7a5c3e" stroke-width="1.5" stroke-dasharray="3,3" />

          <!-- Block 1: Industrialization -->
          <g transform="translate(15, 30)">
            <rect x="0" y="0" width="85" height="46" rx="5" fill="url(#brassGrad)" stroke="#7c2d12" stroke-width="1.2" />
            <text x="42.5" y="18" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6.5" font-weight="black" fill="#ffffff">SANAYİ</text>
            <text x="42.5" y="28" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6" font-weight="bold" fill="#eae0c8">İNKILABI</text>
            <circle cx="42.5" cy="-4" r="2" fill="#7c2d12" />
          </g>

          <!-- Block 2: Colonization -->
          <g transform="translate(120, 45)">
            <rect x="0" y="0" width="95" height="46" rx="5" fill="url(#brassGrad)" stroke="#7c2d12" stroke-width="1.2" />
            <text x="47.5" y="18" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6.5" font-weight="black" fill="#ffffff">SÖMÜRGECİLİK</text>
            <text x="47.5" y="28" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6" font-weight="bold" fill="#eae0c8">MÜCADELESİ</text>
            <circle cx="47.5" cy="-4" r="2" fill="#7c2d12" />
          </g>

          <!-- Block 3: Alliances -->
          <g transform="translate(15, 110)">
            <rect x="0" y="0" width="85" height="46" rx="5" fill="url(#brassGrad)" stroke="#7c2d12" stroke-width="1.2" />
            <text x="42.5" y="18" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6.5" font-weight="black" fill="#ffffff">BLOKLAŞMA</text>
            <text x="42.5" y="28" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6" font-weight="bold" fill="#eae0c8">KUTUPLAŞMASI</text>
            <circle cx="42.5" cy="-4" r="2" fill="#7c2d12" />
          </g>

          <!-- Block 4: Weapon race -->
          <g transform="translate(120, 125)">
            <rect x="0" y="0" width="95" height="46" rx="5" fill="url(#brassGrad)" stroke="#7c2d12" stroke-width="1.2" />
            <text x="47.5" y="18" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6.5" font-weight="black" fill="#ffffff">SİLAHLANMA</text>
            <text x="47.5" y="28" text-anchor="middle" font-family="system-ui, sans-serif" font-size="6" font-weight="bold" fill="#eae0c8">REKABETİ</text>
            <circle cx="47.5" cy="-4" r="2" fill="#7c2d12" />
          </g>

          <!-- Vintage flames styling -->
          <g transform="translate(25, 205)">
            <path d="M 0 35 Q 20 5 40 25 T 80 15 T 120 28 T 160 10 T 180 35 L 180 40 L 0 40 Z" fill="#b91c1c" stroke="#7f1d1d" stroke-width="0.8" opacity="0.8" />
            <path d="M 10 35 Q 30 15 50 30 T 90 22 T 130 31 T 170 35 Z" fill="#f97316" opacity="0.75" />
            <path d="M 25 35 Q 45 23 65 33 T 105 28 T 145 35 Z" fill="#f59e0b" opacity="0.65" />
            <text x="90" y="26" text-anchor="middle" font-family="Georgia, serif" font-size="7" font-weight="bold" fill="#ffffff">BÜYÜK SAVAŞ KIVILCIMI</text>
          </g>
        </g>
      `;
    } else {
      // Classic Scholar's Study Emblem (Globe, Quill & Scroll)
      graphicSvg = `
        <!-- Ink Study Emblem Graphics Card -->
        <g transform="translate(285, 175)">
          <rect x="0" y="0" width="230" height="260" rx="8" fill="#faf6ec" stroke="#b09875" stroke-width="1.2" />
          
          <!-- Detailed Globe on Elegant Cradle Stand -->
          <g transform="translate(115, 110)">
            <path d="M -35 -10 A 38 38 0 0 0 35 -10" fill="none" stroke="#78350f" stroke-width="3" />
            <path d="M 0 28 L 0 48" stroke="#78350f" stroke-width="5.5" stroke-linecap="round" />
            <ellipse cx="0" cy="46" rx="28" ry="7" fill="#78350f" />
            
            <circle cx="0" cy="-10" r="30" fill="#fef08a" stroke="#451a03" stroke-width="1.8" />
            
            <!-- Continental contours -->
            <path d="M -25 -15 Q -10 -25 5 -18 T 15 -5 T 5 15 T -15 2 Q -25 10 -25 -15" fill="#aca18a" opacity="0.8" />
            <path d="M -5 -25 Q 10 -15 25 -28 T 25 -10" fill="#aca18a" opacity="0.8" />
            <path d="M -20 -1 Q -10 10 -15 25 T 5 28" fill="#aca18a" opacity="0.8" />
            
            <ellipse cx="0" cy="-10" rx="30" ry="10" fill="none" stroke="#451a03" stroke-opacity="0.2" stroke-width="0.5" />
            <ellipse cx="0" cy="-10" rx="12" ry="30" fill="none" stroke="#451a03" stroke-opacity="0.2" stroke-width="0.5" />
          </g>

          <!-- Vintage Feather Quill Pen and Ink Bowl -->
          <g transform="translate(165, 175)">
            <rect x="10" y="20" width="22" height="18" rx="3" fill="#0f172a" stroke="#475569" stroke-width="1" />
            <ellipse cx="21" cy="20" rx="7" ry="2.5" fill="#cbd5e1" stroke="#475569" stroke-width="0.8" />
            <path d="M 21 21 Q 40 -15 15 -55 Q 3 -10 21 21" fill="#e2e8f0" stroke="#1e293b" stroke-width="0.8" />
            <line x1="21" y1="21" x2="22" y2="-45" stroke="#94a3b8" stroke-width="0.7" />
          </g>

          <!-- Parchment Scroll -->
          <g transform="translate(25, 195)">
            <path d="M 5,20 C 15,10 40,25 65,15 C 90,5 110,12 110,12 L 105,38 C 105,38 85,31 60,41 L 0,46 Z" fill="#fef9c3" stroke="#854d0e" stroke-width="1" />
            <line x1="15" y1="23" x2="45" y2="29" stroke="#b45309" stroke-width="0.8" />
            <line x1="15" y1="29" x2="45" y2="35" stroke="#b45309" stroke-width="0.8" />
            <line x1="68" y1="24" x2="98" y2="19" stroke="#b45309" stroke-width="0.8" />
          </g>
          
          <text x="115" y="245" text-anchor="middle" font-family="Georgia, serif" font-size="7.5" font-weight="bold" fill="#78350f" letter-spacing="1">AKADEMİK DERS NOTLARI</text>
        </g>
      `;
    }

    // Left Column Layout (First block of targetSlide)
    const leftBlock = blocks[0] || { heading: "NEDENLERİ", bullets: ["Sistemsel sebepler", "Çevresel faktörler"] };
    const leftContentHtml = renderTextColumn(leftBlock.heading, leftBlock.bullets, 45, 175, 220);

    // Right Column Layout (Second/Third block of targetSlide)
    const rightBlock = blocks[1] || blocks[2] || { heading: "SONUÇLARI", bullets: ["Uzun vadeli kalıcı etki", "Tarihi önem derecesi"] };
    const rightContentHtml = renderTextColumn(rightBlock.heading, rightBlock.bullets, 535, 175, 220);

    // Tip Banner
    let tipContent = slideTip || "Kritik Sınav Detayı: Öncüllü tarih sorularında kronolojiye ve neden-sonuç şemasına son derece dikkat edilmelidir.";
    if (tipContent.length > 130) {
      tipContent = tipContent.substring(0, 127) + "...";
    }

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
        <defs>
          <!-- Classic warm paper background colors -->
          <linearGradient id="paperGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#faf8f2" />
            <stop offset="60%" stop-color="#fdfcf8" />
            <stop offset="100%" stop-color="#f5f1e5" />
          </linearGradient>

          <linearGradient id="brassGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#d97706" />
            <stop offset="50%" stop-color="#b45309" />
            <stop offset="100%" stop-color="#78350f" />
          </linearGradient>

          <!-- Marker helper for arrows -->
          <marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#b91c1c" />
          </marker>
        </defs>

        <!-- Antique parshment paper background -->
        <rect width="100%" height="100%" fill="url(#paperGrad)" />
        
        <!-- Subtle paper grid overlay to mimic historic blueprint/notebook grids -->
        <g opacity="0.12">
          <path d="M 0 40 L ${width} 40 M 0 80 L ${width} 80 M 0 120 L ${width} 120 M 0 160 L ${width} 160 M 0 200 L ${width} 200 M 0 240 L ${width} 240 M 0 280 L ${width} 280 M 0 320 L ${width} 320 M 0 360 L ${width} 360 M 0 400 L ${width} 400 M 0 440 L ${width} 440 M 0 480 L ${width} 480 M 0 520 L ${width} 520 M 0 560 L ${width} 560" fill="none" stroke="#78350f" stroke-width="0.3" />
          <path d="M 40 0 L 40 ${height} M 80 0 L 80 ${height} M 120 0 L 120 ${height} M 160 0 L 160 ${height} M 200 0 L 200 ${height} M 240 0 L 240 ${height} M 280 0 L 280 ${height} M 320 0 L 320 ${height} M 360 0 L 360 ${height} M 400 0 L 400 ${height} M 440 0 L 440 ${height} M 480 0 L 480 ${height} M 520 0 L 520 ${height} M 560 0 L 560 ${height} M 600 0 L 600 ${height} M 640 0 L 640 ${height} M 680 0 L 680 ${height} M 720 0 L 720 ${height} M 760 0 L 760 ${height}" fill="none" stroke="#78350f" stroke-width="0.3" />
        </g>

        <!-- Vintage Academic Double Borders -->
        <rect x="20" y="20" width="${width - 40}" height="${height - 40}" fill="none" stroke="#78350f" stroke-opacity="0.75" stroke-width="1.8" />
        <rect x="25" y="25" width="${width - 50}" height="${height - 50}" fill="none" stroke="#78350f" stroke-opacity="0.35" stroke-width="0.8" />
        
        <!-- Elegant corner fleurons/motifs (small squares and lines) -->
        <rect x="17" y="17" width="12" height="12" fill="none" stroke="#78350f" stroke-width="1.2" />
        <rect x="${width - 29}" y="17" width="12" height="12" fill="none" stroke="#78350f" stroke-width="1.2" />
        <rect x="17" y="${height - 29}" width="12" height="12" fill="none" stroke="#78350f" stroke-width="1.2" />
        <rect x="${width - 29}" y="${height - 29}" width="12" height="12" fill="none" stroke="#78350f" stroke-width="1.2" />

        <!-- Top Header Ribbon Scroll / Book Title Section -->
        <g transform="translate(${width/2}, 55)">
          <path d="M -260 0 L 260 0 M -280 18 L 280 18 M -260 36 L 260 36" fill="none" stroke="#78350f" stroke-width="0.8" stroke-dasharray="1.5" />
          <rect x="-240" y="-12" width="480" height="38" rx="4" fill="#faf6eb" stroke="#78350f" stroke-width="1.5" />
          
          <!-- Master Serif Heading Typography -->
          <text x="0" y="12" fill="#2d1a0b" font-family="Georgia, Cambria, Times New Roman, serif" font-size="14" font-weight="900" letter-spacing="0.5" text-anchor="middle">${escapeXML(titleText.toUpperCase())}</text>
          
          <text x="0" y="38" fill="#b45309" font-family="system-ui, sans-serif" font-size="8.2" font-weight="900" letter-spacing="3" text-anchor="middle">AKADEMİK TARİH ŞEMASI VE GÖRSEL REHBERİ</text>
        </g>

        <!-- Divider scroll lines -->
        <line x1="45" y1="125" x2="${width - 45}" y2="125" stroke="#78350f" stroke-opacity="0.4" stroke-width="1.5" />
        <line x1="45" y1="129" x2="${width - 45}" y2="129" stroke="#78350f" stroke-opacity="0.2" stroke-width="0.5" />

        <!-- 1. Left Column (Nedenleri / Altyapı) -->
        ${leftContentHtml}

        <!-- 2. Middle Column Visual Illustration (Core Graphic Diagram) -->
        ${graphicSvg}

        <!-- 3. Right Column (Sonuçları / Değerlendirme) -->
        ${rightContentHtml}

        <!-- Bottom Explanation Tip Banner (Ribbon effect) -->
        <g transform="translate(45, 470)">
          <rect x="0" y="0" width="${width - 90}" height="45" rx="5" fill="#fcfbf7" stroke="#b45309" stroke-width="1.2" stroke-dasharray="2,2" />
          
          <path d="M 0 0 L -8 22.5 L 0 45" fill="none" stroke="#b45309" stroke-width="1.2" />
          <path d="M ${width - 90} 0 L ${width - 82} 22.5 L ${width - 90} 45" fill="none" stroke="#b45309" stroke-width="1.2" />
          
          <!-- Small badge tag-->
          <rect x="20" y="-7" width="105" height="14" rx="3" fill="#78350f" />
          <text x="72.5" y="3.2" text-anchor="middle" font-family="Georgia, serif" font-size="7" font-weight="bold" fill="#ffffff">AÇIKLAMA VE İPUCU</text>
          
          <text x="35" y="26" font-family="system-ui, -apple-system, sans-serif" font-size="9" font-style="italic" font-weight="700" fill="#78350f">
            ${escapeXML(tipContent)}
          </text>
        </g>

        <!-- Footer watermarks -->
        <text x="45" y="${height - 32}" fill="#78350f" fill-opacity="0.6" font-family="Georgia, serif" font-size="8.5" font-style="italic" font-weight="bold">Sırça Akademi Tarih Editörü</text>
        <rect x="${width - 150}" y="${height - 41}" width="105" height="13" rx="2" fill="#78350f" fill-opacity="0.08" />
        <text x="${width - 97}" y="${height - 32}" fill="#78350f" fill-opacity="0.8" font-family="system-ui, sans-serif" font-size="7.5" font-weight="900" text-anchor="middle" letter-spacing="1.5">AKADEMİK REHBER</text>
      </svg>
    `;

    return "data:image/svg+xml;base64," + Buffer.from(svg.trim()).toString("base64");
  };

  // API Route for Image Generation and Editing using Nanobana 2 (gemini-3.1-flash-image)
  app.post("/api/gemini/generate-image", async (req, res) => {
    const { prompt, base64Image, mimeType, aspectRatio, slideTitle, slideBlocks, slideTip } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required" });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const ai = new GoogleGenAI({ apiKey });

    try {
      console.log(`[IMAGE] Generating image with prompt: "${prompt.substring(0, 50)}...", editMode: ${Boolean(base64Image)}`);
      
      let contentsParts: any[] = [];
      
      if (base64Image) {
        let cleanBase64 = base64Image;
        if (base64Image.includes("base64,")) {
          cleanBase64 = base64Image.split("base64,")[1];
        }
        
        contentsParts.push({
          inlineData: {
            data: cleanBase64,
            mimeType: mimeType || "image/png"
          }
        });
        
        contentsParts.push({
          text: `Aşağıdaki eğitim slaytı görselini ve üzerindeki yazıyı talimata uygun olarak güncelle. Yapılacak değişiklik: ${prompt}. Çıktı sadece güncellenmiş yeni görsel olmalıdır.`
        });
      } else {
        contentsParts.push({
          text: `Create a highly detailed, professional academic textbook drawing, nostalgic historic engraving, or elegant scientific diagram representing: ${prompt}.
Ensure the visual style matches classic hand-drawn textbook art, vintage map sketch, or clean line-art diagram.

CRITICAL INSTRUCTIONS:
1. DO NOT render any text, words, labels, letters, fake scrawls, titles, or numbers on the final image. Make it 100% clean of any letters or written signs.
2. Ensure the scene is immersive, beautifully detailed, and highly descriptive of the topic without requiring any text captions.`
        });
      }

      let response;
      try {
        response = await ai.models.generateContent({
          model: "gemini-3.1-flash-image",
          contents: { parts: contentsParts },
          config: {
            imageConfig: {
              aspectRatio: aspectRatio || "4:3",
              imageSize: "1K"
            }
          }
        });
      } catch (firstImageErr: any) {
        console.warn("[IMAGE] gemini-3.1-flash-image failed, falling back to gemini-2.5-flash-image:", firstImageErr.message || firstImageErr);
        // Fallback to gemini-2.5-flash-image (high-capacity free tier model)
        response = await ai.models.generateContent({
          model: "gemini-2.5-flash-image",
          contents: { parts: contentsParts },
          config: {
            imageConfig: {
              aspectRatio: aspectRatio || "4:3",
              imageSize: "1K"
            }
          }
        });
      }

      let generatedBase64 = "";
      const parts = response.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (part.inlineData && part.inlineData.data) {
          generatedBase64 = part.inlineData.data;
          break;
        }
      }

      if (generatedBase64) {
        res.json({ imageUrl: `data:image/png;base64,${generatedBase64}` });
      } else {
        throw new Error("Gemini Image generation did not return any image data parts.");
      }
    } catch (error: any) {
      console.warn("[IMAGE] Gemini direct generation failed, initiating pristine vector fallback:", error.message || error);
      try {
        const fallbackUrl = generateElegantFallbackSVG(prompt, aspectRatio, slideTitle, slideBlocks, slideTip);
        res.json({ imageUrl: fallbackUrl });
      } catch (fallbackError: any) {
        console.error("[IMAGE] Fallback rendering failed:", fallbackError);
        res.status(500).json({
          error: "Görüntü oluşturma/düzenleme başarısız oldu.",
          details: error.message || String(error)
        });
      }
    }
  });

  // API Route for Slides outline Generation using custom model with a fallback
  app.post("/api/gemini/generate-slides", async (req, res) => {
    const { text, count, model } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Text content is required to generate slides." });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const ai = new GoogleGenAI({ apiKey });

    // Normalize model ID to compatible production model
    let selectedModel = normalizeModelIdLocal(model || "gemini-3.5-flash");

    try {
      console.log(`[SLIDES] Generating slide outlines using model ${selectedModel} for text length: ${text.length}`);
      
      const prompt = `Aşağıdaki eğitim kaynağını/ders metnini analiz et ve bundan profesyonel, akıcı ve oldukça öğretici bir SLAYT SUNUMU veya KONU ANLATIM REHBERİ çıkar.
      Slayt sayısı yaklaşık ${count || 6} tane olmalıdır. Slaytlar ders içeriğini tamamen kapsamalıdır.
      
      Fırsat buldukça kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, vb.) ve Romen rakamlı öncülleri (I-, II-) otomatik olarak <b> ve <u> etiketleri ile kalın ve altı çizili yap! (Örneğin: "hangisidir" kelimesi <b><u>hangisidir</u></b> şeklinde olmalıdır). Bu kural kritik düzeyde önemlidir.
      
      Metin:
      "${text.substring(0, 50000)}"`;

      let response;
      try {
        response = await ai.models.generateContent({
          model: selectedModel,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: {
                    type: Type.STRING,
                    description: "Slayt/Görsel Başlığı"
                  },
                  bullets: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.STRING
                    },
                    description: "En fazla 4-5 kısa ama oldukça doyurucu anlatım maddesi. Kritik kelimeleri ve öncülleri <b> ve <u> etiketleriyle sarmalamayı unutma."
                  },
                  imagePrompt: {
                    type: Type.STRING,
                    description: "English prompt for Nanobana 2 (gemini-3.1-flash-image) model to generate a scientific schematic layout or didactic drawing illustrating this slide's concept. Specify key layouts, elements and clear shapes. Flat design vector style, professional, no photo. Avoid people."
                  }
                },
                required: ["title", "bullets", "imagePrompt"]
              }
            }
          }
        });
      } catch (firstModelError: any) {
        console.warn(`[SLIDES] First model ${selectedModel} failed. Falling back to gemini-3.5-flash. Error:`, firstModelError.message || firstModelError);
        // Fallback to gemini-3.5-flash if the first model fails (e.g. preview model limits)
        response = await ai.models.generateContent({
          model: "gemini-3.5-flash",
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                  imagePrompt: { type: Type.STRING }
                },
                required: ["title", "bullets", "imagePrompt"]
              }
            }
          }
        });
      }

      let responseText = (response.text || "[]").trim();
      if (responseText.startsWith("```")) {
        responseText = responseText.replace(/^```[a-zA-Z]*\n/, "").replace(/```$/, "").trim();
      }

      console.log(`[SLIDES] Gemini returned text from slide generation:`, responseText.substring(0, 300));

      const parsedJSON = JSON.parse(responseText);
      
      // Safeguard against response shape:
      let slidesArray: any[] = [];
      if (Array.isArray(parsedJSON)) {
        slidesArray = parsedJSON;
      } else if (parsedJSON && typeof parsedJSON === "object") {
        if (Array.isArray(parsedJSON.slides)) {
          slidesArray = parsedJSON.slides;
        } else if (Array.isArray(parsedJSON.data)) {
          slidesArray = parsedJSON.data;
        } else {
          // Find any key that has an array value
          const arrayKey = Object.keys(parsedJSON).find(k => Array.isArray(parsedJSON[k]));
          if (arrayKey) {
            slidesArray = parsedJSON[arrayKey];
          } else {
            // Transform single object into single slide list
            slidesArray = [parsedJSON];
          }
        }
      }

      res.json({ slides: slidesArray });
    } catch (error: any) {
      console.error("[SLIDES] Generation Error:", error.message || error);
      res.status(500).json({
        error: "Slayt şeması üretilirken hata oluştu.",
        details: error.message || String(error)
      });
    }
  });

  // Handle manifest fallback route to maximize PWA compatibility across both dev and prod environments
  app.get(['/manifest.json', '/manifest.webmanifest'], (req, res, next) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    
    if (process.env.NODE_ENV !== "production") {
      const publicPath = path.join(process.cwd(), 'public');
      const filePath = req.path === '/manifest.json'
        ? (fs.existsSync(path.join(publicPath, 'manifest.json')) ? path.join(publicPath, 'manifest.json') : path.join(publicPath, 'manifest.webmanifest'))
        : (fs.existsSync(path.join(publicPath, 'manifest.webmanifest')) ? path.join(publicPath, 'manifest.webmanifest') : path.join(publicPath, 'manifest.json'));
      if (fs.existsSync(filePath)) {
        res.sendFile(filePath);
      } else {
        next();
      }
    } else {
      const distPath = path.join(process.cwd(), 'dist');
      const filePath = req.path === '/manifest.json'
        ? (fs.existsSync(path.join(distPath, 'manifest.json')) ? path.join(distPath, 'manifest.json') : path.join(distPath, 'manifest.webmanifest'))
        : (fs.existsSync(path.join(distPath, 'manifest.webmanifest')) ? path.join(distPath, 'manifest.webmanifest') : path.join(distPath, 'manifest.json'));
      if (fs.existsSync(filePath)) {
        res.sendFile(filePath);
      } else {
        next();
      }
    }
  });

  // Serve a PWA-compatible sw.js to satisfy Chrome WebAPK criteria and enable native install
  app.get('/sw.js', (req, res, next) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    const swPath = process.env.NODE_ENV !== "production"
      ? path.join(process.cwd(), 'public', 'sw.js')
      : path.join(process.cwd(), 'dist', 'sw.js');
    if (fs.existsSync(swPath)) {
      res.sendFile(swPath);
    } else {
      res.sendFile(path.join(process.cwd(), 'public', 'sw.js'));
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
    const fs = await import("fs");
    let distPath = path.join(process.cwd(), 'dist');
    if (!fs.existsSync(distPath) || fs.readdirSync(distPath).length === 0) {
      const buildPath = path.join(process.cwd(), 'build');
      if (fs.existsSync(buildPath)) {
        distPath = buildPath;
      }
    }
    
    // Serve static files with strict PWA caching control (no-cache for entry control points, high cache for hashed assets)
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        const lowerPath = filePath.toLowerCase();
        
        if (lowerPath.endsWith('.html')) {
          // HTML pages must never be cached at all (not even stored) to guarantee instant updates
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          res.setHeader('Surrogate-Control', 'no-store');
        } else if (
          lowerPath.endsWith('sw.js') || 
          lowerPath.includes('manifest') || 
          lowerPath.endsWith('registersw.js')
        ) {
          // Service Worker & Web Manifest must be cached for offline capability, but with revalidation (no max-age, no no-store)
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');

          // Explicitly set MIME types for critical PWA files to prevent browser rejection on specific devices (e.g. Xiaomi, older Androids)
          if (lowerPath.endsWith('.webmanifest') || lowerPath.includes('manifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          } else if (lowerPath.endsWith('sw.js') || lowerPath.endsWith('registersw.js')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          }
        } else if (filePath.includes('/assets/') || filePath.includes('\\assets\\')) {
          // Cache immutable hashed chunks aggressively (1 year)
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          // For unhashed root assets like PWA icons and favicons, use a short cache with revalidation to avoid browser cache lock-in
          res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
        }
      }
    }));

    app.get('*', (req, res) => {
      // Ensure the catch-all index.html fallback is also never cached
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[SERVER] Started successfully`);
    console.log(`[SERVER] Mode: ${process.env.NODE_ENV || 'development'}`);
    console.log(`[SERVER] Port: ${PORT}`);
    console.log(`[SERVER] URL: http://0.0.0.0:${PORT}`);

    // Pre-cache fonts on start
    console.log("[FONTS] Pre-caching fonts to disk...");
    getOrDownloadFont("Roboto-Regular.ttf", [
      "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Regular.ttf",
      "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Regular.ttf"
    ]).catch(err => console.warn("[FONTS] Regular pre-cache failed:", err.message));

    getOrDownloadFont("Roboto-Bold.ttf", [
      "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Bold.ttf",
      "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Bold.ttf"
    ]).catch(err => console.warn("[FONTS] Bold pre-cache failed:", err.message));

    getOrDownloadFont("Roboto-Italic.ttf", [
      "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Italic.ttf",
      "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Italic.ttf"
    ]).catch(err => console.warn("[FONTS] Italic pre-cache failed:", err.message));
  });
}

startServer();
