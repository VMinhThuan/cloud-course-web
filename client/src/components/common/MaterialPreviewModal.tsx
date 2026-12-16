import axios from 'axios';
import { AlertTriangle, Download, ExternalLink, FileText, Loader2, RotateCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../services/api';
import { parseDriveUrl } from '../../utils/drive';

export interface PreviewMaterialItem {
  id: string;
  title: string;
  url: string;
  externalUrl?: string;
  storageProvider?: 'cloudinary' | 'google_drive' | 'private';
  resourceType?: string;
  pageCount?: number;
  originalFilename?: string;
}

type PreviewState =
  | { kind: 'drive'; embedUrl: string; externalUrl: string }
  | { kind: 'loading' }
  | { kind: 'blob'; blobUrl: string }
  | { kind: 'pages'; pageUrls: string[] }
  | { kind: 'error'; message: string; code?: string; externalUrl: string };

async function readBlobError(error: unknown): Promise<{ message: string; code?: string }> {
  if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
    try {
      const text = await error.response.data.text();
      const parsed = JSON.parse(text) as { error?: string; code?: string };
      return {
        message: parsed.error || 'Không thể tải tài liệu PDF.',
        code: parsed.code,
      };
    } catch {
      return { message: 'Không thể tải tài liệu PDF.' };
    }
  }
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { error?: string; code?: string } | undefined;
    if (data?.error) return { message: data.error, code: data.code };
  }
  return { message: 'Không thể tải bản xem trước tài liệu.' };
}

function isCloudinaryImagePdf(material: PreviewMaterialItem, targetUrl: string) {
  return material.resourceType === 'image' || targetUrl.includes('/image/upload/');
}

async function fetchCloudinaryPageImages(
  materialId: string,
  knownCount: number,
  signal: AbortSignal,
): Promise<string[]> {
  const maxPages = knownCount > 0 ? Math.min(knownCount, 100) : 50;
  const urls: string[] = [];

  for (let page = 1; page <= maxPages; page += 1) {
    if (signal.aborted) break;
    try {
      const response = await api.get<Blob>(`/materials/${materialId}/file?page=${page}`, {
        responseType: 'blob',
        signal,
      });
      const rawType = response.headers['content-type'];
      const blob = new Blob([response.data], {
        type: typeof rawType === 'string' ? rawType : 'image/jpeg',
      });
      urls.push(URL.createObjectURL(blob));
    } catch {
      // Stop probing when page N does not exist (e.g., 404/502)
      break;
    }
  }

  return urls;
}

/**
 * Full-height modal for previewing Google Drive documents and Cloudinary PDFs
 * directly inside the web application without forcing a tab switch.
 */
