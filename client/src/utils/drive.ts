export interface DriveInfo { valid: boolean; message: string; fileId?: string; resourceKey?: string; embedUrl?: string; }
export function parseDriveUrl(raw: string): DriveInfo {
  if (!raw?.trim()) return { valid: false, message: 'Dán đường dẫn video Google Drive để xem trước.' };
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return { valid: false, message: 'Đường dẫn chưa đúng định dạng.' }; }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'drive.google.com' && host !== 'docs.google.com') return { valid: false, message: 'Chỉ hỗ trợ đường dẫn từ drive.google.com.' };
  const pathMatch = url.pathname.match(/\/(file|document|presentation|spreadsheets)\/d\/([^/]+)/);
  const kind = pathMatch?.[1] || 'file';
  const fileId = pathMatch?.[2] || url.searchParams.get('id') || '';
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) return { valid: false, message: 'Không tìm thấy File ID trong đường dẫn này.' };
  const resourceKey = url.searchParams.get('resourcekey') || undefined;
  const query = resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : '';
  const embedBase =
    kind === 'file'
      ? `https://drive.google.com/file/d/${fileId}/preview`
      : `https://docs.google.com/${kind}/d/${fileId}/preview`;
  return { valid: true, message: 'Link hợp lệ — đã sẵn sàng xem trước.', fileId, resourceKey, embedUrl: `${embedBase}${query}` };
}
