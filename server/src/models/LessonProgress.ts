import { Schema, model } from 'mongoose';

const schema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  classroomId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true },
  lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true, index: true },
  isCompleted: { type: Boolean, default: false },
  completedAt: { type: Date, default: null },
  lastOpenedAt: { type: Date, default: Date.now },
}, { timestamps: true });

schema.index({ studentId: 1, lessonId: 1 }, { unique: true });
export const LessonProgress = model('LessonProgress', schema);
