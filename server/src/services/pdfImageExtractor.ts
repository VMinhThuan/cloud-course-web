import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import { env } from '../config/env.js';

export interface ExtractedPdfImage {
  page: number;
  width: number;
  height: number;
  mimeType: 'image/jpeg' | 'image/png';
  buffer: Buffer;
  url?: string;
  publicId?: string;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngFromRawPixels(
  raw: Buffer,
  width: number,
  height: number,
  channels: 1 | 3 | 4,
): Buffer | null {
  const stride = width * channels;
  if (raw.length < stride * height) return null;

  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    scanlines[rowStart] = 0; // filter type None
    raw.copy(scanlines, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const colorType = channels === 1 ? 0 : channels === 3 ? 2 : 6;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(scanlines);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function getFilterNames(dict: PDFDict): string[] {
  const filter = dict.get(PDFName.of('Filter'));
  if (!filter) return [];
  if (filter instanceof PDFName) return [filter.decodeText()];
  const arr = dict.lookup(PDFName.of('Filter'));
  if (arr && 'size' in arr && typeof (arr as any).size === 'function') {
    const names: string[] = [];
    for (let i = 0; i < (arr as any).size(); i += 1) {
      const item = (arr as any).get(i);
      if (item instanceof PDFName) names.push(item.decodeText());
    }
    return names;
  }
  return [];
}

function getChannelsFromColorSpace(dict: PDFDict, context: PDFDocument['context']): 1 | 3 | 4 | null {
  const cs = dict.lookup(PDFName.of('ColorSpace'));
  if (cs instanceof PDFName) {
    const name = cs.decodeText();
    if (name === 'DeviceGray') return 1;
    if (name === 'DeviceRGB') return 3;
    if (name === 'DeviceCMYK') return 4;
  }
  if (cs && 'get' in cs && typeof (cs as any).get === 'function') {
    const first = (cs as any).get(0);
    if (first instanceof PDFName && first.decodeText() === 'ICCBased') {
      const profileRef = (cs as any).get(1);
      const profile = profileRef instanceof PDFRef ? context.lookup(profileRef) : profileRef;
      if (profile instanceof PDFRawStream) {
        const n = profile.dict.get(PDFName.of('N'));
        if (n instanceof PDFNumber) {
          const val = n.asNumber();
          if (val === 1) return 1;
          if (val === 3) return 3;
          if (val === 4) return 4;
        }
      }
    }
  }
  return 3;
}

function collectImagesFromResources(
  resources: PDFDict | undefined,
  pageNumber: number,
  doc: PDFDocument,
  visitedRefs: Set<string>,
  results: ExtractedPdfImage[],
) {
  if (!resources) return;
  const xObject = resources.lookup(PDFName.of('XObject'));
  if (!(xObject instanceof PDFDict)) return;

  for (const [, value] of xObject.entries()) {
    const refKey = value instanceof PDFRef ? value.toString() : '';
    if (refKey && visitedRefs.has(refKey)) continue;
    if (refKey) visitedRefs.add(refKey);

    const resolved = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (!(resolved instanceof PDFRawStream)) continue;

    const subtype = resolved.dict.get(PDFName.of('Subtype'));
    if (!(subtype instanceof PDFName)) continue;

    if (subtype.decodeText() === 'Form') {
      const nestedResources = resolved.dict.lookup(PDFName.of('Resources'));
      if (nestedResources instanceof PDFDict) {
        collectImagesFromResources(nestedResources, pageNumber, doc, visitedRefs, results);
      }
      continue;
    }

    if (subtype.decodeText() !== 'Image') continue;

    const widthObj = resolved.dict.get(PDFName.of('Width'));
    const heightObj = resolved.dict.get(PDFName.of('Height'));
    const width = widthObj instanceof PDFNumber ? widthObj.asNumber() : 0;
    const height = heightObj instanceof PDFNumber ? heightObj.asNumber() : 0;

    // Skip tiny masks / bullets / 1px artifacts
    if (width < 40 || height < 40) continue;

    const filters = getFilterNames(resolved.dict);
    const rawBytes = Buffer.from(resolved.contents);

    if (filters.includes('DCTDecode')) {
      results.push({ page: pageNumber, width, height, mimeType: 'image/jpeg', buffer: rawBytes });
      continue;
    }

    if (filters.includes('FlateDecode')) {
      try {
        const inflated = zlib.inflateSync(rawBytes);
        const channels = getChannelsFromColorSpace(resolved.dict, doc.context);
        if (channels === 1 || channels === 3) {
          const png = encodePngFromRawPixels(inflated, width, height, channels);
          if (png) {
            results.push({ page: pageNumber, width, height, mimeType: 'image/png', buffer: png });
          }
        }
      } catch {
        // Ignore unsupported compressed stream variants
      }
    }
  }
}

/**
 * Extracts embedded raster images from each page of a PDF buffer using pure JS.
 */
export async function extractImagesFromPdf(pdfBuffer: Buffer): Promise<ExtractedPdfImage[]> {
  const doc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
  const pages = doc.getPages();
  const results: ExtractedPdfImage[] = [];

  for (let i = 0; i < pages.length; i += 1) {
    const pageNumber = i + 1;
    const resources = pages[i].node.Resources();
    const visited = new Set<string>();
    collectImagesFromResources(resources, pageNumber, doc, visited, results);
  }

  return results;
}

/**
 * Uploads an extracted image buffer to Cloudinary under the teacher's quiz-images folder.
 */
export async function uploadExtractedImageToCloudinary(
  image: ExtractedPdfImage,
  teacherId: string,
): Promise<{ url: string; publicId: string } | null> {
  if (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret) {
    return null;
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `sinh-hoc-co-ngo-anh/quiz-images/${teacherId}`;
  const signature = crypto
    .createHash('sha1')
    .update(`folder=${folder}&timestamp=${timestamp}${env.cloudinaryApiSecret}`)
    .digest('hex');

  const ext = image.mimeType === 'image/png' ? 'png' : 'jpg';
  const form = new FormData();
  const blob = new Blob([new Uint8Array(image.buffer)], { type: image.mimeType });
  form.append('file', blob, `page-${image.page}-${image.width}x${image.height}.${ext}`);
  form.append('api_key', env.cloudinaryApiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('signature', signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${env.cloudinaryCloudName}/image/upload`,
    { method: 'POST', body: form },
  );
  const json = (await response.json()) as { secure_url?: string; public_id?: string };
  if (!response.ok || !json.secure_url) return null;
  return { url: json.secure_url, publicId: json.public_id || '' };
}
