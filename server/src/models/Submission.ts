import { Schema, model } from 'mongoose';

const schema = new Schema({
  lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
  materialId: { type: Schema.Types.ObjectId, ref: 'Material', required: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  review: { type: String, enum: ['pending', 'graded', 'redo'], default: 'pending' },
  score: { type: Number, min: 0, max: 10 },
  feedback: { type: String, default: '' },
  filename: { type: String, required: true },
  submittedAt: { type: Date, required: true },
  content: { type: Buffer, required: true, select: false },
});
schema.index({ materialId: 1, studentId: 1 }, { unique: true });
schema.index({ lessonId: 1, studentId: 1 });
export const Submission = model('Submission', schema);
