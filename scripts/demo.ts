import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { build } from 'vite';
import { chromium } from '@playwright/test';
import express from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../server/src/models/User.js';
import { Classroom } from '../server/src/models/Classroom.js';
import { Enrollment } from '../server/src/models/Enrollment.js';
import { Lesson } from '../server/src/models/Lesson.js';
import { Chapter } from '../server/src/models/Chapter.js';
import { LessonProgress } from '../server/src/models/LessonProgress.js';
import { Material } from '../server/src/models/Material.js';
import { Submission } from '../server/src/models/Submission.js';

const root = await mkdtemp(join(tmpdir(), 'sinh-hoc-demo-'));
const dist = join(root, 'web');
const secret = () => randomBytes(24).toString('hex');
const port = 5190;
const free = createServer().listen(0, '127.0.0.1');
await once(free, 'listening');
const address = free.address();
if (!address || typeof address === 'string') throw new Error('Không tìm được cổng MongoDB.');
free.close();
await once(free, 'close');
Object.assign(process.env, {
  NODE_ENV: 'development',
  MONGODB_URI: `mongodb://127.0.0.1:${address.port}/demo`,
  JWT_ACCESS_SECRET: secret(),
  JWT_REFRESH_SECRET: secret(),
  COOKIE_SECURE: 'false',
  CLOUDINARY_CLOUD_NAME: '',
  CLOUDINARY_API_KEY: '',
  CLOUDINARY_API_SECRET: '',
  VITE_API_URL: '/api',
  CLIENT_ORIGIN: `http://localhost:${port}`,
  DOTENV_CONFIG_PATH: '/dev/null',
});
const mongo = spawn('mongod', [
  '--dbpath',
  root,
  '--port',
  String(address.port),
  '--bind_ip',
  '127.0.0.1',
  '--logpath',
  join(root, 'mongo.log'),
]);
mongo.once('error', () => {
  console.error('Cần mongod để chạy lớp mẫu.');
  process.exit(1);
});
process.once('exit', () => mongo.kill());
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(0));
try {
  const { app } = await import('../server/src/app.js');
  const { connectMongo } = await import('../server/src/config/mongo.js');
  await connectMongo();
  const landing = await readFile('scripts/demo.html', 'utf8');
  process.chdir('client');
  await build({
    mode: 'demo',
    envFile: false,
    logLevel: 'error',
    build: { outDir: dist },
    define: { 'import.meta.env.PROD': 'false' },
  });
  const pass = secret();
  const passwordHash = await bcrypt.hash(pass, 10);
  const [teacher, ...students] = await User.create(
    [
      'Cô Ngô Anh',
      'Nguyễn An Nhiên',
      'Trần Minh Khang',
      'Lê Khánh Linh',
      'Phạm Gia Huy',
      'Đỗ Bảo Ngọc',
      'Vũ Hà My',
    ].map((name, i) => ({
      name,
      role: i ? 'student' : 'teacher',
      email: `demo${i}@example.test`,
      passwordHash,
    })),
  );
  const ownerId = teacher._id;
  const course = await Classroom.create({
    name: 'Sinh học 11 · Trao đổi chất ở thực vật',
    ownerId,
    color: 'mint',
    schedule: 'Thứ 7 · 09:00',
  });
  const classId = course._id;
  const chapter = await Chapter.create({ title: 'Trao đổi chất và chuyển hóa năng lượng', classId, ownerId });
  await Enrollment.create(students.map((s) => ({ classroomId: classId, studentId: s._id, addedBy: ownerId })));
  const hour = (offset: number) => new Date(Date.now() + offset * 3600000);
  const topics = [
    [
      'Trao đổi nước và khoáng',
      'Con đường vận chuyển nước',
      'Mô tả đường đi của nước từ đất đến lá. Vì sao cây có thể héo vào giữa trưa?',
      'Nước đi từ đất vào lông hút, qua vỏ rễ rồi vào mạch gỗ. Mạch gỗ dẫn nước lên lá. Giữa trưa, nếu lá thoát nước nhanh hơn rễ hút nước, tế bào giảm sức trương và lá héo.',
    ],
    [
      'Quang hợp ở thực vật',
      'Các yếu tố ảnh hưởng đến quang hợp',
      'Nêu vai trò của ánh sáng trong quang hợp. Giải thích vì sao tăng ánh sáng không phải lúc nào cũng làm tăng tốc độ quang hợp.',
      'Ánh sáng cung cấp năng lượng cho quang hợp. Khi cường độ ánh sáng đã đạt mức bão hòa, lượng CO₂ hoặc nhiệt độ có thể trở thành yếu tố giới hạn.',
    ],
    [
      'Hô hấp ở thực vật',
      'Hô hấp và bảo quản hạt',
      'Vì sao cần phơi khô hạt trước khi cất giữ? Nêu hai cách bảo quản hạt.',
      'Giảm lượng nước làm chậm hô hấp và hạn chế hao hụt chất dự trữ. Có thể bảo quản khô trong bao kín hoặc bảo quản lạnh ở nhiệt độ phù hợp với loại hạt.',
    ],
    [
      'Ôn tập',
      'So sánh quang hợp và hô hấp',
      'So sánh nguyên liệu và sản phẩm của quang hợp với hô hấp hiếu khí ở thực vật.',
      'Quang hợp dùng CO₂ và nước để tổng hợp chất hữu cơ, giải phóng O₂. Hô hấp hiếu khí dùng chất hữu cơ và O₂, tạo CO₂, nước và giải phóng năng lượng.',
    ],
  ];
  const browser = await chromium.launch();
  const page = await browser.newPage();
  async function pdf(i: number, student?: string, partial = false) {
    const [, title, question, answer] = topics[i];
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      body{font:17px/1.7 Arial;color:#193a33;margin:68px}header{border-top:6px solid #047857;padding:24px 0;color:#047857;font-weight:bold;letter-spacing:1px}h1{font-size:32px;line-height:1.28}h2{font-size:18px;color:#047857}section{padding:18px;background:#edf9f4;border-radius:8px}footer{margin-top:60px;border-top:1px solid #bdd3cb;padding-top:12px;color:#687b78;font-size:13px}
    </style><header>SINH HỌC 11 · ${student ? 'BÀI LÀM' : 'PHIẾU HỌC TẬP'}</header><h1>${title}</h1>
    ${student ? '<p>Học sinh · ' + student + '</p>' : ''}<section>${question}</section>
    ${student ? '<h2>Bài làm</h2><p>' + (partial ? answer.split('.')[0] + '.' : answer) + '</p>' : '<h2>Yêu cầu</h2><p>Trình bày ngắn gọn bằng lời của em. Nộp một tệp PDF hoặc ảnh chụp rõ nét bài làm.</p>'}
    <footer>Sinh học cô Ngô Anh · Tài liệu minh họa</footer>`);
    return page.pdf({ format: 'A4', printBackground: true });
  }
  const server = express();
  const sample = (path: string, buffer: Buffer) =>
    server.get('/demo/' + path, (_, res) => res.attachment(path).type('pdf').send(buffer));
  try {
    for (let i = 0; i < 3; i++) {
      const lesson = await Lesson.create({
        title: topics[i][0],
        classId,
        ownerId,
        chapterId: chapter._id,
        order: i,
        session: '0' + (i + 1),
        date: hour((i - 3) * 24)
          .toISOString()
          .slice(0, 10),
        status: 'published',
        description: topics[i][2],
      });
      const task = new Material({
        title: topics[i][1],
        description: topics[i][2],
        type: 'homework',
        category: 'homework',
        storageProvider: 'private',
        attachment: await pdf(i),
        originalFilename: `Phieu-${i + 1}.pdf`,
        mimeType: 'application/pdf',
        lessonId: lesson._id,
        ownerId,
        order: i,
        dueAt: hour([-12, 24, 72][i]),
        allowLate: true,
      });
      task.url = '/api/materials/' + task._id + '/file';
      await task.save();
      for (const [j, student] of students.entries()) {
        const studentId = student._id;
        if (i < [3, 3, 2, 1, 3, 2][j])
          await LessonProgress.create({
            studentId,
            lessonId: lesson._id,
            classroomId: classId,
            isCompleted: true,
            completedAt: hour(-18),
          });
        const state = ['g-g', 'ggg', 'gr-', '---', 'ggp', '-p-'][j][i];
        if (state === '-') continue;
        await Submission.create({
          lessonId: lesson._id,
          studentId,
          materialId: task._id,
          filename: `Bai-lam-${j + 1}-${i + 1}.pdf`,
          submittedAt: hour(-17 + i * 5),
          content: await pdf(i, student.name, state === 'r'),
          review: state === 'g' ? 'graded' : state === 'r' ? 'redo' : 'pending',
          score: state === 'g' ? 9 : undefined,
          feedback:
            state === 'r'
              ? 'Em bổ sung phần giải thích về yếu tố giới hạn nhé.'
              : state === 'g'
                ? 'Trình bày đúng ý và rõ ràng.'
                : '',
        });
      }
    }
    sample('Bai-lam-quang-hop.pdf', await pdf(1, students[0].name));
    sample('De-on-tap.pdf', await pdf(3));
    sample('Bai-lam-on-tap.pdf', await pdf(3, students[0].name));
  } finally {
    await browser.close();
  }
  server.use((req, res, next) => {
    if (!['127.0.0.1', 'localhost'].includes(req.hostname)) return res.sendStatus(403);
    next();
  });
  server.get(['/', '/demo'], (_, res) => res.type('html').send(landing));
  server.get('/demo/:role', (req, res) => {
    const student = req.params.role === 'student';
    if (!student && req.params.role !== 'teacher') return res.sendStatus(404);
    const destination = student ? '/student/homework' : '/teacher/classes/' + classId + '?progress';
    res.set('Cache-Control', 'no-store').type('html')
      .send(`<!doctype html><meta charset="utf-8"><p>Đang mở lớp học mẫu…</p><script>
      (async()=>{
        await fetch('/api/auth/csrf');
        const token=document.cookie.split('; ').find(c=>c.startsWith('XSRF-TOKEN=')).split('=')[1];
        const response=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json','x-csrf-token':decodeURIComponent(token)},body:JSON.stringify({email:'${student ? students[0].email : teacher.email}',password:'${pass}'})});
        if(response.ok) location.replace('${destination}');else document.querySelector('p').textContent='Không mở được lớp mẫu. Hãy tải lại trang.';
      })();
    </script>`);
  });
  server.use(express.static(dist, { index: false }));
  server.use((req, res, next) => (req.path.startsWith('/api/') ? next() : res.sendFile(join(dist, 'index.html'))));
  server.use(app);
  const http = server.listen(port, '127.0.0.1');
  await once(http, 'listening');
  console.log(`Mở http://127.0.0.1:${port}/demo · Dừng bằng Ctrl+C. Mỗi lần chạy tạo một lớp mới.`);
} catch (error) {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
}
