import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', default: null },
    batchId: { type: String, default: '', index: true },
    fileHash: { type: String, required: true, index: true },
    filename: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    fileSize: { type: Number, default: 0 },
    mode: {
      type: String,
      enum: ['exact_import', 'generate_more'],
      default: 'exact_import',
    },
    modelName: { type: String, default: '' },
    questionCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['success', 'failed'],
      required: true,
      index: true,
    },
    errorCode: { type: String, default: '' },
  },
  { timestamps: true },
);

schema.index({ teacherId: 1, createdAt: -1 });

export const AiImportLog = model('AiImportLog', schema);
