import { z } from 'zod';
import {
  activeEnrollment,
  homeworkFilter,
  studentMaterials,
  validRecipients,
  withStudentWork,
} from '../services/homework.js';
import { Lesson } from '../models/Lesson.js';
import { Classroom } from '../models/Classroom.js';
import { Enrollment } from '../models/Enrollment.js';
import { Chapter } from '../models/Chapter.js';
import type { Request, Response, NextFunction } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { Material } from '../models/Material.js';
import { Submission } from '../models/Submission.js';
import { lessonForActor } from './mongoResourceController.js';

const formats = [
  { extension: /\.pdf$/i, mime: 'application/pdf', signature: Buffer.from('%PDF-') },
  { extension: /\.jpe?g$/i, mime: 'image/jpeg', signature: Buffer.from('ffd8ff', 'hex') },
  { extension: /\.png$/i, mime: 'image/png', signature: Buffer.from('89504e470d0a1a0a', 'hex') },
];

function detectFormat(filename: string, content: Buffer) {
  if (
    filename.length > 180 ||
    /[\\/\x00-\x1f\x7f]/.test(filename) ||
    !Buffer.isBuffer(content) ||
    content.length > 4 * 1024 * 1024
  )
    return;
  return formats.find(
    ({ extension, signature }) =>
      extension.test(filename) &&
      content.length > signature.length &&
      content.subarray(0, signature.length).equals(signature),
  );
}

const assignmentInput = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().max(3000),
  dueAt: z.string().datetime().nullable(),
  allowLate: z.boolean(),
  assignedTo: z.array(z.string().regex(/^[a-f0-9]{24}$/)),
});

export async function uploadAssignment(req: Request, res: Response, next: NextFunction) {
  try {
    if (!Buffer.isBuffer(req.body) || !isObjectIdOrHexString(req.params.lessonId)) return res.sendStatus(400);
    const form = await new globalThis.Response(new Uint8Array(req.body), {
      headers: { 'Content-Type': req.get('Content-Type') || '' },
    })
      .formData()
      .catch(() => null);
    const file = form?.get('file');
    const fields = form?.get('assignment');
    if (!file || typeof file === 'string' || typeof fields !== 'string') return res.sendStatus(400);
    let json;
    try {
      json = JSON.parse(fields);
    } catch {
      return res.sendStatus(400);
    }
    const input = assignmentInput.safeParse(json);
    const attachment = Buffer.from(await file.arrayBuffer());
    const format = detectFormat(file.name, attachment);
    if (!format || !input.success)
      return res.status(400).json({ error: 'Kiểm tra đề bài và tệp PDF, JPG hoặc PNG tối đa 4 MB.' });
    const lesson = await lessonForActor(String(req.params.lessonId), req.user);
    if (!lesson) return res.sendStatus(404);
    if (!(await validRecipients(lesson.classId, input.data.assignedTo))) return res.sendStatus(400);
    const material = new Material({
      ...input.data,
      lessonId: lesson._id,
      ownerId: req.user!.sub,
      category: 'homework',
      type: 'homework',
      storageProvider: 'private',
      attachment,
      mimeType: format.mime,
      fileSize: attachment.length,
      originalFilename: file.name,
    });
    material.url = `/api/materials/${material._id}/file`;
    await material.save();
    res.status(201).json({ data: { _id: material._id } });
  } catch (error) {
    next(error);
  }
}

async function getHomework(req: Request) {
  if (!isObjectIdOrHexString(req.params.id)) return null;
  const material = await Material.findOne({
    _id: req.params.id,
    $and: [homeworkFilter],
    ...(req.user!.role === 'student' ? studentMaterials(req.user!.sub) : { ownerId: req.user!.sub }),
  }).lean();
  if (!material || !(await lessonForActor(String(material.lessonId), req.user))) return null;
  return material;
}

