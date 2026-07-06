import { Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType, Header } from 'docx';
import { saveAs } from 'file-saver';
import { jsPDF } from 'jspdf';
import pptxgen from 'pptxgenjs';
import { Question, Test } from '../types';
import { collection, getDocs, query, limit } from 'firebase/firestore';
import { db } from '../firebase';

// Helper to clean markdown/html tags for export
const cleanText = (text: string) => {
  if (!text) return "";
  return text
    .replace(/<[^>]*>/g, '') // Strip HTML tags
    .replace(/\*\*(.*?)\*\*/g, '$1') // Strip bold markdown
    .replace(/\*(.*?)\*/g, '$1') // Strip italic markdown
    .replace(/__(.*?)__/g, '$1') // Strip underline markdown
    .replace(/_(.*?)_/g, '$1') // Strip italic markdown
    .replace(/&nbsp;/g, ' ')
    .trim();
};

const turkishToLatin = (text: string) => {
  if (!text) return "";
  return text
    .replace(/ş/g, 's').replace(/Ş/g, 'S')
    .replace(/ı/g, 'i').replace(/İ/g, 'I')
    .replace(/ğ/g, 'g').replace(/Ğ/g, 'G')
    .replace(/ç/g, 'c').replace(/Ç/g, 'C')
    .replace(/ö/g, 'o').replace(/Ö/g, 'O')
    .replace(/ü/g, 'u').replace(/Ü/g, 'U');
};

let fontBase64Cache: string | null = null;
let boldFontBase64Cache: string | null = null;
let italicFontBase64Cache: string | null = null;

const isValidFontBytes = (bytes: Uint8Array): boolean => {
  if (!bytes || bytes.length < 5000) return false;
  // Ensure we don't treat an HTML/XML page or error response as font bytes
  if (bytes[0] === 0x3c) return false; // '<' character, i.e., <!DOCTYPE html
  return true;
};

const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

const fetchTurkishFont = async () => {
  if (fontBase64Cache) return fontBase64Cache;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const urls = [
    origin + "/fonts/Roboto-Regular.ttf",
    origin + "/api/fonts/roboto-regular",
    "/fonts/Roboto-Regular.ttf",
    "/api/fonts/roboto-regular",
    "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Regular.ttf",
    "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Regular.ttf"
  ];
  for (const url of urls) {
    if (!url) continue;
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const arrayBuffer = await response.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      if (isValidFontBytes(bytes)) {
        fontBase64Cache = uint8ArrayToBase64(bytes);
        console.log("Successfully fetched and verified regular Turkish font from:", url);
        return fontBase64Cache;
      }
    } catch (e) {
      console.warn(`Failed to fetch font from ${url}:`, e);
    }
  }
  return null;
};

const fetchTurkishFontBold = async () => {
  if (boldFontBase64Cache) return boldFontBase64Cache;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const urls = [
    origin + "/fonts/Roboto-Bold.ttf",
    origin + "/api/fonts/roboto-bold",
    "/fonts/Roboto-Bold.ttf",
    "/api/fonts/roboto-bold",
    "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Bold.ttf",
    "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Bold.ttf"
  ];
  for (const url of urls) {
    if (!url) continue;
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const arrayBuffer = await response.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      if (isValidFontBytes(bytes)) {
        boldFontBase64Cache = uint8ArrayToBase64(bytes);
        console.log("Successfully fetched and verified bold Turkish font from:", url);
        return boldFontBase64Cache;
      }
    } catch (e) {
      console.warn(`Failed to fetch bold font from ${url}:`, e);
    }
  }
  return null;
};

const fetchTurkishFontItalic = async () => {
  if (italicFontBase64Cache) return italicFontBase64Cache;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const urls = [
    origin + "/fonts/Roboto-Italic.ttf",
    origin + "/api/fonts/roboto-italic",
    "/fonts/Roboto-Italic.ttf",
    "/api/fonts/roboto-italic",
    "https://cdn.jsdelivr.net/gh/googlefonts/roboto@main/src/hinted/Roboto-Italic.ttf",
    "https://raw.githubusercontent.com/googlefonts/roboto/main/src/hinted/Roboto-Italic.ttf"
  ];
  for (const url of urls) {
    if (!url) continue;
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const arrayBuffer = await response.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      if (isValidFontBytes(bytes)) {
        italicFontBase64Cache = uint8ArrayToBase64(bytes);
        console.log("Successfully fetched and verified italic font from:", url);
        return italicFontBase64Cache;
      }
    } catch (e) {
      console.warn(`Failed to fetch italic font from ${url}:`, e);
    }
  }
  return null;
};

const configureDocFont = async (doc: jsPDF) => {
  const fontBase = await fetchTurkishFont();
  const fontBold = await fetchTurkishFontBold();
  const fontItalic = await fetchTurkishFontItalic();
  
  if (fontBase) {
    try {
      doc.addFileToVFS("Roboto-Regular.ttf", fontBase);
      doc.addFont("Roboto-Regular.ttf", "Roboto", "normal");
      
      if (fontBold) {
        doc.addFileToVFS("Roboto-Bold.ttf", fontBold);
        doc.addFont("Roboto-Bold.ttf", "Roboto", "bold");
      } else {
        doc.addFont("Roboto-Regular.ttf", "Roboto", "bold");
      }
      
      if (fontItalic) {
        doc.addFileToVFS("Roboto-Italic.ttf", fontItalic);
        doc.addFont("Roboto-Italic.ttf", "Roboto", "italic");
      } else {
        doc.addFont("Roboto-Regular.ttf", "Roboto", "italic");
      }
      
      doc.setFont("Roboto", "normal");
      return "Roboto";
    } catch (err) {
      console.error("Error setting custom font in jsPDF, falling back:", err);
    }
  }
  
  doc.setFont("helvetica", "normal");
  return "helvetica";
};

const drawPDFWatermark = (pdfDoc: jsPDF, fontFamily: string) => {
  try {
    const origFontSize = pdfDoc.getFontSize();
    const origFont = pdfDoc.getFont();
    const pageWidth = pdfDoc.internal.pageSize.getWidth();
    const pageHeight = pdfDoc.internal.pageSize.getHeight();
    
    pdfDoc.setTextColor(225, 225, 225); // Subtle/elegant but clearly visible watermark
    pdfDoc.setFontSize(60);
    pdfDoc.setFont(fontFamily, "bold");
    const watermarkText = fontFamily === "helvetica" ? "SIRCA AKADEMI" : "SIRÇA AKADEMİ";
    
    // Classic diagonal watermark (from bottom-left to top-right)
    pdfDoc.text(watermarkText, pageWidth / 2, pageHeight / 2, {
      align: 'center',
      angle: 315 // -45 or 315 degrees: elegant diagonal orientation
    });
    
    // Restore styling
    pdfDoc.setFontSize(origFontSize);
    pdfDoc.setFont(origFont.fontName, origFont.fontStyle);
    pdfDoc.setTextColor(0, 0, 0); // Default back to black
  } catch (e) {
    console.warn("[WATERMARK] Error drawing PDF watermark:", e);
  }
};

/**
 * Draws text with proper justification.
 * To avoid the "last-line/short-line stretching" bug in jsPDF's native 'justify' mode,
 * we split the text into lines first. For the intermediate lines, we use native 'justify'.
 * For the last line of the text block/paragraph (or if the text block is only 1 line),
 * we draw it standard left-aligned ('left') so that words don't get stretched!
 */
const drawJustifiedText = (
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontFamily: string,
  lineHeight: number = 5
): number => {
  if (!text) return y;
  
  const paragraphs = text.split('\n');
  let currentY = y;
  
  paragraphs.forEach((para, pIdx) => {
    if (!para.trim()) {
      currentY += lineHeight;
      return;
    }
    
    const lines: string[] = doc.splitTextToSize(para, maxWidth);
    
    lines.forEach((line, lIdx) => {
      const isLastLine = lIdx === lines.length - 1;
      
      if (isLastLine) {
        doc.text(line, x, currentY); // Left-align short/last lines
      } else {
        doc.text(line, x, currentY, { align: 'justify', maxWidth: maxWidth });
      }
      
      currentY += lineHeight;
    });
    
    if (pIdx < paragraphs.length - 1) {
      currentY += 2;
    }
  });
  
  return currentY;
};

const pdfText = (text: string, fontFamily: string): string => {
  if (!text) return "";
  const cleaned = cleanText(text);
  if (fontFamily === "helvetica") {
    return turkishToLatin(cleaned);
  }
  return cleaned;
};

