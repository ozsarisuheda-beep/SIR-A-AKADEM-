
/**
 * PDF font kodlamasından kaynaklanan veya OCR sırasında harfleri/heceleri ayrık çıkan Türkçe metinleri onarır.
 * Örneğin: "a ş a ğ ı d a k i" -> "aşağıdaki", "k ı l a r" -> "kılar", "d ü ş ü n ü y o r u m" -> "düşünüyorum"
 * Gerçek kelimeleri (örn: "Okur için", "başka şeydir", "altı çizili") ve seçenekleri (A, B, C...) ASLA birbirine yapıştırmaz.
 */
export const repairDisjointedTurkishText = (text: string): string => {
  if (!text) return "";
  let repaired = text;

  // A) Satır sonu tireli kelime birleştirme (Örn: şey-\ndir -> şeydir, aşa-\nğıdaki -> aşağıdaki)
  repaired = repaired.replace(/([a-zçğıiöşüA-ZÇĞİÖŞÜ]+)-\s*\n\s*([a-zçğıiöşüA-ZÇĞİÖŞÜ]+)/gi, '$1$2');

  // B) Sadece ardışık tekil ayrık harfleri birleştir (Örn: "a ş a ğ ı d a k i" -> "aşağıdaki", "k ı l a r" -> "kılar", "d ü ş ü n ü y o r u m" -> "düşünüyorum")
  repaired = repaired.replace(/(?:^|(?<=\s))([a-zçğıiöşü])(?:\s+([a-zçğıiöşü])){2,}(?=\s|[.,!?;:]|$)/gi, (match) => {
    const letters = match.trim().split(/\s+/);
    if (letters.length >= 3 && letters.every(l => l.length === 1)) {
      return letters.join("");
    }
    return match;
  });

  return repaired;
};

/**
 * STRICT FORMATTING (AGENTS.md Rule 6)
 * Kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, vb.) 
 * ve Romen rakamlı öncülleri (I-, II-) otomatik olarak <b><u> formatında yap.
 */
