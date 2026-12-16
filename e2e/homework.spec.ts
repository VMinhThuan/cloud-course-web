import { expect, test, type BrowserContext } from '@playwright/test';

async function login(context: BrowserContext, email: string, password: string) {
  await context.request.get('/api/auth/csrf');
  const token = (await context.cookies()).find((cookie) => cookie.name === 'XSRF-TOKEN')!;
  const headers = { 'x-csrf-token': decodeURIComponent(token.value) };
  const response = await context.request.post('/api/auth/login', { headers, data: { email, password } });
  expect(response.ok()).toBeTruthy();
  return headers;
}

test('submit only the chosen homework and keep it after reload', async ({ page, browser, baseURL }) => {
  await page.route('https://drive.google.com/**', (route) => route.fulfill({ body: '' }));
  await login(page.context(), 'annhien@lumiclass.dev', 'StudentDev123!');
  const classId = (await (await page.request.get('/api/classes')).json()).data[0]._id;
  const teacher = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const headers = await login(teacher, 'teacher@lumiclass.dev', 'TeacherDev123!');
  const create = async (path: string, data: object) => {
    const response = await teacher.request.post(path, { headers, data });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data._id;
  };
  const lesson = await create('/api/lessons', {
    classId,
    title: 'Bài thử nộp',
    date: '2026-01-01',
    session: '01',
    status: 'published',
  });
  const ids: string[] = [];
  try {
    for (const title of ['Đề A', 'Đề B']) {
      ids.push(
        await create(`/api/lessons/${lesson}/materials`, {
          title,
          category: 'homework',
          type: 'homework',
          url: 'https://drive.google.com/file/d/drive-file-test/view',
        }),
      );
    }
    await page.goto(`/student/classes/${classId}/lessons/${lesson}`);
    const tab = page.locator('.learning-tabs').getByText('Bài tập về nhà');
    await tab.click();
    const first = page.getByRole('group', { name: 'Nộp bài cho Đề A' });
    const second = page.getByRole('group', { name: 'Nộp bài cho Đề B' });
    const buffer = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    );
    await second.locator('input').setInputFiles({ name: 'Bài làm.png', mimeType: 'image/png', buffer });
    await expect(second).toContainText('Chưa nộp bài');
    await second.getByRole('button', { name: 'Nộp bài' }).click();
    await expect(second).toContainText('Chờ chấm');
    await expect(first).toContainText('Chưa nộp bài');
    await page.reload();
    await tab.click();
    await expect(first).toContainText('Chưa nộp bài');
    await expect(second).toContainText('Chờ chấm');
    const href = await second.getByRole('link', { name: 'Bài làm.png' }).getAttribute('href');
    expect(href).toContain(`/materials/${ids[1]}/`);
    const manager = await teacher.newPage();
    await manager.goto(`/teacher/lessons/${lesson}/edit`);
    const group = manager.locator('.resource-list-builder > div').filter({ hasText: 'Đề B' });
    await expect(group.locator('summary')).toBeVisible();
    await group.locator('summary').click();
    await expect(group.getByRole('link', { name: 'Bài làm.png' })).toHaveAttribute('href', href!);
    await manager.goto(`/teacher/classes/${classId}`);
    await manager.getByRole('tab', { name: 'Tiến độ & BTVN' }).click();
    await manager.getByLabel('Lọc tiến độ').selectOption('missing');
    await manager.getByLabel('Tìm học sinh', { exact: true }).fill('annhien@lumiclass.dev');
    const report = manager.locator('.class-report details');
    await expect(report).toHaveCount(1);
    await expect(report.locator('summary')).toContainText('Chưa hoàn thành');
    await report.locator('summary').click();
    await expect(report.locator(`a[href="${href}"]`)).toBeVisible();
    await expect(report.getByText('Chưa nộp').first()).toBeVisible();
    expect((await (await teacher.request.get(href!)).body()).equals(buffer)).toBeTruthy();
    await manager.getByRole('tab', { name: 'Quản lý BTVN' }).click();
    await manager.getByRole('button', { name: 'Giao bài tập' }).click();
    const editor = manager.locator('.hw-editor');
    const title = 'Thực hành ' + lesson;
    await editor.getByLabel('Buổi học').selectOption(lesson);
    await editor.getByLabel('Tên bài tập').fill(title);
    await editor.getByLabel('Hướng dẫn').fill('Làm câu 1');
    await editor.getByLabel('Link Google Drive').fill('https://drive.google.com/file/d/drive-file-task/view');
    await editor.getByLabel('Giao cho').selectOption('some');
    await editor.getByLabel(/annhien@/).check();
    const added = manager.waitForResponse(
      (response) => response.url().endsWith('/' + lesson + '/materials') && response.request().method() === 'POST',
    );
    await editor.getByRole('button', { name: 'Giao bài' }).click();
    ids.push((await (await added).json()).data._id);
    const task = manager.locator('.hw-task').filter({ hasText: title });
    await task.locator('summary').first().click();
    await task.getByRole('button', { name: 'Nhắc nộp' }).click();
    await expect(task).toContainText('Đã nhắc');
    await page.goto('/student/homework');
    const personal = page.getByRole('group', { name: 'Nộp bài cho ' + title });
    await expect(personal).toContainText('Giáo viên nhắc');
    await personal.locator('input').setInputFiles({ name: 'bai.png', mimeType: 'image/png', buffer });
    await personal.getByRole('button', { name: 'Nộp bài' }).click();
    await expect(personal).toContainText('Chờ chấm');
    await manager.getByRole('button', { name: 'Làm mới' }).click();
    await expect(task.locator('.hw-review summary')).toBeVisible();
    await task.locator('.hw-review summary').click();
    await task.getByLabel('Điểm / 10').fill('8.5');
    await task.getByLabel('Nhận xét').fill('Trình bày tốt');
    await task.getByRole('button', { name: 'Lưu điểm' }).click();
    await expect(task).toContainText('8.5/10');
    await page.reload();
    await expect(personal).toContainText('Trình bày tốt');
    await expect(personal).toContainText('8.5/10');
    await task.locator('.hw-review summary').click();
    await task.getByRole('button', { name: 'Xem bài' }).click();
    await expect(task.getByAltText('Bài làm')).toBeVisible();
    await task.getByLabel('Nhận xét').fill('Bổ sung câu 2');
    await task.getByRole('button', { name: 'Yêu cầu làm lại' }).click();
    await expect(task.locator('.hw-review summary')).toContainText('Cần làm lại');
    await page.reload();
    await expect(personal).toContainText('Bổ sung câu 2');
    await personal.locator('input').setInputFiles({ name: 'ban-sua.png', mimeType: 'image/png', buffer });
    await personal.getByRole('button', { name: 'Nộp lại' }).click();
    await expect(personal).toContainText('Chờ chấm');
    await expect(personal).not.toContainText('8.5/10');
    await expect(personal).toContainText('ban-sua.png');
  } finally {
    for (const id of ids) await teacher.request.delete(`/api/materials/${id}`, { headers });
    await teacher.request.delete(`/api/lessons/${lesson}`, { headers });
    await teacher.close();
  }
});

