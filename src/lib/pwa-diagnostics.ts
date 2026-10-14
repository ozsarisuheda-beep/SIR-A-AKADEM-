import { getBrowserContext, getActivePromptEvent } from './force-install';
import { callGeminiDirect } from '../services/geminiService';

export interface IconNetworkCheck {
  url: string;
  ok: boolean;
  status: number;
  contentType: string;
  size?: number;
}

export interface PWATelemetry {
  timestamp: string;
  urlInfo: {
    origin: string;
    href: string;
    protocol: string;
    isSecureContext: boolean;
    isIframe: boolean;
    urlType: 'ais-dev' | 'ais-pre' | 'netlify' | 'production' | 'localhost' | 'other';
  };
  deviceInfo: {
    userAgent: string;
    platform: string;
    isMobile: boolean;
    browserContext: ReturnType<typeof getBrowserContext>;
    isStandalone: boolean;
  };
  promptState: {
    hasEvent: boolean;
    hasPromptFunction: boolean;
    source: string;
    rawEventDetails?: string;
  };
  serviceWorker: {
    supported: boolean;
    controllerActive: boolean;
    controllerState?: string;
    registrationCount: number;
    activeScope?: string;
    scriptURL?: string;
    state?: string;
    error?: string;
  };
  manifest: {
    fetched: boolean;
    httpStatus?: number;
    contentType?: string;
    data?: any;
    error?: string;
    checks: {
      hasName: boolean;
      hasShortName: boolean;
      hasStartUrl: boolean;
      hasDisplayStandalone: boolean;
      hasThemeColor: boolean;
      hasBackgroundColor: boolean;
      hasId: boolean;
      hasIcons: boolean;
      has144Icon: boolean;
      has192Icon: boolean;
      has512Icon: boolean;
      hasMaskableIcon: boolean;
      hasSvgIcon: boolean;
    };
  };
  iconChecks: IconNetworkCheck[];
  detectedBlockers: string[];
}

/**
 * Toplar: Tüm tarayıcı, cihaz, manifest, service worker ve ağ durumunu canlı telemetri olarak çeker.
 */
