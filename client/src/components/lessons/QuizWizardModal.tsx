import axios from 'axios';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  FileUp,
  GripVertical,
  Loader2,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, primeCsrf } from '../../services/api';
import type { Assignment, GradingPolicy, QuestionType, QuizQuestion } from '../../types';

interface QuizWizardModalProps {
  lessonId: string;
  initialMode: 'ai' | 'manual';
  editingAssignment?: Assignment | null;
  onClose: () => void;
  onSaved: (assignment: Assignment) => void;
}

interface AiStatus {
  enabled: boolean;
  configured: boolean;
  model: string;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  maxQuestions: number;
  maxFileSizeMb: number;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  SINGLE_CHOICE: 'Trắc nghiệm 1 đáp án',
  MULTIPLE_CHOICE: 'Chọn nhiều đáp án',
  TRUE_FALSE: 'Đúng / Sai',
  TRUE_FALSE_GROUP: 'Đúng / Sai nhiều mệnh đề',
  SHORT_ANSWER: 'Trả lời ngắn',
};

function extractApiError(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const raw = error.response?.data?.error;
    if (typeof raw === 'string' && raw.trim()) return raw;
    if (raw && typeof raw === 'object' && 'message' in raw && typeof (raw as { message?: unknown }).message === 'string') {
      return (raw as { message: string }).message;
    }
    if (error.response?.status === 504) {
      return 'Máy chủ xử lý quá thời gian (504). File đề dài có thể vượt giới hạn thời gian của Vercel; hãy thử lại hoặc tách file PDF thành 2–3 trang mỗi lần.';
    }
    if (typeof error.response?.data?.message === 'string' && error.response.data.message.trim()) {
      return error.response.data.message;
    }
  }
  return fallback;
}

interface ImportBatchSummary {
  index: number;
  startOrder: number;
  endOrder: number;
  pageNumbers: number[];
  status: 'pending' | 'processing' | 'done' | 'failed';
  retries: number;
  error: string;
  durationMs: number;
  totalTokens: number;
  questionCount: number;
}

interface ImportJobState {
  jobId: string;
  title: string;
  description: string;
  status: 'pending' | 'processing' | 'completed' | 'partial_failed' | 'failed';
  stage: string;
  totalBatches: number;
  completedBatches: number;
  failedBatches: number;
  estimatedQuestions: number;
  processedQuestions: number;
  extractedImagesCount: number;
  uploadedImagesCount: number;
  batches: ImportBatchSummary[];
  questions: QuizQuestion[];
  warnings: string[];
  duplicateWarning: string | null;
  usage: { promptTokens: number; candidatesTokens: number; totalTokens: number; totalDurationMs: number };
  sourceFile?: Assignment['sourceFile'];
}

