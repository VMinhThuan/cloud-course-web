import type { Request, Response } from 'express';
export function health(_req: Request, res: Response) { res.json({ status: 'ok', service: 'lumiclass-api', timestamp: new Date().toISOString() }); }
