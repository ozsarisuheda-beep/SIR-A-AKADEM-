import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Sparkles, Upload, Download, FileText, Image as ImageIcon, 
  Eye, Settings, ChevronLeft, ChevronRight, Plus, Trash2, 
  Edit2, Loader2, BookOpen, AlertCircle, HelpCircle, Info, 
  X, Grid, Layers, RefreshCw, FileCode, Check, AlertTriangle, Play
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import jsPDF from 'jspdf';
import pptxgen from 'pptxgenjs';
import html2canvas from 'html2canvas';
import { useTheme } from '../context/ThemeContext';
import { UPLOADER_MODELS } from '../constants';
import { extractTextFromImages, getCleanApiKey } from '../services/geminiService';

// PDF worker configuration
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.mjs`;

interface SlideBlock {
  heading: string;
  bullets: string[];
}

interface VisualSlide {
  id: string;
  title: string;
  category: string;
  blocks: SlideBlock[];
  tip: string;
  imagePrompt: string;
  imageUrl?: string;
}

export default function VisualWorkshop({ userProfile }: { userProfile: any }) {
  const { theme } = useTheme();
  
  // Theme styling presets for visual slides (inspired by user images)
  const stylesList = [
    {
      id: 'ottoman-editorial',
      name: '📜 Osmanlı Tarih / Klasik Kitap',
      bgClass: 'bg-[#faf5eb]',
      borderClass: 'border-double border-[3px] border-[#8a6d3b] rounded-[2.5rem]',
      headerText: 'text-[#4e3629] font-serif font-black tracking-tight',
      subText: 'text-[#8a6d3b] font-serif font-bold italic tracking-wide',
      divider: 'border-t-2 border-[#8a6d3b]/40',
      bodyText: 'text-[#3e2723] font-serif font-normal',
      bulletIconBg: 'bg-[#8a6d3b]/10 text-[#8a6d3b]',
      tipBg: 'bg-[#8a6d3b]/10 border-dashed border border-[#8a6d3b]/40 text-[#4e3629]',
      cardShadow: 'shadow-[0_15px_45px_rgba(138,109,59,0.12)]',
    },
    {
      id: 'cosmic-dark',
      name: '🌌 Kozmik Modern / Karanlık Şema',
      bgClass: 'bg-[#0a0d14]',
      borderClass: 'border border-indigo-500/30 rounded-[2.5rem]',
      headerText: 'text-white font-sans font-black tracking-tight',
      subText: 'text-indigo-400 font-mono text-xs font-semibold uppercase tracking-wider',
      divider: 'h-[2px] bg-gradient-to-r from-indigo-500/60 to-pink-500/60',
      bodyText: 'text-neutral-300 font-sans font-normal',
      bulletIconBg: 'bg-indigo-950/80 text-indigo-400 border border-indigo-500/30',
      tipBg: 'bg-indigo-950/40 border border-indigo-500/30 text-indigo-200',
      cardShadow: 'shadow-[0_20px_50px_rgba(99,102,241,0.2)]',
    },
    {
      id: 'clean-school',
      name: '📖 Sade Akıllı Ders Kartı',
      bgClass: 'bg-white',
      borderClass: 'border border-neutral-100 rounded-[2.5rem]',
      headerText: 'text-neutral-900 font-sans font-black tracking-tight',
      subText: 'text-emerald-600 font-sans font-bold tracking-wide uppercase',
      divider: 'border-t border-neutral-100',
      bodyText: 'text-neutral-600 font-sans font-normal',
      bulletIconBg: 'bg-emerald-50 text-emerald-600',
      tipBg: 'bg-emerald-50/50 border border-emerald-100/50 text-emerald-800',
      cardShadow: 'shadow-[0_15px_30px_rgba(0,0,0,0.06)]',
    }
  ];

  // Core States
  const [selectedStyleId, setSelectedStyleId] = useState('ottoman-editorial');
  const [inputText, setInputText] = useState('');
  const [slideCount, setSlideCount] = useState(4);
  const [customPrompt, setCustomPrompt] = useState('Babıali Baskını ve tarih şemaları gibi neden-sonuç-gelişim analizi içeren, görselli ders slaytları üret.');
  const [selectedModel, setSelectedModel] = useState('gemini-3.5-flash');
  
  // File upload state
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [parsingStatus, setParsingStatus] = useState<string | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ id: string; name: string; url: string; base64: string; type: string }>>([]);
  const [selectedDocText, setSelectedDocText] = useState('');
  const [useOCR, setUseOCR] = useState(false);

  // Generated Materials State
  const [slides, setSlides] = useState<VisualSlide[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingProgress, setGeneratingProgress] = useState('');
  const [progressPercent, setProgressPercent] = useState<number | null>(null);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);

  // Illustration generation state
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawingProgress, setDrawingProgress] = useState('');

  // Editing mode states
  const [isEditingModalOpen, setIsEditingModalOpen] = useState(false);
  const [editedSlide, setEditedSlide] = useState<VisualSlide | null>(null);

  // Auto-formatting rule matching Rule #6 & #12
  const formatOttomanAccentRules = (text: string): string => {
    if (!text) return '';
    
    // Pattern to highlight core keywords
    const keywords = ['değildir', 'yanlıştır', 'değildir\\.', 'yanlıştır\\.', 'hangisidir', 'hangisidir\\?', 'doğrudur', 'doğrudur\\.'];
    let formatted = text;
    
    // Highlight roman numerals like I-, II-, III- or (I), (II)
    formatted = formatted.replace(/\b(I|II|III|IV|V|VI|VII|VIII|IX|X)-\s*/gi, (match) => {
      return `<b><u>${match}</u></b> `;
    });
    formatted = formatted.replace(/\b((?:I|II|III|IV|V|VI|VII|VIII|IX|X))\s*Öncül/gi, (match) => {
      return `<b><u>${match}</u></b> `;
    });

    // Highlight critical list prefixes like I., II. or A), B)
    formatted = formatted.replace(/^([A-E]\))\s*/m, (match) => {
      return `<b><u>${match}</u></b> `;
    });

    // Highlight key phrases
    keywords.forEach(kw => {
      const regex = new RegExp(`\\b(${kw})\\b`, 'gi');
      formatted = formatted.replace(regex, '<b><u>$1</u></b>');
    });

    return formatted;
  };

  const activeStyle = stylesList.find(s => s.id === selectedStyleId) || stylesList[0];

  // OCR/Direct Extraction of files
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setIsParsingFile(true);

      const fileId = Date.now().toString() + '_' + i;
      const type = file.type;

      try {
        if (type.includes('pdf')) {
          setParsingStatus(`${file.name} PDF belgesi inceleniyor...`);
          const arrayBuffer = await file.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdf = await loadingTask.promise;
          
          let parsedFullText = '';
          
          if (useOCR) {
            setParsingStatus(`${file.name} PDF Vision OCR ile yaprak yaprak taranıyor (Bu işlem bir miktar süre alabilir)...`);
            for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
              setParsingStatus(`${file.name} OCR Çözümleniyor: Sayfa ${pageNum}/${pdf.numPages}`);
              const page = await pdf.getPage(pageNum);
              const viewport = page.getViewport({ scale: 1.5 });
              const canvas = document.createElement('canvas');
              const context = canvas.getContext('2d');
              if (context) {
                canvas.height = viewport.height;
                canvas.width = viewport.width;
                await page.render({ canvasContext: context, viewport }).promise;
                
                const base64Image = canvas.toDataURL('image/jpeg', 0.85);
                const pageText = await extractTextFromImages(
                  [base64Image], 
                  'gemini-3.5-flash', 
                  'Bu görsel sayfasındaki tüm önemli akademik bilgileri, konu başlıklarını, şemaları ve her detaylı ders anlatımı metnini Türkçe dilinde eksiksiz çözümle.'
                );
                
                if (pageText) {
                  parsedFullText += `[SAYFA ${pageNum} OCR]\n${pageText}\n\n`;
                }
              }
            }
          } else {
            // Read digital texts directly
            for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
              setParsingStatus(`Metin Çıkarılıyor: Sayfa ${pageNum}/${pdf.numPages}`);
              const page = await pdf.getPage(pageNum);
              const textContent = await page.getTextContent();
              const pageText = textContent.items.map((item: any) => item.str).join(' ');
              parsedFullText += pageText + '\n\n';
            }
          }

          if (parsedFullText.trim()) {
            setInputText(prev => prev ? prev + '\n\n' + parsedFullText : parsedFullText);
            setParsingStatus(`✓ ${file.name} başarıyla içe aktarıldı.`);
            
            // Add file list
            setUploadedFiles(prev => [...prev, {
              id: fileId,
              name: file.name,
              url: '',
              base64: '',
              type: 'pdf'
            }]);
          } else {
            setParsingStatus('PDF belgesinden metin çıkarılamadı.');
          }

        } else if (type.includes('image')) {
          setParsingStatus(`${file.name} Görseli çözümleniyor...`);
          
          // Read base64
          const reader = new FileReader();
          reader.onload = async (event) => {
            const dataUrl = event.target?.result as string;
            const base64Clean = dataUrl.split(',')[1];
            
            try {
              const imageText = await extractTextFromImages(
                [dataUrl], 
                'gemini-3.5-flash', 
                'Bu görselde yazan tüm ders anlatım maddelerini, tarih şeması veya sınav rehberi detaylarını ve bütün Türkçe metinleri kelimesi kelimesine çözümleyip çıkart.'
              );
              
              if (imageText) {
                setInputText(prev => prev ? prev + '\n\n' + imageText : imageText);
                setParsingStatus(`✓ ${file.name} görsel çözümlenmesi tamamlandı.`);
                
                setUploadedFiles(prev => [...prev, {
                  id: fileId,
                  name: file.name,
                  url: dataUrl,
                  base64: base64Clean,
                  type: 'image'
                }]);
              } else {
                setParsingStatus('Görselden metin çıkarılamadı.');
              }
            } catch (err: any) {
              setParsingStatus('Görsel OCR analizi başarısız oldu: ' + err.message);
            }
          };
          reader.readAsDataURL(file);

        } else {
          // Plain Text
          setParsingStatus(`${file.name} okunuyor...`);
          const text = await file.text();
          setInputText(prev => prev ? prev + '\n\n' + text : text);
          setParsingStatus(`✓ ${file.name} aktarıldı.`);
          
          setUploadedFiles(prev => [...prev, {
            id: fileId,
            name: file.name,
            url: '',
            base64: '',
            type: 'text'
          }]);
        }
      } catch (error: any) {
        console.error("File upload error:", error);
        setParsingStatus(`Hata: ${error.message || 'Dosya okunamadı'}`);
      } finally {
        setIsParsingFile(false);
        setTimeout(() => setParsingStatus(null), 4000);
      }
    }
  };

  // Generate visual presentation slides using Gemini via server API
  const handleGenerateWorkshopSlides = async () => {
    if (!inputText || inputText.trim().length === 0) {
      alert('Lütfen öncelikle bir ders metni girin veya PDF/Fotoğraf yükleyin.');
      return;
    }

    setIsGenerating(true);
    setProgressPercent(3);
    setGeneratingProgress('Sırça Akademik Yapay Zekası içerik yapısını analiz ediyor...');
    
    // Smooth high-fidelity percentage progress simulation
    let currentProgress = 3;
    const progressInterval = setInterval(() => {
      if (currentProgress < 94) {
        const increment = currentProgress < 30 ? 6 : currentProgress < 65 ? 3 : currentProgress < 85 ? 2 : 1;
        currentProgress += increment;
        setProgressPercent(currentProgress);
        
        if (currentProgress >= 3 && currentProgress < 20) {
          setGeneratingProgress(`Müfredat ve ders içeriği yapısı analiz ediliyor... (%${currentProgress})`);
        } else if (currentProgress >= 20 && currentProgress < 45) {
          setGeneratingProgress(`Konu başlıkları ve şema hiyerarşisi kurgulanıyor... (%${currentProgress})`);
        } else if (currentProgress >= 45 && currentProgress < 70) {
          setGeneratingProgress(`Öğretici maddeler ve hafıza kartları taslakları oluşturuluyor... (%${currentProgress})`);
        } else if (currentProgress >= 70 && currentProgress < 88) {
          setGeneratingProgress(`Soru potansiyeli olan kelimeler (<b>, <u>) vurgulanıyor... (%${currentProgress})`);
        } else {
          setGeneratingProgress(`Ders sayfaları son kez parlatılıp tasarıma giydiriliyor... (%${currentProgress})`);
        }
      }
    }, 450);

    try {
      const response = await fetch('/api/gemini/generate-slides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `KONU VE NOTLAR:\n${inputText}\n\nKULLANICI TALİMATI VE YÖNLENDİRME:\n${customPrompt}`,
          count: slideCount,
          model: selectedModel
        })
      });

      clearInterval(progressInterval);

      if (!response.ok) {
        let errMsg = 'Yapay zeka slayt üretim servisi yanıt vermedi.';
        try {
          const errData = await response.json();
          if (errData && errData.error) {
            errMsg = `${errData.error} ${errData.details ? `(${errData.details})` : ''}`;
          }
        } catch (_) {}
        throw new Error(errMsg);
      }

      const data = await response.json();
      if (data.slides && data.slides.length > 0) {
        setProgressPercent(100);
        setGeneratingProgress('Harika! Akademik şemalar başarıyla oluşturuldu.');
        
        const formatted: VisualSlide[] = data.slides.map((s: any, idx: number) => {
          let originalBullets = s.bullets || s.points || s.bulletsText || [];
          if (typeof originalBullets === 'string') {
            originalBullets = [originalBullets];
          }

          // Let's structure the outputs beautifully into structured blocks.
          // Dividing bullets into 2 blocks for dual column card layout like user's image representation
          const half = Math.ceil(originalBullets.length / 2);
          const blockA = originalBullets.slice(0, half);
          const blockB = originalBullets.slice(half);

          const blocks: SlideBlock[] = [
            { heading: 'Bir Yanda / Temel Detaylar', bullets: blockA },
            { heading: 'Diğer Yanda / Önemli Çıkarımlar', bullets: blockB }
          ];

          return {
            id: `vslide_${Date.now()}_${idx}`,
            title: s.title || 'Akademik Bilgi Kartı',
            category: s.category || 'TARİH ŞEMASI VE GÖRSELİ',
            blocks: blocks,
            tip: s.tip || s.imagePrompt?.substring(0, 100) || 'Ders Notu: Sınavda soru potansiyeli oldukça yüksektir.',
            imagePrompt: s.imagePrompt || 'Flat historical vector illustration, academic style'
          };
        });

        setSlides(formatted);
        setCurrentSlideIndex(0);
        
        setTimeout(() => {
          setGeneratingProgress('');
          setProgressPercent(null);
        }, 1200);
      } else {
        throw new Error('Slaytlar ayrıştırılamadı. Lütfen tekrar deneyin.');
      }
    } catch (err: any) {
      clearInterval(progressInterval);
      setProgressPercent(null);
      setGeneratingProgress('');
      alert('Tasarım Şeması Üretilemedi: ' + err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  // Generate Image with Nanobana 2 akademisyen çizeri
  const handleGenerateIllustrationForSlide = async (slideIndex: number) => {
    const targetSlide = slides[slideIndex];
    if (!targetSlide) return;

    setIsDrawing(true);
    setProgressPercent(5);
    setGeneratingProgress('Nanobana akademisyen çizeri görsel şemayı tasarlıyor...');

    let currentProgress = 5;
    const progressInterval = setInterval(() => {
      if (currentProgress < 95) {
        const increment = currentProgress < 30 ? 6 : currentProgress < 65 ? 3 : currentProgress < 85 ? 2 : 1;
        currentProgress += increment;
        setProgressPercent(currentProgress);
        
        if (currentProgress >= 5 && currentProgress < 25) {
          setGeneratingProgress(`Nanobana akademisyen çizeri fırçalarını hazırlıyor... (%${currentProgress})`);
        } else if (currentProgress >= 25 && currentProgress < 55) {
          setGeneratingProgress(`Akademik kavramlar sanatsal vektör unsurlarına dönüştürülüyor... (%${currentProgress})`);
        } else if (currentProgress >= 55 && currentProgress < 80) {
          setGeneratingProgress(`Arka plan dokusu ve estetik renk paleti işleniyor... (%${currentProgress})`);
        } else {
          setGeneratingProgress(`Görsel şema yüksek çözünürlükte parlatılıyor... (%${currentProgress})`);
        }
      }
    }, 450);

    try {
      const visualPrompt = `Konu: "${targetSlide.title}".
