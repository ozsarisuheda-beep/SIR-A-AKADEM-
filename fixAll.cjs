const fs = require('fs');

// --- 1. Fix Navbar.tsx ---
let navCode = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

// Replace handleInstallClick entirely using regex
const handleInstallRegex = /const handleInstallClick = async \(\) => \{[\s\S]*?\n  \};\n/m;
const newHandleInstall = `const handleInstallClick = async () => {
    const isIframe = typeof window !== 'undefined' && window.self !== window.top;
    
    if (isIframe) {
        // Direct auto-install opening without showing modal inside the iframe
        const installUrl = new URL(systemUrl);
        installUrl.searchParams.set('autoInstall', '1');
        window.open(installUrl.toString(), '_blank', 'noopener,noreferrer');
        return;
    }

    // 1. Priority: Try to get the native installation event directly first
    let promptEvent = (window as any).deferredPWAInstallPrompt || getDeferredPrompt() as any || deferredPrompt;
    
    if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
        promptEvent = promptEvent.detail;
    }

    if (promptEvent && typeof promptEvent.prompt === 'function') {
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          clearDeferredPrompt();
          setDeferredPrompt(null);
          showToast('Sırça Akademi başarıyla indiriliyor ve kuruluyor!', 'success');
        } else {
          clearDeferredPrompt();
          setDeferredPrompt(null);
        }
        return;
      } catch (err: any) {
        console.error('Install prompt error:', err);
      }
    }

    // Fallback: If no prompt event is available
    if (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true) {
      showToast('Sırça Akademi zaten telefonunuzda yüklü!', 'success');
      return;
    }
    
    showToast("Kurulum penceresi hazırlanıyor... Lütfen bekleyin.", "info");
    
    setTimeout(async () => {
      let retryEvent = (window as any).deferredPWAInstallPrompt || getDeferredPrompt() as any || deferredPrompt;
      if (retryEvent && retryEvent.detail && typeof retryEvent.detail.prompt === 'function') retryEvent = retryEvent.detail;
      
      if (retryEvent && typeof retryEvent.prompt === 'function') {
        try {
          await retryEvent.prompt();
          const { outcome } = await retryEvent.userChoice;
          if (outcome === 'accepted') {
             clearDeferredPrompt();
             setDeferredPrompt(null);
          }
        } catch(e) {}
      } else {
        const { isIos } = getBrowserContext();
        if (isIos) {
           showToast('iOS: Yüklemek için paylaş butonundan "Ana Ekrana Ekle"yi seçin.', 'info');
        } else {
           showToast('Tarayıcınız otomatik kurulumu engelliyor. Sağ üst menüden "Uygulamayı Yükle" veya "Ana Ekrana Ekle"yi seçin.', 'info');
        }
      }
    }, 2000);
  };
`;
navCode = navCode.replace(handleInstallRegex, newHandleInstall);
fs.writeFileSync('src/components/Navbar.tsx', navCode);

// --- 2. Fix App.tsx ---
let appCode = fs.readFileSync('src/App.tsx', 'utf8');

// The hooks are completely missing from AppContent, we just need to add them back.
const appContentTarget = `function AppContent() {
  const { theme, setThemeById, currentThemeId } = useTheme();`;

const appContentReplacement = `function AppContent() {
  const { theme, setThemeById, currentThemeId } = useTheme();
  const [showAutoInstallOverlay, setShowAutoInstallOverlay] = useState(false);
  const [isInstallReady, setIsInstallReady] = useState(false);
  const [installTimeoutPassed, setInstallTimeoutPassed] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('autoInstall') === '1') {
        setShowAutoInstallOverlay(true);
      }
    }
  }, []);

  useEffect(() => {
    if (!showAutoInstallOverlay) return;
    let timerId: any;
    
    const checkReady = () => {
       const promptEvent = (window as any).deferredPWAInstallPrompt || (window as any).getDeferredPrompt?.();
       if (promptEvent && typeof (promptEvent.prompt || promptEvent.detail?.prompt) === 'function') {
           setIsInstallReady(true);
       }
    };
    checkReady();
    window.addEventListener('pwa-prompt-available', checkReady);
    const interval = setInterval(checkReady, 500);
    
    // Auto timeout if it doesn't get ready in 2 seconds
    timerId = setTimeout(() => {
       setInstallTimeoutPassed(true);
    }, 2000);
    
    return () => {
       window.removeEventListener('pwa-prompt-available', checkReady);
       clearInterval(interval);
       clearTimeout(timerId);
    }
  }, [showAutoInstallOverlay]);`;
