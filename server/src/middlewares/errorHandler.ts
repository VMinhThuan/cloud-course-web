import type { ErrorRequestHandler } from 'express';
export const notFound = (req: import('express').Request, res: import('express').Response) => res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Dung lượng file vượt quá giới hạn cho phép.', code: 'FILE_TOO_LARGE' });
  }
  if (error?.name === 'ZodError') {
    return res.status(400).json({ error: error.issues?.[0]?.message || 'Dữ liệu đầu vào không hợp lệ.' });
  }
  const status = typeof error?.statusCode === 'number' ? error.statusCode : 500;
  res.status(status).json({ error: status === 500 ? 'Internal server error' : error.message });
};