const cleanPDFText = (text: string) => {
  if (!text) return "";
  const cleaned = text
    .replace(/<[^>]*>/g, '') // Strip HTML tags
    .replace(/\*\*(.*?)\*\*/g, '$1') // Strip bold markdown
    .replace(/\*(.*?)\*/g, '$1') // Strip italic markdown
    .replace(/__(.*?)__/g, '$1') // Strip underline markdown
    .replace(/_(.*?)_/g, '$1') // Strip italic markdown
    .replace(/&nbsp;/g, ' ')
    .trim();
  return cleaned;
};

export const exportQuestionsToWord = async (questions: Question[], testTitle: string, headerPrefix?: string) => {
  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: `SIRÇA AKADEMİ - ${headerPrefix || testTitle.toUpperCase()} SORULARI`,
                bold: true,
                color: "2E75B5",
                size: 32,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: "SIRÇA AKADEMİ ETKİLEŞİMLİ TEST PLATFORMU",
                bold: true,
                color: "2E75B5",
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: `Tarih: ${new Date().toLocaleDateString('tr-TR')}`,
                size: 24,
              }),
            ],
            spacing: { after: 400 },
          }),
          ...questions.flatMap((q, idx) => {
            const letter = String.fromCharCode(65 + q.correctAnswer);
            const correctOptionText = q.options[q.correctAnswer] || "";

            return [
              // Question Number and Text
              new Paragraph({
                keepNext: true,
                alignment: AlignmentType.JUSTIFIED,
                children: [
                  new TextRun({
                    text: `${idx + 1}. `,
                    bold: true,
                    size: 24,
                  }),
                  new TextRun({
                    text: cleanText(q.text),
                    bold: true,
                    size: 24,
                  }),
                ],
                spacing: { before: 400, after: 200 },
              }),
              // Options
              ...q.options.map((opt, oIdx) => 
                new Paragraph({
                  keepNext: oIdx < q.options.length - 1, // Keep with next until the last option
                  alignment: AlignmentType.JUSTIFIED,
                  children: [
                    new TextRun({
                      text: `      ${String.fromCharCode(65 + oIdx)}) ${cleanText(opt)}`,
                      size: 24,
                    }),
                  ],
                  spacing: { after: 120 },
                })
              ),
              // Correct Answer (Green)
              new Paragraph({
                alignment: AlignmentType.JUSTIFIED,
                children: [
                  new TextRun({
                    text: `Doğru Cevap: ${letter}) ${cleanText(correctOptionText)}`,
                    bold: true,
                    color: "228B22", // Forest Green
                    size: 24,
                  }),
                ],
                spacing: { before: 200 },
              }),
              // Explanation (Italic)
              new Paragraph({
                alignment: AlignmentType.JUSTIFIED,
                children: [
                  new TextRun({
                    text: `Çözüm ve Sınav Notu: ${cleanText(q.explanation || "Açıklama bulunmamaktadır.")}`,
                    italics: true,
                    color: "666666",
                    size: 20,
                  }),
                ],
                spacing: { after: 400 },
              }),
            ];
          })
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${testTitle.replace(/\s+/g, '_')}_sorular.docx`);
};

export const printHtmlInIframe = (htmlContent: string) => {
  let iframe = document.getElementById('sirca-print-iframe') as HTMLIFrameElement;
  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'sirca-print-iframe';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.zIndex = '-99999';
    iframe.style.opacity = '0';
    document.body.appendChild(iframe);
  }

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (doc) {
    doc.open();
    doc.write(htmlContent);
    doc.close();

    // Trigger printing
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (e) {
        console.error("Iframe printing failed, trying popup fallback:", e);
        const win = window.open('', '_blank');
        if (win) {
          win.document.open();
          win.document.write(htmlContent);
          win.document.close();
        }
      }
    }, 600);
  }
};

export const printQuestions = (questions: Question[], testTitle: string, headerPrefix?: string) => {
  const htmlContent = `
    <!DOCTYPE html>
    <html lang="tr">
    <head>
      <meta charset="UTF-8">
      <title>${testTitle}</title>
      <style>
        body {
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
          color: #333;
          line-height: 1.6;
          max-width: 800px;
          margin: 0 auto;
          padding: 20px;
          background: #fff;
        }
        .header {
          text-align: center;
          margin-bottom: 40px;
          border-bottom: 2px solid #2e75b5;
          padding-bottom: 20px;
        }
        .header h1 {
          color: #2e75b5;
          margin: 0 0 10px 0;
          font-size: 24px;
          text-transform: uppercase;
        }
        .header p {
          color: #666;
          margin: 0;
          font-size: 14px;
        }
        .question-card {
          margin-bottom: 40px;
          page-break-inside: avoid;
        }
        .question-text {
          font-size: 16px;
          font-weight: 600;
          margin-bottom: 16px;
          text-align: justify;
        }
        .options {
          list-style: none;
          padding: 0;
          margin: 0 0 20px 0;
        }
        .option {
          display: flex;
          align-items: flex-start;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          padding: 12px 16px;
          margin-bottom: 10px;
          font-size: 15px;
        }
        .option-letter {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          background: #e2e8f0;
          color: #475569;
          border-radius: 8px;
          font-weight: bold;
          margin-right: 12px;
          flex-shrink: 0;
          font-size: 14px;
        }
        .solution-box {
          background: #ecfdf5;
          border: 1px solid #10b981;
          border-radius: 12px;
          padding: 16px;
          margin-top: 16px;
        }
        .correct-answer {
          font-weight: bold;
          color: #047857;
          margin-bottom: 8px;
          font-size: 15px;
        }
        .explanation {
          color: #065f46;
          font-size: 14px;
          text-align: justify;
        }
        @media print {
          body { padding: 0; }
          .question-card { page-break-inside: avoid; margin-bottom: 30px; }
          .option { background: #fff !important; border: 1px solid #ddd !important; }
          .solution-box { background: #fff !important; border: 1px solid #10b981 !important; }
          .option-letter { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #eee !important; }
        }
        /* Format tags */
        b, strong { font-weight: 700; }
        u { text-decoration: underline; }
      </style>
    </head>
    <body onload="setTimeout(() => window.print(), 500)">
      <div class="header">
        <h1>SIRÇA AKADEMİ - ${headerPrefix || testTitle.toUpperCase()} SORULARI</h1>
        <p>SIRÇA AKADEMİ ETKİLEŞİMLİ TEST PLATFORMU</p>
        <p>Tarih: ${new Date().toLocaleDateString('tr-TR')}</p>
      </div>

      ${questions.map((q, qIdx) => `
        <div class="question-card">
          <div class="question-text">
            <span>${qIdx + 1}.</span> ${q.text.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')}
          </div>
          
          <ul class="options">
            ${q.options.map((opt, oIdx) => `
              <li class="option">
                <span class="option-letter">${String.fromCharCode(65 + oIdx)}</span>
                <span class="option-content">${cleanText(opt)}</span>
              </li>
            `).join('')}
          </ul>

          <div class="solution-box">
            <div class="correct-answer">
              Doğru Cevap: ${String.fromCharCode(65 + q.correctAnswer)} Şıkkı
            </div>
            ${q.explanation ? `
              <div class="explanation">
                <b>Çözüm ve Sınav Notu:</b> ${q.explanation.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')}
              </div>
            ` : ''}
          </div>
        </div>
      `).join('')}
    </body>
    </html>
  `;

  printHtmlInIframe(htmlContent);
};
export const exportQuestionsToPDF = async (questions: Question[], testTitle: string, headerPrefix?: string) => {
  const doc = new jsPDF();
  const fontFamily = await configureDocFont(doc);

  let yPos = 25;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  const contentWidth = pageWidth - (margin * 2);

  const drawWatermarkLocal = () => drawPDFWatermark(doc, fontFamily);

  // Draw watermark on Page 1 first
  drawWatermarkLocal();

  const addNewPageIfNeeded = (heightNeeded: number) => {
    if (yPos + heightNeeded > pageHeight - 25) {
      doc.addPage();
      drawWatermarkLocal();
      yPos = 25;
      return true;
    }
    return false;
  };

  // Header
  doc.setFont(fontFamily, "bold");
  doc.setFontSize(14);
  doc.setTextColor(46, 117, 181);
  const titleText = pdfText(`SIRÇA AKADEMİ - ${headerPrefix || testTitle.toUpperCase()} SORULARI`, fontFamily);
  const titleLines = doc.splitTextToSize(titleText, contentWidth);
  titleLines.forEach((line: string) => {
    doc.text(line, pageWidth / 2, yPos, { align: 'center' });
    yPos += 7;
  });

  doc.setFontSize(10);
  const subTitle = pdfText("SIRÇA AKADEMİ ETKİLEŞİMLİ TEST PLATFORMU", fontFamily);
  const subTitleLines = doc.splitTextToSize(subTitle, contentWidth);
  subTitleLines.forEach((line: string) => {
    doc.text(line, pageWidth / 2, yPos, { align: 'center' });
    yPos += 5;
  });
  
  yPos += 5;
  doc.setTextColor(100, 100, 100);
  const dateStr = pdfText(`Tarih: ${new Date().toLocaleDateString('tr-TR')}`, fontFamily);
  doc.text(dateStr, pageWidth / 2, yPos, { align: 'center' });
  yPos += 15;

  questions.forEach((q, idx) => {
    // 1. Calculate Question Height (Explicit size before calculation)
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(11);
    const questionNum = `${idx + 1}. `;
    const qText = pdfText(q.text, fontFamily);
    const qLines = doc.splitTextToSize(questionNum + qText, contentWidth);
    const qHeight = qLines.length * 6;

    // 2. Calculate Options Height (Explicit size before calculation)
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(10);
    const optionsData: { lines: string[] }[] = [];
    let optionsTotalHeight = 0;
    q.options.forEach((opt, oIdx) => {
      const optText = `      ${String.fromCharCode(65 + oIdx)}) ${pdfText(opt, fontFamily)}`;
      const lines = doc.splitTextToSize(optText, contentWidth);
      optionsData.push({ lines });
      optionsTotalHeight += lines.length * 6;
    });

    // 3. Ensure Question + All Options fit on the same page
    addNewPageIfNeeded(qHeight + optionsTotalHeight + 10);

    // 4. Render Question - explicitly setting styling post-pagebreak safety
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(11);
    doc.setTextColor(0, 0, 0);
    yPos = drawJustifiedText(doc, questionNum + qText, margin, yPos, contentWidth, fontFamily, 6);
    yPos += 2;

    // 5. Render Options - explicitly setting styling
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    optionsData.forEach((opt, oIdx) => {
      const optText = `      ${String.fromCharCode(65 + oIdx)}) ${pdfText(q.options[oIdx], fontFamily)}`;
      yPos = drawJustifiedText(doc, optText, margin, yPos, contentWidth, fontFamily, 6);
    });

    yPos += 2;
    
    // Explicit sizing before correct answer calculation
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(10);
    const correctLetter = String.fromCharCode(65 + q.correctAnswer);
    const correctText = pdfText(`Doğru Cevap: ${correctLetter}) ${pdfText(q.options[q.correctAnswer], fontFamily)}`, fontFamily);
    const correctLines = doc.splitTextToSize(correctText, contentWidth);
    addNewPageIfNeeded(correctLines.length * 6 + 10);
    
    // Explicit styling for drawing correct answer
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(10);
    doc.setTextColor(34, 139, 34); // Green
    yPos = drawJustifiedText(doc, correctText, margin, yPos, contentWidth, fontFamily, 6);

    yPos += 2;
    // Explicit sizing before explanation calculation
    doc.setFont(fontFamily, "italic");
    doc.setFontSize(9);
    const parsedExp = q.explanation || "Açıklama bulunmamaktadır.";
    const expText = pdfText(`Çözüm ve Sınav Notu: ${parsedExp}`, fontFamily);
    const expLines = doc.splitTextToSize(expText, contentWidth);
    addNewPageIfNeeded(expLines.length * 5 + 10);
    
    // Explicit styling for drawing explanation
    doc.setFont(fontFamily, "italic");
    doc.setFontSize(9);
    doc.setTextColor(100, 100, 100);
    yPos = drawJustifiedText(doc, expText, margin, yPos, contentWidth, fontFamily, 5);

    yPos += 10;
  });

  // Stamp running headers, footers and page numbers on all pages
  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    
    doc.setFont(fontFamily, "bold");
    doc.setFontSize(8);
    doc.setTextColor(160, 160, 160);
    const headerText = pdfText("SIRÇA AKADEMİ • ÖZEL ETKİLEŞİMLİ TEST", fontFamily);
    doc.text(headerText, pageWidth - 20, 11, { align: "right" });
    doc.setDrawColor(210, 210, 210);
    doc.setLineWidth(0.2);
    doc.line(20, 14, pageWidth - 20, 14);

    doc.setFont(fontFamily, "normal");
    const footerText = pdfText(`Sayfa ${i} / ${pageCount}`, fontFamily);
    doc.text(footerText, pageWidth / 2, pageHeight - 10, { align: "center" });
  }

  doc.save(`${testTitle.replace(/\s+/g, '_')}_sorular.pdf`);
};

// Helper for parsing basic HTML tags to DOCX TextRuns to preserve Rule 6 formatting
const parseToTextRuns = (text: string, baseSize: number = 24): TextRun[] => {
  if (!text) return [];
  const cleanInput = text.replace(/<br\s*\/?>/gi, '\n');
  const tagRegex = /(<\/?[a-z0-9]+[^>]*>)/gi;
  const parts = cleanInput.split(tagRegex);
  
  const runs: TextRun[] = [];
  let isBold = false;
  let isUnderline = false;
  let isItalic = false;
  
  for (const part of parts) {
    if (!part) continue;
    
    if (part.startsWith('<') && part.endsWith('>')) {
      const tagName = part.toLowerCase();
      if (tagName === '<b>' || tagName === '<strong>') {
        isBold = true;
      } else if (tagName === '</b>' || tagName === '</strong>') {
        isBold = false;
      } else if (tagName === '<u>') {
        isUnderline = true;
      } else if (tagName === '</u>') {
        isUnderline = false;
      } else if (tagName === '<i>' || tagName === '<em>') {
        isItalic = true;
      } else if (tagName === '</i>' || tagName === '<em>') {
        isItalic = false;
      }
    } else {
      const subParts = part.split('\n');
      subParts.forEach((subPart, sIdx) => {
        if (sIdx > 0) {
          runs.push(new TextRun({ text: "", break: 1 }));
        }
        if (subPart) {
          runs.push(new TextRun({
            text: subPart,
            bold: isBold || undefined,
            underline: isUnderline ? {} : undefined,
            italics: isItalic || undefined,
            size: baseSize,
          }));
        }
      });
    }
  }
  return runs;
};

// Helper for cleaning up options with markdown escaping
const cleanOptionTextForWord = (text: string) => {
  if (!text) return "";
  const cleaned = text
    .replace(/\*/g, '')
    .replace(/^[A-F]\s*[-.:\)\\]+\s*/gi, '')
    .trim();
  return cleaned;
};

export const exportAllLessonTestsToWord = async (
  courseTitle: string,
  lessonTitle: string,
  tests: Test[],
  questions: Question[]
) => {
  const sortedTests = [...tests].sort((a, b) => (a.order || 0) - (b.order || 0));

  const sections = sortedTests.map((test, tIdx) => {
    const questionsOfTest = questions
      .filter(q => q.testId === test.id)
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    const children: any[] = [];

    // Title Page for the Exam
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: tIdx > 0,
        children: [
          new TextRun({
            text: `SIRÇA AKADEMİ - ${lessonTitle.toUpperCase()}`,
            bold: true,
            color: "1A202C",
            size: 32,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: test.title.toUpperCase(),
            bold: true,
            color: "2B6CB0",
            size: 24,
          }),
        ],
        spacing: { after: 400 },
      })
    );

    if (questionsOfTest.length === 0) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: "Bu denemede henüz soru bulunmamaktadır.",
              italics: true,
              size: 24,
            }),
          ],
        })
      );
    } else {
      // Questions
      questionsOfTest.forEach((q, idx) => {
        children.push(
          new Paragraph({
            keepNext: true,
            alignment: AlignmentType.JUSTIFIED,
            children: [
              new TextRun({
                text: `${idx + 1}. `,
                bold: true,
                size: 24,
              }),
              ...parseToTextRuns(q.text, 24),
            ],
            spacing: { before: 300, after: 150 },
          })
        );

        // Options
        q.options.forEach((opt, oIdx) => {
          children.push(
            new Paragraph({
              keepNext: oIdx < q.options.length - 1,
              alignment: AlignmentType.JUSTIFIED,
              children: [
                new TextRun({
                  text: `      ${String.fromCharCode(65 + oIdx)}) `,
                  bold: true,
                  size: 24,
                }),
                ...parseToTextRuns(cleanOptionTextForWord(opt), 24),
              ],
              spacing: { after: 100 },
            })
          );
        });
      });

      // Answer Key Section
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          pageBreakBefore: true,
          children: [
            new TextRun({
              text: `${test.title.toUpperCase()} CEVAP ANAHTARI`,
              bold: true,
              color: "1A202C",
              size: 28,
            }),
          ],
          spacing: { before: 200, after: 300 },
        })
      );

      // Answer Key Grid Table (10 columns)
      const rows: TableRow[] = [];
      const colsCount = 10;
      const totalQs = questionsOfTest.length;
      
      for (let i = 0; i < totalQs; i += colsCount) {
        const rowCellsNum: TableCell[] = [];
        const rowCellsAns: TableCell[] = [];
        
        for (let j = 0; j < colsCount; j++) {
          const qIdx = i + j;
          if (qIdx < totalQs) {
            const q = questionsOfTest[qIdx];
            rowCellsNum.push(
              new TableCell({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: `${qIdx + 1}`,
                        bold: true,
                        size: 20,
                      }),
                    ],
                  }),
                ],
                shading: {
                  fill: "EDF2F7",
                  type: ShadingType.CLEAR,
                  color: "auto",
                },
              })
            );
            rowCellsAns.push(
              new TableCell({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: String.fromCharCode(65 + q.correctAnswer),
                        bold: true,
                        size: 20,
                      }),
                    ],
                  }),
                ],
              })
            );
          } else {
            rowCellsNum.push(new TableCell({ children: [new Paragraph({ text: "" })] }));
            rowCellsAns.push(new TableCell({ children: [new Paragraph({ text: "" })] }));
          }
        }
        
        rows.push(new TableRow({ children: rowCellsNum }));
        rows.push(new TableRow({ children: rowCellsAns }));
        
        if (i + colsCount < totalQs) {
          const spacerCells = Array(colsCount).fill(null).map(() => 
            new TableCell({ 
              children: [new Paragraph({ text: "" })],
              shading: { fill: "FFFFFF" }
            })
          );
          rows.push(new TableRow({ children: spacerCells }));
        }
      }

      children.push(
        new Table({
          rows,
          width: {
            size: 100,
            type: WidthType.PERCENTAGE,
          },
        }),
        new Paragraph({ text: "", spacing: { after: 400 } })
      );

      // Explanations Section
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          pageBreakBefore: true,
          children: [
            new TextRun({
              text: `${test.title.toUpperCase()} ÇÖZÜMLERİ`,
              bold: true,
              color: "2B6CB0",
              size: 28,
            }),
          ],
          spacing: { before: 200, after: 300 },
        })
      );

      questionsOfTest.forEach((q, idx) => {
        children.push(
          new Paragraph({
            keepNext: true,
            children: [
              new TextRun({
                text: `Soru ${idx + 1}: `,
                bold: true,
                color: "2D3748",
                size: 22,
              }),
              ...parseToTextRuns(q.text, 22),
            ],
            spacing: { before: 200, after: 100 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `Doğru Cevap: `,
                bold: true,
                size: 20,
              }),
              new TextRun({
                text: `${String.fromCharCode(65 + q.correctAnswer)} şıkkı`,
                bold: true,
                color: "38A169",
                size: 20,
              }),
            ],
            spacing: { after: 100 },
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            children: [
              new TextRun({
                text: `Çözüm ve Sınav Notu: `,
                bold: true,
                size: 20,
                color: "4A5568",
              }),
              ...parseToTextRuns(q.explanation || "Çözüm ve açıklama bulunmamaktadır.", 20),
            ],
            spacing: { after: 300 },
          })
        );
      });
    }

    return {
      properties: {},
      children,
    };
  });

  const doc = new Document({
    sections,
  });

  const blob = await Packer.toBlob(doc);
  const fileName = `${lessonTitle.replace(/\s+/g, '_')}_Denemeler.docx`;
  saveAs(blob, fileName);
};

export const printAllLessonTests = (
  courseTitle: string,
  lessonTitle: string,
  tests: Test[],
  questions: Question[]
) => {
  const sortedTests = [...tests].sort((a, b) => (a.order || 0) - (b.order || 0));

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="tr">
    <head>
      <meta charset="UTF-8">
      <title>${lessonTitle} - Tüm Denemeler</title>
      <style>
        .watermark {
          position: fixed;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%) rotate(-35deg);
          font-size: 85px;
          color: rgba(26, 32, 44, 0.035) !important;
          font-weight: 900;
          pointer-events: none;
          white-space: nowrap;
          z-index: -9999;
          user-select: none;
          -webkit-user-select: none;
          text-transform: uppercase;
          letter-spacing: 0.22em;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');
        
        body {
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
          color: #1a202c;
          line-height: 1.5;
          margin: 0;
          padding: 0;
          background: #fff;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }

        @media print {
          @page {
            size: A4;
            margin: 15mm 15mm 15mm 15mm;
          }
          body {
            background: #fff;
          }
          .exam-section {
            page-break-before: always !important;
          }
          .exam-section:first-child {
            page-break-before: avoid !important;
          }
          .solutions-section {
            page-break-before: always !important;
          }
          .answer-key-section {
            page-break-before: always !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }

        .exam-section {
          page-break-before: always;
          margin-bottom: 50px;
        }
        .exam-section:first-child {
          page-break-before: avoid;
        }

        .header {
          text-align: center;
          margin-bottom: 30px;
          border-bottom: 2px solid #2b6cb0;
          padding-bottom: 12px;
        }
        .header h1 {
          color: #1a202c;
          margin: 0 0 4px 0;
          font-size: 20px;
          text-transform: uppercase;
          font-weight: 900;
          letter-spacing: -0.02em;
        }
        .header h2 {
          color: #2b6cb0;
          margin: 0 0 8px 0;
          font-size: 15px;
          text-transform: uppercase;
          font-weight: 800;
        }
        .header p {
          color: #718096;
          margin: 0;
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .columns-layout {
          column-count: 2;
          column-gap: 28px;
          column-rule: 0.5px solid #e2e8f0;
          text-align: justify;
        }

        .question-card {
          margin-bottom: 22px;
          break-inside: avoid;
          -webkit-column-break-inside: avoid;
          page-break-inside: avoid;
          font-size: 11.5px;
        }
        
        .question-title {
          font-weight: 600;
          margin-bottom: 8px;
        }
        .question-num {
          font-weight: 900;
          margin-right: 4px;
        }

        .options-list {
          list-style: none;
          padding: 0;
          margin: 0 0 0 12px;
        }
        .option-item {
          display: flex;
          align-items: flex-start;
          margin-bottom: 5px;
        }
        .option-letter {
          font-weight: 900;
          margin-right: 6px;
          flex-shrink: 0;
          color: #4a5568;
        }
        .option-text {
          flex-grow: 1;
        }

        /* Format tags styling conforming to Rule 6 */
        b, strong { font-weight: 800; }
        u { text-decoration: underline; }

        /* Answer Key Style */
        .answer-key-section {
          page-break-before: always;
          margin-top: 40px;
          padding: 20px;
          background: #f7fafc;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
        }
        .answer-key-title {
          text-align: center;
          color: #1a202c;
          font-size: 15px;
          font-weight: 950;
          margin-bottom: 15px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }
        .keys-grid {
          display: grid;
          grid-template-columns: repeat(10, 1fr);
          gap: 6px;
        }
        .key-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 4px 6px;
          background: #fff;
          border: 1px solid #cbd5e0;
          border-radius: 4px;
          font-size: 10px;
        }
        .key-num {
          color: #718096;
          font-weight: 600;
        }
        .key-letter {
          font-weight: 900;
          color: #1a202c;
        }

        /* Solutions Style */
        .solutions-section {
          page-break-before: always;
          margin-top: 40px;
        }
        .solutions-header-title {
          text-align: center;
          color: #2b6cb0;
          font-size: 16px;
          font-weight: 900;
          margin-bottom: 25px;
          text-transform: uppercase;
          border-bottom: 2px dashed #90cdf4;
          padding-bottom: 10px;
        }
        .solution-card {
          margin-bottom: 24px;
          page-break-inside: avoid;
          font-size: 11px;
          border-bottom: 1px solid #edf2f7;
          padding-bottom: 15px;
        }
        .solution-question-text {
          font-weight: 600;
          margin-bottom: 8px;
          color: #2d3748;
        }
        .solution-answer-row {
          font-weight: 700;
          color: #38a169;
          margin-bottom: 8px;
        }
        .solution-explanation-box {
          background: #f7fafc;
          border-left: 3px solid #cbd5e0;
          padding: 8px 12px;
          color: #4a5568;
          text-align: justify;
        }
      </style>
    </head>
    <body onload="setTimeout(() => window.print(), 800)">
      <div class="watermark">SIRÇA AKADEMİ</div>
      <div class="content-wrapper" style="position: relative; z-index: 10; background: transparent;">
      ${sortedTests.map((test) => {
        const questionsOfTest = questions
          .filter(q => q.testId === test.id)
          .sort((a, b) => (a.order || 0) - (b.order || 0));

        if (questionsOfTest.length === 0) return '';

        return `
          <div class="exam-section">
            <div class="header">
              <h1>SIRÇA AKADEMİ - ${lessonTitle.toUpperCase()}</h1>
              <h2>${test.title.toUpperCase()}</h2>
              <p>ETKİLEŞİMLİ TEST PLATFORMU • TOPLU SINAV KÜLLİYATI</p>
            </div>

            <div class="columns-layout">
              ${questionsOfTest.map((q, idx) => `
                <div class="question-card">
                  <div class="question-title">
                    <span class="question-num">${idx + 1}.</span>
                    <span>${q.text}</span>
                  </div>
                  <ul class="options-list">
                    ${q.options.map((opt, oIdx) => `
                      <li class="option-item">
                        <span class="option-letter">${String.fromCharCode(65 + oIdx)})</span>
                        <span class="option-text">${opt}</span>
                      </li>
                    `).join('')}
                  </ul>
                </div>
              `).join('')}
            </div>

            <div class="answer-key-section">
              <div class="answer-key-title">${test.title.toUpperCase()} CEVAP ANAHTARI</div>
              <div class="keys-grid">
                ${questionsOfTest.map((q, idx) => `
                  <div class="key-item">
                    <span class="key-num">${idx + 1}</span>
                    <span class="key-letter">${String.fromCharCode(65 + q.correctAnswer)}</span>
                  </div>
                `).join('')}
              </div>
            </div>

            <div class="solutions-section">
              <div class="solutions-header-title">${test.title.toUpperCase()} ÇÖZÜMLERİ VE SINAV NOTLARI</div>
              ${questionsOfTest.map((q, idx) => `
                <div class="solution-card">
                  <div class="solution-question-text">
                    <b>Soru ${idx + 1}:</b> ${q.text}
                  </div>
                  <div class="solution-answer-row">
                    Doğru Cevap: ${String.fromCharCode(65 + q.correctAnswer)} Şıkkı
                  </div>
                  <div class="solution-explanation-box">
                    <b>Çözüm Notu:</b> ${q.explanation || "Açıklama bulunmamaktadır."}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }).join('')}
      </div>
    </body>
    </html>
  `;

  printHtmlInIframe(htmlContent);
};

export const exportAllLessonTestsToPDF = async (
  courseTitle: string,
  lessonTitle: string,
  tests: Test[],
  questions: Question[]
) => {
  const doc = new jsPDF();
  const fontFamily = await configureDocFont(doc);
  let yPos = 25;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  const contentWidth = pageWidth - (margin * 2);

  const drawWatermarkLocal = () => drawPDFWatermark(doc, fontFamily);

  // Draw watermark on Page 1 first
  drawWatermarkLocal();

  const checkPageBreak = (neededHeight: number) => {
    if (yPos + neededHeight > pageHeight - 25) {
      doc.addPage();
      drawWatermarkLocal();
      yPos = 25;
      return true;
    }
    return false;
  };

  const sortedTests = [...tests].sort((a, b) => (a.order || 0) - (b.order || 0));

  sortedTests.forEach((test, testIdx) => {
    const questionsOfTest = questions
      .filter(q => q.testId === test.id)
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    if (questionsOfTest.length === 0) return;

    if (testIdx > 0 || yPos > 25) {
      doc.addPage();
      drawWatermarkLocal();
      yPos = 25;
    }

    doc.setFont(fontFamily, "bold");
    doc.setFontSize(13);
    doc.setTextColor(26, 32, 44);
    const heading = pdfText(`SIRÇA AKADEMİ - ${courseTitle.toUpperCase()}`, fontFamily);
    doc.text(heading, pageWidth / 2, yPos, { align: 'center' });
    yPos += 6;

    doc.setFontSize(11);
    doc.setTextColor(43, 108, 176);
    const subHeading = pdfText(`${lessonTitle.toUpperCase()} - ${test.title.toUpperCase()}`, fontFamily);
    doc.text(subHeading, pageWidth / 2, yPos, { align: 'center' });
    yPos += 12;

    questionsOfTest.forEach((q, idx) => {
      // Explicit styling before calculations to make splitTextToSize accurate
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);

      const qText = pdfText(q.text, fontFamily);
      const qNum = `${idx + 1}. `;
      const qLines = doc.splitTextToSize(qNum + qText, contentWidth);
      const qHeight = qLines.length * 5;

      doc.setFont(fontFamily, "normal");
      doc.setFontSize(10);
      const optionsLines: string[][] = [];
      let totalOptionsHeight = 0;
      q.options.forEach((opt, oIdx) => {
        const optText = `   ${String.fromCharCode(65 + oIdx)}) ${pdfText(opt, fontFamily)}`;
        const lines = doc.splitTextToSize(optText, contentWidth);
        optionsLines.push(lines);
        totalOptionsHeight += lines.length * 5;
      });

      checkPageBreak(qHeight + totalOptionsHeight + 10);

      // Explicit styling post-pagebreak safety
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      yPos = drawJustifiedText(doc, qNum + qText, margin, yPos, contentWidth, fontFamily, 5);
      yPos += 2;

      // Explicit styling before drawing options
      doc.setFont(fontFamily, "normal");
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      q.options.forEach((opt, oIdx) => {
        const optText = `   ${String.fromCharCode(65 + oIdx)}) ${pdfText(opt, fontFamily)}`;
        yPos = drawJustifiedText(doc, optText, margin, yPos, contentWidth, fontFamily, 5);
      });
      yPos += 3;
    });

    doc.addPage();
    drawWatermarkLocal();
    yPos = 25;

    doc.setFont(fontFamily, "bold");
    doc.setFontSize(12);
    doc.setTextColor(26, 32, 44);
    const ansKeyTitle = pdfText(`${test.title.toUpperCase()} CEVAP ANAHTARI`, fontFamily);
    doc.text(ansKeyTitle, pageWidth / 2, yPos, { align: 'center' });
    yPos += 15;

    let xPos = margin;
    const colWidth = contentWidth / 5;
    
    doc.setFontSize(10);
    questionsOfTest.forEach((q, idx) => {
      if (idx > 0 && idx % 5 === 0) {
        yPos += 8;
        xPos = margin;
      }
      doc.setFont(fontFamily, "bold");
      doc.text(`${idx + 1}:`, xPos, yPos);
      doc.setFont(fontFamily, "normal");
      doc.text(` ${String.fromCharCode(65 + q.correctAnswer)}`, xPos + 8, yPos);
      xPos += colWidth;
    });
    yPos += 15;

    doc.addPage();
    drawWatermarkLocal();
    yPos = 25;

    doc.setFont(fontFamily, "bold");
    doc.setFontSize(11);
    doc.setTextColor(43, 108, 176);
    const solutionsTitleText = pdfText(`${test.title.toUpperCase()} ÇÖZÜMLERİ VE SINAV NOTLARI`, fontFamily);
    doc.text(solutionsTitleText, pageWidth / 2, yPos, { align: 'center' });
    yPos += 15;

    questionsOfTest.forEach((q, idx) => {
      const qText = pdfText(q.text, fontFamily);
      const ansLetter = String.fromCharCode(65 + q.correctAnswer);
      const explanation = pdfText(q.explanation || "Açıklama bulunmamaktadır.", fontFamily);

      // Explicit styling before calculations to make splitTextToSize accurate
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10);
      const itemLines = doc.splitTextToSize(`Soru ${idx + 1}: ${qText}`, contentWidth);

      doc.setFont(fontFamily, "normal");
      doc.setFontSize(10);
      const expLines = doc.splitTextToSize(explanation, contentWidth);

      const needed = (itemLines.length * 5) + 5 + 5 + (expLines.length * 5) + 12;
      checkPageBreak(needed);

      // Explicit styling post-pagebreak safety
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10);
      doc.setTextColor(45, 55, 72);
      yPos = drawJustifiedText(doc, `Soru ${idx + 1}: ${qText}`, margin, yPos, contentWidth, fontFamily, 5);
      yPos += 2;

      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10);
      doc.setTextColor(56, 161, 105);
      const correctAnsText = pdfText(`Doğru Cevap: ${ansLetter} Şıkkı`, fontFamily);
      yPos = drawJustifiedText(doc, correctAnsText, margin, yPos, contentWidth, fontFamily, 5);

      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10);
      doc.setTextColor(74, 85, 104);
      const solutionHeader = pdfText("Çözüm ve Açıklama:", fontFamily);
      yPos = drawJustifiedText(doc, solutionHeader, margin, yPos, contentWidth, fontFamily, 5);

      doc.setFont(fontFamily, "normal");
      doc.setFontSize(10);
      doc.setTextColor(74, 85, 104);
      yPos = drawJustifiedText(doc, explanation, margin, yPos, contentWidth, fontFamily, 5);
      yPos += 8;
    });
  });

  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);

    doc.setFont(fontFamily, "bold");
    doc.setFontSize(8);
    doc.setTextColor(160, 160, 160);
    const headerFooterText = pdfText("SIRÇA AKADEMİ • ÖZEL SINAV KÜLLİYATI", fontFamily);
    doc.text(headerFooterText, pageWidth - 20, 11, { align: "right" });
    doc.setDrawColor(210, 210, 210);
    doc.setLineWidth(0.2);
    doc.line(20, 14, pageWidth - 20, 14);

    doc.setFont(fontFamily, "normal");
    const pageNumText = pdfText(`Sayfa ${i} / ${pageCount}`, fontFamily);
    doc.text(pageNumText, pageWidth / 2, pageHeight - 10, { align: "center" });
  }

  doc.save(`${lessonTitle.replace(/\s+/g, '_')}_Denemeler.pdf`);
};

