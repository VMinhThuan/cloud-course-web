import { Schema, model, type InferSchemaType } from 'mongoose';
const schema = new Schema({ name: { type: String, required: true, trim: true }, email: { type: String, required: true, unique: true, lowercase: true, index: true }, passwordHash: { type: String, required: true }, role: { type: String, enum: ['teacher', 'student'], required: true }, active: { type: Boolean, default: true }, resetTokenHash: { type: String, default: null }, resetTokenExpiresAt: { type: Date, default: null } }, { timestamps: true });
export type UserDocument = InferSchemaType<typeof schema> & { _id: string };
export const User = model('User', schema);