export async function collectPWATelemetry(): Promise<PWATelemetry> {
  const timestamp = new Date().toISOString();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const href = typeof window !== 'undefined' ? window.location.href : '';
  const protocol = typeof window !== 'undefined' ? window.location.protocol : '';
  const isSecureContext = typeof window !== 'undefined' ? !!window.isSecureContext : false;
  const isIframe = typeof window !== 'undefined' ? window.self !== window.top : false;

  let urlType: PWATelemetry['urlInfo']['urlType'] = 'other';
  if (origin.includes('ais-dev-')) urlType = 'ais-dev';
  else if (origin.includes('ais-pre-')) urlType = 'ais-pre';
  else if (origin.includes('netlify.app')) urlType = 'netlify';
  else if (origin.includes('localhost') || origin.includes('127.0.0.1')) urlType = 'localhost';
  else if (protocol === 'https:') urlType = 'production';

  const userAgent = typeof window !== 'undefined' ? window.navigator.userAgent : '';
  const platform = typeof window !== 'undefined' ? window.navigator.platform : '';
  const isMobile = /android|iphone|ipad|ipod|mobile/i.test(userAgent);
  const browserContext = getBrowserContext();

  const isStandalone = typeof window !== 'undefined' ? (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true ||
    document.referrer.includes('android-app://')
  ) : false;

  // 1. Prompt Event Check
  const rawPrompt = getActivePromptEvent();
  const globalPrompt = typeof window !== 'undefined' ? (window as any).deferredPWAInstallPrompt : null;
  const hasEvent = !!rawPrompt || !!globalPrompt;
  const targetPrompt = rawPrompt || globalPrompt;
  const hasPromptFunction = typeof targetPrompt?.prompt === 'function';

  let promptSource = 'Yok';
  if (rawPrompt) promptSource = 'getActivePromptEvent()';
  else if (globalPrompt) promptSource = 'window.deferredPWAInstallPrompt';

  // 2. Service Worker Check
  let swInfo: PWATelemetry['serviceWorker'] = {
    supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    controllerActive: typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller,
    controllerState: typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller?.state : undefined,
    registrationCount: 0,
  };

  if (swInfo.supported) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      swInfo.registrationCount = registrations.length;
      if (registrations.length > 0) {
        const reg = registrations[0];
        const activeWorker = reg.active || reg.installing || reg.waiting;
        swInfo.activeScope = reg.scope;
        swInfo.scriptURL = activeWorker?.scriptURL;
        swInfo.state = activeWorker?.state;
      }
    } catch (e: any) {
      swInfo.error = e.message;
    }
  }

  // 3. Manifest Check
  let manifestInfo: PWATelemetry['manifest'] = {
    fetched: false,
    checks: {
      hasName: false,
      hasShortName: false,
      hasStartUrl: false,
      hasDisplayStandalone: false,
      hasThemeColor: false,
      hasBackgroundColor: false,
      hasId: false,
      hasIcons: false,
      has144Icon: false,
      has192Icon: false,
      has512Icon: false,
      hasMaskableIcon: false,
      hasSvgIcon: false,
    }
  };

  try {
    let res = await fetch('/manifest.json', { cache: 'no-store' });
    if (!res.ok) {
      res = await fetch('/manifest.webmanifest', { cache: 'no-store' });
    }
    manifestInfo.fetched = true;
    manifestInfo.httpStatus = res.status;
    manifestInfo.contentType = res.headers.get('content-type') || '';

    if (res.ok) {
      const data = await res.json();
      manifestInfo.data = data;
      const icons = Array.isArray(data.icons) ? data.icons : [];

      manifestInfo.checks = {
        hasName: !!data.name,
        hasShortName: !!data.short_name,
        hasStartUrl: !!data.start_url,
        hasDisplayStandalone: data.display === 'standalone' || data.display === 'fullscreen',
        hasThemeColor: !!data.theme_color,
        hasBackgroundColor: !!data.background_color,
        hasId: !!data.id,
        hasIcons: icons.length > 0,
        has144Icon: icons.some((i: any) => i.sizes?.includes('144x144') || i.sizes === '144x144'),
        has192Icon: icons.some((i: any) => i.sizes?.includes('192x192') || i.sizes === '192x192'),
        has512Icon: icons.some((i: any) => i.sizes?.includes('512x512') || i.sizes === '512x512'),
        hasMaskableIcon: icons.some((i: any) => (i.purpose || '').includes('maskable')),
        hasSvgIcon: icons.some((i: any) => (i.type || '').includes('svg') || (i.src || '').endsWith('.svg')),
      };
    }
  } catch (e: any) {
    manifestInfo.error = e.message;
  }

  // 4. Network Icon Verification
  const iconUrls = [
    '/icon.svg',
    '/pwa-144x144.png',
    '/pwa-192x192.png',
    '/pwa-maskable-192x192.png',
    '/pwa-512x512.png',
    '/pwa-maskable-512x512.png',
    '/apple-touch-icon.png'
  ];

  const iconChecks: IconNetworkCheck[] = await Promise.all(
    iconUrls.map(async (url) => {
      try {
        const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
        const len = r.headers.get('content-length');
        return {
          url,
          ok: r.ok,
          status: r.status,
          contentType: r.headers.get('content-type') || '',
          size: len ? parseInt(len, 10) : undefined
        };
      } catch {
        return {
          url,
          ok: false,
          status: 0,
          contentType: 'network_error'
        };
      }
    })
  );

  // 5. Blocker Synthesis
  const detectedBlockers: string[] = [];

  if (isIframe) {
    detectedBlockers.push('INSIDE_IFRAME_SANDBOX: Sayfa bir iframe içinde (Google AI Studio önizlemesi gibi) çalışıyor. Chromium güvenlik gereği iframe içinde beforeinstallprompt olayını kesinlikle engeller.');
  }
  if (!isSecureContext && protocol !== 'https:' && !origin.includes('localhost')) {
    detectedBlockers.push('NOT_SECURE_CONTEXT: Sayfa HTTPS üzerinden veya güvenli bağlamda çalışmıyor.');
  }
  if (urlType === 'ais-dev') {
    detectedBlockers.push('DEV_URL_AUTHENTICATION_LOCK: "ais-dev-..." bağlantısı sadece oturum açmış geliştirici Google hesabına açıktır. Dış telefon veya cihazlarda Chrome bu URL yi PWA olarak açamaz veya Google oturum ekranına düşürür.');
  }
  if (isStandalone) {
    detectedBlockers.push('ALREADY_STANDALONE: Uygulama zaten cihazda tam PWA/WebAPK modunda kurulu ve açık! Chrome kurulu bir uygulama için tekrar indirme promptu üretmez.');
  }
  if (browserContext.isInApp) {
    detectedBlockers.push('IN_APP_WEBVIEW: Sayfa Instagram, WhatsApp veya Facebook gibi bir uygulama içi tarayıcıda açılmış. WebView lar yerel PWA kurulumunu desteklemez.');
  }
  if (browserContext.isIos) {
    detectedBlockers.push('IOS_SAFARI: Apple iOS (Safari), Chromium un beforeinstallprompt standardını desteklemez. Kurulum yalnızca Safari deki "Paylaş -> Ana Ekrana Ekle" menüsüyle mümkündür.');
  }
  if (browserContext.isXiaomiDevice && !hasEvent) {
    detectedBlockers.push('XIAOMI_MIUI_BROWSER: Xiaomi/MIUI varsayılan tarayıcısı (Mi Browser) WebAPK kurulumlarını kısıtlayabilir. Kullanıcının standart Google Chrome tarayıcısını tercih etmesi gerekir.');
  }
  if (!swInfo.supported || swInfo.registrationCount === 0) {
    if (isIframe) {
      detectedBlockers.push('SERVICE_WORKER_IFRAME_PAUSED: Service Worker kaydı, önizleme ortamında (iframe) geliştirici önbellek kilitlerini önlemek amacıyla index.html tarafından kasıtlı olarak devre dışı bırakılmıştır. Uygulamayı doğrudan bağımsız tarayıcı sekmesinde açtığınızda SW anında aktifleşir.');
    } else {
      detectedBlockers.push('SERVICE_WORKER_INACTIVE: Sayfayı denetleyen aktif bir Service Worker bulunamadı.');
    }
  }
  if (!manifestInfo.checks.has144Icon && !manifestInfo.checks.has192Icon) {
    detectedBlockers.push('MISSING_CRITICAL_ICONS: Manifest içinde 144x144 veya 192x192 boyutunda geçerli PNG ikon bulunamadı.');
  }
  if (!hasEvent && !isIframe && !isStandalone && !browserContext.isIos) {
    detectedBlockers.push('PROMPT_NOT_YET_FIRED: Chrome henüz beforeinstallprompt olayını ateşlemedi. Bu durum; kullanıcının daha önce "İptal/X" butonuna basmış olması (3 günlük Chrome bekleme süresi/cooldown), henüz yeterli sayfa etkileşimi (tıklama/kaydırma) olmaması veya arka planda WebAPK kontrolünün sürmesinden kaynaklanabilir.');
  }

  return {
    timestamp,
    urlInfo: { origin, href, protocol, isSecureContext, isIframe, urlType },
    deviceInfo: { userAgent, platform, isMobile, browserContext, isStandalone },
    promptState: { hasEvent, hasPromptFunction, source: promptSource },
    serviceWorker: swInfo,
    manifest: manifestInfo,
    iconChecks,
    detectedBlockers
  };
}

