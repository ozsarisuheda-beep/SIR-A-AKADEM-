const fs = require('fs');
const content = fs.readFileSync('src/components/LessonView.tsx', 'utf8');
const newContent = content.replace(
  /activeLessonId, currentLesson\.id, lesson\.id, userProfile\?\.role\]\);/g,
  'activeLessonId, currentLesson.id, currentLesson.parentLessonId, lesson.id, userProfile?.role]);'
);
fs.writeFileSync('src/components/LessonView.tsx', newContent);
