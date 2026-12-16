import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { randomToken } from './crypto.js';
export type AuthClaims = { sub: string; role: 'teacher' | 'student'; type: 'access' | 'refresh' };
function secret(value: string, name: string) { if (!value) throw Object.assign(new Error(`${name} is not configured`), { statusCode: 503 }); return value; }
export const signAccess = (claims: Omit<AuthClaims, 'type'>) => jwt.sign({ ...claims, type: 'access' }, secret(env.accessSecret, 'JWT_ACCESS_SECRET'), { expiresIn: '15m' });
export const signRefresh = (claims: Omit<AuthClaims, 'type'>) => jwt.sign({ ...claims, type: 'refresh' }, secret(env.refreshSecret, 'JWT_REFRESH_SECRET'), { expiresIn: '30d', jwtid: randomToken() });
export const verifyAccess = (value: string) => jwt.verify(value, secret(env.accessSecret, 'JWT_ACCESS_SECRET')) as AuthClaims;
export const verifyRefresh = (value: string) => jwt.verify(value, secret(env.refreshSecret, 'JWT_REFRESH_SECRET')) as AuthClaims;