export const handleBulkLessonExport = async (
  courseId: string,
  lessonId: string,
  lessonTitle: string,
  courseTitle: string,
  format: 'word' | 'pdf',
  onLoadingChange?: (loading: boolean) => void
) => {
  if (onLoadingChange) onLoadingChange(true);
  try {
    const testsRes = await getDocs(query(collection(db, 'courses', courseId, 'lessons', lessonId, 'tests'), limit(150)));
    const testsData = testsRes.docs.map(d => ({ id: d.id, ...d.data() } as Test));

    const questionsRes = await getDocs(query(collection(db, 'courses', courseId, 'lessons', lessonId, 'questions'), limit(1500)));
    const questionsData = questionsRes.docs.map(d => ({ id: d.id, ...d.data() } as Question));

    if (testsData.length === 0) {
      alert("Bu konuya ait henüz deneme sınavı bulunamadı.");
      return;
    }

    if (format === 'word') {
      await exportAllLessonTestsToWord(courseTitle, lessonTitle, testsData, questionsData);
    } else {
      await exportAllLessonTestsToPDF(courseTitle, lessonTitle, testsData, questionsData);
    }
  } catch (err) {
    console.error("Bulk export error:", err);
    alert("Külliyat indirilirken bir hata oluştu. Lütfen tekrar deneyin.");
  } finally {
    if (onLoadingChange) onLoadingChange(false);
  }
};

