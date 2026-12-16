import assert from 'node:assert/strict';
import {
  aiQuizResponseSchema,
  extractJsonFromAiText,
  importQuizWithGemini,
  normalizeAndValidateQuestions,
  validateUploadedExamFile,
} from './services/aiQuizImporter.js';
import { gradeAttempt, sanitizeQuestionsForStudent, type QuizQuestion } from './services/quizGrading.js';

const sampleQuestions: QuizQuestion[] = [
  {
    id: 'q1',
    order: 1,
    type: 'SINGLE_CHOICE',
    content: 'Bào quan nào thực hiện quang hợp ở thực vật?',
    options: [
      { id: 'A', label: 'A', text: 'Ti thể' },
      { id: 'B', label: 'B', text: 'Lục lạp' },
      { id: 'C', label: 'C', text: 'Ribosome' },
      { id: 'D', label: 'D', text: 'Lizôxôm' },
    ],
    statements: [],
    correctAnswers: ['B'],
    acceptedAnswers: [],
    explanation: 'Lục lạp chứa hệ sắc tố quang hợp.',
    points: 2,
    topic: 'Quang hợp',
    imageUrls: [],
    sourcePage: 1,
    answerSource: 'document',
    confidence: 'high',
    needsReview: false,
    reviewReason: '',
  },
  {
    id: 'q2',
    order: 2,
    type: 'MULTIPLE_CHOICE',
    content: 'Những bazơ nitơ nào có trong phân tử ADN?',
    options: [
      { id: 'A', label: 'A', text: 'Ađênin (A)' },
      { id: 'B', label: 'B', text: 'Uraxin (U)' },
      { id: 'C', label: 'C', text: 'Timin (T)' },
      { id: 'D', label: 'D', text: 'Guanin (G)' },
    ],
    statements: [],
    correctAnswers: ['A', 'C', 'D'],
    acceptedAnswers: [],
    explanation: 'ADN gồm A, T, G, X.',
    points: 2,
    topic: 'ADN',
    imageUrls: [],
    sourcePage: 1,
    answerSource: 'document',
    confidence: 'high',
    needsReview: false,
    reviewReason: '',
  },
  {
    id: 'q3',
    order: 3,
    type: 'TRUE_FALSE_GROUP',
    content: 'Xét các mệnh đề về đột biến gen:',
    options: [],
    statements: [
      { id: 'a', label: 'a', text: 'Đột biến điểm liên quan đến một cặp nuclêôtit.', correct: true },
      { id: 'b', label: 'b', text: 'Mọi đột biến gen đều có hại.', correct: false },
      { id: 'c', label: 'c', text: 'Đột biến gen tạo ra alen mới.', correct: true },
      { id: 'd', label: 'd', text: 'Đột biến gen không di truyền được.', correct: false },
    ],
    correctAnswers: [],
    acceptedAnswers: [],
    explanation: '',
    points: 1,
    topic: 'Đột biến gen',
    imageUrls: [],
    sourcePage: 2,
    answerSource: 'ai',
    confidence: 'medium',
    needsReview: false,
    reviewReason: '',
  },
  {
    id: 'q4',
    order: 4,
    type: 'SHORT_ANSWER',
    content: 'Bộ nhiễm sắc thể lưỡng bội của người có bao nhiêu chiếc?',
    options: [],
    statements: [],
    correctAnswers: [],
    acceptedAnswers: ['46', '46 NST'],
    explanation: '2n = 46.',
    points: 1,
    topic: 'NST',
    imageUrls: [],
    sourcePage: 2,
    answerSource: 'teacher',
    confidence: 'high',
    needsReview: false,
    reviewReason: '',
  },
];

// 1. Grading engine: set comparison for MULTIPLE_CHOICE, vietnam_2025 for TRUE_FALSE_GROUP, normalized SHORT_ANSWER
const summary = gradeAttempt(
  sampleQuestions,
  [
    { questionId: 'q1', selectedOptionIds: ['B'] },
    { questionId: 'q2', selectedOptionIds: ['D', 'A', 'C'] }, // reversed order still exact set match
    { questionId: 'q3', statementAnswers: { a: true, b: false, c: true, d: true } }, // 3/4 correct -> 0.5 in vietnam_2025
    { questionId: 'q4', shortAnswer: '  46   nst ' }, // normalized spaces + case-insensitive
  ],
  { trueFalseGroupMode: 'vietnam_2025', shortAnswerCaseSensitive: false, shortAnswerTrimSpaces: true },
);

