import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc } from 'firebase/firestore';
import firebaseConfig from './firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function main() {
  console.log("Searching for PAEM courses...");
  const coursesRef = collection(db, 'courses');
  const coursesSnap = await getDocs(coursesRef);
  
  let paemCourseId = "";
  for (const docSnap of coursesSnap.docs) {
    const data = docSnap.data();
    console.log(`- Course: [${docSnap.id}] ${data.title}`);
    if (data.title && data.title.toUpperCase().includes("PAEM")) {
      paemCourseId = docSnap.id;
    }
  }

  if (!paemCourseId) {
    console.log("PAEM course not found by title. Inspecting all lessons in all courses...");
    // Fallback search
  } else {
    console.log(`Found PAEM Course ID: ${paemCourseId}`);
    const lessonsRef = collection(db, 'courses', paemCourseId, 'lessons');
    const lessonsSnap = await getDocs(lessonsRef);
    
    for (const lessonDoc of lessonsSnap.docs) {
      const lessonData = lessonDoc.data();
      console.log(`  - Lesson: [${lessonDoc.id}] ${lessonData.title}`);
      
      const testsRef = collection(db, 'courses', paemCourseId, 'lessons', lessonDoc.id, 'tests');
      try {
        const testsSnap = await getDocs(testsRef);
        for (const testDoc of testsSnap.docs) {
          const testData = testDoc.data();
          console.log(`    - Test: [${testDoc.id}] ${testData.title}`);
          
          if (testData.title && testData.title.toUpperCase().includes("DENEME 1")) {
            console.log(`      -> Found Deneme 1 in Lesson ${lessonData.title}`);
            
            // Query questions under this lesson
            const questionsRef = collection(db, 'courses', paemCourseId, 'lessons', lessonDoc.id, 'questions');
            const questionsSnap = await getDocs(questionsRef);
            console.log(`      Total Questions under this lesson: ${questionsSnap.docs.length}`);
            
            const testQuestions = questionsSnap.docs
              .map(d => ({ id: d.id, ...d.data() } as any))
              .filter(q => q.testId === testDoc.id);
            
            console.log(`      Total Questions belonging to Test ID ${testDoc.id}: ${testQuestions.length}`);
            
            // Sort by order/absolute number
            testQuestions.sort((a, b) => (a.order || 0) - (b.order || 0));
            
            testQuestions.forEach((q, idx) => {
              const qNum = idx + 1;
              if (qNum >= 88) {
                console.log(`\n--- Soru ${qNum} (DB ID: ${q.id}, Order: ${q.order}) ---`);
                console.log(`Text: ${q.text}`);
                console.log(`Options: ${JSON.stringify(q.options)}`);
                console.log(`Correct Answer Index: ${q.correctAnswer}`);
                console.log(`Explanation: ${q.explanation}`);
              }
            });
          }
        }
      } catch (err: any) {
        console.error(`Error reading tests/questions for lesson ${lessonDoc.id}:`, err.message);
      }
    }
  }
}

main().then(() => {
  console.log("\nFinished successfully.");
  process.exit(0);
}).catch(err => {
  console.error("Error in main:", err);
  process.exit(1);
});
