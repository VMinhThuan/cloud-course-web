import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { connectMongo } from '../config/mongo.js';
import { env } from '../config/env.js';
import { AiImportJob } from '../models/AiImportJob.js';
import { AiImportLog } from '../models/AiImportLog.js';
import { Assignment } from '../models/Assignment.js';
import { AssignmentAttempt } from '../models/AssignmentAttempt.js';
import { Enrollment } from '../models/Enrollment.js';
import { Lesson } from '../models/Lesson.js';
import { User } from '../models/User.js';
import { logActivity } from '../services/activity.js';
import {
  AiImportError,
  importQuizWithGemini,
  parseTextBatchWithGemini,
  validateUploadedExamFile,
} from '../services/aiQuizImporter.js';
import { extractImagesFromPdf, uploadExtractedImageToCloudinary } from '../services/pdfImageExtractor.js';
import { extractPdfPagesText, splitPagesIntoQuestionBatches } from '../services/pdfTextExtractor.js';
import mammoth from 'mammoth';
import {
  gradeAttempt,
  sanitizeQuestionsForStudent,
  type GradingPolicy,
  type QuizQuestion,
  type StudentAnswerInput,
} from '../services/quizGrading.js';

const activeEnrollment = (extra: Record<string, unknown> = {}) => ({
  $and: [extra, { $or: [{ status: 'active' }, { status: { $exists: false }, active: true }] }],
});

const shortRateBucket = new Map<string, number[]>();

function checkShortRateLimit(teacherId: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const recent = (shortRateBucket.get(teacherId) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 6) return false;
  recent.push(now);
  shortRateBucket.set(teacherId, recent);
  return true;
}

function startOfToday(): Date {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const questionInputSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().min(1),
  type: z.enum(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'TRUE_FALSE_GROUP', 'SHORT_ANSWER']),
  content: z.string().min(1),
  options: z
    .array(z.object({ id: z.string().min(1), label: z.string().default(''), text: z.string().default('') }))
    .default([]),
  statements: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().default(''),
        text: z.string().default(''),
        correct: z.boolean().nullable().default(null),
      }),
    )
    .default([]),
  correctAnswers: z.array(z.string()).default([]),
  acceptedAnswers: z.array(z.string()).default([]),
  explanation: z.string().default(''),
  points: z.number().nonnegative().default(1),
  topic: z.string().default(''),
  imageUrls: z.array(z.string()).default([]),
  sourcePage: z.number().int().positive().nullable().default(null),
  answerSource: z.enum(['document', 'ai', 'teacher', 'unknown']).default('teacher'),
  confidence: z.enum(['high', 'medium', 'low']).default('high'),
  needsReview: z.boolean().default(false),
  reviewReason: z.string().default(''),
});

const assignmentInputSchema = z.object({
  title: z.string().min(2, 'Tên bài tập cần ít nhất 2 ký tự').trim(),
  description: z.string().optional().default(''),
  subject: z.string().optional().default('Sinh học'),
  questions: z.array(questionInputSchema).max(env.aiMaxQuestions).default([]),
  durationMinutes: z.number().int().min(0).max(300).default(30),
  maxAttempts: z.number().int().min(0).max(50).default(1),
  startAt: z.string().nullable().optional().default(null),
  dueAt: z.string().nullable().optional().default(null),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  showResult: z.enum(['immediately', 'after_due', 'never']).default('immediately'),
  showExplanation: z.boolean().default(true),
  gradingPolicy: z
    .object({
      trueFalseGroupMode: z.enum(['proportional', 'all_or_nothing', 'vietnam_2025']).default('vietnam_2025'),
      shortAnswerCaseSensitive: z.boolean().default(false),
      shortAnswerTrimSpaces: z.boolean().default(true),
    })
    .optional()
    .default({ trueFalseGroupMode: 'vietnam_2025', shortAnswerCaseSensitive: false, shortAnswerTrimSpaces: true }),
  teacherConfirmed: z.boolean().default(false),
  status: z.enum(['draft', 'published', 'closed']).default('draft'),
  sourceFile: z
    .object({
      filename: z.string().default(''),
      mimeType: z.string().default(''),
      fileSize: z.number().nonnegative().default(0),
      sha256: z.string().default(''),
      storageProvider: z.string().default(''),
      cloudinaryPublicId: z.string().default(''),
      importMode: z.string().default('manual'),
      warnings: z.array(z.string()).default([]),
    })
    .optional(),
});

function validateAssignmentPublishable(questions: QuizQuestion[], teacherConfirmed: boolean): string | null {
  if (!questions.length) return 'Bài tập cần có ít nhất 1 câu hỏi trước khi xuất bản.';
  if (!teacherConfirmed) return 'Giáo viên cần xác nhận đã kiểm tra bộ đáp án trước khi xuất bản.';
  for (const q of questions) {
    if (!q.content.trim()) return `Câu ${q.order} chưa có nội dung.`;
    if (q.type === 'SINGLE_CHOICE' || q.type === 'MULTIPLE_CHOICE') {
      if (q.options.length < 2) return `Câu ${q.order} cần ít nhất 2 phương án.`;
      const ids = new Set(q.options.map((opt) => opt.id));
      const validAnswers = q.correctAnswers.filter((id) => ids.has(id));
      if (!validAnswers.length) return `Câu ${q.order} chưa có đáp án đúng hợp lệ.`;
    } else if (q.type === 'TRUE_FALSE') {
      if (!q.correctAnswers.length) return `Câu ${q.order} chưa chọn đáp án Đúng/Sai.`;
    } else if (q.type === 'TRUE_FALSE_GROUP') {
      if (!q.statements.length) return `Câu ${q.order} chưa có mệnh đề.`;
      if (q.statements.some((stmt) => typeof stmt.correct !== 'boolean')) {
        return `Câu ${q.order} còn mệnh đề chưa chọn Đúng/Sai.`;
      }
    } else if (q.type === 'SHORT_ANSWER') {
      if (!q.acceptedAnswers.length && !q.correctAnswers.length) {
        return `Câu ${q.order} chưa có đáp án trả lời ngắn.`;
      }
    }
  }
  return null;
}

async function authorizeLesson(lessonId: string, user: Request['user']) {
  const lesson = await Lesson.findById(lessonId).lean();
  if (!lesson) return null;
  if (user?.role === 'teacher') {
    return String(lesson.ownerId) === user.sub ? lesson : null;
  }
  const enrolled = await Enrollment.exists(activeEnrollment({ studentId: user?.sub, classroomId: lesson.classId }));
  return enrolled && lesson.status === 'published' && !lesson.hidden ? lesson : null;
}