export const exportCompoundLessonToWord = async (
  courseTitle: string,
  parentLessonTitle: string,
  packs: { lessonTitle: string; tests: Test[]; questions: Question[] }[]
) => {
  const sections: any[] = [];

  packs.forEach((pack) => {
    const { lessonTitle, tests, questions } = pack;
    const sortedTests = [...tests].sort((a, b) => (a.order || 0) - (b.order || 0));

    sortedTests.forEach((test) => {
      const questionsOfTest = questions
        .filter(q => q.testId === test.id)
        .sort((a, b) => (a.order || 0) - (b.order || 0));

      const children: any[] = [];

      const header = new Header({
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [
              new TextRun({
                text: "SIRÇA AKADEMİ • ÖZEL SINAV KÜLLİYATI",
                color: "D1D5DB",
                size: 16,
                bold: true,
              }),
            ],
          }),
        ],
      });

      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          pageBreakBefore: true,
          children: [
            new TextRun({
              text: `SIRÇA AKADEMİ - ${parentLessonTitle.toUpperCase()}`,
              bold: true,
              color: "1A202C",
              size: 32,
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: `${lessonTitle.toUpperCase()} - ${test.title.toUpperCase()}`,
              bold: true,
              color: "2B6CB0",
              size: 24,
            }),
          ],
          spacing: { after: 400 },
        })
      );

      if (questionsOfTest.length === 0) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: "Bu denemede henüz soru bulunmamaktadır.",
                italics: true,
                size: 24,
              }),
            ],
          })
        );
      } else {
        questionsOfTest.forEach((q, idx) => {
          children.push(
            new Paragraph({
              keepNext: true,
              alignment: AlignmentType.JUSTIFIED,
              children: [
                new TextRun({
                  text: `${idx + 1}. `,
                  bold: true,
                  size: 24,
                }),
                ...parseToTextRuns(q.text, 24),
              ],
              spacing: { before: 300, after: 150 },
            })
          );

          q.options.forEach((opt, oIdx) => {
            children.push(
              new Paragraph({
                keepNext: oIdx < q.options.length - 1,
                alignment: AlignmentType.JUSTIFIED,
                children: [
                  new TextRun({
                    text: `      ${String.fromCharCode(65 + oIdx)}) `,
                    bold: true,
                    size: 24,
                  }),
                  ...parseToTextRuns(cleanOptionTextForWord(opt), 24),
                ],
                spacing: { after: 100 },
              })
            );
          });
        });

        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: true,
            children: [
              new TextRun({
                text: `${lessonTitle.toUpperCase()} - ${test.title.toUpperCase()} CEVAP ANAHTARI`,
                bold: true,
                color: "1A202C",
                size: 28,
              }),
            ],
            spacing: { before: 200, after: 300 },
          })
        );

        const rows: TableRow[] = [];
        const colsCount = 10;
        const totalQs = questionsOfTest.length;
        
        for (let i = 0; i < totalQs; i += colsCount) {
          const rowCellsNum: TableCell[] = [];
          const rowCellsAns: TableCell[] = [];
          
          for (let j = 0; j < colsCount; j++) {
            const qIdx = i + j;
            if (qIdx < totalQs) {
              const q = questionsOfTest[qIdx];
              rowCellsNum.push(
                new TableCell({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: `${qIdx + 1}`,
                          bold: true,
                          size: 20,
                        }),
                      ],
                    }),
                  ],
                  shading: {
                    fill: "EDF2F7",
                    type: ShadingType.CLEAR,
                    color: "auto",
                  },
                })
              );
              rowCellsAns.push(
                new TableCell({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: String.fromCharCode(65 + q.correctAnswer),
                          bold: true,
                          size: 20,
                        }),
                      ],
                    }),
                  ],
                })
              );
            } else {
              rowCellsNum.push(new TableCell({ children: [new Paragraph({ text: "" })] }));
              rowCellsAns.push(new TableCell({ children: [new Paragraph({ text: "" })] }));
            }
          }
          
          rows.push(new TableRow({ children: rowCellsNum }));
          rows.push(new TableRow({ children: rowCellsAns }));
          
          if (i + colsCount < totalQs) {
            const spacerCells = Array(colsCount).fill(null).map(() => 
              new TableCell({ 
                children: [new Paragraph({ text: "" })],
                shading: { fill: "FFFFFF" }
              })
            );
            rows.push(new TableRow({ children: spacerCells }));
          }
        }

        children.push(
          new Table({
            rows,
            width: {
              size: 100,
              type: WidthType.PERCENTAGE,
            },
          }),
          new Paragraph({ text: "", spacing: { after: 400 } })
        );

        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: true,
            children: [
              new TextRun({
                text: `${lessonTitle.toUpperCase()} - ${test.title.toUpperCase()} ÇÖZÜMLERİ`,
                bold: true,
                color: "2B6CB0",
                size: 28,
              }),
            ],
            spacing: { before: 200, after: 300 },
          })
        );

        questionsOfTest.forEach((q, idx) => {
          children.push(
            new Paragraph({
              keepNext: true,
              children: [
                new TextRun({
                  text: `Soru ${idx + 1}: `,
                  bold: true,
                  color: "2D3748",
                  size: 22,
                }),
                ...parseToTextRuns(q.text, 22),
              ],
              spacing: { before: 200, after: 100 },
            }),
            new Paragraph({
              children: [
                new TextRun({
                  text: `Doğru Cevap: `,
                  bold: true,
                  size: 20,
                }),
                new TextRun({
                  text: `${String.fromCharCode(65 + q.correctAnswer)} şıkkı`,
                  bold: true,
                  color: "38A169",
                  size: 20,
                }),
              ],
              spacing: { after: 100 },
            }),
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              children: [
                new TextRun({
                  text: `Çözüm ve Sınav Notu: `,
                  bold: true,
                  size: 20,
                  color: "4A5568",
                }),
                ...parseToTextRuns(q.explanation || "Çözüm ve açıklama bulunmamaktadır.", 20),
              ],
              spacing: { after: 300 },
            })
          );
        });
      }

      sections.push({
        headers: {
          default: header,
        },
        properties: {},
        children,
      });
    });
  });

  const doc = new Document({
    sections,
  });

  const blob = await Packer.toBlob(doc);
  const fileName = `${parentLessonTitle.replace(/\s+/g, '_')}_Kulliyat.docx`;
  saveAs(blob, fileName);
};