export function MaterialPreviewModal({
  material,
  onClose,
}: {
  material: PreviewMaterialItem | null;
  onClose: () => void;
}) {
  const [state, setState] = useState<PreviewState>({ kind: 'loading' });
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!material) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [material, onClose]);

  useEffect(() => {
    if (!material) return;
    const targetUrl = material.externalUrl || material.url || '';
    const drive = parseDriveUrl(targetUrl);
    if (drive.valid && drive.embedUrl) {
      setState({ kind: 'drive', embedUrl: drive.embedUrl, externalUrl: targetUrl });
      return;
    }

    let cancelled = false;
    let createdBlobUrl = '';
    let createdPageUrls: string[] = [];
    const controller = new AbortController();

    setState({ kind: 'loading' });
    api
      .get<Blob>(`/materials/${material.id}/file`, {
        responseType: 'blob',
        signal: controller.signal,
      })
      .then((response) => {
        if (cancelled) return;
        const rawType = response.headers['content-type'];
        const pdfBlob = new Blob([response.data], {
          type: typeof rawType === 'string' ? rawType : 'application/pdf',
        });
        createdBlobUrl = URL.createObjectURL(pdfBlob);
        setState({ kind: 'blob', blobUrl: createdBlobUrl });
      })
      .catch(async (error) => {
        if (cancelled || axios.isCancel(error)) return;
        const parsed = await readBlobError(error);
        if (cancelled) return;

        if (isCloudinaryImagePdf(material, targetUrl)) {
          const pageUrls = await fetchCloudinaryPageImages(
            material.id,
            material.pageCount || 0,
            controller.signal,
          );
          if (cancelled) {
            pageUrls.forEach((url) => URL.revokeObjectURL(url));
            return;
          }
          if (pageUrls.length > 0) {
            createdPageUrls = pageUrls;
            setState({ kind: 'pages', pageUrls });
            return;
          }
        }

        setState({
          kind: 'error',
          message: parsed.message,
          code: parsed.code,
          externalUrl: targetUrl,
        });
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
      createdPageUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [material, reloadTick]);

  if (!material) return null;

  const targetUrl = material.externalUrl || material.url || '';
  const downloadFilename = material.originalFilename || `${material.title || 'tai-lieu'}.pdf`;

  const triggerDownload = async () => {
    if (state.kind === 'blob') {
      const anchor = document.createElement('a');
      anchor.href = state.blobUrl;
      anchor.download = downloadFilename;
      anchor.click();
      return;
    }
    if (material.storageProvider === 'cloudinary' || material.storageProvider === 'private') {
      try {
        const response = await api.get<Blob>(`/materials/${material.id}/file?download=1`, {
          responseType: 'blob',
        });
        const url = URL.createObjectURL(response.data);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = downloadFilename;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        const parsed = await readBlobError(error);
        toast.error(parsed.message);
      }
      return;
    }
    if (targetUrl) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="builder-modal-backdrop pdf-preview-backdrop" onClick={onClose}>
      <div className="builder-modal pdf-preview-modal" onClick={(event) => event.stopPropagation()}>
        <header className="pdf-preview-head">
          <div className="pdf-preview-title">
            <span className="pdf-preview-icon">
              <FileText size={18} />
            </span>
            <div>
              <h2>{material.title}</h2>
              <small>
                {material.storageProvider === 'private' ? 'Tệp đính kèm' : material.storageProvider === 'cloudinary' ? 'Cloudinary' : 'Google Drive'}
                {material.originalFilename ? ` · ${material.originalFilename}` : ''}
              </small>
            </div>
          </div>
          <div className="pdf-preview-actions">
            {state.kind === 'blob' && (
              <a
                className="secondary-btn"
                href={state.blobUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={14} /> Mở tab mới
              </a>
            )}
            {state.kind === 'drive' && (
              <a
                className="secondary-btn"
                href={state.externalUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={14} /> Mở Drive
              </a>
            )}
            <button type="button" className="secondary-btn" onClick={() => void triggerDownload()}>
              <Download size={14} /> Tải xuống
            </button>
            <button type="button" className="pdf-close-btn" onClick={onClose} aria-label="Đóng xem trước">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="pdf-preview-body">
          {state.kind === 'loading' && (
            <div className="pdf-preview-state">
              <Loader2 size={26} className="spin" />
              <strong>Đang tải bản xem trước tài liệu…</strong>
            </div>
          )}

          {state.kind === 'drive' && (
            <iframe
              className="pdf-preview-frame"
              src={state.embedUrl}
              allow="autoplay"
              title={material.title}
            />
          )}

          {state.kind === 'blob' && /\.(png|jpe?g)$/i.test(downloadFilename) && (
            <img className="pdf-preview-frame" style={{ objectFit: 'contain' }} src={state.blobUrl} alt={material.title} />
          )}
          {state.kind === 'blob' && !/\.(png|jpe?g)$/i.test(downloadFilename) && (
            <iframe
              className="pdf-preview-frame"
              src={state.blobUrl}
              title={material.title}
            />
          )}

          {state.kind === 'pages' && (
            <div className="pdf-pages-viewer">
              <div className="pdf-pages-notice">
                <AlertTriangle size={15} />
                <span>
                  Đang hiển thị {state.pageUrls.length} trang PDF dạng ảnh. Để tải file PDF gốc, giáo viên cần bật{' '}
                  <strong>Allow delivery of PDF and ZIP files</strong> trong Cloudinary Console → Settings → Security.
                </span>
              </div>
              {state.pageUrls.map((pageUrl, idx) => (
                <figure key={pageUrl} className="pdf-page-sheet">
                  <img
                    src={pageUrl}
                    alt={`${material.title} - Trang ${idx + 1}`}
                    loading="lazy"
                  />
                  <figcaption>Trang {idx + 1}/{state.pageUrls.length}</figcaption>
                </figure>
              ))}
            </div>
          )}

          {state.kind === 'error' && (
            <div className="pdf-preview-state is-error">
              <AlertTriangle size={28} />
              <strong>Không thể xem trước tệp</strong>
              <p>{state.message}</p>
              {state.code === 'CLOUDINARY_PDF_BLOCKED' && (
                <ol className="pdf-fix-steps">
                  <li>Đăng nhập vào <strong>Cloudinary Console</strong>.</li>
                  <li>Vào <strong>Settings (bánh răng) → Security</strong>.</li>
                  <li>Tìm mục <strong>PDF and ZIP files delivery</strong>, tích chọn <strong>Allow delivery of PDF and ZIP files</strong> rồi nhấn <strong>Save</strong>.</li>
                </ol>
              )}
              <div className="pdf-error-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setReloadTick((tick) => tick + 1)}
                >
                  <RotateCw size={14} /> Thử tải lại
                </button>
                {state.externalUrl && (
                  <a
                    className="secondary-btn"
                    href={state.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} /> Mở link gốc
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