function canRevealResults(assignment: { showResult?: string; dueAt?: Date | null }): boolean {
  if (assignment.showResult === 'never') return false;
  if (assignment.showResult === 'after_due' && assignment.dueAt) {
    return new Date() >= new Date(assignment.dueAt);
  }
  return true;
}

async function finalizeAttempt(attempt: any, mergedAnswers?: StudentAnswerInput[]) {
  if (attempt.status === 'graded') return attempt;
  const answersToGrade: StudentAnswerInput[] = mergedAnswers ?? (attempt.answers || []);
  const questions = (attempt.questionSnapshot || []) as QuizQuestion[];
  const policy = (attempt.gradingPolicySnapshot || {}) as GradingPolicy;
  const summary = gradeAttempt(questions, answersToGrade, policy);
  const now = new Date();
  const durationSeconds = Math.max(
    0,
    Math.round((now.getTime() - new Date(attempt.startedAt).getTime()) / 1000),
  );

  const updated = await AssignmentAttempt.findOneAndUpdate(
    { _id: attempt._id, status: 'in_progress' },
    {
      $set: {
        answers: answersToGrade.map((item) => ({
          questionId: item.questionId,
          selectedOptionIds: item.selectedOptionIds || [],
          statementAnswers: item.statementAnswers || {},
          shortAnswer: item.shortAnswer || '',
          flagged: Boolean(item.flagged),
          updatedAt: now,
        })),
        submittedAt: now,
        score: summary.score,
        maxScore: summary.maxScore,
        scoreOn10: summary.scoreOn10,
        correctCount: summary.correctCount,
        incorrectCount: summary.incorrectCount,
        unansweredCount: summary.unansweredCount,
        durationSeconds,
        questionResults: summary.questionResults,
        status: 'graded',
      },
    },
    { new: true },
  );

  if (updated) return updated;
  return AssignmentAttempt.findById(attempt._id);
}

async function countDailyImports(teacherId: string): Promise<number> {
  const logs = await AiImportLog.find({
    teacherId,
    status: 'success',
    createdAt: { $gte: startOfToday() },
  })
    .select('batchId')
    .lean();
  const seenBatches = new Set<string>();
  let total = 0;
  for (const log of logs) {
    if (log.batchId) {
      if (!seenBatches.has(log.batchId)) {
        seenBatches.add(log.batchId);
        total += 1;
      }
    } else {
      total += 1;
    }
  }
  return total;
}

export async function getAiQuizStatus(req: Request, res: Response) {
  await connectMongo();
  const usedToday = await countDailyImports(req.user!.sub);
  res.json({
    data: {
      enabled: env.aiQuizEnabled,
      configured: Boolean(env.geminiApiKey),
      model: env.geminiModel,
      dailyLimit: env.aiDailyImportLimit,
      usedToday,
      remainingToday: Math.max(0, env.aiDailyImportLimit - usedToday),
      maxQuestions: env.aiMaxQuestions,
      maxFileSizeMb: env.aiMaxFileSizeMb,
    },
  });
}

export async function aiImportAssignment(req: Request, res: Response) {
  await connectMongo();
  const lesson = await authorizeLesson(String(req.params.lessonId), req.user);
  if (!lesson || req.user?.role !== 'teacher') {
    return res.status(404).json({ error: 'Không tìm thấy buổi học.' });
  }

  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: 'Vui lòng chọn hoặc kéo thả file đề kiểm tra.' });
  }

  if (!checkShortRateLimit(req.user.sub)) {
    return res.status(429).json({
      error: 'Bạn thao tác quá nhanh. Vui lòng đợi vài giây rồi thử lại.',
      code: 'RATE_LIMITED',
    });
  }

  const batchId = typeof req.body?.batchId === 'string' ? req.body.batchId.slice(0, 64) : '';
  const pageOffset = req.body?.pageOffset ? Math.max(0, Number(req.body.pageOffset) || 0) : 0;

  const existingBatch = batchId
    ? await AiImportLog.exists({ teacherId: req.user.sub, batchId, status: 'success', createdAt: { $gte: startOfToday() } })
    : null;
  const usedToday = await countDailyImports(req.user.sub);
  if (!existingBatch && usedToday >= env.aiDailyImportLimit) {
    return res.status(429).json({
      error: `Đã đạt giới hạn ${env.aiDailyImportLimit} lượt import AI hôm nay. Cô vẫn có thể tạo bài tập thủ công.`,
      code: 'DAILY_LIMIT_REACHED',
    });
  }

  const mode = req.body?.mode === 'generate_more' ? 'generate_more' : 'exact_import';
  const requestedCount = req.body?.requestedCount ? Number(req.body.requestedCount) : undefined;
  const topicHint = typeof req.body?.topicHint === 'string' ? req.body.topicHint.slice(0, 200) : undefined;
  const fileHash = crypto.createHash('sha256').update(file.buffer).digest('hex');

  try {
    const result = await importQuizWithGemini({
      file: {
        originalname: file.originalname,
        mimetype: file.mimetype,
        size: file.size,
        buffer: file.buffer,
      },
      mode,
      requestedCount,
      topicHint,
      teacherId: req.user.sub,
      pageOffset,
    });

    await AiImportLog.create({
      teacherId: req.user.sub,
      lessonId: lesson._id,
      batchId,
      fileHash: result.sourceFile.sha256,
      filename: file.originalname,
      mimeType: result.sourceFile.mimeType,
      fileSize: file.size,
      mode,
      modelName: result.model,
      questionCount: result.totalQuestions,
      status: 'success',
    });

    const duplicate = await Assignment.findOne({
      createdBy: req.user.sub,
      'sourceFile.sha256': result.sourceFile.sha256,
    })
      .select('title lessonId')
      .lean();

    await logActivity(req.user.sub, 'assignment.ai_imported', 'lesson', String(lesson._id), {
      questionCount: result.totalQuestions,
      mode,
    });

    res.json({
      data: {
        ...result,
        duplicateWarning: duplicate
          ? `File này từng được import trước đó cho bài "${duplicate.title}".`
          : null,
      },
    });
  } catch (error) {
    const err = error instanceof AiImportError ? error : new AiImportError('Không thể phân tích đề bằng AI.', 500);
    await AiImportLog.create({
      teacherId: req.user.sub,
      lessonId: lesson._id,
      fileHash,
      filename: file.originalname,
      mimeType: file.mimetype,
      fileSize: file.size,
      mode,
      modelName: env.geminiModel,
      status: 'failed',
      errorCode: err.code,
    }).catch(() => undefined);

    res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.detail ? { detail: err.detail } : {}) });
  }
}

