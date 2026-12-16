import type { Request, Response, NextFunction } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { Material } from '../models/Material.js';
import { Submission } from '../models/Submission.js';
import { lessonForActor } from './mongoResourceController.js';

const formats = [
  { extension: /\.pdf$/i, signature: Buffer.from('%PDF-') },
  { extension: /\.jpe?g$/i, signature: Buffer.from('ffd8ff', 'hex') },
  { extension: /\.png$/i, signature: Buffer.from('89504e470d0a1a0a', 'hex') },
];

async function getHomework(req: Request) {
  if (!isObjectIdOrHexString(req.params.id)) return null;
  const material = await Material.findOne({
    _id: req.params.id,
    $or: [{ type: 'homework' }, { category: 'homework' }],
    ...(req.user!.role === 'student'
      ? { status: 'visible', isPublished: { $ne: false } }
      : { ownerId: req.user!.sub }),
  }).lean();
  if (!material || !(await lessonForActor(String(material.lessonId), req.user))) return null;
  return material;
}

export async function submitHomework(req: Request, res: Response, next: NextFunction) {
  try {
    const filename = req.query.filename;
    const content = req.body;
    if (
      typeof filename !== 'string' ||
      filename.length > 180 ||
      /[\\/\x00-\x1f\x7f]/.test(filename) ||
      !Buffer.isBuffer(content) ||
      content.length > 4 * 1024 * 1024 ||
      !formats.some(
        ({ extension, signature }) =>
          extension.test(filename) &&
          content.length > signature.length &&
          content.subarray(0, signature.length).equals(signature),
      )
    ) {
      return res.status(400).json({ error: 'Tệp không hợp lệ. Hãy chọn PDF, JPG hoặc PNG tối đa 4 MB.' });
    }
    const homework = await getHomework(req);
    if (!homework) return res.sendStatus(404);
    const saved = await Submission.findOneAndUpdate(
      { materialId: homework._id, studentId: req.user!.sub },
      { $set: { lessonId: homework.lessonId, filename, content, submittedAt: new Date() } },
      { upsert: true, new: true, runValidators: true },
    )
      .select('filename submittedAt')
      .lean();
    res.json({ data: saved });
  } catch (error) {
    next(error);
  }
}

export async function listSubmissions(req: Request, res: Response, next: NextFunction) {
  try {
    const homework = await getHomework(req);
    if (!homework) return res.sendStatus(404);
    const data = await Submission.find({ materialId: homework._id })
      .select('filename submittedAt studentId')
      .populate('studentId', 'name email')
      .sort({ submittedAt: -1 })
      .lean();
    res.set('Cache-Control', 'private, no-store').json({ data });
  } catch (error) {
    next(error);
  }
}

export async function downloadSubmission(req: Request, res: Response, next: NextFunction) {
  try {
    const homework = await getHomework(req);
    if (!homework || !isObjectIdOrHexString(req.params.submissionId)) return res.sendStatus(404);
    const file = await Submission.findOne({
      _id: req.params.submissionId,
      materialId: homework._id,
      ...(req.user!.role === 'student' ? { studentId: req.user!.sub } : {}),
    }).select('+content');
    if (!file) return res.sendStatus(404);
    res
      .set('Cache-Control', 'private, no-store')
      .attachment(file.filename)
      .type('application/octet-stream')
      .send(file.content);
  } catch (error) {
    next(error);
  }
}
