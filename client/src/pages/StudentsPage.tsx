import axios from 'axios';
import { Lock, MoreHorizontal, Search, Unlock, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { useAppStore } from '../stores/appStore';

export function StudentsPage() {
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', classIds: [] as string[] });
  const { students, classes, createStudent, toggleStudent, enrollStudent, removeStudentFromClass } = useAppStore();
  const filtered = students.filter((item) => `${item.name} ${item.email}`.toLowerCase().includes(query.toLowerCase()));

  const create = async () => {
    const name = form.name.trim();
    const email = form.email.trim();
    if (name.length < 2) {
      toast.error('Họ và tên cần ít nhất 2 ký tự.');
      return;
    }
    if (!email.includes('@')) {
      toast.error('Vui lòng nhập email hợp lệ.');
      return;
    }
    if (form.password.length < 8) {
      toast.error('Mật khẩu tạm thời cần ít nhất 8 ký tự.');
      return;
    }
    setBusyCreate(true);
    try {
      await createStudent({ name, email, password: form.password, classIds: form.classIds });
      setForm({ name: '', email: '', password: '', classIds: [] });
      setShowForm(false);
      toast.success('Đã tạo tài khoản học sinh trong MongoDB.');
    } catch (error) {
      const message = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
      toast.error(typeof message === 'string' && message ? message : 'Không thể tạo tài khoản học sinh.');
    } finally {
      setBusyCreate(false);
    }
  };

  const toggleClass = (id: string) =>
    setForm((current) => ({
      ...current,
      classIds: current.classIds.includes(id) ? current.classIds.filter((item) => item !== id) : [...current.classIds, id],
    }));

  const handleAssignClass = async (studentId: string, classroomId: string) => {
    if (!classroomId) return;
    try {
      await enrollStudent(studentId, classroomId);
      toast.success('Đã cấp quyền khóa học.');
    } catch {
      toast.error('Không thể cấp quyền khóa học.');
    }
  };

  return (
    <div className="page-wrap">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Cộng đồng lớp học</p>
          <h1>Học sinh</h1>
          <p>Quản lý học sinh và cấp quyền nhiều khóa học độc lập.</p>
        </div>
        <Button onClick={() => setShowForm(!showForm)}>
          <UserPlus size={15} /> Thêm học sinh
        </Button>
      </div>

      {showForm && (
        <div className="inline-form-card student-create-form">
          <input
            placeholder="Họ và tên"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <input
            type="email"
            placeholder="Email"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
          <input
            type="password"
            placeholder="Mật khẩu tạm thời (tối thiểu 8 ký tự)"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
          <div className="course-checks">
            <strong>Cấp khóa học</strong>
            {classes.map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={form.classIds.includes(item.id)}
                  onChange={() => toggleClass(item.id)}
                />
                {item.name}
              </label>
            ))}
          </div>
          <Button onClick={() => void create()} disabled={busyCreate}>
            {busyCreate ? 'Đang tạo…' : 'Tạo tài khoản'}
          </Button>
        </div>
      )}

      <div className="search-row">
        <div className="search-field">
          <Search size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Tìm theo tên hoặc email..."
          />
        </div>
        <span className="result-count">{filtered.length} học sinh</span>
      </div>

      <div className="student-table-card">
        {filtered.map((student) => {
          const availableClasses = classes.filter((item) => !student.classIds.includes(item.id));
          return (
            <div className="student-row" key={student.id}>
              <div className="avatar avatar-purple">
                {student.name.split(' ').slice(-1)[0].slice(0, 2).toUpperCase()}
              </div>
              <div className="student-info">
                <strong>{student.name}</strong>
                <small>{student.email}</small>
              </div>
              <div className="student-classes">
                {student.classIds.length ? (
                  student.classIds.map((id) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() =>
                        void removeStudentFromClass(student.id, id)
                          .then(() => toast.success('Đã thu hồi quyền khóa học.'))
                          .catch(() => toast.error('Không thể thu hồi quyền.'))
                      }
                      title="Thu hồi quyền"
                    >
                      {classes.find((item) => item.id === id)?.name || id} ×
                    </button>
                  ))
                ) : (
                  <span>Chưa cấp khóa học</span>
                )}
                {availableClasses.length > 0 && (
                  <select
                    aria-label={`Cấp khóa học cho ${student.name}`}
                    className="enroll-select"
                    value=""
                    onChange={(event) => void handleAssignClass(student.id, event.target.value)}
                  >
                    <option value="">+ Cấp khóa học</option>
                    {availableClasses.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="progress-mini">
                <span style={{ width: `${student.progress}%` }} />
              </div>
              <span className={`status ${student.status === 'active' ? 'status-published' : 'status-hidden'}`}>
                {student.status === 'active' ? 'Đang học' : 'Đã khóa'}
              </span>
              <button
                className="row-more"
                onClick={() =>
                  void toggleStudent(student.id)
                    .then(() => toast.success(student.status === 'active' ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.'))
                    .catch(() => toast.error('Không thể cập nhật tài khoản.'))
                }
                aria-label="Khóa hoặc mở khóa"
              >
                {student.status === 'active' ? <Lock size={16} /> : <Unlock size={16} />}
                <MoreHorizontal size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