export async function listAssignments(req: Request, res: Response) {
  await connectMongo();
  const lesson = await authorizeLesson(String(req.params.lessonId), req.user);
  if (!lesson) return res.status(404).json({ error: 'Không tìm thấy buổi học.' });

  const isTeacher = req.user?.role === 'teacher';
  const filter: Record<string, unknown> = { lessonId: lesson._id };
  if (!isTeacher) filter.status = { $in: ['published', 'closed'] };

  const rows = await Assignment.find(filter).sort({ createdAt: -1 }).lean();

  if (isTeacher) {
    const ids = rows.map((row) => row._id);
    const attemptStats = ids.length
      ? await AssignmentAttempt.aggregate([
          { $match: { assignmentId: { $in: ids }, status: 'graded' } },
          { $group: { _id: '$assignmentId', count: { $sum: 1 }, students: { $addToSet: '$studentId' } } },
        ])
      : [];
    const statMap = new Map(
      attemptStats.map((entry) => [
        String(entry._id),
        { submissions: entry.count as number, submittedStudents: (entry.students as unknown[]).length },
      ]),
    );
    const data = rows.map((row) => ({
      ...row,
      questionCount: row.questions.length,
      stats: statMap.get(String(row._id)) || { submissions: 0, submittedStudents: 0 },
    }));
    return res.json({ data });
  }

  // Student view: strip answers & attach student's attempt summary
  const ids = rows.map((row) => row._id);
  const myAttempts = ids.length
    ? await AssignmentAttempt.find({ assignmentId: { $in: ids }, studentId: req.user!.sub })
        .select('assignmentId attemptNumber status score maxScore scoreOn10 submittedAt startedAt')
        .sort({ attemptNumber: -1 })
        .lean()
    : [];

  const data = rows.map((row) => {
    const attempts = myAttempts.filter((a) => String(a.assignmentId) === String(row._id));
    const inProgress = attempts.find((a) => a.status === 'in_progress');
    const graded = attempts.filter((a) => a.status === 'graded');
    const bestScoreOn10 = graded.length ? Math.max(...graded.map((a) => a.scoreOn10 || 0)) : null;
    const latestGraded = graded[0] || null;
    const showScore = canRevealResults(row);
    const now = new Date();
    const withinWindow =
      row.status === 'published' &&
      (!row.startAt || now >= new Date(row.startAt)) &&
      (!row.dueAt || now <= new Date(row.dueAt));
    const canStart =
      Boolean(inProgress) ||
      (withinWindow && (row.maxAttempts === 0 || graded.length < row.maxAttempts));

    return {
      _id: row._id,
      courseId: row.courseId,
      lessonId: row.lessonId,
      title: row.title,
      description: row.description,
      subject: row.subject,
      questionCount: row.questions.length,
      durationMinutes: row.durationMinutes,
      maxAttempts: row.maxAttempts,
      startAt: row.startAt,
      dueAt: row.dueAt,
      showResult: row.showResult,
      showExplanation: row.showExplanation,
      status: row.status,
      studentSummary: {
        usedAttempts: graded.length,
        inProgressAttemptId: inProgress ? String(inProgress._id) : null,
        latestAttemptId: latestGraded ? String(latestGraded._id) : null,
        bestScoreOn10: showScore ? bestScoreOn10 : null,
        canStart,
      },
    };
  });

  res.json({ data });
}

export async function createAssignment(req: Request, res: Response) {
  const input = assignmentInputSchema.parse(req.body);
  await connectMongo();
  const lesson = await authorizeLesson(String(req.params.lessonId), req.user);
  if (!lesson || req.user?.role !== 'teacher') {
    return res.status(404).json({ error: 'Không tìm thấy buổi học.' });
  }

  if (input.status === 'published') {
    const publishError = validateAssignmentPublishable(input.questions as QuizQuestion[], input.teacherConfirmed);
    if (publishError) return res.status(400).json({ error: publishError });
  }

  const created = await Assignment.create({
    ...input,
    courseId: lesson.classId,
    lessonId: lesson._id,
    startAt: input.startAt ? new Date(input.startAt) : null,
    dueAt: input.dueAt ? new Date(input.dueAt) : null,
    createdBy: req.user.sub,
  });

  await logActivity(req.user.sub, 'assignment.created', 'assignment', String(created._id), {
    lessonId: String(lesson._id),
    status: created.status,
  });

  res.status(201).json({ data: created });
}

export async function getAssignment(req: Request, res: Response) {
  await connectMongo();
  const assignment = await Assignment.findById(req.params.id).lean();
  if (!assignment) return res.status(404).json({ error: 'Không tìm thấy bài tập.' });

  if (req.user?.role === 'teacher') {
    if (String(assignment.createdBy) !== req.user.sub) {
      return res.status(403).json({ error: 'Không có quyền truy cập bài tập này.' });
    }
    return res.json({ data: assignment });
  }

  const enrolled = await Enrollment.exists(
    activeEnrollment({ studentId: req.user?.sub, classroomId: assignment.courseId }),
  );
  if (!enrolled || assignment.status === 'draft') {
    return res.status(404).json({ error: 'Không tìm thấy bài tập.' });
  }

  res.json({
    data: {
      ...assignment,
      questions: sanitizeQuestionsForStudent(assignment.questions as QuizQuestion[]),
    },
  });
}

export async function updateAssignment(req: Request, res: Response) {
  const input = assignmentInputSchema.partial().parse(req.body);
  await connectMongo();
  const existing = await Assignment.findOne({ _id: req.params.id, createdBy: req.user?.sub });
  if (!existing) return res.status(404).json({ error: 'Không tìm thấy bài tập.' });

  const nextQuestions = (input.questions ?? existing.questions) as QuizQuestion[];
  const nextConfirmed = input.teacherConfirmed ?? existing.teacherConfirmed;
  const nextStatus = input.status ?? existing.status;

  if (nextStatus === 'published') {
    const publishError = validateAssignmentPublishable(nextQuestions, nextConfirmed);
    if (publishError) return res.status(400).json({ error: publishError });
  }

  const questionsChanged = Boolean(input.questions || input.gradingPolicy);
  const updated = await Assignment.findByIdAndUpdate(
    existing._id,
    {
      $set: {
        ...input,
        ...(input.startAt !== undefined ? { startAt: input.startAt ? new Date(input.startAt) : null } : {}),
        ...(input.dueAt !== undefined ? { dueAt: input.dueAt ? new Date(input.dueAt) : null } : {}),
        version: questionsChanged ? existing.version + 1 : existing.version,
      },
    },
    { new: true, runValidators: true },
  );

  await logActivity(req.user!.sub, 'assignment.updated', 'assignment', String(existing._id));
  res.json({ data: updated });
}

export async function deleteAssignment(req: Request, res: Response) {
  await connectMongo();
  const existing = await Assignment.findOneAndDelete({ _id: req.params.id, createdBy: req.user?.sub });
  if (!existing) return res.status(404).json({ error: 'Không tìm thấy bài tập.' });
  await AssignmentAttempt.deleteMany({ assignmentId: existing._id });
  await logActivity(req.user!.sub, 'assignment.deleted', 'assignment', String(existing._id));
  res.status(204).send();
}

