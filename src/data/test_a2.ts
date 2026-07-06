import fs from 'fs';
const text = fs.readFileSync('search_results.txt', 'utf8');

// Find a block of text matching SORU 33 or 33. Şüpheli K
const index = text.indexOf('33. Şüpheli K, gözaltına alındıktan sonra');
if (index !== -1) {
    console.log(text.substring(index, index + 300));
} else {
    console.log("NOT FOUND");
}
