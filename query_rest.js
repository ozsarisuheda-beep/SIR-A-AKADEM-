import fs from "fs";
const config = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const projectId = config.projectId;
const dbId = 'ai-studio-b37547e3-0053-4f65-98e8-3598666d8f87';
async function run() {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/courses`;
  const res = await fetch(url);
  const data = await res.json();
  
  if (!data.documents) { console.log(data); return; }
  
  for (const doc of data.documents) {
    const courseId = doc.name.split('/').pop();
    const lessonsUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/courses/${courseId}/lessons?pageSize=300`;
    const lRes = await fetch(lessonsUrl);
    const lData = await lRes.json();
    if (!lData.documents) continue;
    
    for (const lDoc of lData.documents) {
      const title = lDoc.fields?.title?.stringValue || "";
      if (title.includes("İNKILAP") || title.includes("INKILAP")) {
        console.log("Found in course:", courseId);
        console.log("Lesson ID:", lDoc.name.split('/').pop());
        console.log("Fields:", JSON.stringify(lDoc.fields, null, 2));
      }
    }
  }
}
run();
