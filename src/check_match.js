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

console.log("Text 1100-1400:\n", text.substring(1100, 1400));
const robustAnswerKeyRegex = /(?:\n|^|\s{2,})(?:(?:CEVAP\s*ANAHTARI|ANSWER\s*KEY|YANIT\s*ANAHTARI|(?:KAMU\s+PERSONEL\s+SEÇME\s+SINAVI[\s\S]*?)?(?:GENEL\s+(?:YETENEK|KÜLTÜR)\s+TESTİ[\s\S]*?)?[A-D]\s+KİTAPÇIĞI)[\s\S]*?)?(?=(?:^|\n)\s*1\s*[-.:\)]\s*[A-F](?!\w)(?:\s+|\n)(?:2|21)\s*[-.:\)]\s*[A-F](?!\w))/i;
const match = text.match(robustAnswerKeyRegex);
console.log("Match:", match);
