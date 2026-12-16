import axios from 'axios';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Loader2,
  Send,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, primeCsrf } from '../../services/api';
import type { QuizQuestion, StudentAnswerPayload } from '../../types';

interface StudentQuizModalProps {
  assignmentId: string;
  initialAttemptId?: string | null;
  viewOnlyResult?: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}

interface ActiveAttemptState {
  attemptId: string;
  attemptNumber: number;
  durationMinutes: number;
  remainingSeconds: number | null;
  questions: QuizQuestion[];
  assignmentTitle: string;
  description?: string;
}

interface GradedResultState {
  attemptId: string;
  assignmentTitle: string;
  scoreHidden: boolean;
  availableAt?: string | null;
  score?: number;
  maxScore?: number;
  scoreOn10?: number;
  correctCount?: number;
  incorrectCount?: number;
  unansweredCount?: number;
  durationSeconds?: number;
  weakTopics?: string[];
  showExplanation?: boolean;
  questions?: Array<{
    id: string;
    order: number;
    type: QuizQuestion['type'];
    content: string;
    options: QuizQuestion['options'];
    statements: QuizQuestion['statements'];
    correctAnswers: string[];
    acceptedAnswers: string[];
    explanation: string;
    topic: string;
    points: number;
    studentAnswer: StudentAnswerPayload | null;
    grade: {
      isCorrect: boolean;
      earnedPoints: number;
      maxPoints: number;
      status: 'correct' | 'partial' | 'incorrect' | 'unanswered';
    } | null;
  }>;
}

