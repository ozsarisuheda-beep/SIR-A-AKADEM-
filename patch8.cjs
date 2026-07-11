const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `    if (promptEvent && typeof promptEvent.prompt === 'function') {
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
      } catch (err) {
        console.error('Prompt error', err);
        clearDeferredPrompt();
        setDeferredPrompt(null);
        // Fallback to manual instructions if prompt fails (e.g. already consumed)
      }
    }`;

const replacement = `    if (promptEvent && typeof promptEvent.prompt === 'function') {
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
        console.error('Prompt error', err);
        showToast('Kurulum penceresi açılamadı: ' + (err?.message || 'Bilinmeyen Hata'), 'error');
        clearDeferredPrompt();
        setDeferredPrompt(null);
        // Fallback to manual instructions if prompt fails (e.g. already consumed)
      }
    } else {
       console.log("No prompt available. Falling back to modal.", { promptEvent });
    }`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
