const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `    // 4. Fallback when prompt is not available
    if (isStandalone) {
      showToast('Sırça Akademi zaten telefonunuzda yüklü ve ana ekranınızda çalışıyor!', 'success');
      return;
    }
    
    setInstallTab(isSamsung ? 'samsung' : 'android');
    setShowInstallModal(true);
  };`;

const replacement = `    // 4. Fallback when prompt is not available
    if (isStandalone) {
      showToast('Sırça Akademi zaten telefonunuzda yüklü ve ana ekranınızda çalışıyor!', 'success');
      return;
    }
    
    showToast('Otomatik kurulum başlatılamadı. Uygulama zaten yüklü olabilir veya tarayıcı kısıtlıyor.', 'error');
  };`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
