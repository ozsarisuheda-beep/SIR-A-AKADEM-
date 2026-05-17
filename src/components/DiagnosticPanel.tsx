import React, { useState } from 'react';
import { Sparkles, CheckCircle, XCircle, Loader2, Key, Database, Globe } from 'lucide-react';
import { callGeminiDirect } from '../services/geminiService';
import { db, auth } from '../firebase';
import { collection, query, limit, getDocs } from 'firebase/firestore';

const DiagnosticPanel: React.FC = () => {
  const [status, setStatus] = useState<'idle' | 'running' | 'success' | 'error'>('idle');
  const [results, setResults] = useState<{
    auth: boolean;
    firestore: boolean;
    gemini: boolean;
    geminiKeyType: string;
    error?: string;
  } | null>(null);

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
        // Simple call to check if connectivity and key are OK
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

  return (
    <div className="bg-white rounded-[2.5rem] p-8 border border-neutral-100 shadow-sm">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h3 className="text-xl font-black tracking-tighter text-neutral-900 uppercase">Sistem Teşhis & Sağlık</h3>
          <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest mt-1">Yayınlanan uygulamada AI sorunlarını tespit edin</p>
        </div>
        <button 
          onClick={runDiagnostics}
          disabled={status === 'running'}
          className="px-6 py-3 bg-neutral-900 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-neutral-800 transition-all flex items-center gap-2"
        >
          {status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          Teşhisi Başlat
        </button>
      </div>

      {results && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <DiagCard 
            title="Oturumu" 
            isActive={results.auth} 
            icon={<Globe className="w-5 h-5" />} 
            desc={results.auth ? "Yönetici girişi aktif." : "Giriş yapılmamış veya yetki sorunu."} 
          />
          <DiagCard 
            title="Veritabanı" 
            isActive={results.firestore} 
            icon={<Database className="w-5 h-5" />} 
            desc={results.firestore ? "Firestore bağlantısı kuruldu." : "Veritabanı erişim hatası."} 
          />
          <DiagCard 
            title="Yapay Zeka" 
            isActive={results.gemini} 
            icon={<Key className="w-5 h-5" />} 
            desc={results.gemini ? "Gemini API anahtarı çalışıyor." : "API anahtarı eksik veya geçersiz."} 
          />
        </div>
      )}

      {results?.gemini && (
        <div className="mt-8 p-6 bg-indigo-50 rounded-3xl border border-indigo-100 flex flex-col md:flex-row items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-black text-indigo-900 uppercase tracking-tighter">Kelime Veri Tamiri</h4>
            <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest mt-1">Eski kelimelerin formatını (yıldızlar, eksik kategoriler) düzeltin</p>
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
            className="w-full md:w-auto px-6 py-3 bg-indigo-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-600/20"
          >
            Sistemi Tamir Et
          </button>
        </div>
      )}

      {results?.error && (
        <div className="mt-8 p-6 bg-red-50 rounded-3xl border border-red-100">
          <p className="text-[10px] font-black text-red-400 uppercase tracking-widest mb-2">Hata Detayı</p>
          <p className="text-xs font-bold text-red-700 leading-relaxed font-mono">
            {results.error}
          </p>
          {results.error.includes("API_KEY_MISSING_SHARED") && (
            <p className="mt-4 text-[10px] font-bold text-red-600 bg-white p-4 rounded-xl shadow-sm border border-red-50 italic">
              İPUCU: Yayınlanan linklerde (run.app) AI çalışması için projenin Shared Link oluşturulmadan önce GEMINI_API_KEY gizli değişkeninin ayarlanmış olması ve ayar sonrası Shared Link'in yenilenmesi gerekir.
            </p>
          )}
        </div>
      )}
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
    <p className={`text-[10px] font-bold uppercase tracking-widest ${isActive ? 'text-emerald-700' : 'text-red-700'}`}>{desc}</p>
  </div>
);

export default DiagnosticPanel;
