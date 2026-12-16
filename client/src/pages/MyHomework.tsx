import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HomeworkSubmission, workStatus } from '../components/lessons/HomeworkSubmission';
import { MaterialPreviewModal } from '../components/common/MaterialPreviewModal';
import { api } from '../services/api';
import { useAppStore } from '../stores/appStore';
import type { LessonMaterial } from '../types';
import '../styles/homework.css';

type Load = {
  courses: { _id: string; name: string }[];
  lessons: { _id: string; title: string; classId: string; session: string }[];
  items: (Omit<LessonMaterial, 'id'> & { _id: string; lessonId: string })[];
};
function useHomework() {
  const user = useAppStore((s) => s.user);
  return useQuery({
    queryKey: ['my-homework', user?.email],
    enabled: user?.role === 'student',
    queryFn: async ({ signal }) => (await api.get<{ data: Load }>('/homework', { signal })).data.data,
    retry: 1,
    gcTime: 0,
    refetchInterval: 60000,
  });
}

export function HomeworkBell() {
  const { data } = useHomework();
  const count = data?.items?.filter(
    (i) => i.submission?.review === 'redo' || (i.reminder && !i.submission),
  ).length;
  return (
    <Link className="icon-btn" aria-label={`Bài tập của tôi, ${count || 0} lời nhắc`} to="/student/homework">
      <Bell size={19} />
      {!!count && <i />}
    </Link>
  );
}

export function MyHomework() {
  const { data, isError, refetch } = useHomework();
  const role = useAppStore((s) => s.user?.role);
  const [course, setCourse] = useState('');
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState<LessonMaterial | null>(null);
  if (role !== 'student') return <div className="empty-state">Mục này dành cho tài khoản học sinh.</div>;
  if (isError)
    return (
      <div className="empty-state">
        <button onClick={() => void refetch()}>Không tải được bài tập. Thử lại</button>
      </div>
    );
  if (!data) return <div className="content-loading">Đang tải bài tập…</div>;
  const items = data.items
    .map((row) => ({ ...row, id: row._id, lesson: data.lessons.find((l) => l._id === row.lessonId)! }))
    .filter((i) => (!course || i.lesson.classId === course) && (!status || workStatus(i) === status))
    .sort((a, b) => priority(a) - priority(b) || (a.dueAt || 'z').localeCompare(b.dueAt || 'z'));
  function priority(item: LessonMaterial) {
    if (item.submission?.review === 'redo' || (!item.submission && item.reminder)) return 0;
    return item.submission ? 2 : 1;
  }
  return (
    <div className="page-wrap hw-page">
      <div className="page-heading">
        <h1>Bài tập của tôi</h1>
      </div>
      <div className="report-tools">
        <select aria-label="Khóa học" value={course} onChange={(e) => setCourse(e.target.value)}>
          <option value="">Tất cả khóa học</option>
          {data.courses.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          {['Chưa nộp bài', 'Quá hạn', 'Đã nộp · Chờ chấm', 'Cần làm lại', 'Đã chấm'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      {!items.length && <div className="empty-state">Không có bài tập phù hợp.</div>}
      {items.map((item) => (
        <article className="homework-item" key={item.id}>
          <div className="hw-heading">
            <div>
              <Link to={`/student/classes/${item.lesson.classId}/lessons/${item.lessonId}`}>
                {data.courses.find((c) => c._id === item.lesson.classId)?.name} · Buổi {item.lesson.session} ·{' '}
                {item.lesson.title}
              </Link>
              <h3>{item.title}</h3>
            </div>
            <button onClick={() => setPreview(item)}>Xem đề bài</button>
          </div>
          <HomeworkSubmission item={item} onSaved={() => setStatus('')} />
        </article>
      ))}
      <MaterialPreviewModal material={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
