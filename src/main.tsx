/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import './index.css';

console.log('App is mounting...');

// Remove old service workers only inside iframes to prevent iframe caching issues, but never when running top-level (to keep PWA active)
if ('serviceWorker' in navigator && window.self !== window.top) {
  navigator.serviceWorker.getRegistrations().then(function(registrations) {
    for(let registration of registrations) {
      registration.unregister();
    }
  }).catch(function(err) {
    console.log('Service Worker unregistration failed: ', err);
  });
}

// PWA service worker registration (disabled dynamically in iframe to prevent cross-origin issues)
import { registerSW } from 'virtual:pwa-register';

if (window.self === window.top) {
  const updateSW = registerSW({
    onNeedRefresh() {
      // Automatically apply updates to avoid trapping users in old versions
      updateSW(true);
    },
    onOfflineReady() {
      console.log('Uygulama çevrimdışı kullanıma yatkın hale getirildi.');
    },
  });
} else {
  console.warn("Skipping PWA service worker registration (Running inside an iframe).");
}


// Prevent white screens by intercepting dynamic import failures (ChunkLoadError)
window.addEventListener('vite:preloadError', (event) => {
  console.warn('Vite preload error, reloading page to fetch new chunks...');
  window.location.reload();
});
window.addEventListener('error', (e) => {
  if (e.message && e.message.includes('Failed to fetch dynamically imported module')) {
     console.warn('Dynamic import failed, reloading page to fetch new chunks...');
     window.location.reload();
  }
});

// Safe storage access to prevent crashes in blocked iframes
try {
  window.localStorage.getItem('test');
} catch (e) {
  console.warn("Storage is blocked, using memory fallback...");
  const memStore = new Map();
  const mockStorage = {
    getItem: (k: string) => memStore.get(k) || null,
    setItem: (k: string, v: string) => memStore.set(k, String(v)),
    removeItem: (k: string) => memStore.delete(k),
    clear: () => memStore.clear(),
    get length() { return memStore.size; },
    key: (i: number) => Array.from(memStore.keys())[i] || null
  };
  Object.defineProperty(window, 'localStorage', { value: mockStorage, configurable: true, writable: true });
  Object.defineProperty(window, 'sessionStorage', { value: mockStorage, configurable: true, writable: true });
}

// Monkey patch localStorage to gracefully handle QuotaExceededError
try {
  const originalSetItem = window.localStorage.setItem;
  window.localStorage.setItem = function(key, value) {
    try {
      originalSetItem.call(this, key, value);
    } catch (err: any) {
      if (err.name === 'QuotaExceededError' || err.message?.includes('exceeded the quota')) {
        console.warn(`[Storage] Quota exceeded when setting key: ${key}`);
        if (key !== 'sirca_ai_job_preview') {
           try { this.removeItem('sirca_ai_job_preview'); } catch(e){}
        }
        if (key !== 'sirca_ai_job_input') {
           try { this.removeItem('sirca_ai_job_input'); } catch(e){}
        }
        try {
           originalSetItem.call(this, key, value);
        } catch (e) {
           console.warn(`[Storage] Still quota exceeded after clearing AI cache for key: ${key}`);
        }
      } else {
        throw err;
      }
    }
  };
} catch (e) {
  console.warn("localStorage is not accessible due to security restrictions (e.g., cross-origin iframe).");
}

import { initializeForceInstall, getActivePromptEvent, clearActivePromptEvent } from './lib/force-install';

// Initialize the force-install listeners early
initializeForceInstall();

// Expose debug console triggers
(window as any).pwaDebug = () => {
  if (typeof (window as any).openPWADebug === 'function') {
    (window as any).openPWADebug();
  } else {
    window.dispatchEvent(new CustomEvent('open-pwa-debug'));
  }
  console.log('%c[PWA Debugger]%c Teşhis ve Doğrulama Modalı açıldı.', 'color: #f59e0b; font-weight: bold;', 'color: #ffffff;');
};

console.log(
  '%c[PWA Debugger]%c Konsoldan manifest ve beforeinstallprompt durumunu test etmek için %cpwaDebug()%c komutunu çalıştırabilirsiniz.',
  'color: #f59e0b; font-weight: bold;',
  'color: #94a3b8;',
  'color: #38bdf8; font-weight: bold; text-decoration: underline;',
  'color: #94a3b8;'
);

// Auto-reload the page when a new service worker takes over (skipWaiting activates it)
if ('serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    
    // Guard against rapid consecutive reloads (infinite loops)
    const now = Date.now();
    let lastReload = 0;
    try {
      const lastReloadStr = window.sessionStorage?.getItem('last_sw_reload');
      lastReload = lastReloadStr ? parseInt(lastReloadStr, 10) : 0;
    } catch (e) {}

    if (now - lastReload < 10000) {
      console.warn('[SW] Suppressed rapid consecutive reload to prevent infinite loop.');
      return;
    }

    // Only reload if we already have an active controller (means it's an update, not the initial loading)
    if (navigator.serviceWorker.controller) {
      refreshing = true;
      console.log('[SW] New version activated, reloading the application...');
      try {
        window.sessionStorage?.setItem('last_sw_reload', String(now));
      } catch (e) {}
      window.location.reload();
    }
  });
}

export const getDeferredPrompt = getActivePromptEvent;
export const clearDeferredPrompt = clearActivePromptEvent;

const rootElement = document.getElementById('root');
if (rootElement) {
  try {
    createRoot(rootElement).render(
      <StrictMode>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </StrictMode>
    );
  } catch (mountErr: any) {
    console.error("Critical mount error:", mountErr);
    rootElement.innerHTML = `
      <div style="min-height:100vh;background:#0b0f19;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:sans-serif;">
        <div style="font-size:18px;font-weight:bold;margin-bottom:12px;letter-spacing:1px;">SIRÇA AKADEMİ</div>
        <div style="font-size:13px;color:#94a3b8;margin-bottom:20px;max-width:300px;line-height:1.5;">Cihazınızda uygulama yüklenirken bir uyumluluk sorunu oluştu.</div>
        <button onclick="window.location.reload()" style="background:#3b82f6;color:#fff;border:none;padding:12px 24px;border-radius:12px;font-weight:bold;cursor:pointer;">Tekrar Dene</button>
      </div>
    `;
  }
}
