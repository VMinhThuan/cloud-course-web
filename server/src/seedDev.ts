process.env.MONGODB_URI ||= 'mongodb://127.0.0.1:27017/lumiclass_dev';
process.env.JWT_ACCESS_SECRET ||= 'lumiclass-dev-access-secret-change-me';
process.env.JWT_REFRESH_SECRET ||= 'lumiclass-dev-refresh-secret-change-me';

const [{ connectMongo }, { User }, { Classroom }, { Enrollment }, { Lesson }] = await Promise.all([import('./config/mongo.js'), import('./models/User.js'), import('./models/Classroom.js'), import('./models/Enrollment.js'), import('./models/Lesson.js')]);
const bcrypt = (await import('bcryptjs')).default;
await connectMongo();
const accounts = [
  { name: 'Cô Ngô Anh', email: 'teacher@lumiclass.dev', password: 'TeacherDev123!', role: 'teacher' as const },
  { name: 'Nguyễn An Nhiên', email: 'annhien@lumiclass.dev', password: 'StudentDev123!', role: 'student' as const },
  { name: 'Trần Minh Khang', email: 'minhkhang@lumiclass.dev', password: 'StudentDev123!', role: 'student' as const },
  { name: 'Lê Khánh Linh', email: 'khanhlinh@lumiclass.dev', password: 'StudentDev123!', role: 'student' as const },
  { name: 'Học sinh Bồi dưỡng', email: 'boiduong@lumiclass.dev', password: 'StudentDev123!', role: 'student' as const }
];
const users = new Map<string, any>();
for (const account of accounts) { const passwordHash = await bcrypt.hash(account.password, 12); const user = await User.findOneAndUpdate({ email: account.email }, { $set: { name: account.name, role: account.role, active: true }, $setOnInsert: { passwordHash } }, { upsert: true, new: true, setDefaultsOnInsert: true }); users.set(account.email, user); }
const teacher = users.get('teacher@lumiclass.dev');
await Classroom.updateMany({ ownerId: teacher._id, name: { $in: ['IELTS Foundation', 'Writing nâng cao', 'Speaking cùng cô'] } }, { $set: { archived: true } });
await Lesson.updateMany({ ownerId: teacher._id, title: { $in: ['Cách xây dựng bài Speaking Part 2', 'Cấu trúc một bài Opinion Essay', 'Warm-up: phát âm và ngữ điệu'] } }, { $set: { hidden: true } });
const classSeeds = [{ name: 'Sinh học 9', schedule: 'Thứ 3 · 19:30', color: 'lavender' as const }, { name: 'Sinh học 10', schedule: 'Thứ 5 · 20:00', color: 'mint' as const }, { name: 'Sinh học 11', schedule: 'Thứ 7 · 09:00', color: 'peach' as const }, { name: 'Sinh học 12', schedule: 'Thứ 7 · 19:30', color: 'lavender' as const }, { name: 'Ôn thi tốt nghiệp THPT', schedule: 'Chủ nhật · 14:00', color: 'mint' as const }, { name: 'Chuyên đề di truyền học', schedule: 'Thứ 4 · 20:00', color: 'peach' as const }, { name: 'Bồi dưỡng học sinh giỏi', schedule: 'Thứ 6 · 20:00', color: 'lavender' as const }];
const classes: any[] = [];
for (const seed of classSeeds) classes.push(await Classroom.findOneAndUpdate({ ownerId: teacher._id, name: seed.name }, { $set: seed }, { upsert: true, new: true, setDefaultsOnInsert: true }));
const students = [users.get('annhien@lumiclass.dev'), users.get('minhkhang@lumiclass.dev'), users.get('khanhlinh@lumiclass.dev')];
for (let index = 0; index < students.length; index += 1) for (const classroom of classes.slice(index === 0 ? 0 : index - 1, index === 2 ? 3 : index + 1)) await Enrollment.updateOne({ studentId: students[index]._id, classroomId: classroom._id }, { $set: { active: true, addedBy: teacher._id } }, { upsert: true });
const enrichmentStudent = users.get('boiduong@lumiclass.dev');
await Enrollment.updateOne({ studentId: enrichmentStudent._id, classroomId: classes[6]._id }, { $set: { active: true, status: 'active', enrolledBy: teacher._id, addedBy: teacher._id, enrolledAt: new Date(), revokedAt: null } }, { upsert: true });
const lessonSeeds = [{ classId: classes[0]._id, title: 'Cấu trúc và chức năng của ADN.', session: '01', date: '2026-12-12', status: 'published' as const }, { classId: classes[1]._id, title: 'Quá trình nhân đôi ADN.', session: '02', date: '2026-12-10', status: 'published' as const }, { classId: classes[2]._id, title: 'Phiên mã và dịch mã.', session: '03', date: '2026-12-08', status: 'draft' as const }, { classId: classes[3]._id, title: 'Quy luật di truyền Mendel.', session: '04', date: '2026-12-07', status: 'published' as const }, { classId: classes[4]._id, title: 'Đột biến gen.', session: '05', date: '2026-12-06', status: 'draft' as const }, { classId: classes[5]._id, title: 'Cấu trúc tế bào.', session: '06', date: '2026-12-05', status: 'published' as const }, { classId: classes[6]._id, title: 'Quang hợp ở thực vật.', session: '07', date: '2026-12-04', status: 'draft' as const }];
for (const seed of lessonSeeds) await Lesson.findOneAndUpdate({ ownerId: teacher._id, title: seed.title }, { $set: { ...seed, description: 'Bài giảng Sinh học cùng cô Ngô Anh.', driveUrl: '', fileId: '', resourceKey: '', hidden: false } }, { upsert: true, new: true, setDefaultsOnInsert: true });
console.log(JSON.stringify({ database: 'lumiclass_dev', teacher: { email: accounts[0].email, password: accounts[0].password }, students: accounts.slice(1).map(({ email, password }) => ({ email, password })), classes: classes.map((item) => ({ id: item._id, name: item.name })), lessons: lessonSeeds.length }, null, 2));
await (await import('mongoose')).default.disconnect();
