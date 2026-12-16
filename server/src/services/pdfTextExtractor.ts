export interface PdfPageText {
  pageNumber: number;
  text: string;
  isScanned: boolean;
}

export interface TextBatch {
  index: number;
  startOrder: number;
  endOrder: number;
  pageNumbers: number[];
  textChunk: string;
  isScanned: boolean;
}

interface PositionedItem {
  str: string;
  x: number;
  width: number;
  y: number;
}

function groupItemsIntoLines(items: PositionedItem[]): string[] {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });

  const lines: PositionedItem[][] = [];
  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine || Math.abs(lastLine[0].y - item.y) > 4) {
      lines.push([item]);
    } else {
      lastLine.push(item);
    }
  }

  return lines
    .map((line) => {
      line.sort((a, b) => a.x - b.x);
      let out = '';
      for (let i = 0; i < line.length; i += 1) {
        const curr = line[i];
        const prev = i > 0 ? line[i - 1] : null;
        if (prev) {
          const gap = curr.x - (prev.x + prev.width);
          if (gap > 28 && out && !out.endsWith('| ')) {
            out += ' | ';
          } else if (gap > 1.5 && !out.endsWith(' ') && !curr.str.startsWith(' ')) {
            out += ' ';
          }
        }
        out += curr.str;
      }
      return out.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}

function isBoilerplateHeaderFooter(line: string): boolean {
  const lower = line.toLowerCase();
  if (/^https?:\/\/\S+$/i.test(line)) return true;
  if (/^(liên hệ|fb:|facebook:|zalo:|sđt:|hotline:|trang\s*\d+(\/\d+)?$)/i.test(lower)) return true;
  if (/facebook\.com\//i.test(lower)) return true;
  return false;
}

/**
 * Extracts per-page structured text from a PDF buffer using pdfjs-dist.
 * Marks pages with very little selectable text as scanned for multimodal fallback.
 */
export async function extractPdfPagesText(pdfBuffer: Buffer): Promise<{
  numPages: number;
  pages: PdfPageText[];
  hasTextLayer: boolean;
}> {
  if (typeof (globalThis as any).DOMMatrix === 'undefined') {
    (globalThis as any).DOMMatrix = class DOMMatrix {};
  }
  if (typeof (globalThis as any).Path2D === 'undefined') {
    (globalThis as any).Path2D = class Path2D {};
  }
  // @ts-expect-error pdfjs-dist worker module does not ship type declarations
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  (globalThis as any).pdfjsWorker = worker;
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjsLib.getDocument({
    data: new Uint8Array(pdfBuffer),
    useWorkerFetch: false,
    verbosity: 0,
  }).promise;

  const rawPageLines: string[][] = [];
  const lineFreq = new Map<string, number>();

  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: PositionedItem[] = [];
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) {
        items.push({
          str: item.str,
          x: Number(item.transform?.[4] || 0),
          width: Number('width' in item ? item.width || 0 : 0),
          y: Number(item.transform?.[5] || 0),
        });
      }
    }
    const lines = groupItemsIntoLines(items);
    rawPageLines.push(lines);

    const uniqueOnPage = new Set(lines);
    for (const l of uniqueOnPage) {
      lineFreq.set(l, (lineFreq.get(l) || 0) + 1);
    }
  }

  const repeatedThreshold = doc.numPages >= 3 ? Math.ceil(doc.numPages * 0.6) : doc.numPages + 1;

  const pages: PdfPageText[] = rawPageLines.map((lines, idx) => {
    const cleaned = lines.filter((line) => {
      if (isBoilerplateHeaderFooter(line)) return false;
      if ((lineFreq.get(line) || 0) >= repeatedThreshold && line.length < 120) return false;
      return true;
    });
    const text = cleaned.join('\n').trim();
    return {
      pageNumber: idx + 1,
      text,
      isScanned: text.length < 80,
    };
  });

  const hasTextLayer = pages.some((p) => !p.isScanned);
  return { numPages: doc.numPages, pages, hasTextLayer };
}

/**
 * Splits multi-page exam text into batches of `batchSize` questions,
 * keeping questions split across page breaks intact in a single batch.
 */
export function splitPagesIntoQuestionBatches(
  pages: PdfPageText[],
  batchSize = 10,
): { batches: TextBatch[]; estimatedQuestions: number; documentTitle: string } {
  const combinedLines: Array<{ page: number; line: string }> = [];
  for (const page of pages) {
    if (!page.text.trim()) continue;
    combinedLines.push({ page: page.pageNumber, line: `[[PAGE:${page.pageNumber}]]` });
    for (const line of page.text.split('\n')) {
      combinedLines.push({ page: page.pageNumber, line });
    }
  }

  const questionStartPattern = /^(?:Câu|Question|Bài)\s+(\d+)\s*[.:)\-]/i;
  const segments: Array<{ order: number; pageNumbers: Set<number>; lines: string[] }> = [];
  const preambleLines: string[] = [];

  let current: { order: number; pageNumbers: Set<number>; lines: string[] } | null = null;
  for (const entry of combinedLines) {
    if (entry.line.startsWith('[[PAGE:')) {
      if (current) current.lines.push(entry.line);
      continue;
    }
    const match = entry.line.match(questionStartPattern);
    if (match) {
      if (current) segments.push(current);
      current = {
        order: Number(match[1]),
        pageNumbers: new Set([entry.page]),
        lines: [entry.line],
      };
    } else if (current) {
      current.pageNumbers.add(entry.page);
      current.lines.push(entry.line);
    } else {
      preambleLines.push(entry.line);
    }
  }
  if (current) segments.push(current);

  const documentTitle =
    preambleLines.find((l) => l.length >= 6 && l.length <= 120 && !/^PHẦN\s/i.test(l)) ||
    'Bài tập Sinh học';

  if (segments.length >= 2) {
    const batches: TextBatch[] = [];
    for (let i = 0; i < segments.length; i += batchSize) {
      const slice = segments.slice(i, i + batchSize);
      const pageSet = new Set<number>();
      slice.forEach((s) => s.pageNumbers.forEach((p) => pageSet.add(p)));
      batches.push({
        index: batches.length,
        startOrder: slice[0].order,
        endOrder: slice[slice.length - 1].order,
        pageNumbers: Array.from(pageSet).sort((a, b) => a - b),
        textChunk: slice.map((s) => s.lines.join('\n')).join('\n\n'),
        isScanned: false,
      });
    }
    return { batches, estimatedQuestions: segments.length, documentTitle };
  }

  // Fallback for unstructured text or scanned pages
  const fullText = pages.map((p) => `[[PAGE:${p.pageNumber}]]\n${p.text}`).join('\n\n').trim();
  const batches: TextBatch[] = [];
  const chunkChars = 4500;
  for (let offset = 0; offset < fullText.length; offset += chunkChars) {
    batches.push({
      index: batches.length,
      startOrder: batches.length * batchSize + 1,
      endOrder: (batches.length + 1) * batchSize,
      pageNumbers: pages.map((p) => p.pageNumber),
      textChunk: fullText.slice(offset, offset + chunkChars),
      isScanned: pages.every((p) => p.isScanned),
    });
  }
  return { batches, estimatedQuestions: segments.length || batchSize, documentTitle };
}
