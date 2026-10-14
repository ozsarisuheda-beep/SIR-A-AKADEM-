export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  hasAiAccess?: boolean;
  hasSocialAiAccess?: boolean;
  hasLiveAudioAccess?: boolean;
  hasAiStoryAccess?: boolean;
  colorPalette?: string;
}

export interface Course {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  isPublic?: boolean;
}

export interface LessonSlide {
  id: string;
  title: string;
  bullets: string[];
  imagePrompt: string;
  imageUrl?: string;
}

export interface Lesson {
  id: string;
  courseId: string;
  parentLessonId?: string;
  title: string;
  content: string;
  videoUrl?: string;
  imageUrl?: string;
  storyTitle?: string;
  storyContent?: string;
  storyTranslation?: string;
  order: number;
  isPublic?: boolean;
  slides?: LessonSlide[];
  isShortcut?: boolean;
  shortcutTo?: {
    courseId: string;
    lessonId: string;
  };
  disableStudentAi?: boolean;
}

export interface Test {
  id: string;
  courseId: string;
  lessonId: string;
  title: string;
  order: number;
  isAI?: boolean;
  createdBy?: string;
  isSummary?: boolean;
  isSlideshow?: boolean;
  slides?: any[];
  isBranchExam?: boolean;
  questions?: Question[];
  isPublic?: boolean;
  isPersonal?: boolean;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  isAI?: boolean;
  createdBy?: string;
  isPublic?: boolean;
  isPersonal?: boolean;
}

export interface Mnemonic {
  id: string;
  term: string;
  explanation?: string;
  mnemonics: string;
  isAI?: boolean;
  createdBy?: string;
  isPublic?: boolean;
  isPersonal?: boolean;
}

export interface Question {
  id: string;
  courseId: string;
  lessonId: string;
  testId?: string; // Optional for backward compatibility
  text: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  pinnedAIResponse?: string;
  pinnedAIModelId?: string;
  order: number;
  createdAt?: string;
  isAI?: boolean;
  createdBy?: string;
  isSummary?: boolean;
  summaryTip?: string;
  userWrongAnswer?: number;
  imageUrl?: string;
  imagePrompt?: string;
}

export interface Vocabulary {
  id: string;
  courseId: string;
  lessonId: string;
  word: string;
  translation: string;
  example?: string;
  category?: string;
  order: number;
  isPersonal?: boolean;
  notebookId?: string;
  notebookName?: string;
}

export interface GlobalVocabulary {
  id: string;
  word: string;
  translation: string;
  example?: string;
  category?: string;
  order: number;
  showInWorkshop?: boolean;
  showInTests?: boolean;
  courseId?: string;
  lessonId?: string;
  notebookId?: string;
  notebookName?: string;
}

export interface UserAccess {
  userId: string;
  courseId: string;
  granted: boolean;
}

export interface UserProgress {
  uid: string;
  email: string;
  displayName: string;
  lastLessonId?: string;
  lastLessonTitle?: string;
  lastCourseId?: string;
  lastCourseTitle?: string;
  lastAccessedAt: string;
  totalStudyTimeMinutes: number;
}

export interface UserActivity {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  studyTimeMinutes: number;
}

export interface UserTestResult {
  id: string;
  userId: string;
  courseId: string;
  lessonId: string;
  testId?: string;
  courseTitle: string;
  lessonTitle: string;
  testTitle?: string;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  score: number;
  completedAt: string;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'model';
  text: string;
  modelId?: string | null;
  imageUrl?: string | null;
  imageUrls?: string[] | null;
  isVirtual?: boolean;
}

export interface AppNotification {
  id: string;
  userId: string;
  senderName: string;
  content: string;
  isRead: boolean;
  createdAt: any;
  type?: string;
  metadata?: any;
}

