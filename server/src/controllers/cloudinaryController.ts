import { publishedLesson, studentMaterials } from '../services/homework.js';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { connectMongo } from '../config/mongo.js';
import { env } from '../config/env.js';
import { Enrollment } from '../models/Enrollment.js';
import { Lesson } from '../models/Lesson.js';
import { Material } from '../models/Material.js';

const activeEnrollment = (extra: Record<string, unknown> = {}) => ({
  $and: [extra, { $or: [{ status: 'active' }, { status: { $exists: false }, active: true }] }],
});

function inferCloudinaryMeta(targetUrl: string, storedPublicId?: string, storedResourceType?: string) {
  const resourceType: 'image' | 'raw' =
    storedResourceType === 'image' || targetUrl.includes('/image/upload/')
      ? 'image'
      : 'raw';
  let publicId = (storedPublicId || '').trim();
  if (!publicId && targetUrl) {
    const match = targetUrl.match(/\/upload\/(?:v\d+\/)?(.+)$/);
    if (match?.[1]) publicId = decodeURIComponent(match[1].split('?')[0]);
  }
  return { resourceType, publicId };
}

function buildSignedDownloadUrl(publicId: string, resourceType: 'image' | 'raw') {
  const timestamp = Math.floor(Date.now() / 1000);
  const cleanId = resourceType === 'image' ? publicId.replace(/\.pdf$/i, '') : publicId;
  const params: Record<string, string> =
    resourceType === 'image'
      ? { format: 'pdf', public_id: cleanId, timestamp: String(timestamp) }
      : { public_id: cleanId, timestamp: String(timestamp) };
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  const signature = crypto.createHash('sha1').update(`${toSign}${env.cloudinaryApiSecret}`).digest('hex');
  const query = new URLSearchParams({
    ...params,
    api_key: env.cloudinaryApiKey,
    signature,
  });
  return `https://api.cloudinary.com/v1_1/${env.cloudinaryCloudName}/${resourceType}/download?${query.toString()}`;
}

async function fetchCloudinaryAsset(
  targetUrl: string,
  publicId: string,
  resourceType: 'image' | 'raw',
  page?: number,
) {
  if (page && page >= 1 && resourceType === 'image' && env.cloudinaryCloudName && publicId) {
    const cleanId = publicId.replace(/\.pdf$/i, '');
    const pageUrl = `https://res.cloudinary.com/${env.cloudinaryCloudName}/image/upload/pg_${page},w_1400,f_jpg,q_auto/${cleanId}.jpg`;
    return fetch(pageUrl, { cache: 'no-store' });
  }
  const direct = await fetch(targetUrl, { cache: 'no-store' });
  if (direct.ok) return direct;
  if ((direct.status === 401 || direct.status === 403) && env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret && publicId) {
    const signedUrl = buildSignedDownloadUrl(publicId, resourceType);
    const signed = await fetch(signedUrl, { cache: 'no-store' });
    if (signed.ok) return signed;
    return signed;
  }
  return direct;
}

export function cloudinaryUploadSignature(req: Request, res: Response) {
  if (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret) {
    return res.status(503).json({ error: 'Cloudinary chưa được cấu hình. Bạn vẫn có thể dùng link Google Drive.' });
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `sinh-hoc-co-ngo-anh/materials/${req.user!.sub}`;
  const signature = crypto.createHash('sha1').update(`folder=${folder}&timestamp=${timestamp}${env.cloudinaryApiSecret}`).digest('hex');
  res.json({
    data: {
      cloudName: env.cloudinaryCloudName,
      apiKey: env.cloudinaryApiKey,
      timestamp,
      folder,
      signature,
      resourceType: 'image',
      uploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudinaryCloudName}/image/upload`,
      rawUploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudinaryCloudName}/raw/upload`,
      maxFileSize: env.cloudinaryMaxFileSize,
    },
  });
}

export async function streamMaterialFile(req: Request, res: Response) {
  await connectMongo();
  const material = await Material.findOne({ _id: req.params.id, ...(req.user?.role === 'student' ? studentMaterials(req.user.sub) : {}) }).lean();
  if (!material) return res.status(404).json({ error: 'Không tìm thấy tài liệu.' });
  const lesson = await Lesson.findById(material.lessonId).lean();
  if (!lesson) return res.status(404).json({ error: 'Không tìm thấy bài học.' });

  if (req.user?.role === 'teacher') {
    if (String(lesson.ownerId) !== req.user.sub) return res.status(403).json({ error: 'Không có quyền truy cập.' });
  } else {
    const enrolled = await Enrollment.exists(activeEnrollment({ studentId: req.user?.sub, classroomId: lesson.classId }));
    if (!enrolled || !await publishedLesson(lesson)) {
      return res.status(404).json({ error: 'Không tìm thấy tài liệu.' });
    }
  }

  if (material.storageProvider === 'private') {
    const stored = await Material.findById(material._id).select('+attachment');
    if (!stored?.attachment) return res.sendStatus(404);
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    const filename = encodeURIComponent(stored.originalFilename).replace(/'/g, '%27');
    return res.set('Cache-Control','private, no-store')
      .set('Content-Disposition', `${disposition}; filename*=UTF-8''${filename}`)
      .type(stored.mimeType).send(stored.attachment);
  }

  const targetUrl = material.externalUrl || material.url;
  if (!targetUrl) return res.status(404).json({ error: 'Tài liệu chưa có đường dẫn.' });
  if (material.storageProvider !== 'cloudinary') {
    return res.redirect(targetUrl);
  }

  const pageNum = req.query.page ? Number(req.query.page) : undefined;
  const { resourceType, publicId } = inferCloudinaryMeta(targetUrl, material.cloudinaryPublicId, material.resourceType);
  const upstream = await fetchCloudinaryAsset(targetUrl, publicId, resourceType, pageNum);

  if (req.query.check === '1') {
    const cldError = upstream.headers.get('x-cld-error') || '';
    return res.json({
      data: {
        ok: upstream.ok,
        status: upstream.status,
        code: !upstream.ok && (upstream.status === 401 || upstream.status === 403) ? 'CLOUDINARY_PDF_BLOCKED' : undefined,
        detail: cldError || undefined,
      },
    });
  }

  if (!upstream.ok) {
    const cldError = upstream.headers.get('x-cld-error') || '';
    if (upstream.status === 401 || upstream.status === 403) {
      return res.status(403).json({
        error: 'Cloudinary đang chặn phân phối file PDF (401: deny or ACL failure). Giáo viên cần vào Cloudinary Console → Settings → Security → bật "Allow delivery of PDF and ZIP files".',
        code: 'CLOUDINARY_PDF_BLOCKED',
        detail: cldError || 'deny or ACL failure',
      });
    }
    return res.status(502).json({ error: `Không thể tải file từ Cloudinary (HTTP ${upstream.status}).` });
  }

  const isPageImage = Boolean(pageNum && pageNum >= 1 && resourceType === 'image');
  const rawFilename = material.originalFilename || `${material.title || 'tai-lieu'}.pdf`;
  const filename = isPageImage ? `${rawFilename.replace(/\.pdf$/i, '')}-page-${pageNum}.jpg` : rawFilename;
  const contentType = isPageImage
    ? 'image/jpeg'
    : filename.toLowerCase().endsWith('.pdf') || material.mimeType === 'application/pdf'
      ? 'application/pdf'
      : upstream.headers.get('content-type') || 'application/octet-stream';
  const disposition = req.query.download === '1' ? 'attachment' : 'inline';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  const buffer = Buffer.from(await upstream.arrayBuffer());
  res.send(buffer);
}
