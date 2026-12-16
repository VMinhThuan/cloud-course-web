import axios from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api', withCredentials: true, headers: { 'Content-Type': 'application/json' } });
export async function primeCsrf() { await api.get('/auth/csrf'); const token = document.cookie.split('; ').find((item) => item.startsWith('XSRF-TOKEN='))?.split('=').slice(1).join('='); if (token) api.defaults.headers.common['x-csrf-token'] = decodeURIComponent(token); }
export async function refreshSession() { await primeCsrf(); return api.post('/auth/refresh'); }
export async function apiLogin(email: string, password: string) { await primeCsrf(); return api.post('/auth/login', { email, password }); }
export async function apiLogout() { await primeCsrf(); return api.post('/auth/logout'); }
export async function apiRegisterStudent(payload: { name: string; email: string; password: string; classIds: string[] }) { await primeCsrf(); return api.post('/students', payload); }
