import { expect, test } from '@playwright/test';

test('teacher and student use independent authenticated browser contexts', async ({ browser }, testInfo) => {
  const teacher = await browser.newContext();
  const student = await browser.newContext();
  const teacherPage = await teacher.newPage();
  const studentPage = await student.newPage();
  await teacherPage.goto('/login');
  await teacherPage.getByLabel('Email').fill('teacher@lumiclass.dev');
  await teacherPage.getByRole('textbox', { name: 'Mật khẩu' }).fill('TeacherDev123!');
  await teacherPage.getByRole('button', { name: /Đăng nhập/ }).click();
  await expect(teacherPage).toHaveURL(/teacher\/dashboard/);
  await expect(teacherPage.getByRole('heading', { name: /Chào Cô Ngô Anh/ })).toBeVisible();
  await teacherPage.screenshot({ path: testInfo.outputPath('teacher-dashboard.png'), fullPage: true });

  await studentPage.goto('/login');
  await studentPage.getByLabel('Email').fill('annhien@lumiclass.dev');
  await studentPage.getByRole('textbox', { name: 'Mật khẩu' }).fill('StudentDev123!');
  await studentPage.getByRole('button', { name: /Đăng nhập/ }).click();
  await expect(studentPage).toHaveURL(/student\/dashboard/);
  await expect(studentPage.getByRole('heading', { name: /Sẵn sàng khám phá sự sống/ })).toBeVisible();
  await studentPage.screenshot({ path: testInfo.outputPath('student-dashboard.png'), fullPage: true });

  await teacher.close();
  await student.close();
});
