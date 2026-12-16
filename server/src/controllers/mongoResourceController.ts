import { publishedLesson, studentMaterials, validRecipients, withStudentWork } from '../services/homework.js';
import { Submission } from '../models/Submission.js';
import type { Request, Response } from 'express';
import { connectMongo } from '../config/mongo.js';
import { Classroom } from '../models/Classroom.js';
import { Lesson } from '../models/Lesson.js';
import { Enrollment } from '../models/Enrollment.js';
import { User } from '../models/User.js';
import { Video } from '../models/Video.js';
import { Material } from '../models/Material.js';
import { VideoHistory } from '../models/VideoHistory.js';
import { logActivity } from '../services/activity.js';
import { z } from 'zod';
const classInput = z.object({ name: z.string().min(2), schedule: z.string().optional(), color: z.enum(['lavender', 'mint', 'peach']).optional() });
const lessonInput = z.object({ classId: z.string().min(1), title: z.string().min(2), session: z.string().min(1), date: z.string().min(1), description: z.string().default(''), driveUrl: z.string().url().optional().or(z.literal('')), fileId: z.string().default(''), resourceKey: z.string().default(''), chapterId: z.string().nullable().optional(), order: z.number().int().min(0).optional(), status: z.enum(['draft', 'published']).default('draft'), hidden: z.boolean().optional() });
const studentInput = z.object({ name: z.string().min(2), email: z.string().email(), password: z.string().min(8), classIds: z.array(z.string()).default([]) });
const idParam = z.object({ id: z.string().min(1) });
const activeEnrollment = (extra: Record<string, unknown> = {}) => ({ $and: [extra, { $or: [{ status: 'active' }, { status: { $exists: false }, active: true }] }] });
export async function listClasses(req: Request, res: Response) {
  await connectMongo();
  const filter = req.user?.role === 'student'
    ? { _id: { $in: await Enrollment.find(activeEnrollment({ studentId: req.user.sub })).distinct('classroomId') }, archived: false }
    : { ownerId: req.user?.sub, archived: false };
  const classes = await Classroom.find(filter).sort({ createdAt: -1 }).lean();
  const classIds = classes.map((item) => item._id);
  const counts = classIds.length
    ? await Enrollment.aggregate([
        { $match: activeEnrollment({ classroomId: { $in: classIds } }) },
        { $group: { _id: '$classroomId', count: { $sum: 1 } } },
      ])
    : [];
  const countMap = new Map(counts.map((entry) => [String(entry._id), entry.count as number]));
  const data = classes.map((item) => ({ ...item, students: countMap.get(String(item._id)) || 0 }));
  res.json({ data });
}
export async function createClass(req: Request, res: Response) { const input = classInput.parse(req.body); await connectMongo(); const item = await Classroom.create({ ...input, ownerId: req.user?.sub }); await logActivity(req.user!.sub, 'class.created', 'classroom', String(item._id)); res.status(201).json({ data: item }); }
export async function updateClass(req: Request, res: Response) { const input = classInput.partial().parse(req.body); const { id } = idParam.parse(req.params); await connectMongo(); const item = await Classroom.findOneAndUpdate({ _id: id, ownerId: req.user?.sub }, input, { new: true, runValidators: true }); if (!item) return res.status(404).json({ error: 'Class not found' }); await logActivity(req.user!.sub, 'class.updated', 'classroom', id); res.json({ data: item }); }
export async function archiveClass(req: Request, res: Response) { const { id } = idParam.parse(req.params); await connectMongo(); const item = await Classroom.findOneAndUpdate({ _id: id, ownerId: req.user?.sub }, { archived: true }, { new: true }); if (!item) return res.status(404).json({ error: 'Class not found' }); await logActivity(req.user!.sub, 'class.archived', 'classroom', id); res.json({ data: item }); }
export async function listStudents(req: Request, res: Response) { await connectMongo(); const page = Math.max(1, Number(req.query.page) || 1); const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20)); const search = String(req.query.search || '').trim(); const filter = { role: 'student', ...(search ? { $or: [{ name: new RegExp(search, 'i') }, { email: new RegExp(search, 'i') }] } : {}) }; const [rows, total] = await Promise.all([User.find(filter).select('_id name email role active createdAt').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), User.countDocuments(filter)]); const ids = rows.map((item) => item._id); const enrollments = await Enrollment.find(activeEnrollment({ studentId: { $in: ids } })).select('studentId classroomId status enrolledAt').lean(); const data = rows.map((item) => ({ ...item, classIds: enrollments.filter((entry) => String(entry.studentId) === String(item._id)).map((entry) => String(entry.classroomId)) })); res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }); }
export async function createStudent(req: Request, res: Response) {
  const input = studentInput.parse(req.body);
  await connectMongo();
  const exists = await User.exists({ email: input.email.toLowerCase() });
  if (exists) return res.status(409).json({ error: 'Email đã được sử dụng' });
  const bcrypt = (await import('bcryptjs')).default;
  const student = await User.create({ name: input.name, email: input.email.toLowerCase(), passwordHash: await bcrypt.hash(input.password, 12), role: 'student' });
  const ownedClassIds = input.classIds.length
    ? (await Classroom.find({ _id: { $in: input.classIds }, ownerId: req.user?.sub, archived: false }).select('_id').lean()).map((c) => String(c._id))
    : [];
  for (const classroomId of ownedClassIds) {
    await Enrollment.updateOne(
      { studentId: student._id, classroomId },
      { $setOnInsert: { studentId: student._id, classroomId, addedBy: req.user!.sub, enrolledBy: req.user!.sub, enrolledAt: new Date(), status: 'active', active: true } },
      { upsert: true },
    );
  }
  await logActivity(req.user!.sub, 'student.created', 'user', String(student._id));
  res.status(201).json({ data: { id: student._id, name: student.name, email: student.email, role: student.role, classIds: ownedClassIds } });
}
export async function toggleStudent(req: Request, res: Response) { const { id } = idParam.parse(req.params); await connectMongo(); const student = await User.findOne({ _id: id, role: 'student' }); if (!student) return res.status(404).json({ error: 'Student not found' }); student.active = !student.active; await student.save(); await logActivity(req.user!.sub, student.active ? 'student.unlocked' : 'student.locked', 'user', id); res.json({ data: { id: student._id, active: student.active } }); }
export async function enrollStudent(req: Request, res: Response) { const { id } = idParam.parse(req.params); const { classroomId } = z.object({ classroomId: z.string().min(1) }).parse(req.body); await connectMongo(); const classroom = await Classroom.findOne({ _id: classroomId, ownerId: req.user?.sub, archived: false }); if (!classroom) return res.status(404).json({ error: 'Class not found' }); const student = await User.findOne({ _id: id, role: 'student' }); if (!student) return res.status(404).json({ error: 'Student not found' }); const enrollment = await Enrollment.findOneAndUpdate({ studentId: id, classroomId }, { $set: { active: true, status: 'active', enrolledBy: req.user!.sub, enrolledAt: new Date(), revokedAt: null }, $setOnInsert: { addedBy: req.user!.sub } }, { upsert: true, new: true, runValidators: true }); await logActivity(req.user!.sub, 'student.enrolled', 'enrollment', String(enrollment._id), { classroomId }); res.status(201).json({ data: enrollment }); }
export async function removeEnrollment(req: Request, res: Response) { const { id } = idParam.parse(req.params); const { classroomId } = z.object({ classroomId: z.string().min(1) }).parse(req.body); await connectMongo(); const classroom = await Classroom.exists({ _id: classroomId, ownerId: req.user?.sub }); if (!classroom) return res.status(404).json({ error: 'Class not found' }); const enrollment = await Enrollment.findOneAndUpdate({ studentId: id, classroomId }, { active: false, status: 'revoked', revokedAt: new Date() }, { new: true }); if (!enrollment) return res.status(404).json({ error: 'Enrollment not found' }); await logActivity(req.user!.sub, 'student.removed', 'enrollment', String(enrollment._id), { classroomId }); res.json({ data: enrollment }); }
export async function listLessons(req: Request, res: Response) { await connectMongo(); const page = Math.max(1, Number(req.query.page) || 1); const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20)); const search = String(req.query.search || '').trim(); let filter: Record<string, unknown> = req.user?.role === 'student' ? { status: 'published', hidden: false, classId: { $in: (await Enrollment.find(activeEnrollment({ studentId: req.user.sub })).distinct('classroomId')) } } : { ownerId: req.user?.sub }; if (search) filter = { ...filter, title: new RegExp(search, 'i') }; const [data, total] = await Promise.all([Lesson.find(filter).sort({ date: -1 }).skip((page - 1) * limit).limit(limit).lean(), Lesson.countDocuments(filter)]); res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }); }
export async function createLesson(req: Request, res: Response) { const input = lessonInput.parse(req.body); await connectMongo(); const classroom = await Classroom.findOne({ _id: input.classId, ownerId: req.user?.sub, archived: false }); if (!classroom) return res.status(404).json({ error: 'Class not found' }); const item = await Lesson.create({ ...input, ownerId: req.user?.sub }); await logActivity(req.user!.sub, 'lesson.created', 'lesson', String(item._id)); res.status(201).json({ data: item }); }
export async function updateLesson(req: Request, res: Response) { const input = lessonInput.partial().parse(req.body); const { id } = idParam.parse(req.params); await connectMongo(); const item = await Lesson.findOneAndUpdate({ _id: id, ownerId: req.user?.sub }, input, { new: true, runValidators: true }); if (!item) return res.status(404).json({ error: 'Lesson not found' }); await logActivity(req.user!.sub, 'lesson.updated', 'lesson', id); res.json({ data: item }); }
export async function deleteLesson(req: Request, res: Response) { const { id } = idParam.parse(req.params); await connectMongo(); const item = await Lesson.findOneAndDelete({ _id: id, ownerId: req.user?.sub }); if (!item) return res.status(404).json({ error: 'Lesson not found' }); await Submission.deleteMany({ lessonId: item._id }); await logActivity(req.user!.sub, 'lesson.deleted', 'lesson', id); res.status(204).send(); }
export async function toggleLesson(req: Request, res: Response) { const { id } = idParam.parse(req.params); await connectMongo(); const item = await Lesson.findOne({ _id: id, ownerId: req.user?.sub }); if (!item) return res.status(404).json({ error: 'Lesson not found' }); item.hidden = !item.hidden; await item.save(); await logActivity(req.user!.sub, item.hidden ? 'lesson.hidden' : 'lesson.unhidden', 'lesson', id); res.json({ data: item }); }
export async function dashboard(req: Request, res: Response) { await connectMongo(); if (req.user?.role === 'student') { const classes = await Enrollment.countDocuments(activeEnrollment({ studentId: req.user.sub })); const lessons = await listLessonsForStudent(req.user.sub); return res.json({ data: { classes, lessons: lessons.length } }); } const [classes, students, lessons, published] = await Promise.all([Classroom.countDocuments({ ownerId: req.user?.sub, archived: false }), User.countDocuments({ role: 'student', active: true }), Lesson.countDocuments({ ownerId: req.user?.sub }), Lesson.countDocuments({ ownerId: req.user?.sub, status: 'published', hidden: false })]); res.json({ data: { classes, students, lessons, published } }); }
async function listLessonsForStudent(studentId: string) { return Lesson.find({ classId: { $in: await Enrollment.find(activeEnrollment({ studentId })).distinct('classroomId') }, status: 'published', hidden: false }).lean(); }