export async function startOrResumeAttempt(req: Request, res: Response) {
  await connectMongo();
  const assignment = await Assignment.findById(req.params.id).lean();
  if (!assignment || assignment.status !== 'published') {
    return res.status(404).json({ error: 'Bài tập không tồn tại hoặc chưa được mở.' });
  }

  const enrolled = await Enrollment.exists(
    activeEnrollment({ studentId: req.user!.sub, classroomId: assignment.courseId }),
  );
  if (!enrolled) {
    return res.status(403).json({ error: 'Bạn chưa được cấp quyền vào khóa học này.' });
  }

  const lesson = await Lesson.findById(assignment.lessonId).lean();
  if (!lesson || lesson.status !== 'published' || lesson.hidden) {
    return res.status(404).json({ error: 'Buổi học chưa được xuất bản.' });
  }

  // Check existing in_progress attempt first
  const activeAttempt = await AssignmentAttempt.findOne({
    assignmentId: assignment._id,
    studentId: req.user!.sub,
    status: 'in_progress',
  });

  if (activeAttempt) {
    if (assignment.durationMinutes > 0) {
      const elapsedSec = (Date.now() - new Date(activeAttempt.startedAt).getTime()) / 1000;
      if (elapsedSec > assignment.durationMinutes * 60 + 10) {
        await finalizeAttempt(activeAttempt);
      } else {
        const remainingSeconds = Math.max(
          0,
          Math.round(assignment.durationMinutes * 60 - elapsedSec),
        );
        return res.json({
          data: {
            attemptId: activeAttempt._id,
            attemptNumber: activeAttempt.attemptNumber,
            startedAt: activeAttempt.startedAt,
            durationMinutes: assignment.durationMinutes,
            remainingSeconds,
            answers: activeAttempt.answers,
            questions: sanitizeQuestionsForStudent(activeAttempt.questionSnapshot as QuizQuestion[]),
            assignment: {
              id: assignment._id,
              title: assignment.title,
              description: assignment.description,
              showResult: assignment.showResult,
              showExplanation: assignment.showExplanation,
            },
          },
        });
      }
    } else {
      return res.json({
        data: {
          attemptId: activeAttempt._id,
          attemptNumber: activeAttempt.attemptNumber,
          startedAt: activeAttempt.startedAt,
          durationMinutes: 0,
          remainingSeconds: null,
          answers: activeAttempt.answers,
          questions: sanitizeQuestionsForStudent(activeAttempt.questionSnapshot as QuizQuestion[]),
          assignment: {
            id: assignment._id,
            title: assignment.title,
            description: assignment.description,
            showResult: assignment.showResult,
            showExplanation: assignment.showExplanation,
          },
        },
      });
    }
  }

  const now = new Date();
  if (assignment.startAt && now < new Date(assignment.startAt)) {
    return res.status(403).json({ error: 'Bài tập chưa đến thời gian mở.' });
  }
  if (assignment.dueAt && now > new Date(assignment.dueAt)) {
    return res.status(403).json({ error: 'Bài tập đã quá hạn nộp.' });
  }

  const pastCount = await AssignmentAttempt.countDocuments({
    assignmentId: assignment._id,
    studentId: req.user!.sub,
  });
  if (assignment.maxAttempts > 0 && pastCount >= assignment.maxAttempts) {
    return res.status(409).json({ error: `Bạn đã dùng hết ${assignment.maxAttempts} lượt làm bài.` });
  }

  let snapshot = (assignment.questions as QuizQuestion[]).map((q) => ({
    ...q,
    options: (q.options || []).map((opt) => ({ ...opt })),
    statements: (q.statements || []).map((stmt) => ({ ...stmt })),
    correctAnswers: [...(q.correctAnswers || [])],
    acceptedAnswers: [...(q.acceptedAnswers || [])],
  }));

  if (assignment.shuffleQuestions) {
    snapshot = shuffleArray(snapshot);
  }
  if (assignment.shuffleOptions) {
    snapshot = snapshot.map((q) =>
      q.type === 'SINGLE_CHOICE' || q.type === 'MULTIPLE_CHOICE'
        ? { ...q, options: shuffleArray(q.options) }
        : q,
    );
  }

  const created = await AssignmentAttempt.create({
    assignmentId: assignment._id,
    assignmentVersion: assignment.version,
    studentId: req.user!.sub,
    courseId: assignment.courseId,
    attemptNumber: pastCount + 1,
    answers: [],
    questionSnapshot: snapshot,
    gradingPolicySnapshot: assignment.gradingPolicy || {},
    startedAt: now,
    status: 'in_progress',
  });

  res.status(201).json({
    data: {
      attemptId: created._id,
      attemptNumber: created.attemptNumber,
      startedAt: created.startedAt,
      durationMinutes: assignment.durationMinutes,
      remainingSeconds: assignment.durationMinutes > 0 ? assignment.durationMinutes * 60 : null,
      answers: [],
      questions: sanitizeQuestionsForStudent(snapshot),
      assignment: {
        id: assignment._id,
        title: assignment.title,
        description: assignment.description,
        showResult: assignment.showResult,
        showExplanation: assignment.showExplanation,
      },
    },
  });
}

const answersPayloadSchema = z.object({
  answers: z.array(
    z.object({
      questionId: z.string().min(1),
      selectedOptionIds: z.array(z.string()).optional().default([]),
      statementAnswers: z.record(z.string(), z.boolean().nullable()).optional().default({}),
      shortAnswer: z.string().optional().default(''),
      flagged: z.boolean().optional().default(false),
    }),
  ),
});

export async function autosaveAttemptAnswers(req: Request, res: Response) {
  const input = answersPayloadSchema.parse(req.body);
  await connectMongo();
  const attempt = await AssignmentAttempt.findOne({
    _id: req.params.attemptId,
    studentId: req.user!.sub,
  });
  if (!attempt) return res.status(404).json({ error: 'Không tìm thấy lượt làm bài.' });
  if (attempt.status !== 'in_progress') {
    return res.status(409).json({ error: 'Bài làm đã được nộp.', status: attempt.status });
  }

  const assignment = await Assignment.findById(attempt.assignmentId).select('durationMinutes').lean();
  if (assignment && assignment.durationMinutes > 0) {
    const elapsedSec = (Date.now() - new Date(attempt.startedAt).getTime()) / 1000;
    if (elapsedSec > assignment.durationMinutes * 60 + 15) {
      const finalized = await finalizeAttempt(attempt);
      return res.status(409).json({
        error: 'Đã hết thời gian làm bài, hệ thống đã tự động nộp bài.',
        status: finalized?.status || 'graded',
        attemptId: attempt._id,
      });
    }
  }

  const now = new Date();
  attempt.answers = input.answers.map((item) => ({
    questionId: item.questionId,
    selectedOptionIds: item.selectedOptionIds,
    statementAnswers: item.statementAnswers,
    shortAnswer: item.shortAnswer,
    flagged: item.flagged,
    updatedAt: now,
  })) as any;
  await attempt.save();

  res.json({ data: { ok: true, savedAt: now.toISOString() } });
}

