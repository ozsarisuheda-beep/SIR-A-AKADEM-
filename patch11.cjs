const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf8');

const target = `  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 font-sans">`;

const replacement = `  const [showAutoInstallOverlay, setShowAutoInstallOverlay] = useState(false);
  const [isInstallReady, setIsInstallReady] = useState(false);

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
    const checkReady = () => {
       const promptEvent = (window as any).deferredPWAInstallPrompt || (window as any).getDeferredPrompt?.();
       if (promptEvent) setIsInstallReady(true);
    };
    checkReady();
    window.addEventListener('pwa-prompt-available', checkReady);
    const interval = setInterval(checkReady, 500);
    return () => {
       window.removeEventListener('pwa-prompt-available', checkReady);
       clearInterval(interval);
    }
  }, [showAutoInstallOverlay]);

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 font-sans">
      {showAutoInstallOverlay && (
        <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center p-6 bg-neutral-900/40 backdrop-blur-md animate-in fade-in duration-300">
           <div className="bg-white p-8 rounded-[2rem] shadow-2xl max-w-sm w-full text-center space-y-6 animate-in zoom-in-95 duration-500 border border-neutral-100">
              <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
                <div className="absolute inset-0 bg-orange-500/20 rounded-[22%] blur-xl animate-pulse" />
                <img src="/pwa-192x192.png" className="relative w-20 h-20 rounded-[22%] shadow-lg border border-orange-100 object-cover" alt="Sırça Akademi" />
              </div>
              <div>
                <h3 className="text-xl font-black text-neutral-900 leading-tight">Kuruluma Hazır</h3>
                <p className="text-xs text-neutral-500 font-bold mt-2 leading-relaxed px-4">
                  Sırça Akademi'yi ana ekranınıza yüklemek için aşağıdaki butona dokunun.
                </p>
              </div>
              <button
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
              <button onClick={() => setShowAutoInstallOverlay(false)} className="text-[11px] font-bold text-neutral-400 hover:text-neutral-600 uppercase tracking-widest mt-4">Kapat ve Tarayıcıda Devam Et</button>
           </div>
        </div>
      )}`;

code = code.replace(target, replacement);
fs.writeFileSync('src/App.tsx', code);
