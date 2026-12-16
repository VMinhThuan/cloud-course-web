import { Schema, model } from 'mongoose';

const schema = new Schema({
  lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, index: true },
  assignedTo: { type: [String], default: [] },
  reminded: { type: [String], default: [] },
  dueAt: { type: Date, default: null },
  allowLate: { type: Boolean, default: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  url: { type: String, required: true },
  category: { type: String, enum: ['handwritten', 'printed', 'homework', 'answer', 'reference'], default: 'handwritten', index: true },
  type: { type: String, enum: ['lesson', 'homework', 'answer', 'reference'], default: 'lesson', index: true },
  storageProvider: { type: String, enum: ['cloudinary', 'google_drive', 'private'], default: 'google_drive', index: true },
  attachment: { type: Buffer, select: false },
  cloudinaryPublicId: { type: String, default: '' },
  resourceType: { type: String, default: 'raw' },
  pageCount: { type: Number, default: 0 },
  driveFileId: { type: String, default: '' },
  externalUrl: { type: String, default: '' },
  originalFilename: { type: String, default: '' },
  fileSize: { type: Number, default: null },
  mimeType: { type: String, default: '' },
  order: { type: Number, default: 0 },
  status: { type: String, enum: ['visible', 'hidden'], default: 'visible', index: true },
  isPublished: { type: Boolean, default: true },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
}, { timestamps: true });

schema.index({ lessonId: 1, order: 1 });
export const Material = model('Material', schema);
