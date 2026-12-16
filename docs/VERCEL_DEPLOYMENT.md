# Sinh học cô Ngô Anh · Vercel + MongoDB Atlas

## Kiến trúc

- Vercel project root: repository root.
- Frontend: Vite build tại `client/dist`.
- Backend: Express app export tại `api/index.ts`, được Vercel chạy như một Node.js Function.
- API: `/api/*`, frontend gọi relative URL `/api`.
- Database: MongoDB Atlas qua Mongoose, chỉ backend đọc `MONGODB_URI`.
- Video: Google Drive iframe; không upload hoặc proxy video qua Vercel.

`vercel.json` đặt rewrite `/api/:path*` trước SPA fallback để API không bị chuyển sang `index.html`. Các route React Router còn lại được rewrite về `index.html` để refresh deep-link không trả 404. Vercel hiện khuyến nghị SPA Vite dùng rewrite này và Express được deploy như một Function Node.js. Xem [Vite trên Vercel](https://vercel.com/docs/frameworks/frontend/vite), [Express trên Vercel](https://vercel.com/docs/frameworks/backend/express), [Vercel Functions](https://vercel.com/docs/functions) và [vercel.json](https://vercel.com/docs/project-configuration/vercel-json).

## Kết nối GitHub và Vercel

1. Push repository lên GitHub.
2. Vào Vercel → **Add New Project** → import repository.
3. Để **Root Directory** là repository root, không chọn `client`.
4. Giữ Framework Preset là Vite. `vercel.json` đã khai báo build và output directory.
5. Không chạy `vercel --prod` cho tới khi preview đã được QA.

## Environment Variables

Thêm trong Vercel Project Settings → Environment Variables cho Preview và Production:

```env
MONGODB_URI=mongodb+srv://...
JWT_ACCESS_SECRET=<random-long-secret>
JWT_REFRESH_SECRET=<different-random-long-secret>
CLIENT_URL=https://your-domain.example
NODE_ENV=production
COOKIE_SECURE=true
VITE_API_URL=/api
```

Không commit `.env`. Chỉ `.env.example` được commit.

## MongoDB Atlas

1. Tạo cluster MongoDB Atlas.
2. Tạo database user với quyền tối thiểu cần thiết.
3. Network Access: thêm IP/egress policy phù hợp với môi trường Vercel; không đưa URI vào frontend.
4. Tạo database indexes từ Mongoose khi collection được sử dụng; `Lesson` có index cho owner/class/status/date và `Session` có TTL index.
5. Dùng `MONGODB_URI` trong Vercel, không gọi `mongoose.disconnect()` sau request. `server/src/config/mongo.ts` cache connection và promise trên `globalThis` để tái sử dụng giữa các invocation còn nóng.

## Authentication

- Access và refresh JWT nằm trong HTTP-only cookies.
- `Secure` bật ở production, `SameSite=Lax` phù hợp same-origin.
- Refresh token được hash trong MongoDB, rotation tạo session mới và revoke session cũ.
- Logout revoke refresh session.
- CSRF double-submit token dùng cookie `XSRF-TOKEN` + header `x-csrf-token` cho request ghi.
- Không lưu JWT trong localStorage.

## Khởi tạo tài khoản giáo viên

Giai đoạn hiện tại dùng endpoint đăng ký để tạo tài khoản đầu tiên:

```bash
curl -X POST "$APP_URL/api/auth/register" \
  -H 'Content-Type: application/json' \
  -H 'x-csrf-token: <token-from-/api/auth/csrf>' \
  -d '{"name":"Cô Ngô Anh","email":"teacher@example.com","password":"change-this-password","role":"teacher"}'
```

Production nên khóa public registration hoặc thay bằng admin-only bootstrap sau khi tạo tài khoản đầu tiên.

## Build và kiểm tra preview

```bash
npm install
npm run typecheck
npm run lint
npm run build
npm run test
```

Nếu đã cài Vercel CLI, có thể chạy `vercel build` để kiểm tra cấu hình mà không deploy production. Kiểm tra preview:

- `/login`, `/teacher/dashboard`, `/student/dashboard` khi refresh.
- `/api/health` trả JSON.
- Cookie auth có `HttpOnly`, `Secure` ở production.
- MongoDB Atlas nhận document class/lesson/session.
- Bài giảng draft không hiển thị học sinh.
- Google Drive iframe phát từ Google Drive, không qua backend.

## Custom domain và rollback

Trong Vercel Project → **Settings → Domains**, thêm domain và cập nhật DNS theo hướng dẫn Vercel. Sau khi production đã ổn định, rollback bằng **Deployments → deployment trước đó → Promote to Production**. Không xóa deployment cũ trước khi xác nhận rollback.

## Trạng thái hiện tại

- PASS: Vercel config, SPA/API rewrite, Express export boundary, Mongo connection cache, cookie/JWT/CSRF code path, build/typecheck/test.
- NOT TESTED: kết nối MongoDB Atlas thật, JWT cookie trên domain production, phát video Google Drive với file được share thật, `vercel build` nếu CLI chưa được cài.
- BLOCKED: chưa deploy production theo yêu cầu người dùng.
