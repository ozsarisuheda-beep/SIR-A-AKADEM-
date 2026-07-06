import React, { useState } from 'react';
import { db } from '../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { 
  Sparkles, Plus, Trash2, ArrowUp, ArrowDown, Image as ImageIcon, 
  Loader2, Save, FileText, MoveUp, MoveDown, HelpCircle, 
  ChevronRight, ZoomIn, CheckCircle, RefreshCw, X
} from 'lucide-react';

interface Slide {
  title: string;
  bullets: string[];
  imagePrompt: string;
  imageUrl?: string;
}

interface AdminSlideshowEditorProps {
  test: any;
  course: any;
  lesson: any;
  onUpdate: (updatedTest: any) => void;
}

export default function AdminSlideshowEditor({ test, course, lesson, onUpdate }: AdminSlideshowEditorProps) {
  const [slides, setSlides] = useState<Slide[]>((test.slides || []) as Slide[]);
  const [testTitle, setTestTitle] = useState<string>(test.title || '');
  const [isSaving, setIsSaving] = useState(false);
  const [activeZoomImage, setActiveZoomImage] = useState<string | null>(null);
  const [generatingIndex, setGeneratingIndex] = useState<Record<number, boolean>>({});
  const [errorStatus, setErrorStatus] = useState<string | null>(null);
  const [successStatus, setSuccessStatus] = useState<string | null>(null);

  // New slide form states
  const [newSlideTitle, setNewSlideTitle] = useState('');
  const [newSlideBullets, setNewSlideBullets] = useState('');
  const [newSlidePrompt, setNewSlidePrompt] = useState('');
  const [isAddingNew, setIsAddingNew] = useState(false);

  const saveToFirebase = async (updatedSlides: Slide[], newTitle: string) => {
    setIsSaving(true);
    setErrorStatus(null);
    setSuccessStatus(null);
    try {
      const docRef = doc(db, 'courses', course.id, 'lessons', lesson.id, 'tests', test.id);
      await updateDoc(docRef, {
        slides: updatedSlides,
        title: newTitle
      });
      
      const updatedTest = { ...test, slides: updatedSlides, title: newTitle };
      onUpdate(updatedTest);
      setSuccessStatus('Sunum ve şematik görseller başarıyla güncellendi!');
      setTimeout(() => setSuccessStatus(null), 3000);
    } catch (err: any) {
      console.error('Failed to save slideshow:', err);
      setErrorStatus('Değişiklikler kaydedilirken hata oluştu: ' + (err.message || String(err)));
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateSlideField = (index: number, field: keyof Slide, value: any) => {
    const next = [...slides];
    next[index] = { ...next[index], [field]: value };
    setSlides(next);
  };

  const handleUpdateSlideBullets = (index: number, textValue: string) => {
    const next = [...slides];
    const bulletList = textValue.split('\n').map(b => b.trim()).filter(b => b.length > 0);
    next[index] = { ...next[index], bullets: bulletList };
    setSlides(next);
  };

  const moveSlide = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === slides.length - 1) return;

    const next = [...slides];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const temp = next[index];
    next[index] = next[targetIndex];
    next[targetIndex] = temp;

    setSlides(next);
  };

  const deleteSlide = (index: number) => {
    if (!window.confirm('Bu slaytı silmek istediğinizden emin misiniz?')) return;
    const next = slides.filter((_, i) => i !== index);
    setSlides(next);
  };

  const generateImageForSlide = async (index: number) => {
    const slide = slides[index];
    if (!slide.imagePrompt) {
      alert('Görsel üretmek için bir Görsel Betimleme (Prompt) girmelisiniz!');
      return;
    }

    setGeneratingIndex(prev => ({ ...prev, [index]: true }));
    setErrorStatus(null);

    try {
      const promptContext = `SLAYT BAŞLIĞI: "${slide.title}". 
SLAYT İÇERİĞİ/MADDELERİ:
${slide.bullets.map((b: any) => `- ${b}`).join("\n")}

TALİMAT: Yukarıdaki slayt içeriğine TAM UYUMLU, bu konu anlatımındaki bilgileri şematize eden, akademik düzeyde görsel bir bilgi kartı / zihin haritası / slayt şablonu çizimi üret. Görselde konuyla alakalı simgeler, şematik gösterimler ve temiz tipografi bulunmalıdır.
ÖZEL DETAY: ${slide.imagePrompt}`;

      const res = await fetch('/api/gemini/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptContext,
          aspectRatio: '16:9'
        })
      });

      if (!res.ok) {
        throw new Error('Görsel üreteci sunucu hatası verdi.');
      }

      const data = await res.json();
      if (data.imageUrl) {
        handleUpdateSlideField(index, 'imageUrl', data.imageUrl);
        // Automatically save back to DB whenever an image is successfully generated
        const nextSlides = [...slides];
        nextSlides[index] = { ...nextSlides[index], imageUrl: data.imageUrl };
        await saveToFirebase(nextSlides, testTitle);
      } else {
        throw new Error('Görsel verisi boş döndü.');
      }
    } catch (err: any) {
      console.error('Image generation error:', err);
      setErrorStatus(`Slayt ${index + 1} için görsel üretilirken hata oluştu: ` + (err.message || String(err)));
    } finally {
      setGeneratingIndex(prev => ({ ...prev, [index]: false }));
    }
  };

  const addNewSlide = () => {
    if (!newSlideTitle.trim()) {
      alert('Slayt başlığı girmelisiniz!');
      return;
    }

    const bulletList = newSlideBullets.split('\n').map(b => b.trim()).filter(b => b.length > 0);
    const nSlide: Slide = {
      title: newSlideTitle,
      bullets: bulletList,
      imagePrompt: newSlidePrompt,
    };

    const nextSlides = [...slides, nSlide];
    setSlides(nextSlides);
    
    // Reset form
    setNewSlideTitle('');
    setNewSlideBullets('');
    setNewSlidePrompt('');
    setIsAddingNew(false);
  };

  return (
    <div className="bg-white p-4 md:p-8 rounded-[2rem] border border-neutral-100 shadow-sm relative">
      <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-neutral-100 pb-6 mb-8 gap-4">
        <div>
          <span className="text-[10px] bg-indigo-50 text-indigo-600 px-3 py-1 rounded-full font-black uppercase tracking-widest inline-flex items-center gap-1.5 mb-2 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 fill-current animate-pulse" /> Slayt Sunumu & Şematik Görsel Yönetimi
          </span>
          <h2 className="text-xl md:text-2xl font-black text-neutral-800 tracking-tight flex items-center">
            {isSaving ? <Loader2 className="w-6 h-6 animate-spin mr-2 text-indigo-600" /> : <FileText className="w-6 h-6 mr-2 text-indigo-500" />}
            Sunum İçeriğini Düzenle
          </h2>
          <p className="text-neutral-400 text-xs mt-1 font-medium">Bu sunumdaki slaytları, anlatım maddelerini ve yapay zeka şematik görsel çizimlerini kontrol edebilirsiniz.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setIsAddingNew(prev => !prev)}
            className="px-5 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all flex items-center gap-2 border border-neutral-200/50 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            {isAddingNew ? 'KAPAT' : 'YENİ SLAYT EKLE'}
          </button>

          <button
            disabled={isSaving}
            onClick={() => saveToFirebase(slides, testTitle)}
            className="px-6 py-2.5 bg-gradient-to-br from-indigo-600 to-indigo-700 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest hover:opacity-95 hover:shadow-lg hover:scale-[1.01] transition-all flex items-center gap-2 filter drop-shadow-md disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            TÜMÜNÜ KAYDET
          </button>
        </div>
      </div>

      {errorStatus && (
        <div className="bg-red-50 border border-red-100 text-red-600 p-4 rounded-2xl text-xs font-bold flex items-center gap-3 mb-6 animate-fade-in shadow-sm">
          <X className="w-4 h-4 text-red-500 flex-shrink-0" />
          <span>{errorStatus}</span>
        </div>
      )}

      {successStatus && (
        <div className="bg-emerald-50 border border-emerald-100 text-emerald-600 p-4 rounded-2xl text-xs font-bold flex items-center gap-3 mb-6 animate-fade-in shadow-sm animate-pulse">
          <CheckCircle className="w-4 h-4 text-emerald-500 flex-shrink-0" />
          <span>{successStatus}</span>
        </div>
      )}

      {/* Title Editor */}
      <div className="mb-8 bg-indigo-50/40 border border-indigo-100/50 p-6 rounded-3xl">
        <label className="block text-[10px] font-black text-indigo-900 uppercase tracking-widest mb-2">Sunum Başlığı</label>
        <input 
          type="text"
          value={testTitle}
          onChange={(e) => setTestTitle(e.target.value)}
          placeholder="Ders Slayt Sunumu Başlığı"
          className="w-full bg-white border border-indigo-100/80 p-3 px-4 rounded-2xl font-black text-sm text-neutral-800 focus:ring-2 ring-indigo-500 outline-none shadow-sm transition-all"
        />
      </div>

      {/* Add New Slide Block */}
      {isAddingNew && (
        <div className="mb-8 border-2 border-dashed border-indigo-200 bg-indigo-50/10 p-6 rounded-[2rem] animate-fade-in">
          <h3 className="text-sm font-black text-indigo-950 uppercase tracking-widest mb-4 flex items-center gap-2">
            <Plus className="w-4 h-4 text-indigo-600" /> Yeni Slayt Oluştur
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-1.5">Slayt Başlığı</label>
                <input 
                  type="text"
                  value={newSlideTitle}
                  onChange={(e) => setNewSlideTitle(e.target.value)}
                  placeholder="Slayt Başlığı Girin"
                  className="w-full bg-white border border-neutral-200 p-3 rounded-xl text-xs font-bold outline-none focus:ring-2 ring-indigo-500 shadow-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-1.5">Anlatım Maddeleri (Her satıra bir tane)</label>
                <textarea 
                  rows={4}
                  value={newSlideBullets}
                  onChange={(e) => setNewSlideBullets(e.target.value)}
                  placeholder="Slayt içeriğindeki maddeleri satır satır yazın"
                  className="w-full bg-white border border-neutral-200 p-3 rounded-xl text-xs font-semibold outline-none focus:ring-2 ring-indigo-500 shadow-sm"
                />
              </div>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-neutral-400 uppercase tracking-widest mb-1.5 flex items-center justify-between">
                  <span>Görsel Betimleme (Nanobana 2 Prompt)</span>
                  <span className="text-[8px] text-amber-600 font-bold">İngilizce önerilir</span>
                </label>
                <textarea 
                  rows={6}
                  value={newSlidePrompt}
                  onChange={(e) => setNewSlidePrompt(e.target.value)}
                  placeholder="e.g. A flat design vector illustration of a brain with glowing synapses, soft blue corporate colors. Educational diagram. Clean background."
                  className="w-full bg-white border border-neutral-200 p-3 rounded-xl text-xs font-semibold outline-none focus:ring-2 ring-indigo-500 shadow-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button 
                  onClick={() => setIsAddingNew(false)}
                  className="px-4 py-2 text-xs font-bold text-neutral-500 hover:text-neutral-700 hover:bg-neutral-100 rounded-xl transition-all"
                >
                  İptal
                </button>
                <button 
                  onClick={addNewSlide}
                  className="px-5 py-2 bg-indigo-600 text-white font-black text-[10px] uppercase tracking-wider rounded-xl hover:bg-indigo-700 transition-all shadow"
                >
                  Slaytı Ekle
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Empty State */}
      {slides.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-neutral-200 rounded-[2rem] bg-neutral-50 mb-4">
          <ImageIcon className="w-12 h-12 text-neutral-300 mx-auto mb-3" />
          <h4 className="text-xs font-black text-neutral-700 uppercase tracking-widest">Slayt Bulunamadı</h4>
          <p className="text-[11px] text-neutral-400 mt-1 max-w-sm mx-auto leading-relaxed">Bu sunum henüz boş. Yukarıdaki buton yardımıyla yeni slayt şemaları üretebilir veya ekleyebilirsiniz.</p>
        </div>
      ) : (
        /* Slides List */
        <div className="space-y-6">
          {slides.map((slide, idx) => (
            <div key={idx} className="border border-neutral-100 hover:border-indigo-100 hover:shadow-md transition-all rounded-[2rem] p-4 md:p-6 bg-white flex flex-col lg:flex-row gap-6">
              
              {/* Left Action Indicators */}
              <div className="flex flex-row lg:flex-col items-center justify-between lg:justify-start gap-2 lg:border-r lg:border-neutral-100 lg:pr-4 flex-shrink-0">
                <span className="h-8 w-8 rounded-full bg-neutral-900 text-white flex items-center justify-center font-black text-xs">
                  {idx + 1}
                </span>

                <div className="flex flex-row lg:flex-col gap-1.5">
                  <button
                    disabled={idx === 0}
                    onClick={() => moveSlide(idx, 'up')}
                    className="p-1.5 hover:bg-neutral-100 rounded-lg text-neutral-500 hover:text-indigo-600 transition-colors disabled:opacity-30Touch shadow-sm border border-neutral-100"
                    title="Yukarı Taşı"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    disabled={idx === slides.length - 1}
                    onClick={() => moveSlide(idx, 'down')}
                    className="p-1.5 hover:bg-neutral-100 rounded-lg text-neutral-500 hover:text-indigo-600 transition-colors disabled:opacity-30Touch shadow-sm border border-neutral-100"
                    title="Aşağı Taşı"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => deleteSlide(idx)}
                    className="p-1.5 hover:bg-red-50 rounded-lg text-neutral-300 hover:text-red-600 transition-colors shadow-sm border border-neutral-100"
                    title="İçeriği Sil"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Main Contents editor */}
              <div className="flex-1 space-y-4">
                <div>
                  <label className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest mb-1">Slayt Başlığı</label>
                  <input 
                    type="text"
                    value={slide.title}
                    onChange={(e) => handleUpdateSlideField(idx, 'title', e.target.value)}
                    placeholder="Slayt Başlığı"
                    className="w-full bg-neutral-50 focus:bg-white border border-neutral-100 p-2 px-3 rounded-xl font-bold text-xs outline-none focus:ring-2 ring-indigo-500 shadow-sm transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest mb-1 flex items-center justify-between">
                    <span>Maddeler</span>
                    <span className="text-[7px] text-neutral-400 font-bold">Virgül yerine her maddeyi yeni satıra yazın</span>
                  </label>
                  <textarea 
                    rows={3}
                    value={slide.bullets.join('\n')}
                    onChange={(e) => handleUpdateSlideBullets(idx, e.target.value)}
                    placeholder="Slayt maddeleri"
                    className="w-full bg-neutral-50 focus:bg-white border border-neutral-100 p-2.5 px-3 rounded-xl font-semibold text-xs outline-none focus:ring-2 ring-indigo-500 shadow-sm transition-all leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-[8px] font-black text-neutral-400 uppercase tracking-widest mb-1 flex items-center justify-between">
                    <span>Şematik Görsel Çizim Tarifi (Nanobana 2 Prompt)</span>
                    <span className="text-[7px] text-indigo-500 font-medium font-mono">ENGLSIH FOR BEST RESULTS</span>
                  </label>
                  <textarea 
                    rows={2}
                    value={slide.imagePrompt}
                    onChange={(e) => handleUpdateSlideField(idx, 'imagePrompt', e.target.value)}
                    placeholder="İngilizce görsel detay promptu..."
                    className="w-full bg-neutral-50 focus:bg-white border border-neutral-100 p-2 px-3 rounded-xl font-medium text-xs outline-none focus:ring-2 ring-indigo-500 shadow-sm transition-all leading-relaxed"
                  />
                </div>
              </div>

              {/* Visual Previewer Box */}
              <div className="w-full lg:w-48 bg-neutral-50 rounded-2xl p-3 border border-neutral-100 flex flex-col justify-between items-center text-center gap-3">
                <span className="text-[8px] font-black text-indigo-900 uppercase tracking-widest">Şematik Görsel</span>
                
                {slide.imageUrl ? (
                  <div className="relative group/img overflow-hidden rounded-xl border border-neutral-200/50 bg-white shadow-sm w-full aspect-[16/10] flex items-center justify-center">
                    <img 
                      src={slide.imageUrl}
                      alt={slide.title}
                      className="object-contain w-full h-full"
                    />
                    <button 
                      onClick={() => setActiveZoomImage(slide.imageUrl!)}
                      className="absolute inset-0 bg-neutral-900/40 opacity-0 group-hover/img:opacity-100 transition-all flex items-center justify-center text-white font-bold text-[10px] tracking-wider rounded-xl backdrop-blur-xs"
                    >
                      <ZoomIn className="w-5 h-5 mb-1 mr-1" />
                      GÖRÜNTÜLE
                    </button>
                  </div>
                ) : (
                  <div className="w-full flex-1 aspect-[16/10] bg-neutral-100 rounded-xl flex flex-col items-center justify-center border border-neutral-200/30 p-2">
                    <ImageIcon className="w-6 h-6 text-neutral-300 mb-1" />
                    <span className="text-[7px] text-neutral-400 font-black uppercase">Görsel Yok</span>
                  </div>
                )}

                <button
                  disabled={generatingIndex[idx] || isSaving}
                  onClick={() => generateImageForSlide(idx)}
                  className="w-full py-2 bg-gradient-to-r from-indigo-50 to-indigo-100 hover:from-indigo-600 hover:to-indigo-700 text-indigo-700 hover:text-white rounded-xl text-[9px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1 shadow-sm border border-indigo-200/30 active:scale-95 disabled:opacity-50"
                >
                  {generatingIndex[idx] ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin text-indigo-600" />
                      Çiziliyor...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-2.5 h-2.5" />
                      {slide.imageUrl ? 'YENIDEN ÇIS' : 'GÖRSEL ÜRET'}
                    </>
                  )}
                </button>
              </div>

            </div>
          ))}
        </div>
      )}

      {/* Lightbox / Zoom modal */}
      {activeZoomImage && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-[99999] p-4 animate-fade-in md:p-12">
          <button 
            onClick={() => setActiveZoomImage(null)}
            className="absolute top-4 right-4 text-white hover:text-indigo-400 p-2 bg-white/10 rounded-full transition-all active:scale-95"
          >
            <X className="w-6 h-6" />
          </button>
          
          <div className="max-w-5xl max-h-full aspect-[16/10] bg-white rounded-3xl overflow-hidden shadow-2xl p-2 relative flex items-center justify-center border border-white/20 animate-scale-up">
            <img 
              src={activeZoomImage} 
              alt="Zoomed diagram" 
              className="object-contain w-full h-full rounded-2xl max-w-full max-h-[85vh]"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      )}
    </div>
  );
}
