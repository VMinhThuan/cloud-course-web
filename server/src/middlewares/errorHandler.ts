import type { ErrorRequestHandler } from 'express';
export const notFound = (req: import('express').Request, res: import('express').Response) => res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => { const status = typeof error?.statusCode === 'number' ? error.statusCode : 500; res.status(status).json({ error: status === 500 ? 'Internal server error' : error.message }); };