/**
 * Yapay Zeka (Gemini 3 Flash) ile Telemetriyi Analiz Eder
 */
export async function analyzePWAIssueWithAI(telemetry: PWATelemetry): Promise<string> {
  const prompt = `
Aşağıda canlı bir tarayıcı/cihaz oturumundan toplanmış kapsamlı PWA (Progressive Web App) ve WebAPK teşhis verileri bulunmaktadır.

=== TELEMETRİ VERİLERİ ===
${JSON.stringify(telemetry, null, 2)}
=== BİTTİ ===

Sen Google Chrome WebAPK ve W3C PWA Çekirdek Mühendisisin.
Görevin bu cihazda PWA indirme / kurulum penceresinin neden açılmadığını veya engellendiğini, yöneticinin cihazında ya da uygulamasında ne yapması gerektiğini AÇIK, NET, OTORİTER ve DOĞRUDAN EYLEME GEÇİRİLEBİLİR bir dille açıklamak.

Lütfen yanıtını şu formatta yapılandır:

### 1. 🎯 Durum Özeti & Teşhis Skoru
- Genel uygunluk durumu ve tespit edilen ana engel (1-2 cümle).

### 2. 🚨 Tespit Edilen Temel Problem (Kök Neden)
- Prompt olayının (beforeinstallprompt) neden yakalanamadığı veya indirme butonunun neden çalışmadığı (özellikle iframe durumu, tarayıcı türü, URL türü ais-dev vs ais-pre/Netlify, standalone modu veya önbellek soğuma süresi).

### 3. 🛠️ Yönetici İçin Adım Adım Çözüm Talimatı
- Yöneticinin şu anda cihazında ne yapması gerektiği (madde madde, net adımlar):
  * Örn: "Bağlantıyı yeni sekmede açın...", "Netlify / ais-pre linkini kullanın...", "Chrome önbelleğini temizleyin...", "Varsayılan tarayıcıyı Chrome yapın..." vb.

### 4. 📱 Cihaza & Tarayıcıya Özel İpuçları
- Bu cihaz ve tarayıcıya (${telemetry.deviceInfo.browserContext.isXiaomiDevice ? 'Xiaomi/MIUI' : telemetry.deviceInfo.browserContext.isIos ? 'iOS/Safari' : 'Android/Chrome'}) özel kritik ipuçları.

### 5. ⚡ Doğrulama & Hızlı Test
- Test için hangi butona basılması gerektiği ve ne beklenmesi gerektiği.
`;

  const systemInstruction = "Sen Google Chrome WebAPK ve W3C PWA Çekirdek Sistem Mimarı ve Teşhis Uzmanısın. Kullanıcı yöneticidir. Yanıtlarını Türkçe, son derece teknik, net, spekülasyondan uzak ve doğrudan çözüme odaklı olarak oluştur. Kod blokları ve maddeli listelerle zenginleştir.";

  try {
    const aiResponse = await callGeminiDirect(
      [{ parts: [{ text: prompt }] }],
      systemInstruction,
      "gemini-3-flash-preview"
    );
    return aiResponse || "Yapay zeka analiz raporu oluşturulamadı.";
  } catch (error: any) {
    console.error("[PWA AI Debugger Error]:", error);
    throw new Error(`Yapay zeka teşhis servisi çağrılamadı: ${error.message}`);
  }
}
