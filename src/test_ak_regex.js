const snippet = `
GENEL YETENEK TESTİ
A KİTAPÇIĞI
1. C 21. D 41. B
2. A 22. A 42. E
3. E 23. E 43. E
4. D 24. C 44. C
5. D 25. B 45. A
6. B 26. A 46. E
7. D 27. E 47. E
8. E 28. D 48. A
9. D 29. B 49. A
10. A 30. C 50. B
11. İPTAL 31. A 51. E
12. C 32. D 52. E
13. D 33. C 53. D
14. A 34. A 54. D
15. D 35. D 55. A
16. C 36. C 56. D
17. D 37. B 57. C
18. A 38. B 58. E
19. B 39. D 59. D
20. E 40. B 60. C
`;

const answerKeyRegex = /(?:^|\s)(\d+)\s*[-.:\)]\s*(?:([A-F])\b|([İi]PTAL|[İi]ptal))/gi;
let m;
const keys = {};
while ((m = answerKeyRegex.exec(snippet)) !== null) {
  const qNum = parseInt(m[1]);
  const letter = m[2] ? m[2].toUpperCase() : "İPTAL";
  keys[qNum] = letter;
}
console.log("Extracted keys count:", Object.keys(keys).length);
console.log("Keys:", keys);
