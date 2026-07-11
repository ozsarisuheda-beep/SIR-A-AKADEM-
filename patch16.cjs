const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

// 1. Remove the useState
code = code.replace(/const \[showInstallModal, setShowInstallModal\] = useState\(false\);\n/, '');

// 2. Remove the useEffect that depends on showInstallModal
const useEffectRegex = /useEffect\(\(\) => \{\n    if \(showInstallModal\) \{\n[\s\S]*?\}\n  \}, \[showInstallModal\]\);\n/;
code = code.replace(useEffectRegex, '');

// 3. In handleInstallClick, replace setShowInstallModal(true) with a toast
code = code.replace(/setShowInstallModal\(true\);/, "showToast('Otomatik kurulum desteklenmiyor. Lütfen menüden \\'Ana Ekrana Ekle\\'yi seçin.', 'info');");

// 4. Remove the whole PWA Fallback Install Modal block from JSX
// The block starts with `{showInstallModal && (() => {` and ends before `</nav>` or `{showQRModal && (`
const modalRegex = /\{\/\* PWA Fallback Install Modal \*\/\}\n\s*\{showInstallModal && \(\(\) => \{[\s\S]*?\)\}\)\}/;
code = code.replace(modalRegex, '');

fs.writeFileSync('src/components/Navbar.tsx', code);