const videoInput = z.object({ title: z.string().min(2), description: z.string().optional().default(''), originalUrl: z.string().url(), driveFileId: z.string().min(3), resourceKey: z.string().optional().default(''), order: z.number().int().min(0).optional().default(0), status: z.enum(['visible', 'hidden']).optional().default('visible') });
const optionalUrl = z.union([z.string().url(), z.literal('')]).optional().default('');
const materialInputBase = z.object({
  assignedTo: z.array(z.string().regex(/^[a-f0-9]{24}$/)).optional(),
  dueAt: z.string().datetime().nullable().optional(), allowLate: z.boolean().optional(),
 title: z.string().min(2), description: z.string().optional().default(''), url: optionalUrl, externalUrl: optionalUrl, category: z.enum(['handwritten', 'printed', 'homework', 'answer', 'reference']).optional().default('handwritten'), type: z.enum(['lesson', 'homework', 'answer', 'reference']).default('lesson'), storageProvider: z.enum(['cloudinary', 'google_drive']).optional().default('google_drive'), cloudinaryPublicId: z.string().optional().default(''), driveFileId: z.string().optional().default(''), resourceType: z.string().optional().default('raw'), pageCount: z.number().int().nonnegative().optional().default(0), originalFilename: z.string().optional().default(''), fileSize: z.number().nonnegative().nullable().optional().default(null), mimeType: z.string().optional().default(''), order: z.number().int().min(0).optional().default(0), status: z.enum(['visible', 'hidden']).optional().default('visible'), isPublished: z.boolean().optional().default(true) });
