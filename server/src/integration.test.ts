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
const classBResponse = await teacher.agent.post('/api/classes').set('x-csrf-token', teacher.token).send({ name: `Integration B ${unique}`, schedule: 'Thứ 3 · 18:00', color: 'mint' }).expect(201);
const classBId = classBResponse.body.data._id;
const classCResponse = await teacher.agent.post('/api/classes').set('x-csrf-token', teacher.token).send({ name: `Integration C ${unique}`, schedule: 'Thứ 4 · 18:00', color: 'peach' }).expect(201);
const classCId = classCResponse.body.data._id;
const studentEmail = `integration-${unique}@lumiclass.dev`;
const createdStudent = await teacher.agent.post('/api/students').set('x-csrf-token', teacher.token).send({ name: 'Integration Student', email: studentEmail, password: 'StudentDev123!', classIds: [] }).expect(201);
const studentId = createdStudent.body.data.id;
await teacher.agent.post(`/api/students/${studentId}/enrollments`).set('x-csrf-token', teacher.token).send({ classroomId: classId }).expect(201);
await teacher.agent.post(`/api/students/${studentId}/enrollments`).set('x-csrf-token', teacher.token).send({ classroomId: classBId }).expect(201);
const createdLesson = await teacher.agent.post('/api/lessons').set('x-csrf-token', teacher.token).send({ classId, session: '01', title: `Drive Integration ${unique}`, date: '2026-12-16', description: 'integration', driveUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', fileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz', status: 'published' }).expect(201);
const lessonId = createdLesson.body.data._id;
const chapter = await teacher.agent.post(`/api/classes/${classId}/chapters`).set('x-csrf-token', teacher.token).send({ title: `Chương mở đầu ${unique}`, order: 1 }).expect(201);
await teacher.agent.patch(`/api/lessons/${lessonId}`).set('x-csrf-token', teacher.token).send({ chapterId: chapter.body.data._id }).expect(200);
const createdVideo = await teacher.agent.post(`/api/lessons/${lessonId}/videos`).set('x-csrf-token', teacher.token).send({ title: `Video ${unique}`, originalUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', driveFileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz' }).expect(201);
const videoId = createdVideo.body.data._id;
const assignment = await teacher.agent.post(`/api/lessons/${lessonId}/materials`).set('x-csrf-token', teacher.token).send({ title: `Tài liệu ${unique}`, url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', type: 'homework' }).expect(201);
const student = await authenticatedAgent(studentEmail, 'StudentDev123!');
const coursesAB = await student.agent.get('/api/classes').expect(200);
assert.equal(coursesAB.body.data.length, 2, 'student should see multiple assigned courses');
assert.ok(coursesAB.body.data.some((item: { _id: string }) => item._id === classId));
assert.ok(coursesAB.body.data.some((item: { _id: string }) => item._id === classBId));
await teacher.agent.post(`/api/students/${studentId}/enrollments`).set('x-csrf-token', teacher.token).send({ classroomId: classCId }).expect(201);
const coursesABC = await student.agent.get('/api/classes').expect(200);
assert.equal(coursesABC.body.data.length, 3, 'adding a course should preserve existing access');
await teacher.agent.delete(`/api/students/${studentId}/enrollments`).set('x-csrf-token', teacher.token).send({ classroomId: classBId }).expect(200);
const coursesAC = await student.agent.get('/api/classes').expect(200);
assert.equal(coursesAC.body.data.length, 2, 'revoking one course should preserve other access');
await teacher.agent.post(`/api/students/${studentId}/enrollments`).set('x-csrf-token', teacher.token).send({ classroomId: classBId }).expect(201);
const Enrollment = (await import('./models/Enrollment.js')).Enrollment;
assert.equal(await Enrollment.countDocuments({ studentId, classroomId: classBId }), 1, 're-enrolling should not duplicate enrollment');
const visible = await student.agent.get('/api/lessons').expect(200);
assert.ok(visible.body.data.some((item: { _id: string }) => item._id === lessonId), 'enrolled student should see published lesson');
await student.agent.get(`/api/lessons/${lessonId}/videos`).expect(200);
await student.agent.get(`/api/lessons/${lessonId}/materials`).expect(200);
const materialPath = `/api/lessons/${lessonId}/materials`;
const addMaterial = async (category: string) => (await teacher.agent.post(materialPath)
  .set('x-csrf-token', teacher.token).send({ title: 'Bài bổ sung', category, url: 'https://example.com/file.pdf' })
  .expect(201)).body.data._id;
const firstId = assignment.body.data._id;
const secondId = await addMaterial('homework');
const documentId = await addMaterial('reference');
const upload = (id: string, text: string) => student.agent.put(`/api/materials/${id}/submission`)
  .query({ filename: 'Bài làm.pdf' }).set('x-csrf-token', student.token)
  .type('application/octet-stream').send(Buffer.from(text));
await upload(documentId, '%PDF-1.4').expect(404);
await upload(firstId, 'not a PDF').expect(400);
const submitted = await upload(secondId, '%PDF-1.4').expect(200);
const fileId = submitted.body.data._id;
const filePath = `/api/materials/${secondId}/submissions/${fileId}/file`;
const readWork = async (account: typeof student) => {
  const result = await account.agent.get(materialPath).expect(200);
  return result.body.data.filter((item: {submission?: unknown}) => item.submission);
};
const work = await readWork(student);
assert.equal(work.length, 1);
assert.equal(work[0]._id, secondId);
assert.equal(work[0].submission.content, undefined);
await student.agent.get(`/api/materials/${firstId}/submissions/${fileId}/file`).expect(404);
await student.agent.get(`/api/materials/${secondId}/submissions`).expect(403);
const otherEmail = `second-${unique}@lumiclass.dev`;
await teacher.agent.post('/api/students').set('x-csrf-token', teacher.token)
  .send({ name: 'Second Student', email: otherEmail, password: 'StudentDev123!', classIds: [classId] }).expect(201);
const other = await authenticatedAgent(otherEmail, 'StudentDev123!');
assert.equal((await readWork(other)).length, 0);
await other.agent.get(filePath).expect(404);
assert.equal((await upload(secondId, '%PDF-1.5').expect(200)).body.data._id, fileId);
await upload(secondId, 'invalid replacement').expect(400);
const roster = await teacher.agent.get(`/api/materials/${secondId}/submissions`).expect(200);
assert.equal(roster.body.data.length, 1);
assert.equal(roster.body.data[0].studentId.email, studentEmail);
assert.equal(roster.body.data[0].content, undefined);
for (const account of [teacher, student]) {
  assert.deepEqual((await account.agent.get(filePath).expect(200)).body, Buffer.from('%PDF-1.5'));
}
const reportPath = `/api/classes/${classId}/progress`;
await student.agent.get(reportPath).expect(403);
const readReport = async () => (await teacher.agent.get(reportPath).expect(200)).body.data;
const beforeCompletion = await readReport();
assert.equal(beforeCompletion.lessons.length, 1);
assert.equal(beforeCompletion.homework.length, 2);
assert.equal(beforeCompletion.students.length, 2);
const rowFor = (report: typeof beforeCompletion, email: string) =>
  report.students.find((row: { email: string }) => row.email === email);
assert.equal(rowFor(beforeCompletion, studentEmail).submissions[0].materialId, secondId);
assert.equal(rowFor(beforeCompletion, studentEmail).completed.length, 0);
assert.equal(rowFor(beforeCompletion, otherEmail).submissions.length, 0);
const homeworkUrl = `/api/materials/${firstId}`;
const configure = (params:object) => teacher.agent.patch(homeworkUrl).set('x-csrf-token',teacher.token).send(params);
await configure({assignedTo:[studentId], dueAt:'2020-01-01T00:00:00.000Z', allowLate:false}).expect(200);
await upload(firstId,'%PDF-1.4').expect(403);
await other.agent.get(homeworkUrl+'/file').expect(404);
await other.agent.put(homeworkUrl+'/submission?filename=test.pdf').set('x-csrf-token',other.token)
  .type('application/octet-stream').send(Buffer.from('%PDF-1.4')).expect(404);
const mine = async (account: typeof student) => (await account.agent.get('/api/homework').expect(200)).body.data.items
  .find((item:{_id:string})=>item._id===firstId);
assert.equal(await mine(other), undefined);
assert.equal((await other.agent.get(materialPath)).body.data.some((row:{_id:string})=>row._id===firstId),false);
await teacher.agent.post(homeworkUrl+'/reminders').set('x-csrf-token',teacher.token).send({studentIds:[studentId]}).expect(200);
assert.equal((await mine(student)).reminder,true);
assert.equal((await mine(student)).assignedTo,undefined);
await configure({allowLate:true}).expect(200);
const original=(await upload(firstId,'%PDF-1.4').expect(200)).body.data;
assert.equal((await mine(student)).reminder,false);
const reviewUrl=homeworkUrl+'/submissions/'+original._id+'/review';
const grade=(params:object)=>teacher.agent.patch(reviewUrl).set('x-csrf-token',teacher.token)
  .send({submittedAt:original.submittedAt,review:'graded',score:9,feedback:'Tốt',...params});
await student.agent.patch(reviewUrl).set('x-csrf-token',student.token).send({}).expect(403);
await grade({score:11}).expect(400);
await grade({}).expect(200);
assert.equal((await mine(student)).submission.score,9);
await upload(firstId,'%PDF-1.5').expect(409);
await configure({allowLate:false}).expect(200);
await grade({review:'redo'}).expect(200);
await upload(firstId,'%PDF-1.5').expect(200);
assert.equal((await mine(student)).submission.review,'pending');
assert.equal((await mine(student)).submission.score,undefined);
await grade({}).expect(409);
const uploadRoute = `/api/lessons/${lessonId}/homework-file`;
const fileFields = JSON.stringify({
  title: 'Bài có tệp', description: 'Đề riêng', dueAt: null, allowLate: true, assignedTo: [studentId],
});
const samplePdf = Buffer.from('%PDF-1.7\n%%EOF');
const attached = await teacher.agent.post(uploadRoute).set('x-csrf-token', teacher.token)
  .field('assignment', fileFields).attach('file', samplePdf, 'phieu.pdf').expect(201);
const attachedId = attached.body.data._id;
const attachedPath = `/api/materials/${attachedId}/file`;
assert.deepEqual((await student.agent.get(attachedPath).expect(200)).body, samplePdf);
await other.agent.get(attachedPath).expect(404);
await student.agent.post(uploadRoute).set('x-csrf-token', student.token).expect(403);
const attachmentList = (await student.agent.get(materialPath)).body.data;
assert.equal(attachmentList.find((row:{_id:string}) => row._id === attachedId).attachment, undefined);
await teacher.agent.delete(`/api/materials/${attachedId}`).set('x-csrf-token', teacher.token).expect(204);
const timeline = await student.agent.get(`/api/classes/${classId}/timeline`).expect(200);
assert.equal(timeline.body.data.chapters[0].lessons[0]._id, lessonId, 'student timeline should include enrolled lesson');
await student.agent.patch(`/api/lessons/${lessonId}/progress`).set('x-csrf-token', student.token).send({ completed: true }).expect(200);
assert.equal((await student.agent.get(`/api/classes/${classId}/timeline`).expect(200)).body.data.progress.percentage, 100, 'lesson progress should be persisted');
assert.deepEqual(rowFor(await readReport(), studentEmail).completed, [lessonId]);
await student.agent.post(`/api/videos/${videoId}/open`).set('x-csrf-token', student.token).expect(200);
const VideoHistory = (await import('./models/VideoHistory.js')).VideoHistory;
assert.ok(await VideoHistory.exists({ studentId, videoId }), 'opening a video should create history');
await teacher.agent.post(`/api/lessons/${lessonId}/toggle-hidden`).set('x-csrf-token', teacher.token).expect(200);
await upload(secondId, '%PDF-1.6').expect(404);
await student.agent.get(filePath).expect(404);
const hiddenReport = await readReport();
assert.equal(hiddenReport.lessons.length, 0);
assert.equal(hiddenReport.homework.length, 0);
assert.equal(rowFor(hiddenReport, studentEmail).submissions.length, 0);
const hidden = await student.agent.get('/api/lessons').expect(200);
assert.ok(!hidden.body.data.some((item: { _id: string }) => item._id === lessonId), 'hidden lesson should disappear for student');
for (const enrolledClassId of [classId, classBId, classCId]) await teacher.agent.delete(`/api/students/${studentId}/enrollments`).set('x-csrf-token', teacher.token).send({ classroomId: enrolledClassId }).expect(200);
assert.equal(rowFor(await readReport(), studentEmail), undefined);
const noCourses = await student.agent.get('/api/classes').expect(200);
assert.equal(noCourses.body.data.length, 0, 'student can have all course access revoked');
await teacher.agent.patch(`/api/students/${studentId}/status`).set('x-csrf-token', teacher.token).expect(200);
await student.agent.get('/api/auth/me').expect(401);
await teacher.agent.post('/api/auth/logout').set('x-csrf-token', teacher.token).expect(204);
await teacher.agent.get('/api/auth/me').expect(401);
console.log('integration flow passed: auth, class, student, enrollment, lesson publish/hide, lock session');
await (await import('mongoose')).default.disconnect();
