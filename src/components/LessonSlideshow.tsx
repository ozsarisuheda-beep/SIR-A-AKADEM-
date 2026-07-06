import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ArrowLeft, ArrowRight, Sparkles, Sliders, Edit, Check, X, 
  Download, FileDown, BookOpen, AlertCircle, RefreshCw, Layers,
  ZoomIn
} from 'lucide-react';
import { db } from '../firebase';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { Lesson, LessonSlide } from '../types';
import jsPDF from 'jspdf';
import pptxgen from 'pptxgenjs';

interface LessonSlideshowProps {
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  lessonContent: string;
  isAdmin: boolean;
  onClose: () => void;
  testId?: string;
}

// System Identity Rule (Bold + Underline exam keywords & Roman Numerals)
const formatExamKeywords = (text: string): string => {
  if (!text) return "";
  
  // Format Roman Numerals (e.g., I-, II-, III., IV.)
  let formatted = text.replace(
    /\b(I|II|III|IV|V|VI|VII|VIII|IX|X)(\s*[-.]\s*)/g, 
    '<b><u>$1$2</u></b>'
  );

  // Focus Keywords (Turkish exam check list: yanlıştır, değildir, hangisidir, vb.)
  const keywords = [
    "yanlıştır", "değildir", "hangisidir", "gerekir", "yasaktır", 
    "olmalıdır", "süreler", "gün", "ay", "yıl", "kesindir", "karardır",
    "fıkra", "madde", "kanun", "kpss"
  ];

  keywords.forEach(keyword => {
    // Match case insensitive, but keep original casing or force lowercase
    const regex = new RegExp(`\\b(${keyword})\\b`, 'gi');
    formatted = formatted.replace(regex, '<b><u>$1</u></b>');
  });

  return formatted;
};

