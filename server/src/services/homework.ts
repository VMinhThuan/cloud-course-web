import { Types } from 'mongoose';
import { Enrollment } from '../models/Enrollment.js';
import { Submission } from '../models/Submission.js';
import { Chapter } from '../models/Chapter.js';
import { Classroom } from '../models/Classroom.js';

export const activeEnrollment = (extra: Record<string, unknown>) => ({
  ...extra,
  $or: [{ status: 'active' }, { status: { $exists: false }, active: true }],
});

export const homeworkFilter = { $or: [{ type: 'homework' }, { category: 'homework' }] };

export function studentMaterials(studentId: string) {
  return {
    status: 'visible',
    isPublished: { $ne: false },
    $or: [{ 'assignedTo.0': { $exists: false } }, { assignedTo: studentId }],
  };
}

export async function publishedLesson(lesson: {
  classId: Types.ObjectId;
  chapterId?: Types.ObjectId | null;
  status: string;
  hidden: boolean;
}) {
  if (lesson.status !== 'published' || lesson.hidden) return false;
  if (
    lesson.chapterId &&
    !(await Chapter.exists({ _id: lesson.chapterId, classId: lesson.classId, isPublished: true }))
  )
    return false;
  return Boolean(await Classroom.exists({ _id: lesson.classId, archived: false }));
}

export async function validRecipients(classId: Types.ObjectId, ids?: string[]) {
  if (!ids?.length) return true;
  const count = await Enrollment.countDocuments(
    activeEnrollment({ classroomId: classId, studentId: { $in: ids } }),
  );
  return count === ids.length;
}

export async function withStudentWork<
  T extends { _id: Types.ObjectId; assignedTo?: string[]; reminded?: string[] },
>(materials: T[], studentId: string) {
  const submissions = await Submission.find({ studentId, materialId: { $in: materials.map((item) => item._id) } })
    .select('materialId filename submittedAt review score feedback')
    .lean();
  const byMaterial = new Map(submissions.map((item) => [String(item.materialId), item]));
  return materials.map(({ assignedTo, reminded, ...item }) => ({
    ...item,
    reminder: reminded?.includes(studentId) ?? false,
    submission: byMaterial.get(String(item._id)),
  }));
}
