import { useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { api, primeCsrf } from '../../services/api';
import { uploadMaterial } from '../../services/uploadMaterial';
import { parseDriveUrl } from '../../utils/drive';
import { MaterialPreviewModal } from '../common/MaterialPreviewModal';
import type { Report, Student } from './ClassProgress';

type Task = Report['homework'][number];
type Work = Student['submissions'][number];
type Reload = () => Promise<unknown>;
export const assigned = (task: Task, student: Student) =>
  !task.assignedTo?.length || task.assignedTo.includes(student._id);
const message = (err: unknown) =>
  axios.isAxiosError(err)
    ? err.response?.data?.error || 'Không lưu được. Hãy kiểm tra và thử lại.'
    : err instanceof Error
      ? err.message
      : 'Không lưu được.';
const localDate = (date?: string | null) => {
  if (!date) return '';
  const d = new Date(date);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function Editor({
  task,
  report,
  close,
  reload,
}: {
  task?: Task;
  report: Report;
  close: () => void;
  reload: Reload;
}) {
  const initial = new URLSearchParams(location.search).get('homework');
  const [lesson, setLesson] = useState(
    task?.lessonId || report.lessons.find((l) => l._id === initial)?._id || report.lessons[0]?._id,
  );
  const [ids, setIds] = useState(() =>
    (task?.assignedTo || []).filter((id) => report.students.some((student) => student._id === id)),
  );
  const [all, setAll] = useState(!task?.assignedTo?.length);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState(false);
  const [query, setQuery] = useState('');
  return (
    <form
      className="hw-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const values = new FormData(e.currentTarget);
        const due = String(values.get('due'));
        if (!all && !ids.length) return toast.error('Chọn ít nhất một học sinh.');
        const payload = {
          title: String(values.get('title')).trim(),
          description: String(values.get('description')).trim(),
          assignedTo: all ? [] : ids,
          dueAt: due ? new Date(due).toISOString() : null,
          allowLate: values.has('late'),
        };
        if (payload.title.length < 2) return toast.error('Tên bài cần ít nhất 2 ký tự.');
        setBusy(true);
        try {
          await primeCsrf();
          if (task) await api.patch(`/materials/${task._id}`, payload);
          else {
            let source;
            if (upload) {
              const file = values.get('file') as File;
              if (!file.size || !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type))
                throw new Error('Chọn PDF, JPG hoặc PNG.');
              const sig = await api.post('/materials/upload-signature').catch((error) => {
                if (axios.isAxiosError(error) && error.response?.status === 503) return null;
                throw error;
              });
              if (!sig) {
                if (file.size > 4 * 1024 * 1024) throw new Error('Chọn tệp tối đa 4 MB hoặc dùng Google Drive.');
                const body = new FormData();
                body.append('assignment', JSON.stringify(payload));
                body.append('file', file);
                await api.post(`/lessons/${lesson}/homework-file`, body, {
                  headers: { 'Content-Type': 'multipart/form-data' },
                });
              } else {
                const { result, resourceType } = await uploadMaterial(file, sig.data.data);
                source = {
                  storageProvider: 'cloudinary',
                  url: result.secure_url,
                  externalUrl: result.secure_url,
                  cloudinaryPublicId: result.public_id,
                  resourceType,
                  originalFilename: file.name,
                  fileSize: file.size,
                  mimeType: file.type,
                  pageCount: result.pages || 0,
                };
              }
            } else {
              const url = String(values.get('link')).trim();
              const drive = parseDriveUrl(url);
              if (!drive.valid) throw new Error(drive.message);
              source = { storageProvider: 'google_drive', url, externalUrl: url, driveFileId: drive.fileId };
            }
            if (source)
              await api.post(`/lessons/${lesson}/materials`, {
                ...payload,
                ...source,
                type: 'homework',
                category: 'homework',
              });
          }
          toast.success(task ? 'Đã cập nhật bài tập.' : 'Đã giao bài tập.');
          close();
          await reload();
        } catch (err) {
          toast.error(message(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>{task ? 'Sửa bài tập' : 'Giao bài tập'}</h3>
      <label>
        Buổi học
        <select disabled={!!task} value={lesson} onChange={(e) => setLesson(e.target.value)}>
          {report.lessons.map((l) => (
            <option key={l._id} value={l._id}>
              Buổi {l.session} · {l.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        Tên bài tập
        <input name="title" required defaultValue={task?.title} minLength={2} maxLength={200} />
      </label>
      <label>
        Hướng dẫn
        <textarea name="description" defaultValue={task?.description} maxLength={3000} />
      </label>
      {!task && (
        <>
          <label>
            Nguồn đề bài
            <select value={upload ? 'file' : 'drive'} onChange={(e) => setUpload(e.target.value === 'file')}>
              <option value="drive">Google Drive</option>
              <option value="file">Tải tệp lên</option>
            </select>
          </label>
          {upload ? (
            <label>
              PDF, JPG hoặc PNG
              <input required type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" />
            </label>
          ) : (
            <label>
              Link Google Drive
              <input name="link" type="url" required />
            </label>
          )}
        </>
      )}
      <label>
        Hạn nộp (để trống nếu không giới hạn)
        <input type="datetime-local" name="due" defaultValue={localDate(task?.dueAt)} />
      </label>
      <label>
        <input type="checkbox" name="late" defaultChecked={task?.allowLate ?? true} /> Cho phép nộp muộn
      </label>
      <label>
        Giao cho
        <select value={all ? 'all' : 'some'} onChange={(e) => setAll(e.target.value === 'all')}>
          <option value="all">Cả lớp</option>
          <option value="some">Chọn học sinh</option>
        </select>
      </label>
      {!all && (
        <>
          <input
            type="search"
            placeholder="Tìm tên hoặc email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="hw-recipients">
            {report.students
              .filter((s) => (s.name + ' ' + s.email).toLowerCase().includes(query.toLowerCase()))
              .map((s) => (
                <label key={s._id}>
                  <input
                    type="checkbox"
                    checked={ids.includes(s._id)}
                    onChange={(e) => setIds(e.target.checked ? [...ids, s._id] : ids.filter((id) => id !== s._id))}
                  />
                  {s.name} · {s.email}
                </label>
              ))}
          </div>
          <span>Đã chọn {ids.length} học sinh</span>
        </>
      )}
      <div className="hw-actions">
        <button className="primary-btn" disabled={busy}>
          {busy ? 'Đang lưu…' : task ? 'Lưu thay đổi' : 'Giao bài'}
        </button>
        <button type="button" disabled={busy} onClick={close}>
          Hủy
        </button>
      </div>
    </form>
  );
}

function Review({ task, work, reload }: { task: Task; work: Work; reload: Reload }) {
  const [score, setScore] = useState(String(work.score ?? ''));
  const [feedback, setFeedback] = useState(work.feedback || '');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState('');
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const path = `/materials/${task._id}/submissions/${work.id}`;
  async function save(review: 'graded' | 'redo') {
    if (review === 'graded' && (!score || Number(score) < 0 || Number(score) > 10))
      return toast.error('Nhập điểm từ 0 đến 10.');
    setBusy(true);
    try {
      await primeCsrf();
      await api.patch(path + '/review', {
        submittedAt: work.submittedAt,
        review,
        feedback,
        score: review === 'graded' ? Number(score) : undefined,
      });
      await reload();
      toast.success(review === 'graded' ? 'Đã lưu điểm và nhận xét.' : 'Đã mở lại bài cho học sinh.');
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="hw-review">
      <summary>
        {work.review === 'graded'
          ? `Đã chấm · ${work.score}/10`
          : work.review === 'redo'
            ? 'Cần làm lại'
            : 'Chấm bài'}{' '}
        · {new Date(work.submittedAt).toLocaleString('vi-VN')}
        {task.dueAt && work.submittedAt > task.dueAt ? ' · Nộp muộn' : ''}
      </summary>
      <div className="hw-actions">
        <a href={api.defaults.baseURL + path + '/file'}>Tải {work.filename}</a>
        <button
          onClick={async () => {
            if (preview) return setPreview('');
            try {
              const { data } = await api.get(path + '/file', { responseType: 'blob' });
              const type = /\.pdf$/i.test(work.filename)
                ? 'application/pdf'
                : /\.png$/i.test(work.filename)
                  ? 'image/png'
                  : 'image/jpeg';
              setPreview(URL.createObjectURL(new Blob([data], { type })));
            } catch {
              toast.error('Không mở được bài. Hãy thử tải tệp.');
            }
          }}
        >
          {preview ? 'Đóng bản xem' : 'Xem bài'}
        </button>
      </div>
      {preview &&
        (/\.pdf$/i.test(work.filename) ? (
          <iframe title="Bài làm" src={preview} />
        ) : (
          <img alt="Bài làm" src={preview} />
        ))}
      <label>
        Điểm / 10
        <input
          type="number"
          min={0}
          max={10}
          step="any"
          value={score}
          onChange={(e) => setScore(e.target.value)}
        />
      </label>
      <label>
        Nhận xét
        <textarea maxLength={3000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
      </label>
      <div className="hw-actions">
        <button className="primary-btn" disabled={busy} onClick={() => save('graded')}>
          Lưu điểm
        </button>
        <button disabled={busy} onClick={() => save('redo')}>
          Yêu cầu làm lại
        </button>
      </div>
    </details>
  );
}

function TaskRow({ task, report, reload }: { task: Task; report: Report; reload: Reload }) {
  const [edit, setEdit] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState(false);
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const lesson = report.lessons.find((l) => l._id === task.lessonId)!;
  const overdue = !!task.dueAt && Date.parse(task.dueAt) < Date.now();
  const rows = report.students
    .filter((s) => assigned(task, s))
    .map((student) => {
      const work = student.submissions.find((w) => w.materialId === task._id);
      const status = work ? work.review || 'pending' : overdue ? 'late' : 'missing';
      return { student, work, status };
    });
  const missing = rows.filter((r) => !r.work || r.status === 'redo');
  const count = rows.filter((row) => row.work).length;
  const redo = rows.filter((row) => row.status === 'redo').length;
  const toRemind = missing.filter((row) => !task.reminded?.includes(row.student._id));
  const visible = rows.filter(
    ({ student, status }) =>
      (!filter || status === filter) &&
      (student.name + ' ' + student.email).toLowerCase().includes(query.toLowerCase()),
  );
  async function remind(studentIds: string[]) {
    setBusy(true);
    try {
      await primeCsrf();
      const result = await api.post(`/materials/${task._id}/reminders`, { studentIds });
      toast.success(`Đã nhắc ${result.data.count} học sinh trong ứng dụng.`);
      await reload();
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="hw-task" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        <span>
          <b>{task.title}</b>
          <small>
            Buổi {lesson.session} · {lesson.title}
          </small>
        </span>
        <span>
          {task.dueAt ? new Date(task.dueAt).toLocaleString('vi-VN') : 'Không có hạn'}
          <small>
            {overdue && !task.allowLate ? 'Đã đóng' : task.assignedTo?.length ? 'Giao riêng' : 'Cả lớp'}
          </small>
        </span>
        <span>
          {count}/{rows.length} đã nộp · {rows.length - count} chưa nộp
          <small>
            {rows.filter((r) => r.status === 'pending').length} chờ chấm{redo > 0 && ` · ${redo} cần làm lại`}
          </small>
        </span>
        <span>
          {rows.length ? Math.round((count / rows.length) * 100) : 0}% ▾
          <progress aria-label="Tỷ lệ đã nộp" value={count} max={rows.length || 1} />
        </span>
      </summary>
      {!expanded ? null : edit ? (
        <Editor task={task} report={report} reload={reload} close={() => setEdit(false)} />
      ) : (
        <>
          <p className="hw-text">{task.description}</p>
          <div className="hw-actions">
            <button onClick={() => setPreview(true)}>Xem đề bài</button>
            <button onClick={() => setEdit(true)}>Sửa bài tập</button>
            {toRemind.length > 0 && (
              <button disabled={busy} onClick={() => remind(toRemind.map((r) => r.student._id))}>
                Nhắc tất cả ({toRemind.length})
              </button>
            )}
          </div>
          <div className="report-tools">
            <input
              placeholder="Tìm học sinh"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select aria-label="Lọc bài nộp" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Tất cả học sinh</option>
              <option value="missing">Chưa nộp</option>
              <option value="late">Quá hạn</option>
              <option value="pending">Chờ chấm</option>
              <option value="graded">Đã chấm</option>
              <option value="redo">Cần làm lại</option>
            </select>
          </div>
          {!visible.length && <p>Không có học sinh phù hợp.</p>}
          {visible.map(({ student, work, status }) => (
            <div key={student._id} className="hw-student">
              <span>
                <b>{student.name}</b>
                <small>{student.email}</small>
              </span>
              <div>
                {work ? (
                  <Review
                    key={work.submittedAt + work.review + work.score + work.feedback}
                    task={task}
                    work={work}
                    reload={reload}
                  />
                ) : (
                  <span className="report-missing">{overdue ? 'Quá hạn' : 'Chưa nộp'}</span>
                )}
                {(!work || status === 'redo') && (
                  <button
                    disabled={busy || task.reminded?.includes(student._id)}
                    onClick={() => remind([student._id])}
                  >
                    {task.reminded?.includes(student._id) ? 'Đã nhắc' : 'Nhắc nộp'}
                  </button>
                )}
              </div>
            </div>
          ))}
          {preview && (
            <MaterialPreviewModal material={{ ...task, id: task._id }} onClose={() => setPreview(false)} />
          )}
        </>
      )}
    </details>
  );
}

export function HomeworkManager({ report, reload }: { report: Report; reload: Reload }) {
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).has('homework'));
  const [lessonId, setLessonId] = useState('');
  const [search, setSearch] = useState('');
  const tasks = report.homework.filter(
    (task) =>
      (!lessonId || task.lessonId === lessonId) && task.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <section className="class-report hw-manager">
      <header>
        <h2>Quản lý BTVN</h2>
        <div className="hw-actions">
          <button onClick={() => void reload()}>Làm mới</button>
          {!open && !!report.lessons.length && (
            <button className="primary-btn" onClick={() => setOpen(true)}>
              Giao bài tập
            </button>
          )}
        </div>
      </header>
      {!report.lessons.length ? (
        <p>Hãy xuất bản buổi học trước khi giao bài.</p>
      ) : (
        open && <Editor report={report} close={() => setOpen(false)} reload={reload} />
      )}
      {!report.homework.length && !open && <p>Chưa có bài tập nào được giao.</p>}
      {report.homework.length > 0 && (
        <div className="report-tools">
          <input
            type="search"
            placeholder="Tìm tên bài tập"
            aria-label="Tìm tên bài tập"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select aria-label="Lọc theo buổi" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
            <option value="">Tất cả buổi học</option>
            {report.lessons.map((l) => (
              <option key={l._id} value={l._id}>
                Buổi {l.session} · {l.title}
              </option>
            ))}
          </select>
        </div>
      )}
      {!tasks.length && !!report.homework.length && <p>Không tìm thấy bài tập phù hợp.</p>}
      {tasks.map((task) => (
        <TaskRow key={task._id} task={task} report={report} reload={reload} />
      ))}
    </section>
  );
}
