import type { Request, Response } from 'express';
import { z } from 'zod';
import { connectMongo } from '../config/mongo.js';
import { Chapter } from '../models/Chapter.js';
import { Classroom } from '../models/Classroom.js';
import { Enrollment } from '../models/Enrollment.js';
import { Lesson } from '../models/Lesson.js';
import { LessonProgress } from '../models/LessonProgress.js';
import { Material } from '../models/Material.js';
import { Video } from '../models/Video.js';

const activeEnrollment = (extra: Record<string, unknown> = {}) => ({ $and: [extra, { $or: [{ status: 'active' }, { status: { $exists: false }, active: true }] }] });
const chapterInput = z.object({ title: z.string().min(2), description: z.string().optional().default(''), order: z.number().int().min(0).optional().default(0), isPublished: z.boolean().optional().default(true) });

async function canAccessCourse(classId: string, user: Request['user']) {
  const course = await Classroom.findById(classId).lean();
  if (!course) return null;
  if (user?.role === 'teacher') return String(course.ownerId) === user.sub ? course : null;
  return await Enrollment.exists(activeEnrollment({ studentId: user?.sub, classroomId: classId })) ? course : null;
}

export async function getCourseTimeline(req: Request, res: Response) {
  await connectMongo();
  const course = await canAccessCourse(String(req.params.classId), req.user);
  if (!course) return res.status(404).json({ error: 'Course not found' });
  const student = req.user?.role === 'student';
  const chapterFilter: Record<string, unknown> = { classId: course._id };
  if (student) chapterFilter.isPublished = true;
  const chapters = await Chapter.find(chapterFilter).sort({ order: 1, createdAt: 1 }).lean();
  const lessonFilter: Record<string, unknown> = { classId: course._id };
  if (student) { lessonFilter.status = 'published'; lessonFilter.hidden = false; if (chapters.length) lessonFilter.$or = [{ chapterId: { $in: chapters.map((chapter) => chapter._id) } }, { chapterId: null }, { chapterId: { $exists: false } }]; }
  const lessons = await Lesson.find(lessonFilter).sort({ order: 1, date: 1, createdAt: 1 }).lean();
  const lessonIds = lessons.map((lesson) => lesson._id);
  const [videoCounts, materialCounts, progressRows, studentCount] = await Promise.all([
    Video.aggregate([{ $match: { lessonId: { $in: lessonIds }, ...(student ? { status: 'visible' } : {}) } }, { $group: { _id: '$lessonId', count: { $sum: 1 } } }]),
    Material.aggregate([{ $match: { lessonId: { $in: lessonIds }, ...(student ? { status: 'visible' } : {}) } }, { $group: { _id: '$lessonId', count: { $sum: 1 } } }]),
    student ? LessonProgress.find({ studentId: req.user!.sub, classroomId: course._id }).lean() : [],
    Enrollment.countDocuments(activeEnrollment({ classroomId: course._id })),
  ]);
  const progressMap = new Map(progressRows.map((row) => [String(row.lessonId), row]));
  const videoMap = new Map(videoCounts.map((row) => [String(row._id), row.count]));
  const materialMap = new Map(materialCounts.map((row) => [String(row._id), row.count]));
  const decorate = (lesson: typeof lessons[number]) => ({ ...lesson, videoCount: videoMap.get(String(lesson._id)) || (lesson.driveUrl ? 1 : 0), materialCount: materialMap.get(String(lesson._id)) || 0, progress: progressMap.get(String(lesson._id)) || null });
  const decorated = lessons.map(decorate);
  const completed = decorated.filter((lesson) => lesson.progress?.isCompleted).length;
  const groups = chapters.map((chapter) => { const items = decorated.filter((lesson) => String(lesson.chapterId || '') === String(chapter._id)); return { ...chapter, lessons: items, completed: items.filter((lesson) => lesson.progress?.isCompleted).length, total: items.length }; });
  const ungrouped = decorated.filter((lesson) => !lesson.chapterId || !chapters.some((chapter) => String(chapter._id) === String(lesson.chapterId)));
  res.json({ data: { course, chapters: groups, ungrouped, progress: { completed, total: decorated.length, percentage: decorated.length ? Math.round((completed / decorated.length) * 100) : 0 }, stats: { chapters: chapters.length, lessons: decorated.length, videos: decorated.reduce((sum, lesson) => sum + lesson.videoCount, 0), materials: decorated.reduce((sum, lesson) => sum + lesson.materialCount, 0), students: studentCount } } });
}

export async function createChapter(req: Request, res: Response) { const input = chapterInput.parse(req.body); await connectMongo(); const course = await Classroom.findOne({ _id: req.params.classId, ownerId: req.user?.sub, archived: false }); if (!course) return res.status(404).json({ error: 'Course not found' }); const data = await Chapter.create({ ...input, classId: course._id, ownerId: req.user!.sub }); res.status(201).json({ data }); }
export async function updateChapter(req: Request, res: Response) { const input = chapterInput.partial().parse(req.body); await connectMongo(); const data = await Chapter.findOneAndUpdate({ _id: req.params.id, ownerId: req.user?.sub }, input, { new: true, runValidators: true }).lean(); if (!data) return res.status(404).json({ error: 'Chapter not found' }); res.json({ data }); }
export async function deleteChapter(req: Request, res: Response) { await connectMongo(); const chapter = await Chapter.findOne({ _id: req.params.id, ownerId: req.user?.sub }); if (!chapter) return res.status(404).json({ error: 'Chapter not found' }); await Lesson.updateMany({ chapterId: chapter._id }, { chapterId: null }); await chapter.deleteOne(); res.status(204).send(); }
export async function toggleLessonProgress(req: Request, res: Response) { const input = z.object({ completed: z.boolean() }).parse(req.body); await connectMongo(); const lesson = await Lesson.findOne({ _id: req.params.lessonId, status: 'published', hidden: false }).lean(); if (!lesson || !(await canAccessCourse(String(lesson.classId), req.user))) return res.status(404).json({ error: 'Lesson not found' }); const data = await LessonProgress.findOneAndUpdate({ studentId: req.user!.sub, lessonId: lesson._id }, { $set: { classroomId: lesson.classId, isCompleted: input.completed, completedAt: input.completed ? new Date() : null, lastOpenedAt: new Date() } }, { upsert: true, new: true, setDefaultsOnInsert: true }); res.json({ data }); }
