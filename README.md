# Sinh học cô Ngô Anh

Sinh học cô Ngô Anh hiện chạy trên React + Vite + TypeScript ở `client/` và Express + TypeScript ở `server/`. Các file HTML/CSS/JS thuần trước đây vẫn được giữ ở root như bản fallback để có phương án khôi phục; entry chạy chính là Vite workspace. Dữ liệu nghiệp vụ hiện đi qua Express API và MongoDB; frontend không còn dùng localStorage làm nguồn dữ liệu nghiệp vụ.

## Chạy dự án

```bash
npm install
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:5000/api/health

Seed development thật trên MongoDB local:

```bash
npm run seed:dev --workspace server
```

Tài khoản development (chỉ dùng local, không dùng production):

- Giáo viên: `teacher@lumiclass.dev` / `TeacherDev123!`
- Học sinh: `annhien@lumiclass.dev`, `minhkhang@lumiclass.dev`, `khanhlinh@lumiclass.dev` / `StudentDev123!`

Các lệnh nghiệm thu:

```bash
npm run typecheck
npm run lint
npm run build
npm run test
npm run test:integration --workspace server
npm run test:e2e
```

## Đã migrate

- React Router cho các route teacher/student/auth/system.
- Zustand store gọi API thật; cookie session được backend quản lý. localStorage chỉ còn là file fallback legacy, không được đọc bởi flow React mới.
- Google Drive parser thành utility React, hỗ trợ File ID, hostname, `/view`, `/preview`, `/open?id` và `resourcekey`.
- React Hook Form + Zod cho form bài giảng.
- Lucide React, Framer Motion, Sonner, TanStack Query, Axios dependency-ready.
- Express API skeleton với Helmet, CORS giới hạn origin, health check, controllers/routes/middleware/error handler.
- MongoDB models `User`, `Session`, `Classroom`, `Enrollment`, `Lesson`, `ActivityLog`; Enrollment có unique compound index cho quan hệ nhiều-nhiều.
- CRUD API thật cho lớp học, học sinh, enrollment và bài giảng; dashboard metrics, pagination, khóa/mở khóa và password flows.
- UI responsive với player 16:9, playlist, prev/next, retry, publish/draft, CRUD demo lớp/bài giảng/học sinh.

## Trạng thái backend

API dùng MongoDB/Mongoose. `MONGODB_URI` mặc định cho development là `mongodb://127.0.0.1:27017/lumiclass_dev`; MongoDB Atlas chỉ cần thay biến môi trường.

## NOT TESTED

Khả năng phát video Google Drive thực tế chưa được xác nhận vì workspace chưa có file Drive thử nghiệm được chia sẻ. Cần dùng file không nhạy cảm với quyền “Bất kỳ ai có đường liên kết” để kiểm tra iframe thực tế.

## Demo giao bài và chấm bài trên máy cá nhân

Chạy `npm run demo` từ thư mục gốc sau khi cài các gói npm, MongoDB (`mongod` trong PATH) và Chromium của Playwright (`npx playwright install chromium`). Mở [lớp mẫu](http://127.0.0.1:5190/demo). Hai thẻ giáo viên và học sinh dùng hai địa chỉ khác nhau để giữ phiên đăng nhập riêng trong cùng trình duyệt.

Trang demo có đề, bài làm PDF và hướng dẫn. Thử lọc học sinh thiếu bài, nộp bài quang hợp cho An Nhiên, làm mới tiến độ và chấm bài. Dùng đề ôn tập để thử giao bài riêng. Để xem nhận xét ngay, tải lại thẻ học sinh. Khi phiên đăng nhập hết hạn, mở lại vai từ trang demo.

Demo dùng MongoDB riêng trong thư mục tạm của hệ điều hành. Không dùng tài liệu hoặc dữ liệu học sinh thật. Dừng bằng Ctrl+C. Mỗi lần chạy tạo lớp mẫu mới. Trong demo, tệp đề và bài làm lưu ở máy, tối đa 4 MB mỗi tệp. Trang chọn vai chỉ có trên máy chủ demo.
