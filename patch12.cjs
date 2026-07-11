const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf8');
code = code.replace("Settings, Puzzle, RefreshCw, FileText, Printer } from 'lucide-react';", "Settings, Puzzle, RefreshCw, FileText, Printer, Download } from 'lucide-react';");
fs.writeFileSync('src/App.tsx', code);
