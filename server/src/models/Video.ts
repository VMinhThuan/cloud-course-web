import { Schema, model } from 'mongoose';

const schema = new Schema({
  lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, index: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  originalUrl: { type: String, required: true },
  driveFileId: { type: String, required: true },
  resourceKey: { type: String, default: '' },
  order: { type: Number, default: 0 },
  status: { type: String, enum: ['visible', 'hidden'], default: 'visible', index: true },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
}, { timestamps: true });

schema.index({ lessonId: 1, order: 1 });
export const Video = model('Video', schema);
