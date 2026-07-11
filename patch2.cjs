const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `    // 2. If inside WhatsApp/Instagram/Facebook WebView (InApp), native installation is blocked
    if (isInApp) {
      setInstallTab('inapp');
      setShowInstallModal(true);
      return;
    }`;

const replacement = `    // 2. If inside WhatsApp/Instagram/Facebook WebView (InApp), native installation is blocked
    if (isInApp) {
      showToast('Uygulama içi tarayıcıda kurulum yapılamaz. Lütfen Chrome veya Safari ile açın.', 'error');
      return;
    }`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