const materialInput = materialInputBase.superRefine((value, context) => { if (value.storageProvider === 'cloudinary' && !value.cloudinaryPublicId && !value.externalUrl && !value.url) context.addIssue({ code: z.ZodIssueCode.custom, message: 'Cloudinary material requires a file URL or public ID', path: ['cloudinaryPublicId'] }); if (value.storageProvider === 'google_drive' && !value.externalUrl && !value.url) context.addIssue({ code: z.ZodIssueCode.custom, message: 'Google Drive material requires a URL', path: ['url'] }); });

export async function lessonForActor(lessonId: string, actor: Request['user']) {
  const lesson = await Lesson.findById(lessonId).lean();
  if (!lesson) return null;
  if (actor?.role === 'teacher') return String(lesson.ownerId) === actor.sub ? lesson : null;
  const enrolled = await Enrollment.exists(activeEnrollment({ studentId: actor?.sub, classroomId: lesson.classId }));
  return enrolled && await publishedLesson(lesson) ? lesson : null;
}

export async function listVideos(req: Request, res: Response) { await connectMongo(); const lesson = await lessonForActor(String(req.params.lessonId), req.user); if (!lesson) return res.status(404).json({ error: 'Lesson not found' }); const filter: Record<string, unknown> = { lessonId: lesson._id }; if (req.user?.role === 'student') filter.status = 'visible'; const data = await Video.find(filter).sort({ order: 1, createdAt: 1 }).lean(); res.json({ data }); }
export async function createVideo(req: Request, res: Response) { const input = videoInput.parse(req.body); await connectMongo(); const lesson = await lessonForActor(String(req.params.lessonId), req.user); if (!lesson || req.user?.role !== 'teacher') return res.status(404).json({ error: 'Lesson not found' }); const data = await Video.create({ ...input, lessonId: lesson._id, ownerId: req.user.sub }); await logActivity(req.user.sub, 'video.created', 'video', String(data._id), { lessonId: String(lesson._id) }); res.status(201).json({ data }); }
export async function updateVideo(req: Request, res: Response) { const input = videoInput.partial().parse(req.body); await connectMongo(); const data = await Video.findOneAndUpdate({ _id: req.params.id, ownerId: req.user?.sub }, input, { new: true, runValidators: true }).lean(); if (!data) return res.status(404).json({ error: 'Video not found' }); res.json({ data }); }
export async function deleteVideo(req: Request, res: Response) { await connectMongo(); const data = await Video.findOneAndDelete({ _id: req.params.id, ownerId: req.user?.sub }); if (!data) return res.status(404).json({ error: 'Video not found' }); await VideoHistory.deleteMany({ videoId: data._id }); res.status(204).send(); }
export async function listMaterials(req: Request, res: Response) {
  await connectMongo();
  const lesson = await lessonForActor(String(req.params.lessonId), req.user);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
  const student = req.user?.role === 'student';
  const data = await Material.find({
    lessonId: lesson._id, ...(student ? studentMaterials(req.user!.sub) : {}),
  }).sort({ order: 1, createdAt: 1 }).lean();
  if (!student) return res.json({ data });
  res.set('Cache-Control', 'private, no-store').json({ data: await withStudentWork(data, req.user!.sub) });
}

