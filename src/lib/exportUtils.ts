import { Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType } from 'docx';
import { saveAs } from 'file-saver';
import { jsPDF } from 'jspdf';
import { Question } from '../types';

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
                text: `AHMET SIRÇA TARAFINDAN HAZIRLANAN ${headerPrefix || testTitle.toUpperCase()} SORULARI`,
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
                text: "HOCANIN DERSTE SLAYLARI ANLATIRKEN DERSTE ÇIKAR DENİLEN YERLER NOT ALINARAK HAZIRLANMIŞTIR.",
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

export const exportQuestionsToPDF = async (questions: Question[], testTitle: string, headerPrefix?: string) => {
  const doc = new jsPDF();
  
  // Set fonts and other configurations if needed
  // Note: Standard jsPDF fonts don't support Turkish characters well.
  // We'll use a very basic approach or suggest using Word for best quality.
  
  let yPos = 20;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 20;
  const contentWidth = pageWidth - (margin * 2);

  const addNewPageIfNeeded = (heightNeeded: number) => {
    const pageHeight = doc.internal.pageSize.getHeight();
    if (yPos + heightNeeded > pageHeight - 20) {
      doc.addPage();
      yPos = 20;
      return true;
    }
    return false;
  };

  // Header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(46, 117, 181);
  const titleText = `AHMET SIRÇA TARAFINDAN HAZIRLANAN ${headerPrefix || testTitle.toUpperCase()} SORULARI`;
  const titleLines = doc.splitTextToSize(titleText, contentWidth);
  titleLines.forEach((line: string) => {
    doc.text(line, pageWidth / 2, yPos, { align: 'center' });
    yPos += 7;
  });

  doc.setFontSize(10);
  const subTitle = "HOCANIN DERSTE SLAYLARI ANLATIRKEN DERSTE ÇIKAR DENİLEN YERLER NOT ALINARAK HAZIRLANMIŞTIR.";
  const subTitleLines = doc.splitTextToSize(subTitle, contentWidth);
  subTitleLines.forEach((line: string) => {
    doc.text(line, pageWidth / 2, yPos, { align: 'center' });
    yPos += 5;
  });
  
  yPos += 5;
  doc.setTextColor(100, 100, 100);
  doc.text(`Tarih: ${new Date().toLocaleDateString('tr-TR')}`, pageWidth / 2, yPos, { align: 'center' });
  yPos += 15;

  questions.forEach((q, idx) => {
    // 1. Calculate Question Height
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    const questionNum = `${idx + 1}. `;
    const qText = cleanText(q.text);
    const qLines = doc.splitTextToSize(questionNum + qText, contentWidth);
    const qHeight = qLines.length * 6;

    // 2. Calculate Options Height
    doc.setFont("helvetica", "normal");
    const optionsData: { lines: string[] }[] = [];
    let optionsTotalHeight = 0;
    q.options.forEach((opt, oIdx) => {
      const optText = `      ${String.fromCharCode(65 + oIdx)}) ${cleanText(opt)}`;
      const lines = doc.splitTextToSize(optText, contentWidth);
      optionsData.push({ lines });
      optionsTotalHeight += lines.length * 6;
    });

    // 3. Ensure Question + All Options fit on the same page
    // We add a small buffer (5) for safety
    addNewPageIfNeeded(qHeight + optionsTotalHeight + 10);

    // 4. Render Question
    doc.setFont("helvetica", "bold");
    doc.setTextColor(0, 0, 0);
    qLines.forEach((line: string) => {
      doc.text(line, margin, yPos, { align: 'justify', maxWidth: contentWidth });
      yPos += 6;
    });
    yPos += 2;

    // 5. Render Options
    doc.setFont("helvetica", "normal");
    optionsData.forEach(opt => {
      opt.lines.forEach((line: string) => {
        doc.text(line, margin, yPos, { align: 'justify', maxWidth: contentWidth });
        yPos += 6;
      });
    });

    yPos += 2;
    doc.setFont("helvetica", "bold");
    doc.setTextColor(34, 139, 34); // Green
    const correctLetter = String.fromCharCode(65 + q.correctAnswer);
    const correctText = `Doğru Cevap: ${correctLetter}) ${cleanText(q.options[q.correctAnswer])}`;
    const correctLines = doc.splitTextToSize(correctText, contentWidth);
    addNewPageIfNeeded(correctLines.length * 6 + 10);
    correctLines.forEach((line: string) => {
      doc.text(line, margin, yPos, { align: 'justify', maxWidth: contentWidth });
      yPos += 6;
    });

    yPos += 2;
    doc.setFont("helvetica", "italic");
    doc.setTextColor(100, 100, 100);
    doc.setFontSize(9);
    const expText = `Çözüm ve Sınav Notu: ${cleanText(q.explanation || "Açıklama bulunmamaktadır.")}`;
    const expLines = doc.splitTextToSize(expText, contentWidth);
    addNewPageIfNeeded(expLines.length * 5 + 10);
    expLines.forEach((line: string) => {
      doc.text(line, margin, yPos, { align: 'justify', maxWidth: contentWidth });
      yPos += 5;
    });

    yPos += 10;
  });

  doc.save(`${testTitle.replace(/\s+/g, '_')}_sorular.pdf`);
};
