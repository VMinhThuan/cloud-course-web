import type { NextFunction, Request, Response } from 'express';
import { randomToken } from '../utils/crypto.js';
import { verifyAccess, type AuthClaims } from '../utils/jwt.js';
import { connectMongo } from '../config/mongo.js';
import { User } from '../models/User.js';
declare global { namespace Express { interface Request { user?: AuthClaims; } } }
const xsrfCookie = 'XSRF-TOKEN';
export function csrfToken(req: Request, res: Response, next: NextFunction) { if (!req.cookies?.[xsrfCookie]) res.cookie(xsrfCookie, randomToken(), { httpOnly: false, secure: false, sameSite: 'lax', signed: false }); next(); }
export function csrfGuard(req: Request, res: Response, next: NextFunction) { if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next(); const cookie = req.cookies?.[xsrfCookie]; const header = req.get('x-csrf-token'); if (!cookie || !header || cookie !== header) return res.status(403).json({ error: 'CSRF token missing or invalid' }); return next(); }
export async function requireAuth(req: Request, res: Response, next: NextFunction) { const token = req.cookies?.['lumiclass_access']; if (!token) return res.status(401).json({ error: 'Authentication required' }); try { const claims = verifyAccess(token); await connectMongo(); const user = await User.findOne({ _id: claims.sub, active: true }).select('_id role'); if (!user) return res.status(401).json({ error: 'Account inactive' }); req.user = { ...claims, role: user.role as AuthClaims['role'] }; return next(); } catch { return res.status(401).json({ error: 'Authentication expired' }); } }
export function requireRole(...roles: AuthClaims['role'][]) { return (req: Request, res: Response, next: NextFunction) => { if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' }); next(); }; }
