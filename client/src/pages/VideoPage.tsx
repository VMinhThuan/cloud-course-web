import { HomeworkSubmission, workStatus } from '../components/lessons/HomeworkSubmission';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CirclePlay,
  Download,
  Eye,
  FileText,
  FileType,
  FolderOpen,
  HelpCircle,
  List,
  Play,
  RotateCw,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { MaterialPreviewModal } from '../components/common/MaterialPreviewModal';
import { StudentQuizModal } from '../components/learning/StudentQuizModal';
import { useAppStore } from '../stores/appStore';
import { useDrivePreview } from '../hooks/useDrivePreview';
import { api, primeCsrf } from '../services/api';
import { brand } from '../config/brand';
import type { Assignment, LessonMaterial, LessonVideo } from '../types';

type ApiVideo = Omit<LessonVideo, 'id'> & ({ _id: string } | { id: string });
type Tab = 'videos' | 'materials' | 'homework' | 'about';
type TimelineLesson = {
  _id: string;
  title: string;
  session: string;
  description?: string;
  classId: string;
  driveUrl?: string;
  fileId?: string;
  resourceKey?: string;
  videoCount: number;
  materialCount: number;
  progress?: { isCompleted?: boolean } | null;
};
type TimelineChapter = {
  _id: string;
  title: string;
  order: number;
  lessons: TimelineLesson[];
  completed: number;
  total: number;
};
type Timeline = {
  course: { name: string };
  chapters: TimelineChapter[];
  ungrouped: TimelineLesson[];
  progress: { completed: number; total: number; percentage: number };
  stats: { videos: number; materials: number };
};
const materialLabels: Record<LessonMaterial['type'], string> = {
  lesson: 'Tài liệu',
  homework: 'Bài tập về nhà',
  answer: 'Đáp án',
  reference: 'Tham khảo',
};

