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
    await expect(second).toContainText('Đã hoàn thành');
    await expect(first).toContainText('Chưa nộp bài');
    await page.reload();
    await tab.click();
    await expect(first).toContainText('Chưa nộp bài');
    await expect(second).toContainText('Đã hoàn thành');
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
        homework: [{ _id: 'm1', lessonId: 'l1', title: 'Đề A' }],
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
});