function formatSeconds(totalSec: number | null): string {
  if (totalSec === null) return 'Không giới hạn';
  const clamped = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function isQuestionAnswered(question: QuizQuestion, answer?: StudentAnswerPayload): boolean {
  if (!answer) return false;
  if (question.type === 'SHORT_ANSWER') return Boolean(answer.shortAnswer.trim());
  if (question.type === 'TRUE_FALSE_GROUP') {
    return Object.values(answer.statementAnswers || {}).some((val) => typeof val === 'boolean');
  }
  return (answer.selectedOptionIds || []).length > 0;
}

export function StudentQuizModal({
  assignmentId,
  initialAttemptId,
  viewOnlyResult = false,
  onClose,
  onSubmitted,
}: StudentQuizModalProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [active, setActive] = useState<ActiveAttemptState | null>(null);
  const [result, setResult] = useState<GradedResultState | null>(null);
  const [answersMap, setAnswersMap] = useState<Record<string, StudentAnswerPayload>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const dirtyRef = useRef(false);
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        await primeCsrf();
        if (viewOnlyResult && initialAttemptId) {
          const { data } = await api.get(`/attempts/${initialAttemptId}`);
          if (!cancelled) setResult(data.data as GradedResultState);
          return;
        }
        const { data } = await api.post(`/assignments/${assignmentId}/attempts/start`);
        if (cancelled) return;
        const payload = data.data;
        const map: Record<string, StudentAnswerPayload> = {};
        for (const item of (payload.answers || []) as StudentAnswerPayload[]) {
          map[item.questionId] = {
            questionId: item.questionId,
            selectedOptionIds: item.selectedOptionIds || [],
            statementAnswers: item.statementAnswers || {},
            shortAnswer: item.shortAnswer || '',
            flagged: Boolean(item.flagged),
          };
        }
        setAnswersMap(map);
        setActive({
          attemptId: payload.attemptId,
          attemptNumber: payload.attemptNumber,
          durationMinutes: payload.durationMinutes,
          remainingSeconds: payload.remainingSeconds,
          questions: payload.questions || [],
          assignmentTitle: payload.assignment?.title || 'Bài tập',
          description: payload.assignment?.description,
        });
        setRemainingSeconds(payload.remainingSeconds);
      } catch (error) {
        if (!cancelled) {
          const raw = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
          const msg =
            typeof raw === 'string' && raw.trim()
              ? raw
              : raw && typeof raw === 'object' && 'message' in raw
                ? String((raw as { message: unknown }).message)
                : 'Không thể mở bài tập.';
          setLoadError(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [assignmentId, initialAttemptId, viewOnlyResult]);

  const flushAutosave = useCallback(async () => {
    if (!active || !dirtyRef.current) return;
    dirtyRef.current = false;
    setSaveState('saving');
    try {
      await primeCsrf();
      await api.patch(`/attempts/${active.attemptId}/answers`, {
        answers: Object.values(answersMap),
      });
      setSaveState('saved');
    } catch {
      setSaveState('idle');
    }
  }, [active, answersMap]);

  useEffect(() => {
    if (!active || !dirtyRef.current) return;
    const timer = window.setTimeout(() => {
      void flushAutosave();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [answersMap, active, flushAutosave]);

  const handleSubmit = useCallback(
    async (isAuto = false) => {
      if (!active || submitting) return;
      setSubmitting(true);
      setConfirmOpen(false);
      try {
        await primeCsrf();
        const { data } = await api.post(`/attempts/${active.attemptId}/submit`, {
          answers: Object.values(answersMap),
        });
        setActive(null);
        setResult(data.data as GradedResultState);
        onSubmitted();
        toast.success(isAuto ? 'Hết thời gian — đã tự động nộp bài.' : 'Đã nộp bài thành công.');
      } catch (error) {
        const raw = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
        const msg =
          typeof raw === 'string' && raw.trim()
            ? raw
            : raw && typeof raw === 'object' && 'message' in raw
              ? String((raw as { message: unknown }).message)
              : 'Không thể nộp bài.';
        toast.error(msg);
      } finally {
        setSubmitting(false);
      }
    },
    [active, answersMap, onSubmitted, submitting],
  );

  // Countdown timer + auto-submit
  useEffect(() => {
    if (!active || remainingSeconds === null) return;
    if (remainingSeconds <= 0) {
      if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmit(true);
      }
      return;
    }
    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev !== null ? Math.max(0, prev - 1) : null));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [active, remainingSeconds, handleSubmit]);

  const updateAnswer = (questionId: string, updater: (prev: StudentAnswerPayload) => StudentAnswerPayload) => {
    dirtyRef.current = true;
    setSaveState('idle');
    setAnswersMap((current) => {
      const prev = current[questionId] || {
        questionId,
        selectedOptionIds: [],
        statementAnswers: {},
        shortAnswer: '',
        flagged: false,
      };
      return { ...current, [questionId]: updater(prev) };
    });
  };

  const questions = active?.questions || [];
  const currentQuestion = questions[currentIndex];
  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q, answersMap[q.id])).length,
    [questions, answersMap],
  );
  const flaggedCount = useMemo(
    () => questions.filter((q) => answersMap[q.id]?.flagged).length,
    [questions, answersMap],
  );

  return (
    <div className="builder-modal-backdrop quiz-player-backdrop">
      <div className="builder-modal quiz-player-modal">
        {loading && (
          <div className="pdf-preview-state">
            <Loader2 size={28} className="spin" />
            <strong>Đang chuẩn bị bài làm…</strong>
          </div>
        )}

        {!loading && loadError && (
          <div className="pdf-preview-state is-error">
            <AlertCircle size={28} />
            <strong>Không thể mở bài tập</strong>
            <p>{loadError}</p>
            <button type="button" className="primary-btn" onClick={onClose}>
              Đóng
            </button>
          </div>
        )}

        {!loading && active && currentQuestion && (
          <>
            <header className="quiz-player-head">
              <div>
                <span className="quiz-attempt-badge">Lượt làm #{active.attemptNumber}</span>
                <h2>{active.assignmentTitle}</h2>
              </div>
              <div className="quiz-player-status">
                <span className="autosave-indicator">
                  {saveState === 'saving'
                    ? 'Đang lưu…'
                    : saveState === 'saved'
                      ? 'Đã tự động lưu'
                      : 'Tự động lưu bật'}
                </span>
                <span
                  className={`quiz-timer ${
                    remainingSeconds !== null && remainingSeconds <= 120 ? 'is-urgent' : ''
                  }`}
                >
                  <Clock size={15} /> {formatSeconds(remainingSeconds)}
                </span>
                <button type="button" className="pdf-close-btn" onClick={onClose} aria-label="Tạm thoát">
                  <X size={18} />
                </button>
              </div>
            </header>

            <div className="quiz-progress-strip">
              <div>
                <span>
                  Tiến độ: <strong>{answeredCount}/{questions.length}</strong> câu đã trả lời
                </span>
                {flaggedCount > 0 && <span>{flaggedCount} câu đánh dấu xem lại</span>}
              </div>
              <div className="course-progress-bar">
                <i
                  style={{
                    width: `${questions.length ? Math.round((answeredCount / questions.length) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="quiz-player-grid">
              <main className="quiz-question-pane">
                <div className="quiz-q-meta">
                  <span>
                    Câu {currentIndex + 1}/{questions.length} · {currentQuestion.points} điểm
                  </span>
                  {currentQuestion.topic && <span className="quiz-topic-tag">{currentQuestion.topic}</span>}
                  <button
                    type="button"
                    className={`flag-btn ${answersMap[currentQuestion.id]?.flagged ? 'is-flagged' : ''}`}
                    onClick={() =>
                      updateAnswer(currentQuestion.id, (prev) => ({
                        ...prev,
                        flagged: !prev.flagged,
                      }))
                    }
                  >
                    <Flag size={14} />{' '}
                    {answersMap[currentQuestion.id]?.flagged ? 'Đã đánh dấu' : 'Xem lại sau'}
                  </button>
                </div>

                <div className="quiz-q-content">{currentQuestion.content}</div>

                {currentQuestion.imageUrls?.length > 0 && (
                  <div className="quiz-q-images">
                    {currentQuestion.imageUrls.map((url) => (
                      <img key={url} src={url} alt={`Minh họa câu ${currentIndex + 1}`} />
                    ))}
                  </div>
                )}

                {(currentQuestion.type === 'SINGLE_CHOICE' || currentQuestion.type === 'TRUE_FALSE') && (
                  <div className="quiz-options-list">
                    {currentQuestion.options.map((opt) => {
                      const selected = answersMap[currentQuestion.id]?.selectedOptionIds?.includes(opt.id);
                      return (
                        <button
                          type="button"
                          key={opt.id}
                          className={`quiz-option-card ${selected ? 'is-selected' : ''}`}
                          onClick={() =>
                            updateAnswer(currentQuestion.id, (prev) => ({
                              ...prev,
                              selectedOptionIds: [opt.id],
                            }))
                          }
                        >
                          <span className="opt-badge">{opt.label || opt.id}</span>
                          <span>{opt.text}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.type === 'MULTIPLE_CHOICE' && (
                  <div className="quiz-options-list">
                    <small className="quiz-hint">Có thể chọn nhiều đáp án đúng.</small>
                    {currentQuestion.options.map((opt) => {
                      const currentIds = answersMap[currentQuestion.id]?.selectedOptionIds || [];
                      const selected = currentIds.includes(opt.id);
                      return (
                        <button
                          type="button"
                          key={opt.id}
                          className={`quiz-option-card ${selected ? 'is-selected' : ''}`}
                          onClick={() =>
                            updateAnswer(currentQuestion.id, (prev) => {
                              const list = prev.selectedOptionIds || [];
                              return {
                                ...prev,
                                selectedOptionIds: selected
                                  ? list.filter((id) => id !== opt.id)
                                  : [...list, opt.id],
                              };
                            })
                          }
                        >
                          <span className="opt-badge">{opt.label || opt.id}</span>
                          <span>{opt.text}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.type === 'TRUE_FALSE_GROUP' && (
                  <div className="quiz-statements-list">
                    {currentQuestion.statements.map((stmt) => {
                      const val = answersMap[currentQuestion.id]?.statementAnswers?.[stmt.id];
                      return (
                        <div key={stmt.id} className="quiz-statement-row">
                          <div className="stmt-text">
                            <b>{stmt.label})</b> {stmt.text}
                          </div>
                          <div className="stmt-choices">
                            <button
                              type="button"
                              className={val === true ? 'is-active' : ''}
                              onClick={() =>
                                updateAnswer(currentQuestion.id, (prev) => ({
                                  ...prev,
                                  statementAnswers: { ...prev.statementAnswers, [stmt.id]: true },
                                }))
                              }
                            >
                              Đúng
                            </button>
                            <button
                              type="button"
                              className={val === false ? 'is-active' : ''}
                              onClick={() =>
                                updateAnswer(currentQuestion.id, (prev) => ({
                                  ...prev,
                                  statementAnswers: { ...prev.statementAnswers, [stmt.id]: false },
                                }))
                              }
                            >
                              Sai
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.type === 'SHORT_ANSWER' && (
                  <div className="quiz-short-box">
                    <label>
                      Câu trả lời của bạn
                      <input
                        value={answersMap[currentQuestion.id]?.shortAnswer || ''}
                        onChange={(e) =>
                          updateAnswer(currentQuestion.id, (prev) => ({
                            ...prev,
                            shortAnswer: e.target.value,
                          }))
                        }
                        placeholder="Nhập đáp án ngắn gọn..."
                      />
                    </label>
                  </div>
                )}

                <div className="quiz-nav-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={currentIndex === 0}
                    onClick={() => {
                      void flushAutosave();
                      setCurrentIndex((i) => Math.max(0, i - 1));
                    }}
                  >
                    <ChevronLeft size={16} /> Câu trước
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={currentIndex >= questions.length - 1}
                    onClick={() => {
                      void flushAutosave();
                      setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
                    }}
                  >
                    Câu tiếp theo <ChevronRight size={16} />
                  </button>
                  <button
                    type="button"
                    className="primary-btn quiz-submit-btn"
                    disabled={submitting}
                    onClick={() => setConfirmOpen(true)}
                  >
                    <Send size={15} /> Nộp bài
                  </button>
                </div>
              </main>

              <aside className="quiz-navigator-pane">
                <h3>Danh sách câu hỏi</h3>
                <div className="quiz-nav-grid">
                  {questions.map((q, idx) => {
                    const answered = isQuestionAnswered(q, answersMap[q.id]);
                    const flagged = Boolean(answersMap[q.id]?.flagged);
                    return (
                      <button
                        type="button"
                        key={q.id}
                        className={`quiz-nav-cell ${idx === currentIndex ? 'is-current' : ''} ${
                          answered ? 'is-answered' : ''
                        } ${flagged ? 'is-flagged' : ''}`}
                        onClick={() => setCurrentIndex(idx)}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
                <div className="quiz-nav-legend">
                  <span><i className="leg-answered" /> Đã trả lời</span>
                  <span><i className="leg-flagged" /> Xem lại</span>
                  <span><i className="leg-empty" /> Chưa làm</span>
                </div>
              </aside>
            </div>

            {confirmOpen && (
              <div className="quiz-confirm-overlay" onClick={() => setConfirmOpen(false)}>
                <div className="quiz-confirm-card" onClick={(e) => e.stopPropagation()}>
                  <h3>Xác nhận nộp bài?</h3>
                  <p>
                    Bạn đã trả lời <strong>{answeredCount}/{questions.length}</strong> câu
                    {questions.length - answeredCount > 0
                      ? ` (còn ${questions.length - answeredCount} câu chưa trả lời)`
                      : ''}
                    {flaggedCount > 0 ? ` và có ${flaggedCount} câu đang đánh dấu xem lại` : ''}.
                  </p>
                  <div className="quiz-confirm-actions">
                    <button type="button" className="secondary-btn" onClick={() => setConfirmOpen(false)}>
                      Làm tiếp
                    </button>
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={submitting}
                      onClick={() => void handleSubmit(false)}
                    >
                      {submitting ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
                      Nộp bài ngay
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {!loading && result && (
          <>
            <header className="quiz-player-head">
              <div>
                <span className="quiz-attempt-badge">Kết quả làm bài</span>
                <h2>{result.assignmentTitle}</h2>
              </div>
              <button type="button" className="pdf-close-btn" onClick={onClose} aria-label="Đóng">
                <X size={18} />
              </button>
            </header>

            <div className="quiz-result-body">
              {result.scoreHidden ? (
                <div className="pdf-preview-state">
                  <CheckCircle2 size={32} style={{ color: 'var(--primary)' }} />
                  <strong>Đã ghi nhận bài làm của bạn</strong>
                  <p>
                    {result.availableAt
                      ? `Điểm và lời giải sẽ được mở sau hạn nộp (${new Date(result.availableAt).toLocaleString('vi-VN')}).`
                      : 'Giáo viên đã cấu hình ẩn điểm cho bài tập này.'}
                  </p>
                  <button type="button" className="primary-btn" onClick={onClose}>
                    Quay lại bài học
                  </button>
                </div>
              ) : (
                <>
                  <div className="result-hero-card">
                    <div className="result-score-circle">
                      <strong>{result.scoreOn10}</strong>
                      <span>/ 10 điểm</span>
                    </div>
                    <div className="result-kpis">
                      <div>
                        <strong>{result.correctCount}</strong>
                        <span>Câu đúng</span>
                      </div>
                      <div>
                        <strong>{result.incorrectCount}</strong>
                        <span>Câu sai</span>
                      </div>
                      <div>
                        <strong>{result.unansweredCount}</strong>
                        <span>Chưa làm</span>
                      </div>
                      <div>
                        <strong>{formatSeconds(result.durationSeconds ?? 0)}</strong>
                        <span>Thời gian</span>
                      </div>
                    </div>
                  </div>

                  {result.weakTopics && result.weakTopics.length > 0 && (
                    <div className="result-weak-topics">
                      <Sparkles size={15} />
                      <span>
                        <strong>Kiến thức cần ôn tập:</strong> {result.weakTopics.join(', ')}
                      </span>
                    </div>
                  )}

                  <div className="result-review-list">
                    {(result.questions || []).map((q, idx) => {
                      const status = q.grade?.status || 'unanswered';
                      return (
                        <article key={q.id} className={`result-q-card status-${status}`}>
                          <div className="result-q-head">
                            <span>
                              {status === 'correct' ? (
                                <CheckCircle2 size={15} />
                              ) : (
                                <XCircle size={15} />
                              )}{' '}
                              Câu {idx + 1} · {q.grade?.earnedPoints ?? 0}/{q.grade?.maxPoints ?? q.points} điểm
                            </span>
                            {q.topic && <small>{q.topic}</small>}
                          </div>
                          <p className="result-q-content">{q.content}</p>

                          {q.options.length > 0 && (
                            <ul className="result-options">
                              {q.options.map((opt) => {
                                const isCorrect = q.correctAnswers.includes(opt.id);
                                const isChosen = q.studentAnswer?.selectedOptionIds?.includes(opt.id);
                                return (
                                  <li
                                    key={opt.id}
                                    className={`${isCorrect ? 'is-correct' : ''} ${
                                      isChosen && !isCorrect ? 'is-wrong' : ''
                                    }`}
                                  >
                                    <b>{opt.label || opt.id}.</b> {opt.text}
                                    {isChosen && <em> (Bạn chọn)</em>}
                                    {isCorrect && <em> (Đáp án đúng)</em>}
                                  </li>
                                );
                              })}
                            </ul>
                          )}

                          {q.statements.length > 0 && (
                            <ul className="result-options">
                              {q.statements.map((stmt) => {
                                const chosen = q.studentAnswer?.statementAnswers?.[stmt.id];
                                const right = stmt.correct;
                                return (
                                  <li key={stmt.id} className={chosen === right ? 'is-correct' : 'is-wrong'}>
                                    <b>{stmt.label})</b> {stmt.text} — Bạn chọn:{' '}
                                    <strong>{chosen === true ? 'Đúng' : chosen === false ? 'Sai' : 'Chưa chọn'}</strong> ·
                                    Đúng là: <strong>{right ? 'Đúng' : 'Sai'}</strong>
                                  </li>
                                );
                              })}
                            </ul>
                          )}

                          {q.type === 'SHORT_ANSWER' && (
                            <p className="result-short-compare">
                              Bạn trả lời: <strong>{q.studentAnswer?.shortAnswer || '(Bỏ trống)'}</strong> · Đáp án đúng:{' '}
                              <strong>{q.acceptedAnswers.join(' / ')}</strong>
                            </p>
                          )}

                          {result.showExplanation && q.explanation && (
                            <div className="result-explanation">
                              <strong>Giải thích:</strong> {q.explanation}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
