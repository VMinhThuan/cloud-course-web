import { Schema, model } from 'mongoose';

const schema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  videoId: { type: Schema.Types.ObjectId, ref: 'Video', required: true, index: true },
  lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, index: true },
  classroomId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
  firstOpenedAt: { type: Date, default: Date.now },
  lastOpenedAt: { type: Date, default: Date.now },
}, { timestamps: true });

schema.index({ studentId: 1, videoId: 1 }, { unique: true });
export const VideoHistory = model('VideoHistory', schema);
