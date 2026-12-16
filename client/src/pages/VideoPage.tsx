import { ChevronLeft, ChevronRight, FileText, HelpCircle, PanelRightClose, Play, RotateCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAppStore } from '../stores/appStore';
import { useDrivePreview } from '../hooks/useDrivePreview';
import { api, primeCsrf } from '../services/api';
import { brand } from '../config/brand';
import type { LessonMaterial, LessonVideo } from '../types';

type Tab = 'videos' | 'materials';
const materialLabels: Record<LessonMaterial['type'], string> = { lesson: 'Tài liệu', homework: 'BTVN', answer: 'Đáp án', reference: 'Tham khảo' };

export function VideoPage() {
  const { lessonId, classId } = useParams();
  const { lessons, classes } = useAppStore();
  const list = lessons.filter((item) => item.status === 'published' && !item.hidden && (!classId || item.classId === classId));
  const selected = list.find((item) => item.id === lessonId) || list[0];
  const [tab, setTab] = useState<Tab>('videos');
  const [videos, setVideos] = useState<LessonVideo[]>([]);
  const [materials, setMaterials] = useState<LessonMaterial[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [contentLoading, setContentLoading] = useState(false);

  useEffect(() => {
    if (!selected) return;
    setTab('videos'); setSelectedVideoId(''); setContentLoading(true);
    Promise.all([api.get(`/lessons/${selected.id}/videos`), api.get(`/lessons/${selected.id}/materials`)]).then(([videoResponse, materialResponse]) => {
      setVideos(videoResponse.data.data as LessonVideo[]); setMaterials((materialResponse.data.data as Array<Record<string, unknown>>).map((item) => ({ ...item, id: String(item._id), url: String(item.externalUrl || item.url || '') })) as LessonMaterial[]);
    }).catch(() => { setVideos([]); setMaterials([]); }).finally(() => setContentLoading(false));
  }, [selected?.id]);

  const legacyVideo: LessonVideo | undefined = selected ? { id: `legacy-${selected.id}`, title: selected.title, description: selected.description, originalUrl: selected.driveUrl, driveFileId: selected.fileId, resourceKey: selected.resourceKey, order: 0, status: 'visible' } : undefined;
  const visibleVideos = videos.length ? videos : (legacyVideo?.originalUrl ? [legacyVideo] : []);
  const currentVideo = visibleVideos.find((item) => item.id === selectedVideoId) || visibleVideos[0];
  const info = useDrivePreview(currentVideo?.originalUrl || '');
  const index = selected ? list.findIndex((item) => item.id === selected.id) : -1;
  const classroom = selected ? classes.find((item) => item.id === selected.classId) : undefined;
  if (!selected) return <div className="page-wrap"><div className="empty-state"><strong>Chưa có nội dung để xem</strong>{brand.teacher} chưa xuất bản bài giảng nào.</div></div>;
  const openVideo = async (video: LessonVideo) => { setSelectedVideoId(video.id); if (!video.id.startsWith('legacy-')) { try { await primeCsrf(); await api.post(`/videos/${video.id}/open`); } catch { /* history must not interrupt playback */ } } window.scrollTo({ top: 0, behavior: 'smooth' }); };

  return <div className="page-wrap"><div className="page-heading"><div><p className="eyebrow"><Link className="back-link" to={`/student/classes/${selected.classId}`}>← {classroom?.name || 'Khóa học'}</Link> · Buổi {selected.session}</p><h1>{selected.title}</h1><p>{selected.description || `Bài giảng được chuẩn bị bởi ${brand.teacher}.`}</p></div></div><div className="student-layout"><section><div className="player-card"><div className="player-frame">{info.valid ? <iframe src={info.embedUrl} allow="autoplay; fullscreen" allowFullScreen title={currentVideo?.title || selected.title} /> : <div className="player-empty"><strong>Video chưa có đường dẫn hợp lệ</strong><span>Hãy thử tải lại hoặc mở video trực tiếp trên Google Drive.</span></div>}</div><div className="player-copy"><div className="player-copy-heading"><div><h2>{currentVideo?.title || selected.title}</h2><p>{currentVideo?.description || selected.description || 'Video bài giảng Sinh học'} · {selected.date}</p></div><span className="content-count">{visibleVideos.length} video</span></div><div className="player-tools"><button onClick={() => { const frame = document.querySelector<HTMLIFrameElement>('.player-frame iframe'); if (frame) frame.src = frame.src; else toast.info('Bài giảng này chưa có link video.'); }}><RotateCw size={14} /> Thử tải lại</button><button onClick={() => toast.info(`Hãy nhờ ${brand.teacher} mở quyền “Bất kỳ ai có đường liên kết” trên Google Drive.`)}><HelpCircle size={14} /> Cần quyền truy cập?</button><span className="player-next">{index > 0 && <Link to={`/student/classes/${selected.classId}/lessons/${list[index - 1].id}`}><ChevronLeft size={14} /> Trước</Link>}{index < list.length - 1 && <Link to={`/student/classes/${selected.classId}/lessons/${list[index + 1].id}`}><ChevronRight size={14} /> Tiếp</Link>}</span></div></div></div><div className="lesson-content-tabs"><button className={tab === 'videos' ? 'is-active' : ''} onClick={() => setTab('videos')}>Video <span>{visibleVideos.length}</span></button><button className={tab === 'materials' ? 'is-active' : ''} onClick={() => setTab('materials')}>Tài liệu <span>{materials.length}</span></button></div>{contentLoading ? <div className="content-loading">Đang tải nội dung buổi học…</div> : tab === 'videos' ? <div className="content-list">{visibleVideos.map((video, itemIndex) => <button className={`content-row ${video.id === currentVideo?.id ? 'is-selected' : ''}`} key={video.id} onClick={() => void openVideo(video)}><span className="content-index">{itemIndex + 1}</span><span className="content-icon"><Play size={15} /></span><span className="content-name"><strong>{video.title}</strong><small>{video.id === currentVideo?.id ? 'Đang xem' : 'Chưa mở'}</small></span><span className="content-arrow">→</span></button>)}{!visibleVideos.length && <div className="empty-state"><strong>Chưa có video</strong>Giáo viên sẽ cập nhật video cho buổi học này.</div>}</div> : <div className="content-list">{materials.map((material, itemIndex) => <a className="content-row" key={material.id} href={material.url} target="_blank" rel="noreferrer"><span className="content-index">{itemIndex + 1}</span><span className="content-icon"><FileText size={15} /></span><span className="content-name"><strong>{material.title}</strong><small>{materialLabels[material.type]}</small></span><span className="content-arrow">↗</span></a>)}{!materials.length && <div className="empty-state"><strong>Chưa có tài liệu</strong>Giáo viên sẽ bổ sung tài liệu sau.</div>}</div>}</section><aside className="playlist"><div className="playlist-heading"><h2>Các buổi học</h2><PanelRightClose size={16} /></div>{list.map((item) => <Link className={`playlist-item ${item.id === selected.id ? 'is-active' : ''}`} to={`/student/classes/${item.classId}/lessons/${item.id}`} key={item.id}><span className="playlist-thumb"><Play size={14} /></span><span><strong>{item.title}</strong><small>Buổi {item.session} · {item.date}</small></span></Link>)}</aside></div></div>;
}
