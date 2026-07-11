const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `    // TEST TOAST FOR DEBUGGING
    // showToast(\\\`Debug: \\\${!!promptEvent} - \\\${promptEvent ? typeof promptEvent.prompt : 'none'}\\\`, 'info');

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
      } catch (err) {
        console.error('Prompt error', err);
        clearDeferredPrompt();
        setDeferredPrompt(null);
        // Fallback to manual instructions if prompt fails (e.g. already consumed)
      }
    }`;

const replacement = `    // TEST TOAST FOR DEBUGGING
    // showToast(\\\`Debug: \\\${!!promptEvent} - \\\${promptEvent ? typeof promptEvent.prompt : 'none'}\\\`, 'info');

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
        console.error('Prompt error', err);
        showToast('Kurulum penceresi açılamadı: ' + (err.message || 'Bilinmeyen Hata'), 'error');
        clearDeferredPrompt();
        setDeferredPrompt(null);
        // Do not return here, let it fall through to manual instructions
      }
    } else {
      // If we got here and promptEvent is null/undefined, it means beforeinstallprompt didn't fire.
      // We will fall through to manual instructions.
    }`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
