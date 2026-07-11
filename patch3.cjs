const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `    let promptEvent = deferredPrompt || (window as any).deferredPWAInstallPrompt || getDeferredPrompt() as any;
    
    if (promptEvent && typeof promptEvent.prompt === 'function') {
      try {
        await promptEvent.prompt();`;

const replacement = `    let promptEvent = deferredPrompt || (window as any).deferredPWAInstallPrompt || getDeferredPrompt() as any;
    
    // Resolve nested CustomEvent if it was wrapped
    if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
        promptEvent = promptEvent.detail;
    }

    if (promptEvent && typeof promptEvent.prompt === 'function') {
      try {
        await promptEvent.prompt();`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
