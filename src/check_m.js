import fs from 'fs';
const content = fs.readFileSync('src/test_pdf_kpss.js', 'utf8');
const pages = eval(content.match(/const pages = \[([\s\S]*?)\];/)[0].replace('const pages = ', ''));
let combinedText = pages.join('\n\n');
let extractedText = combinedText
  .replace(/Ö\s*S\s*Y\s*M/g, '')
  .replace(/Diğer sayfaya geçiniz\./gi, '')
  .replace(/T\.C\. Ölçme, Seçme ve Yerleştirme Merkezi/g, '')
  .replace(/Bu testlerin her hakkı saklıdır\..*?sayılır\./gs, '')
  .replace(/\d{4}-KPSS\/[A-Z-]{2,}/g, '')
  .replace(/CEVAPLARINIZI,.*?İŞARETLEYİNİZ\./gi, '')
  .replace(/BU TESTTE.*?VARDIR\./gi, '')
  .replace(/Cevaplarınızı,.*?işaretleyiniz\./gi, '')
  .replace(/Bu testte \d+ soru vardır\./gi, '');

let text = extractedText.replace(/\r\n/g, '\n').replace(/\u00A0/g, ' ').trim();

const answerKeyTableRegex = /(?:\n|^|\s{2,})\s*(?:(?:CEVAP\s*ANAHTARI|ANSWER\s*KEY|YANIT\s*ANAHTARI|CEVAPLAR)\b[\s\S]*?(?=(?:^|\n)\s*1\s*[-.:\)]\s*[A-F]\b)|(?:KAMU\s+PERSONEL\s+SEÇME\s+SINAVI[\s\S]*?)?(?:GENEL\s+(?:YETENEK|KÜLTÜR)\s+TESTİ[\s\S]*?)?[A-D]\s+KİTAPÇIĞI\s*(?=(?:\n\s*\d+\s*[-.:\)]\s*[A-F]\b[\s\S]{0,30}){3,}))/i;

const m = text.match(answerKeyTableRegex);
console.log("Matched index:", m.index);
console.log("Matched text:", JSON.stringify(m[0]));
console.log("Lookahead following:", JSON.stringify(text.substring(m.index + m[0].length, m.index + m[0].length + 100)));
