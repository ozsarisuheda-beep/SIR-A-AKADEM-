const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `    let promptEvent = deferredPrompt || (window as any).deferredPWAInstallPrompt || getDeferredPrompt() as any;
    
    // Resolve nested CustomEvent if it was wrapped
    if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
        promptEvent = promptEvent.detail;
    }

    if (promptEvent && typeof promptEvent.prompt === 'function') {`;

const replacement = `    let promptEvent = (window as any).deferredPWAInstallPrompt || getDeferredPrompt() as any || deferredPrompt;
    
    // Debug logging
    console.log("Raw promptEvent:", promptEvent);
    
    // Resolve nested CustomEvent if it was wrapped
    if (promptEvent && promptEvent.detail && typeof promptEvent.detail.prompt === 'function') {
        promptEvent = promptEvent.detail;
        console.log("Resolved from detail:", promptEvent);
    }
    
    if (promptEvent) {
       console.log("prompt type:", typeof promptEvent.prompt);
    } else {
       console.log("promptEvent is null/undefined");
    }

    if (promptEvent && typeof promptEvent.prompt === 'function') {`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
