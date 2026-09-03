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
const textToSearchForKey = answerKeyIndex !== -1 ? text.substring(answerKeyIndex) : text;

const keySections = textToSearchForKey.split(/(?=(?:GENEL\s*YETENEK|GENEL\s*KÜLTÜR|\bBÖLÜM\s*\d*|\bTEST\s+\d+|\bDENEME\s*\d*|\bSAYISAL|\bSÖZEL))/i);
console.log("keySections count:", keySections.length);

const globalAnswerKey = { "DEFAULT": {} };
keySections.forEach((sectionText, idx) => {
  const trimmed = sectionText.trim();
  let sectionName = "DEFAULT";
  if (/GENEL\s*YETENEK/i.test(trimmed)) sectionName = "GENEL YETENEK";
  else if (/GENEL\s*KÜLTÜR/i.test(trimmed)) sectionName = "GENEL KÜLTÜR";
  
  if (!globalAnswerKey[sectionName]) globalAnswerKey[sectionName] = {};
  
  const answerKeyRegex = /(?:^|\s)(\d+)\s*[-.:\)]\s*(?:([A-F])\b|([İi]PTAL|[İi]ptal))/gi;
  let match;
  while ((match = answerKeyRegex.exec(sectionText)) !== null) {
    const qNum = parseInt(match[1]);
    const letter = match[2] ? match[2].toUpperCase() : "İPTAL";
    const answer = letter === 'İPTAL' ? -1 : (letter.charCodeAt(0) - 65);
    globalAnswerKey[sectionName][qNum] = answer;
  }
});

console.log("GY answer keys:", Object.keys(globalAnswerKey["GENEL YETENEK"] || {}).length);
console.log("GK answer keys:", Object.keys(globalAnswerKey["GENEL KÜLTÜR"] || {}).length);
console.log("GY 1-5:", [1,2,3,4,5].map(n => ({ n, a: globalAnswerKey["GENEL YETENEK"][n] === -1 ? 'İPTAL' : String.fromCharCode(65 + globalAnswerKey["GENEL YETENEK"][n]) })));
console.log("GK 1-5:", [1,2,3,4,5].map(n => ({ n, a: globalAnswerKey["GENEL KÜLTÜR"][n] === -1 ? 'İPTAL' : String.fromCharCode(65 + globalAnswerKey["GENEL KÜLTÜR"][n]) })));
