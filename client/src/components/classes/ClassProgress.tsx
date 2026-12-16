import { useQuery } from '@tanstack/react-query';
import { ChevronDown, CircleCheck, Download, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../services/api';
import './ClassProgress.css';

type Student = {
  _id: string;
  name: string;
  email: string;
  completed: string[];
  submissions: { id: string; materialId: string; submittedAt: string }[];
};
type Report = {
  lessons: { _id: string; title: string; session: string }[];
  homework: { _id: string; title: string; lessonId: string }[];
  students: Student[];
};

export function ClassProgress({ classId }: { classId: string }) {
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
  const missing = (student: Student) => student.submissions.length < homework.length;
  const done = (student: Student) =>
    lessons.length > 0 && student.completed.length === lessons.length && !missing(student);
  const query = search.trim().toLowerCase();
  const visible = students.filter(
    (student) =>
      [student.name, student.email].some((value) => value.toLowerCase().includes(query)) &&
      (filter === 'all' ||
        (filter === 'missing' ? missing(student) : filter === 'done' ? done(student) : !done(student))),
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
      <p>Hoàn thành khóa học khi học sinh đã đánh dấu đủ các buổi học và nộp đủ bài tập được giao.</p>
      <div className="report-tools">
        <input
          type="search"
          aria-label="Tìm học sinh"
          placeholder="Tìm theo tên hoặc email"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select aria-label="Lọc tiến độ" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="all">Tất cả học sinh ({students.length})</option>
          <option value="missing">Còn thiếu BTVN ({students.filter(missing).length})</option>
          <option value="done">Đã hoàn thành ({students.filter(done).length})</option>
          <option value="pending">Chưa hoàn thành ({students.length - students.filter(done).length})</option>
        </select>
      </div>
      {!students.length ? (
        <p>Khóa học chưa có học sinh.</p>
      ) : !lessons.length ? (
        <p>Chưa có buổi học nào được xuất bản và hiển thị.</p>
      ) : !visible.length ? (
        <p>Không tìm thấy học sinh phù hợp.</p>
      ) : (
        visible.map((student) => (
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
              <span className={missing(student) ? 'report-missing' : ''}>
                {homework.length ? (
                  <>
                    BTVN{' '}
                    <b>
                      {student.submissions.length}/{homework.length}
                    </b>
                  </>
                ) : (
                  'Chưa giao BTVN'
                )}
              </span>
              <b className={done(student) ? 'report-done' : ''}>
                {done(student) ? 'Đã hoàn thành' : 'Chưa hoàn thành'}
              </b>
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
                  {lesson.assignments.map((item) => {
                    const work = student.submissions.find((entry) => entry.materialId === item._id);
                    return (
                      <div key={item._id}>
                        <span>{item.title}</span>
                        {work ? (
                          <a href={`${api.defaults.baseURL}/materials/${item._id}/submissions/${work.id}/file`}>
                            <Download size={14} /> Tải bài · {new Date(work.submittedAt).toLocaleString('vi-VN')}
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