export async function submitAttempt(req: Request, res: Response) {
  const bodyAnswers = req.body?.answers ? answersPayloadSchema.parse(req.body).answers : undefined;
  await connectMongo();
  const attempt = await AssignmentAttempt.findOne({
    _id: req.params.attemptId,
    studentId: req.user!.sub,
  });
  if (!attempt) return res.status(404).json({ error: 'Không tìm thấy lượt làm bài.' });

  const finalized = await finalizeAttempt(attempt, bodyAnswers);
  const assignment = await Assignment.findById(attempt.assignmentId).lean();
  const reveal = assignment ? canRevealResults(assignment) : true;

  res.json({
    data: formatAttemptResponse(finalized, assignment, req.user!.role === 'teacher' || reveal),
  });
}

function formatAttemptResponse(attempt: any, assignment: any, revealDetails: boolean) {
  const base = {
    attemptId: attempt._id,
    assignmentId: attempt.assignmentId,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    durationSeconds: attempt.durationSeconds,
    assignmentTitle: assignment?.title || 'Bài tập',
    showExplanation: Boolean(assignment?.showExplanation),
  };

  if (!revealDetails) {
    return {
      ...base,
      scoreHidden: true,
      availableAt: assignment?.showResult === 'after_due' ? assignment?.dueAt : null,
    };
  }

  const questions = (attempt.questionSnapshot || []) as QuizQuestion[];
  const answerMap = new Map<string, any>((attempt.answers || []).map((a: any) => [a.questionId, a]));
  const resultMap = new Map<string, any>(
    (attempt.questionResults || []).map((r: any) => [r.questionId, r]),
  );

  const reviewQuestions = questions.map((q) => {
    const studentAns = answerMap.get(q.id);
    const grade = resultMap.get(q.id);
    return {
      id: q.id,
      order: q.order,
      type: q.type,
      content: q.content,
      options: q.options,
      statements: q.statements,
      correctAnswers: q.correctAnswers,
      acceptedAnswers: q.acceptedAnswers,
      explanation: assignment?.showExplanation ? q.explanation : '',
      topic: q.topic,
      points: q.points,
      studentAnswer: studentAns || null,
      grade: grade || null,
    };
  });

  const weakTopics = Array.from(
    new Set(
      reviewQuestions
        .filter((q) => q.topic && q.grade && q.grade.status !== 'correct')
        .map((q) => q.topic),
    ),
  );

  return {
    ...base,
    scoreHidden: false,
    score: attempt.score,
    maxScore: attempt.maxScore,
    scoreOn10: attempt.scoreOn10,
    correctCount: attempt.correctCount,
    incorrectCount: attempt.incorrectCount,
    unansweredCount: attempt.unansweredCount,
    weakTopics,
    questions: reviewQuestions,
  };
}

export async function getAttemptDetail(req: Request, res: Response) {
  await connectMongo();
  const attempt = await AssignmentAttempt.findById(req.params.attemptId).lean();
  if (!attempt) return res.status(404).json({ error: 'Không tìm thấy bài làm.' });

  const assignment = await Assignment.findById(attempt.assignmentId).lean();
  if (!assignment) return res.status(404).json({ error: 'Không tìm thấy bài tập.' });

  const isTeacher = req.user?.role === 'teacher';
  if (isTeacher) {
    if (String(assignment.createdBy) !== req.user!.sub) {
      return res.status(403).json({ error: 'Không có quyền xem bài làm này.' });
    }
    return res.json({ data: formatAttemptResponse(attempt, assignment, true) });
  }

  if (String(attempt.studentId) !== req.user!.sub) {
    return res.status(403).json({ error: 'Không có quyền xem bài làm này.' });
  }

  if (attempt.status === 'in_progress') {
    const elapsedSec = (Date.now() - new Date(attempt.startedAt).getTime()) / 1000;
    const remainingSeconds =
      assignment.durationMinutes > 0
        ? Math.max(0, Math.round(assignment.durationMinutes * 60 - elapsedSec))
        : null;
    return res.json({
      data: {
        attemptId: attempt._id,
        attemptNumber: attempt.attemptNumber,
        status: 'in_progress',
        startedAt: attempt.startedAt,
        durationMinutes: assignment.durationMinutes,
        remainingSeconds,
        answers: attempt.answers,
        questions: sanitizeQuestionsForStudent(attempt.questionSnapshot as QuizQuestion[]),
        assignment: {
          id: assignment._id,
          title: assignment.title,
          description: assignment.description,
          showResult: assignment.showResult,
          showExplanation: assignment.showExplanation,
        },
      },
    });
  }

  res.json({ data: formatAttemptResponse(attempt, assignment, canRevealResults(assignment)) });
}

