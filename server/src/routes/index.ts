import { uploadAssignment, myHomework, reviewWork, remindStudents, submitHomework, listSubmissions, downloadSubmission } from '../controllers/submissionController.js';
import { Router, raw } from 'express';
import { health } from '../controllers/healthController.js';
import { changePassword, forgotPassword, login, logout, me, refresh, register, resetPassword, updateProfile } from '../controllers/authController.js';
import { archiveClass, createClass, createLesson, createMaterial, createStudent, createVideo, dashboard, deleteLesson, deleteMaterial, deleteVideo, enrollStudent, listClasses, listLessons, listMaterials, listStudents, listVideos, openVideo, removeEnrollment, toggleLesson, toggleStudent, updateClass, updateLesson, updateMaterial, updateVideo } from '../controllers/mongoResourceController.js';
import { csrfGuard, csrfToken, requireAuth, requireRole } from '../middlewares/security.js';
import { createChapter, deleteChapter, getClassProgress, getCourseTimeline, toggleLessonProgress, updateChapter } from '../controllers/timelineController.js';
import { cloudinaryUploadSignature, streamMaterialFile } from '../controllers/cloudinaryController.js';
export const router = Router();
router.get('/health', health);
router.get('/auth/csrf', csrfToken, (_req, res) => res.json({ ok: true }));
router.post('/auth/register', csrfGuard, register);
router.post('/auth/login', csrfGuard, login);
router.post('/auth/refresh', csrfGuard, refresh);
router.post('/auth/logout', csrfGuard, logout);
router.post('/auth/forgot-password', csrfGuard, forgotPassword);
router.post('/auth/reset-password', csrfGuard, resetPassword);
router.post('/auth/change-password', requireAuth, csrfGuard, changePassword);
router.get('/auth/me', requireAuth, me);
router.get('/dashboard', requireAuth, dashboard);
router.get('/classes', requireAuth, listClasses); router.post('/classes', requireAuth, requireRole('teacher'), csrfGuard, createClass); router.patch('/classes/:id', requireAuth, requireRole('teacher'), csrfGuard, updateClass); router.delete('/classes/:id', requireAuth, requireRole('teacher'), csrfGuard, archiveClass);
router.get('/students', requireAuth, requireRole('teacher'), listStudents); router.post('/students', requireAuth, requireRole('teacher'), csrfGuard, createStudent); router.patch('/students/:id/status', requireAuth, requireRole('teacher'), csrfGuard, toggleStudent); router.post('/students/:id/enrollments', requireAuth, requireRole('teacher'), csrfGuard, enrollStudent); router.delete('/students/:id/enrollments', requireAuth, requireRole('teacher'), csrfGuard, removeEnrollment);
router.get('/lessons', requireAuth, listLessons); router.post('/lessons', requireAuth, requireRole('teacher'), csrfGuard, createLesson); router.patch('/lessons/:id', requireAuth, requireRole('teacher'), csrfGuard, updateLesson); router.delete('/lessons/:id', requireAuth, requireRole('teacher'), csrfGuard, deleteLesson); router.post('/lessons/:id/toggle-hidden', requireAuth, requireRole('teacher'), csrfGuard, toggleLesson);
router.get('/lessons/:lessonId/videos', requireAuth, listVideos); router.post('/lessons/:lessonId/videos', requireAuth, requireRole('teacher'), csrfGuard, createVideo);
router.patch('/videos/:id', requireAuth, requireRole('teacher'), csrfGuard, updateVideo); router.delete('/videos/:id', requireAuth, requireRole('teacher'), csrfGuard, deleteVideo); router.post('/videos/:id/open', requireAuth, csrfGuard, openVideo);
router.get('/lessons/:lessonId/materials', requireAuth, listMaterials); router.post('/lessons/:lessonId/materials', requireAuth, requireRole('teacher'), csrfGuard, createMaterial);
router.patch('/materials/:id', requireAuth, requireRole('teacher'), csrfGuard, updateMaterial); router.delete('/materials/:id', requireAuth, requireRole('teacher'), csrfGuard, deleteMaterial);
router.get('/materials/:id/file', requireAuth, streamMaterialFile);
router.get('/profile', requireAuth, me);
router.patch('/profile', requireAuth, csrfGuard, updateProfile);
router.get('/classes/:classId/progress', requireAuth, requireRole('teacher'), getClassProgress);
router.get('/classes/:classId/timeline', requireAuth, getCourseTimeline);
router.post('/classes/:classId/chapters', requireAuth, requireRole('teacher'), csrfGuard, createChapter);
router.patch('/chapters/:id', requireAuth, requireRole('teacher'), csrfGuard, updateChapter);
router.delete('/chapters/:id', requireAuth, requireRole('teacher'), csrfGuard, deleteChapter);
router.patch('/lessons/:lessonId/progress', requireAuth, requireRole('student'), csrfGuard, toggleLessonProgress);
router.post('/materials/upload-signature', requireAuth, requireRole('teacher'), csrfGuard, cloudinaryUploadSignature);

router.put('/materials/:id/submission', requireAuth, requireRole('student'), csrfGuard,
  raw({ type: 'application/octet-stream', limit: '4mb', inflate: false }), submitHomework);
router.get('/materials/:id/submissions', requireAuth, requireRole('teacher'), listSubmissions);
router.get('/materials/:id/submissions/:submissionId/file', requireAuth, downloadSubmission);
router.get('/homework', requireAuth, requireRole('student'), myHomework);
router.patch('/materials/:id/submissions/:submissionId/review', requireAuth, requireRole('teacher'), csrfGuard, reviewWork);
router.post('/materials/:id/reminders', requireAuth, requireRole('teacher'), csrfGuard, remindStudents);

router.post('/lessons/:lessonId/homework-file', requireAuth, requireRole('teacher'), csrfGuard,
  raw({ type: 'multipart/form-data', limit: '4300kb', inflate: false }), uploadAssignment);
