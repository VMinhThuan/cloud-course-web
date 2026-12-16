import type { Request, Response } from 'express';
export function listResource(resource: string) { return (_req: Request, res: Response) => res.json({ data: [], resource, source: 'mock-repository' }); }
export function notImplemented(_req: Request, res: Response) { res.status(501).json({ error: 'This endpoint is prepared for the Supabase repository.' }); }
