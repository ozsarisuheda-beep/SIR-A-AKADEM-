import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Brain, Lock, RefreshCw, X, Trash2, Plus } from 'lucide-react';

export interface WorkshopCard {
  id: string;
  title: string;
  front: string;
  back: string;
  type: 'flashcard' | 'encrypted';
  [key: string]: any;
}

const STORAGE_KEY = 'kendin_gelistir_cards';

export const SelfImprovementWorkshop: React.FC<{ 
  onClose: () => void, 
  initialCards?: WorkshopCard[], 
  startIndex?: number,
  onDeleteCard?: (id: string) => void
}> = ({ onClose, initialCards, startIndex = 0, onDeleteCard }) => {
  const [cards, setCards] = useState<WorkshopCard[]>(() => {
    if (initialCards && initialCards.length > 0) return initialCards;
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [
        { id: '1', title: 'Öz Disiplin', front: 'Öz disiplin nedir?', back: 'Hedeflerine ulaşmak için anlık arzularını erteleyebilme yeteneğidir.', type: 'flashcard' },
        { id: '2', title: 'Zaman Yönetimi', front: 'Pomodoro Tekniği nedir?', back: '25 dakika odaklanmış çalışma ve 5 dakika moladan oluşan zaman yönetim sistemidir.', type: 'flashcard' },
        { id: '3', title: 'Kişisel Gelişim', front: 'Growth Mindset (Gelişim Zihniyeti) nedir?', back: 'Yeteneklerin çaba ile geliştirilebileceğine olan inançtır.', type: 'flashcard' }
      ];
    }
    return [];
  });
  const [currentIndex, setCurrentIndex] = useState(startIndex < (initialCards?.length || cards.length) ? startIndex : 0);
  const isReadOnly = !!initialCards && initialCards.length > 0;
  const [isFlipped, setIsFlipped] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [newType, setNewType] = useState<'flashcard' | 'encrypted'>('flashcard');

  useEffect(() => {
    if (!isReadOnly) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
    }
  }, [cards, isReadOnly]);

  const handleNext = () => {
    setIsFlipped(false);
    setCurrentIndex((prev) => (cards.length > 0 ? (prev + 1) % cards.length : 0));
  };

  const addCard = () => {
    if (!newTitle || !newFront || !newBack || isReadOnly) return;
    const newCard: WorkshopCard = { id: Date.now().toString(), title: newTitle, front: newFront, back: newBack, type: newType };
    setCards([...cards, newCard]);
    setNewTitle("");
    setNewFront("");
    setNewBack("");
    setIsAdding(false);
  };

  const deleteCard = (id: string) => {
    if (isReadOnly && !onDeleteCard) return;
    const confirmDelete = confirm("Bu kartı kalıcı olarak silmek istediğinizden emin misiniz?");
    if (!confirmDelete) return;

    if (onDeleteCard) {
      onDeleteCard(id);
    }
    
    setCards(cards.filter(c => c.id !== id));
    if (currentIndex >= cards.length - 1) setCurrentIndex(Math.max(0, cards.length - 2));
  };

  if (cards.length === 0) {
      return (
        <div className="fixed inset-0 bg-neutral-900/90 z-50 flex items-center justify-center p-4">
             <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl relative text-center">
                 <button onClick={onClose} className="absolute top-4 right-4 text-neutral-500 hover:text-black"><X/></button>
                 <p className="font-bold">Henüz kart yok.</p>
                 {!isReadOnly && <button onClick={() => setIsAdding(true)} className="mt-4 bg-indigo-600 text-white px-4 py-2 rounded-full">Kart Ekle</button>}
                 
                 {isAdding && !isReadOnly && (
                  <div className="absolute inset-0 bg-white rounded-3xl p-6 z-10 flex flex-col gap-4">
                      <h3 className="font-bold">Yeni Kart</h3>
                      <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="Kart Başlığı" className="w-full p-3 border rounded-xl" />
                      <input value={newFront} onChange={e => setNewFront(e.target.value)} placeholder="Ön yüz (Soru/Şifre)" className="w-full p-3 border rounded-xl" />
                      <input value={newBack} onChange={e => setNewBack(e.target.value)} placeholder="Arka yüz (Cevap)" className="w-full p-3 border rounded-xl" />
                      <select value={newType} onChange={e => setNewType(e.target.value as any)} className="w-full p-3 border rounded-xl">
                          <option value="flashcard">Flashcard</option>
                          <option value="encrypted">Şifreli</option>
                      </select>
                      <button onClick={addCard} className="w-full py-3 bg-indigo-600 text-white rounded-full font-bold">Kaydet</button>
                      <button onClick={() => setIsAdding(false)} className="w-full py-3 bg-neutral-100 rounded-full font-bold">İptal</button>
                  </div>
              )}
             </div>
        </div>
      )
  }

  const currentCard = cards[currentIndex];

  return (
    <div className="fixed inset-0 bg-neutral-900/90 z-50 flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl relative text-neutral-900">
        <button onClick={onClose} className="absolute top-4 right-4 text-neutral-500 hover:text-black">
          <X size={24} />
        </button>
        
        <h2 className="text-2xl font-black mb-6 flex items-center gap-2">
          <Brain className="text-indigo-600" />
          Kendin Geliştir Atölyesi
        </h2>

        <h3 className="text-center font-bold mb-2">{currentCard.title}</h3>

        <div className="h-64 perspective-1000 mb-6" onClick={() => setIsFlipped(!isFlipped)}>
          <motion.div
            className="w-full h-full relative cursor-pointer [transform-style:preserve-3d]"
            initial={false}
            animate={{ rotateY: isFlipped ? 180 : 0 }}
            transition={{ duration: 0.6, type: 'spring', stiffness: 260, damping: 20 }}
          >
            <div className={`absolute w-full h-full rounded-2xl p-6 flex flex-col justify-center items-center text-center backface-hidden overflow-y-auto ${currentCard.type === 'encrypted' ? 'bg-neutral-800 text-white' : 'bg-indigo-100 text-indigo-900'}`}>
              {currentCard.type === 'encrypted' && <Lock className="mb-4" />}
              <p className="text-lg font-bold">
                {currentCard.front || currentCard.question || currentCard.title || currentCard.Soru || 'İçerik Yok (Ön Yüz)'}
              </p>
            </div>
            <div className="absolute w-full h-full rounded-2xl p-6 flex flex-col justify-center items-center text-center backface-hidden bg-emerald-100 text-emerald-900 overflow-y-auto [transform:rotateY(180deg)]">
              <p className="text-lg font-bold">
                {currentCard.back || currentCard.explanation || currentCard.description || currentCard.Cevap || 'İçerik Yok (Arka Yüz)'}
              </p>
            </div>
          </motion.div>
        </div>

        <div className="flex justify-between items-center mb-4">
            {(!isReadOnly || !!onDeleteCard) && (
              <button onClick={(e) => { e.stopPropagation(); deleteCard(currentCard.id); }} className="text-red-500 hover:text-red-700">
                  <Trash2 size={20}/>
              </button>
            )}
            <span className="text-xs font-bold text-neutral-500 uppercase">
                {currentIndex + 1} / {cards.length}
            </span>
          <button 
            onClick={handleNext}
            className="flex items-center gap-2 bg-neutral-900 text-white px-6 py-2 rounded-full font-bold hover:bg-neutral-800 text-sm"
          >
            Sıradaki <RefreshCw size={16} />
          </button>
        </div>

        {!isReadOnly && (
          <button onClick={() => setIsAdding(true)} className="w-full py-2 bg-neutral-100 rounded-full font-bold text-sm flex items-center justify-center gap-2">
              <Plus size={16}/> Yeni Kart Ekle
          </button>
        )}

        {isAdding && !isReadOnly && (
            <div className="absolute inset-0 bg-white rounded-3xl p-6 z-10 flex flex-col gap-4">
                <h3 className="font-bold">Yeni Kart</h3>
                <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="Kart Başlığı" className="w-full p-3 border rounded-xl" />
                <input value={newFront} onChange={e => setNewFront(e.target.value)} placeholder="Ön yüz (Soru/Şifre)" className="w-full p-3 border rounded-xl" />
                <input value={newBack} onChange={e => setNewBack(e.target.value)} placeholder="Arka yüz (Cevap)" className="w-full p-3 border rounded-xl" />
                <select value={newType} onChange={e => setNewType(e.target.value as any)} className="w-full p-3 border rounded-xl">
                    <option value="flashcard">Flashcard</option>
                    <option value="encrypted">Şifreli</option>
                </select>
                <button onClick={addCard} className="w-full py-3 bg-indigo-600 text-white rounded-full font-bold">Kaydet</button>
                <button onClick={() => setIsAdding(false)} className="w-full py-3 bg-neutral-100 rounded-full font-bold">İptal</button>
            </div>
        )}
      </div>
    </div>
  );
};
