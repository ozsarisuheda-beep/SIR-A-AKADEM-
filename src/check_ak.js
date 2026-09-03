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
const answerKeyTableRegex = /(?:\n|^|\s{2,})\s*(?:(?:CEVAP\s*ANAHTARI|ANSWER\s*KEY|YANIT\s*ANAHTARI|CEVAPLAR)\b|(?:GENEL\s+(?:YETENEK|KÜLTÜR)\s+TESTİ[\s\n]+)?[A-D]\s+KİTAPÇIĞI)(?=[\s\S]{0,120}?\n\s*1\s*[-.:\)]\s*[A-F]\b)/i;
let answerKeyIndex = text.search(answerKeyTableRegex);
console.log("Answer key snippet at 49813:\n", JSON.stringify(text.substring(answerKeyIndex, answerKeyIndex + 500)));
console.log("Remainder:\n", JSON.stringify(text.substring(answerKeyIndex + 500)));
