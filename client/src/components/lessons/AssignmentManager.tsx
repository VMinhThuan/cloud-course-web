import { BarChart3, ClipboardList, Clock, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, primeCsrf } from '../../services/api';
import type { Assignment } from '../../types';
import { AssignmentAnalyticsModal } from './AssignmentAnalyticsModal';
import { QuizWizardModal } from './QuizWizardModal';

export function AssignmentManager({ lessonId }: { lessonId: string }) {
  const [items, setItems] = useState<Assignment[]>([]);
  const [wizard, setWizard] = useState<{
    mode: 'ai' | 'manual';
    editing: Assignment | null;
  } | null>(null);
  const [analyticsId, setAnalyticsId] = useState<string | null>(null);

  useEffect(() => {
    void api
      .get(`/lessons/${lessonId}/assignments`)
      .then(({ data }) => setItems(data.data as Assignment[]))
      .catch(() => toast.error('Không thể tải danh sách bài tập về nhà.'));
  }, [lessonId]);

  const remove = async (item: Assignment) => {
    if (!window.confirm(`Xóa bài tập "${item.title}" và toàn bộ bài làm của học sinh?`)) return;
    try {
      await primeCsrf();
      await api.delete(`/assignments/${item._id}`);
      setItems((current) => current.filter((row) => row._id !== item._id));
      toast.success('Đã xóa bài tập.');
    } catch {
      toast.error('Không thể xóa bài tập.');
    }
  };

  const handleSaved = (saved: Assignment) => {
    setItems((current) =>
      current.some((row) => row._id === saved._id)
        ? current.map((row) => (row._id === saved._id ? saved : row))
        : [saved, ...current],
    );
    setWizard(null);
  };

  return (
    <section className="material-manager assignment-manager">
      <div className="resource-toolbar">
        <div>
          <p className="eyebrow">Bài tập thông minh</p>
          <h2>
            <ClipboardList size={18} /> Bài tập về nhà trắc nghiệm <span>{items.length}</span>
          </h2>
          <p>Tạo thủ công hoặc import file đề (PDF, DOCX, TXT, Ảnh) bằng Gemini AI để tự động chấm điểm.</p>
        </div>
        <div className="assignment-toolbar-btns">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setWizard({ mode: 'manual', editing: null })}
          >
            <Plus size={15} /> Tạo thủ công
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => setWizard({ mode: 'ai', editing: null })}
          >
            <Sparkles size={15} /> Import đề bằng AI
          </button>
        </div>
      </div>

      <div className="material-list resource-list-builder">
        {items.map((item) => (
          <article className="material-item assignment-item" key={item._id}>
            <span className="material-item-icon">
              <ClipboardList size={16} />
            </span>
            <div>
              <strong>{item.title}</strong>
              <small>
                <em>{item.questions?.length ?? item.questionCount ?? 0} câu</em> ·{' '}
                <Clock size={11} style={{ display: 'inline', verticalAlign: '-1px' }} />{' '}
                {item.durationMinutes ? `${item.durationMinutes} phút` : 'Không giới hạn'} ·{' '}
                {item.stats?.submittedStudents || 0} học sinh đã nộp
              </small>
            </div>
            <span
              className={`status ${
                item.status === 'published'
                  ? 'status-published'
                  : item.status === 'closed'
                    ? 'status-hidden'
                    : 'status-draft'
              }`}
            >
              {item.status === 'published' ? 'Đã giao' : item.status === 'closed' ? 'Đã đóng' : 'Bản nháp'}
            </span>
            <button
              type="button"
              className="material-preview-btn"
              onClick={() => setAnalyticsId(item._id)}
            >
              <BarChart3 size={14} /> Thống kê
            </button>
            <button
              type="button"
              onClick={() => setWizard({ mode: 'manual', editing: item })}
              aria-label="Chỉnh sửa bài tập"
            >
              <Pencil size={14} />
            </button>
            <button type="button" onClick={() => void remove(item)} aria-label="Xóa bài tập">
              <Trash2 size={15} />
            </button>
          </article>
        ))}

        {!items.length && (
          <div className="resource-empty">
            <Sparkles size={20} />
            <strong>Chưa có bài tập trắc nghiệm</strong>
            <span>Chọn “Import đề bằng AI” để chuyển file đề thành bài làm tự chấm điểm trong vài giây.</span>
          </div>
        )}
      </div>

      {wizard && (
        <QuizWizardModal
          lessonId={lessonId}
          initialMode={wizard.mode}
          editingAssignment={wizard.editing}
          onClose={() => setWizard(null)}
          onSaved={handleSaved}
        />
      )}

      {analyticsId && (
        <AssignmentAnalyticsModal
          assignmentId={analyticsId}
          onClose={() => setAnalyticsId(null)}
        />
      )}
    </section>
  );
}
