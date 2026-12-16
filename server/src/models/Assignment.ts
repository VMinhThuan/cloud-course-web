import { Schema, model } from 'mongoose';

const optionSchema = new Schema(
  {
    id: { type: String, required: true },
    label: { type: String, default: '' },
    text: { type: String, required: true },
  },
  { _id: false },
);

const statementSchema = new Schema(
  {
    id: { type: String, required: true },
    label: { type: String, default: '' },
    text: { type: String, required: true },
    correct: { type: Boolean, default: null },
  },
  { _id: false },
);

const questionSchema = new Schema(
  {
    id: { type: String, required: true },
    order: { type: Number, required: true },
    type: {
      type: String,
      enum: ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'TRUE_FALSE_GROUP', 'SHORT_ANSWER'],
      required: true,
    },
    content: { type: String, required: true },
    options: { type: [optionSchema], default: [] },
    statements: { type: [statementSchema], default: [] },
    correctAnswers: { type: [String], default: [] },
    acceptedAnswers: { type: [String], default: [] },
    explanation: { type: String, default: '' },
    points: { type: Number, default: 1, min: 0 },
    topic: { type: String, default: '' },
    imageUrls: { type: [String], default: [] },
    sourcePage: { type: Number, default: null },
    answerSource: {
      type: String,
      enum: ['document', 'ai', 'teacher', 'unknown'],
      default: 'unknown',
    },
    confidence: {
      type: String,
      enum: ['high', 'medium', 'low'],
      default: 'medium',
    },
    needsReview: { type: Boolean, default: false },
    reviewReason: { type: String, default: '' },
  },
  { _id: false },
);

const schema = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    subject: { type: String, default: 'Sinh học' },
    questions: { type: [questionSchema], default: [] },
    durationMinutes: { type: Number, default: 30, min: 0 },
    maxAttempts: { type: Number, default: 1, min: 0 },
    startAt: { type: Date, default: null },
    dueAt: { type: Date, default: null },
    shuffleQuestions: { type: Boolean, default: false },
    shuffleOptions: { type: Boolean, default: false },
    showResult: {
      type: String,
      enum: ['immediately', 'after_due', 'never'],
      default: 'immediately',
    },
    showExplanation: { type: Boolean, default: true },
    gradingPolicy: {
      trueFalseGroupMode: {
        type: String,
        enum: ['proportional', 'all_or_nothing', 'vietnam_2025'],
        default: 'vietnam_2025',
      },
      shortAnswerCaseSensitive: { type: Boolean, default: false },
      shortAnswerTrimSpaces: { type: Boolean, default: true },
    },
    teacherConfirmed: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['draft', 'published', 'closed'],
      default: 'draft',
      index: true,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sourceFile: {
      filename: { type: String, default: '' },
      mimeType: { type: String, default: '' },
      fileSize: { type: Number, default: 0 },
      sha256: { type: String, default: '' },
      storageProvider: { type: String, default: '' },
      cloudinaryPublicId: { type: String, default: '' },
      importMode: { type: String, default: 'manual' },
      warnings: { type: [String], default: [] },
    },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

schema.index({ lessonId: 1, status: 1, createdAt: -1 });
schema.index({ courseId: 1, status: 1 });
schema.index({ createdBy: 1, 'sourceFile.sha256': 1 });

export const Assignment = model('Assignment', schema);
