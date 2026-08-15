const fs = require('fs');
const content = fs.readFileSync('src/App.tsx', 'utf8');
const newContent = content.replace(
  /id: selectedLesson\.id,\n\s*title: selectedLesson\.title,\n\s*courseId: selectedLesson\.courseId\n\s*}\)\);/g,
  'id: selectedLesson.id,\n            title: selectedLesson.title,\n            courseId: selectedLesson.courseId,\n            isShortcut: selectedLesson.isShortcut,\n            shortcutTo: selectedLesson.shortcutTo\n          }));'
);
fs.writeFileSync('src/App.tsx', newContent);
