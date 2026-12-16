export async function uploadMaterial(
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
    throw new Error(fallback.result?.error?.message || 'Cloudinary từ chối upload tệp.');
  }

  throw new Error(primary.result?.error?.message || 'Cloudinary từ chối upload tệp.');
}