export async function getAssignmentAnalytics(req: Request, res: Response) {
  await connectMongo();
  const assignment = await Assignment.findOne({ _id: req.params.id, createdBy: req.user!.sub }).lean();
  if (!assignment) return res.status(404).json({ error: 'Không tìm thấy bài tập.' });

  const enrolledIds = await Enrollment.find(activeEnrollment({ classroomId: assignment.courseId })).distinct('studentId');
  const [students, attempts] = await Promise.all([
    User.find({ _id: { $in: enrolledIds }, role: 'student' }).select('_id name email active').lean(),
    AssignmentAttempt.find({ assignmentId: assignment._id, status: 'graded' })
      .sort({ submittedAt: -1 })
      .lean(),
  ]);

  const attemptsByStudent = new Map<string, typeof attempts>();
  for (const attempt of attempts) {
    const key = String(attempt.studentId);
    const list = attemptsByStudent.get(key) || [];
    list.push(attempt);
    attemptsByStudent.set(key, list);
  }

  const studentRows = students.map((student) => {
    const list = attemptsByStudent.get(String(student._id)) || [];
    const best = list.length ? list.reduce((a, b) => (a.scoreOn10 >= b.scoreOn10 ? a : b)) : null;
    const latest = list[0] || null;
    return {
      studentId: String(student._id),
      name: student.name,
      email: student.email,
      submitted: list.length > 0,
      attemptsCount: list.length,
      bestScoreOn10: best ? best.scoreOn10 : null,
      latestScoreOn10: latest ? latest.scoreOn10 : null,
      latestAttemptId: latest ? String(latest._id) : null,
      durationSeconds: latest ? latest.durationSeconds : null,
      submittedAt: latest ? latest.submittedAt : null,
    };
  });

  const bestScores = studentRows.filter((s) => s.bestScoreOn10 !== null).map((s) => s.bestScoreOn10 as number);
  const avgScoreOn10 = bestScores.length
    ? Math.round((bestScores.reduce((a, b) => a + b, 0) / bestScores.length) * 100) / 100
    : 0;
  const highestScoreOn10 = bestScores.length ? Math.max(...bestScores) : 0;
  const lowestScoreOn10 = bestScores.length ? Math.min(...bestScores) : 0;

  const distribution = [
    { label: '0 - <4', count: bestScores.filter((s) => s < 4).length },
    { label: '4 - <6.5', count: bestScores.filter((s) => s >= 4 && s < 6.5).length },
    { label: '6.5 - <8', count: bestScores.filter((s) => s >= 6.5 && s < 8).length },
    { label: '8 - <9', count: bestScores.filter((s) => s >= 8 && s < 9).length },
    { label: '9 - 10', count: bestScores.filter((s) => s >= 9).length },
  ];

  const questions = assignment.questions as QuizQuestion[];
  const questionStats = questions.map((q) => {
    let total = 0;
    let correct = 0;
    for (const attempt of attempts) {
      const result = (attempt.questionResults || []).find((r: any) => r.questionId === q.id);
      if (result) {
        total += 1;
        if (result.isCorrect) correct += 1;
      }
    }
    return {
      questionId: q.id,
      order: q.order,
      content: q.content,
      type: q.type,
      topic: q.topic,
      totalResponses: total,
      correctResponses: correct,
      correctRate: total > 0 ? Math.round((correct / total) * 100) : 0,
    };
  });

  res.json({
    data: {
      assignmentId: assignment._id,
      title: assignment.title,
      totalStudents: students.length,
      submittedStudents: bestScores.length,
      unsubmittedStudents: Math.max(0, students.length - bestScores.length),
      totalAttempts: attempts.length,
      avgScoreOn10,
      highestScoreOn10,
      lowestScoreOn10,
      distribution,
      questionStats,
      students: studentRows,
    },
  });
}

function csvCell(value: unknown): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

export async function exportAssignmentCsv(req: Request, res: Response) {
  await connectMongo();
  const assignment = await Assignment.findOne({ _id: req.params.id, createdBy: req.user!.sub }).lean();
  if (!assignment) return res.status(404).json({ error: 'Không tìm thấy bài tập.' });

  const enrolledIds = await Enrollment.find(activeEnrollment({ classroomId: assignment.courseId })).distinct('studentId');
  const [students, attempts] = await Promise.all([
    User.find({ _id: { $in: enrolledIds }, role: 'student' }).select('_id name email').lean(),
    AssignmentAttempt.find({ assignmentId: assignment._id, status: 'graded' }).sort({ submittedAt: -1 }).lean(),
  ]);

  const header = [
    'Họ và tên',
    'Email',
    'Trạng thái',
    'Số lần làm',
    'Điểm cao nhất (thang 10)',
    'Điểm gần nhất',
    'Tổng điểm đề',
    'Số câu đúng',
    'Thời gian làm (giây)',
    'Nộp lúc',
  ];

  const rows = students.map((student) => {
    const list = attempts.filter((a) => String(a.studentId) === String(student._id));
    const latest = list[0];
    const best = list.length ? Math.max(...list.map((a) => a.scoreOn10 || 0)) : '';
    return [
      student.name,
      student.email,
      list.length ? 'Đã nộp' : 'Chưa nộp',
      list.length,
      best,
      latest ? latest.score : '',
      latest ? latest.maxScore : '',
      latest ? latest.correctCount : '',
      latest ? latest.durationSeconds : '',
      latest?.submittedAt ? new Date(latest.submittedAt).toLocaleString('vi-VN') : '',
    ]
      .map(csvCell)
      .join(',');
  });

  const csv = `\uFEFF${header.map(csvCell).join(',')}\n${rows.join('\n')}`;
  const safeName = assignment.title.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'ket-qua';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-results.csv"`);
  res.send(csv);
}

