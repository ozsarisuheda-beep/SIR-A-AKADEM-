const blockContent = `Soru 9 Kimyasal Silahlar genel olarak "Zehirleyici Kimyasal Silahlar" ve "Saf Dışı Bırakıcı Kimyasal Silahlar" olarak ikiye ayrılır. Aşağıdaki seçeneklerden hangisi, Zehirleyici Kimyasal Silah türlerinden biri değildir? 
A) Sinir yıpratıcı. B) Kan zehirleyici. C) Yakıcı. D) Göz yaşartıcı. 
Doğru cevap: D Açıklamalı çözüm: Kimyasal silahlar...`;

const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
const optionMatches = [];
const explanationMarkerRegex = /(?:\n|[\s\u00A0]{2,}|^)\s*(?:Çözüm|Açıklama|Solution|AÇIKLAMALI ÇÖZÜM|CEVAP(?::|\s*Anahtarı)|DOĞRU CEVAP|Doğru Cevap|Açıklamalı Çözüm)(?::|[\s\u00A0]|$)|(?:\n|[\s\u00A0]+)(?:Cevap|Ans|Key|Doğru Cevap)[:.-]+\s*(?!$)/iu;
const explanationMatch = blockContent.match(explanationMarkerRegex);
let currentSearchEnd = (explanationMatch && explanationMatch.index !== undefined) ? explanationMatch.index : blockContent.length;

for (let j = 5; j >= 0; j--) {
  const char = optionLetters[j];
  const regex = new RegExp(`(^|\\n|\\s+|[\\*])\\s*([*?])?\\s*(${char})(?:\\s*[-.:\\)\\]]+\\s*)`, 'gi');
  let bestMatch = null;
  let oMatch;
  while ((oMatch = regex.exec(blockContent)) !== null) {
      const prefix = oMatch[1] || "";
      const matchIndex = oMatch.index + prefix.length;
      if (matchIndex < currentSearchEnd) {
          const isNewline = matchIndex === 0 || prefix.includes('\n');
          if (!bestMatch) {
              bestMatch = { index: matchIndex, letter: char, isNewline, length: oMatch[0].length - prefix.length, prefixLen: prefix.length };
          } else {
              if (!isNewline && bestMatch.isNewline) {
                  // skip
              } else {
                  bestMatch = { index: matchIndex, letter: char, isNewline, length: oMatch[0].length - prefix.length, prefixLen: prefix.length };
              }
          }
      }
  }
  if (bestMatch) {
      optionMatches.unshift(bestMatch);
      currentSearchEnd = bestMatch.index;
  }
}

let options = [];
for (let i = 0; i < optionMatches.length; i++) {
  const oStart = optionMatches[i];
  const oEnd = (i + 1 < optionMatches.length) ? optionMatches[i + 1].index : blockContent.length;
  let optionText = blockContent.substring(oStart.index + oStart.length, oEnd).trim();
  
  if (i === optionMatches.length - 1) {
    const expMatch = optionText.match(explanationMarkerRegex);
    if (expMatch && expMatch.index !== undefined) {
      optionText = optionText.substring(0, expMatch.index).trim();
    }
  }
  options.push(optionText);
}
console.log("Options extracted:", options);