assert.equal(summary.maxScore, 6);
assert.equal(summary.score, 5.5);
assert.equal(summary.correctCount, 3);
assert.equal(summary.incorrectCount, 1); // q3 is partial
assert.equal(summary.unansweredCount, 0);
assert.equal(summary.scoreOn10, 9.17);

// 2. Sanitization: zero answer/explanation leakage to student
const sanitized = sanitizeQuestionsForStudent(sampleQuestions);
assert.equal((sanitized[0] as any).correctAnswers, undefined);
assert.equal((sanitized[0] as any).explanation, undefined);
assert.equal((sanitized[2].statements[0] as any).correct, undefined);
assert.equal((sanitized[3] as any).acceptedAnswers, undefined);

// 3. File signature security checks
assert.doesNotThrow(() =>
  validateUploadedExamFile({
    originalname: 'de-sinh.pdf',
    mimetype: 'application/pdf',
    size: 100,
    buffer: Buffer.from('%PDF-1.7\n...'),
  }),
);
assert.throws(
  () =>
    validateUploadedExamFile({
      originalname: 'fake.pdf',
      mimetype: 'application/pdf',
      size: 64,
      buffer: Buffer.from('<html>not a pdf</html>'),
    }),
  /không khớp với định dạng/,
);
assert.throws(
  () =>
    validateUploadedExamFile({
      originalname: 'script.exe',
      mimetype: 'application/octet-stream',
      size: 64,
      buffer: Buffer.from('MZ...'),
    }),
  /không được hỗ trợ/,
);

// 4. Structured output & incomplete question review flagging
const parsed = aiQuizResponseSchema.parse(
  extractJsonFromAiText(`\`\`\`json
  {
    "title": "Đề kiểm tra Sinh 12",
    "warnings": ["Câu 2 thiếu hình vẽ"],
    "questions": [
      {
        "order": 1,
        "type": "SINGLE_CHOICE",
        "content": "Câu hỏi thiếu đáp án hợp lệ",
        "options": [{"id": "A", "label": "A", "text": "Phương án A"}],
        "correctAnswers": ["Z"],
        "answerSource": "unknown",
        "confidence": "low",
        "needsReview": false
      }
    ]
  }
  \`\`\``),
);
const normalized = normalizeAndValidateQuestions(parsed.questions);
assert.equal(normalized[0].needsReview, true, 'invalid option/answer must flag needsReview=true');
assert.equal(normalized[0].correctAnswers.length, 0);

// 4b. Duplicate option detection (e.g. A=D, B=C)
const dupParsed = aiQuizResponseSchema.parse({
  title: 'Test duplicate options',
  warnings: [],
  questions: [
    {
      order: 46,
      type: 'SINGLE_CHOICE',
      content: 'Ghép nội dung cột trái với cột phải:',
      options: [
        { id: 'A', label: 'A', text: '1-a, 2-d, 3-b, 4-c.' },
        { id: 'B', label: 'B', text: '1-c, 2-b, 3-d, 4-a.' },
        { id: 'C', label: 'C', text: '1-c, 2-b, 3-d, 4-a.' },
        { id: 'D', label: 'D', text: '1-a, 2-d, 3-b, 4-c.' },
      ],
      correctAnswers: ['A'],
      answerSource: 'ai',
      confidence: 'medium',
      needsReview: false,
    },
  ],
});
const dupNorm = normalizeAndValidateQuestions(dupParsed.questions);
assert.equal(dupNorm[0].needsReview, true, 'duplicate options must flag needsReview=true');
assert.match(dupNorm[0].reviewReason, /trùng nhau/i);

// 5. Missing GEMINI_API_KEY fails gracefully without crashing
await assert.rejects(
  () =>
    importQuizWithGemini({
      file: {
        originalname: 'de.txt',
        mimetype: 'text/plain',
        size: 12,
        buffer: Buffer.from('Cau 1: ...'),
      },
      mode: 'exact_import',
    }),
  (err: any) => err?.code === 'AI_NOT_CONFIGURED' && err?.statusCode === 503,
);

console.log('AI quiz unit tests passed (grading, sanitization, file signatures, schema repair, missing key guard)');
