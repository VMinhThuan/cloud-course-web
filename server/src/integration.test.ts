import assert from 'node:assert/strict';
import request from 'supertest';
process.env.MONGODB_URI ||= 'mongodb://127.0.0.1:27017/lumiclass_dev';
process.env.JWT_ACCESS_SECRET ||= 'integration-access';
process.env.JWT_REFRESH_SECRET ||= 'integration-refresh';
const { app } = await import('./app.js');

function csrfHeader(response: request.Response) { const raw = response.headers['set-cookie']; const cookie = Array.isArray(raw) ? raw.find((value: string) => value.startsWith('XSRF-TOKEN=')) : raw; assert.ok(cookie, 'CSRF cookie should be issued'); return decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('=')); }
async function authenticatedAgent(email: string, password: string) { const agent = request.agent(app); const csrfResponse = await agent.get('/api/auth/csrf').expect(200); const token = csrfHeader(csrfResponse); await agent.post('/api/auth/login').set('x-csrf-token', token).send({ email, password }).expect(200); return { agent, token }; }

const teacher = await authenticatedAgent('teacher@lumiclass.dev', 'TeacherDev123!');
const refreshResponse = await teacher.agent.post('/api/auth/refresh').set('x-csrf-token', teacher.token);
assert.equal(refreshResponse.status, 200, JSON.stringify(refreshResponse.body));
await teacher.agent.get('/api/auth/me').expect(200);
const unique = Date.now();
const createdClass = await teacher.agent.post('/api/classes').set('x-csrf-token', teacher.token).send({ name: `Integration ${unique}`, schedule: 'Thứ 2 · 18:00', color: 'lavender' }).expect(201);
const classId = createdClass.body.data._id;
const studentEmail = `integration-${unique}@lumiclass.dev`;
const createdStudent = await teacher.agent.post('/api/students').set('x-csrf-token', teacher.token).send({ name: 'Integration Student', email: studentEmail, password: 'StudentDev123!', classIds: [] }).expect(201);
const studentId = createdStudent.body.data.id;
await teacher.agent.post(`/api/students/${studentId}/enrollments`).set('x-csrf-token', teacher.token).send({ classroomId: classId }).expect(201);
const createdLesson = await teacher.agent.post('/api/lessons').set('x-csrf-token', teacher.token).send({ classId, session: '01', title: `Drive Integration ${unique}`, date: '2026-12-16', description: 'integration', driveUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', fileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz', status: 'published' }).expect(201);
const lessonId = createdLesson.body.data._id;
const createdVideo = await teacher.agent.post(`/api/lessons/${lessonId}/videos`).set('x-csrf-token', teacher.token).send({ title: `Video ${unique}`, originalUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', driveFileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz' }).expect(201);
const videoId = createdVideo.body.data._id;
await teacher.agent.post(`/api/lessons/${lessonId}/materials`).set('x-csrf-token', teacher.token).send({ title: `Tài liệu ${unique}`, url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', type: 'homework' }).expect(201);
const student = await authenticatedAgent(studentEmail, 'StudentDev123!');
const visible = await student.agent.get('/api/lessons').expect(200);
assert.ok(visible.body.data.some((item: { _id: string }) => item._id === lessonId), 'enrolled student should see published lesson');
await student.agent.get(`/api/lessons/${lessonId}/videos`).expect(200);
await student.agent.get(`/api/lessons/${lessonId}/materials`).expect(200);
await student.agent.post(`/api/videos/${videoId}/open`).set('x-csrf-token', student.token).expect(200);
const VideoHistory = (await import('./models/VideoHistory.js')).VideoHistory;
assert.ok(await VideoHistory.exists({ studentId, videoId }), 'opening a video should create history');
await teacher.agent.post(`/api/lessons/${lessonId}/toggle-hidden`).set('x-csrf-token', teacher.token).expect(200);
const hidden = await student.agent.get('/api/lessons').expect(200);
assert.ok(!hidden.body.data.some((item: { _id: string }) => item._id === lessonId), 'hidden lesson should disappear for student');
await teacher.agent.patch(`/api/students/${studentId}/status`).set('x-csrf-token', teacher.token).expect(200);
await student.agent.get('/api/auth/me').expect(401);
await teacher.agent.post('/api/auth/logout').set('x-csrf-token', teacher.token).expect(204);
await teacher.agent.get('/api/auth/me').expect(401);
console.log('integration flow passed: auth, class, student, enrollment, lesson publish/hide, lock session');
await (await import('mongoose')).default.disconnect();
