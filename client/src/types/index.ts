export type Mode = 'teacher' | 'student';
export type LessonStatus = 'draft' | 'published';
export type ClassColor = 'lavender' | 'mint' | 'peach';

export interface Lesson { id: string; classId: string; chapterId?: string | null; session: string; title: string; date: string; description: string; driveUrl: string; fileId: string; resourceKey: string; status: LessonStatus; hidden: boolean; }
export interface LessonVideo { id: string; title: string; description: string; originalUrl: string; driveFileId: string; resourceKey: string; order: number; status: 'visible' | 'hidden'; }
export interface Evaluation { review?: 'pending' | 'graded' | 'redo'; score?: number; feedback?: string; }
export interface Submission extends Evaluation { _id: string; filename: string; submittedAt: string; }
export interface LessonMaterial { dueAt?: string | null; allowLate?: boolean; reminder?: boolean; submission?: Submission; id: string; title: string; description: string; url: string; externalUrl?: string; category?: 'handwritten' | 'printed' | 'homework' | 'answer' | 'reference'; storageProvider?: 'cloudinary' | 'google_drive' | 'private'; resourceType?: string; pageCount?: number; originalFilename?: string; type: 'lesson' | 'homework' | 'answer' | 'reference'; order: number; status: 'visible' | 'hidden'; }
export interface Classroom { id: string; name: string; schedule: string; students: number; color: ClassColor; archived?: boolean; }
export interface Student { id: string; name: string; email: string; status: 'active' | 'locked'; classIds: string[]; progress: number; }
export interface AuthUser { id: string; name: string; email: string; role: 'teacher' | 'student'; active: boolean; }

export type QuestionType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'TRUE_FALSE_GROUP' | 'SHORT_ANSWER';
export interface QuizOption { id: string; label: string; text: string; }
export interface QuizStatement { id: string; label: string; text: string; correct?: boolean | null; }
export interface QuizQuestion {
  id: string;
  order: number;
  type: QuestionType;
  content: string;
  options: QuizOption[];
  statements: QuizStatement[];
  correctAnswers: string[];
  acceptedAnswers: string[];
  explanation: string;
  points: number;
  topic: string;
  imageUrls: string[];
  sourcePage: number | null;
  answerSource: 'document' | 'ai' | 'teacher' | 'unknown';
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
  reviewReason: string;
}

export interface GradingPolicy {
  trueFalseGroupMode: 'proportional' | 'all_or_nothing' | 'vietnam_2025';
  shortAnswerCaseSensitive: boolean;
  shortAnswerTrimSpaces: boolean;
}

export interface Assignment {
  _id: string;
  courseId: string;
  lessonId: string;
  title: string;
  description: string;
  subject: string;
  questions: QuizQuestion[];
  questionCount?: number;
  durationMinutes: number;
  maxAttempts: number;
  startAt: string | null;
  dueAt: string | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showResult: 'immediately' | 'after_due' | 'never';
  showExplanation: boolean;
  gradingPolicy: GradingPolicy;
  teacherConfirmed: boolean;
  status: 'draft' | 'published' | 'closed';
  stats?: { submissions: number; submittedStudents: number };
  studentSummary?: {
    usedAttempts: number;
    inProgressAttemptId: string | null;
    latestAttemptId: string | null;
    bestScoreOn10: number | null;
    canStart: boolean;
  };
  sourceFile?: {
    filename: string;
    mimeType: string;
    fileSize: number;
    sha256: string;
    importMode: string;
    warnings: string[];
  };
}

export interface StudentAnswerPayload {
  questionId: string;
  selectedOptionIds: string[];
  statementAnswers: Record<string, boolean | null>;
  shortAnswer: string;
  flagged: boolean;
}
