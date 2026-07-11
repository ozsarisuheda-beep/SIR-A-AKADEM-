const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf8');

const hookTarget = `function AppContent() {
  const { user, loading } = useContext(AuthContext);`;

const hookReplacement = `function AppContent() {
  const { user, loading } = useContext(AuthContext);
  const [showAutoInstallOverlay, setShowAutoInstallOverlay] = useState(false);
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
  }, [showAutoInstallOverlay]);`;

code = code.replace(hookTarget, hookReplacement);

const oldHooksTarget = `  const [showAutoInstallOverlay, setShowAutoInstallOverlay] = useState(false);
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
  }, [showAutoInstallOverlay]);`;

// Remove the old hooks by replacing them with empty string but be careful, they are at line 582, let's use a simpler replace.
code = code.replace(oldHooksTarget, "");

fs.writeFileSync('src/App.tsx', code);
