import axios from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api', withCredentials: true, headers: { 'Content-Type': 'application/json' } });
function clearCsrfCookie() { document.cookie = 'XSRF-TOKEN=; Max-Age=0; path=/'; delete api.defaults.headers.common['x-csrf-token']; }
export async function primeCsrf(force = false) { if (force) clearCsrfCookie(); await api.get('/auth/csrf'); const token = document.cookie.split('; ').find((item) => item.startsWith('XSRF-TOKEN='))?.split('=').slice(1).join('='); if (token) api.defaults.headers.common['x-csrf-token'] = decodeURIComponent(token); }
export async function refreshSession() { await primeCsrf(); return api.post('/auth/refresh'); }
export async function apiLogin(email: string, password: string) { await primeCsrf(); return api.post('/auth/login', { email, password }); }
export async function apiLogout() { await primeCsrf(); return api.post('/auth/logout'); }
export async function apiRegisterStudent(payload: { name: string; email: string; password: string; classIds: string[] }) { await primeCsrf(); return api.post('/students', payload); }

api.interceptors.response.use(undefined, async (error) => {
  const status = error.response?.status;
  const message = error.response?.data?.error;
  const request = error.config as (typeof error.config & { _csrfRetry?: boolean }) | undefined;
  const url = request?.url || '';
  const isPublicAuthRequest = ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password'].some((path) => url.includes(path));

  if (status === 403 && message === 'CSRF token missing or invalid' && request && !request._csrfRetry) {
    request._csrfRetry = true;
    await primeCsrf(true);
    return api(request);
  }

  if (status === 401 && !isPublicAuthRequest && window.location.pathname !== '/login') {
    window.location.assign('/login?expired=1');
  }

  return Promise.reject(error);
});
