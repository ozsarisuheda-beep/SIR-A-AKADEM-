import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, query, where } from "firebase/firestore";
import fs from "fs";

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

async function run() {
  const coursesSnap = await getDocs(collection(db, 'courses'));
  for (const course of coursesSnap.docs) {
    const lessonsSnap = await getDocs(collection(db, 'courses', course.id, 'lessons'));
    for (const lesson of lessonsSnap.docs) {
      const data = lesson.data();
      if (data.title && data.title.includes("INKILAP TARIHI") || data.title && data.title.includes("İNKILAP TARİHİ")) {
        console.log("Found Lesson:", course.id, lesson.id, data);
      }
    }
  }
  process.exit(0);
}
run();