export const formatExamText = (text: string, isOption: boolean = false) => {
  if (!text) return "";
  
  // Önce ayrık çıkan Türkçe harf/hece hatalarını onar
  let formatted = repairDisjointedTurkishText(text);

  // Remove known footer/header noise (with flexibility for OCR errors like extra spaces)
  formatted = formatted
    .replace(/(?:P[\s]*O[\s]*L[\s]*[İI][\s]*S[\s]*M[\s]*E[\s]*V[\s]*Z[\s]*U[\s]*A[\s]*T[\s]*[Iİ][\s\S]{0,100}?)?H[\s]*A[\s]*Z[\s]*I[\s]*R[\s]*L[\s]*A[\s]*Y[\s]*A[\s]*N[\s]*:?[\s]*Ş[\s]*[UÜ][\s]*H[\s]*E[\s]*D[\s]*A[\s]*S[\s]*[Iİ][\s]*R[\s]*Ç[\s]*A/gi, '');

  if (!isOption) {
    formatted = formatted.replace(/^[-–—]*\s*\d+\s*[-–—]*$/gm, '');
  }

  formatted = formatted.trim()
    .replace(/<B>/gi, '<b>')
    .replace(/<\/B>/gi, '</b>')
    .replace(/<U>/gi, '<u>')
    .replace(/<\/U>/gi, '</u>');
    
  if (!isOption) {
    // Soru başlığını temizle. (Numara ile, numarasız, ya da sadece numara)
    formatted = formatted.replace(/^\s*(?:(?:SORU|Soru|Question|S\.)\s*\d+\s*[:.-]*|\d+\s*[:.-]+\s*(?:SORU|Soru|Question|S\.)?|(?:SORU|Soru|Question)\s+)\s*/i, '');
  }

  // Öncülleri (I, II, III...) alt alta getir
  formatted = formatted.replace(/([^\n])\s*(\b[IVX]+\b\s*[-.:\)])/g, '$1\n$2')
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

  // 1. Clean question prefix at the start of the speech text (e.g. "2. ", "Soru 2: ", "Soru 2- ")
  speechText = speechText.replace(/^\s*(?:(?:SORU|Soru|Question|S\.)\s*\d+\s*[:.-]*|\d+\s*[:.-]+\s*(?:SORU|Soru|Question|S\.)?|(?:SORU|Soru|Question)\s+)\s*/i, '');
  
  // 2. Handle underlined text: Extract content smoothly
  speechText = speechText.replace(/<u>(.*?)<\/u>/gi, (match, content) => {
    // Clean nested tags from content but keep the word for flow
    return content.replace(/<[^>]*>/g, '').replace(/[*#_`]/g, '');
  });

  // 3. Replace consecutive fill-in-the-gap symbol patterns (e.g., ----, _ _ _ _, .....) with a clean "boşluk"
  speechText = speechText.replace(/(?:\.\s*){3,}/g, ' boşluk ');
  speechText = speechText.replace(/(?:-\s*){2,}/g, ' boşluk ');
  speechText = speechText.replace(/(?:_\s*){2,}/g, ' boşluk ');

  // 4. Remove remaining HTML tags/markdown
  speechText = speechText.replace(/<[^>]*>/g, '').replace(/[*#_`]/g, '');

  // 5. Convert option letters like A), B), C), D), E) or A-, B- to "A şıkkı, " for clear reading
  speechText = speechText.replace(/\b([A-Ea-e])\s*[-.:\)]/g, (match, letter) => {
    return `${letter.toUpperCase()} şıkkı, `;
  });

  // 6. Convert Roman Numerals (Öncüller) to Turkish words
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
    return romanMap[roman.toUpperCase()] || match;
  });

  // 7. Convert list numbers followed by punctuation like 1., 2) to correct ordinal Turkish words
  const ordinalMap: Record<string, string> = {
    '1': 'Birinci, ',
    '2': 'İkinci, ',
    '3': 'Üçüncü, ',
    '4': 'Dördüncü, ',
    '5': 'Beşinci, ',
    '6': 'Altıncı, ',
    '7': 'Yedinci, ',
    '8': 'Sekizinci, ',
    '9': 'Dokuzuncu, ',
    '10': 'Onuncu, ',
    '11': 'On birinci, ',
    '12': 'On ikinci, ',
    '13': 'On üçüncü, ',
    '14': 'On dördüncü, ',
    '15': 'On beşinci, ',
    '16': 'On altıncı, ',
    '17': 'On yedinci, ',
    '18': 'On sekizinci, ',
    '19': 'On dokuzuncu, ',
    '20': 'Yirminci, '
  };

  speechText = speechText.replace(/\b(\d{1,2})\s*[-.:)]/g, (match, num) => {
    return ordinalMap[num] || match;
  });

  // 8. Special Keywords Emphasis (Optional but good for exams)
  // We can add minor pauses after keywords
  const keywords = ["yanlıştır", "değildir", "hangisidir", "doğrudur"];
  keywords.forEach(word => {
    const regex = new RegExp(`\\b(${word})\\b`, 'gi');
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
    // Çözüm/Açıklama kısmını temizle (Sadece net anahtar ifadeleri temizle, "doğru" veya "cevap" kelimelerini cümle içinden silme)
    .replace(/(?:[\s\u00A0]+|^)(?:Çözüm\s*:|Açıklama\s*:|Solution\s*:|Cevap\s*Anahtarı|AÇIKLAMALI\s*ÇÖZÜM|DOĞRU\s*CEVAP\s*:?|Cevap\s*:|CEVAP\s*:|Doğru\s*Cevap\s*:)(?:[\s\u00A0]|$).*/ius, '')
    .trim();
    
  // Escape numbers with dots/parens and hyphens at the beginning to prevent Markdown list conversion
  const escapedCleaned = cleaned
    .replace(/^(\d+)([.)])/, '$1\\$2')
    .replace(/^([-+])\s/, '\\$1 ');
    
  return formatExamText(escapedCleaned, true);
};

/**
 * Converts Google Gemini raw 24kHz Mono 16-bit Linear PCM audio data
 * (returned in base64 format by the API) into a browser-playable WAVE (.wav) format Blob URL.
 */