export async function createMaterial(req: Request, res: Response, next: import('express').NextFunction) {
  try {
    const input = materialInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: 'Kiểm tra tên, đường dẫn và hạn nộp.' });
    const lesson = await lessonForActor(String(req.params.lessonId), req.user);
    if (!lesson || req.user?.role !== 'teacher') return res.sendStatus(404);
    if (!await validRecipients(lesson.classId, input.data.assignedTo)) return res.status(400).json({ error: 'Học sinh không thuộc lớp này.' });
    const data = await Material.create({ ...input.data, lessonId: lesson._id, ownerId: req.user.sub });
    await logActivity(req.user.sub, 'material.created', 'material', String(data._id), { lessonId: String(lesson._id) });
    res.status(201).json({ data });
  } catch (error) { next(error); }
}

export async function updateMaterial(req: Request, res: Response, next: import('express').NextFunction) {
  try {
    const input = materialInputBase.partial().safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: 'Kiểm tra lại thông tin bài tập.' });
    const material = await Material.findOne({ _id: req.params.id, ownerId: req.user!.sub });
    if (!material) return res.sendStatus(404);
    const lesson = await lessonForActor(String(material.lessonId), req.user);
    if (!lesson || !await validRecipients(lesson.classId, input.data.assignedTo)) return res.sendStatus(400);
    material.set(input.data);
    if (material.assignedTo.length) material.reminded = material.reminded.filter(id => material.assignedTo.includes(id));
    await material.save();
    res.json({ data: material });
  } catch (error) { next(error); }
}
export async function deleteMaterial(req: Request, res: Response) { await connectMongo(); const data = await Material.findOneAndDelete({ _id: req.params.id, ownerId: req.user?.sub }); if (!data) return res.status(404).json({ error: 'Material not found' }); await Submission.deleteMany({ materialId: data._id }); res.status(204).send(); }
export async function openVideo(req: Request, res: Response) { await connectMongo(); const video = await Video.findById(req.params.id).lean(); if (!video) return res.status(404).json({ error: 'Video not found' }); const lesson = await lessonForActor(String(video.lessonId), req.user); if (!lesson || video.status !== 'visible') return res.status(404).json({ error: 'Video not found' }); if (req.user?.role === 'student') { const data = await VideoHistory.findOneAndUpdate({ studentId: req.user.sub, videoId: video._id }, { $setOnInsert: { firstOpenedAt: new Date(), lessonId: lesson._id, classroomId: lesson.classId }, $set: { lastOpenedAt: new Date() } }, { upsert: true, new: true }); return res.json({ data }); } res.json({ data: null }); }
