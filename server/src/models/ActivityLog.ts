import { Schema, model } from 'mongoose';
const schema = new Schema({ actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true }, action: { type: String, required: true, index: true }, resourceType: { type: String, required: true }, resourceId: { type: Schema.Types.ObjectId }, metadata: { type: Schema.Types.Mixed, default: {} } }, { timestamps: true });
schema.index({ createdAt: -1 });
export const ActivityLog = model('ActivityLog', schema);
