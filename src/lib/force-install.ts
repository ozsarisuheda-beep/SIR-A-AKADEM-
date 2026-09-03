/**
 * Force Install Module (PWA Helper)
 * Minimizes browser blocks on 'beforeinstallprompt' and ensures stable direct installation triggers.
 */

export interface BrowserContext {
  isIos: boolean;
  isInApp: boolean;
  isSamsung: boolean;
  isChromeAndroid: boolean;
  isXiaomiDevice: boolean;
}

export const getBrowserContext = (): BrowserContext => {
  if (typeof window === 'undefined') {
    return { isIos: false, isInApp: false, isSamsung: false, isChromeAndroid: false, isXiaomiDevice: false };
  }
  const ua = window.navigator.userAgent.toLowerCase();
  
  const isIos = /iphone|ipad|ipod/.test(ua) || (ua.includes("mac") && 'ontouchend' in document);
  
  // App WebView checks (WhatsApp, Instagram, Facebook, Telegram, Messenger, etc.)
  const isInApp = ua.includes('fban') || 
                  ua.includes('fbav') || 
                  ua.includes('instagram') || 
                  ua.includes('whatsapp') || 
                  ua.includes('trill') || 
                  ua.includes('telegram') || 
                  ua.includes('line/') || 
                  ua.includes('micromessenger') || 
                  ua.includes('gsa/') ||
                  ua.includes('webview') || 
                  ua.includes('wv') ||
                  (ua.includes('android') && ua.includes('safari') && !ua.includes('chrome') && !ua.includes('firefox') && !ua.includes('opera') && !ua.includes('samsungbrowser'));
                  
  const isSamsung = ua.includes('samsungbrowser');
  const isChromeAndroid = ua.includes('android') && ua.includes('chrome') && !isSamsung && !isInApp;
  const isXiaomiDevice = /xiaomi|redmi|miui|poco/.test(ua);
  
  return { isIos, isInApp, isSamsung, isChromeAndroid, isXiaomiDevice };
};

/**
 * Gets the raw beforeinstallprompt event from multiple potential global references
 */
export const getActivePromptEvent = (): any => {
  if (typeof window === 'undefined') return null;
  
  // Check multiple possible global containers
  let promptEvent = 
    (window as any).deferredPWAInstallPrompt || 
    (window as any).deferredPrompt || 
    (window as any).pwaPrompt;

  // Uncurry custom getter if exists
  if (!promptEvent && typeof (window as any).getDeferredPrompt === 'function') {
    promptEvent = (window as any).getDeferredPrompt();
  }

  // CustomEvent unwrapping to prevent "prompt is not a function" errors
  if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
    promptEvent = promptEvent.detail;
  }

  return promptEvent;
};

/**
 * Clear the captured prompt to prevent multiple triggers or memory leaks
 */
export const clearActivePromptEvent = () => {
  if (typeof window === 'undefined') return;
  (window as any).deferredPWAInstallPrompt = null;
  (window as any).deferredPrompt = null;
  (window as any).pwaPrompt = null;
  if (typeof (window as any).clearDeferredPrompt === 'function') {
    (window as any).clearDeferredPrompt();
  }
};

/**
 * Executes direct PWA installation without async boundary delays
 * This must be executed in a synchronous callback context of a click gesture.
 */
export const triggerDirectInstall = async (
  onSuccess?: () => void,
  onCancelled?: () => void,
  onBlocked?: (context: BrowserContext) => void
): Promise<boolean> => {
  const isIframe = typeof window !== 'undefined' && window.self !== window.top;
  if (isIframe) {
    // If inside iframe, open in a top-level tab to escape the sandbox using the public share URL
    let targetOrigin = window.location.origin;
    if (targetOrigin.includes('ais-dev-')) {
      targetOrigin = targetOrigin.replace('ais-dev-', 'ais-pre-');
    }
    const url = new URL(targetOrigin || window.location.href);
    url.searchParams.set('autoInstall', '1');
    window.open(url.toString(), '_blank');
    return false;
  }

  let promptEvent = getActivePromptEvent();
  if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
    promptEvent = promptEvent.detail;
  }
  
  if (promptEvent && typeof promptEvent.prompt === 'function') {
    try {
      console.log('[ForceInstall] Executing direct installation prompt...');
      // Invoke prompt immediately (must be synchronous to click thread)
      await promptEvent.prompt();
      
      const { outcome } = await promptEvent.userChoice;
      console.log('[ForceInstall] Installation prompt outcome:', outcome);
      
      if (outcome === 'accepted') {
        clearActivePromptEvent();
        if (onSuccess) onSuccess();
        return true;
      } else {
        if (onCancelled) onCancelled();
        return false;
      }
    } catch (err) {
      console.error('[ForceInstall] Critical error invoking native PWA prompt:', err);
    }
  }

  // Prompt not ready, blocked, or not supported by browser
  console.warn('[ForceInstall] Native install prompt is unavailable.');
  const context = getBrowserContext();
  if (onBlocked) {
    onBlocked(context);
  }
  return false;
};

/**
 * Setup and initialize stable capturing of BeforeInstallPrompt
 */
export const initializeForceInstall = () => {
  if (typeof window === 'undefined') return;

  const capturePrompt = (e: any) => {
    e.preventDefault();
    console.log('[ForceInstall] Captured beforeinstallprompt event.');
    (window as any).deferredPWAInstallPrompt = e;
    (window as any).deferredPrompt = e;
    (window as any).pwaPrompt = e;
    
    // Dispatch custom event so React picks it up instantly
    window.dispatchEvent(new CustomEvent('pwa-prompt-available', { detail: e }));
  };

  window.addEventListener('beforeinstallprompt', capturePrompt);
  
  // Aggressively listen to standard app installation states
  window.addEventListener('appinstalled', () => {
    console.log('[ForceInstall] App installed successfully.');
    clearActivePromptEvent();
  });
};
