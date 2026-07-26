import React, { useState, useEffect } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded } from '../firebase';
import { collection, onSnapshot, query, orderBy, where, limit, getDocs } from 'firebase/firestore';
import { UserProgress, UserActivity, UserTestResult, Question } from '../types';
import { Users, Clock, Calendar, BarChart2, ChevronRight, ArrowLeft, CheckCircle, XCircle, BookOpen, HelpCircle, Sparkles, X, Search } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';

export default function StudentProgress() {
  const [students, setStudents] = useState<UserProgress[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<UserProgress | null>(null);
  const [activity, setActivity] = useState<UserActivity[]>([]);
  const [testResults, setTestResults] = useState<UserTestResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedTestWrongAnswers, setSelectedTestWrongAnswers] = useState<{ lessonTitle: string, questions: Question[] } | null>(null);

  const fetchWrongAnswers = async (userId: string, lessonId: string, lessonTitle: string, testId?: string) => {
    const stateId = testId ? `${lessonId}_${testId}` : lessonId;
    const compositeId = `${userId}_${stateId}`;
    try {
      const q = query(collection(db, 'user_wrong_answers', compositeId, 'questions'), orderBy('savedAt', 'desc'), limit(100));
      const snapshot = await getDocs(q);
      setSelectedTestWrongAnswers({
        lessonTitle,
        questions: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Question))
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `user_wrong_answers/${compositeId}/questions`);
    }
  };

  useEffect(() => {
    if (isQuotaExceeded) {
      setLoading(false);
      return;
    }
    
    const fetchStudents = async () => {
      try {
        setLoading(true);
        const q = query(collection(db, 'user_progress'), orderBy('lastAccessedAt', 'desc'), limit(3000));
        const snapshot = await getDocs(q);
        setStudents(snapshot.docs.map(doc => {
          const data = doc.data() as UserProgress;
          return {
            ...data,
            displayName: data.displayName || 'İsimsiz Kullanıcı',
            email: data.email || 'E-posta Yok'
          };
        }));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'user_progress');
      } finally {
        setLoading(false);
      }
    };
    
    fetchStudents();
  }, []);

  useEffect(() => {
    if (selectedStudent && !isQuotaExceeded) {
      const fetchStudentData = async () => {
        try {
          const [activitySnap, resultsSnap] = await Promise.all([
            getDocs(query(collection(db, 'user_activity'), where('userId', '==', selectedStudent.uid), orderBy('date', 'desc'), limit(50))),
            getDocs(query(collection(db, 'user_test_results'), where('userId', '==', selectedStudent.uid), orderBy('completedAt', 'desc'), limit(50)))
          ]);
          
          setActivity(activitySnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as UserActivity)));
          setTestResults(resultsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as UserTestResult)));
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, `selected_student_data/${selectedStudent.uid}`);
        }
      };
      
      fetchStudentData();
    }
  }, [selectedStudent]);

  const cleanText = (text: string) => {
    return text
      // Soru başlığını temizle. Sadece metnin EN BAŞINDAKİ "SORU 1:" veya "1." yapılarını siler.
      // 'm' flag'ini kaldırarak her satır başında silme yapmasını engelliyoruz.
      .replace(/^(?:SORU|Soru|Question|S\.)\s*\d+\s*[:.-]*\s*|^\d+\s*[:.-]+\s*/i, '')
      // Öncülleri (I, II, III...) alt alta getir (Görsel düzenleme)
      .replace(/([^\n])\s*(\b[IVX]+\b\s*[-.:\)])/g, '$1\n$2')
      .trim();
  };

  const cleanOptionText = (text: string) => {
    if (!text) return "";
    return text
      .replace(/\*/g, '')
      .replace(/^[A-F]\s*[-.:\)\\]+\s*/gi, '')
      .replace(/(?:[\s\u00A0]+|^)(?:Çözüm\s*:|Açıklama\s*:|Solution\s*:|Cevap\s*Anahtarı|AÇIKLAMALI\s*ÇÖZÜM|DOĞRU\s*CEVAP\s*:?|Cevap\s*:|CEVAP\s*:|Doğru\s*Cevap\s*:)(?:[\s\u00A0]|$).*/ius, '')
      .trim();
  };

  if (selectedStudent) {
    return (
      <div className="space-y-8">
        <button 
          onClick={() => setSelectedStudent(null)}
          className="flex items-center text-neutral-400 hover:text-neutral-900 transition-all font-black text-[10px] uppercase tracking-widest group"
        >
          <ArrowLeft className="w-4 h-4 mr-2 group-hover:-translate-x-1 transition-transform" />
          Öğrenci Listesine Dön
        </button>

        <div className="bg-white p-6 md:p-8 rounded-[2.5rem] md:rounded-[3rem] border border-neutral-100 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center space-x-4 md:space-x-6">
              <div className="w-16 h-16 md:w-20 md:h-20 bg-neutral-900 rounded-[1.5rem] md:rounded-[2rem] flex items-center justify-center text-white text-xl md:text-2xl font-black uppercase">
                {selectedStudent.displayName.charAt(0)}
              </div>
              <div className="truncate">
                <h2 className="text-2xl md:text-3xl font-black tracking-tighter uppercase truncate">{selectedStudent.displayName}</h2>
                <p className="text-neutral-500 font-bold tracking-wide text-sm truncate">{selectedStudent.email}</p>
              </div>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4 w-full md:w-auto">
              <div className="bg-neutral-50 p-4 md:p-6 rounded-2xl md:rounded-3xl border border-neutral-100">
                <div className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-1 md:mb-2">Toplam Çalışma</div>
                <div className="text-xl md:text-2xl font-black tracking-tighter flex items-center">
                  <Clock className="w-5 h-5 mr-2 text-blue-600" />
                  {Math.floor(selectedStudent.totalStudyTimeMinutes / 60)}s {selectedStudent.totalStudyTimeMinutes % 60}dk
                </div>
              </div>
              <div className="bg-neutral-50 p-4 md:p-6 rounded-2xl md:rounded-3xl border border-neutral-100">
                <div className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-1 md:mb-2">Son Aktivite</div>
                <div className="text-sm md:text-base font-black tracking-tight uppercase">
                  {new Date(selectedStudent.lastAccessedAt).toLocaleDateString('tr-TR')}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Daily Activity */}
          <div className="space-y-4">
            <h3 className="font-black text-[10px] uppercase tracking-widest text-neutral-400 flex items-center px-2">
              <Calendar className="w-4 h-4 mr-2" />
              Günlük Çalışma Takvimi
            </h3>
            <div className="bg-white rounded-[2.5rem] border border-neutral-100 shadow-sm overflow-hidden">
              <div className="p-6 space-y-3">
                {activity.length === 0 ? (
                  <div className="py-12 text-center text-neutral-400 text-[10px] font-black uppercase tracking-widest">Henüz aktivite kaydı yok.</div>
                ) : (
                  activity.map(day => (
                    <div key={day.id} className="flex items-center justify-between p-4 bg-neutral-50 rounded-2xl hover:bg-neutral-100 transition-all">
                      <div className="font-bold text-sm text-neutral-600">{new Date(day.date).toLocaleDateString('tr-TR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
                      <div className="font-black text-neutral-900">{day.studyTimeMinutes} dk</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Test Results */}
          <div className="space-y-4">
            <h3 className="font-black text-[10px] uppercase tracking-widest text-neutral-400 flex items-center px-2">
              <BarChart2 className="w-4 h-4 mr-2" />
              Test Sonuçları
            </h3>
            <div className="bg-white rounded-[2.5rem] border border-neutral-100 shadow-sm overflow-hidden">
              <div className="p-6 space-y-4">
                {testResults.length === 0 ? (
                  <div className="py-12 text-center text-neutral-400 text-[10px] font-black uppercase tracking-widest">Henüz test çözülmemiş.</div>
                ) : (
                  testResults.map(result => (
                    <div 
                      key={result.id} 
                      className={`p-5 rounded-2xl border border-neutral-100 space-y-3 transition-all ${
                        result.incorrectCount > 0 ? 'bg-red-50/30 hover:bg-red-50 cursor-pointer' : 'bg-neutral-50'
                      }`}
                      onClick={() => result.incorrectCount > 0 && fetchWrongAnswers(selectedStudent.uid, result.lessonId, result.testTitle || result.lessonTitle, result.testId)}
                    >
                      <div className="flex items-center justify-between">
                        <div className="font-black text-xs uppercase tracking-tight text-neutral-900">{result.testTitle || result.lessonTitle}</div>
                        <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
                          result.score >= 70 ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'
                        }`}>
                          %{result.score} Başarı
                        </div>
                      </div>
                      <div className="flex items-center space-x-6">
                        <div className="flex items-center text-[10px] font-bold text-emerald-600 uppercase tracking-widest">
                          <CheckCircle className="w-3 h-3 mr-1" />
                          {result.correctCount} Doğru
                        </div>
                        <div className="flex items-center text-[10px] font-bold text-red-600 uppercase tracking-widest">
                          <XCircle className="w-3 h-3 mr-1" />
                          {result.incorrectCount} Yanlış
                        </div>
                        {result.incorrectCount > 0 && (
                          <div className="text-[10px] font-black text-blue-600 uppercase tracking-widest flex items-center">
                            <ChevronRight className="w-3 h-3 mr-1" />
                            Yanlışları Gör
                          </div>
                        )}
                        <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest ml-auto">
                          {new Date(result.completedAt).toLocaleDateString('tr-TR')}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Wrong Answers Modal */}
        <AnimatePresence>
          {selectedTestWrongAnswers && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedTestWrongAnswers(null)}
                className="absolute inset-0 bg-neutral-900/60 backdrop-blur-sm"
              />
              <motion.div 
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="relative bg-neutral-50 w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-[3rem] shadow-2xl flex flex-col"
              >
                <div className="p-8 bg-white border-b border-neutral-100 flex items-center justify-between shrink-0">
                  <div>
                    <h3 className="text-2xl font-black tracking-tighter uppercase text-neutral-900">{selectedTestWrongAnswers.lessonTitle}</h3>
                    <p className="text-neutral-400 font-bold tracking-wide uppercase text-[10px] mt-1">Yapılan Yanlışlar ({selectedTestWrongAnswers.questions.length})</p>
                  </div>
                  <button 
                    onClick={() => setSelectedTestWrongAnswers(null)}
                    className="p-3 bg-neutral-100 hover:bg-neutral-200 rounded-2xl transition-all"
                  >
                    <X className="w-6 h-6" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-8 space-y-6">
                  {selectedTestWrongAnswers.questions.map((question, idx) => (
                    <div key={question.id} className="bg-white p-8 rounded-[2.5rem] border border-neutral-100 shadow-sm space-y-6">
                      <div className="flex items-center space-x-3">
                        <span className="bg-red-600 text-white px-3 py-1 rounded-lg font-black text-[10px] uppercase tracking-widest">Soru {idx + 1}</span>
                      </div>

                      <div className="prose prose-neutral max-w-none prose-p:leading-snug prose-p:text-neutral-800 prose-p:font-bold prose-p:text-base prose-strong:text-neutral-900">
                        <ReactMarkdown>{cleanText(question.text)}</ReactMarkdown>
                      </div>

                      <div className="grid gap-3">
                        {question.options.map((option, oIdx) => {
                          const isCorrect = oIdx === question.correctAnswer;
                          return (
                            <div
                              key={oIdx}
                              className={`flex items-center p-5 rounded-2xl border-2 transition-all ${
                                isCorrect 
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-900' 
                                  : 'bg-neutral-50 border-neutral-100 text-neutral-700'
                              }`}
                            >
                              <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm mr-4 shrink-0 ${
                                isCorrect ? 'bg-emerald-500 text-white' : 'bg-neutral-100 text-neutral-500'
                              }`}>
                                {String.fromCharCode(65 + oIdx)}
                              </div>
                              <span className="font-bold text-justify flex-1 text-sm leading-tight">
                                {cleanOptionText(option)}
                              </span>
                              {isCorrect && <CheckCircle className="w-5 h-5 ml-auto text-emerald-500" />}
                            </div>
                          );
                        })}
                      </div>

                      <div className="p-6 bg-blue-50/50 rounded-2xl border-2 border-blue-100/50 space-y-2">
                        <div className="flex items-center space-x-2 text-blue-600 font-black text-[10px] uppercase tracking-widest">
                          <Sparkles className="w-4 h-4" />
                          <span>ÇÖZÜM AÇIKLAMASI</span>
                        </div>
                        <div className="prose prose-blue max-w-none prose-p:text-sm prose-p:text-neutral-700 prose-p:leading-relaxed prose-p:font-bold prose-p:text-justify">
                          <ReactMarkdown>
                            {cleanText(question.explanation || 'Bu soru için açıklama bulunmuyor.')}
                          </ReactMarkdown>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  const filteredStudents = students.filter(student => {
    const name = student.displayName || 'İsimsiz Kullanıcı';
    const email = student.email || 'E-posta Yok';
    return name.toLowerCase().includes(searchTerm.toLowerCase()) ||
           email.toLowerCase().includes(searchTerm.toLowerCase());
  });

  return (
    <div className="space-y-6">
      {/* Search Bar */}
      <div className="bg-white p-6 rounded-[2rem] border border-neutral-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-black tracking-tight text-neutral-900 uppercase">Öğrenci İlerlemeleri</h3>
          <p className="text-xs text-neutral-500 font-bold">Kullanıcıların çalışma sürelerini ve son aktivitelerini görün.</p>
        </div>
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input 
            placeholder="Öğrenci ara..."
            className="pl-11 pr-4 py-3 bg-neutral-50 rounded-xl border-none focus:ring-2 focus:ring-neutral-900 text-sm w-full"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredStudents.map(student => (
          <button 
            key={student.uid}
            onClick={() => setSelectedStudent(student)}
            className="bg-white p-8 rounded-[2.5rem] border border-neutral-100 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all text-left group"
          >
            <div className="flex items-center space-x-4 mb-6">
              <div className="w-14 h-14 bg-neutral-100 rounded-2xl flex items-center justify-center text-neutral-900 font-black text-xl uppercase group-hover:bg-neutral-900 group-hover:text-white transition-all">
                {student.displayName.charAt(0)}
              </div>
              <div className="truncate">
                <h4 className="font-black text-sm uppercase tracking-tight truncate">{student.displayName}</h4>
                <p className="text-[10px] font-bold text-neutral-400 truncate">{student.email}</p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest">
                <span className="text-neutral-400">Son Ders:</span>
                <span className="text-neutral-900 truncate max-w-[150px]">{student.lastLessonTitle || 'Yok'}</span>
              </div>
              <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest">
                <span className="text-neutral-400">Çalışma Süresi:</span>
                <span className="text-blue-600">{Math.floor(student.totalStudyTimeMinutes / 60)}s {student.totalStudyTimeMinutes % 60}dk</span>
              </div>
            </div>

            <div className="mt-8 pt-6 border-t border-neutral-50 flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-neutral-400 group-hover:text-neutral-900 transition-colors">
              <span>Detayları Gör</span>
              <ChevronRight className="w-4 h-4" />
            </div>
          </button>
        ))}
      </div>
      
      {filteredStudents.length === 0 && !loading && (
        <div className="py-24 text-center text-neutral-400 bg-neutral-50 rounded-[3rem] border border-dashed border-neutral-200 text-[10px] font-black uppercase tracking-widest">
          Aranan kriterlere uygun öğrenci bulunamadı.
        </div>
      )}
    </div>
  );
}
