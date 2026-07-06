const fs = require('fs');
const files = [
  'src/components/QuestionUploader.tsx',
  'src/components/WrongAnswers.tsx',
  'src/components/TestPlayer.tsx',
  'src/components/AdminPanel.tsx'
];
files.forEach(f => {
  const code = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, code.split('rehypePlugins={[rehypeRaw, rehypeKatex]}').join('rehypePlugins={[rehypeRaw, [rehypeKatex, { strict: false }]]}'));
});
