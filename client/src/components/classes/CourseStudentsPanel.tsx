import axios from 'axios';
import { Check, Search, UserMinus, UserPlus, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '../../stores/appStore';
import type { Classroom } from '../../types';
import { Button } from '../ui/Button';

interface CourseStudentsPanelProps {
  classroom: Classroom;
  openAdd: boolean;
  onOpenAddChange: (open: boolean) => void;
}

function getInitials(name: string) {
  return name.trim().split(/\s+/).slice(-1)[0]?.slice(0, 2).toUpperCase() || 'HS';
}

function extractErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.error;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

/**
 * Teacher panel inside a course detail page to view enrolled students,
 * enroll existing students in bulk, create a new student directly into the course,
 * or revoke a student's access to the course.
 */
export function CourseStudentsPanel({ classroom, openAdd, onOpenAddChange }: CourseStudentsPanelProps) {
  const { students, enrollStudents, createStudent, removeStudentFromClass } = useAppStore();
  const [enrolledQuery, setEnrolledQuery] = useState('');
  const [pickerQuery, setPickerQuery] = useState('');
  const [addMode, setAddMode] = useState<'existing' | 'new'>('existing');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyEnroll, setBusyEnroll] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [newStudent, setNewStudent] = useState({ name: '', email: '', password: '' });

  const enrolled = useMemo(
    () => students.filter((student) => student.classIds.includes(classroom.id)),
    [students, classroom.id],
  );

  const available = useMemo(
    () => students.filter((student) => !student.classIds.includes(classroom.id)),
    [students, classroom.id],
  );

  const filteredEnrolled = useMemo(() => {
    const keyword = enrolledQuery.trim().toLowerCase();
    if (!keyword) return enrolled;
    return enrolled.filter((student) => `${student.name} ${student.email}`.toLowerCase().includes(keyword));
  }, [enrolled, enrolledQuery]);

  const filteredAvailable = useMemo(() => {
    const keyword = pickerQuery.trim().toLowerCase();
    if (!keyword) return available;
    return available.filter((student) => `${student.name} ${student.email}`.toLowerCase().includes(keyword));
  }, [available, pickerQuery]);

  const togglePick = (studentId: string) => {
    setSelectedIds((current) =>
      current.includes(studentId) ? current.filter((id) => id !== studentId) : [...current, studentId],
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredAvailable.map((item) => item.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((current) => current.filter((id) => !visibleIds.includes(id)));
      return;
    }
    setSelectedIds((current) => Array.from(new Set([...current, ...visibleIds])));
  };

  const handleEnrollSelected = async () => {
    if (!selectedIds.length) return;
    setBusyEnroll(true);
    try {
      await enrollStudents(selectedIds, classroom.id);
      toast.success(`Đã thêm ${selectedIds.length} học sinh vào khóa học.`);
      setSelectedIds([]);
      setPickerQuery('');
      onOpenAddChange(false);
    } catch (error) {
      toast.error(extractErrorMessage(error, 'Không thể thêm học sinh vào khóa học.'));
    } finally {
      setBusyEnroll(false);
    }
  };

  const handleCreateAndEnroll = async () => {
    const name = newStudent.name.trim();
    const email = newStudent.email.trim();
    const password = newStudent.password;
    if (name.length < 2) {
      toast.error('Họ và tên cần ít nhất 2 ký tự.');
      return;
    }
    if (!email.includes('@')) {
      toast.error('Vui lòng nhập email hợp lệ.');
      return;
    }
    if (password.length < 8) {
      toast.error('Mật khẩu tạm thời cần ít nhất 8 ký tự.');
      return;
    }
    setBusyCreate(true);
    try {
      await createStudent({ name, email, password, classIds: [classroom.id] });
      toast.success('Đã tạo tài khoản và thêm học sinh vào khóa học.');
      setNewStudent({ name: '', email: '', password: '' });
      onOpenAddChange(false);
    } catch (error) {
      toast.error(extractErrorMessage(error, 'Không thể tạo tài khoản học sinh.'));
    } finally {
      setBusyCreate(false);
    }
  };

  const handleRemove = async (studentId: string, studentName: string) => {
    if (!window.confirm(`Gỡ học sinh "${studentName}" khỏi khóa học này?`)) return;
    setRemovingId(studentId);
    try {
      await removeStudentFromClass(studentId, classroom.id);
      toast.success('Đã gỡ học sinh khỏi khóa học.');
    } catch (error) {
      toast.error(extractErrorMessage(error, 'Không thể gỡ học sinh khỏi khóa học.'));
    } finally {
      setRemovingId(null);
    }
  };

  const allVisibleSelected =
    filteredAvailable.length > 0 && filteredAvailable.every((student) => selectedIds.includes(student.id));

  return (
    <section className="course-students-panel">
      <div className="course-students-head">
        <div>
          <p className="eyebrow">Quản lý học viên</p>
          <h2>Học sinh tham gia khóa học</h2>
          <p>Chỉ những học sinh có trong danh sách này mới xem được bài giảng và tài liệu của khóa.</p>
        </div>
        <Button
          variant={openAdd ? 'secondary' : 'primary'}
          onClick={() => onOpenAddChange(!openAdd)}
        >
          <UserPlus size={15} /> {openAdd ? 'Đóng khung thêm' : 'Thêm học sinh vào khóa'}
        </Button>
      </div>

      {openAdd && (
        <div className="enroll-drawer">
          <div className="enroll-mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={addMode === 'existing'}
              className={addMode === 'existing' ? 'is-active' : ''}
              onClick={() => setAddMode('existing')}
            >
              Chọn học sinh có sẵn ({available.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={addMode === 'new'}
              className={addMode === 'new' ? 'is-active' : ''}
              onClick={() => setAddMode('new')}
            >
              Tạo tài khoản học sinh mới
            </button>
          </div>

          {addMode === 'existing' ? (
            <div className="enroll-existing-box">
              {available.length > 0 ? (
                <>
                  <div className="enroll-picker-bar">
                    <div className="search-field">
                      <Search size={16} />
                      <input
                        value={pickerQuery}
                        onChange={(event) => setPickerQuery(event.target.value)}
                        placeholder="Tìm học sinh theo tên hoặc email..."
                      />
                    </div>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={toggleSelectAllVisible}
                      disabled={!filteredAvailable.length}
                    >
                      {allVisibleSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                    </button>
                  </div>

                  <div className="enroll-picker-list">
                    {filteredAvailable.length > 0 ? (
                      filteredAvailable.map((student) => {
                        const checked = selectedIds.includes(student.id);
                        return (
                          <label
                            key={student.id}
                            className={`enroll-picker-item ${checked ? 'is-selected' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePick(student.id)}
                            />
                            <span className="avatar avatar-purple">{getInitials(student.name)}</span>
                            <span className="enroll-picker-info">
                              <strong>{student.name}</strong>
                              <small>{student.email}</small>
                            </span>
                            <span className={`status ${student.status === 'active' ? 'status-published' : 'status-hidden'}`}>
                              {student.status === 'active' ? 'Đang học' : 'Đã khóa'}
                            </span>
                            {checked && <Check size={16} className="enroll-check-icon" />}
                          </label>
                        );
                      })
                    ) : (
                      <div className="filtered-empty">Không tìm thấy học sinh phù hợp với "{pickerQuery}".</div>
                    )}
                  </div>

                  <div className="enroll-picker-foot">
                    <span>Đã chọn {selectedIds.length} học sinh</span>
                    <Button
                      onClick={() => void handleEnrollSelected()}
                      disabled={!selectedIds.length || busyEnroll}
                    >
                      <UserPlus size={15} />
                      {busyEnroll ? 'Đang thêm…' : `Thêm ${selectedIds.length || ''} học sinh vào khóa`}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="enroll-empty-hint">
                  <p>
                    {students.length === 0
                      ? 'Chưa có tài khoản học sinh nào trong hệ thống.'
                      : 'Tất cả học sinh hiện có đều đã tham gia khóa học này.'}
                  </p>
                  <Button variant="secondary" onClick={() => setAddMode('new')}>
                    <UserPlus size={15} /> Tạo tài khoản học sinh mới
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="inline-form-card enroll-new-form">
              <input
                placeholder="Họ và tên học sinh"
                value={newStudent.name}
                onChange={(event) => setNewStudent((current) => ({ ...current, name: event.target.value }))}
              />
              <input
                type="email"
                placeholder="Email đăng nhập"
                value={newStudent.email}
                onChange={(event) => setNewStudent((current) => ({ ...current, email: event.target.value }))}
              />
              <input
                type="password"
                placeholder="Mật khẩu tạm thời (tối thiểu 8 ký tự)"
                value={newStudent.password}
                onChange={(event) => setNewStudent((current) => ({ ...current, password: event.target.value }))}
              />
              <Button onClick={() => void handleCreateAndEnroll()} disabled={busyCreate}>
                <UserPlus size={15} /> {busyCreate ? 'Đang tạo…' : 'Tạo & thêm vào khóa'}
              </Button>
            </div>
          )}
        </div>
      )}

      {enrolled.length > 0 && (
        <div className="search-row">
          <div className="search-field">
            <Search size={16} />
            <input
              value={enrolledQuery}
              onChange={(event) => setEnrolledQuery(event.target.value)}
              placeholder="Tìm học sinh đang tham gia khóa..."
            />
          </div>
          <span className="result-count">{filteredEnrolled.length} học sinh</span>
        </div>
      )}

      {enrolled.length > 0 ? (
        <div className="student-table-card">
          {filteredEnrolled.length > 0 ? (
            filteredEnrolled.map((student) => (
              <div className="course-student-row" key={student.id}>
                <div className="avatar avatar-purple">{getInitials(student.name)}</div>
                <div className="student-info">
                  <strong>{student.name}</strong>
                  <small>{student.email}</small>
                </div>
                <span className={`status ${student.status === 'active' ? 'status-published' : 'status-hidden'}`}>
                  {student.status === 'active' ? 'Đang học' : 'Đã khóa'}
                </span>
                <button
                  type="button"
                  className="remove-enroll-btn"
                  disabled={removingId === student.id}
                  onClick={() => void handleRemove(student.id, student.name)}
                >
                  <UserMinus size={14} /> {removingId === student.id ? 'Đang gỡ…' : 'Gỡ khỏi khóa'}
                </button>
              </div>
            ))
          ) : (
            <div className="filtered-empty">Không tìm thấy học sinh phù hợp.</div>
          )}
        </div>
      ) : (
        <div className="empty-state">
          <Users size={26} />
          <strong>Chưa có học sinh nào tham gia khóa học này</strong>
          Hãy bấm "Thêm học sinh vào khóa" để chọn học sinh có sẵn hoặc tạo tài khoản mới.
        </div>
      )}
    </section>
  );
}