export const printCompoundLessonTests = (
  courseTitle: string,
  parentLessonTitle: string,
  packs: { lessonTitle: string; tests: Test[]; questions: Question[] }[]
) => {
  const htmlContent = `
    <!DOCTYPE html>
    <html lang="tr">
    <head>
      <meta charset="UTF-8">
      <title>${parentLessonTitle} - Tüm Denemeler Sınav Külliyatı</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');
        
        body {
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
          color: #1a202c;
          line-height: 1.5;
          margin: 0;
          padding: 0;
          background: #fff;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }

        @media print {
          @page {
            size: A4;
            margin: 15mm 15mm 15mm 15mm;
          }
          body {
            background: #fff;
          }
          .exam-section {
            page-break-before: always !important;
          }
          .solutions-section {
            page-break-before: always !important;
          }
          .answer-key-section {
            page-break-before: always !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .watermark {
            display: block !important;
          }
        }

        .exam-section {
          page-break-before: always;
          margin-bottom: 50px;
        }

        .header {
          text-align: center;
          margin-bottom: 30px;
          border-bottom: 2px solid #2b6cb0;
          padding-bottom: 12px;
          position: relative;
        }
        .header h1 {
          color: #1a202c;
          margin: 0 0 4px 0;
          font-size: 20px;
          text-transform: uppercase;
          font-weight: 900;
          letter-spacing: -0.02em;
        }
        .header h2 {
          color: #2b6cb0;
          margin: 0 0 8px 0;
          font-size: 15px;
          text-transform: uppercase;
          font-weight: 800;
        }
        .header p {
          color: #718096;
          margin: 0;
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .columns-layout {
          column-count: 2;
          column-gap: 28px;
          column-rule: 0.5px solid #e2e8f0;
          text-align: justify;
        }

        .question-card {
          margin-bottom: 22px;
          break-inside: avoid;
          -webkit-column-break-inside: avoid;
          page-break-inside: avoid;
          font-size: 11.5px;
        }
        
        .question-title {
          font-weight: 600;
          margin-bottom: 8px;
        }
        .question-num {
          font-weight: 950;
          margin-right: 4px;
        }

        .options-list {
          list-style: none;
          padding: 0;
          margin: 0 0 0 12px;
        }
        .option-item {
          display: flex;
          align-items: flex-start;
          margin-bottom: 5px;
        }
        .option-letter {
          font-weight: 950;
          margin-right: 6px;
          flex-shrink: 0;
          color: #4a5568;
        }
        .option-text {
          flex-grow: 1;
        }

        /* Format tags styling conforming to Rule 6 */
        b, strong { font-weight: 800; }
        u { text-decoration: underline; }

        .answer-key-section {
          page-break-before: always;
          margin-top: 40px;
          padding: 20px;
          background: #f7fafc;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
        }
        .answer-key-title {
          text-align: center;
          color: #1a202c;
          font-size: 15px;
          font-weight: 950;
          margin-bottom: 15px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }
        .keys-grid {
          display: grid;
          grid-template-columns: repeat(10, 1fr);
          gap: 6px;
        }
        .key-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 4px 6px;
          background: #fff;
          border: 1px solid #cbd5e0;
          border-radius: 4px;
          font-size: 10px;
        }
        .key-num {
          color: #718096;
          font-weight: 600;
        }
        .key-letter {
          font-weight: 950;
          color: #1a202c;
        }

        .solutions-section {
          page-break-before: always;
          margin-top: 40px;
        }
        .solutions-header-title {
          text-align: center;
          color: #2b6cb0;
          font-size: 16px;
          font-weight: 900;
          margin-bottom: 25px;
          text-transform: uppercase;
          border-bottom: 2px dashed #90cdf4;
          padding-bottom: 10px;
        }
        .solution-card {
          margin-bottom: 24px;
          page-break-inside: avoid;
          font-size: 11px;
          border-bottom: 1px solid #edf2f7;
          padding-bottom: 15px;
        }
        .solution-question-text {
          font-weight: 600;
          margin-bottom: 8px;
          color: #2d3748;
        }
        .solution-answer-row {
          font-weight: 700;
          color: #38a169;
          margin-bottom: 8px;
        }
        .solution-explanation-box {
          background: #f7fafc;
          border-left: 3px solid #cbd5e0;
          padding: 8px 12px;
          color: #4a5568;
          text-align: justify;
        }

        .watermark {
          position: fixed;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%) rotate(-35deg);
          font-size: 85px;
          color: rgba(26, 32, 44, 0.035) !important;
          font-weight: 900;
          pointer-events: none;
          white-space: nowrap;
          z-index: -9999;
          user-select: none;
          -webkit-user-select: none;
          text-transform: uppercase;
          letter-spacing: 0.22em;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
      </style>
    </head>
    <body onload="setTimeout(() => window.print(), 800)">
      <div class="watermark">SIRÇA AKADEMİ</div>
      <div class="content-wrapper" style="position: relative; z-index: 10; background: transparent;">

      ${packs.map((pack) => {
        const { lessonTitle, tests, questions } = pack;
        const sortedTests = [...tests].sort((a, b) => (a.order || 0) - (b.order || 0));

        return sortedTests.map((test) => {
          const questionsOfTest = questions
            .filter(q => q.testId === test.id)
            .sort((a, b) => (a.order || 0) - (b.order || 0));

          if (questionsOfTest.length === 0) return '';

          return `
            <div class="exam-section">
              <div class="header">
                <h1>SIRÇA AKADEMİ - ${parentLessonTitle.toUpperCase()}</h1>
                <h2>${lessonTitle.toUpperCase()} - ${test.title.toUpperCase()}</h2>
                <p>ETKİLEŞİMLİ TEST PLATFORMU • SINAV KÜLLİYATI</p>
              </div>

              <div class="columns-layout">
                ${questionsOfTest.map((q, idx) => `
                  <div class="question-card">
                    <div class="question-title">
                      <span class="question-num">${idx + 1}.</span>
                      <span>${q.text}</span>
                    </div>
                    <ul class="options-list">
                      ${q.options.map((opt, oIdx) => `
                        <li class="option-item">
                          <span class="option-letter">${String.fromCharCode(65 + oIdx)})</span>
                          <span class="option-text">${opt}</span>
                        </li>
                      `).join('')}
                    </ul>
                  </div>
                `).join('')}
              </div>

              <div class="answer-key-section">
                <div class="answer-key-title">${lessonTitle.toUpperCase()} CEVAP ANAHTARI</div>
                <div class="keys-grid">
                  ${questionsOfTest.map((q, idx) => `
                    <div class="key-item">
                      <span class="key-num">${idx + 1}</span>
                      <span class="key-letter">${String.fromCharCode(65 + q.correctAnswer)}</span>
                    </div>
                  `).join('')}
                </div>
              </div>

              <div class="solutions-section">
                <div class="solutions-header-title">${lessonTitle.toUpperCase()} ÇÖZÜMLERİ VE SINAV NOTLARI</div>
                ${questionsOfTest.map((q, idx) => `
                  <div class="solution-card">
                    <div class="solution-question-text">
                      <b>Soru ${idx + 1}:</b> ${q.text}
                    </div>
                    <div class="solution-answer-row">
                      Doğru Cevap: ${String.fromCharCode(65 + q.correctAnswer)} Şıkkı
                    </div>
                    <div class="solution-explanation-box">
                      <b>Çözüm Notu:</b> ${q.explanation || "Açıklama bulunmamaktadır."}
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }).join('');
      }).join('')}
      </div>
    </body>
    </html>
  `;

  printHtmlInIframe(htmlContent);
};

export const exportCompoundLessonToPDF = async (
  courseTitle: string,
  parentLessonTitle: string,
  packs: { lessonTitle: string; tests: Test[]; questions: Question[] }[]
) => {
  const doc = new jsPDF();
  const fontFamily = await configureDocFont(doc);
  let yPos = 25;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  const contentWidth = pageWidth - (margin * 2);

  const drawWatermarkLocal = () => drawPDFWatermark(doc, fontFamily);

  // Draw watermark on Page 1 first
  drawWatermarkLocal();

  const checkPageBreak = (neededHeight: number) => {
    if (yPos + neededHeight > pageHeight - 25) {
      doc.addPage();
      drawWatermarkLocal();
      yPos = 25;
      return true;
    }
    return false;
  };

  packs.forEach((pack, packIdx) => {
    const { lessonTitle, tests, questions } = pack;
    const sortedTests = [...tests].sort((a, b) => (a.order || 0) - (b.order || 0));

    sortedTests.forEach((test, testIdx) => {
      const questionsOfTest = questions
        .filter(q => q.testId === test.id)
        .sort((a, b) => (a.order || 0) - (b.order || 0));

      if (questionsOfTest.length === 0) return;

      if (packIdx > 0 || testIdx > 0 || yPos > 25) {
        doc.addPage();
        drawWatermarkLocal();
        yPos = 25;
      }

      doc.setFont(fontFamily, "bold");
      doc.setFontSize(13);
      doc.setTextColor(26, 32, 44);
      const heading = pdfText(`SIRÇA AKADEMİ - ${courseTitle.toUpperCase()}`, fontFamily);
      doc.text(heading, pageWidth / 2, yPos, { align: 'center' });
      yPos += 6;

      doc.setFontSize(11);
      doc.setTextColor(43, 108, 176);
      const subHeading = pdfText(`${lessonTitle.toUpperCase()} - ${test.title.toUpperCase()}`, fontFamily);
      doc.text(subHeading, pageWidth / 2, yPos, { align: 'center' });
      yPos += 12;

      questionsOfTest.forEach((q, idx) => {
        // Explicit styling before calculations to make splitTextToSize accurate
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(10);
        doc.setTextColor(0, 0, 0);

        const qText = pdfText(q.text, fontFamily);
        const qNum = `${idx + 1}. `;
        const qLines = doc.splitTextToSize(qNum + qText, contentWidth);
        const qHeight = qLines.length * 5;

        doc.setFont(fontFamily, "normal");
        doc.setFontSize(10);
        const optionsLines: string[][] = [];
        let totalOptionsHeight = 0;
        q.options.forEach((opt, oIdx) => {
          const optText = `   ${String.fromCharCode(65 + oIdx)}) ${pdfText(opt, fontFamily)}`;
          const lines = doc.splitTextToSize(optText, contentWidth);
          optionsLines.push(lines);
          totalOptionsHeight += lines.length * 5;
        });

        checkPageBreak(qHeight + totalOptionsHeight + 10);

        // Explicit styling post-pagebreak safety
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(10);
        doc.setTextColor(0, 0, 0);
        yPos = drawJustifiedText(doc, qNum + qText, margin, yPos, contentWidth, fontFamily, 5);
        yPos += 2;

        // Explicit styling before options
        doc.setFont(fontFamily, "normal");
        doc.setFontSize(10);
        doc.setTextColor(0, 0, 0);
        q.options.forEach((opt, oIdx) => {
          const optText = `   ${String.fromCharCode(65 + oIdx)}) ${pdfText(opt, fontFamily)}`;
          yPos = drawJustifiedText(doc, optText, margin, yPos, contentWidth, fontFamily, 5);
        });
        yPos += 3;
      });

      doc.addPage();
      drawWatermarkLocal();
      yPos = 25;

      doc.setFont(fontFamily, "bold");
      doc.setFontSize(12);
      doc.setTextColor(26, 32, 44);
      const ansKeyTitle = pdfText(`${test.title.toUpperCase()} CEVAP ANAHTARI`, fontFamily);
      doc.text(ansKeyTitle, pageWidth / 2, yPos, { align: 'center' });
      yPos += 12;

      let xPos = margin;
      const colWidth = contentWidth / 5;
      
      doc.setFontSize(10);
      questionsOfTest.forEach((q, idx) => {
        if (idx > 0 && idx % 5 === 0) {
          yPos += 8;
          xPos = margin;
        }
        doc.setFont(fontFamily, "bold");
        doc.text(`${idx + 1}:`, xPos, yPos);
        doc.setFont(fontFamily, "normal");
        doc.text(` ${String.fromCharCode(65 + q.correctAnswer)}`, xPos + 8, yPos);
        xPos += colWidth;
      });
      yPos += 15;

      doc.addPage();
      drawWatermarkLocal();
      yPos = 25;

      doc.setFont(fontFamily, "bold");
      doc.setFontSize(11);
      doc.setTextColor(43, 108, 176);
      const solutionsHeaderTitle = pdfText(`${test.title.toUpperCase()} ÇÖZÜMLERİ VE SINAV NOTLARI`, fontFamily);
      doc.text(solutionsHeaderTitle, pageWidth / 2, yPos, { align: 'center' });
      yPos += 15;

      questionsOfTest.forEach((q, idx) => {
        const qText = pdfText(q.text, fontFamily);
        const ansLetter = String.fromCharCode(65 + q.correctAnswer);
        const explanation = pdfText(q.explanation || "Açıklama bulunmamaktadır.", fontFamily);

        // Explicit styling before calculations to make splitTextToSize accurate
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(10);
        const itemLines = doc.splitTextToSize(`Soru ${idx + 1}: ${qText}`, contentWidth);

        doc.setFont(fontFamily, "normal");
        doc.setFontSize(10);
        const expLines = doc.splitTextToSize(explanation, contentWidth);

        const needed = (itemLines.length * 5) + 5 + 5 + (expLines.length * 5) + 12;
        checkPageBreak(needed);

        // Explicit styling post-pagebreak safety
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(10);
        doc.setTextColor(45, 55, 72);
        yPos = drawJustifiedText(doc, `Soru ${idx + 1}: ${qText}`, margin, yPos, contentWidth, fontFamily, 5);
        yPos += 2;

        doc.setFont(fontFamily, "bold");
        doc.setFontSize(10);
        doc.setTextColor(56, 161, 105);
        const correctAnsText = pdfText(`Doğru Cevap: ${ansLetter} Şıkkı`, fontFamily);
        yPos = drawJustifiedText(doc, correctAnsText, margin, yPos, contentWidth, fontFamily, 5);

        doc.setFont(fontFamily, "bold");
        doc.setFontSize(10);
        doc.setTextColor(74, 85, 104);
        const solutionHeader = pdfText("Çözüm ve Açıklama:", fontFamily);
        yPos = drawJustifiedText(doc, solutionHeader, margin, yPos, contentWidth, fontFamily, 5);

        doc.setFont(fontFamily, "normal");
        doc.setFontSize(10);
        doc.setTextColor(74, 85, 104);
        yPos = drawJustifiedText(doc, explanation, margin, yPos, contentWidth, fontFamily, 5);
        yPos += 8;
      });
    });
  });

  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);

    doc.setFont(fontFamily, "bold");
    doc.setFontSize(8);
    doc.setTextColor(160, 160, 160);
    const headerFooterText = pdfText("SIRÇA AKADEMİ • ÖZEL SINAV KÜLLİYATI", fontFamily);
    doc.text(headerFooterText, pageWidth - 20, 11, { align: "right" });
    doc.setDrawColor(210, 210, 210);
    doc.setLineWidth(0.2);
    doc.line(20, 14, pageWidth - 20, 14);

    doc.setFont(fontFamily, "normal");
    const pageNumText = pdfText(`Sayfa ${i} / ${pageCount}`, fontFamily);
    doc.text(pageNumText, pageWidth / 2, pageHeight - 10, { align: "center" });
  }

  doc.save(`${parentLessonTitle.replace(/\s+/g, '_')}_Kulliyat.pdf`);
};

