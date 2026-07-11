const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `  const handleInstallClick = async () => {
    // 1. Priority: Try to get the native installation event directly first
    let promptEvent = (window as any).deferredPWAInstallPrompt || getDeferredPrompt() as any || deferredPrompt;
    
    // Resolve nested CustomEvent if it was wrapped
    if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
        promptEvent = promptEvent.detail;
    }
    
    // TEST TOAST FOR DEBUGGING
    // showToast(\`Debug: \${!!promptEvent} - \${promptEvent ? typeof promptEvent.prompt : 'none'}\`, 'info');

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
        showToast('Kurulum penceresi açılamadı: ' + (err?.message || 'Bilinmeyen Hata'), 'error');
      }
    } else {
       // Fallback
       if (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true) {
         showToast('Sırça Akademi zaten telefonunuzda yüklü!', 'success');
         return;
       }
       setShowInstallModal(true);
    }
  };`;

const replacement = `  const handleInstallClick = async () => {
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
    
    // Resolve nested CustomEvent if it was wrapped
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
    } else {
       // If no prompt event is available, either it's installed, unsupported, or taking time
       if (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true) {
         showToast('Sırça Akademi zaten telefonunuzda yüklü!', 'success');
         return;
       }
       
       showToast("Kurulum penceresi hazırlanıyor... Lütfen bekleyin veya tarayıcı menüsünden Ana Ekrana Ekle'yi seçin.", "info");
       
       // Try again after 2 seconds in case it was just slow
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
           setShowInstallModal(true);
         }
       }, 2000);
    }
  };`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
