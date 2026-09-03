import fs from 'fs';

const content = fs.readFileSync('src/test_pdf_kpss.js', 'utf8');

function testFinalSectionAndKey() {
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
  text = text.replace(/\*\*/g, '');
  text = text.replace(/<\/?(?:b|strong|i|em|u)>/gi, '');
  text = text.replace(/(?:Sayfa|Page|Ders)[^\S\n]*[:\d\/\s-]*(?:\n|$)/gi, '');
  text = text.replace(/POL[İI]S\s+MEVZUAT[Iİ]?\s+SORU\s+BANKASIN(IN)?\s+NÜSHASI(DIR)?\.?(?:\s*HAZIRLAYAN\s*:\s*[ŞS]UHEDA\s+S[Iİ]R[ÇC]A)?/gi, '');
  text = text.replace(/Bu\s+soruların\s+telif\s+hakları\s+ÖSYM'ye\s+aittir.*?(?:kullanılamaz\.|sayılır\.)/gis, '');
  text = text.replace(/Bu\s+testlerin\s+her\s+hakkı\s+saklıdır.*?(?:kullanılması\s+yasaktır\.|sayılır\.)/gis, '');
  text = text.replace(/CEVAPLARINIZI\s+KONTROL\s+EDİNİZ\.?/gi, '');
  text = text.replace(/T\.C\.\s+Ölçme,\s+Seçme\s+ve\s+Yerleştirme\s+Merkezi/gi, '');

  const answerKeyTableRegex = /(?:\n|^|\s{2,})\s*(?:(?:CEVAP\s*ANAHTARI|ANSWER\s*KEY|YANIT\s*ANAHTARI|CEVAPLAR)\b|(?:GENEL\s+(?:YETENEK|KÜLTÜR)\s+TESTİ[\s\n]+)?[A-D]\s+KİTAPÇIĞI)(?=[\s\S]{0,120}?\n\s*1\s*[-.:\)]\s*[A-F]\b)/i;
  
  let answerKeyIndex = text.search(answerKeyTableRegex);
  const textToSearchForKey = answerKeyIndex !== -1 ? text.substring(answerKeyIndex) : text;
  const textForQuestions = answerKeyIndex !== -1 ? text.substring(0, answerKeyIndex) : text;

  const globalAnswerKey = { "DEFAULT": {} };
  
  const keySections = textToSearchForKey.split(/(?=(?:GENEL\s*YETENEK|GENEL\s*KÜLTÜR|\bBÖLÜM\s*\d*|\bTEST\s+\d+|\bDENEME\s*\d*|\bSAYISAL|\bSÖZEL))/i);
  let match;
  keySections.forEach(sectionText => {
    const trimmed = sectionText.trim();
    let sectionName = "DEFAULT";
    if (/GENEL\s*YETENEK/i.test(trimmed)) sectionName = "GENEL YETENEK";
    else if (/GENEL\s*KÜLTÜR/i.test(trimmed)) sectionName = "GENEL KÜLTÜR";
    
    if (!globalAnswerKey[sectionName]) globalAnswerKey[sectionName] = {};
    
    const answerKeyRegex = /(?:^|\s)(\d+)\s*[-.:\)]\s*(?:([A-F])\b|([İi]PTAL|[İi]ptal))/gi;
    while ((match = answerKeyRegex.exec(sectionText)) !== null) {
      const qNum = parseInt(match[1]);
      const letter = match[2] ? match[2].toUpperCase() : "İPTAL";
      const answer = letter === 'İPTAL' ? -1 : (letter.charCodeAt(0) - 65);
      globalAnswerKey[sectionName][qNum] = answer;
      if (globalAnswerKey["DEFAULT"][qNum] === undefined) {
        globalAnswerKey["DEFAULT"][qNum] = answer;
      }
    }
  });

  const questionStartRegex = /(?:^|\b|[\s\W]+)(?:(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)\s*(\d+)[\.\)\:]*|(?!\d{4,})(\d+)\s*(?:[\.\)\:]+|-(?!\w)))(?!\s*(?:BÖLÜM|PART|SECTION|HAFTA|SINAV|DÖNEM|TEST|DENEME|ÜNİTE|İÇ|SINIF|SORULARI|DERS|PRATİK|KONU|SAYFA|PAGE|HAZIRLIK|dakikadır|dakika|soru\s+vardır|Bu\s+testte)\b)/ig;
  let questionStarts = [];
  
  while ((match = questionStartRegex.exec(textForQuestions)) !== null) {
    const numText = match[1] || match[2];
    const num = parseInt(numText);
    if (numText.length === 4 && num >= 1900 && num <= 2100) continue;
    
    questionStarts.push({
      index: match.index,
      num: num,
      length: match[0].length,
      rawMatch: match[0]
    });
  }

  questionStarts.sort((a, b) => a.index - b.index);

  const newlineFilteredStarts = [];
  for (const start of questionStarts) {
    const isStrongStart = /(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)\s*\d+/i.test(start.rawMatch);
    const hasNewlineBefore = start.index === 0 || start.rawMatch.includes('\n');
    if (!isStrongStart && !hasNewlineBefore) continue;
    newlineFilteredStarts.push(start);
  }
  questionStarts = newlineFilteredStarts;

  const filteredStarts = [];
  for (let i = 0; i < questionStarts.length; i++) {
    const start = questionStarts[i];
    const isStrongStart = /(?:SORU|Soru|Question|S\.|PAEM|POLİS|CEZA)\s*\d+/i.test(start.rawMatch);
    const nextStart = questionStarts[i + 1];
    const end = nextStart ? nextStart.index : textForQuestions.length;
    const blockContent = textForQuestions.substring(start.index + start.length, end);
    
    const hasA = /(?:^|\n|\s{2,}|[^\S\n]+)A\s*[\)\.\-]/.test(blockContent);
    const hasB = /(?:^|\n|\s{2,}|[^\S\n]+)B\s*[\)\.\-]/.test(blockContent);
    const hasOptions = hasA && hasB;
    const hasExplanationMarker = /(?:^|\n|\s{2,})(?:Çözüm|Açıklama|AÇIKLAMALI ÇÖZÜM|CEVAP\s*:|DOĞRU CEVAP)/i.test(blockContent);
    
    if (!isStrongStart && !hasOptions && !hasExplanationMarker) {
      continue; 
    }
    filteredStarts.push(start);
  }

  let currentSection = "GENEL YETENEK";
  let questions = [];

  for (let i = 0; i < filteredStarts.length; i++) {
    const start = filteredStarts[i];
    
    if (i > 0) {
      const prevStart = filteredStarts[i - 1];
      const betweenText = textForQuestions.substring(prevStart.index + prevStart.length, start.index);
      
      if (/GENEL\s*KÜLTÜR/i.test(betweenText) || (prevStart.num >= 30 && start.num === 1)) {
        currentSection = "GENEL KÜLTÜR";
      }
    }

    const secKey = globalAnswerKey[currentSection] || globalAnswerKey["DEFAULT"] || {};
    const ansNum = secKey[start.num] !== undefined ? secKey[start.num] : 0;
    const ansLetter = ansNum === -1 ? "İPTAL" : String.fromCharCode(65 + ansNum);
    
    questions.push({
      num: start.num,
      section: currentSection,
      ansLetter: ansLetter
    });
  }

  console.log("Total questions parsed:", questions.length);
  console.log("GY questions count:", questions.filter(q => q.section === "GENEL YETENEK").length);
  console.log("GK questions count:", questions.filter(q => q.section === "GENEL KÜLTÜR").length);
  console.log("GY Q1:", questions[0]);
  console.log("GY Q11 (İPTAL):", questions[10]);
  console.log("GY Q60:", questions[59]);
  console.log("GK Q1:", questions[60]);
  console.log("GK Q60:", questions[119]);
}

testFinalSectionAndKey();