appCode = appCode.replace(appContentTarget, appContentReplacement);

// Make sure we remove any stray usages at the bottom if they still exist
// The linter says they were undefined, so they were already removed from the bottom!
// Wait, the linter says "Cannot find name 'showAutoInstallOverlay'" inside the return!
// I need to update the overlay JSX to use the new timeout state.

const overlayJSXTarget = `<button
                disabled={!isInstallReady}
                onClick={async () => {
                   const promptEvent = (window as any).deferredPWAInstallPrompt || (window as any).getDeferredPrompt?.();
                   let ev = promptEvent;
                   if (ev && ev.detail && typeof ev.detail.prompt === 'function') ev = ev.detail;
                   
                   if (ev && typeof ev.prompt === 'function') {
                      try {
                        await ev.prompt();
                        const { outcome } = await ev.userChoice;
                        if (outcome === 'accepted') {
                           setShowAutoInstallOverlay(false);
                           // Open app if installed
                        }
                      } catch(e) {
                         console.error(e);
                      }
                   }
                }}
                className={\`w-full py-4 rounded-2xl font-black text-sm uppercase tracking-widest transition-all flex items-center justify-center gap-2 \${isInstallReady ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-[0_8px_20px_rgba(249,115,22,0.3)] hover:scale-[1.02] active:scale-95 cursor-pointer' : 'bg-neutral-100 text-neutral-400 cursor-not-allowed'}\`}
              >
                {isInstallReady ? (
                  <>
                    <Download className="w-5 h-5 animate-bounce" /> ŞİMDİ YÜKLE
                  </>
                ) : (
                  <>
                    <div className="w-5 h-5 border-2 border-neutral-300 border-t-neutral-400 rounded-full animate-spin" /> HAZIRLANIYOR...
                  </>
                )}
              </button>
              <button onClick={() => setShowAutoInstallOverlay(false)} className="text-[11px] font-bold text-neutral-400 hover:text-neutral-600 uppercase tracking-widest mt-4">Kapat ve Tarayıcıda Devam Et</button>`;

const overlayJSXReplacement = `<button
                disabled={!isInstallReady}
                onClick={async () => {
                   const promptEvent = (window as any).deferredPWAInstallPrompt || (window as any).getDeferredPrompt?.();
                   let ev = promptEvent;
                   if (ev && ev.detail && typeof ev.detail.prompt === 'function') ev = ev.detail;
                   
                   if (ev && typeof ev.prompt === 'function') {
                      try {
                        await ev.prompt();
                        const { outcome } = await ev.userChoice;
                        if (outcome === 'accepted') {
                           setShowAutoInstallOverlay(false);
                        }
                      } catch(e) {}
                   }
                }}
                className={\`w-full py-4 rounded-2xl font-black text-sm uppercase tracking-widest transition-all flex items-center justify-center gap-2 \${isInstallReady ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-[0_8px_20px_rgba(249,115,22,0.3)] hover:scale-[1.02] active:scale-95 cursor-pointer' : 'bg-neutral-100 text-neutral-400 cursor-not-allowed'}\`}
              >
                {isInstallReady ? (
                  <>
                    <Download className="w-5 h-5 animate-bounce" /> ŞİMDİ YÜKLE
                  </>
                ) : (
                  <>
                    {installTimeoutPassed ? (
                      <span className="text-neutral-500">Desteklenmiyor</span>
                    ) : (
                      <><div className="w-5 h-5 border-2 border-neutral-300 border-t-neutral-400 rounded-full animate-spin" /> HAZIRLANIYOR...</>
                    )}
                  </>
                )}
              </button>
              <button onClick={() => setShowAutoInstallOverlay(false)} className="text-[11px] font-bold text-neutral-400 hover:text-neutral-600 uppercase tracking-widest mt-4">
                {installTimeoutPassed ? "Kapat (Ana menüden 'Ana Ekrana Ekle'yi seçin)" : "Kapat ve Tarayıcıda Devam Et"}
              </button>`;

appCode = appCode.replace(overlayJSXTarget, overlayJSXReplacement);
fs.writeFileSync('src/App.tsx', appCode);