export const handleCompoundLessonExport = async (
  courseId: string,
  parentLessonId: string,
  parentLessonTitle: string,
  courseTitle: string,
  format: 'word' | 'pdf',
  allLessons: any[],
  onLoadingChange?: (loading: boolean) => void
) => {
  if (onLoadingChange) onLoadingChange(true);
  try {
    const children = allLessons
      .filter(l => l.parentLessonId === parentLessonId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    if (children.length === 0) {
      alert("Bu üst konuya ait henüz alt deneme sınavı bulunamadı.");
      return;
    }

    const packs: { lessonTitle: string; tests: Test[]; questions: Question[] }[] = [];

    for (const child of children) {
      const testsRes = await getDocs(query(collection(db, 'courses', courseId, 'lessons', child.id, 'tests'), limit(150)));
      const testsData = testsRes.docs.map(d => ({ id: d.id, ...d.data() } as Test));

      const questionsRes = await getDocs(query(collection(db, 'courses', courseId, 'lessons', child.id, 'questions'), limit(1500)));
      const questionsData = questionsRes.docs.map(d => ({ id: d.id, ...d.data() } as Question));

      if (testsData.length > 0) {
        packs.push({
          lessonTitle: child.title,
          tests: testsData,
          questions: questionsData,
        });
      }
    }

    if (packs.length === 0) {
      alert("Alt denemelerin hiçbirinde sınav veya soru bulunamadı.");
      return;
    }

    if (format === 'word') {
      await exportCompoundLessonToWord(courseTitle, parentLessonTitle, packs);
    } else {
      await exportCompoundLessonToPDF(courseTitle, parentLessonTitle, packs);
    }
  } catch (err) {
    console.error("Compound export error:", err);
    alert("Külliyat indirilirken bir hata oluştu. Lütfen tekrar deneyin.");
  } finally {
    if (onLoadingChange) onLoadingChange(false);
  }
};


