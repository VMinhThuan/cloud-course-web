import { StudentSubmissions } from './HomeworkSubmission';
import { CloudUpload, Download, Eye, FileText, FolderOpen, Link2, Loader2, Pencil, Plus, Trash2, UploadCloud, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, primeCsrf } from '../../services/api';
import { parseDriveUrl } from '../../utils/drive';
import { MaterialPreviewModal, type PreviewMaterialItem } from '../common/MaterialPreviewModal';

type Category = 'handwritten' | 'printed' | 'homework' | 'answer' | 'reference';
type Provider = 'google_drive' | 'cloudinary';
type Material = {
  _id: string;
  title: string;
  description?: string;
  url: string;
  externalUrl?: string;
  storageProvider: Provider;
  type?: string;
  category: Category;
  resourceType?: string;
  pageCount?: number;
  originalFilename?: string;
  fileSize?: number | null;
};

const labels: Record<Category, string> = {
  handwritten: 'Bản viết tay',
  printed: 'Bản in',
  homework: 'Bài tập về nhà',
  answer: 'Đáp án',
  reference: 'Khác',
};
const categories: Array<Category | 'all'> = ['all', 'handwritten', 'printed', 'homework', 'answer', 'reference'];

function mapMaterialType(category: Category): 'lesson' | 'homework' | 'answer' | 'reference' {
  if (category === 'homework') return 'homework';
  if (category === 'answer') return 'answer';
  if (category === 'reference') return 'reference';
  return 'lesson';
}

function toPreviewItem(item: Material): PreviewMaterialItem {
  return {
    id: item._id,
    title: item.title,
    url: item.url,
    externalUrl: item.externalUrl,
    storageProvider: item.storageProvider,
    resourceType: item.resourceType,
    pageCount: item.pageCount,
    originalFilename: item.originalFilename,
  };
}

async function uploadPdfToCloudinary(
  file: File,
  sig: {
    apiKey: string;
    timestamp: number;
    folder: string;
    signature: string;
    resourceType?: string;
    uploadUrl: string;
    rawUploadUrl?: string;
    maxFileSize?: number;
  },
) {
  if (sig.maxFileSize && file.size > sig.maxFileSize) {
    const limitMb = Math.round(sig.maxFileSize / 1024 / 1024);
    throw new Error(`File "${file.name}" vượt quá giới hạn ${limitMb}MB.`);
  }

  const attempt = async (endpoint: string, resourceType: string) => {
    const body = new FormData();
    body.append('file', file);
    body.append('api_key', sig.apiKey);
    body.append('timestamp', String(sig.timestamp));
    body.append('folder', sig.folder);
    body.append('signature', sig.signature);
    body.append('resource_type', resourceType);
    const response = await fetch(endpoint, { method: 'POST', body });
    const result = await response.json();
    return { ok: response.ok && !result.error, status: response.status, result, resourceType };
  };

  const primaryType = sig.resourceType || 'image';
  const primary = await attempt(sig.uploadUrl, primaryType);
  if (primary.ok) return primary;

  if (primaryType !== 'raw' && sig.rawUploadUrl && primary.status >= 400 && primary.status < 500) {
    const fallback = await attempt(sig.rawUploadUrl, 'raw');
    if (fallback.ok) return fallback;
    throw new Error(fallback.result?.error?.message || 'Cloudinary từ chối upload file PDF.');
  }

  throw new Error(primary.result?.error?.message || 'Cloudinary từ chối upload file PDF.');
}