function createEmptyQuestion(order: number, type: QuestionType = 'SINGLE_CHOICE'): QuizQuestion {
  const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    order,
    type,
    content: '',
    options:
      type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE'
        ? [
            { id: 'A', label: 'A', text: '' },
            { id: 'B', label: 'B', text: '' },
            { id: 'C', label: 'C', text: '' },
            { id: 'D', label: 'D', text: '' },
          ]
        : type === 'TRUE_FALSE'
          ? [
              { id: 'TRUE', label: 'Đúng', text: 'Đúng' },
              { id: 'FALSE', label: 'Sai', text: 'Sai' },
            ]
          : [],
    statements:
      type === 'TRUE_FALSE_GROUP'
        ? [
            { id: 'a', label: 'a', text: '', correct: true },
            { id: 'b', label: 'b', text: '', correct: false },
            { id: 'c', label: 'c', text: '', correct: true },
            { id: 'd', label: 'd', text: '', correct: false },
          ]
        : [],
    correctAnswers: type === 'TRUE_FALSE' ? ['TRUE'] : [],
    acceptedAnswers: [],
    explanation: '',
    points: 1,
    topic: '',
    imageUrls: [],
    sourcePage: null,
    answerSource: 'teacher',
    confidence: 'high',
    needsReview: false,
    reviewReason: '',
  };
}

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function QuizWizardModal({
  lessonId,
  initialMode,
  editingAssignment,
  onClose,
  onSaved,
}: QuizWizardModalProps) {
  const isEditing = Boolean(editingAssignment);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(
    isEditing ? 4 : initialMode === 'ai' ? 1 : 4,
  );
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [importMode, setImportMode] = useState<'exact_import' | 'generate_more'>('exact_import');
  const [requestedCount, setRequestedCount] = useState(10);
  const [topicHint, setTopicHint] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [analysisStage, setAnalysisStage] = useState(0);
  const [analysisLabel, setAnalysisLabel] = useState('');
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [importJob, setImportJob] = useState<ImportJobState | null>(null);
  const [resumableJobId, setResumableJobId] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>(editingAssignment?.sourceFile?.warnings || []);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [sourceFileMeta, setSourceFileMeta] = useState<Assignment['sourceFile']>(
    editingAssignment?.sourceFile,
  );

  const [title, setTitle] = useState(editingAssignment?.title || 'Bài tập về nhà');
  const [description, setDescription] = useState(editingAssignment?.description || '');
  const [questions, setQuestions] = useState<QuizQuestion[]>(
    editingAssignment?.questions?.length
      ? editingAssignment.questions
      : initialMode === 'manual'
        ? [createEmptyQuestion(1)]
        : [],
  );
  const [reviewFilter, setReviewFilter] = useState<'all' | 'review'>('all');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const [durationMinutes, setDurationMinutes] = useState(editingAssignment?.durationMinutes ?? 30);
  const [maxAttempts, setMaxAttempts] = useState(editingAssignment?.maxAttempts ?? 1);
  const [startAt, setStartAt] = useState(toDatetimeLocal(editingAssignment?.startAt || null));
  const [dueAt, setDueAt] = useState(toDatetimeLocal(editingAssignment?.dueAt || null));
  const [shuffleQuestions, setShuffleQuestions] = useState(
    editingAssignment?.shuffleQuestions ?? false,
  );
  const [shuffleOptions, setShuffleOptions] = useState(editingAssignment?.shuffleOptions ?? false);
  const [showResult, setShowResult] = useState<'immediately' | 'after_due' | 'never'>(
    editingAssignment?.showResult || 'immediately',
  );
  const [showExplanation, setShowExplanation] = useState(editingAssignment?.showExplanation ?? true);
  const [gradingPolicy, setGradingPolicy] = useState<GradingPolicy>(
    editingAssignment?.gradingPolicy || {
      trueFalseGroupMode: 'vietnam_2025',
      shortAnswerCaseSensitive: false,
      shortAnswerTrimSpaces: true,
    },
  );
  const [teacherConfirmed, setTeacherConfirmed] = useState(
    editingAssignment?.teacherConfirmed ?? false,
  );
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api
      .get('/ai-quiz/status')
      .then(({ data }) => setAiStatus(data.data as AiStatus))
      .catch(() => undefined);
    const savedJobId = window.localStorage.getItem(`ai-import-job:${lessonId}`);
    if (savedJobId && !isEditing) {
      void api
        .get(`/import-jobs/${savedJobId}`)
        .then(({ data }) => {
          const job = data.data as ImportJobState;
          if (job && job.status !== 'completed') setResumableJobId(job.jobId);
          else window.localStorage.removeItem(`ai-import-job:${lessonId}`);
        })
        .catch(() => window.localStorage.removeItem(`ai-import-job:${lessonId}`));
    }
  }, [lessonId, isEditing]);

  const summaryStats = useMemo(() => {
    const total = questions.length;
    const fromDoc = questions.filter((q) => q.answerSource === 'document').length;
    const fromAi = questions.filter((q) => q.answerSource === 'ai').length;
    const needsReview = questions.filter((q) => q.needsReview).length;
    return { total, fromDoc, fromAi, needsReview };
  }, [questions]);

  const handleFileSelect = (file: File | null) => {
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (!['pdf', 'docx', 'txt', 'jpg', 'jpeg', 'png'].includes(ext)) {
      toast.error('Chỉ hỗ trợ file PDF, DOCX, TXT, JPG, JPEG hoặc PNG.');
      return;
    }
    const maxMb = aiStatus?.maxFileSizeMb || 10;
    if (file.size > maxMb * 1024 * 1024) {
      toast.error(`File vượt quá giới hạn ${maxMb}MB.`);
      return;
    }
    setSelectedFile(file);
    setAnalysisError(null);
  };

  const applyCompletedJob = (job: ImportJobState) => {
    setTitle(job.title || selectedFile?.name.replace(/\.[^.]+$/, '') || 'Bài tập Sinh học');
    setDescription(job.description || '');
    setQuestions(job.questions || []);
    setWarnings(job.warnings || []);
    setDuplicateWarning(job.duplicateWarning || null);
    setSourceFileMeta(job.sourceFile);
    setTeacherConfirmed(false);
    if (job.status === 'completed') {
      window.localStorage.removeItem(`ai-import-job:${lessonId}`);
      setResumableJobId(null);
    }
  };

  const runJobBatches = async (initialJob: ImportJobState, onlyFailed = false) => {
    let currentJob = initialJob;
    setImportJob(currentJob);
    setAnalysisError(null);
    setAnalysisStage(2);

    while (true) {
      const nextBatch = onlyFailed
        ? currentJob.batches.find((b) => b.status === 'failed')
        : currentJob.batches.find((b) => b.status === 'pending');

      if (!nextBatch) break;

      setAnalysisLabel(
        `Đang xử lý câu ${nextBatch.startOrder}–${nextBatch.endOrder} (batch ${nextBatch.index + 1}/${currentJob.totalBatches})…`,
      );
      setAnalysisStage(3);

      const { data } = await api.post(`/import-jobs/${currentJob.jobId}/process-next`, {
        batchIndex: nextBatch.index,
      });
      currentJob = data.data as ImportJobState;
      setImportJob(currentJob);
      applyCompletedJob(currentJob);

      if (data.batchError && onlyFailed) break;
      if (currentJob.batches.some((b) => b.status === 'pending')) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }

    setAnalysisStage(5);
    if (currentJob.status === 'completed') {
      setAnalysisLabel('Hoàn tất!');
      setStep(3);
      toast.success(`Đã nhận diện ${currentJob.questions.length} câu hỏi từ đề.`);
    } else if (currentJob.failedBatches > 0) {
      setAnalysisError(
        `Có ${currentJob.failedBatches} batch gặp lỗi. Đã giữ nguyên ${currentJob.questions.length} câu hỏi xử lý thành công.`,
      );
    }
  };

  const runAiImport = async () => {
    if (!selectedFile) {
      toast.error('Vui lòng chọn file đề cần phân tích.');
      return;
    }
    setStep(2);
    setAnalysisError(null);
    setAnalysisStage(1);
    setAnalysisLabel('Đang đọc tài liệu & trích xuất văn bản/hình ảnh…');

    try {
      await primeCsrf();
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('mode', importMode);
      if (importMode === 'generate_more') {
        formData.append('requestedCount', String(requestedCount));
        if (topicHint.trim()) formData.append('topicHint', topicHint.trim());
      }

      const { data } = await api.post(`/lessons/${lessonId}/assignments/import-jobs`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const job = data.data as ImportJobState;
      window.localStorage.setItem(`ai-import-job:${lessonId}`, job.jobId);
      setImportJob(job);

      if (job.status === 'completed') {
        applyCompletedJob(job);
        setAnalysisStage(5);
        setStep(3);
        toast.success(`Đã nhận diện ${job.questions.length} câu hỏi.`);
        return;
      }

      await runJobBatches(job, false);
    } catch (error) {
      setAnalysisError(extractApiError(error, 'Không thể phân tích đề bằng AI.'));
    }
  };

  const resumeSavedJob = async () => {
    if (!resumableJobId) return;
    setStep(2);
    setAnalysisError(null);
    setAnalysisStage(2);
    setAnalysisLabel('Đang khôi phục phiên import từ máy chủ…');
    try {
      await primeCsrf();
      const { data } = await api.get(`/import-jobs/${resumableJobId}`);
      const job = data.data as ImportJobState;
      setImportJob(job);
      applyCompletedJob(job);
      await runJobBatches(job, false);
    } catch (error) {
      setAnalysisError(extractApiError(error, 'Không thể khôi phục phiên import.'));
    }
  };

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => {
    setQuestions((current) =>
      current.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  };

  const changeQuestionType = (index: number, nextType: QuestionType) => {
    setQuestions((current) =>
      current.map((item, idx) => {
        if (idx !== index) return item;
        const template = createEmptyQuestion(item.order, nextType);
        return {
          ...template,
          id: item.id,
          order: item.order,
          content: item.content,
          explanation: item.explanation,
          points: item.points,
          topic: item.topic,
        };
      }),
    );
  };

  const moveQuestion = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= questions.length || fromIndex === toIndex) return;
    setQuestions((current) => {
      const copy = [...current];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      return copy.map((q, idx) => ({ ...q, order: idx + 1 }));
    });
  };

  const removeQuestion = (index: number) => {
    setQuestions((current) =>
      current.filter((_, idx) => idx !== index).map((q, idx) => ({ ...q, order: idx + 1 })),
    );
  };

  const saveAssignment = async (targetStatus: 'draft' | 'published') => {
    if (!title.trim()) {
      toast.error('Vui lòng nhập tên bài tập.');
      return;
    }
    if (targetStatus === 'published' && !teacherConfirmed) {
      toast.error('Vui lòng xác nhận đã kiểm tra bộ đáp án trước khi xuất bản.');
      return;
    }
    setSaving(true);
    try {
      await primeCsrf();
      const payload = {
        title: title.trim(),
        description: description.trim(),
        subject: 'Sinh học',
        questions: questions.map((q, idx) => ({ ...q, order: idx + 1 })),
        durationMinutes,
        maxAttempts,
        startAt: startAt ? new Date(startAt).toISOString() : null,
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        shuffleQuestions,
        shuffleOptions,
        showResult,
        showExplanation,
        gradingPolicy,
        teacherConfirmed,
        status: targetStatus,
        sourceFile: sourceFileMeta
          ? { ...sourceFileMeta, warnings }
          : {
              filename: '',
              mimeType: '',
              fileSize: 0,
              sha256: '',
              storageProvider: '',
              cloudinaryPublicId: '',
              importMode: 'manual',
              warnings,
            },
      };

      const response = editingAssignment
        ? await api.patch(`/assignments/${editingAssignment._id}`, payload)
        : await api.post(`/lessons/${lessonId}/assignments`, payload);

      toast.success(
        targetStatus === 'published' ? 'Đã xuất bản bài tập cho học sinh.' : 'Đã lưu bản nháp bài tập.',
      );
      onSaved(response.data.data as Assignment);
    } catch (error) {
      toast.error(extractApiError(error, 'Không thể lưu bài tập.'));
    } finally {
      setSaving(false);
    }
  };

  const stepLabels = [
    { num: 1, label: 'Upload đề' },
    { num: 2, label: 'AI phân tích' },
    { num: 3, label: 'Preview' },
    { num: 4, label: 'Chỉnh sửa' },
    { num: 5, label: 'Cấu hình & Giao' },
  ];

  const visibleQuestions =
    reviewFilter === 'review' ? questions.filter((q) => q.needsReview) : questions;

  return (
    <div className="builder-modal-backdrop quiz-wizard-backdrop" onClick={onClose}>
      <div className="builder-modal quiz-wizard-modal" onClick={(event) => event.stopPropagation()}>
        <header className="quiz-wizard-head">
          <div>
            <p className="eyebrow">Bài tập về nhà thông minh</p>
            <h2>{isEditing ? `Chỉnh sửa: ${editingAssignment?.title}` : 'Tạo bài tập trắc nghiệm'}</h2>
          </div>
          <button type="button" className="pdf-close-btn" onClick={onClose} aria-label="Đóng">
            <X size={18} />
          </button>
        </header>

        <nav className="quiz-wizard-steps" aria-label="Các bước tạo bài tập">
          {stepLabels.map((item) => (
            <button
              key={item.num}
              type="button"
              disabled={item.num === 2 || (item.num > 2 && questions.length === 0 && !isEditing)}
              className={`wizard-step-pill ${step === item.num ? 'is-active' : ''} ${
                step > item.num ? 'is-done' : ''
              }`}
              onClick={() => {
                if (item.num !== 2) setStep(item.num as 1 | 3 | 4 | 5);
              }}
            >
              <span>{step > item.num ? <Check size={12} /> : item.num}</span>
              <b>{item.label}</b>
            </button>
          ))}
        </nav>

        <div className="quiz-wizard-body">
          {step === 1 && (
            <div className="wizard-panel">
              {resumableJobId && (
                <div className="wizard-alert is-warning">
                  <RotateCw size={18} />
                  <div>
                    <strong>Có một phiên import đang xử lý dở</strong>
                    <p>Cô có thể tiếp tục phần còn lại mà không cần import lại từ đầu.</p>
                  </div>
                  <button type="button" className="primary-btn" onClick={() => void resumeSavedJob()}>
                    Tiếp tục phiên trước
                  </button>
                </div>
              )}
              {aiStatus && (!aiStatus.enabled || !aiStatus.configured || aiStatus.remainingToday === 0) && (
                <div className="wizard-alert is-warning">
                  <AlertTriangle size={18} />
                  <div>
                    <strong>
                      {!aiStatus.configured
                        ? 'Chưa cấu hình GEMINI_API_KEY trên máy chủ'
                        : !aiStatus.enabled
                          ? 'Tính năng AI Import đang tắt'
                          : `Đã dùng hết ${aiStatus.dailyLimit} lượt import AI hôm nay`}
                    </strong>
                    <p>Cô vẫn có thể tạo bài tập thủ công đầy đủ các dạng câu hỏi và chấm điểm tự động.</p>
                  </div>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      if (!questions.length) setQuestions([createEmptyQuestion(1)]);
                      setStep(4);
                    }}
                  >
                    Chuyển sang tạo thủ công
                  </button>
                </div>
              )}

              <div className="wizard-ai-meta">
                <span>
                  <Sparkles size={14} /> Model: <strong>{aiStatus?.model || 'gemini-3.8-flash'}</strong>
                </span>
                <span>
                  Lượt hôm nay: <strong>{aiStatus ? `${aiStatus.remainingToday}/${aiStatus.dailyLimit}` : '—'}</strong>
                </span>
                <span>
                  Tối đa: <strong>{aiStatus?.maxFileSizeMb || 10}MB</strong> ·{' '}
                  <strong>{aiStatus?.maxQuestions || 100} câu</strong>
                </span>
              </div>

              <div className="wizard-mode-grid">
                <label className={`wizard-mode-card ${importMode === 'exact_import' ? 'is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'exact_import'}
                    onChange={() => setImportMode('exact_import')}
                  />
                  <strong>Import nguyên đề</strong>
                  <small>Giữ nguyên câu hỏi, đáp án và thứ tự trong file gốc. Không tự tạo thêm câu.</small>
                </label>
                <label className={`wizard-mode-card ${importMode === 'generate_more' ? 'is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'generate_more'}
                    onChange={() => setImportMode('generate_more')}
                  />
                  <strong>AI tạo thêm câu hỏi</strong>
                  <small>Sinh thêm câu hỏi trắc nghiệm Sinh học mới dựa trên nội dung tài liệu.</small>
                </label>
              </div>

              {importMode === 'generate_more' && (
                <div className="wizard-generate-options">
                  <label>
                    Số câu muốn tạo thêm
                    <input
                      type="number"
                      min={1}
                      max={aiStatus?.maxQuestions || 50}
                      value={requestedCount}
                      onChange={(e) => setRequestedCount(Math.max(1, Number(e.target.value) || 5))}
                    />
                  </label>
                  <label>
                    Trọng tâm kiến thức (không bắt buộc)
                    <input
                      placeholder="Ví dụ: Quang hợp, di truyền Mendel..."
                      value={topicHint}
                      onChange={(e) => setTopicHint(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <div
                className={`wizard-dropzone ${dragOver ? 'is-dragover' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleFileSelect(e.dataTransfer.files?.[0] || null);
                }}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp size={30} />
                <strong>
                  {selectedFile
                    ? `${selectedFile.name} (${(selectedFile.size / 1024 / 1024).toFixed(2)} MB)`
                    : 'Kéo thả file đề vào đây hoặc bấm để chọn'}
                </strong>
                <small>Hỗ trợ PDF, DOCX, TXT, JPG, JPEG, PNG</small>
                <input
                  ref={fileInputRef}
                  hidden
                  type="file"
                  accept=".pdf,.docx,.txt,.jpg,.jpeg,.png"
                  onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                />
              </div>

              <p className="wizard-privacy-note">
                Lưu ý bảo mật: Tài liệu đề thi sẽ được gửi qua máy chủ tới Gemini AI của Google để trích xuất câu hỏi; không gửi thông tin cá nhân học sinh.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="wizard-panel wizard-processing">
              {!analysisError ? (
                <>
                  <Loader2 size={34} className="spin" />
                  <h3>{analysisLabel || 'Gemini AI đang phân tích đề thi…'}</h3>
                  {importJob && (
                    <p style={{ margin: '4px 0', color: 'var(--primary)', fontWeight: 700, fontSize: 13 }}>
                      Đã xử lý {importJob.processedQuestions}/{importJob.estimatedQuestions || '?'} câu (
                      {importJob.completedBatches}/{importJob.totalBatches} batch)
                    </p>
                  )}
                  <ul className="processing-stages">
                    <li className={analysisStage >= 1 ? 'is-done' : ''}>1. Đang đọc tài liệu & tách batch</li>
                    <li className={analysisStage >= 2 ? 'is-done' : ''}>2. Đang nhận diện câu hỏi</li>
                    <li className={analysisStage >= 3 ? 'is-done' : ''}>3. Đang phân tích đáp án</li>
                    <li className={analysisStage >= 4 ? 'is-done' : ''}>4. Đang kiểm tra dữ liệu</li>
                    <li className={analysisStage >= 5 ? 'is-done' : ''}>5. Hoàn tất</li>
                  </ul>
                </>
              ) : (
                <div className="wizard-alert is-error">
                  <AlertTriangle size={24} />
                  <div>
                    <strong>Phân tích AI chưa hoàn tất</strong>
                    <p>{analysisError}</p>
                  </div>
                  <div className="wizard-error-actions">
                    {importJob && importJob.failedBatches > 0 && (
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={() => void runJobBatches(importJob, true)}
                      >
                        <RotateCw size={14} /> Thử lại phần bị lỗi ({importJob.failedBatches} batch)
                      </button>
                    )}
                    {importJob && importJob.questions.length > 0 && (
                      <button type="button" className="secondary-btn" onClick={() => setStep(3)}>
                        Tiếp tục với {importJob.questions.length} câu đã xong
                      </button>
                    )}
                    <button type="button" className="secondary-btn" onClick={() => setStep(1)}>
                      Chọn lại file
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => {
                        if (!questions.length) setQuestions([createEmptyQuestion(1)]);
                        setStep(4);
                      }}
                    >
                      Tạo thủ công
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="wizard-panel">
              <div className="wizard-stats-row">
                <div className="wizard-stat-box">
                  <strong>{summaryStats.total}</strong>
                  <span>Câu nhận diện</span>
                </div>
                <div className="wizard-stat-box">
                  <strong>{summaryStats.fromDoc}</strong>
                  <span>Đáp án từ đề gốc</span>
                </div>
                <div className="wizard-stat-box">
                  <strong>{summaryStats.fromAi}</strong>
                  <span>AI đề xuất</span>
                </div>
                <div className={`wizard-stat-box ${summaryStats.needsReview ? 'is-warn' : ''}`}>
                  <strong>{summaryStats.needsReview}</strong>
                  <span>Câu cần kiểm tra</span>
                </div>
              </div>

              {(duplicateWarning || warnings.length > 0) && (
                <div className="wizard-alert is-warning">
                  <AlertTriangle size={18} />
                  <div>
                    <strong>Cảnh báo từ quá trình đọc đề</strong>
                    <ul>
                      {duplicateWarning && <li>{duplicateWarning}</li>}
                      {warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              <div className="wizard-filter-bar">
                <button
                  type="button"
                  className={reviewFilter === 'all' ? 'is-active' : ''}
                  onClick={() => setReviewFilter('all')}
                >
                  Tất cả ({questions.length})
                </button>
                <button
                  type="button"
                  className={reviewFilter === 'review' ? 'is-active' : ''}
                  onClick={() => setReviewFilter('review')}
                >
                  Cần kiểm tra ({summaryStats.needsReview})
                </button>
              </div>

              <div className="wizard-preview-list">
                {visibleQuestions.map((q) => (
                  <article key={q.id} className={`preview-q-card ${q.needsReview ? 'needs-review' : ''}`}>
                    <div className="preview-q-head">
                      <span>Câu {q.order} · {QUESTION_TYPE_LABELS[q.type]}</span>
                      <span className={`source-tag source-${q.answerSource}`}>
                        {q.answerSource === 'document'
                          ? 'Đáp án đề gốc'
                          : q.answerSource === 'ai'
                            ? `AI đề xuất (${q.confidence})`
                            : q.answerSource === 'teacher'
                              ? 'Giáo viên'
                              : 'Chưa rõ'}
                      </span>
                    </div>
                    <p className="preview-q-content">{q.content}</p>
                    {q.needsReview && (
                      <small className="preview-review-flag">
                        <AlertTriangle size={12} /> Cần kiểm tra: {q.reviewReason || 'Dữ liệu chưa rõ ràng'}
                      </small>
                    )}
                    {q.options.length > 0 && (
                      <ul className="preview-q-options">
                        {q.options.map((opt) => (
                          <li key={opt.id} className={q.correctAnswers.includes(opt.id) ? 'is-correct' : ''}>
                            <b>{opt.label || opt.id}.</b> {opt.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    {q.statements.length > 0 && (
                      <ul className="preview-q-options">
                        {q.statements.map((stmt) => (
                          <li key={stmt.id}>
                            <b>{stmt.label})</b> {stmt.text}{' '}
                            <em>— {stmt.correct === true ? 'Đúng' : stmt.correct === false ? 'Sai' : 'Chưa rõ'}</em>
                          </li>
                        ))}
                      </ul>
                    )}
                    {q.type === 'SHORT_ANSWER' && (
                      <p className="preview-short-ans">
                        Đáp án chấp nhận: <strong>{q.acceptedAnswers.join(' | ') || 'Chưa có'}</strong>
                      </p>
                    )}
                    {q.explanation && <p className="preview-q-explain">Giải thích: {q.explanation}</p>}
                  </article>
                ))}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="wizard-panel">
              <div className="wizard-edit-toolbar">
                <strong>Danh sách câu hỏi ({questions.length})</strong>
                <div className="wizard-add-btns">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setQuestions((curr) => [...curr, createEmptyQuestion(curr.length + 1)])}
                  >
                    <Plus size={14} /> Thêm câu hỏi
                  </button>
                </div>
              </div>

              <div className="wizard-edit-list">
                {questions.map((q, index) => (
                  <article
                    key={q.id}
                    className={`edit-q-card ${q.needsReview ? 'needs-review' : ''}`}
                    draggable
                    onDragStart={() => setDraggedIndex(index)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedIndex !== null) moveQuestion(draggedIndex, index);
                      setDraggedIndex(null);
                    }}
                  >
                    <div className="edit-q-head">
                      <span className="drag-grip" title="Kéo thả để sắp xếp">
                        <GripVertical size={16} /> Câu {index + 1}
                      </span>
                      <select
                        value={q.type}
                        onChange={(e) => changeQuestionType(index, e.target.value as QuestionType)}
                      >
                        {Object.entries(QUESTION_TYPE_LABELS).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <label className="inline-points">
                        Điểm
                        <input
                          type="number"
                          min={0}
                          step={0.25}
                          value={q.points}
                          onChange={(e) => updateQuestion(index, { points: Math.max(0, Number(e.target.value) || 0) })}
                        />
                      </label>
                      <div className="edit-q-move">
                        <button type="button" onClick={() => moveQuestion(index, index - 1)} disabled={index === 0} aria-label="Lên">
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" onClick={() => moveQuestion(index, index + 1)} disabled={index === questions.length - 1} aria-label="Xuống">
                          <ArrowDown size={14} />
                        </button>
                        <button type="button" className="danger-icon-btn" onClick={() => removeQuestion(index)} aria-label="Xóa câu">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <textarea
                      className="edit-q-textarea"
                      placeholder="Nhập nội dung câu hỏi..."
                      value={q.content}
                      onChange={(e) => updateQuestion(index, { content: e.target.value })}
                    />

                    {(q.type === 'SINGLE_CHOICE' || q.type === 'MULTIPLE_CHOICE' || q.type === 'TRUE_FALSE') && (
                      <div className="edit-options-grid">
                        {q.options.map((opt, optIdx) => {
                          const isChecked = q.correctAnswers.includes(opt.id);
                          return (
                            <div key={opt.id} className="edit-option-row">
                              <input
                                type={q.type === 'MULTIPLE_CHOICE' ? 'checkbox' : 'radio'}
                                name={`correct-${q.id}`}
                                checked={isChecked}
                                onChange={() => {
                                  if (q.type === 'MULTIPLE_CHOICE') {
                                    const next = isChecked
                                      ? q.correctAnswers.filter((id) => id !== opt.id)
                                      : [...q.correctAnswers, opt.id];
                                    updateQuestion(index, { correctAnswers: next, answerSource: 'teacher', needsReview: false });
                                  } else {
                                    updateQuestion(index, { correctAnswers: [opt.id], answerSource: 'teacher', needsReview: false });
                                  }
                                }}
                                title="Chọn làm đáp án đúng"
                              />
                              <b>{opt.label || opt.id}</b>
                              <input
                                value={opt.text}
                                onChange={(e) => {
                                  const nextOpts = q.options.map((o, i) =>
                                    i === optIdx ? { ...o, text: e.target.value } : o,
                                  );
                                  updateQuestion(index, { options: nextOpts });
                                }}
                                placeholder={`Nội dung phương án ${opt.label || opt.id}`}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'TRUE_FALSE_GROUP' && (
                      <div className="edit-options-grid">
                        {q.statements.map((stmt, sIdx) => (
                          <div key={stmt.id} className="edit-statement-row">
                            <b>{stmt.label})</b>
                            <input
                              value={stmt.text}
                              onChange={(e) => {
                                const next = q.statements.map((s, i) =>
                                  i === sIdx ? { ...s, text: e.target.value } : s,
                                );
                                updateQuestion(index, { statements: next });
                              }}
                              placeholder={`Nội dung mệnh đề ${stmt.label}`}
                            />
                            <select
                              value={stmt.correct === true ? 'true' : stmt.correct === false ? 'false' : ''}
                              onChange={(e) => {
                                const val = e.target.value === 'true' ? true : e.target.value === 'false' ? false : null;
                                const next = q.statements.map((s, i) =>
                                  i === sIdx ? { ...s, correct: val } : s,
                                );
                                updateQuestion(index, { statements: next, answerSource: 'teacher' });
                              }}
                            >
                              <option value="">Chọn Đ/S</option>
                              <option value="true">Đúng</option>
                              <option value="false">Sai</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    )}

                    {q.type === 'SHORT_ANSWER' && (
                      <label className="edit-field-row">
                        Đáp án chấp nhận (phân cách bằng dấu phẩy `,`)
                        <input
                          value={q.acceptedAnswers.join(', ')}
                          onChange={(e) =>
                            updateQuestion(index, {
                              acceptedAnswers: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                              answerSource: 'teacher',
                              needsReview: false,
                            })
                          }
                          placeholder="Ví dụ: 23, 23 NST"
                        />
                      </label>
                    )}

                    <div className="edit-meta-grid">
                      <label>
                        Chủ đề / Kiến thức
                        <input
                          value={q.topic}
                          onChange={(e) => updateQuestion(index, { topic: e.target.value })}
                          placeholder="Ví dụ: Quang hợp C3/C4"
                        />
                      </label>
                      <label>
                        URL hình ảnh minh họa (nếu có)
                        <input
                          value={q.imageUrls[0] || ''}
                          onChange={(e) =>
                            updateQuestion(index, {
                              imageUrls: e.target.value.trim() ? [e.target.value.trim()] : [],
                            })
                          }
                          placeholder="https://..."
                        />
                      </label>
                    </div>

                    <label className="edit-field-row">
                      Lời giải chi tiết (tiếng Việt)
                      <textarea
                        value={q.explanation}
                        onChange={(e) => updateQuestion(index, { explanation: e.target.value })}
                        placeholder="Giải thích để học sinh xem sau khi nộp bài..."
                      />
                    </label>

                    {q.needsReview && (
                      <div className="edit-review-bar">
                        <span>
                          <AlertTriangle size={14} /> {q.reviewReason || 'Câu hỏi cần giáo viên kiểm tra'}
                        </span>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => updateQuestion(index, { needsReview: false, reviewReason: '' })}
                        >
                          <CheckCircle2 size={14} /> Đánh dấu đã duyệt
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="wizard-panel wizard-settings-grid">
              <label className="full-span">
                Tên bài tập *
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Bài tập Quang hợp buổi 02" />
              </label>
              <label className="full-span">
                Hướng dẫn làm bài
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Dặn dò học sinh trước khi làm bài..."
                />
              </label>
              <label>
                Thời gian làm bài (phút, 0 = không giới hạn)
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
              <label>
                Số lượt làm tối đa (0 = không giới hạn)
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
              <label>
                Thời gian mở bài
                <input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
              </label>
              <label>
                Hạn nộp bài
                <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
              </label>
              <label>
                Hiển thị kết quả cho học sinh
                <select value={showResult} onChange={(e) => setShowResult(e.target.value as any)}>
                  <option value="immediately">Ngay sau khi nộp bài</option>
                  <option value="after_due">Sau hạn nộp bài</option>
                  <option value="never">Ẩn điểm (chỉ giáo viên xem)</option>
                </select>
              </label>
              <label>
                Quy tắc chấm câu Đúng/Sai nhiều mệnh đề
                <select
                  value={gradingPolicy.trueFalseGroupMode}
                  onChange={(e) =>
                    setGradingPolicy((p) => ({ ...p, trueFalseGroupMode: e.target.value as any }))
                  }
                >
                  <option value="vietnam_2025">Chuẩn THPT 2025 (1→0.1, 2→0.25, 3→0.5, 4→1.0)</option>
                  <option value="proportional">Tỉ lệ đều theo số mệnh đề đúng</option>
                  <option value="all_or_nothing">Đúng hết mới có điểm</option>
                </select>
              </label>
              <div className="wizard-checkboxes full-span">
                <label>
                  <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
                  Trộn thứ tự câu hỏi
                </label>
                <label>
                  <input type="checkbox" checked={shuffleOptions} onChange={(e) => setShuffleOptions(e.target.checked)} />
                  Trộn thứ tự phương án A/B/C/D
                </label>
                <label>
                  <input type="checkbox" checked={showExplanation} onChange={(e) => setShowExplanation(e.target.checked)} />
                  Hiển thị lời giải chi tiết sau khi nộp
                </label>
              </div>
              <label className="wizard-confirm-box full-span">
                <input
                  type="checkbox"
                  checked={teacherConfirmed}
                  onChange={(e) => setTeacherConfirmed(e.target.checked)}
                />
                <span>
                  <strong>Tôi xác nhận đã kiểm tra và duyệt bộ đáp án</strong> ({questions.length} câu hỏi,{' '}
                  {summaryStats.needsReview} câu còn cờ cần kiểm tra) trước khi giao cho học sinh.
                </span>
              </label>
            </div>
          )}
        </div>

        <footer className="quiz-wizard-foot">
          {step === 1 && (
            <>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  if (!questions.length) setQuestions([createEmptyQuestion(1)]);
                  setStep(4);
                }}
              >
                Tạo thủ công
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={!selectedFile}
                onClick={() => void runAiImport()}
              >
                <Sparkles size={15} /> Phân tích đề bằng Gemini AI
              </button>
            </>
          )}
          {step === 3 && (
            <>
              <button type="button" className="secondary-btn" onClick={() => setStep(1)}>
                Import file khác
              </button>
              <button type="button" className="primary-btn" onClick={() => setStep(4)}>
                Tiếp tục chỉnh sửa đáp án
              </button>
            </>
          )}
          {step === 4 && (
            <>
              <button type="button" className="secondary-btn" onClick={onClose}>
                Hủy
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={!questions.length}
                onClick={() => setStep(5)}
              >
                Thiết lập thời gian & Xuất bản
              </button>
            </>
          )}
          {step === 5 && (
            <>
              <button type="button" className="secondary-btn" onClick={() => setStep(4)}>
                Quay lại sửa câu hỏi
              </button>
              <button
                type="button"
                className="secondary-btn"
                disabled={saving}
                onClick={() => void saveAssignment('draft')}
              >
                Lưu bản nháp
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={saving || !teacherConfirmed}
                onClick={() => void saveAssignment('published')}
              >
                {saving ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
                Xuất bản bài tập
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
