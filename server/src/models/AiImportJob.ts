import { Schema, model } from 'mongoose';

const batchSchema = new Schema(
  {
    index: { type: Number, required: true },
    startOrder: { type: Number, default: 1 },
    endOrder: { type: Number, default: 10 },
    pageNumbers: { type: [Number], default: [] },
    textChunk: { type: String, default: '' },
    isScanned: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['pending', 'processing', 'done', 'failed'],
      default: 'pending',
    },
    retries: { type: Number, default: 0 },
    error: { type: String, default: '' },
    durationMs: { type: Number, default: 0 },
    promptTokens: { type: Number, default: 0 },
    candidatesTokens: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    questions: { type: [Schema.Types.Mixed], default: [] },
  },
  { _id: false },
);

const extractedImageSchema = new Schema(
  {
    page: { type: Number, required: true },
    url: { type: String, default: '' },
    publicId: { type: String, default: '' },
    mimeType: { type: String, default: 'image/jpeg' },
    width: { type: Number, default: 0 },
    height: { type: Number, default: 0 },
  },
  { _id: false },
);

const schema = new Schema(
  {
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, index: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true },
    title: { type: String, default: 'Bài tập Sinh học' },
    description: { type: String, default: '' },
    subject: { type: String, default: 'Sinh học' },
    mode: { type: String, enum: ['exact_import', 'generate_more'], default: 'exact_import' },
    requestedCount: { type: Number, default: 10 },
    topicHint: { type: String, default: '' },
    sourceFile: {
      filename: { type: String, default: '' },
      mimeType: { type: String, default: '' },
      fileSize: { type: Number, default: 0 },
      sha256: { type: String, default: '' },
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'partial_failed', 'failed'],
      default: 'pending',
      index: true,
    },
    stage: {
      type: String,
      enum: ['reading_document', 'detecting_questions', 'analyzing_answers', 'validating_data', 'completed', 'failed'],
      default: 'reading_document',
    },
    totalBatches: { type: Number, default: 0 },
    completedBatches: { type: Number, default: 0 },
    failedBatches: { type: Number, default: 0 },
    estimatedQuestions: { type: Number, default: 0 },
    extractedImages: { type: [extractedImageSchema], default: [] },
    batches: { type: [batchSchema], default: [] },
    questions: { type: [Schema.Types.Mixed], default: [] },
    warnings: { type: [String], default: [] },
    duplicateWarning: { type: String, default: null },
    modelName: { type: String, default: '' },
    usage: {
      promptTokens: { type: Number, default: 0 },
      candidatesTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
      totalDurationMs: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

schema.index({ teacherId: 1, lessonId: 1, createdAt: -1 });

export const AiImportJob = model('AiImportJob', schema);
