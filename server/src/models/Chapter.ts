import { Schema, model } from 'mongoose';

const schema = new Schema({
  classId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  order: { type: Number, default: 0 },
  isPublished: { type: Boolean, default: true, index: true },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
}, { timestamps: true });

schema.index({ classId: 1, order: 1 });
export const Chapter = model('Chapter', schema);
