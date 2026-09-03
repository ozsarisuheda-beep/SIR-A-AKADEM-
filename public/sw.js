// Service Worker for Sırça Akademi PWA & WebAPK
// Multi-Tier Caching Architecture (Offline Course & Media Consumption)

const STATIC_CACHE = 'sirca-static-v4';
const RUNTIME_CACHE = 'sirca-runtime-v4';
const MEDIA_DOCS_CACHE = 'sirca-media-docs-v4';
const FONTS_CACHE = 'sirca-fonts-v4';

const ALL_CACHES = [STATIC_CACHE, RUNTIME_CACHE, MEDIA_DOCS_CACHE, FONTS_CACHE];

// Core static app-shell assets
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/manifest.json',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/icon.svg',
  '/favicon.ico'
];

// 1. Kurulum (Install): Temel statik dosyaları önbelleğe al
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      console.log('[SW] Statik çekirdek dosyalar önbelleğe alınıyor...');
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[SW] Pre-caching warning:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

// 2. Etkinleştirme (Activate): Eski sürümlerin önbelleğini temizle
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => !ALL_CACHES.includes(key)).map((key) => {
          console.log('[SW] Eski önbellek siliniyor:', key);
          return caches.delete(key);
        })
      );
    }).then(() => self.clients.claim())
  );
});

// 3. Mesaj İletişimi (Client Messaging for Explicit Course / Lesson Download)
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CACHE_OFFLINE_URLS') {
    const urls = event.data.urls || [];
    event.waitUntil(
      caches.open(MEDIA_DOCS_CACHE).then(async (cache) => {
        console.log(`[SW] ${urls.length} adet ders/medya dosyası çevrimdışı önbelleğe alınıyor...`);
        const results = await Promise.allSettled(
          urls.map(async (url) => {
            try {
              const res = await fetch(url, { mode: 'cors' });
              if (res.ok || res.type === 'opaque') {
                await cache.put(url, res.clone());
                return url;
              }
            } catch (e) {
              console.warn('[SW] URL indirilemedi:', url, e);
            }
          })
        );
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ success: true, count: results.filter(r => r.status === 'fulfilled').length });
        }
      })
    );
  }
});

// 4. İstekleri Yakalama (Fetch): Çok Katmanlı Önbellek Stratejisi
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith('http')) return;

  const url = new URL(event.request.url);

  // Firestore SDK ve canlı API isteklerini tarayıcı kendi yönetsin
  if (url.hostname.includes('firestore.googleapis.com') || url.pathname.startsWith('/api/')) {
    return;
  }

  // A. Navigation (Sayfa Gezintisi / HTML) -> Network First, Fallback to /index.html
  if (event.request.mode === 'navigate' || event.request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => {
          return caches.match(event.request).then((cached) => {
            return cached || caches.match('/index.html');
          });
        })
    );
    return;
  }

  // B. Google Fonts & Web Fonts -> Cache First
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com' || url.pathname.match(/\.(?:woff|woff2|ttf|otf|eot)$/i)) {
    event.respondWith(
      caches.open(FONTS_CACHE).then((cache) => {
        return cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((networkResponse) => {
            if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
              cache.put(event.request, networkResponse.clone());
            }
            return networkResponse;
          });
        });
      })
    );
    return;
  }

  // C. Firebase Storage, PDF ve Medya Dosyaları (Çevrimdışı Ders İçerikleri) -> Stale-While-Revalidate / Cache First
  const isMediaOrDoc = 
    url.hostname.includes('firebasestorage.googleapis.com') ||
    url.hostname.includes('storage.googleapis.com') ||
    url.pathname.match(/\.(?:pdf|docx|pptx|xlsx|mp3|ogg|wav|png|jpg|jpeg|webp|gif|svg)$/i);

  if (isMediaOrDoc) {
    event.respondWith(
      caches.open(MEDIA_DOCS_CACHE).then((cache) => {
        return cache.match(event.request).then((cached) => {
          const fetchPromise = fetch(event.request)
            .then((networkResponse) => {
              if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
                cache.put(event.request, networkResponse.clone());
              }
              return networkResponse;
            })
            .catch((err) => {
              console.warn('[SW Media fetch fallback to cache]:', url.pathname, err);
              return cached;
            });

          // Önbellekte varsa anında sun, arka planda güncelle (Stale-While-Revalidate)
          return cached || fetchPromise;
        });
      })
    );
    return;
  }

  // D. Uygulama JS/CSS Assetleri -> Stale-While-Revalidate
  if (url.pathname.startsWith('/assets/') || url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then((cache) => {
        return cache.match(event.request).then((cached) => {
          const fetchPromise = fetch(event.request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.status === 200) {
                cache.put(event.request, networkResponse.clone());
              }
              return networkResponse;
            })
            .catch(() => cached);

          return cached || fetchPromise;
        });
      })
    );
    return;
  }

  // E. Diğer Genel GET İstekleri -> Network First, Fallback to Cache
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const copy = networkResponse.clone();
          caches.open(RUNTIME_CACHE).then((cache) => cache.put(event.request, copy));
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then((cached) => {
          return cached || new Response('Offline - Sırça Akademi', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        });
      })
  );
});
