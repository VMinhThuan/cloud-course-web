import { BarChart3, Download, Loader2, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../services/api';

interface AnalyticsData {
  assignmentId: string;
  title: string;
  totalStudents: number;
  submittedStudents: number;
  unsubmittedStudents: number;
  totalAttempts: number;
  avgScoreOn10: number;
  highestScoreOn10: number;
  lowestScoreOn10: number;
  distribution: Array<{ label: string; count: number }>;
  questionStats: Array<{
    questionId: string;
    order: number;
    content: string;
    type: string;
    topic: string;
    totalResponses: number;
    correctResponses: number;
    correctRate: number;
  }>;
  students: Array<{
    studentId: string;
    name: string;
    email: string;
    submitted: boolean;
    attemptsCount: number;
    bestScoreOn10: number | null;
    latestScoreOn10: number | null;
    latestAttemptId: string | null;
    durationSeconds: number | null;
    submittedAt: string | null;
  }>;
}

export function AssignmentAnalyticsModal({
  assignmentId,
  onClose,
}: {
  assignmentId: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get(`/assignments/${assignmentId}/analytics`)
      .then((res) => setData(res.data.data as AnalyticsData))
      .catch(() => toast.error('Không thể tải thống kê bài tập.'))
      .finally(() => setLoading(false));
  }, [assignmentId]);

  const apiBase = api.defaults.baseURL || '/api';
  const maxDistCount = data ? Math.max(1, ...data.distribution.map((d) => d.count)) : 1;

  return (
    <div className="builder-modal-backdrop quiz-wizard-backdrop" onClick={onClose}>
      <div className="builder-modal analytics-modal" onClick={(e) => e.stopPropagation()}>
        <header className="quiz-wizard-head">
          <div>
            <p className="eyebrow">Thống kê kết quả</p>
            <h2>{data?.title || 'Phân tích bài tập'}</h2>
          </div>
          <div className="analytics-head-actions">
            <a
              className="secondary-btn"
              href={`${apiBase}/assignments/${assignmentId}/export`}
              target="_blank"
              rel="noreferrer"
            >
              <Download size={14} /> Xuất CSV (Excel)
            </a>
            <button type="button" className="pdf-close-btn" onClick={onClose} aria-label="Đóng">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="quiz-wizard-body">
          {loading || !data ? (
            <div className="pdf-preview-state">
              <Loader2 size={24} className="spin" />
              <strong>Đang tổng hợp số liệu…</strong>
            </div>
          ) : (
            <div className="analytics-content">
              <div className="wizard-stats-row analytics-kpis">
                <div className="wizard-stat-box">
                  <strong>{data.totalStudents}</strong>
                  <span>Học sinh được giao</span>
                </div>
                <div className="wizard-stat-box">
                  <strong>{data.submittedStudents}</strong>
                  <span>Đã nộp ({data.unsubmittedStudents} chưa nộp)</span>
                </div>
                <div className="wizard-stat-box">
                  <strong>{data.avgScoreOn10}</strong>
                  <span>Điểm TB (thang 10)</span>
                </div>
                <div className="wizard-stat-box">
                  <strong>
                    {data.highestScoreOn10} / {data.lowestScoreOn10}
                  </strong>
                  <span>Cao nhất / Thấp nhất</span>
                </div>
              </div>

              <div className="analytics-grid-2">
                <section className="analytics-card">
                  <h3><BarChart3 size={15} /> Phân bố điểm (thang 10)</h3>
                  <div className="dist-bars">
                    {data.distribution.map((bucket) => (
                      <div key={bucket.label} className="dist-row">
                        <span>{bucket.label}</span>
                        <div className="dist-track">
                          <i style={{ width: `${(bucket.count / maxDistCount) * 100}%` }} />
                        </div>
                        <b>{bucket.count}</b>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="analytics-card">
                  <h3>Tỉ lệ đúng theo từng câu</h3>
                  <div className="q-accuracy-list">
                    {data.questionStats.map((q) => (
                      <div key={q.questionId} className="q-accuracy-row">
                        <div>
                          <strong>Câu {q.order}</strong>
                          <small>{q.content}</small>
                        </div>
                        <span>{q.correctRate}%</span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              <section className="analytics-card">
                <h3><Users size={15} /> Danh sách học sinh ({data.students.length})</h3>
                <div className="analytics-student-table">
                  {data.students.map((student) => (
                    <div key={student.studentId} className="analytics-student-row">
                      <div>
                        <strong>{student.name}</strong>
                        <small>{student.email}</small>
                      </div>
                      <span className={`status ${student.submitted ? 'status-published' : 'status-draft'}`}>
                        {student.submitted ? `Đã nộp (${student.attemptsCount} lượt)` : 'Chưa nộp'}
                      </span>
                      <strong className="analytics-score">
                        {student.bestScoreOn10 !== null ? `${student.bestScoreOn10}/10` : '—'}
                      </strong>
                    </div>
                  ))}
                  {!data.students.length && (
                    <p className="muted-empty">Chưa có học sinh nào được ghi danh vào khóa học này.</p>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
