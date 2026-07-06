const fs = require('fs');
let code = fs.readFileSync('src/components/AdminPanel.tsx', 'utf8');

// 1. Add isCopySync state
code = code.replace(/const \[copyLessonProgressInfo, setCopyLessonProgressInfo\] = useState\(''\);/, "const [copyLessonProgressInfo, setCopyLessonProgressInfo] = useState('');\n  const [isCopySync, setIsCopySync] = useState(true);");

// 2. Add UI for sync
const uiTarget = `                  <div className="p-4 bg-orange-50 rounded-2xl border border-orange-100 text-sm text-orange-800 space-y-2">
                    <p>
                      <strong>{copyLessonSource?.title}</strong> dersini (ve altındaki tüm test & soruları) başka bir ana klasöre kopyalamak üzeresiniz.
                    </p>
                  </div>`;
const uiReplacement = `                  <div className="p-4 bg-orange-50 rounded-2xl border border-orange-100 text-sm text-orange-800 space-y-2">
                    <p>
                      <strong>{copyLessonSource?.title}</strong> dersini başka bir ana klasöre kopyalamak üzeresiniz.
                    </p>
                  </div>
                  
                  <div className="space-y-3 bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
                    <label className="flex items-start space-x-3 cursor-pointer group">
                      <div className="relative flex items-center justify-center mt-0.5">
                        <input
                          type="radio"
                          name="copy_type"
                          checked={isCopySync}
                          onChange={() => setIsCopySync(true)}
                          className="peer sr-only"
                        />
                        <div className="w-5 h-5 rounded-full border-2 border-neutral-300 peer-checked:border-orange-500 peer-checked:bg-orange-500 transition-all flex items-center justify-center">
                           <div className="w-2 h-2 rounded-full bg-white scale-0 peer-checked:scale-100 transition-transform"></div>
                        </div>
                      </div>
                      <div>
                        <p className="font-bold text-neutral-800 flex items-center gap-2"><div className="p-1 bg-green-100 text-green-700 rounded"><RefreshCw className="w-3 h-3" /></div> Senkronize (Kısayol) Kopyalama</p>
                        <p className="text-xs text-neutral-500 mt-1">Orijinal ders ile bağlantılı kalır. Ana derste yaptığınız her ekleme veya değişiklik bu kopyada da anlık olarak görünür.</p>
                      </div>
                    </label>

                    <label className="flex items-start space-x-3 cursor-pointer group pt-2 border-t border-neutral-200">
                      <div className="relative flex items-center justify-center mt-0.5">
                        <input
                          type="radio"
                          name="copy_type"
                          checked={!isCopySync}
                          onChange={() => setIsCopySync(false)}
                          className="peer sr-only"
                        />
                        <div className="w-5 h-5 rounded-full border-2 border-neutral-300 peer-checked:border-orange-500 peer-checked:bg-orange-500 transition-all flex items-center justify-center">
                           <div className="w-2 h-2 rounded-full bg-white scale-0 peer-checked:scale-100 transition-transform"></div>
                        </div>
                      </div>
                      <div>
                        <p className="font-bold text-neutral-800 flex items-center gap-2"><div className="p-1 bg-amber-100 text-amber-700 rounded"><Copy className="w-3 h-3" /></div> Normal Kopyalama</p>
                        <p className="text-xs text-neutral-500 mt-1">Ders ve içindeki TÜM sorular tamamen bağımsız olarak kopyalanır. Birbirlerini daha sonra etkilemezler.</p>
                      </div>
                    </label>
                  </div>`;
code = code.replace(uiTarget, uiReplacement);

// 3. Logic change in doCopyLesson
const logicTarget = `      const copyLevel = async (origLessonId: string, newParentId: string | null) => {
        const origLesson = sourceLessonsData.find(l => l.id === origLessonId);
        if (!origLesson) return;
        
        setCopyLessonProgressInfo(\`Kopyalanıyor: \${origLesson.title}\`);
        
        const newLessonRef = doc(collection(db, 'courses', targetCourseId, 'lessons'));
        const lessonDataToSet = { ...origLesson, courseId: targetCourseId, parentLessonId: newParentId || null };
        delete (lessonDataToSet as any).id;
        await setDoc(newLessonRef, lessonDataToSet);`;
        
const logicReplacement = `      const copyLevel = async (origLessonId: string, newParentId: string | null) => {
        const origLesson = sourceLessonsData.find(l => l.id === origLessonId);
        if (!origLesson) return;
        
        setCopyLessonProgressInfo(\`Kopyalanıyor: \${origLesson.title}\`);
        
        const newLessonRef = doc(collection(db, 'courses', targetCourseId, 'lessons'));
        let lessonDataToSet;
        
        if (isCopySync) {
            lessonDataToSet = {
               title: "🔗 " + origLesson.title,
               courseId: targetCourseId,
               parentLessonId: newParentId || null,
               order: origLesson.order || 0,
               isShortcut: true,
               isPublic: origLesson.isPublic !== undefined ? origLesson.isPublic : true,
               shortcutTo: {
                   courseId: sourceCourseId,
                   lessonId: origLesson.id
               }
            };
            await setDoc(newLessonRef, lessonDataToSet);
            return; // Senkron (kısayol) kopyalamada alt koleksiyonları DOLDURMUYORUZ. Tüm ağaç run-time'da çekiliyor!
        } else {
            lessonDataToSet = { ...origLesson, courseId: targetCourseId, parentLessonId: newParentId || null };
            delete (lessonDataToSet as any).id;
            await setDoc(newLessonRef, lessonDataToSet);
        }`;
code = code.replace(logicTarget, logicReplacement);

// 4. Update the close bracket of the else
const childrenTarget = `        const children = sourceLessonsData.filter(l => l.parentLessonId === origLessonId);
        for (const child of children) {
          await copyLevel(child.id, newLessonRef.id);
        }
      };`;
const childrenReplacement = `        const children = sourceLessonsData.filter(l => l.parentLessonId === origLessonId);
        for (const child of children) {
          await copyLevel(child.id, newLessonRef.id);
        }
        } // close else block
      };`;
code = code.replace(childrenTarget, childrenReplacement);

fs.writeFileSync('src/components/AdminPanel.tsx', code);
console.log("Done");
