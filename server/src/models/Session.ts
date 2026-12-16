import { Schema, model } from 'mongoose';
const schema = new Schema({ userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, refreshTokenHash: { type: String, required: true, unique: true }, expiresAt: { type: Date, required: true }, revokedAt: { type: Date, default: null } }, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Session = model('Session', schema);