Ders İçeriği: ${targetSlide.blocks.map(b => `${b.heading}: ${b.bullets.join(', ')}`).join('. ')}
Özet Bilgi: ${targetSlide.tip}
Sanatsal Tarz / Stil Yönergesi: Tarih ve akademik ders kitaplarındaki gibi, çok kaliteli, nostaljik gravür veya el çizimi gerçekçi bir mürekkep/kalem ders kitabı illüstrasyonu tasarımı olmalıdır.

ÖNEMLİ KURALLAR:
1. KESİNLİKLE görsel üzerinde herhangi bir yazı, harf, rakam, başlık, karalama veya etiket BULUNMAMALIDIR (DO NOT write any text, labels, words, numbers or letters on the image). Temiz, sadece sanatsal çizgilerden oluşan saf bir resim olmalıdır.
2. Basit veya karalama vektör çizimlerden KAÇINILMALIDIR. Son derece şık, detaylı, aslına uygun tarihi gravür, antika el çizimi veya suluboya ders çizeri tarzında bir eser olmalıdır.`;

      const response = await fetch('/api/gemini/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: visualPrompt,
          aspectRatio: '4:3',
          slideTitle: targetSlide.title,
          slideBlocks: targetSlide.blocks,
          slideTip: targetSlide.tip
        })
      });

      clearInterval(progressInterval);

      if (!response.ok) {
        let errMsg = 'Görsel üretici sunucusu hata verdi.';
        try {
          const errData = await response.json();
          if (errData && errData.error) {
            errMsg = `${errData.error} ${errData.details ? `(${errData.details})` : ''}`;
          }
        } catch (_) {}
        throw new Error(errMsg);
      }

      const data = await response.json();
      if (data.imageUrl) {
        setProgressPercent(100);
        setGeneratingProgress('Görsel başarıyla tasarlandı ve yerleştirildi!');
        
        const updated = [...slides];
        updated[slideIndex].imageUrl = data.imageUrl;
        setSlides(updated);
        
        setTimeout(() => {
          setGeneratingProgress('');
          setProgressPercent(null);
        }, 1200);
      } else {
        throw new Error('Görsel verisi alınamadı.');
      }
    } catch (err: any) {
      clearInterval(progressInterval);
      setProgressPercent(null);
      setGeneratingProgress('');
      alert('Görsel Çizilirken Hata: ' + err.message);
    } finally {
      setIsDrawing(false);
    }
  };

  // Assign any uploaded user image directly to the active slide card
  const handleAssignUserImageToSlide = (imageUrl: string) => {
    if (slides.length === 0) return;
    const updated = [...slides];
    updated[currentSlideIndex].imageUrl = imageUrl;
    setSlides(updated);
  };

  // PDF Compilation & Download using jsPDF
  const handleDownloadFullBookPDF = () => {
    if (slides.length === 0) return;

    setGeneratingProgress('Kitapçık PDF hazırlanıyor...');

    try {
      const docPdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      slides.forEach((slide, idx) => {
        if (idx > 0) docPdf.addPage();

        // 1. Draw elegant Background corresponding to the selected theme
        if (selectedStyleId === 'ottoman-editorial') {
          // Warm parchment tone
          docPdf.setFillColor(250, 245, 235);
          docPdf.rect(0, 0, 297, 210, 'F');
          
          // Double frame border
          docPdf.setDrawColor(138, 109, 59);
          docPdf.setLineWidth(1.2);
          docPdf.rect(6, 6, 285, 198);
          docPdf.setLineWidth(0.4);
          docPdf.rect(8, 8, 281, 194);

          // Top Title banner text in serif style
          docPdf.setTextColor(78, 54, 41);
          docPdf.setFont('times', 'bold');
          docPdf.setFontSize(22);
          docPdf.text(slide.title.toUpperCase(), 148, 24, { align: 'center' });

          docPdf.setTextColor(138, 109, 59);
          docPdf.setFont('times', 'italic');
          docPdf.setFontSize(11);
          docPdf.text(slide.category.toUpperCase(), 148, 31, { align: 'center' });

          // Divider Line
          docPdf.setDrawColor(138, 109, 59);
          docPdf.setLineWidth(0.6);
          docPdf.line(40, 36, 257, 36);

        } else if (selectedStyleId === 'cosmic-dark') {
          // Dark cosmic background
          docPdf.setFillColor(10, 13, 20);
          docPdf.rect(0, 0, 297, 210, 'F');

          // Cyan neon line frame
          docPdf.setDrawColor(99, 102, 241);
          docPdf.setLineWidth(0.8);
          docPdf.rect(6, 6, 285, 198);

          docPdf.setTextColor(255, 255, 255);
          docPdf.setFont('helvetica', 'bold');
          docPdf.setFontSize(22);
          docPdf.text(slide.title.toUpperCase(), 148, 24, { align: 'center' });

          docPdf.setTextColor(129, 140, 248);
          docPdf.setFont('helvetica', 'bold');
          docPdf.setFontSize(11);
          docPdf.text(slide.category, 148, 31, { align: 'center' });

          // Shiny line
          docPdf.setDrawColor(129, 140, 248);
          docPdf.setLineWidth(0.6);
          docPdf.line(40, 36, 257, 36);

        } else {
          // Clean whiteboard layout
          docPdf.setFillColor(255, 255, 255);
          docPdf.rect(0, 0, 297, 210, 'F');
          
          docPdf.setDrawColor(243, 244, 246);
          docPdf.setLineWidth(1.0);
          docPdf.rect(6, 6, 285, 198);

          docPdf.setTextColor(17, 24, 39);
          docPdf.setFont('helvetica', 'bold');
          docPdf.setFontSize(22);
          docPdf.text(slide.title, 148, 24, { align: 'center' });

          docPdf.setTextColor(16, 185, 129);
          docPdf.setFont('helvetica', 'bold');
          docPdf.setFontSize(11);
          docPdf.text(slide.category, 148, 31, { align: 'center' });

          // Divider Line
          docPdf.setDrawColor(243, 244, 246);
          docPdf.setLineWidth(1.0);
          docPdf.line(40, 36, 257, 36);
        }

        // 2. Draw Left Column Content (Blocks of Bullets)
        docPdf.setFont('helvetica', 'normal');
        let blockOffsetY = 50;

        slide.blocks.forEach((block, idxBlock) => {
          // Block Header
          if (selectedStyleId === 'ottoman-editorial') {
            docPdf.setTextColor(78, 54, 41);
            docPdf.setFont('times', 'bold');
          } else if (selectedStyleId === 'cosmic-dark') {
            docPdf.setTextColor(99, 102, 241);
            docPdf.setFont('helvetica', 'bold');
          } else {
            docPdf.setTextColor(17, 24, 39);
            docPdf.setFont('helvetica', 'bold');
          }
          
          docPdf.setFontSize(14);
          docPdf.text(block.heading, 15, blockOffsetY);
          blockOffsetY += 8;

          // Bullets
          docPdf.setFont('helvetica', 'normal');
          docPdf.setFontSize(11);
          if (selectedStyleId === 'ottoman-editorial') {
            docPdf.setTextColor(62, 39, 35);
          } else if (selectedStyleId === 'cosmic-dark') {
            docPdf.setTextColor(229, 231, 235);
          } else {
            docPdf.setTextColor(75, 85, 99);
          }

          block.bullets.forEach((bullet) => {
            // Clean tags for neat native text
            const cleanBullet = bullet.replace(/[*#_<>/ub]+/g, '');
            const splitLines = docPdf.splitTextToSize(`• ${cleanBullet}`, 125);
            docPdf.text(splitLines, 18, blockOffsetY);
            blockOffsetY += (splitLines.length * 6) + 2;
          });

          blockOffsetY += 8;
        });

        // 3. Draw Image Box
        if (slide.imageUrl) {
          try {
            docPdf.addImage(slide.imageUrl, 'PNG', 150, 48, 130, 96);
            
            // Frame border for image
            docPdf.setDrawColor(138, 109, 59);
            docPdf.setLineWidth(0.8);
            docPdf.rect(150, 48, 130, 96);
          } catch (e) {
            console.error("PDF Image generation failed:", e);
          }
        } else {
          // Drawing empty box frame
          docPdf.setDrawColor(209, 213, 219);
          docPdf.rect(150, 48, 130, 96);
          docPdf.setFontSize(10);
          docPdf.setTextColor(156, 163, 175);
          docPdf.text("Tarihi İllüstrasyon / Görsel", 215, 96, { align: 'center' });
        }

        // 4. Draw Exam Tip at the bottom
        let tipY = 154;
        if (selectedStyleId === 'ottoman-editorial') {
          docPdf.setFillColor(245, 235, 215);
          docPdf.rect(150, tipY, 130, 36, 'F');
          docPdf.setDrawColor(138, 109, 59);
          docPdf.setLineWidth(0.4);
          docPdf.rect(150, tipY, 130, 36);

          docPdf.setTextColor(78, 54, 41);
          docPdf.setFont('times', 'bold');
          docPdf.setFontSize(10);
          docPdf.text("KRİTİK SINAV NOTU / HAFIZA İPUCU", 154, tipY + 6);

          docPdf.setFont('times', 'normal');
          docPdf.setFontSize(9.5);
          docPdf.setTextColor(62, 39, 35);
          const cleanTip = slide.tip.replace(/[*#_<>/ub]+/g, '');
          const splitTip = docPdf.splitTextToSize(cleanTip, 122);
          docPdf.text(splitTip, 154, tipY + 12);

        } else if (selectedStyleId === 'cosmic-dark') {
          docPdf.setFillColor(15, 23, 42);
          docPdf.rect(150, tipY, 130, 36, 'F');
          docPdf.setDrawColor(99, 102, 241);
          docPdf.setLineWidth(0.4);
          docPdf.rect(150, tipY, 130, 36);

          docPdf.setTextColor(129, 140, 248);
          docPdf.setFont('helvetica', 'bold');
          docPdf.setFontSize(10);
          docPdf.text("KRİTİK SINAV NOTU / HAFIZA İPUCU", 154, tipY + 6);

          docPdf.setFont('helvetica', 'normal');
          docPdf.setFontSize(9.5);
          docPdf.setTextColor(229, 231, 235);
          const cleanTip = slide.tip.replace(/[*#_<>/ub]+/g, '');
          const splitTip = docPdf.splitTextToSize(cleanTip, 122);
          docPdf.text(splitTip, 154, tipY + 12);

        } else {
          docPdf.setFillColor(243, 244, 246);
          docPdf.rect(150, tipY, 130, 36, 'F');
          
          docPdf.setTextColor(16, 185, 129);
          docPdf.setFont('helvetica', 'bold');
          docPdf.setFontSize(10);
          docPdf.text("KRİTİK SINAV NOTU / HAFIZA İPUCU", 154, tipY + 6);

          docPdf.setFont('helvetica', 'normal');
          docPdf.setFontSize(9.5);
          docPdf.setTextColor(55, 65, 81);
          const cleanTip = slide.tip.replace(/[*#_<>/ub]+/g, '');
          const splitTip = docPdf.splitTextToSize(cleanTip, 122);
          docPdf.text(splitTip, 154, tipY + 12);
        }

        // Bottom page count
        docPdf.setFontSize(8);
        docPdf.setTextColor(120, 120, 120);
        docPdf.text(`Sayfa ${idx + 1} / ${slides.length}  |  SIRÇA AKADEMİ GÖRSEL VE PDF ATÖLYESİ`, 15, 203);
      });

      docPdf.save(`Sirca_Akademik_Atolye_${Date.now()}.pdf`);
    } catch (err: any) {
      alert('PDF oluşturulurken hata: ' + err.message);
    } finally {
      setGeneratingProgress('');
    }
  };

  // Compile and export clean 16:9 PowerPoint using pptxgenjs
  const handleDownloadPowerPoint = () => {
    if (slides.length === 0) return;

    setGeneratingProgress('PowerPoint slaytları derleniyor...');

    try {
      const pptx = new pptxgen();
      pptx.layout = 'LAYOUT_169';

      slides.forEach((slide, idx) => {
        const pptxSlide = pptx.addSlide();

        // Style layouts based on styles
        if (selectedStyleId === 'ottoman-editorial') {
          pptxSlide.background = { fill: 'FAF5EB' };
          
          // Header Text
          pptxSlide.addText(slide.title.toUpperCase(), {
            x: 0.6,
            y: 0.4,
            w: 12.0,
            h: 0.8,
            fontFace: 'Times New Roman',
            fontSize: 24,
            bold: true,
            color: '4E3629',
            align: 'center'
          });

          // Subtitle card category
          pptxSlide.addText(slide.category, {
            x: 0.6,
            y: 1.1,
            w: 12.0,
            h: 0.4,
            fontFace: 'Times New Roman',
            fontSize: 12,
            italic: true,
            color: '8A6D3B',
            align: 'center'
          });

        } else if (selectedStyleId === 'cosmic-dark') {
          pptxSlide.background = { fill: '0A0D14' };

          // Header Text
          pptxSlide.addText(slide.title.toUpperCase(), {
            x: 0.6,
            y: 0.4,
            w: 12.0,
            h: 0.8,
            fontFace: 'Helvetica',
            fontSize: 24,
            bold: true,
            color: 'FFFFFF',
            align: 'center'
          });

          pptxSlide.addText(slide.category.toUpperCase(), {
            x: 0.6,
            y: 1.1,
            w: 12.0,
            h: 0.4,
            fontFace: 'Courier New',
            fontSize: 11,
            bold: true,
            color: '818CF8',
            align: 'center'
          });

        } else {
          pptxSlide.background = { fill: 'FFFFFF' };

          // Header Text
          pptxSlide.addText(slide.title, {
            x: 0.6,
            y: 0.4,
            w: 12.0,
            h: 0.8,
            fontFace: 'Arial',
            fontSize: 24,
            bold: true,
            color: '111827',
            align: 'center'
          });

          pptxSlide.addText(slide.category, {
            x: 0.6,
            y: 1.1,
            w: 12.0,
            h: 0.4,
            fontFace: 'Arial',
            fontSize: 12,
            bold: true,
            color: '10B981',
            align: 'center'
          });
        }

        // Split Layout: 2 Columns left for bullets, 1 Right column for image and tip
        // Column 1 (Left): Blocks
        let bulletContentObjects: any[] = [];
        slide.blocks.forEach((block) => {
          bulletContentObjects.push({ text: `\n${block.heading.toUpperCase()}\n`, options: { bold: true, fontSize: 13, color: selectedStyleId === 'cosmic-dark' ? '818CF8' : '4E3629' } });
          block.bullets.forEach(bullet => {
            // strip tags for PPTX list
            const cleanBullet = bullet.replace(/[*#_<>/ub]+/g, '');
            bulletContentObjects.push({ text: `• ${cleanBullet}\n`, options: { indent: 1, fontSize: 11, color: selectedStyleId === 'cosmic-dark' ? 'E5E7EB' : '374151' } });
          });
        });

        pptxSlide.addText(bulletContentObjects, {
          x: 0.6,
          y: 1.8,
          w: 6.2,
          h: 4.8,
          valign: 'top'
        });

        // Column 2 (Right): Image
        if (slide.imageUrl) {
          pptxSlide.addImage({
            path: slide.imageUrl,
            x: 7.2,
            y: 1.8,
            w: 5.5,
            h: 3.2
          });
        } else {
          pptxSlide.addText('[İllüstrasyon Çizimi]', {
            x: 7.2,
            y: 1.8,
            w: 5.5,
            h: 3.2,
            color: '9CA3AF',
            fontSize: 12,
            align: 'center',
            fill: { color: 'F3F4F6' },
            valign: 'middle'
          });
        }

        // Column 2 bottom (Right): Exam Tip
        const cleanTip = slide.tip.replace(/[*#_<>/ub]+/g, '');
        pptxSlide.addText([
          { text: 'KRİTİK SINAV İPUCU\n', options: { bold: true, color: selectedStyleId === 'cosmic-dark' ? 'F43F5E' : '9A3412', fontSize: 10 } },
          { text: cleanTip, options: { fontSize: 9.5, color: selectedStyleId === 'cosmic-dark' ? 'E5E7EB' : '4B5563' } }
        ], {
          x: 7.2,
          y: 5.2,
          w: 5.5,
          h: 1.4,
          fill: { color: selectedStyleId === 'cosmic-dark' ? '1F2937' : 'FFFBEB' },
          line: { color: selectedStyleId === 'cosmic-dark' ? '4B5563' : 'F59E0B', width: 1 },
          valign: 'top',
          margin: 10
        });

        // Footer Brand
        pptxSlide.addText('SIRÇA AKADEMİ | Akıllı Öğrenme Slaytları', {
          x: 0.6,
          y: 7.0,
          w: 12.0,
          h: 0.3,
          fontSize: 8,
          color: '9CA3AF'
        });
      });

      pptx.writeFile({ fileName: `Sirca_Akademik_Slaytlar_${Date.now()}.pptx` });
    } catch (e: any) {
      alert('PowerPoint Slayt dosyası oluşturulamadı: ' + e.message);
    } finally {
      setGeneratingProgress('');
    }
  };

  // Convert current DOM slide directly to PNG and download
  const handleDownloadActiveCardImage = async () => {
    const cardElement = document.getElementById('academic-preview-card');
    if (!cardElement) return;

    setGeneratingProgress('Ders görseli mükemmel piksellerle fotoğraflanıyor...');

    try {
      // Use html2canvas to render the card
      const canvas = await html2canvas(cardElement, {
        useCORS: true,
        scale: 2, // High resolution double-scaling!
        backgroundColor: selectedStyleId === 'cosmic-dark' ? '#0a0d14' : '#faf5eb'
      });

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `Sirca_Ders_Kartı_${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    } catch (error: any) {
      alert('Görsel dönüştürülürken teknik hata: ' + error.message);
    } finally {
      setGeneratingProgress('');
    }
  };

  // Editing functionality
  const handleOpenEditSlide = () => {
    if (slides.length === 0) return;
    setEditedSlide({ ...slides[currentSlideIndex] });
    setIsEditingModalOpen(true);
  };

  const handleUpdateBlockHeading = (blockIdx: number, val: string) => {
    if (!editedSlide) return;
    const updBlocks = [...editedSlide.blocks];
    updBlocks[blockIdx].heading = val;
    setEditedSlide({ ...editedSlide, blocks: updBlocks });
  };

  const handleUpdateBlockBullet = (blockIdx: number, bulletIdx: number, val: string) => {
    if (!editedSlide) return;
    const updBlocks = [...editedSlide.blocks];
    updBlocks[blockIdx].bullets[bulletIdx] = val;
    setEditedSlide({ ...editedSlide, blocks: updBlocks });
  };

  const handleAddBulletToBlock = (blockIdx: number) => {
    if (!editedSlide) return;
    const updBlocks = [...editedSlide.blocks];
    updBlocks[blockIdx].bullets.push('Yeni ders notu maddesi...');
    setEditedSlide({ ...editedSlide, blocks: updBlocks });
  };

  const handleRemoveBulletFromBlock = (blockIdx: number, bulletIdx: number) => {
    if (!editedSlide) return;
    const updBlocks = [...editedSlide.blocks];
    updBlocks[blockIdx].bullets.splice(bulletIdx, 1);
    setEditedSlide({ ...editedSlide, blocks: updBlocks });
  };

  const handleSaveEditedSlide = () => {
    if (!editedSlide) return;
    const updSlides = [...slides];
    updSlides[currentSlideIndex] = editedSlide;
    setSlides(updSlides);
    setIsEditingModalOpen(false);
    setEditedSlide(null);
  };

  return (
    <div className="bg-white min-h-screen rounded-[2.5rem] border border-neutral-100 shadow-xl overflow-hidden self-start flex flex-col">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-500 via-indigo-600 to-indigo-700 py-10 px-8 text-white relative">
        <div className="max-w-4xl space-y-2">
          <div className="flex items-center space-x-2.5">
            <div className="bg-white/15 p-2 rounded-xl backdrop-blur-md">
              <Sparkles className="w-6 h-6 text-indigo-200 fill-indigo-200/20" />
            </div>
            <h1 className="text-3xl font-black uppercase tracking-wider">GÖRSEL & PDF ATÖLYESİ</h1>
          </div>
          <p className="text-indigo-100 text-sm font-medium leading-relaxed max-w-2xl">
            Yüklediğin ders ders notlarını, kitap sayfalarını, PDF'leri, soru kağıtlarını ve düz metinleri
            <strong> sınav uyumlu profesyonel tarih şemalarına, PowerPoint sunumlarına ve akıllı ders kitapçıklarına</strong> dönüştür, indir ve çalış!
          </p>
        </div>

        {/* Decorative elements */}
        <div className="absolute right-12 bottom-0 top-0 hidden lg:flex items-center justify-center opacity-15">
          <FileText className="w-44 h-44 stroke-[1]" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 flex-grow items-stretch">
        
        {/* Left Inputs Panel (Column Span 4) */}
        <div className="lg:col-span-4 bg-neutral-50 rounded-[3rem] p-6 border border-neutral-200/50 flex flex-col space-y-6">
          <div className="space-y-1">
            <h3 className="text-lg font-black text-neutral-900 uppercase tracking-tight flex items-center">
              <Layers className="w-5 h-5 mr-2 text-indigo-600" />
              1. KAYNAK MATERYAL EKLE
            </h3>
            <p className="text-neutral-500 font-medium text-xs leading-normal">
              PDF dosyası sürükle-bırak yapabilir, ders görselleri yükleyebilir veya notlarını kendin yazabilirsin.
            </p>
          </div>

          {/* Integrated File Uploader */}
          <div className="border-2 border-dashed border-neutral-300 rounded-[2rem] p-5 bg-white flex flex-col items-center justify-center text-center transition-all hover:border-indigo-500 group relative">
            <input 
              type="file" 
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.txt"
              onChange={handleFileUpload}
              className="absolute inset-0 opacity-0 cursor-pointer z-10"
              disabled={isParsingFile}
            />
            <div className="w-12 h-12 bg-indigo-50 rounded-2xl flex items-center justify-center text-indigo-500 group-hover:scale-110 transition-transform mb-3">
              {isParsingFile ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : (
                <Upload className="w-6 h-6" />
              )}
            </div>
            <p className="font-bold text-xs text-neutral-800 uppercase tracking-wider mb-1">DOSYA VEYA GÖRSEL SEÇ</p>
            <p className="text-[10px] text-neutral-400 font-semibold leading-normal">
              Desteklenen: PDF, PNG, JPG, JPEG, TXT
            </p>
          </div>

          {/* OCR Mode toggle button */}
          <div className="flex items-center justify-between bg-white p-4 rounded-2xl border border-neutral-200/60 shadow-sm">
            <div className="space-y-0.5">
              <span className="text-xs font-black text-neutral-800 uppercase tracking-widest block">PDF OCR TARAMA MODU</span>
              <span className="text-[10px] text-neutral-400 font-semibold block leading-tight">Görsel/Kitap sayfalı PDF'leri resim çözerek okur.</span>
            </div>
            <button
              onClick={() => setUseOCR(!useOCR)}
              className={`w-12 h-6 rounded-full p-1 transition-all ${useOCR ? 'bg-indigo-600' : 'bg-neutral-300'}`}
            >
              <div className={`w-4 h-4 bg-white rounded-full shadow-md transition-all transform ${useOCR ? 'translate-x-6' : ''}`} />
            </button>
          </div>

          {/* Upload Progress Status bar */}
          <AnimatePresence>
            {parsingStatus && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="bg-indigo-50/75 border border-indigo-100 rounded-2xl p-3.5 flex items-start space-x-2.5"
              >
                <div className="w-4 h-4 rounded-full bg-indigo-500/10 text-indigo-600 flex items-center justify-center font-bold text-[8px] animate-pulse mt-0.5 shrink-0">
                  ⚡
                </div>
                <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider leading-relaxed">
                  {parsingStatus}
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Text Input Block */}
          <div className="space-y-2 flex-grow flex flex-col min-h-[160px]">
            <label className="text-xs font-black text-neutral-800 uppercase tracking-widest block">ANLATIM VE DERS METNİ PANAROMASI</label>
            <textarea 
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Çözümlenen PDF ve görsel metinleri buraya aktarılır. İstersen doğrudan kopyalayıp ders özetini yapıştırabilir ya da kendin notlar alabilirsin..."
              className="w-full flex-grow p-4 bg-white border border-neutral-200 rounded-3xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 text-neutral-800 leading-relaxed resize-none focus:shadow-md"
            />
          </div>

          {/* List of Uploaded PDF or images */}
          {uploadedFiles.length > 0 && (
            <div className="space-y-2">
              <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">YÜKLENEN BELGELER ({uploadedFiles.length})</span>
              <div className="max-h-24 overflow-y-auto space-y-1.5 pr-1">
                {uploadedFiles.map(file => (
                  <div key={file.id} className="bg-white px-3 py-2 rounded-xl flex items-center justify-between border border-neutral-100 shadow-sm">
                    <div className="flex items-center space-x-2 overflow-hidden">
                      {file.type === 'pdf' ? <FileText className="w-3.5 h-3.5 text-red-500 shrink-0" /> : <ImageIcon className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                      <span className="text-[10px] font-bold text-neutral-700 truncate">{file.name}</span>
                    </div>
                    
                    {file.type === 'image' && (
                      <button 
                        onClick={() => handleAssignUserImageToSlide(file.url)}
                        className="text-[9px] font-black text-indigo-600 hover:text-indigo-800 uppercase tracking-wider bg-indigo-50 px-2 py-1 rounded-md"
                        title="Bu görseli aktif ders kartına yerleştir"
                      >
                        KARTA EKLE
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Style Selector & Slide Count Options */}
          <div className="space-y-4 pt-2 border-t border-neutral-200">
            <div className="space-y-1.5">
              <label className="text-xs font-black text-neutral-800 uppercase tracking-widest block">Sunu / Kart Teması Seç</label>
              <div className="grid grid-cols-1 gap-2">
                {stylesList.map(styleOption => (
                  <button
                    key={styleOption.id}
                    onClick={() => setSelectedStyleId(styleOption.id)}
                    className={`w-full text-left p-3 rounded-2xl border text-xs font-black uppercase tracking-wider transition-all flex items-center justify-between cursor-pointer ${
                      selectedStyleId === styleOption.id 
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-800 shadow-sm' 
                        : 'border-neutral-200 bg-white hover:bg-neutral-100 text-neutral-600'
                    }`}
                  >
                    <span>{styleOption.name}</span>
                    {selectedStyleId === styleOption.id && <Check className="w-4 h-4 text-indigo-600" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-neutral-600 uppercase tracking-widest block">Sayfa Sayısı</label>
                <select 
                  value={slideCount}
                  onChange={(e) => setSlideCount(parseInt(e.target.value))}
                  className="w-full bg-white border border-neutral-200 text-xs font-bold py-2.5 px-3 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15].map(opt => (
                    <option key={opt} value={opt}>
                      {opt === 1 ? '1 Görsel (Tek Sayfa)' : `${opt} Sayfa / Görsel`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-neutral-600 uppercase tracking-widest block">Yapay Zeka Modeli</label>
                <select 
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="w-full bg-white border border-neutral-200 text-xs font-bold py-2.5 px-3 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="gemini-3.5-flash">Gemini 3.5 Flash</option>
                  <option value="gemini-3-flash-preview">Gemini 3 Flash</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-neutral-600 uppercase tracking-widest block">Tasarım Yönergesi (Prompt)</label>
              <input 
                type="text"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Örn: Tarih şeması, Nedenleri-Gelişimi-Sonuçları başlıklarıyla hazırla..."
                className="w-full p-3 text-xs font-bold leading-normal bg-white border border-neutral-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-neutral-800"
              />
            </div>

            {/* Core Generate Button */}
            <button
              onClick={handleGenerateWorkshopSlides}
              disabled={isGenerating}
              className="w-full py-4 rounded-[1.75rem] bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-widest shadow-xl shadow-indigo-100 transition-all flex items-center justify-center space-x-2.5 disabled:opacity-50 active:scale-95 cursor-pointer cursor-allowed z-20"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Şema Üretiliyor...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 fill-white/10" />
                  <span>TASARIM ŞEMASINI ÜRET</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right Output Preview & Editor Panel (Column Span 8) */}
        <div className="lg:col-span-8 flex flex-col space-y-6">
          
          {/* Top Bulk Action Controllers */}
          <div className="bg-neutral-50 px-6 py-4 rounded-[2.5rem] border border-neutral-200/50 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center space-x-2">
              <BookOpen className="w-5 h-5 text-indigo-600" />
              <div>
                <h4 className="text-sm font-black text-neutral-900 uppercase tracking-tight">CANLI TASARIM EDİTÖRÜ</h4>
                <p className="text-[10px] text-neutral-400 font-bold uppercase tracking-wider">Taslak sayfalara görseller üret ve cihazına indir.</p>
              </div>
            </div>

            {/* Compilation & Bulk Downloads */}
            <div className="flex items-center space-x-2.5">
              <button
                onClick={handleDownloadFullBookPDF}
                disabled={slides.length === 0}
                className="px-4 py-2.5 rounded-xl bg-white border border-neutral-200 hover:bg-neutral-50 text-neutral-800 font-black text-[10px] uppercase tracking-widest transition-all shadow-sm active:scale-95 disabled:opacity-40 flex items-center space-x-1.5 cursor-pointer"
                title="Tüm Sayfaları Tek Bir Şık PDF Kitapçığı Olarak İndir"
              >
                <FileText className="w-3.5 h-3.5 text-red-500" />
                <span>PDF İndir</span>
              </button>

              <button
                onClick={handleDownloadPowerPoint}
                disabled={slides.length === 0}
                className="px-4 py-2.5 rounded-xl bg-white border border-neutral-200 hover:bg-neutral-50 text-neutral-800 font-black text-[10px] uppercase tracking-widest transition-all shadow-sm active:scale-95 disabled:opacity-40 flex items-center space-x-1.5 cursor-pointer"
                title="Slaytları PowerPoint Formatında Düzenlenebilir PPTX Olarak Aktar"
              >
                <FileCode className="w-3.5 h-3.5 text-orange-500" />
                <span>PPTX İndir</span>
              </button>

              <button
                onClick={handleDownloadActiveCardImage}
                disabled={slides.length === 0}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[10px] uppercase tracking-widest transition-all shadow-md active:scale-95 disabled:opacity-40 flex items-center space-x-1.5 cursor-pointer"
                title="Mevcut Sayfa Tasarımını Çok Yüksek Çözünürlüklü Resim Olarak İndir (Ekran Görüntüsü)"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Görsel İndir</span>
              </button>
            </div>
          </div>

          {/* Progress loader with real percentage completion tracking & glowing bar */}
          {(generatingProgress || progressPercent !== null) && (
            <div className="bg-gradient-to-r from-indigo-50/70 to-indigo-50/40 border border-indigo-100/80 rounded-[2.25rem] p-6 space-y-4 shadow-sm relative overflow-hidden backdrop-blur-sm">
              <div className="flex items-center space-x-4">
                <div className="relative flex items-center justify-center p-2.5 bg-indigo-600 rounded-2xl text-white shadow-md shadow-indigo-100 shrink-0">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
                <div className="space-y-1.5 flex-grow">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-indigo-950 uppercase tracking-widest block leading-none">İŞLEM GERÇEKLEŞTİRİLİYOR</span>
                    {progressPercent !== null && (
                      <span className="text-xs font-black text-indigo-600 tracking-widest font-mono">%{progressPercent}</span>
                    )}
                  </div>
                  <span className="text-[10px] text-neutral-500 font-bold uppercase tracking-wider block leading-relaxed">{generatingProgress}</span>
                </div>
              </div>
              {progressPercent !== null && (
                <div className="w-full bg-neutral-100 h-2 rounded-full overflow-hidden shadow-inner relative">
                  <div 
                    className="bg-indigo-600 h-full transition-all duration-300 rounded-full shadow-[0_0_8px_rgba(99,102,241,0.5)]"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Main Visual Slide Card Area */}
          {slides.length > 0 ? (
            <div className="flex-grow flex flex-col space-y-6 justify-center">
              
              {/* Dynamic Presentation Stage Frame */}
              <div className="relative w-full max-w-4xl mx-auto">
                <div 
                  id="academic-preview-card"
                  className={`w-full aspect-auto md:aspect-[4/3] ${activeStyle.bgClass} ${activeStyle.borderClass} ${activeStyle.cardShadow} p-5 md:p-8 flex flex-col justify-between transition-all relative overflow-visible md:overflow-hidden`}
                >
                  {/* Styled Header */}
                  <div className="text-center space-y-1 relative z-10 select-all">
                    <h2 className={`text-2xl ${activeStyle.headerText} uppercase`}>
                      {slides[currentSlideIndex].title}
                    </h2>
                    <span className={`text-[10px] font-black tracking-[0.25em] ${activeStyle.subText}`}>
                      {slides[currentSlideIndex].category}
                    </span>
                    <div className="pt-2">
                      <div className={`w-32 h-0.5 mx-auto ${selectedStyleId === 'cosmic-dark' ? 'bg-indigo-500' : 'bg-amber-600/30'}`} />
                    </div>
                  </div>

                  {/* Body grid content layout (Mimic user's infographic structure) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 flex-grow items-stretch my-4 md:my-5 relative z-10 overflow-visible md:overflow-hidden">
                    
                    {/* Left Hand: Anlatım listesi (Blocks) */}
                    <div className="flex flex-col justify-center space-y-4 pr-2">
                      {slides[currentSlideIndex].blocks.map((block, idxBlock) => (
                        <div key={idxBlock} className="space-y-2">
                          <h4 className={`text-xs font-black uppercase tracking-wider ${selectedStyleId === 'cosmic-dark' ? 'text-indigo-400' : 'text-[#8a6d3b]'}`}>
                            {block.heading}
                          </h4>
                          <ul className="space-y-1.5">
                            {block.bullets.map((bullet, idxBullet) => (
                              <li 
                                key={idxBullet} 
                                className={`text-[10px] font-bold leading-normal ${activeStyle.bodyText} flex items-start space-x-1.5`}
                              >
                                <span className={`w-4 h-4 rounded-full flex items-center justify-center font-black text-[8px] tracking-normal shrink-0 ${activeStyle.bulletIconBg}`}>
                                  {idxBullet + 1}
                                </span>
                                {/* Automatically applying formatOttomanAccentRules to satisfy Rule #6 */}
                                <span 
                                  dangerouslySetInnerHTML={{ 
                                    __html: formatOttomanAccentRules(bullet) 
                                  }} 
                                />
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>

                    {/* Right Hand: Illustration and Exam Tip */}
                    <div className="flex flex-col justify-between space-y-4">
                      
                      {/* Styled picture box */}
                      <div className="flex-grow border border-neutral-200/50 rounded-2xl bg-white/50 relative overflow-hidden flex items-center justify-center shadow-inner min-h-[120px]">
                        {slides[currentSlideIndex].imageUrl ? (
                          <img 
                            src={slides[currentSlideIndex].imageUrl} 
                            alt={slides[currentSlideIndex].title}
                            className="w-full h-full object-cover rounded-2xl"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="text-center p-4 space-y-2.5">
                            <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">GÖRSEL ÇİZİLMEMİŞ</span>
                            <button
                              onClick={() => handleGenerateIllustrationForSlide(currentSlideIndex)}
                              disabled={isDrawing}
                              className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-black text-[9px] uppercase tracking-widest rounded-xl inline-flex items-center space-x-2 transition-all active:scale-95 cursor-pointer"
                            >
                              {isDrawing ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5" />
                              )}
                              <span>AKILLI ÇİZİCİYİ ÇALIŞTIR</span>
                            </button>
                          </div>
                        )}

                        {/* Image overlay helper */}
                        {slides[currentSlideIndex].imageUrl && (
                          <button
                            onClick={() => handleGenerateIllustrationForSlide(currentSlideIndex)}
                            className="absolute bottom-2.5 right-2.5 p-1.5 bg-neutral-900/85 hover:bg-neutral-900 text-white rounded-lg opacity-60 hover:opacity-100 transition-all text-[8px] uppercase tracking-widest font-black"
                            title="Görseli Yeniden Çiz"
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {/* Lesson Exam Tips / Hand-made note block */}
                      <div className={`p-3.5 ${activeStyle.tipBg} rounded-2xl leading-normal space-y-1 relative shrink-0 overflow-hidden select-all`}>
                        <span className="text-[8px] font-black uppercase tracking-widest block">⚡ KRİTİK SINAV NOTU / HAFIZA KODU</span>
                        <p 
                          className="text-[9.5px] font-semibold leading-relaxed"
                          dangerouslySetInnerHTML={{ 
                            __html: formatOttomanAccentRules(slides[currentSlideIndex].tip) 
                          }} 
                        />
                      </div>

                    </div>

                  </div>

                  {/* Stamp & Branding indicators inside canvas */}
                  <div className="flex items-center justify-between border-t border-neutral-200/30 pt-3 relative z-10 text-[8px] font-bold text-neutral-400 uppercase tracking-wider">
                    <span>Sayfa {currentSlideIndex + 1} / {slides.length}</span>
                    <span>SIRÇA AKADEMİ ÇALIŞMA DEFTERİ</span>
                  </div>

                  {/* Decorative background watermark */}
                  <div className="absolute right-0 bottom-12 opacity-[0.02] text-neutral-900 uppercase font-black tracking-widest text-[5rem] select-none pointer-events-none whitespace-nowrap">
                    SIRÇA
                  </div>
                </div>

                {/* Progress load spinner specifically over stage during updates */}
                {isDrawing && (
                  <div className="absolute inset-0 bg-neutral-950/40 backdrop-blur-sm rounded-[2.5rem] flex flex-col items-center justify-center text-center p-6 text-white z-20">
                    <Loader2 className="w-10 h-10 animate-spin text-white mb-3" />
                    <span className="font-black text-xs uppercase tracking-widest">{drawingProgress}</span>
                  </div>
                )}
              </div>

              {/* Presentation Steppers and inline action edits */}
              <div className="flex items-center justify-between max-w-md mx-auto w-full px-4">
                <button
                  onClick={() => setCurrentSlideIndex(prev => Math.max(0, prev - 1))}
                  disabled={currentSlideIndex === 0}
                  className="w-10 h-10 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-800 flex items-center justify-center transition-all disabled:opacity-30 active:scale-95 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <div className="flex items-center space-x-1">
                  <button
                    onClick={handleOpenEditSlide}
                    className="px-4 py-2 bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-white rounded-xl font-bold text-[10px] uppercase tracking-widest transition-all shadow-md active:scale-95 flex items-center space-x-1 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Maddeleri Düzenle</span>
                  </button>

                  <button
                    onClick={() => handleGenerateIllustrationForSlide(currentSlideIndex)}
                    className="px-4 py-2 bg-indigo-50 border border-indigo-100/50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-bold text-[10px] uppercase tracking-widest transition-all active:scale-95 flex items-center space-x-1 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Görsel Çiz</span>
                  </button>
                </div>

                <button
                  onClick={() => setCurrentSlideIndex(prev => Math.min(slides.length - 1, prev + 1))}
                  disabled={currentSlideIndex === slides.length - 1}
                  className="w-10 h-10 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-800 flex items-center justify-center transition-all disabled:opacity-30 active:scale-95 cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              {/* Page indicator pills */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 px-6">
                {slides.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => setCurrentSlideIndex(idx)}
                    className={`w-3.5 h-3.5 rounded-full font-black text-[8px] flex items-center justify-center transition-all cursor-pointer ${
                      idx === currentSlideIndex 
                        ? 'bg-indigo-600 text-white scale-110 shadow' 
                        : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-500'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>

              {/* Responsive Download & Export Center */}
              <div className="mt-5 pt-4 border-t border-neutral-100 px-6 max-w-sm mx-auto w-full">
                <div className="text-center mb-3">
                  <span className="text-[9px] font-black tracking-widest text-[#8a6d3b] uppercase block">
                    📜 AKADEMİK DIŞA AKTARMA MERKEZİ (DOWNLOAD CENTER)
                  </span>
                </div>
                
                <div className="flex flex-col gap-2">
                  <button
                    onClick={handleDownloadActiveCardImage}
                    className="w-full h-11 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-[10px] uppercase tracking-widest transition-all active:scale-95 flex items-center justify-center space-x-2 shadow-sm cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-emerald-400 animate-pulse" />
                    <span>Mevcut Slaytı Görsel (PNG) Kaydet</span>
                  </button>
                  
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={handleDownloadFullBookPDF}
                      className="h-11 rounded-xl bg-white border border-red-200/60 hover:bg-red-50/50 text-neutral-800 font-bold text-[10px] uppercase tracking-widest transition-all active:scale-95 flex items-center justify-center space-x-1.5 shadow-sm cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-red-500" />
                      <span>PDF Kitapçık</span>
                    </button>
                    
                    <button
                      onClick={handleDownloadPowerPoint}
                      className="h-11 rounded-xl bg-white border border-orange-200/60 hover:bg-orange-50/50 text-neutral-800 font-bold text-[10px] uppercase tracking-widest transition-all active:scale-95 flex items-center justify-center space-x-1.5 shadow-sm cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5 text-orange-500" />
                      <span>PowerPoint</span>
                    </button>
                  </div>
                </div>
              </div>

            </div>
          ) : (
            <div className="flex-grow border-2 border-dashed border-neutral-100 rounded-[3rem] p-12 flex flex-col items-center justify-center text-center bg-neutral-50 min-h-[350px]">
              <div className="w-16 h-16 bg-neutral-100 text-neutral-400 rounded-3xl flex items-center justify-center mb-4">
                <Grid className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-black text-neutral-800 uppercase tracking-wider mb-2">AKADEMİK REHBER ALANI BOŞ</h3>
              <p className="text-neutral-500 font-medium text-xs max-w-md leading-relaxed mb-6">
                Soldaki panelden ders PDF veya görsel notlarını yükleyebilir ya da doğrudan not yazabilirsin. Ardından zengin tasarımlı ders slayt ve şemalarını üretmek için "Tasarım Şemasını Üret" düğmesine tıklayabilirsin!
              </p>
                <button
                  onClick={() => {
                    setInputText(`SAVAŞ İÇİNDE DARBE: BABIALI BASKINI (23 OCAK 1913)
                    
Nedenleri: İttihat ve Terakki, I. Balkan Savaşı'ndaki felaketin faturasını o anki Kamil Paşa Hükümeti'ne kesti. Edirne'yi Bulgarlara teslim etme söylentisini yayıp hükümet binasını bastılar.
Baskın Anı: Enver Paşa liderliğinde hükümet binasına daldılar, Harbiye Nazırı Nazım Paşa öldürüldü ve Kamil Paşa'ya zorla istifasını imzalattılar.
Sonuçları: İttihat ve Terakki yönetime tamamen el koydu. I. Dünya Savaşı'nın sonuna kadar (1918) devam edecek olan tek parti yönetimi kuruldu.

MÜTTEFİKLERİN KAVGASI: II. BALKAN SAVAŞI (1913)
Nedenleri: Balkan devletlerinin I. Balkan Savaşı'nda en büyük toprak payını Bulgaristan'ın almasından rahatsız olması. Sırbistan, Yunanistan ve Karadağ Bulgaristan'a saldırdı.
Osmanlı'nın Fırsatçılığı: Balkan devletlerinin kavgasını fırsat bilen Enver Paşa komutasındaki Osmanlı ordusu, Edirne ve Kırklareli'yi tek kurşun atmadan geri aldı.`);
                    setCustomPrompt('Osmanlı yükselme ve yıkılış dönemi savaş tarihlerinden domino kartlı ders slaydı şemaları hazırla.');
                  }}
                  className="px-6 py-3 rounded-2xl bg-white border border-neutral-200 hover:bg-neutral-50 text-neutral-700 font-black text-xs uppercase tracking-widest transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  ÖRNEK AKADEMİK VERİ YÜKLE
                </button>
            </div>
          )}

        </div>

      </div>

      {/* Editing popup Modal */}
      <AnimatePresence>
        {isEditingModalOpen && editedSlide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-[3rem] p-8 max-w-2xl w-full shadow-2xl border border-neutral-100 flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between border-b pb-4 shrink-0">
                <span className="text-md font-black text-neutral-900 uppercase tracking-tight">KART MADDELERİNİ VE METİNLERİ DÜZENLE</span>
                <button 
                  onClick={() => setIsEditingModalOpen(false)}
                  className="p-1.5 hover:bg-neutral-100 rounded-full text-neutral-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-grow overflow-y-auto py-5 space-y-4 pr-1">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">KART ÇALIŞMA BAŞLIĞI</label>
                    <input 
                      type="text" 
                      value={editedSlide.title}
                      onChange={(e) => setEditedSlide({ ...editedSlide, title: e.target.value })}
                      className="w-full p-3 text-sm font-semibold bg-neutral-50 border rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">KATEGORİ / ALT BAŞLIK</label>
                    <input 
                      type="text" 
                      value={editedSlide.category}
                      onChange={(e) => setEditedSlide({ ...editedSlide, category: e.target.value })}
                      className="w-full p-3 text-sm font-semibold bg-neutral-50 border rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="space-y-4 pt-3 border-t">
                  <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">KONU ANLATIM GRUPLARI VE MADDELERİ</span>

                  {editedSlide.blocks.map((block, blockIdx) => (
                    <div key={blockIdx} className="bg-neutral-50 p-4 rounded-2xl space-y-3.5 border">
                      <div className="flex items-center justify-between">
                        <input 
                          type="text"
                          value={block.heading}
                          onChange={(e) => handleUpdateBlockHeading(blockIdx, e.target.value)}
                          className="font-black text-xs uppercase tracking-wider text-[#8a6d3b] bg-transparent border-b border-dashed focus:outline-none w-2/3"
                        />
                        <button
                          onClick={() => handleAddBulletToBlock(blockIdx)}
                          className="flex items-center text-[9px] font-black hover:text-indigo-800 text-indigo-600 uppercase tracking-wider"
                        >
                          <Plus className="w-3.5 h-3.5 mr-1" /> Madde Ekle
                        </button>
                      </div>

                      <div className="space-y-2.5">
                        {block.bullets.map((bullet, bulletIdx) => (
                          <div key={bulletIdx} className="flex items-center space-x-2">
                            <span className="text-xs font-black text-neutral-400 shrink-0">{bulletIdx + 1}.</span>
                            <textarea 
                              value={bullet}
                              onChange={(e) => handleUpdateBlockBullet(blockIdx, bulletIdx, e.target.value)}
                              className="w-full p-2.5 text-xs font-bold leading-normal bg-white border rounded-xl focus:outline-none focus:ring-1 focus:ring-indigo-500 text-neutral-700 resize-none"
                              rows={2}
                            />
                            <button
                              onClick={() => handleRemoveBulletFromBlock(blockIdx, bulletIdx)}
                              className="p-1 text-red-500 hover:bg-red-50 rounded-lg"
                              title="Maddeyi Sil"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}

                </div>

                <div className="space-y-1 pt-3 border-t">
                  <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest block">KRİTİK SINAV NOTU / HAFIZA KODU</label>
                  <textarea 
                    value={editedSlide.tip}
                    onChange={(e) => setEditedSlide({ ...editedSlide, tip: e.target.value })}
                    className="w-full p-3.5 text-xs font-bold leading-normal bg-neutral-50 border rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-neutral-700 h-20"
                    placeholder="Sınavda çıkabilecek veya akılda kalması zor nokta atışı bir bilgi, kısaltma, hafıza kodu..."
                  />
                </div>
              </div>

              <div className="flex gap-3 shrink-0 pt-4 border-t">
                <button
                  onClick={() => setIsEditingModalOpen(false)}
                  className="w-1/3 py-3 rounded-2xl bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold text-xs uppercase tracking-widest transition-all"
                >
                  İPTAL ET
                </button>
                <button
                  onClick={handleSaveEditedSlide}
                  className="w-2/3 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-widest transition-all text-center shadow-lg shadow-indigo-100"
                >
                  DEĞİŞİKLİKLERİ KARTA KAYDET
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
