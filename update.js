const fs = require('fs');
let code = fs.readFileSync('src/components/LessonView.tsx', 'utf8');
code = code.replace(/collection\(db, 'courses', course\.id, 'lessons', currentLesson\.id/g, "collection(db, 'courses', activeCourseId, 'lessons', activeLessonId");
// Also there is fetchSubLessons:
code = code.replace(/collection\(db, 'courses', course\.id, 'lessons'\), where\('parentLessonId', '==', currentLesson\.id\)/g, "collection(db, 'courses', activeCourseId, 'lessons'), where('parentLessonId', '==', activeLessonId)");
// getContentVersions
code = code.replace(/getContentVersions\(`courses\/\$\{course\.id\}\/lessons\/\$\{currentLesson\.id\}`\)/g, "getContentVersions(`courses/${activeCourseId}/lessons/${activeLessonId}`)");
code = code.replace(/getContentVersions\(`courses\/\$\{course\.id\}\/lessons`\)/g, "getContentVersions(`courses/${activeCourseId}/lessons`)");

// For subLessons, map them to be shortcuts if we are a shortcut
const targetSubLessonReplacement = `let filtered = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lesson)).sort((a, b) => (a.order || 0) - (b.order || 0));
        if (isShortcut) {
          filtered = filtered.map(l => ({ ...l, isShortcut: true, shortcutTo: { courseId: activeCourseId, lessonId: l.id } }));
        }`;
code = code.replace(/let filtered = snapshot\.docs\.map\(doc => \({ id: doc\.id, \.\.\.doc\.data\(\) } as Lesson\)\)\.sort\(\(a, b\) => \(a\.order \|\| 0\) - \(b\.order \|\| 0\)\);/, targetSubLessonReplacement);

fs.writeFileSync('src/components/LessonView.tsx', code);
console.log("Done");
