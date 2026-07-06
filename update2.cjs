const fs = require('fs');
let code = fs.readFileSync('src/components/LessonView.tsx', 'utf8');

code = code.replace(/lessonContext=\{\{\s*id: currentLesson\.id,\s*courseId: course\.id,/g, "lessonContext={{\n            id: activeLessonId,\n            courseId: activeCourseId,");

fs.writeFileSync('src/components/LessonView.tsx', code);
console.log("Done");
