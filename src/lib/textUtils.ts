
/**
 * STRICT FORMATTING (AGENTS.md Rule 6)
 * Kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, vb.) 
 * ve Romen rakamlı öncülleri (I-, II-) otomatik olarak <b><u> formatında yap.
 */
export const formatExamText = (text: string) => {
  if (!text) return "";
  let formatted = text
    .replace(/<B>/gi, '<b>')
    .replace(/<\/B>/gi, '</b>')
    .replace(/<U>/gi, '<u>')
    .replace(/<\/U>/gi, '</u>')
    // Soru başlığını temizle.
    .replace(/^(?:SORU|Soru|Question|S\.)\s*\d+\s*[:.-]*\s*|^\d+\s*[:.-]+\s*/i, '')
    // Öncülleri (I, II, III...) alt alta getir
    .replace(/([^\n])\s*(\b[IVX]+\b\s*[-.:\)])/g, '$1\n$2')
    .trim();

  // Rule 6: Bold and Underline critical keywords
  const keywords = [
    "yanlıştır", "değildir", "hangisidir", "söylenemez", "yapılamaz", 
    "aykırıdır", "istisnasıdır", "bulunmaz", "hangisinden", "hangisiyle", 
    "hangisinde", "ulaşılamaz", "çıkarılamaz", "getirilmelidir", "getirilemez",
    "hangisidir?", "hangisidir.", "değildir?", "değildir.", "yanlıştır?", "yanlıştır."
  ];
  
  keywords.forEach(word => {
    // Avoid regex lookbehind for broad browser compatibility (Safari < 16.4)
    const regex = new RegExp(`\\b(${word})(\\b|\\?|\\.)`, 'gi');
    formatted = formatted.replace(regex, (match) => {
      if (match.includes('<b><u>')) return match; // primitive safeguard
      return `<b><u>${match}</u></b>`;
    });
  });

  // Romen rakamları (I-, II-, III- ...)
  // Supports formats like I., I-, I), I-), II. etc.
  formatted = formatted.replace(/(\b[IVXLCDM]+\b\s*[-.:)])/g, (match) => {
      if (match.includes('<b><u>')) return match; 
      return `<b><u>${match}</u></b>`;
  });

  // Cleanup potential nested tags safely
  formatted = formatted.replace(/(?:<b><u>)+/g, '<b><u>').replace(/(?:<\/u><\/b>)+/g, '</u></b>');

  return formatted;
};

/**
 * Prepares text for speech by converting Roman numerals to words 
 * and adding contextual cues for underlined text.
 */
export const prepareTextForSpeech = (text: string) => {
  if (!text) return "";
  
  let speechText = text;
  
  // 1. Handle underlined text: Extract content smoothly
  speechText = speechText.replace(/<u>(.*?)<\/u>/gi, (match, content) => {
    // Clean nested tags from content but keep the word for flow
    return content.replace(/<[^>]*>/g, '').replace(/[*#_`]/g, '');
  });

  // 2. Remove remaining HTML tags/markdown
  speechText = speechText.replace(/<[^>]*>/g, '').replace(/[*#_`]/g, '');

  // 3. Convert Roman Numerals (Öncüller) to Turkish words
  const romanMap: Record<string, string> = {
    'I': 'Birinci öncül, ',
    'II': 'İkinci öncül, ',
    'III': 'Üçüncü öncül, ',
    'IV': 'Dördüncü öncül, ',
    'V': 'Beşinci öncül, ',
    'VI': 'Altıncı öncül, ',
    'VII': 'Yedinci öncül, ',
    'VIII': 'Sekizinci öncül, ',
    'IX': 'Dokuzuncu öncül, ',
    'X': 'Onuncu öncül, '
  };

  // Match Roman numerals followed by punctuators or start of line
  speechText = speechText.replace(/(\b[IVX]+\b)\s*[-.:\)]/g, (match, roman) => {
    return romanMap[roman] || match;
  });

  // 4. Special Keywords Emphasis (Optional but good for exams)
  // We can add minor pauses after keywords
  const keywords = ["yanlıştır", "değildir", "hangisidir", "doğrudur"];
  keywords.forEach(word => {
    const regex = new RegExp(`(${word})`, 'gi');
    speechText = speechText.replace(regex, "$1. ");
  });

  return speechText.trim();
};

export const cleanOptionText = (text: string) => {
  if (!text) return "";
  const cleaned = text
    .replace(/\*/g, '')
    // Şık harfini (A), A:, A-) temizle
    .replace(/^[A-F]\s*[-.:\)\\]+\s*/gi, '')
    // Çözüm/Açıklama kısmını temizle
    .replace(/(?:[\s\u00A0]+|^)(?:Çözüm|Açıklama|Solution|Cevap Anahtarı|AÇIKLAMALI ÇÖZÜM|CEVAP|DOĞRU|Cevap)(?::|[\s\u00A0]|$).*/ius, '')
    .trim();
    
  return formatExamText(cleaned);
};
