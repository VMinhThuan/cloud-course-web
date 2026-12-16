import { expect, test } from '@playwright/test';

test('switch videos and preview lesson resources from the curriculum', async ({ page, isMobile }) => {
  const lesson = { _id: 'l1', classId: 'c1', title: 'Quang hợp', session: '02', status: 'published' };
  const drive = (id: string) => `https://drive.google.com/file/d/drive-file-${id}/view`;
  const responses: Record<string, unknown> = {
    '/auth/me': { user: { name: 'Học sinh', role: 'student', email: 'student@example.com' } },
    '/classes': { data: [{ _id: 'c1', name: 'Sinh học' }] },
    '/lessons': { data: [lesson] },
    '/classes/c1/timeline': { data: {
      course: { name: 'Sinh học' }, progress: { completed: 0, total: 1, percentage: 0 }, ungrouped: [],
      chapters: [{ _id: 'ch1', title: 'Chương 1', lessons: [lesson], completed: 0, total: 1 }],
    } },
    '/lessons/l1/videos': { data: [
      { _id: 'v1', title: 'Video bài giảng', originalUrl: drive('v1') },
      { _id: 'v2', title: 'Video giải bài tập', originalUrl: drive('v2') },
    ] },
    '/lessons/l1/materials': { data: [
      { _id: 'm1', title: 'Sơ đồ quang hợp', type: 'lesson', externalUrl: drive('m1') },
      { _id: 'm2', title: 'Phiếu luyện tập', type: 'homework', externalUrl: drive('m2') },
    ] },
  };
  await page.route('https://drive.google.com/**', route => route.fulfill({ body: '' }));
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname.slice(4);
    return route.fulfill({ json: responses[path] ?? {} });
  });
  await page.goto('/student/classes/c1/lessons/l1');
  const frame = page.locator('.learning-player iframe');
  const outline = page.locator('.lesson-outline:visible');
  const openOutline = async () => {
    if (isMobile) await page.getByRole('button', { name: 'Danh sách bài học' }).click();
  };
  await expect(frame).toHaveAttribute('src', /drive-file-v1\/preview/);
  await expect(page.getByText('Đang xem')).toHaveCount(1);
  const opened = page.waitForRequest('**/videos/v2/open');
  await page.locator('.video-list-row').filter({ hasText: 'Video giải bài tập' }).click();
  await expect(frame).toHaveAttribute('src', /drive-file-v2\/preview/);
  await opened;
  await expect(page.locator('.video-list-row.is-selected')).toHaveText(/Video giải bài tập/);
  await openOutline();
  await expect(outline.locator('[aria-current=true]')).toHaveText(/Video giải bài tập/);
  await outline.getByText('Video bài giảng', { exact: false }).click();
  await expect(frame).toHaveAttribute('src', /drive-file-v1\/preview/);
  for (const title of ['Phiếu luyện tập', 'Sơ đồ quang hợp']) {
    await openOutline();
    await outline.getByText(title).click();
    await expect(page.locator('.pdf-preview-title h2')).toHaveText(title);
    await page.getByLabel('Đóng xem trước').click();
  }
});