test('course completion requires both lessons and homework', async ({ page }) => {
  const responses: Record<string, unknown> = {
    '/auth/me': { user: { name: 'Giáo viên', role: 'teacher', email: 'teacher@example.com' } },
    '/classes': { data: [{ _id: 'c1', name: 'Sinh học' }] },
    '/classes/c1/timeline': { data: { chapters: [], ungrouped: [] } },
    '/classes/c1/progress': {
      data: {
        lessons: [{ _id: 'l1', title: 'Quang hợp', session: '01' }],
        homework: [
          { _id: 'm1', lessonId: 'l1', title: 'Đề A' },
          { _id: 'm2', lessonId: 'l1', title: 'Đề riêng', assignedTo: ['2'] },
        ],
        students: ['An', 'Bình', 'Chi'].map((name, i) => ({
          _id: String(i),
          name,
          email: `student${i}@example.com`,
          completed: i === 1 ? [] : ['l1'],
          submissions: i === 2 ? [] : [{ id: String(i), materialId: 'm1', submittedAt: '2026-01-01' }],
        })),
      },
    },
  };
  await page.route('**/api/**', (route) =>
    route.fulfill({
      json: responses[new URL(route.request().url()).pathname.slice(4)] ?? { data: [] },
    }),
  );
  await page.goto('/teacher/classes/c1');
  await page.getByRole('tab', { name: 'Tiến độ & BTVN' }).click();
  await page.getByLabel('Lọc tiến độ').selectOption('done');
  const rows = page.locator('.class-report summary');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('student0@example.com');
  await page.getByLabel('Lọc tiến độ').selectOption('missing');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('student2@example.com');
  await expect(rows).toContainText('0/2');
});

test('teacher assigns an image with a closed deadline using simulated cloud storage', async ({ page }) => {
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  );
  const tasks: object[] = [];
  const responses: Record<string, unknown> = {
    '/auth/me': { user: { name: 'Giáo viên', role: 'teacher', email: 'teacher@example.com' } },
    '/classes': { data: [{ _id: 'c1', name: 'Sinh học' }] },
    '/classes/c1/timeline': { data: { chapters: [], ungrouped: [] } },
    '/classes/c1/progress': {
      data: { lessons: [{ _id: 'l1', title: 'Quang hợp', session: '01' }], homework: tasks, students: [] },
    },
    '/materials/upload-signature': {
      data: {
        uploadUrl: 'https://upload.example.test/file',
        apiKey: 'test',
        timestamp: 1,
        signature: 'test',
        folder: 'test',
      },
    },
  };
  await page.route('https://upload.example.test/file', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { secure_url: 'https://example.test/de.png', public_id: 'test' },
    }),
  );
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice(4);
    if (path === '/lessons/l1/materials')
      tasks.push({ ...route.request().postDataJSON(), _id: 'm1', lessonId: 'l1' });
    if (path === '/materials/m1/file') return route.fulfill({ body: image, contentType: 'image/png' });
    return route.fulfill({ json: responses[path] ?? { data: [] } });
  });
  await page.goto('/teacher/classes/c1?homework=l1');
  const form = page.locator('.hw-editor');
  await expect(form).toBeVisible();
  await form.getByLabel('Tên bài tập').fill('Đề ảnh');
  await form.getByLabel('Nguồn đề bài').selectOption('file');
  await form.locator('input[type=file]').setInputFiles({ name: 'de.png', mimeType: 'image/png', buffer: image });
  await form.getByLabel('Hạn nộp').fill('2020-01-01T08:30');
  await form.getByLabel('Cho phép nộp muộn').uncheck();
  await form.getByRole('button', { name: 'Giao bài' }).click();
  const task = page.locator('.hw-task');
  await expect(task).toContainText('Đã đóng');
  await task.locator('summary').click();
  await task.getByRole('button', { name: 'Xem đề bài' }).click();
  await expect(page.getByAltText('Đề ảnh')).toBeVisible();
});
