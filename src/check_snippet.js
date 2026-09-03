import fs from 'fs';
const content = fs.readFileSync('src/test_pdf_kpss.js', 'utf8');
const pages = eval(content.match(/const pages = \[([\s\S]*?)\];/)[0].replace('const pages = ', ''));
let combinedText = pages.join('\n\n');
console.log("Snippet around 1200:");
console.log(JSON.stringify(combinedText.substring(1150, 1350)));
