const uint8Array = new Uint8Array([1, 2, 3, 4]);
let binaryString = "";
const chunkSize = 8192;
for (let i = 0; i < uint8Array.length; i += chunkSize) {
  binaryString += String.fromCharCode.apply(null, uint8Array.subarray(i, i + chunkSize));
}
console.log(btoa(binaryString));
