import type { Evaluation } from '../../types';
import { HomeworkManager, assigned } from './HomeworkManager';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, CircleCheck, Download, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../services/api';
import './ClassProgress.css';

export type Student = {
  _id: string;
  name: string;
  email: string;
  completed: string[];
  submissions: (Evaluation & { id: string; materialId: string; submittedAt: string; filename: string })[];
};
export type Report = {
  lessons: { _id: string; title: string; session: string }[];
  homework: {
    _id: string;
    title: string;
    lessonId: string;
    description?: string;
    assignedTo?: string[];
    reminded?: string[];
    dueAt?: string | null;
    allowLate?: boolean;
    url: string;
    originalFilename?: string;
  }[];
  students: Student[];
};

export function ClassProgress({ classId, manage = false }: { classId: string; manage?: boolean }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['class-progress', classId],
    queryFn: async ({ signal }) =>
      (await api.get<{ data: Report }>(`/classes/${classId}/progress`, { signal })).data.data,
    gcTime: 0,
    retry: 1,
  });
  if (isError)
    return (
      <div className="empty-state">
        Không tải được tiến độ. <button onClick={() => void refetch()}>Thử lại</button>
      </div>
    );
  if (!data) return <div className="content-loading">Đang tải tiến độ học sinh…</div>;
  const { lessons, homework, students } = data;
  if (manage) return <HomeworkManager report={data} reload={refetch} />;
  const rows = students.map((student) => {
    const work = new Map(student.submissions.map((item) => [item.materialId, item]));
    const required = homework.filter((item) => assigned(item, student));
    const count = required.filter((item) => {
      const submission = work.get(item._id);
      return submission && submission.review !== 'redo';
    }).length;
    const missing = count < required.length;
    const done = lessons.length > 0 && student.completed.length === lessons.length && !missing;
    return { student, work, total: required.length, count, missing, done };
  });
  const completed = rows.filter((row) => row.done).length;
  const filters = [
    { key: 'all', label: 'Tất cả học sinh', count: rows.length },
    { key: 'done', label: 'Đã hoàn thành', count: completed },
    { key: 'pending', label: 'Chưa hoàn thành', count: rows.length - completed },
    { key: 'missing', label: 'Còn thiếu BTVN', count: rows.filter((row) => row.missing).length },
  ];
  const query = search.trim().toLowerCase();
  const visible = rows.filter(
    ({ student, done, missing }) =>
      [student.name, student.email].some((value) => value.toLowerCase().includes(query)) &&
      (filter === 'all' || (filter === 'missing' ? missing : filter === 'done' ? done : !done)),
  );
  const sections = lessons.map((lesson) => ({
    ...lesson,
    assignments: homework.filter((item) => item.lessonId === lesson._id),
  }));
  return (
    <section className="class-report">
      <header>
        <h2>Tiến độ học sinh</h2>
        <button disabled={isFetching} onClick={() => void refetch()}>
          <RefreshCw size={15} /> {isFetching ? 'Đang cập nhật…' : 'Làm mới'}
        </button>
      </header>
      <div className="progress-filters">
        {filters.map((item) => (
          <button key={item.key} aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}>
            <strong>{item.count}</strong>
            {item.label}
          </button>
        ))}
      </div>
      <p>
        Hoàn thành khi đã đánh dấu đủ buổi và nộp đủ bài. Bài chờ chấm được tính, bài cần làm lại phải nộp bản sửa.
      </p>
      <div className="report-tools">
        <input
          type="search"
          aria-label="Tìm học sinh"
          placeholder="Tìm theo tên hoặc email"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select aria-label="Lọc tiến độ" value={filter} onChange={(event) => setFilter(event.target.value)}>
          {filters.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label} ({item.count})
            </option>
          ))}
        </select>
      </div>
      {!students.length ? (
        <p>Khóa học chưa có học sinh.</p>
      ) : !lessons.length ? (
        <p>Chưa có buổi học nào được xuất bản và hiển thị.</p>
      ) : !visible.length ? (
        <p>Không tìm thấy học sinh phù hợp.</p>
      ) : (
        visible.map(({ student, work: byTask, total, count, done, missing }) => (
          <details key={student._id}>
            <summary>
              <span>
                <b>{student.name}</b>
                <small>{student.email}</small>
              </span>
              <span>
                Buổi học{' '}
                <b>
                  {student.completed.length}/{lessons.length}
                </b>
              </span>
              <span className={missing ? 'report-missing' : ''}>
                {total ? (
                  <>
                    BTVN{' '}
                    <b>
                      {count}/{total}
                    </b>
                  </>
                ) : (
                  'Chưa giao BTVN'
                )}
              </span>
              <b className={done ? 'report-done' : ''}>{done ? 'Đã hoàn thành' : 'Chưa hoàn thành'}</b>
              <ChevronDown size={17} />
            </summary>
            <div className="report-detail">
              {sections.map((lesson) => (
                <div key={lesson._id}>
                  <div>
                    <b>
                      Buổi {lesson.session} · {lesson.title}
                    </b>
                    {student.completed.includes(lesson._id) ? (
                      <span className="report-done">
                        <CircleCheck size={14} /> Đã học
                      </span>
                    ) : (
                      <span>Chưa đánh dấu</span>
                    )}
                  </div>
                  {lesson.assignments
                    .filter((item) => assigned(item, student))
                    .map((item) => {
                      const work = byTask.get(item._id);
                      return (
                        <div key={item._id}>
                          <span>{item.title}</span>
                          {work ? (
                            <a href={`${api.defaults.baseURL}/materials/${item._id}/submissions/${work.id}/file`}>
                              <Download size={14} /> Tải bài ·{' '}
                              {work.review === 'redo'
                                ? 'Cần làm lại'
                                : work.score != null
                                  ? `${work.score}/10`
                                  : 'Chờ chấm'}{' '}
                              · {new Date(work.submittedAt).toLocaleString('vi-VN')}
                            </a>
                          ) : (
                            <span className="report-missing">Chưa nộp</span>
                          )}
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          </details>
        ))
      )}
    </section>
  );
}