export function MaterialManager({ lessonId }: { lessonId: string }) {
  const [items, setItems] = useState<Material[]>([]);
  const [filter, setFilter] = useState<Category | 'all'>('all');
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Provider>('google_drive');
  const [form, setForm] = useState({ title: '', description: '', category: 'handwritten' as Category, url: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [previewItem, setPreviewItem] = useState<PreviewMaterialItem | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api
      .get(`/lessons/${lessonId}/materials`)
      .then(({ data }) => setItems(data.data as Material[]))
      .catch(() => toast.error('Không thể tải danh sách tài liệu.'));
  }, [lessonId]);

  const visible = filter === 'all' ? items : items.filter((item) => item.category === filter);
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const close = () => {
    setOpen(false);
    setFiles([]);
    setForm({ title: '', description: '', category: 'handwritten', url: '' });
  };

  const save = async () => {
    setBusy(true);
    try {
      await primeCsrf();
      let cloudinaryDeliveryBlocked = false;

      if (mode === 'google_drive') {
        const links = form.url.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (!links.length) throw new Error('Hãy dán ít nhất một link Google Drive.');
        for (const link of links) {
          const info = parseDriveUrl(link);
          if (!info.valid) throw new Error(`Link chưa hợp lệ: ${link}`);
          if (items.some((item) => (item.externalUrl || item.url) === link)) {
            toast.warning('Đã bỏ qua link trùng.');
            continue;
          }
          const { data } = await api.post(`/lessons/${lessonId}/materials`, {
            title: form.title.trim() || `Tài liệu ${items.length + 1}`,
            description: form.description,
            category: form.category,
            type: mapMaterialType(form.category),
            storageProvider: 'google_drive',
            url: link,
            externalUrl: link,
            driveFileId: info.fileId,
            status: 'visible',
            isPublished: true,
          });
          setItems((current) => [...current, data.data as Material]);
        }
      } else {
        if (!files.length) throw new Error('Hãy chọn ít nhất một file PDF.');
        for (const file of files) {
          const signature = await api.post('/materials/upload-signature');
          const { result: upload, resourceType } = await uploadPdfToCloudinary(file, signature.data.data);
          const { data } = await api.post(`/lessons/${lessonId}/materials`, {
            title: file.name.replace(/\.pdf$/i, ''),
            category: form.category,
            type: mapMaterialType(form.category),
            storageProvider: 'cloudinary',
            url: upload.secure_url,
            externalUrl: upload.secure_url,
            cloudinaryPublicId: upload.public_id,
            originalFilename: file.name,
            fileSize: file.size,
            mimeType: file.type || 'application/pdf',
            resourceType,
            pageCount: Number(upload.pages || 0),
            status: 'visible',
            isPublished: true,
          });
          const saved = data.data as Material;
          setItems((current) => [...current, saved]);

          try {
            const check = await api.get(`/materials/${saved._id}/file?check=1`);
            if (check.data?.data?.code === 'CLOUDINARY_PDF_BLOCKED') cloudinaryDeliveryBlocked = true;
          } catch {
            // Non-blocking diagnostic check
          }
        }
      }

      toast.success('Đã thêm tài liệu.');
      if (cloudinaryDeliveryBlocked) {
        toast.warning(
          'Cloudinary đang chặn tải file PDF gốc (401). Hãy vào Cloudinary Console → Settings → Security → bật "Allow delivery of PDF and ZIP files".',
        );
      }
      close();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể thêm tài liệu.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Xóa tài liệu này?')) return;
    try {
      await primeCsrf();
      await api.delete(`/materials/${id}`);
      setItems((current) => current.filter((item) => item._id !== id));
    } catch {
      toast.error('Không thể xóa tài liệu.');
    }
  };

  const edit = async (item: Material) => {
    const title = window.prompt('Tên tài liệu', item.title);
    if (!title || title === item.title) return;
    try {
      await primeCsrf();
      const { data } = await api.patch(`/materials/${item._id}`, { title });
      setItems((current) => current.map((row) => (row._id === item._id ? (data.data as Material) : row)));
    } catch {
      toast.error('Không thể cập nhật tài liệu.');
    }
  };

  const apiBase = api.defaults.baseURL || '/api';

  return (
    <section className="material-manager">
      <div className="resource-toolbar">
        <div>
          <p className="eyebrow">Nội dung buổi học</p>
          <h2><FolderOpen size={18} /> Tài liệu và bài tập <span>{items.length}</span></h2>
          <p>Tập trung bản viết tay, bản in, BTVN, đáp án và tài liệu khác.</p>
        </div>
        <button type="button" className="primary-btn" onClick={() => setOpen(true)}>
          <Plus size={15} /> Thêm tài liệu
        </button>
      </div>

      <div className="resource-filter-tabs">
        {categories.map((value) => (
          <button
            type="button"
            key={value}
            className={filter === value ? 'is-active' : ''}
            onClick={() => setFilter(value)}
          >
            {value === 'all' ? 'Tất cả' : labels[value]}{' '}
            <span>{value === 'all' ? items.length : items.filter((item) => item.category === value).length}</span>
          </button>
        ))}
      </div>

      <div className="material-list resource-list-builder">
        {visible.map((item) => {
          const downloadHref =
            item.storageProvider === 'cloudinary'
              ? `${apiBase}/materials/${item._id}/file?download=1`
              : item.url || item.externalUrl;
          return (
            <div key={item._id}>
              <article className="material-item">
                <span className="material-item-icon"><FileText size={16} /></span>
                <div>
                  <strong>{item.title}</strong>
                  <small>
                    <em>{labels[item.category]}</em> · {item.storageProvider === 'cloudinary' ? 'Cloudinary' : 'Google Drive'}
                    {item.fileSize ? ` · ${(item.fileSize / 1024 / 1024).toFixed(1)}MB` : ''}
                  </small>
                </div>
                <button
                  type="button"
                  className="material-preview-btn"
                  onClick={() => setPreviewItem(toPreviewItem(item))}
                >
                  <Eye size={14} /> Xem PDF
                </button>
                <a
                  href={downloadHref}
                  target="_blank"
                  rel="noreferrer"
                  title="Tải xuống / mở tab mới"
                  aria-label={`Tải ${item.title}`}
                >
                  <Download size={14} />
                </a>
                <button type="button" onClick={() => void edit(item)} aria-label="Sửa"><Pencil size={14} /></button>
                <button type="button" onClick={() => void remove(item._id)} aria-label="Xóa"><Trash2 size={15} /></button>
              </article>
              {(item.category === 'homework' || item.type === 'homework') && <StudentSubmissions materialId={item._id}/>}
            </div>
          );
        })}
        {!visible.length && (
          <div className="resource-empty">
            <FileText size={20} />
            <strong>Chưa có tài liệu</strong>
            <span>Nhấn “Thêm tài liệu” để bắt đầu.</span>
          </div>
        )}
      </div>

      {open && (
        <div className="builder-modal-backdrop" onClick={close}>
          <div className="builder-modal resource-modal" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={close}><X /></button>
            <h2>Thêm tài liệu</h2>
            <div className="resource-source-tabs">
              <button className={mode === 'google_drive' ? 'is-active' : ''} onClick={() => setMode('google_drive')}>
                <Link2 size={15} /> Dán link Google Drive
              </button>
              <button className={mode === 'cloudinary' ? 'is-active' : ''} onClick={() => setMode('cloudinary')}>
                <CloudUpload size={15} /> Upload từ thiết bị
              </button>
            </div>
            <label>
              Loại tài liệu
              <select value={form.category} onChange={(event) => update('category', event.target.value)}>
                {Object.entries(labels).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
            {mode === 'google_drive' ? (
              <>
                <label>
                  Tên tài liệu
                  <input
                    value={form.title}
                    onChange={(event) => update('title', event.target.value)}
                    placeholder="Có thể dùng chung cho một link"
                  />
                </label>
                <label>
                  Link Google Drive <small>Mỗi dòng một link</small>
                  <textarea
                    value={form.url}
                    onChange={(event) => update('url', event.target.value)}
                    placeholder="Dán một hoặc nhiều link..."
                  />
                </label>
              </>
            ) : (
              <>
                <button type="button" className="dropzone modal-dropzone" onClick={() => inputRef.current?.click()}>
                  <UploadCloud size={25} />
                  <strong>{files.length ? `${files.length} file PDF đã chọn` : 'Chọn nhiều file PDF'}</strong>
                  <small>Hỗ trợ xem trước PDF trực tiếp trên web (tối đa 10MB/file)</small>
                </button>
                <input
                  ref={inputRef}
                  hidden
                  type="file"
                  multiple
                  accept="application/pdf"
                  onChange={(event) => setFiles(Array.from(event.target.files || []))}
                />
              </>
            )}
            <button className="primary-btn modal-save" disabled={busy} onClick={() => void save()}>
              {busy ? <Loader2 size={15} className="spin" /> : <Plus size={15} />}
              {busy ? 'Đang lưu…' : 'Thêm tài liệu'}
            </button>
          </div>
        </div>
      )}

      <MaterialPreviewModal material={previewItem} onClose={() => setPreviewItem(null)} />
    </section>
  );
}