export function pcmToWavBlobUrl(base64Pcm: string, sampleRate: number = 24000): string {
  if (!base64Pcm) return "";
  
  try {
    const binary = atob(base64Pcm);
    const buffer = new ArrayBuffer(44 + binary.length);
    const view = new DataView(buffer);
    
    // 1. "RIFF" Identifier
    view.setUint8(0, 0x52); // R
    view.setUint8(1, 0x49); // I
    view.setUint8(2, 0x46); // F
    view.setUint8(3, 0x46); // F
    
    // 2. Chunk/File Size (36 + data size)
    view.setUint32(4, 36 + binary.length, true);
    
    // 3. "WAVE" format
    view.setUint8(8, 0x57);  // W
    view.setUint8(9, 0x41);  // A
    view.setUint8(10, 0x56); // V
    view.setUint8(11, 0x45); // E
    
    // 4. "fmt " Sub-chunk
    view.setUint8(12, 0x66); // f
    view.setUint8(13, 0x6d); // m
    view.setUint8(14, 0x74); // t
    view.setUint8(15, 0x20); // ' '
    
    // 5. format Sub-chunk Length (16 bytes for PCM)
    view.setUint32(16, 16, true);
    
    // 6. Audio Format (1 = uncompressed Linear PCM)
    view.setUint16(20, 1, true);
    
    // 7. Num Channels (1 = Mono)
    view.setUint16(22, 1, true);
    
    // 8. Sample Rate (typically 24000 Hz)
    view.setUint32(24, sampleRate, true);
    
    // 9. Byte Rate (SampleRate * NumChannels * BitsPerSample / 8 = 24000 * 1 * 16 / 8 = 48000)
    view.setUint32(28, sampleRate * 2, true);
    
    // 10. Block Align (NumChannels * BitsPerSample / 8 = 1 * 16 / 8 = 2)
    view.setUint16(32, 2, true);
    
    // 11. Bits Per Sample (16-bit)
    view.setUint16(34, 16, true);
    
    // 12. "data" Sub-chunk header
    view.setUint8(36, 0x64); // d
    view.setUint8(37, 0x61); // a
    view.setUint8(38, 0x74); // t
    view.setUint8(39, 0x61); // a
    
    // 13. data chunk length
    view.setUint32(40, binary.length, true);
    
    // 14. Write standard raw PCM bytes
    for (let i = 0; i < binary.length; i++) {
      view.setUint8(44 + i, binary.charCodeAt(i));
    }
    
    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } catch (error) {
    console.error("pcmToWavBlobUrl conversion failed:", error);
    return "";
  }
}

/**
 * Konu Özeti metinlerini slayt ve infografik formatında, her iki yana yaslı (justified)
 * ve temiz maddeler halinde gösterilecek şekilde optimize eder.
 * Birbirine yapışmış inline madde işaretlerini (• veya -) alt alta bağımsız slayt maddelerine çevirir.
 */
export const formatSlideSummaryText = (text: string): { title?: string; body: string } => {
  if (!text) return { body: "" };
  
  let formatted = repairDisjointedTurkishText(text);

  // Markdown başlığı varsa ayıkla
  let title: string | undefined = undefined;
  const headingMatch = formatted.match(/^(?:#+|###)\s*(.+?)(?:\n|$)/);
  if (headingMatch) {
    title = headingMatch[1].trim();
    formatted = formatted.replace(/^(?:#+|###)\s*.+?(?:\n|$)/, '').trim();
  }

  // İlk satır kısa ve başlık gibiyse ve ardında boşluk/madde geliyorsa
  if (!title) {
    const lines = formatted.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length > 1 && lines[0].length < 120 && !lines[0].startsWith('•') && !lines[0].startsWith('-') && !lines[0].endsWith(':')) {
      title = lines[0];
      formatted = lines.slice(1).join('\n\n');
    }
  }

  // Metin içinde ardışık veya inline geçen madde işaretlerini (•) alt alta temiz listeye dönüştür
  // Örn: "...dayanır: • Muhatap ve Makam: ... • Nüfus Dinamikleri: ..."
  formatted = formatted.replace(/\s*•\s*/g, '\n\n* ');
  formatted = formatted.replace(/\n\s*-\s+/g, '\n\n* ');

  // Fazla boşlukları toparla
  formatted = formatted.replace(/\n{3,}/g, '\n\n').trim();

  // Strict keyword formatting uygula
  formatted = formatExamText(formatted);

  return { title, body: formatted };
};