export function VideoPage() {
  const { lessonId, classId } = useParams();
  const { lessons, user } = useAppStore();
  const list = lessons.filter(
    (item) => item.status === 'published' && !item.hidden && (!classId || item.classId === classId),
  );
  const storeSelected = list.find((item) => item.id === lessonId) || list[0];
  const playerRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>('videos');
  const [videos, setVideos] = useState<LessonVideo[]>([]);
  const [materials, setMaterials] = useState<LessonMaterial[]>([]);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [contentLoading, setContentLoading] = useState(false);
  const [timelineLoading, setTimelineLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openChapters, setOpenChapters] = useState<Record<string, boolean>>({});
  const [previewMaterial, setPreviewMaterial] = useState<LessonMaterial | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<{
    assignmentId: string;
    attemptId?: string | null;
    viewOnlyResult?: boolean;
  } | null>(null);
  useEffect(() => {
    if (!classId) return;
    api
      .get(`/classes/${classId}/timeline`)
      .then(({ data }) => {
        const next = data.data as Timeline;
        setTimeline(next);
        setOpenChapters({
          ungrouped: true,
          ...Object.fromEntries(next.chapters.map((chapter) => [chapter._id, true])),
        });
      })
      .catch(() => setTimeline(null))
      .finally(() => setTimelineLoading(false));
  }, [classId]);
  const timelineSelected = timeline?.chapters
    .flatMap((chapter) => chapter.lessons)
    .concat(timeline.ungrouped)
    .find((item) => item._id === lessonId);
  const selected = (
    timelineSelected ? { ...storeSelected, ...timelineSelected, id: timelineSelected._id } : storeSelected
  ) as typeof storeSelected;
  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    setTab('videos');
    setSelectedVideoId('');
    setVideos([]);
    setMaterials([]);
    setAssignments([]);
    setPreviewMaterial(null);
    setContentLoading(true);
    void Promise.allSettled([
      api.get<{ data: ApiVideo[] }>(`/lessons/${selectedId}/videos`),
      api.get(`/lessons/${selectedId}/materials`),
      api.get(`/lessons/${selectedId}/assignments`),
    ]).then(([videoResult, materialResult, assignmentResult]) => {
      if (cancelled) return;
      if (videoResult.status === 'fulfilled') {
        setVideos(
          videoResult.value.data.data.map((video) => ({
            ...video,
            id: '_id' in video ? video._id : video.id,
          })),
        );
      }
      if (materialResult.status === 'fulfilled') {
        setMaterials(
          (materialResult.value.data.data as Array<Record<string, unknown>>).map((item) => ({
            ...item,
            id: String(item._id ?? item.id),
            url: String(item.externalUrl || item.url || ''),
          })) as LessonMaterial[],
        );
      }
      if (assignmentResult.status === 'fulfilled') {
        setAssignments((assignmentResult.value.data.data || []) as Assignment[]);
      }
      if (
        videoResult.status === 'fulfilled' &&
        !videoResult.value.data.data.length &&
        !selected?.driveUrl &&
        materialResult.status === 'fulfilled'
      ) {
        const items = materialResult.value.data.data as LessonMaterial[];
        if (items.some((i) => i.category === 'homework' || i.type === 'homework')) setTab('homework');
        else if (items.length) setTab('materials');
      }
      if (videoResult.status === 'rejected' || materialResult.status === 'rejected')
        toast.error('Một phần nội dung bài học chưa tải được. Hãy tải lại trang.');
      setContentLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);
  const legacyVideo: LessonVideo | undefined = selected
    ? {
        id: `legacy-${selected.id}`,
        title: selected.title,
        description: selected.description,
        originalUrl: selected.driveUrl,
        driveFileId: selected.fileId,
        resourceKey: selected.resourceKey,
        order: 0,
        status: 'visible',
      }
    : undefined;
  const visibleVideos = videos.length ? videos : legacyVideo?.originalUrl ? [legacyVideo] : [];
  const currentVideo = visibleVideos.find((item) => item.id === selectedVideoId) || visibleVideos[0];
  const info = useDrivePreview(currentVideo?.originalUrl || '');
  const selectedTimeline = timeline?.chapters
    .flatMap((chapter) => chapter.lessons)
    .concat(timeline.ungrouped)
    .find((item) => item._id === selected?.id);
  const allLessons = timeline
    ? timeline.chapters.flatMap((chapter) => chapter.lessons).concat(timeline.ungrouped)
    : list.map((item) => ({ ...item, _id: item.id, videoCount: 1, materialCount: 0, progress: null }));
  const index = selected ? allLessons.findIndex((item) => item._id === selected.id) : -1;
  const homework = materials.filter((item) => item.type === 'homework' || item.category === 'homework');
  const lessonMaterials = materials.filter((item) => !homework.includes(item));
  const completed = Boolean(selectedTimeline?.progress?.isCompleted);
  if (!selected)
    return (
      <div className="learning-empty">
        <BookOpen size={24} />
        <strong>Chưa có bài học để xem</strong>
        <span>{brand.teacher} chưa xuất bản bài giảng nào.</span>
      </div>
    );
  const navigateLesson = (id: string) => {
    const target = allLessons.find((item) => item._id === id);
    if (target) window.history.pushState({}, '', `/student/classes/${target.classId}/lessons/${target._id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
    setDrawerOpen(false);
  };
  const openVideo = async (video: LessonVideo) => {
    setSelectedVideoId(video.id);
    setTab('videos');
    setDrawerOpen(false);
    playerRef.current?.scrollIntoView({ block: 'nearest' });
    if (!video.id.startsWith('legacy-')) {
      try {
        await primeCsrf();
        await api.post(`/videos/${video.id}/open`);
      } catch {
        /* playback is independent from history */
      }
    }
  };
  const toggleComplete = async () => {
    if (user?.role !== 'student') {
      toast.info('Tài khoản giáo viên chỉ có thể xem, không lưu tiến độ học sinh.');
      return;
    }
    const next = !completed;
    const before = timeline;
    const updateLesson = (item: TimelineLesson) =>
      item._id === selected.id ? { ...item, progress: { isCompleted: next } } : item;
    setTimeline((current) =>
      current
        ? {
            ...current,
            progress: {
              ...current.progress,
              completed: current.progress.completed + (next ? 1 : -1),
              percentage: current.progress.total
                ? Math.round(((current.progress.completed + (next ? 1 : -1)) / current.progress.total) * 100)
                : 0,
            },
            ungrouped: current.ungrouped.map(updateLesson),
            chapters: current.chapters.map((chapter) => ({
              ...chapter,
              lessons: chapter.lessons.map(updateLesson),
              completed:
                chapter.completed +
                (chapter.lessons.some((item) => item._id === selected.id) ? (next ? 1 : -1) : 0),
            })),
          }
        : current,
    );
    try {
      await primeCsrf();
      await api.patch(`/lessons/${selected.id}/progress`, { completed: next });
      toast.success(next ? 'Đã đánh dấu hoàn thành.' : 'Đã bỏ đánh dấu hoàn thành.');
    } catch {
      setTimeline(before);
      toast.error('Không thể lưu tiến độ.');
    }
  };
  const apiBase = api.defaults.baseURL || '/api';
  const renderMaterial = (material: LessonMaterial) => {
    const downloadHref =
      material.storageProvider !== 'google_drive' && material.storageProvider
        ? `${apiBase}/materials/${material.id}/file?download=1`
        : material.url;
    return (
      <div
        className="learning-resource learning-resource-interactive"
        key={material.id}
        role="button"
        tabIndex={0}
        onClick={() => setPreviewMaterial(material)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setPreviewMaterial(material);
          }
        }}
      >
        <span className="resource-icon">
          <FileType size={18} />
        </span>
        <span>
          <strong>{material.title}</strong>
          <small>
            {materialLabels[material.type]}
            {material.storageProvider
              ? ` · ${material.storageProvider === 'google_drive' ? 'Google Drive' : 'Tệp đính kèm'}`
              : ''}
          </small>
        </span>
        <span className="resource-actions">
          <span className="resource-preview-pill">
            <Eye size={14} /> Xem trước
          </span>
          <a
            className="resource-download-btn"
            href={downloadHref}
            target="_blank"
            rel="noreferrer"
            title="Mở / tải xuống"
            aria-label={`Tải ${material.title}`}
            onClick={(event) => event.stopPropagation()}
          >
            <Download size={15} />
          </a>
        </span>
      </div>
    );
  };
  const currentContent = contentLoading ? (
    <div className="curriculum-skeleton">Đang tải nội dung…</div>
  ) : (
    <div className="lesson-outline">
      {visibleVideos.length > 0 && (
        <div>
          <h3>Video ({visibleVideos.length})</h3>
          {visibleVideos.map((video, i) => (
            <button
              key={video.id}
              aria-current={video.id === currentVideo?.id}
              onClick={() => void openVideo(video)}
            >
              <CirclePlay size={16} />
              <span>
                {i + 1}. {video.title}
              </span>
            </button>
          ))}
        </div>
      )}
      {(
        [
          { key: 'homework', title: 'Bài tập về nhà', items: homework, Icon: FolderOpen },
          { key: 'materials', title: 'Tài liệu', items: lessonMaterials, Icon: FileText },
        ] as const
      ).map(
        ({ key, title, items, Icon }) =>
          items.length > 0 && (
            <div key={key}>
              <h3>
                {title} ({items.length})
              </h3>
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setDrawerOpen(false);
                    setTab(key);
                    setPreviewMaterial(item);
                  }}
                >
                  <Icon size={16} />
                  <span>
                    {item.title}
                    {key === 'homework' && item.submission && (
                      <small className="work-complete">
                        <CircleCheck size={13} /> {workStatus(item)}
                      </small>
                    )}
                  </span>
                </button>
              ))}
            </div>
          ),
      )}
    </div>
  );
  const curriculum = (
    <CurriculumBody
      timeline={timeline}
      loading={timelineLoading}
      selectedId={selected.id}
      openChapters={openChapters}
      setOpenChapters={setOpenChapters}
      navigateLesson={navigateLesson}
      currentContent={currentContent}
    />
  );
  return (
    <div className="learning-page">
      <div className="learning-breadcrumb">
        <Link to={`/student/classes/${selected.classId}`}>
          <ChevronLeft size={15} /> Khóa học
        </Link>
        <span>/</span>
        <span>{timeline?.course.name || 'Không gian học tập'}</span>
      </div>
      <div className="learning-grid">
        <section className="learning-content">
          {currentVideo && (
            <div className="learning-player-wrap" ref={playerRef}>
              <div className="learning-player">
                {info.valid ? (
                  <iframe
                    key={currentVideo?.id}
                    src={info.embedUrl}
                    allow="autoplay; fullscreen"
                    allowFullScreen
                    title={currentVideo?.title || selected.title}
                  />
                ) : (
                  <div className="player-empty">
                    <strong>Video chưa có đường dẫn hợp lệ</strong>
                    <span>Hãy thử tải lại hoặc mở video trực tiếp trên Google Drive.</span>
                    <button onClick={() => toast.info('Hãy nhờ giáo viên kiểm tra quyền truy cập Google Drive.')}>
                      <HelpCircle size={15} /> Cần quyền truy cập?
                    </button>
                  </div>
                )}
              </div>
              <div className="player-status">
                <span>
                  <Play size={14} fill="currentColor" /> {currentVideo?.title || 'Video bài giảng'}
                </span>
                <button
                  onClick={() => {
                    const frame = document.querySelector<HTMLIFrameElement>('.learning-player iframe');
                    if (frame) frame.src = frame.src;
                    else toast.info('Bài giảng này chưa có link video.');
                  }}
                >
                  <RotateCw size={14} /> Tải lại
                </button>
              </div>
            </div>
          )}
          <div className="learning-heading">
            <div>
              <p className="learning-kicker">Chương · Buổi {selected.session}</p>
              <h1>{selected.title}</h1>
              <div className="learning-meta">
                <span>
                  <Play size={14} /> {visibleVideos.length} video
                </span>
                <span>
                  <FileText size={14} /> {lessonMaterials.length} tài liệu
                </span>
                {homework.length > 0 && (
                  <span>
                    <FolderOpen size={14} /> {homework.length} BTVN
                  </span>
                )}
              </div>
            </div>
            <button className="mobile-outline-button" onClick={() => setDrawerOpen(true)}>
              <List size={17} /> Danh sách bài học
            </button>
          </div>
          <div className="learning-actions">
            <button
              className="learning-secondary"
              disabled={index <= 0}
              onClick={() => index > 0 && navigateLesson(allLessons[index - 1]._id)}
            >
              <ChevronLeft size={16} /> Bài trước
            </button>
            <button
              className={`learning-complete ${completed ? 'is-complete' : ''}`}
              onClick={() => void toggleComplete()}
            >
              {completed ? <Check size={16} /> : <CircleCheck size={16} />}
              {completed ? 'Đã hoàn thành' : 'Đánh dấu hoàn thành'}
            </button>
            <button
              className="learning-next"
              disabled={index < 0 || index >= allLessons.length - 1}
              onClick={() => index < allLessons.length - 1 && navigateLesson(allLessons[index + 1]._id)}
            >
              Bài tiếp theo <ChevronRight size={16} />
            </button>
          </div>
          <div className="learning-tabs" role="tablist">
            <button className={tab === 'videos' ? 'is-active' : ''} onClick={() => setTab('videos')}>
              <Play size={16} /> Video <span>{visibleVideos.length}</span>
            </button>
            <button className={tab === 'materials' ? 'is-active' : ''} onClick={() => setTab('materials')}>
              <FileText size={16} /> Tài liệu <span>{lessonMaterials.length}</span>
            </button>
            <button className={tab === 'homework' ? 'is-active' : ''} onClick={() => setTab('homework')}>
              <FolderOpen size={16} /> Bài tập về nhà <span>{assignments.length + homework.length}</span>
            </button>
            <button className={tab === 'about' ? 'is-active' : ''} onClick={() => setTab('about')}>
              <BookOpen size={16} /> Giới thiệu
            </button>
          </div>
          <div className="learning-panel">
            {contentLoading ? (
              <div className="learning-loading">Đang tải nội dung bài học…</div>
            ) : tab === 'videos' ? (
              <div className="video-list">
                {visibleVideos.map((video, itemIndex) => (
                  <button
                    className={`video-list-row ${video.id === currentVideo?.id ? 'is-selected' : ''}`}
                    key={video.id}
                    onClick={() => void openVideo(video)}
                  >
                    <span className="video-number">{String(itemIndex + 1).padStart(2, '0')}</span>
                    <span className="video-play">
                      <Play size={15} fill="currentColor" />
                    </span>
                    <span>
                      <strong>{video.title}</strong>
                      <small>{video.id === currentVideo?.id ? 'Đang xem' : 'Xem video'}</small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!visibleVideos.length && (
                  <div className="learning-empty-inline">Chưa có video trong buổi học này.</div>
                )}
              </div>
            ) : tab === 'materials' ? (
              <div className="resource-list">
                {lessonMaterials.map(renderMaterial)}
                {!lessonMaterials.length && (
                  <div className="learning-empty-inline">Chưa có tài liệu cho bài học này.</div>
                )}
              </div>
            ) : tab === 'homework' ? (
              <div className="resource-list">
                {assignments.map((quiz) => {
                  const summary = quiz.studentSummary;
                  return (
                    <div key={quiz._id} className="quiz-assignment-card">
                      <div>
                        <span className="quiz-card-badge">Trắc nghiệm tự chấm điểm</span>
                        <strong>{quiz.title}</strong>
                        <small>
                          {quiz.questionCount ?? quiz.questions?.length ?? 0} câu ·{' '}
                          {quiz.durationMinutes ? `${quiz.durationMinutes} phút` : 'Không giới hạn'}
                          {quiz.maxAttempts ? ` · Tối đa ${quiz.maxAttempts} lượt` : ''}
                          {summary?.bestScoreOn10 !== null && summary?.bestScoreOn10 !== undefined
                            ? ` · Điểm cao nhất: ${summary.bestScoreOn10}/10`
                            : ''}
                        </small>
                      </div>
                      <div className="quiz-card-actions">
                        {summary?.latestAttemptId && (
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={() =>
                              setActiveQuiz({
                                assignmentId: quiz._id,
                                attemptId: summary.latestAttemptId,
                                viewOnlyResult: true,
                              })
                            }
                          >
                            Xem kết quả
                          </button>
                        )}
                        {user?.role === 'student' && summary?.canStart && (
                          <button
                            type="button"
                            className="primary-btn"
                            onClick={() =>
                              setActiveQuiz({
                                assignmentId: quiz._id,
                                attemptId: summary.inProgressAttemptId,
                                viewOnlyResult: false,
                              })
                            }
                          >
                            {summary.inProgressAttemptId ? 'Tiếp tục làm bài' : 'Làm bài ngay'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {homework.map((item) => (
                  <div key={item.id} className="homework-item">
                    {renderMaterial(item)}
                    {user?.role === 'student' && (
                      <HomeworkSubmission
                        item={item}
                        onSaved={(submission) =>
                          setMaterials((current) =>
                            current.map((material) =>
                              material.id === item.id ? { ...material, submission, reminder: false } : material,
                            ),
                          )
                        }
                      />
                    )}
                  </div>
                ))}
                {!assignments.length && !homework.length && (
                  <div className="learning-empty-inline">Bài học này chưa có bài tập về nhà.</div>
                )}
              </div>
            ) : (
              <div className="learning-about">
                <h2>Về bài học này</h2>
                <p>
                  {selected.description ||
                    'Nội dung bài học được cô giáo chuẩn bị để bạn học theo từng bước, xem lại khi cần và tự tin hoàn thành tiến độ của mình.'}
                </p>
              </div>
            )}
          </div>
        </section>
        <aside className="curriculum-sidebar">{curriculum}</aside>
      </div>
      {drawerOpen && (
        <div className="curriculum-backdrop" onClick={() => setDrawerOpen(false)}>
          <aside className="curriculum-drawer" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-handle" />
            <div className="drawer-header">
              <div>
                <span className="learning-kicker">Lộ trình học tập</span>
                <h2>Nội dung khóa học</h2>
              </div>
              <button onClick={() => setDrawerOpen(false)} aria-label="Đóng danh sách bài học">
                <X size={20} />
              </button>
            </div>
            {curriculum}
          </aside>
        </div>
      )}
      <MaterialPreviewModal material={previewMaterial} onClose={() => setPreviewMaterial(null)} />
      {activeQuiz && (
        <StudentQuizModal
          assignmentId={activeQuiz.assignmentId}
          initialAttemptId={activeQuiz.attemptId}
          viewOnlyResult={activeQuiz.viewOnlyResult}
          onClose={() => setActiveQuiz(null)}
          onSubmitted={() => {
            if (selectedId) {
              void api
                .get(`/lessons/${selectedId}/assignments`)
                .then(({ data }) => setAssignments((data.data || []) as Assignment[]))
                .catch(() => undefined);
            }
          }}
        />
      )}
    </div>
  );
}

function CurriculumBody({
  timeline,
  loading,
  selectedId,
  openChapters,
  setOpenChapters,
  navigateLesson,
  currentContent,
}: {
  currentContent: ReactNode;
  timeline: Timeline | null;
  loading: boolean;
  selectedId: string;
  openChapters: Record<string, boolean>;
  setOpenChapters: Dispatch<SetStateAction<Record<string, boolean>>>;
  navigateLesson: (id: string) => void;
}) {
  const groups = [
    ...(timeline?.chapters || []),
    ...(timeline?.ungrouped.length
      ? [
          {
            _id: 'ungrouped',
            title: 'Bài học khác',
            lessons: timeline.ungrouped,
            completed: timeline.ungrouped.filter((item) => item.progress?.isCompleted).length,
            total: timeline.ungrouped.length,
            order: 99,
          },
        ]
      : []),
  ];
  return (
    <>
      <div className="curriculum-head">
        <div>
          <span className="learning-kicker">Lộ trình học tập</span>
          <h2>Nội dung khóa học</h2>
        </div>
        <span className="curriculum-total">
          {timeline?.progress.completed || 0}/{timeline?.progress.total || 0}
        </span>
      </div>
      <div className="curriculum-progress">
        <div>
          <span>Tiến độ khóa học</span>
          <strong>{timeline?.progress.percentage || 0}%</strong>
        </div>
        <div className="curriculum-progress-bar">
          <i style={{ width: `${timeline?.progress.percentage || 0}%` }} />
        </div>
      </div>
      {loading ? (
        <div className="curriculum-skeleton">Đang tải lộ trình…</div>
      ) : groups.length ? (
        <div className="chapter-list">
          {groups.map((chapter, chapterIndex) => (
            <div className="curriculum-chapter" key={chapter._id}>
              <button
                className="chapter-toggle"
                onClick={() =>
                  setOpenChapters((current) => ({ ...current, [chapter._id]: !current[chapter._id] }))
                }
              >
                <span>
                  <b>Chương {chapterIndex + 1}</b>
                  <strong>{chapter.title}</strong>
                  <small>
                    {chapter.completed}/{chapter.total} bài hoàn thành
                  </small>
                </span>
                {openChapters[chapter._id] ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
              </button>
              {openChapters[chapter._id] && (
                <div className="chapter-lessons">
                  {chapter.lessons.map((lesson) => {
                    const isCurrent = lesson._id === selectedId;
                    const isComplete = Boolean(lesson.progress?.isCompleted);
                    return (
                      <div key={lesson._id}>
                        <button
                          className={`curriculum-lesson ${isCurrent ? 'is-current' : ''}`}
                          onClick={() => navigateLesson(lesson._id)}
                        >
                          {isComplete ? <CircleCheck size={18} /> : <CirclePlay size={18} />}
                          <span>
                            <strong>{lesson.title}</strong>
                            {!isCurrent && (
                              <small>
                                {lesson.videoCount || 0} video · {lesson.materialCount || 0} tài liệu
                              </small>
                            )}
                          </span>
                        </button>
                        {isCurrent && currentContent}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="curriculum-empty">Khóa học chưa có chương và bài học.</div>
      )}
    </>
  );
}
