import React, { useState } from 'react';
import { 
  Sparkles, 
  CheckCircle, 
  XCircle, 
  Loader2, 
  Key, 
  Database, 
  Globe, 
  AlertTriangle, 
  Wrench, 
  RefreshCw, 
  Layers, 
  Check, 
  HelpCircle,
  Terminal,
  Smartphone,
  Bot
} from 'lucide-react';
import { PWADebugModal } from './PWADebugModal';
import { callGeminiDirect } from '../services/geminiService';
import { db, auth, clearLocalCacheButKeepAuth } from '../firebase';
import { collection, query, limit, getDocs, collectionGroup, updateDoc, doc } from 'firebase/firestore';

const DiagnosticPanel: React.FC = () => {
  const [status, setStatus] = useState<'idle' | 'running' | 'success' | 'error'>('idle');
  const [results, setResults] = useState<{
    auth: boolean;
    firestore: boolean;
    gemini: boolean;
    geminiKeyType: string;
    error?: string;
  } | null>(null);

  // Soru Teşhis ve Şık Onarma Eyaletleri
  const [brokenQuestions, setBrokenQuestions] = useState<any[]>([]);
  const [isScanningQuestions, setIsScanningQuestions] = useState(false);
  const [isRepairingQuestions, setIsRepairingQuestions] = useState<string | null>(null); // Soru ID veya "all"
  const [scanMessage, setScanMessage] = useState("");
  const [showPWADebug, setShowPWADebug] = useState(false);

  const runDiagnostics = async () => {
    setStatus('running');
    setResults(null);
    
    let diagResults = {
      auth: false,
      firestore: false,
      gemini: false,
      geminiKeyType: 'Bilinmiyor',
      error: undefined as string | undefined
    };

    try {
      // 1. Auth Check
      diagResults.auth = !!auth.currentUser;

      // 2. Firestore Check
      try {
        const q = query(collection(db, 'global_vocabulary'), limit(1));
        await getDocs(q);
        diagResults.firestore = true;
      } catch (e: any) {
        console.error("Firestore Diag Error:", e);
        diagResults.error = `Firestore Hatası: ${e.message}`;
      }

      // 3. Gemini Check
      try {
        const prompt = "Echo: Diagnostics OK";
        const response = await callGeminiDirect([{ parts: [{ text: prompt }] }], "Return only 'OK'", "gemini-3-flash-preview");
        if (response.includes("OK")) {
          diagResults.gemini = true;
        } else {
          diagResults.error = `Gemini beklenmeyen yanıt döndürdü: ${response}`;
        }
      } catch (e: any) {
        console.error("Gemini Diag Error:", e);
        diagResults.error = (diagResults.error ? diagResults.error + "\n" : "") + `AI Hatası: ${e.message}`;
      }

      setResults(diagResults);
      setStatus(diagResults.gemini && diagResults.firestore ? 'success' : 'error');
    } catch (e: any) {
      setStatus('error');
      setResults({ ...diagResults, error: e.message });
    }
  };

  // Tüm Veritabanındaki Bozuk (Boş Şıklı) Soruları Tara
  const scanBrokenQuestions = async () => {
    setIsScanningQuestions(true);
    setScanMessage("Veritabanındaki tüm sorular taranıyor, lütfen bekleyin...");
    setBrokenQuestions([]);

    try {
      // collectionGroup ile hiyerarşi bağımsız tüm questions alt koleksiyonlarını tek bir sorguyla çekeriz
      const qSnap = await getDocs(collectionGroup(db, 'questions'));
      const pQuestions: any[] = [];

      qSnap.docs.forEach(docSnap => {
        const q = docSnap.data();
        const id = docSnap.id;
        const ref = docSnap.ref;

        // Path modelini parse ederek courseId ve lessonId tespit edelim: 
        // "courses/{courseId}/lessons/{lessonId}/questions/{questionId}"
        const pathSegments = ref.path.split('/');
        const courseId = pathSegments[1] || "";
        const lessonId = pathSegments[3] || "";

        const options = q.options || [];
        
        // EĞER seçenek yoksa, dizi değilse, uzunluğu 5'ten küçükse veya tüm elemanları boşluk/boş metinse bozuk kabul et
        const isBroken = !q.options || 
                           !Array.isArray(q.options) || 
                           q.options.length < 5 || 
                           q.options.every((opt: any) => !opt || String(opt).trim() === "");

        if (isBroken) {
          pQuestions.push({
            id,
            courseId,
            lessonId,
            text: q.text || "",
            options: Array.isArray(options) ? options : [],
            correctAnswer: q.correctAnswer !== undefined ? q.correctAnswer : 0,
            explanation: q.explanation || "",
            order: q.order || 0,
            testId: q.testId || null,
            refPath: ref.path
          });
        }
      });

      // Ders, Konu sıralamasına göre sırala
      pQuestions.sort((a, b) => {
        if (a.courseId !== b.courseId) return a.courseId.localeCompare(b.courseId);
        if (a.lessonId !== b.lessonId) return a.lessonId.localeCompare(b.lessonId);
        return (a.order || 0) - (b.order || 0);
      });

      setBrokenQuestions(pQuestions);
      if (pQuestions.length === 0) {
        setScanMessage("Harika! Veritabanında bozuk veya şıkları eksik olan hiçbir soru bulunamadı.");
      } else {
        setScanMessage(`Tarama Tamamlandı: Toplam ${pQuestions.length} adet bozuk veya şıkları eksik olan soru tespit edildi!`);
      }
    } catch (err: any) {
      console.error("Scanning questions error:", err);
      setScanMessage(`Soru taraması başarısız: ${err.message}`);
    } finally {
      setIsScanningQuestions(false);
    }
  };

  // Tek Bir Soruyu Yapay Zeka ile Akıllıca Onar
  const repairSingleQuestion = async (q: any) => {
    setIsRepairingQuestions(q.id);
    try {
      const prompt = `Sen en kıdemli ÖSYM Ölçme Değerlendirme Kurul Başkanı ve Soru Denetçisisin (AI Dedektör).
Aşağıdaki çoktan seçmeli sorunun seçenekleri (options) kaybolmuş, silinmiş veya boş bırakılmış.
Lütfen sorunun gövdesini (text) ve detaylı çözüm açıklamasını (explanation) son derece dikkatle incele.
Açıklamada yer alan "Doğru Cevap: C) 15" veya "ve cevap C şıkkıdır" gibi ifadelerden doğru olan cevabın ne olduğunu ("15") ve şık kıvramını (C -> index 2) kesin olarak süz.

Seçenekler (options) KESİNLİKLE boş kalmamalıdır. Seçenekler orijinal soru kalitesine mükemmel ve tutarlı olmalıdır.
Örneğin doğru yanıt "15" ise ve bu C şıkkıysa, 5 seçenek dizisinde index 2'ye "15" seçeneğini yerleştir ve diğer 4 seçeneğe son derece mantıklı çeldirici sayılar koy: ["10", "12", "15", "18", "20"].
Doğru seçeneğin yer aldığı index (0=A, 1=B, 2=C, 3=D, 4=E) "correctAnswer" değişkeninde tam sayı olarak yer almalıdır.

ZORUNLU KİMLİK KURALI: 
* Soru kökünde yer alan tüm kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez, yapılamaz vb.) ve Romen rakamlı öncülleri (I-, II-, III-) mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine (örn: <b><u>değildir</u></b>, <b><u>I-</u></b>) yerleştir!

Soru Metni: ${q.text}
Mevcut Çözüm Açıklaması: ${q.explanation}

Lütfen sarsılmaz bir şekilde SADECE aşağıdaki JSON formatında veri döndür (açıklama veya yıldızlar vb. kesinlikle yazma):
{
  "text": "Seçenek kısımları temizlenmiş ve <b><u>...</u></b> ile formatlanmış nihai soru gövdesi",
  "options": ["Seçenek A değeri", "Seçenek B değeri", "Seçenek C değeri", "Seçenek D değeri", "Seçenek E değeri"],
  "correctAnswer": 2,
  "explanation": "Doğru seçeneği de vurgulayan ve <b><u>...</u></b> ile formatlanmış nihai çözüm açıklaması"
}
`;

      const response = await callGeminiDirect([{ parts: [{ text: prompt }] }], "JSON Object", "gemini-3-flash-preview");
      let cleaned = response.trim();
      cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      const parsed = JSON.parse(cleaned);

      if (!parsed.options || !Array.isArray(parsed.options) || parsed.options.length !== 5) {
        throw new Error("AI geçerli 5 seçenekli bir şık dizisi üretmedi.");
      }
      if (typeof parsed.correctAnswer !== 'number' || parsed.correctAnswer < 0 || parsed.correctAnswer > 4) {
        throw new Error("AI geçerli bir doğru cevap indeksi (0-4) üretmedi.");
      }

      // Veritabanı Güncellemesi
      const qRef = doc(db, q.refPath);
      await updateDoc(qRef, {
        text: parsed.text || q.text,
        options: parsed.options,
        correctAnswer: parsed.correctAnswer,
        explanation: parsed.explanation || q.explanation
      });

      // İlerleme durumunu eyalette sil
      setBrokenQuestions(prev => prev.filter(item => item.id !== q.id));
      
      // Çevrimdışı ve yerel önbellekleri silerek anında yeni halin çekilmesini sağla (Süper Kararlılık)
      clearLocalCacheButKeepAuth();
      alert(`Soru başarıyla kurtarıldı! Doğru cevap olarak ${String.fromCharCode(65 + parsed.correctAnswer)} belirlendi ve şıklar listelendi.`);
    } catch (err: any) {
      console.error(`Repair single q ${q.id} failed:`, err);
      alert(`Onarım sırasında hata: ${err.message}`);
    } finally {
      setIsRepairingQuestions(null);
    }
  };

  // Listelenen Tüm Soruları Sırayla ve Otomatik Olarak Onar
  const repairAllBrokenQuestions = async () => {
    if (!confirm(`Listelenen ${brokenQuestions.length} adet soruyu AI ile otomatik olarak onarmak istediğinize emin misiniz?`)) return;

    setIsRepairingQuestions("all");
    let successCount = 0;
    let failCount = 0;

    for (const q of brokenQuestions) {
      try {
        setScanMessage(`Onarılıyor: Soru ID ${q.id} (Sistem Hataları Gideriliyor)...`);
        
        const prompt = `Sen en tecrübeli ÖSYM Sınav Komisyonu başkanı ve Soru Denetçisisin (AI Dedektör).
Aşağıdaki çoktan seçmeli sorunun seçenekleri (options) silinmiş veya boş kalmış.
Lütfen sorunun gövdesini (text) ve detaylı çözüm açıklamasını (explanation) çok dikkatli incele.
Açıklamadaki "Doğru Cevap: C) 15" veya "cevap C şıkkıdır" içeren ifadelerden doğru olan cevabı ve şıkkını tespit et.

Seçenekler (options) KESİNLİKLE boş kalmamalıdır. Seçenekler orijinal soru kalitesine uygun ve tutarlı olmalıdır.
Doğru seçeneğin yer aldığı index correctAnswer olmalıdır (0=A, 1=B, 2=C, 3=D, 4=E).

ZORUNLU KİMLİK KURALI: 
* Soru kökündeki tüm kritik sınav anahtar kelimelerini (yanlıştır, değildir, hangisidir, söylenemez vb.) ve Romen rakamlı öncülleri mutlaka ve tavizsiz olarak <b><u>...</u></b> etiketleri içerisine ekle!

Soru Metni: ${q.text}
Mevcut Çözüm Açıklaması: ${q.explanation}

Lütfen SADECE aşağıdaki JSON formatında veri döndür:
{
  "text": "Formatlanmış nihai soru gövdesi",
  "options": ["A", "B", "C", "D", "E"],
  "correctAnswer": 2,
  "explanation": "Formatlanmış nihai çözüm açıklaması"
}
`;

        const response = await callGeminiDirect([{ parts: [{ text: prompt }] }], "JSON Object", "gemini-3-flash-preview");
        let cleaned = response.trim();
        cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
        const parsed = JSON.parse(cleaned);

        if (parsed.options && Array.isArray(parsed.options) && parsed.options.length === 5 && typeof parsed.correctAnswer === 'number') {
          const qRef = doc(db, q.refPath);
          await updateDoc(qRef, {
            text: parsed.text || q.text,
            options: parsed.options,
            correctAnswer: parsed.correctAnswer,
            explanation: parsed.explanation || q.explanation
          });
          successCount++;
        } else {
          failCount++;
        }

        // Rate limit aşılmaması için küçük bir bekleme ekleyelim
        await new Promise(r => setTimeout(r, 800));
      } catch (err) {
        console.error(`Error repairing question ${q.id}:`, err);
        failCount++;
      }
    }

    clearLocalCacheButKeepAuth();
    setBrokenQuestions([]);
    setIsRepairingQuestions(null);
    setScanMessage(`Toplu Onarım Tamamlandı! Başarıyla Onarılan: ${successCount} adet, Başarısız: ${failCount} adet.`);
    alert(`Toplu seçenek onarımı tamamlandı! Toplam ${successCount} soru başarıyla mükemmel kılınarak geri getirildi.`);
  };

  return (
    <div className="bg-white rounded-[2.5rem] p-8 border border-neutral-100 shadow-sm space-y-8">
      {/* 1. Header Section */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-black tracking-tighter text-neutral-900 uppercase">Sistem Teşhis & Sağlık Paneli</h3>
          <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest mt-1">Uygulamadaki AI, bağlantı ve veri bütünlüğü sorunlarını tespit edip anında onarın</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <button 
            onClick={() => setShowPWADebug(true)}
            className="px-5 py-3 bg-purple-50 text-purple-900 border border-purple-200/80 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-purple-100 transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            <Bot className="w-4 h-4 text-purple-600 animate-pulse" />
            PWA Teşhis Yapay Zekası
          </button>
          <button 
            onClick={runDiagnostics}
            disabled={status === 'running'}
            className="px-6 py-3 bg-neutral-900 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-800 transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
          >
            {status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Bağlantı Teşhisini Başlat
          </button>
        </div>
      </div>

      {/* 2. Diag Results Cards */}
      {results && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <DiagCard 
            title="Oturum Kontrolü" 
            isActive={results.auth} 
            icon={<Globe className="w-5 h-5" />} 
            desc={results.auth ? "Yönetici girişi aktif." : "Giriş yapılmamış veya yetki sorunu."} 
          />
          <DiagCard 
            title="Veritabanı (Firestore)" 
            isActive={results.firestore} 
            icon={<Database className="w-5 h-5" />} 
            desc={results.firestore ? "Firestore bağlantısı aktif ve kararlı." : "Veritabanı erişim sorunu!"} 
          />
          <DiagCard 
            title="Yapay Zeka (Gemini Direct)" 
            isActive={results.gemini} 
            icon={<Key className="w-5 h-5" />} 
            desc={results.gemini ? "Gemini API anahtarı başarıyla doğrulanıyor." : "API anahtarı bulunamadı veya kotası dolmuş!"} 
          />
        </div>
      )}

      {/* 3. Soru Şık Teşhis & Kurtarma Aracı (Yeni Eklenen Kritik Kurtarma Modülü) */}
      <div className="p-6 bg-amber-50 rounded-3xl border border-amber-100 space-y-6">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-black text-amber-950 uppercase tracking-tighter flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Soru Şıkları Teşhis ve Akıllı Onarım Paneli
            </h4>
            <p className="text-[10px] font-bold text-amber-700 uppercase tracking-widest mt-1">
              Testlerdeki şıkları boş veya tanımsız (bozuk) soruları tespit edin ve çözüm açıklamalarından şıkları AI ile mükemmel şekilde kurtarın.
            </p>
          </div>
          <button 
            onClick={scanBrokenQuestions}
            disabled={isScanningQuestions || isRepairingQuestions !== null}
            className="w-full lg:w-auto px-6 py-3 bg-amber-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-amber-700 transition-all flex items-center justify-center gap-2 shadow-md shadow-amber-600/10 disabled:opacity-50"
          >
            {isScanningQuestions ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
            Bozuk Soruları/Şıkları Bul
          </button>
        </div>

        {scanMessage && (
          <div className="text-xs font-bold text-neutral-700 bg-white/70 p-4 rounded-xl border border-neutral-100 flex items-center gap-2">
            <RefreshCw className={`w-3.5 h-3.5 text-neutral-500 ${isScanningQuestions ? 'animate-spin' : ''}`} />
            {scanMessage}
          </div>
        )}

        {brokenQuestions.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">Tespit Edilen Bozuk Sorular Listesi</span>
              <button
                onClick={repairAllBrokenQuestions}
                disabled={isRepairingQuestions !== null}
                className="px-4 py-2 bg-neutral-900 text-white rounded-lg font-black text-[9px] uppercase tracking-wider hover:bg-neutral-800 transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {isRepairingQuestions === "all" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3 text-amber-400" />}
                Tümünü AI ile Düzelt
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-3 pr-2 scrollbar-thin">
              {brokenQuestions.map((q, idx) => (
                <div key={q.id} className="p-4 bg-white rounded-2xl border border-neutral-200 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 bg-neutral-100 rounded text-[9px] font-black text-neutral-500 uppercase tracking-wider">Soru {idx + 1}</span>
                      <span className="text-[9px] font-mono text-neutral-400">ID: {q.id}</span>
                      <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded text-[9px] font-bold">Şıklar Eksik/Boş</span>
                    </div>
                    <p className="text-xs font-bold text-neutral-800 line-clamp-2">{q.text || "(Gövde metni boş!)"}</p>
                    <p className="text-[10px] font-medium text-neutral-400 line-clamp-1 italic">Çözüm: {q.explanation}</p>
                  </div>
                  <button 
                    onClick={() => repairSingleQuestion(q)}
                    disabled={isRepairingQuestions !== null}
                    className="w-full md:w-auto px-4 py-2 bg-emerald-600 text-white rounded-xl font-black text-[9px] uppercase tracking-widest hover:bg-emerald-700 transition-all flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    {isRepairingQuestions === q.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                    Şıkları Kurtar
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 4. Kelime Veri Tamiri Bölümü */}
      {results?.gemini && (
        <div className="p-6 bg-indigo-50 rounded-3xl border border-indigo-100 flex flex-col md:flex-row items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-black text-indigo-900 uppercase tracking-tighter flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600" />
              Kelime Veri Yapısı Tamiri
            </h4>
            <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest mt-1">Kelimelerinin formatını (yıldızlar, eksik kategoriler) toplu olarak düzeltin</p>
          </div>
          <button 
            onClick={async () => {
              if (!confirm("Tüm küresel kelimeler AI ile taranacak ve formatlanacak. Emin misiniz?")) return;
              setStatus('running');
              try {
                const vocabSnap = await getDocs(query(collection(db, 'global_vocabulary')));
                const allVocab = vocabSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
                
                const cleanMarkdown = (text: string) => text.replace(/[*_#~`]/g, '').trim();
                
                let count = 0;
                const batchSize = 10;
                for (let i = 0; i < allVocab.length; i += batchSize) {
                  const chunk = allVocab.slice(i, i + batchSize);
                  const prompt = `Fix the following vocabulary list. 
                  Identify category (verb, noun, etc.) and add a simple English example sentence if missing.
                  Return ONLY a JSON array.
                  Items: ${JSON.stringify(chunk.map(v => ({ id: v.id, word: v.word, translation: v.translation })))}
                  `;
                  
                  const response = await callGeminiDirect([{ parts: [{ text: prompt }] }], "JSON array of cleaned objects", "gemini-3-flash-preview");
                  const fixedData = JSON.parse(response);
                  
                  const { writeBatch, doc } = await import('firebase/firestore');
                  const batch = writeBatch(db);
                  fixedData.forEach((item: any) => {
                     const vRef = doc(db, 'global_vocabulary', item.id);
                     batch.update(vRef, {
                        word: cleanMarkdown(item.word),
                        category: cleanMarkdown(item.category || ""),
                        translation: cleanMarkdown(item.translation),
                        example: cleanMarkdown(item.example || "")
                      });
                  });
                  await batch.commit();
                  count += chunk.length;
                }
                alert(`${count} kelime başarıyla tamir edildi!`);
              } catch (err: any) {
                alert("Hata: " + err.message);
              } finally {
                setStatus('idle');
              }
            }}
            disabled={status === 'running'}
            className="w-full md:w-auto px-6 py-3 bg-indigo-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-md shadow-indigo-600/10"
          >
            Kelimeleri Onar
          </button>
        </div>
      )}

      {/* 5. Error Logs */}
      {results?.error && (
        <div className="p-6 bg-red-50 rounded-3xl border border-red-100">
          <p className="text-[10px] font-black text-red-400 uppercase tracking-widest mb-2">Hata Günlüğü</p>
          <p className="text-xs font-bold text-red-700 leading-relaxed font-mono whitespace-pre-wrap">
            {results.error}
          </p>
          {results.error.includes("API_KEY_MISSING_SHARED") && (
            <p className="mt-4 text-[10px] font-bold text-red-600 bg-white p-4 rounded-xl shadow-sm border border-red-50 italic">
              İPUCU: Yayınlanan ortak linklerde (run.app) AI çalışması için projenin shared linki oluşturulmadan önce GEMINI_API_KEY gizli değişkeninin admin tarafından girilmesi ve shared linkin yenilenmesi gerekir.
            </p>
          )}
        </div>
      )}

      {/* PWA Debug Modal */}
      <PWADebugModal 
        isOpen={showPWADebug} 
        onClose={() => setShowPWADebug(false)} 
        isAdmin={true}
      />
    </div>
  );
};

const DiagCard: React.FC<{ title: string; isActive: boolean; icon: React.ReactNode; desc: string }> = ({ title, isActive, icon, desc }) => (
  <div className={`p-6 rounded-[2rem] border transition-all ${isActive ? 'bg-emerald-50/50 border-emerald-100' : 'bg-red-50/50 border-red-100'}`}>
    <div className="flex items-center justify-between mb-4">
      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${isActive ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
        {icon}
      </div>
      {isActive ? <CheckCircle className="w-5 h-5 text-emerald-600" /> : <XCircle className="w-5 h-5 text-red-600" />}
    </div>
    <h4 className="text-xs font-black text-neutral-900 uppercase tracking-tighter mb-1">{title}</h4>
    <p className={`text-[10px] font-bold uppercase tracking-widest leading-normal ${isActive ? 'text-emerald-700' : 'text-red-700'}`}>{desc}</p>
  </div>
);

export default DiagnosticPanel;
