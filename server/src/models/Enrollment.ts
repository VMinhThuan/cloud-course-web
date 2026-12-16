import { Schema, model } from 'mongoose';
const schema = new Schema({ studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, classroomId: { type: Schema.Types.ObjectId, ref: 'Classroom', required: true, index: true }, addedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }, enrolledBy: { type: Schema.Types.ObjectId, ref: 'User' }, status: { type: String, enum: ['active', 'revoked'], default: 'active', index: true }, enrolledAt: { type: Date, default: Date.now }, revokedAt: { type: Date, default: null }, active: { type: Boolean, default: true } }, { timestamps: true });
schema.index({ studentId: 1, classroomId: 1 }, { unique: true });
export const Enrollment = model('Enrollment', schema);
