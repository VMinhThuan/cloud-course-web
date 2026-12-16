import { Schema, model } from 'mongoose';
const schema = new Schema({ name: { type: String, required: true, trim: true }, schedule: { type: String, default: '' }, color: { type: String, enum: ['lavender', 'mint', 'peach'], default: 'lavender' }, archived: { type: Boolean, default: false }, ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true } }, { timestamps: true });
export const Classroom = model('Classroom', schema);