function mergeBatchQuestions(batches: Array<{ status: string; questions?: any[] }>): QuizQuestion[] {
  const seen = new Set<string>();
  const merged: QuizQuestion[] = [];
  for (const b of batches) {
    if (b.status !== 'done' || !Array.isArray(b.questions)) continue;
    for (const q of b.questions as QuizQuestion[]) {
      const sig = `${q.order}::${(q.content || '').trim().toLowerCase().slice(0, 80)}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      merged.push(q);
    }
  }
  return merged.map((q, idx) => ({ ...q, order: idx + 1 }));
}

function serializeJob(job: any) {
  return {
    jobId: String(job._id),
    lessonId: String(job.lessonId),
    title: job.title,
    description: job.description,
    subject: job.subject,
    mode: job.mode,
    status: job.status,
    stage: job.stage,
    totalBatches: job.totalBatches,
    completedBatches: job.completedBatches,
    failedBatches: job.failedBatches,
    estimatedQuestions: job.estimatedQuestions,
    processedQuestions: Array.isArray(job.questions) ? job.questions.length : 0,
    extractedImagesCount: Array.isArray(job.extractedImages) ? job.extractedImages.length : 0,
    uploadedImagesCount: Array.isArray(job.extractedImages)
      ? job.extractedImages.filter((i: any) => Boolean(i.url)).length
      : 0,
    batches: (job.batches || []).map((b: any) => ({
      index: b.index,
      startOrder: b.startOrder,
      endOrder: b.endOrder,
      pageNumbers: b.pageNumbers,
      status: b.status,
      retries: b.retries,
      error: b.error,
      durationMs: b.durationMs,
      totalTokens: b.totalTokens,
      questionCount: Array.isArray(b.questions) ? b.questions.length : 0,
    })),
    questions: job.questions || [],
    warnings: job.warnings || [],
    duplicateWarning: job.duplicateWarning || null,
    usage: job.usage || { promptTokens: 0, candidatesTokens: 0, totalTokens: 0, totalDurationMs: 0 },
    sourceFile: job.sourceFile,
    modelName: job.modelName,
  };
}

export async function createImportJob(req: Request, res: Response) {
  await connectMongo();
  const lesson = await authorizeLesson(String(req.params.lessonId), req.user);
  if (!lesson || req.user?.role !== 'teacher') {
    return res.status(404).json({ error: 'Không tìm thấy buổi học.' });
  }
  if (!env.aiQuizEnabled) {
    return res.status(503).json({ error: 'Tính năng AI Quiz đang tạm tắt.', code: 'AI_DISABLED' });
  }
  if (!env.geminiApiKey) {
    return res.status(503).json({
      error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Cô vẫn có thể tạo bài tập thủ công.',
      code: 'AI_NOT_CONFIGURED',
    });
  }
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'Vui lòng chọn file đề.' });
  if (!checkShortRateLimit(req.user.sub)) {
    return res.status(429).json({ error: 'Bạn thao tác quá nhanh, vui lòng đợi vài giây.', code: 'RATE_LIMITED' });
  }
  const usedToday = await countDailyImports(req.user.sub);
  if (usedToday >= env.aiDailyImportLimit) {
    return res.status(429).json({
      error: `Đã đạt giới hạn ${env.aiDailyImportLimit} lượt import AI hôm nay.`,
      code: 'DAILY_LIMIT_REACHED',
    });
  }

  try {
    const fileMeta = validateUploadedExamFile(file);
    const mode = req.body?.mode === 'generate_more' ? 'generate_more' : 'exact_import';
    const requestedCount = req.body?.requestedCount ? Number(req.body.requestedCount) : 10;
    const topicHint = typeof req.body?.topicHint === 'string' ? req.body.topicHint.slice(0, 200) : '';
    const warnings: string[] = [];
    const extractedImages: Array<{ page: number; url: string; publicId: string; mimeType: string; width: number; height: number }> = [];

    // Image files (JPG/PNG) still use direct multimodal path cleanly in 1 request
    if (fileMeta.ext === 'jpg' || fileMeta.ext === 'jpeg' || fileMeta.ext === 'png') {
      const direct = await importQuizWithGemini({
        file,
        mode,
        requestedCount,
        topicHint,
        teacherId: req.user.sub,
      });
      const job = await AiImportJob.create({
        teacherId: req.user.sub,
        lessonId: lesson._id,
        courseId: lesson.classId,
        title: direct.title,
        description: direct.description,
        subject: direct.subject,
        mode,
        requestedCount,
        topicHint,
        sourceFile: {
          filename: file.originalname,
          mimeType: fileMeta.mimeType,
          fileSize: file.size,
          sha256: fileMeta.sha256,
        },
        status: 'completed',
        stage: 'completed',
        totalBatches: 1,
        completedBatches: 1,
        failedBatches: 0,
        estimatedQuestions: direct.totalQuestions,
        questions: direct.questions,
        warnings: direct.warnings,
        modelName: env.geminiModel,
        usage: {
          promptTokens: direct.usage.promptTokens,
          candidatesTokens: direct.usage.candidatesTokens,
          totalTokens: direct.usage.totalTokens,
          totalDurationMs: direct.usage.processingMs,
        },
        batches: [
          {
            index: 0,
            startOrder: 1,
            endOrder: direct.totalQuestions,
            pageNumbers: [1],
            status: 'done',
            durationMs: direct.usage.processingMs,
            promptTokens: direct.usage.promptTokens,
            candidatesTokens: direct.usage.candidatesTokens,
            totalTokens: direct.usage.totalTokens,
            questions: direct.questions,
          },
        ],
      });
      await AiImportLog.create({
        teacherId: req.user.sub,
        lessonId: lesson._id,
        batchId: String(job._id),
        fileHash: fileMeta.sha256,
        filename: file.originalname,
        mimeType: fileMeta.mimeType,
        fileSize: file.size,
        mode,
        modelName: env.geminiModel,
        questionCount: direct.totalQuestions,
        status: 'success',
      });
      return res.status(201).json({ data: serializeJob(job) });
    }

    let batches: Array<{
      index: number;
      startOrder: number;
      endOrder: number;
      pageNumbers: number[];
      textChunk: string;
      isScanned: boolean;
    }> = [];
    let estimatedQuestions = 0;
    let documentTitle = file.originalname.replace(/\.[^.]+$/, '');

    if (fileMeta.ext === 'pdf') {
      const [{ pages, hasTextLayer }, rawImages] = await Promise.all([
        extractPdfPagesText(file.buffer),
        extractImagesFromPdf(file.buffer).catch(() => []),
      ]);

      for (const img of rawImages) {
        const uploaded = await uploadExtractedImageToCloudinary(img, req.user.sub).catch(() => null);
        extractedImages.push({
          page: img.page,
          url: uploaded?.url || '',
          publicId: uploaded?.publicId || '',
          mimeType: img.mimeType,
          width: img.width,
          height: img.height,
        });
      }
      if (rawImages.length > 0 && extractedImages.every((i) => !i.url)) {
        warnings.push(
          `Đã trích xuất ${rawImages.length} ảnh từ PDF nhưng chưa upload lên Cloudinary (kiểm tra cấu hình Cloudinary).`,
        );
      }

      if (!hasTextLayer) {
        // Pure scanned PDF fallback: run single multimodal import
        const direct = await importQuizWithGemini({
          file,
          mode,
          requestedCount,
          topicHint,
          teacherId: req.user.sub,
        });
        const job = await AiImportJob.create({
          teacherId: req.user.sub,
          lessonId: lesson._id,
          courseId: lesson.classId,
          title: direct.title,
          description: direct.description,
          subject: direct.subject,
          mode,
          requestedCount,
          topicHint,
          sourceFile: {
            filename: file.originalname,
            mimeType: fileMeta.mimeType,
            fileSize: file.size,
            sha256: fileMeta.sha256,
          },
          status: 'completed',
          stage: 'completed',
          totalBatches: 1,
          completedBatches: 1,
          failedBatches: 0,
          estimatedQuestions: direct.totalQuestions,
          extractedImages,
          questions: direct.questions,
          warnings: Array.from(new Set([...warnings, ...direct.warnings])),
          modelName: env.geminiModel,
          usage: {
            promptTokens: direct.usage.promptTokens,
            candidatesTokens: direct.usage.candidatesTokens,
            totalTokens: direct.usage.totalTokens,
            totalDurationMs: direct.usage.processingMs,
          },
        });
        return res.status(201).json({ data: serializeJob(job) });
      }

      const split = splitPagesIntoQuestionBatches(pages, env.aiBatchSize);
      batches = split.batches;
      estimatedQuestions = split.estimatedQuestions;
      if (split.documentTitle && split.documentTitle !== 'Bài tập Sinh học') {
        documentTitle = split.documentTitle;
      }
    } else if (fileMeta.ext === 'docx') {
      const htmlResult = await mammoth.convertToHtml({ buffer: file.buffer });
      const text = htmlResult.value
        .replace(/<\/tr>/gi, '\n')
        .replace(/<\/t[dh]>/gi, ' | ')
        .replace(/<\/p>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (!text) throw new AiImportError('Không đọc được nội dung file DOCX.', 400, 'EMPTY_DOCX');
      const split = splitPagesIntoQuestionBatches([{ pageNumber: 1, text, isScanned: false }], env.aiBatchSize);
      batches = split.batches;
      estimatedQuestions = split.estimatedQuestions;
      if (split.documentTitle) documentTitle = split.documentTitle;
    } else {
      const text = file.buffer.toString('utf8').trim();
      if (!text) throw new AiImportError('File TXT không có nội dung.', 400, 'EMPTY_TXT');
      const split = splitPagesIntoQuestionBatches([{ pageNumber: 1, text, isScanned: false }], env.aiBatchSize);
      batches = split.batches;
      estimatedQuestions = split.estimatedQuestions;
      if (split.documentTitle) documentTitle = split.documentTitle;
    }

    const duplicate = await Assignment.findOne({
      createdBy: req.user.sub,
      'sourceFile.sha256': fileMeta.sha256,
    })
      .select('title')
      .lean();

    const job = await AiImportJob.create({
      teacherId: req.user.sub,
      lessonId: lesson._id,
      courseId: lesson.classId,
      title: documentTitle,
      mode,
      requestedCount,
      topicHint,
      sourceFile: {
        filename: file.originalname,
        mimeType: fileMeta.mimeType,
        fileSize: file.size,
        sha256: fileMeta.sha256,
      },
      status: 'pending',
      stage: 'detecting_questions',
      totalBatches: batches.length,
      completedBatches: 0,
      failedBatches: 0,
      estimatedQuestions,
      extractedImages,
      batches: batches.map((b) => ({ ...b, status: 'pending', retries: 0, questions: [] })),
      questions: [],
      warnings,
      duplicateWarning: duplicate ? `File này từng được import trước đó cho bài "${duplicate.title}".` : null,
      modelName: env.geminiModel,
    });

    res.status(201).json({ data: serializeJob(job) });
  } catch (error) {
    console.error('[CREATE_IMPORT_JOB_ERROR]', error);
    const rawDetail = error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300);
    const err =
      error instanceof AiImportError
        ? error
        : new AiImportError(`Không thể khởi tạo import AI (${rawDetail || 'unknown'}).`, 500, 'AI_IMPORT_ERROR', rawDetail);
    res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.detail ? { detail: err.detail } : {}) });
  }
}

export async function processImportJobBatch(req: Request, res: Response) {
  await connectMongo();
  const job = await AiImportJob.findOne({ _id: req.params.jobId, teacherId: req.user!.sub });
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tiến trình import.' });

  const requestedIndex =
    req.body?.batchIndex !== undefined ? Number(req.body.batchIndex) : undefined;

  const targetBatch =
    requestedIndex !== undefined
      ? job.batches.find((b) => b.index === requestedIndex)
      : job.batches.find((b) => b.status === 'pending') || job.batches.find((b) => b.status === 'failed');

  if (!targetBatch) {
    return res.json({ data: serializeJob(job) });
  }

  targetBatch.status = 'processing';
  job.status = 'processing';
  job.stage = 'analyzing_answers';
  await job.save();

  try {
    const perBatchCount = Math.max(1, Math.ceil((job.requestedCount || 10) / Math.max(1, job.totalBatches)));
    const parsed = await parseTextBatchWithGemini({
      textChunk: targetBatch.textChunk,
      mode: job.mode as 'exact_import' | 'generate_more',
      requestedCount: perBatchCount,
      topicHint: job.topicHint || '',
      pageNumbers: targetBatch.pageNumbers,
      extractedImages: (job.extractedImages || [])
        .filter((img) => Boolean(img.url))
        .map((img) => ({ page: img.page, url: img.url })),
    });

    targetBatch.status = 'done';
    targetBatch.error = '';
    targetBatch.questions = parsed.questions;
    targetBatch.durationMs = parsed.usage.durationMs;
    targetBatch.promptTokens = parsed.usage.promptTokens;
    targetBatch.candidatesTokens = parsed.usage.candidatesTokens;
    targetBatch.totalTokens = parsed.usage.totalTokens;

    if (parsed.warnings.length) {
      job.warnings = Array.from(new Set([...(job.warnings || []), ...parsed.warnings]));
    }
  } catch (error) {
    const err = error instanceof AiImportError ? error : new AiImportError('Không thể xử lý batch câu hỏi.', 502);
    targetBatch.status = 'failed';
    targetBatch.retries = (targetBatch.retries || 0) + 1;
    targetBatch.error = err.message;
  }

  job.questions = mergeBatchQuestions(job.batches as any);
  job.completedBatches = job.batches.filter((b) => b.status === 'done').length;
  job.failedBatches = job.batches.filter((b) => b.status === 'failed').length;
  const pendingCount = job.batches.filter((b) => b.status === 'pending').length;

  job.usage = {
    promptTokens: job.batches.reduce((s, b) => s + (b.promptTokens || 0), 0),
    candidatesTokens: job.batches.reduce((s, b) => s + (b.candidatesTokens || 0), 0),
    totalTokens: job.batches.reduce((s, b) => s + (b.totalTokens || 0), 0),
    totalDurationMs: job.batches.reduce((s, b) => s + (b.durationMs || 0), 0),
  };

  if (pendingCount === 0 && job.failedBatches === 0) {
    job.status = 'completed';
    job.stage = 'completed';
    await AiImportLog.findOneAndUpdate(
      { teacherId: req.user!.sub, batchId: String(job._id) },
      {
        $setOnInsert: {
          teacherId: req.user!.sub,
          lessonId: job.lessonId,
          batchId: String(job._id),
          fileHash: job.sourceFile?.sha256 || '',
          filename: job.sourceFile?.filename || '',
          mimeType: job.sourceFile?.mimeType || '',
          fileSize: job.sourceFile?.fileSize || 0,
          mode: job.mode,
          modelName: job.modelName,
          questionCount: job.questions.length,
          status: 'success',
        },
      },
      { upsert: true },
    );
  } else if (pendingCount === 0 && job.failedBatches > 0) {
    job.status = job.completedBatches > 0 ? 'partial_failed' : 'failed';
    job.stage = job.completedBatches > 0 ? 'validating_data' : 'failed';
  } else {
    job.status = 'processing';
    job.stage = 'analyzing_answers';
  }

  await job.save();
  res.json({
    data: serializeJob(job),
    ...(targetBatch.status === 'failed'
      ? { batchError: { index: targetBatch.index, message: targetBatch.error } }
      : {}),
  });
}

export async function getImportJob(req: Request, res: Response) {
  await connectMongo();
  const job = await AiImportJob.findOne({ _id: req.params.jobId, teacherId: req.user!.sub }).lean();
  if (!job) return res.status(404).json({ error: 'Không tìm thấy tiến trình import.' });
  res.json({ data: serializeJob(job) });
}
