// Test \n\s*\d+\s*\n impact on PDF text
const sample = `
30. Roman tekniğine bütünüyle hâkim...
A) X B) Y C) Z D) T E) W

31
+
41 / 32
işleminin sonucu kaçtır?
A) 2 B) 3 C) 4 D) 1/2 E) 1/4

32
0,4 / 0,04
işleminin sonucu kaçtır?
A) 24 B) 26 C) 30 D) 32 E) 36
`;

console.log("Before:", sample);
const after = sample.replace(/\n\s*\d+\s*\n/g, '\n');
console.log("After:", after);