export const LessonSlideshow: React.FC<LessonSlideshowProps> = ({
  courseId,
  lessonId,
  lessonTitle,
  lessonContent,
  isAdmin,
  onClose,
  testId
}) => {
  const [slides, setSlides] = useState<LessonSlide[]>([]);
  const [slidesPresentationTitle, setSlidesPresentationTitle] = useState<string>("");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [progressStatus, setProgressStatus] = useState<string | null>(null);
  
  // Editing state
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBulletsText, setEditBulletsText] = useState("");
  const [editImagePrompt, setEditImagePrompt] = useState("");
  
  // Nano Banana 2 Image Editing States
  const [showImageEditor, setShowImageEditor] = useState(false);
  const [imageEditPrompt, setImageEditPrompt] = useState("");
  const [generatingImage, setGeneratingImage] = useState(false);
  
  // Lightbox / Zoom component state
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Fetch or setup slides from DB
  useEffect(() => {
    const fetchLessonSlides = async () => {
      setLoading(true);
      try {
        if (testId) {
          const testRef = doc(db, 'courses', courseId, 'lessons', lessonId, 'tests', testId);
          const docSnap = await getDoc(testRef);
          if (docSnap.exists()) {
            const testData = docSnap.data();
            if (testData.slides && testData.slides.length > 0) {
              setSlides(testData.slides);
            }
            if (testData.title) {
              setSlidesPresentationTitle(testData.title);
            }
          }
        } else {
          const docRef = doc(db, 'courses', courseId, 'lessons', lessonId);
          const docSnap = await getDoc(docRef);
          
          if (docSnap.exists()) {
            const lessonData = docSnap.data() as Lesson;
            if (lessonData.slides && lessonData.slides.length > 0) {
              setSlides(lessonData.slides);
            }
            const lessonDataAny = lessonData as any;
            if (lessonDataAny.slidesTitle) {
              setSlidesPresentationTitle(lessonDataAny.slidesTitle);
            }
          }
        }
      } catch (err) {
        console.error("Error loading lesson slides:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchLessonSlides();
  }, [courseId, lessonId, testId]);

  // Handle keyboard navigation for slides
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (slides.length === 0 || isEditing || showImageEditor) return;
      if (e.key === 'ArrowRight') {
        goToNext();
      } else if (e.key === 'ArrowLeft') {
        goToPrev();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [slides, currentIndex, isEditing, showImageEditor]);

  const goToNext = () => {
    if (currentIndex < slides.length - 1) {
      setCurrentIndex(prev => prev + 1);
    }
  };

  const goToPrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex(prev => prev - 1);
    }
  };

  // Generate slide outlines using AI
  const generatePresentationSlides = async () => {
    if (!lessonContent || lessonContent.trim().length === 0) {
      alert("Bu ders için hiçbir metin kaynağı bulunmuyor. Öncelikle derse içerik ekleyin.");
      return;
    }

    setGenerating(true);
    setProgressStatus("Yapay Zeka kapsamlı slayt şemasını oluşturuyor...");
    
    try {
      const response = await fetch("/api/gemini/generate-slides", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          text: lessonContent,
          count: 6
        })
      });

      if (!response.ok) {
        throw new Error("Slayt üretici başarısız oldu.");
      }

      const data = await response.json();
      if (data.slides && data.slides.length > 0) {
        const formattedSlides: LessonSlide[] = data.slides.map((s: any, idx: number) => {
          let bullets = s.bullets || s.points || s.content || s.items || [];
          if (typeof bullets === 'string') {
            bullets = [bullets];
          }
          const imagePromptStr = s.imagePrompt || s.image_prompt || s.prompt || "";
          return {
            id: `slide_${Date.now()}_${idx}`,
            title: s.title || s.slideTitle || s.heading || "Konu Anlatımı",
            bullets: Array.isArray(bullets) ? bullets.filter((b: any) => b !== null && b !== undefined).map(String) : [],
            imagePrompt: typeof imagePromptStr === 'string' ? imagePromptStr : ""
          };
        });

        setSlides(formattedSlides);
        
        // Save back to Firestore
        const docRef = testId
          ? doc(db, 'courses', courseId, 'lessons', lessonId, 'tests', testId)
          : doc(db, 'courses', courseId, 'lessons', lessonId);
        await updateDoc(docRef, { slides: formattedSlides });
      }
    } catch (err: any) {
      alert("Hata: " + (err.message || String(err)));
    } finally {
      setGenerating(false);
      setProgressStatus(null);
    }
  };

  // Generate visual with Nanobana 2
  const generateSlideVisual = async (slideIndex: number) => {
    const targetSlide = slides[slideIndex];
    if (!targetSlide) return;

    setGeneratingImage(true);
    setProgressStatus("Nanobana 2 akademisyen çizeri görsel tasarlıyor...");

    try {
      const promptContext = `SLAYT BAŞLIĞI: "${targetSlide.title}". 
SLAYT İÇERİĞİ/MADDELERİ:
${targetSlide.bullets.map(b => `- ${b}`).join("\n")}

TALİMAT: Yukarıdaki slayt içeriğine TAM UYUMLU, bu konu anlatımındaki bilgileri şematize eden, akademik düzeyde görsel bir bilgi kartı / zihin haritası / slayt şablonu çizimi üret. Görselde konuyla alakalı simgeler, şematik gösterimler ve temiz tipografi bulunmalıdır.
ÖZEL DETAY: ${targetSlide.imagePrompt || 'Konu ile doğrudan ilişkili akademik çizim.'}`;

      const response = await fetch("/api/gemini/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptContext,
          aspectRatio: "4:3"
        })
      });

      if (!response.ok) {
        throw new Error("Görüntü oluşturucu başarısız oldu.");
      }

      const data = await response.json();
      if (data.imageUrl) {
        const updatedSlides = [...slides];
        updatedSlides[slideIndex].imageUrl = data.imageUrl;
        setSlides(updatedSlides);

        // Update DB
        const docRef = testId
          ? doc(db, 'courses', courseId, 'lessons', lessonId, 'tests', testId)
          : doc(db, 'courses', courseId, 'lessons', lessonId);
        await updateDoc(docRef, { slides: updatedSlides });
      }
    } catch (err: any) {
      alert("Görsel oluşturulurken hata: " + (err.message || String(err)));
    } finally {
      setGeneratingImage(false);
      setProgressStatus(null);
    }
  };

  // Edit / Redraw Image using current slide visual + instruction prompt
  const editSlideVisualWithAI = async () => {
    const targetSlide = slides[currentIndex];
    if (!targetSlide) return;

    setGeneratingImage(true);
    setProgressStatus("Nanobana 2 görseli ve yazıları güncelliyor...");

    try {
      const response = await fetch("/api/gemini/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: imageEditPrompt,
          base64Image: targetSlide.imageUrl,
          mimeType: "image/png",
          aspectRatio: "4:3"
        })
      });

      if (!response.ok) {
        throw new Error("Yapay Zeka görsel güncelleyici başarısız oldu.");
      }

      const data = await response.json();
      if (data.imageUrl) {
        const updatedSlides = [...slides];
        updatedSlides[currentIndex].imageUrl = data.imageUrl;
        updatedSlides[currentIndex].imagePrompt = `Modified style: ${imageEditPrompt} | Original: ${targetSlide.imagePrompt}`;
        setSlides(updatedSlides);

        // Update DB
        const docRef = testId
          ? doc(db, 'courses', courseId, 'lessons', lessonId, 'tests', testId)
          : doc(db, 'courses', courseId, 'lessons', lessonId);
        await updateDoc(docRef, { slides: updatedSlides });

        setShowImageEditor(false);
        setImageEditPrompt("");
      }
    } catch (err: any) {
      alert("Görsel güncellenirken hata: " + (err.message || String(err)));
    } finally {
      setGeneratingImage(false);
      setProgressStatus(null);
    }
  };

  // Inline edit slide text
  const startEditSlideText = () => {
    const currentSlide = slides[currentIndex];
    if (!currentSlide) return;
    setEditTitle(currentSlide.title);
    setEditBulletsText(currentSlide.bullets.join("\n"));
    setEditImagePrompt(currentSlide.imagePrompt);
    setIsEditing(true);
  };

  const saveSlideTextChanges = async () => {
    const updatedSlides = [...slides];
    updatedSlides[currentIndex] = {
      ...updatedSlides[currentIndex],
      title: editTitle,
      bullets: editBulletsText.split("\n").filter(line => line.trim().length > 0),
      imagePrompt: editImagePrompt
    };

    setSlides(updatedSlides);
    setIsEditing(false);

    try {
      const docRef = testId
        ? doc(db, 'courses', courseId, 'lessons', lessonId, 'tests', testId)
        : doc(db, 'courses', courseId, 'lessons', lessonId);
      await updateDoc(docRef, { slides: updatedSlides });
    } catch (err) {
      alert("Bilgiler veritabanına kaydedilirken hata oluştu.");
    }
  };

  // Download slide image directly
  const downloadSingleImage = (slide: LessonSlide) => {
    if (!slide.imageUrl) return;
    const link = document.createElement("a");
    link.href = slide.imageUrl;
    link.download = `${slide.title.replace(/\s+/g, '_')}_illustration.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export Slide presentation as a high quality PDF booklet
  const downloadPDFBooklet = () => {
    const docPdf = new jsPDF('l', 'mm', 'a4'); // landscape booklet
    
    slides.forEach((slide, idx) => {
      if (idx > 0) docPdf.addPage();

      // Stylish Slide Background Color and Frame
      docPdf.setFillColor(248, 249, 250); // Light off-white
      docPdf.rect(0, 0, 297, 210, "F");

      // Draw Header Accent
      docPdf.setFillColor(79, 70, 229); // Indigo banner
      docPdf.rect(0, 0, 297, 15, "F");

      // Header Text
      docPdf.setTextColor(255, 255, 255);
      docPdf.setFont("Helvetica", "bold");
      docPdf.setFontSize(14);
      const pdfHeaderTitle = slidesPresentationTitle || lessonTitle;
      docPdf.text(`${pdfHeaderTitle.toUpperCase()} - SUNU KİTAPÇIĞI`, 15, 10);

      // Slide Title
      docPdf.setTextColor(31, 41, 55); // Dark text
      docPdf.setFontSize(22);
      docPdf.text(slide.title, 15, 30);

      // Slide Metadata Footer
      docPdf.setFillColor(17, 24, 39);
      docPdf.rect(0, 198, 297, 12, "F");
      docPdf.setTextColor(156, 163, 175);
      docPdf.setFontSize(9);
      docPdf.text(`Sayfa ${idx + 1} / ${slides.length}  |  SIRÇA AKADEMİ AKILLI ÖĞRENME PLATFORMU`, 15, 206);

      // Layout Split (Bullets + Graphic)
      // Bullets text
      docPdf.setTextColor(55, 65, 81);
      docPdf.setFont("Helvetica", "normal");
      docPdf.setFontSize(14);

      let verticalOffset = 50;
      slide.bullets.forEach((bullet) => {
        // Clean italics or bold marks for pdf rendering
        const cleanBullet = bullet.replace(/[*#_]+/g, '');
        const splitText = docPdf.splitTextToSize(`• ${cleanBullet}`, 130);
        docPdf.text(splitText, 15, verticalOffset);
        verticalOffset += (splitText.length * 8) + 4;
      });

      // Render the Nanobana 2 illustration if generated
      if (slide.imageUrl) {
        try {
          docPdf.addImage(slide.imageUrl, 'PNG', 150, 40, 130, 98);
        } catch (e) {
          console.error("Failed to add image to PDF slide:", e);
        }
      } else {
        // Placeholder rectangle
        docPdf.setDrawColor(209, 213, 219);
        docPdf.rect(150, 40, 130, 98);
        docPdf.setFontSize(12);
        docPdf.setTextColor(107, 114, 128);
        docPdf.text("Görsel Henüz Üretilmemiş", 195, 90);
      }
    });

    const pdfSaveTitle = slidesPresentationTitle || lessonTitle;
    docPdf.save(`${pdfSaveTitle.replace(/\s+/g, '_')}_Sunu_Notu.pdf`);
  };

  // Export Slide presentation as a dynamic PPTX slide deck
  const downloadPPTXPresentation = () => {
    const pptxDeck = new pptxgen();
    pptxDeck.layout = 'LAYOUT_169'; // High resolution HD layout

    slides.forEach((slide, idx) => {
      const pptxSlide = pptxDeck.addSlide();

      // Custom background styling
      pptxSlide.background = { fill: "F9FAFB" };

      // Top title
      pptxSlide.addText(slide.title, {
        x: 0.5,
        y: 0.4,
        w: 9.0,
        h: 0.8,
        fontSize: 28,
        bold: true,
        color: "1F2937",
        fontFace: "Arial"
      });

      // Left Bullet points
      const bulletObjects = slide.bullets.map(b => ({
        text: b.replace(/[*#_]+/g, ''),
        options: { bullet: true, indentLevel: 0 }
      }));

      pptxSlide.addText(bulletObjects, {
        x: 0.5,
        y: 1.5,
        w: 5.5,
        h: 4.8,
        fontSize: 16,
        color: "374151",
        lineSpacing: 24,
        fontFace: "Arial"
      });

      // Right image (Nanobana 2 generated concept graph)
      if (slide.imageUrl) {
        pptxSlide.addImage({
          data: slide.imageUrl, // directly receives data URI
          x: 6.3,
          y: 1.5,
          w: 6.5,
          h: 4.8
        });
      } else {
        // Draw standard grey mockup frame with text
        pptxSlide.addText("[Nanobana 2 Şeması Henüz Üretilmemiş]", {
          x: 6.3,
          y: 1.5,
          w: 6.5,
          h: 4.8,
          align: "center",
          valign: "middle",
          color: "6B7280",
          fontSize: 14,
          fill: { color: "E5E7EB" }
        });
      }

      // Add educational logo/brand footer
      pptxSlide.addText("SIRCÂ AKADEMİ | Akıllı Öğrenme Rehberi", {
        x: 0.5,
        y: 6.8,
        w: 12.3,
        h: 0.3,
        fontSize: 10,
        color: "9CA3AF"
      });
    });

    const pptxSaveTitle = slidesPresentationTitle || lessonTitle;
    pptxDeck.writeFile({ fileName: `${pptxSaveTitle.replace(/\s+/g, '_')}_Ders_Slaytları.pptx` });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-neutral-900 border border-neutral-800 text-white w-full max-w-6xl h-[90vh] rounded-3xl overflow-hidden flex flex-col shadow-2xl relative"
      >
        {/* Progress bar info */}
        {progressStatus && (
          <div className="absolute top-0 inset-x-0 z-50 bg-indigo-600 text-white py-1.5 px-4 text-center text-xs font-bold leading-none animate-pulse flex items-center justify-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>{progressStatus}</span>
          </div>
        )}

        {/* Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-neutral-800 flex items-center justify-between gap-3 shrink-0 bg-neutral-900">
          <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
            <div className="p-2 bg-indigo-600/20 rounded-xl sm:rounded-2xl border border-indigo-500/30 shrink-0">
              <Layers className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-400" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-extrabold text-xs sm:text-sm md:text-base tracking-tight text-neutral-100 uppercase truncate" title={slidesPresentationTitle || 'Ders Slaytları & Görsel Özeti'}>
                {slidesPresentationTitle || 'Ders Slaytları & Görsel Özeti'}
              </h3>
              <p className="text-[9px] sm:text-[10px] text-neutral-400 font-bold uppercase tracking-widest truncate max-w-[130px] xs:max-w-[200px] sm:max-w-md md:max-w-lg" title={lessonTitle}>
                Konu: {lessonTitle}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            {slides.length > 0 && (
              <div className="hidden sm:flex items-center bg-neutral-800 border border-neutral-700/50 p-1 rounded-2xl">
                <button 
                  onClick={downloadPPTXPresentation}
                  className="flex items-center gap-1 bg-transparent hover:bg-neutral-700 font-bold text-[10px] uppercase text-neutral-300 px-3 py-1.5 rounded-xl transition-all"
                  title="Powerpoint (.pptx) İndir"
                >
                  <FileDown className="w-3.5 h-3.5 text-amber-500" />
                  <span>PPTX İndir</span>
                </button>
                <div className="w-[1px] h-4 bg-neutral-700 mx-1" />
                <button 
                  onClick={downloadPDFBooklet}
                  className="flex items-center gap-1 bg-transparent hover:bg-neutral-700 font-bold text-[10px] uppercase text-neutral-300 px-3 py-1.5 rounded-xl transition-all"
                  title="Kitapçık (.pdf) İndir"
                >
                  <Download className="w-3.5 h-3.5 text-rose-500" />
                  <span>PDF İndir</span>
                </button>
              </div>
            )}
            <button 
              onClick={onClose}
              className="bg-red-600 hover:bg-red-700 text-white px-3 sm:px-4 py-2 rounded-xl transition-all border border-red-500 flex items-center justify-center gap-1.5 font-black text-[10px] uppercase shadow-lg cursor-pointer shrink-0 active:scale-95"
              title="Kapat"
            >
              <X className="w-3.5 h-3.5 text-white" />
              <span>KAPAT</span>
            </button>
          </div>
        </div>

        {/* Content Panel Area */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-6 relative">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center space-y-4">
              <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin" />
              <p className="text-sm font-bold text-neutral-400 uppercase tracking-widest animate-pulse">Konu Slaytları Yükleniyor...</p>
            </div>
          ) : slides.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-6 max-w-md mx-auto">
              <div className="w-16 h-16 bg-neutral-800 border border-neutral-700 rounded-3xl flex items-center justify-center shadow-lg">
                <BookOpen className="w-8 h-8 text-neutral-400" />
              </div>
              <div>
                <h4 className="font-extrabold text-base uppercase mb-2 text-white">Bu Ders İçin Görsel Slayt Yok</h4>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Bu dersin görsel slaytları, zihin şemaları ve Nanobana 2 çizimleri henüz oluşturulmamıştır. Yapay zeka ile anında ders ünitelerini şematik slaytlar şeklinde çıkarabilirsiniz.
                </p>
              </div>
              <button 
                onClick={generatePresentationSlides}
                disabled={generating}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-500 shadow-md font-extrabold text-xs uppercase tracking-widest py-3 px-6 rounded-2xl transition-all active:scale-95 flex items-center justify-center space-x-2 disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Oluşturuluyor...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Ders Slaytlarını Yapay Zekayla Üret</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="h-full flex flex-col">
              {/* Primary Slide Panel: Side-by-side or Stacked layout */}
              <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0 min-h-[460px]">
                {/* Left Card: Bullet points list */}
                <div className="lg:col-span-6 bg-neutral-950/80 border border-neutral-800 rounded-3xl p-6 flex flex-col h-full relative overflow-y-auto shadow-inner">
                  
                  {isEditing ? (
                    <div className="space-y-4 flex-1 flex flex-col">
                      <div>
                        <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-widest mb-1.5">Slayt Başlığı</label>
                        <input 
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full bg-neutral-900 border border-neutral-700 rounded-xl px-4 py-2.5 text-sm font-extrabold uppercase tracking-tight text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div className="flex-1 flex flex-col">
                        <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-widest mb-1.5">Slayt Maddeleri (Her Satır Bir Madde)</label>
                        <textarea 
                          value={editBulletsText}
                          onChange={(e) => setEditBulletsText(e.target.value)}
                          className="w-full flex-1 min-h-[140px] bg-neutral-900 border border-neutral-700 rounded-xl p-4 text-xs font-semibold leading-relaxed text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-widest mb-1.5">Nanobana Görsel Üretim Promptu (İngilizce)</label>
                        <textarea
                          rows={2}
                          value={editImagePrompt}
                          onChange={(e) => setEditImagePrompt(e.target.value)}
                          className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-3 text-[11px] font-mono leading-normal text-neutral-300 focus:outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div className="flex items-center gap-3 pt-2 shrink-0">
                        <button 
                          onClick={saveSlideTextChanges}
                          className="flex-1 bg-emerald-600 hover:bg-emerald-500 font-extrabold text-xs uppercase text-white py-2.5 rounded-xl shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5"
                        >
                          <Check size={14} /> Kaydet
                        </button>
                        <button 
                          onClick={() => setIsEditing(false)}
                          className="flex-1 bg-neutral-800 hover:bg-neutral-700 font-extrabold text-xs uppercase text-neutral-400 py-2.5 rounded-xl transition-all flex items-center justify-center gap-1.5"
                        >
                          <X size={14} /> İptal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col h-full">
                      {/* Badge and Slide Number */}
                      <div className="flex justify-between items-center mb-4 shrink-0">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
                          <span className="text-[9px] font-bold tracking-widest uppercase text-indigo-400">SLAYT {currentIndex + 1} / {slides.length}</span>
                        </div>
                        {isAdmin && (
                          <button 
                            onClick={startEditSlideText}
                            className="text-[10px] font-black uppercase text-indigo-300 hover:text-indigo-400 transition-colors flex items-center gap-1 bg-indigo-950/40 border border-indigo-900/50 px-2.5 py-1 rounded-full cursor-pointer"
                          >
                            <Edit size={10} /> Metni Düzenle
                          </button>
                        )}
                      </div>

                      {/* Title */}
                      <h4 className="text-xl md:text-2xl font-black mb-6 border-b border-neutral-800 pb-3 leading-tight tracking-tight text-white uppercase select-text">
                        {slides[currentIndex]?.title}
                      </h4>

                      {/* Bullet list */}
                      <ul className="space-y-4 flex-1 overflow-y-auto pr-1 select-text">
                        {slides[currentIndex]?.bullets?.map((bullet, bIdx) => {
                          const formattedHtml = formatExamKeywords(bullet);
                          return (
                            <motion.li 
                              key={bIdx}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: bIdx * 0.08 }}
                              className="text-xs md:text-sm font-semibold text-neutral-200 leading-relaxed bg-neutral-900/40 p-3.5 rounded-2xl border border-neutral-800/60 flex items-start gap-3 shadow-[0_2px_8px_rgba(0,0,0,0.15)] hover:border-neutral-700 transition-all select-text"
                            >
                              <span className="w-5 h-5 bg-indigo-950/60 rounded-lg flex items-center justify-center text-indigo-400 text-[10px] font-black tracking-tighter shrink-0 mt-0.5 border border-indigo-900/30">
                                {bIdx + 1}
                              </span>
                              <div className="flex-1" dangerouslySetInnerHTML={{ __html: formattedHtml }} />
                            </motion.li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Right Card: Nanobana 2 generated illustration with visual design & edit tool */}
                <div className="lg:col-span-6 bg-neutral-950/80 border border-neutral-800 rounded-3xl p-6 flex flex-col justify-between h-full relative overflow-y-auto shadow-inner">
                  <div className="flex flex-col h-full justify-between">
                    {/* Header */}
                    <div className="flex justify-between items-center mb-4 shrink-0">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4.5 h-4.5 text-amber-500 animate-bounce" />
                        <span className="text-[9px] font-black tracking-widest uppercase text-amber-400">NANOBANA 2 AKILLI ÇİZİCİ</span>
                      </div>
                      
                      {slides[currentIndex]?.imageUrl && (
                        <div className="flex gap-1.5">
                          <button 
                            onClick={() => downloadSingleImage(slides[currentIndex])}
                            className="bg-neutral-800 hover:bg-neutral-700 text-neutral-300 p-1.5 rounded-xl transition-all border border-neutral-700/50"
                            title="Resmi İndir"
                          >
                            <Download size={12} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Image Container Panel */}
                    <div className="flex-1 flex items-center justify-center min-h-[220px] bg-neutral-900 border border-neutral-800 rounded-2xl relative overflow-hidden group shadow-md select-none">
                      {slides[currentIndex]?.imageUrl ? (
                        <div 
                          className="relative w-full h-full flex items-center justify-center cursor-zoom-in group/img-overlay"
                          onClick={() => setLightboxImage(slides[currentIndex]?.imageUrl || null)}
                          title="Görseli büyütmek için tıklayın"
                        >
                          <img 
                            src={slides[currentIndex]?.imageUrl} 
                            alt={slides[currentIndex]?.title}
                            className="max-h-[300px] w-auto object-contain transition-transform duration-300 group-hover/img-overlay:scale-102"
                            referrerPolicy="no-referrer"
                          />
                          
                          {/* Hover Overlay with Magnifying Glass Indicator */}
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover/img-overlay:opacity-100 transition-opacity duration-250 flex flex-col items-center justify-center gap-1.5">
                            <div className="p-3 bg-neutral-950/90 rounded-2xl border border-neutral-800 flex items-center justify-center text-white gap-2 shadow-xl shrink-0">
                              <ZoomIn size={15} className="text-indigo-400 animate-pulse" />
                              <span className="text-[10px] font-extrabold uppercase tracking-wider">BÜYÜTMEK İÇİN TIKLA</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="text-center p-6 space-y-4">
                          <div className="w-12 h-12 rounded-2xl bg-indigo-950/40 border border-indigo-900/30 flex items-center justify-center mx-auto text-indigo-400 animate-pulse">
                            <Sparkles className="w-6 h-6" />
                          </div>
                          <div>
                            <p className="text-xs font-bold uppercase text-neutral-200">Görsel Çizimi Hazır Değil</p>
                            <p className="text-[10px] text-neutral-400 max-w-xs mx-auto leading-normal mt-1">Slayt konusu için şematik, sanatsal akıl kartı çizimini hemen başlatın.</p>
                          </div>
                          <button
                            onClick={() => generateSlideVisual(currentIndex)}
                            disabled={generatingImage}
                            className="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-[10px] uppercase tracking-wider py-2 px-4 rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 mx-auto active:scale-95 disabled:opacity-50"
                          >
                            <RefreshCw size={12} className={generatingImage ? "animate-spin" : ""} />
                            <span>Görseli Nanobana 2 ile Üret</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Image Prompt Display and Visual Editor Trigger */}
                    <div className="mt-4 shrink-0 space-y-3 select-text">
                      <div className="bg-neutral-950 border border-neutral-800/40 rounded-2xl p-3">
                        <span className="block text-[8px] font-black uppercase text-neutral-400 tracking-wider mb-1">Görsel Şema Tasarım Komutu:</span>
                        <p className="text-[10px] text-neutral-300 italic leading-normal font-mono select-text truncate" title={slides[currentIndex]?.imagePrompt}>
                          "{slides[currentIndex]?.imagePrompt}"
                        </p>
                      </div>

                      {slides[currentIndex]?.imageUrl && (
                        <div className="flex flex-col gap-2">
                          {showImageEditor ? (
                            <motion.div 
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="bg-neutral-900 border border-neutral-700/60 p-3 rounded-2xl space-y-2"
                            >
                              <span className="block text-[9px] font-bold text-indigo-300 uppercase tracking-wider">Hata Bildir veya Üzerindeki Yazıyı / Çizimi Değiştir</span>
                              <div className="flex">
                                <input 
                                  type="text"
                                  value={imageEditPrompt}
                                  onChange={(e) => setImageEditPrompt(e.target.value)}
                                  placeholder="Örn: Slayt üzerindeki yazıyı Türkçe 'KAMU HUKUKU' yap ve diyagramı sadeleştir..."
                                  className="flex-1 bg-neutral-950 border border-neutral-700 rounded-l-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                                />
                                <button 
                                  onClick={editSlideVisualWithAI}
                                  disabled={generatingImage || !imageEditPrompt.trim()}
                                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-[10px] uppercase tracking-widest px-4 rounded-r-xl transition-all disabled:opacity-50"
                                >
                                  {generatingImage ? "Sürec..." : "Yeniden Üret"}
                                </button>
                              </div>
                              <button 
                                onClick={() => { setShowImageEditor(false); setImageEditPrompt(""); }}
                                className="text-[10px] font-semibold text-neutral-400 hover:text-white transition-colors"
                              >
                                Vazgeç
                              </button>
                            </motion.div>
                          ) : (
                            <button 
                              onClick={() => setShowImageEditor(true)}
                              className="w-full bg-neutral-900 hover:bg-neutral-800 border-2 border-dashed border-neutral-800 hover:border-neutral-700 text-neutral-300 font-extrabold text-[10px] uppercase tracking-wider py-2 rounded-xl transition-all active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Sliders size={12} className="text-amber-400" />
                              <span>Resimdeki Yazıyı veya Çizimi Düzenle (NotebookLM)</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Navigation Controls */}
              <div className="flex justify-between items-center mt-6 pt-4 border-t border-neutral-800 shrink-0 select-none">
                <button 
                  onClick={goToPrev}
                  disabled={currentIndex === 0}
                  className="bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 disabled:hover:bg-neutral-800 text-neutral-100 p-3 rounded-2xl transition-all border border-neutral-700/50 flex items-center justify-center cursor-pointer"
                >
                  <ArrowLeft size={16} />
                </button>

                {/* Bullets index dots selection bar */}
                <div className="flex space-x-2 select-none overflow-x-auto py-1 max-w-xs md:max-w-md">
                  {slides.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setCurrentIndex(idx)}
                      className={`h-2.5 rounded-full transition-all cursor-pointer ${currentIndex === idx ? 'w-8 bg-indigo-500' : 'w-2.5 bg-neutral-700 hover:bg-neutral-600'}`}
                      title={`Slide ${idx + 1}`}
                    />
                  ))}
                </div>

                <div className="flex gap-2">
                  <button 
                    onClick={goToNext}
                    disabled={currentIndex === slides.length - 1}
                    className="bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 disabled:hover:bg-neutral-800 text-neutral-100 p-3 rounded-2xl transition-all border border-neutral-700/50 flex items-center justify-center cursor-pointer"
                  >
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </motion.div>

      {/* Lightbox / Expanded Image Modal */}
      <AnimatePresence>
        {lightboxImage && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-neutral-950/98 backdrop-blur-2xl flex flex-col justify-between p-4 md:p-8 select-none"
            onClick={() => setLightboxImage(null)}
          >
            {/* Lightbox Header with high-contrast, clickable close indicators */}
            <div className="w-full flex justify-between items-center z-[10000] p-4 bg-neutral-900/90 border-b border-neutral-800 absolute top-0 inset-x-0">
              <div className="px-2">
                <h4 className="font-black text-xs md:text-sm text-neutral-100 uppercase tracking-tight max-w-[180px] sm:max-w-md truncate">
                  {slides[currentIndex]?.title}
                </h4>
                <p className="text-[9px] text-indigo-400 font-extrabold uppercase tracking-widest mt-0.5">NANOBANA 2 ŞEMA DETAY GÖRÜNÜMÜ</p>
              </div>
              
              <div className="flex items-center space-x-3 px-2">
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    downloadSingleImage(slides[currentIndex]);
                  }}
                  className="bg-neutral-800 hover:bg-neutral-700 text-neutral-100 px-3 py-2 rounded-xl transition-all border border-neutral-700 flex items-center justify-center gap-1.5 font-black text-[10px] uppercase shadow-lg cursor-pointer"
                  title="Resmi İndir"
                >
                  <Download className="w-4 h-4 text-emerald-400" />
                  <span className="hidden sm:inline">İNDİR</span>
                </button>
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxImage(null);
                  }}
                  className="bg-red-600 hover:bg-red-700 text-white p-2 sm:px-3 sm:py-2 rounded-xl transition-all border border-red-500 flex items-center justify-center gap-1 font-black text-[10px] uppercase shadow-lg cursor-pointer active:scale-95"
                  title="Kapat"
                >
                  <X className="w-4 h-4 text-white" />
                  <span className="hidden sm:inline">KAPAT</span>
                </button>
              </div>
            </div>

            {/* Central Image Viewport */}
            <div className="flex-1 flex items-center justify-center p-4 pt-24 pb-16">
              <motion.div
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                transition={{ type: "spring", damping: 25, stiffness: 200 }}
                className="relative max-h-full max-w-full flex items-center justify-center"
                onClick={(e) => e.stopPropagation()}
              >
                <img 
                  src={lightboxImage} 
                  alt={slides[currentIndex]?.title || "Şema"}
                  className="max-h-[70vh] max-w-full rounded-2xl object-contain shadow-[0_25px_50px_-12px_rgba(0,0,0,0.8)] border border-neutral-800 bg-neutral-900"
                  referrerPolicy="no-referrer"
                />
              </motion.div>
            </div>

            {/* Lightbox Footer Prompt */}
            <div className="w-full flex justify-center items-center py-4 bg-neutral-900/60 border-t border-neutral-800/20 absolute bottom-0 inset-x-0">
              <p className="text-[9px] font-mono tracking-wider text-neutral-400 select-text max-w-3xl text-center px-4 line-clamp-2" title={slides[currentIndex]?.imagePrompt}>
                Slayt Detayı: "{slides[currentIndex]?.imagePrompt || slides[currentIndex]?.title}"
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
