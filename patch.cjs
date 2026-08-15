const fs = require('fs');
const content = fs.readFileSync('src/components/LessonView.tsx', 'utf8');
const newContent = content.replace(
  /isShortcut: lesson\.isShortcut,\n\s*shortcutTo: lesson\.shortcutTo/g,
  'isShortcut: lesson.isShortcut || currentLesson.isShortcut || realData.isShortcut,\n          shortcutTo: lesson.shortcutTo || currentLesson.shortcutTo || realData.shortcutTo'
);
fs.writeFileSync('src/components/LessonView.tsx', newContent);
