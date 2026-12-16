import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';

export function cloudinaryUploadSignature(req: Request, res: Response) {
  if (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret) return res.status(503).json({ error: 'Cloudinary chưa được cấu hình. Bạn vẫn có thể dùng link Google Drive.' });
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `sinh-hoc-co-ngo-anh/materials/${req.user!.sub}`;
  const signature = crypto.createHash('sha1').update(`folder=${folder}&timestamp=${timestamp}${env.cloudinaryApiSecret}`).digest('hex');
  res.json({ data: { cloudName: env.cloudinaryCloudName, apiKey: env.cloudinaryApiKey, timestamp, folder, signature, resourceType: 'raw', uploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudinaryCloudName}/raw/upload`, maxFileSize: env.cloudinaryMaxFileSize } });
}
