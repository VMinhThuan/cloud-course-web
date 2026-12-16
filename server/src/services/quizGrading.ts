export type QuestionType =
  | 'SINGLE_CHOICE'
  | 'MULTIPLE_CHOICE'
  | 'TRUE_FALSE'
  | 'TRUE_FALSE_GROUP'
  | 'SHORT_ANSWER';

export interface QuizOption {
  id: string;
  label: string;
  text: string;
}

export interface QuizStatement {
  id: string;
  label: string;
  text: string;
  correct: boolean | null;
}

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

export interface StudentAnswerInput {
  questionId: string;
  selectedOptionIds?: string[];
  statementAnswers?: Record<string, boolean | null | undefined>;
  shortAnswer?: string;
  flagged?: boolean;
}

export interface GradingPolicy {
  trueFalseGroupMode?: 'proportional' | 'all_or_nothing' | 'vietnam_2025';
  shortAnswerCaseSensitive?: boolean;
  shortAnswerTrimSpaces?: boolean;
}

export interface QuestionGradeResult {
  questionId: string;
  isCorrect: boolean;
  earnedPoints: number;
  maxPoints: number;
  status: 'correct' | 'partial' | 'incorrect' | 'unanswered';
}

export interface AttemptGradeSummary {
  score: number;
  maxScore: number;
  scoreOn10: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  questionResults: QuestionGradeResult[];
}

function normalizeShortText(value: string, policy: GradingPolicy): string {
  let result = value;
  if (policy.shortAnswerTrimSpaces !== false) {
    result = result.trim().replace(/\s+/g, ' ');
  }
  if (!policy.shortAnswerCaseSensitive) {
    result = result.toLowerCase();
  }
  return result;
}

function roundPoints(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Deterministically grades a single question against teacher-approved answers.
 * Never calls any external AI service.
 */
export function gradeQuestion(
  question: QuizQuestion,
  answer: StudentAnswerInput | undefined,
  policy: GradingPolicy = {},
): QuestionGradeResult {
  const maxPoints = Math.max(0, Number(question.points ?? 1));
  const selected = Array.from(new Set(answer?.selectedOptionIds || [])).filter(Boolean);

  if (question.type === 'SINGLE_CHOICE' || question.type === 'TRUE_FALSE') {
    if (selected.length === 0) {
      return { questionId: question.id, isCorrect: false, earnedPoints: 0, maxPoints, status: 'unanswered' };
    }
    const expected = question.correctAnswers.map((item) => item.trim());
    const matched = selected.length === 1 && expected.some((item) => item.toLowerCase() === selected[0].toLowerCase());
    return {
      questionId: question.id,
      isCorrect: matched,
      earnedPoints: matched ? maxPoints : 0,
      maxPoints,
      status: matched ? 'correct' : 'incorrect',
    };
  }

  if (question.type === 'MULTIPLE_CHOICE') {
    if (selected.length === 0) {
      return { questionId: question.id, isCorrect: false, earnedPoints: 0, maxPoints, status: 'unanswered' };
    }
    const expectedSet = new Set(question.correctAnswers.map((item) => item.trim()));
    const selectedSet = new Set(selected.map((item) => item.trim()));
    const matched =
      expectedSet.size > 0 &&
      selectedSet.size === expectedSet.size &&
      Array.from(selectedSet).every((item) => expectedSet.has(item));
    return {
      questionId: question.id,
      isCorrect: matched,
      earnedPoints: matched ? maxPoints : 0,
      maxPoints,
      status: matched ? 'correct' : 'incorrect',
    };
  }

  if (question.type === 'TRUE_FALSE_GROUP') {
    const statements = question.statements || [];
    const map = answer?.statementAnswers || {};
    const answeredCount = statements.filter((stmt) => typeof map[stmt.id] === 'boolean').length;
    if (answeredCount === 0 || statements.length === 0) {
      return { questionId: question.id, isCorrect: false, earnedPoints: 0, maxPoints, status: 'unanswered' };
    }

    const matchedCount = statements.filter(
      (stmt) => typeof stmt.correct === 'boolean' && map[stmt.id] === stmt.correct,
    ).length;
    const total = statements.length;
    const mode = policy.trueFalseGroupMode || 'vietnam_2025';

    let earned = 0;
    if (mode === 'all_or_nothing') {
      earned = matchedCount === total ? maxPoints : 0;
    } else if (mode === 'vietnam_2025' && total === 4) {
      const ratios = [0, 0.1, 0.25, 0.5, 1];
      earned = roundPoints(maxPoints * (ratios[matchedCount] ?? 0));
    } else {
      earned = roundPoints(maxPoints * (matchedCount / total));
    }

    const isFull = matchedCount === total;
    const status = isFull ? 'correct' : earned > 0 ? 'partial' : 'incorrect';
    return { questionId: question.id, isCorrect: isFull, earnedPoints: earned, maxPoints, status };
  }

  // SHORT_ANSWER
  const rawShort = answer?.shortAnswer || '';
  const normalizedStudent = normalizeShortText(rawShort, policy);
  if (!normalizedStudent) {
    return { questionId: question.id, isCorrect: false, earnedPoints: 0, maxPoints, status: 'unanswered' };
  }

  const validPool = [...(question.acceptedAnswers || []), ...(question.correctAnswers || [])]
    .map((item) => normalizeShortText(item, policy))
    .filter(Boolean);
  const matched = validPool.includes(normalizedStudent);
  return {
    questionId: question.id,
    isCorrect: matched,
    earnedPoints: matched ? maxPoints : 0,
    maxPoints,
    status: matched ? 'correct' : 'incorrect',
  };
}

export function gradeAttempt(
  questions: QuizQuestion[],
  answers: StudentAnswerInput[],
  policy: GradingPolicy = {},
): AttemptGradeSummary {
  const answerMap = new Map(answers.map((item) => [item.questionId, item]));
  const questionResults = questions.map((question) => gradeQuestion(question, answerMap.get(question.id), policy));

  const score = roundPoints(questionResults.reduce((sum, item) => sum + item.earnedPoints, 0));
  const maxScore = roundPoints(questionResults.reduce((sum, item) => sum + item.maxPoints, 0));
  const scoreOn10 = maxScore > 0 ? Math.round((score / maxScore) * 1000) / 100 : 0;
  const correctCount = questionResults.filter((item) => item.status === 'correct').length;
  const unansweredCount = questionResults.filter((item) => item.status === 'unanswered').length;
  const incorrectCount = questionResults.length - correctCount - unansweredCount;

  return {
    score,
    maxScore,
    scoreOn10,
    correctCount,
    incorrectCount,
    unansweredCount,
    questionResults,
  };
}

/**
 * Strips answers, explanations, and AI review metadata before sending questions
 * to a student during an active attempt or before results are unlocked.
 */
export function sanitizeQuestionsForStudent(questions: QuizQuestion[]) {
  return questions.map((question) => ({
    id: question.id,
    order: question.order,
    type: question.type,
    content: question.content,
    options: (question.options || []).map((opt) => ({
      id: opt.id,
      label: opt.label,
      text: opt.text,
    })),
    statements: (question.statements || []).map((stmt) => ({
      id: stmt.id,
      label: stmt.label,
      text: stmt.text,
    })),
    points: question.points,
    topic: question.topic,
    imageUrls: question.imageUrls || [],
    sourcePage: question.sourcePage ?? null,
  }));
}