export async function submitHomework(req: Request, res: Response, next: NextFunction) {
  try {
    const filename = req.query.filename;
    const content = req.body;
    if (typeof filename !== 'string' || !detectFormat(filename, content)) {
      return res.status(400).json({ error: 'Tệp không hợp lệ. Hãy chọn PDF, JPG hoặc PNG tối đa 4 MB.' });
    }
    const homework = await getHomework(req);
    if (!homework) return res.sendStatus(404);
    const studentId = req.user!.sub;
    const key = { materialId: homework._id, studentId };
    const current = await Submission.findOne(key).select('review submittedAt').lean();
    if (current?.review === 'graded')
      return res.status(409).json({ error: 'Bài đã chấm. Cô cần mở lại trước khi nộp bản mới.' });
    const submittedAt = new Date();
    if (homework.dueAt && homework.dueAt < submittedAt && !homework.allowLate && current?.review !== 'redo')
      return res.status(403).json({ error: 'Bài tập đã đóng nhận bài.' });
    const saved = await Submission.findOneAndUpdate(
      {
        ...key,
        ...(current
          ? { submittedAt: current.submittedAt, review: { $ne: 'graded' } }
          : { submittedAt: { $exists: false } }),
      },
      {
        $set: { lessonId: homework.lessonId, filename, content, submittedAt, review: 'pending', feedback: '' },
        $unset: { score: 1 },
      },
      { upsert: !current, new: true, runValidators: true },
    )
      .select('filename submittedAt review')
      .lean();
    if (!saved) return res.sendStatus(409);
    if (homework.reminded?.includes(studentId))
      await Material.updateOne({ _id: homework._id }, { $pull: { reminded: studentId } });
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

export async function myHomework(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = req.user!.sub;
    const ids = await Enrollment.distinct('classroomId', activeEnrollment({ studentId }));
    const courses = await Classroom.find({ _id: { $in: ids }, archived: false })
      .select('name')
      .lean();
    const classIds = courses.map((course) => course._id);
    const chapters = await Chapter.find({ classId: { $in: classIds }, isPublished: true })
      .select('_id')
      .lean();
    const lessons = await Lesson.find({
      classId: { $in: classIds },
      status: 'published',
      hidden: false,
      $or: [{ chapterId: null }, { chapterId: { $in: chapters.map((item) => item._id) } }],
    })
      .select('title classId session')
      .lean();
    const materials = await Material.find({
      lessonId: { $in: lessons.map((item) => item._id) },
      ...studentMaterials(studentId),
      $and: [homeworkFilter],
    })
      .sort({ createdAt: -1 })
      .lean();
    res
      .set('Cache-Control', 'private, no-store')
      .json({ data: { courses, lessons, items: await withStudentWork(materials, studentId) } });
  } catch (error) {
    next(error);
  }
}

const reviewInput = z.object({
  submittedAt: z.string().datetime(),
  review: z.enum(['graded', 'redo']),
  score: z.number().min(0).max(10).optional(),
  feedback: z.string().trim().max(3000).default(''),
});
export async function reviewWork(req: Request, res: Response, next: NextFunction) {
  try {
    const input = reviewInput.safeParse(req.body);
    if (!input.success || (input.data.review === 'graded' && input.data.score === undefined))
      return res.sendStatus(400);
    const homework = await getHomework(req);
    if (!homework || !isObjectIdOrHexString(req.params.submissionId)) return res.sendStatus(404);
    const { submittedAt, review, feedback, score } = input.data;
    const saved = await Submission.findOneAndUpdate(
      {
        _id: req.params.submissionId,
        materialId: homework._id,
        submittedAt: new Date(submittedAt),
        ...(homework.assignedTo?.length ? { studentId: { $in: homework.assignedTo } } : {}),
      },
      {
        $set: { review, feedback, ...(review === 'graded' ? { score } : {}) },
        ...(review === 'redo' ? { $unset: { score: 1 } } : {}),
      },
      { new: true, runValidators: true },
    )
      .select('review score feedback submittedAt')
      .lean();
    if (!saved) return res.status(409).json({ error: 'Bài làm đã thay đổi. Hãy tải lại và kiểm tra bản mới.' });
    res.json({ data: saved });
  } catch (error) {
    next(error);
  }
}

export async function remindStudents(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = z
      .array(z.string().regex(/^[a-f0-9]{24}$/))
      .nonempty()
      .safeParse(req.body.studentIds);
    const homework = await getHomework(req);
    if (!homework || homework.status !== 'visible' || homework.isPublished === false) return res.sendStatus(404);
    const lesson = await Lesson.findById(homework.lessonId).lean();
    if (!parsed.success || !lesson || !(await validRecipients(lesson.classId, parsed.data)))
      return res.sendStatus(400);
    const submitted = await Submission.find({ materialId: homework._id, review: { $ne: 'redo' } })
      .select('studentId')
      .lean();
    const done = new Set(submitted.map((row) => String(row.studentId)));
    const recipients = parsed.data.filter(
      (id) => (!homework.assignedTo?.length || homework.assignedTo.includes(id)) && !done.has(id),
    );
    if (!recipients.length) return res.sendStatus(409);
    await Material.updateOne({ _id: homework._id }, { $addToSet: { reminded: { $each: recipients } } });
    res.json({ count: recipients.length });
  } catch (error) {
    next(error);
  }
}
