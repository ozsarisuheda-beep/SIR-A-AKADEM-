import fs from 'fs';
import https from 'https';

const download = (url, path) => {
  return new Promise((resolve, reject) => {
    https.get(url, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        return download(response.headers.location, path).then(resolve).catch(reject);
      }
      if (response.statusCode !== 200) {
        return reject(new Error(`Failed to download ${url}`));
      }
      const file = fs.createWriteStream(path);
      response.pipe(file);
      file.on('finish', () => {
        file.close();
        resolve();
      });
    }).on('error', reject);
  });
};

async function main() {
  await download('https://placehold.co/192x192/b91c1c/ffffff.png?text=SA', 'public/pwa-192x192.png');
  await download('https://placehold.co/512x512/b91c1c/ffffff.png?text=SA', 'public/pwa-512x512.png');
  console.log('Downloaded icons');
}
main();
