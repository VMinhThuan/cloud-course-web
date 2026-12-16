import { create } from 'zustand';
import { api, apiLogin, apiLogout, primeCsrf } from '../services/api';
import type { AuthUser, Classroom, Lesson, Mode, Student } from '../types';

type ApiClass = { _id: string; name: string; schedule?: string; color?: Classroom['color']; archived?: boolean };
type ApiLesson = Omit<Lesson, 'id' | 'classId'> & { _id: string; classId: string };
type ApiStudent = { _id: string; name: string; email: string; active: boolean };
const normalizeClass = (item: ApiClass): Classroom => ({ id: item._id, name: item.name, schedule: item.schedule || '', students: 0, color: item.color || 'lavender', archived: item.archived });
const normalizeLesson = (item: ApiLesson): Lesson => ({ ...item, id: item._id, classId: String(item.classId) });
const normalizeStudent = (item: ApiStudent): Student => ({ id: item._id, name: item.name, email: item.email, status: item.active ? 'active' : 'locked', classIds: [], progress: 0 });

interface AppState { mode: Mode; user: AuthUser | null; classes: Classroom[]; lessons: Lesson[]; students: Student[]; selectedLessonId?: string; loading: boolean; authChecked: boolean; error: string | null; setMode: (mode: Mode) => void; setSelectedLesson: (id: string) => void; loadSession: () => Promise<void>; loadData: () => Promise<void>; login: (email: string, password: string) => Promise<AuthUser>; logout: () => Promise<void>; createClass: (payload: Pick<Classroom, 'name' | 'schedule' | 'color'>) => Promise<void>; archiveClass: (id: string) => Promise<void>; upsertLesson: (lesson: Lesson) => Promise<void>; deleteLesson: (id: string) => Promise<void>; toggleLesson: (id: string) => Promise<void>; toggleStudent: (id: string) => Promise<void>; }
export const useAppStore = create<AppState>((set, get) => ({
  mode: 'teacher', user: null, classes: [], lessons: [], students: [], loading: false, authChecked: false, error: null,
  setMode: (mode) => set({ mode }), setSelectedLesson: (selectedLessonId) => set({ selectedLessonId }),
  loadSession: async () => { try { const { data } = await api.get('/auth/me'); const user = data.user as AuthUser; set({ user, mode: user.role, authChecked: true }); await get().loadData(); } catch { set({ user: null, authChecked: true, classes: [], lessons: [], students: [] }); } },
  loadData: async () => { const user = get().user; if (!user) return; set({ loading: true, error: null }); try { const [classResponse, lessonResponse] = await Promise.all([api.get('/classes'), api.get('/lessons?limit=50')]); const next: Partial<AppState> = { classes: classResponse.data.data.map(normalizeClass), lessons: lessonResponse.data.data.map(normalizeLesson) }; if (user.role === 'teacher') { const studentResponse = await api.get('/students?limit=50'); next.students = studentResponse.data.data.map(normalizeStudent); } set({ ...next, loading: false }); } catch (error) { set({ loading: false, error: error instanceof Error ? error.message : 'Không thể tải dữ liệu từ máy chủ.' }); throw error; } },
  login: async (email, password) => { const { data } = await apiLogin(email, password); const user = data.user as AuthUser; set({ user, mode: user.role, authChecked: true }); await get().loadData(); return user; },
  logout: async () => { await apiLogout(); set({ user: null, classes: [], lessons: [], students: [], authChecked: true }); },
  createClass: async (payload) => { await primeCsrf(); const response = await api.post('/classes', payload); const saved = normalizeClass(response.data.data); set((state) => ({ classes: [saved, ...state.classes] })); },
  archiveClass: async (id) => { await primeCsrf(); await api.delete(`/classes/${id}`); set((state) => ({ classes: state.classes.filter((item) => item.id !== id) })); },
  upsertLesson: async (lesson) => { const payload = { classId: lesson.classId, session: lesson.session, title: lesson.title, date: lesson.date, description: lesson.description, driveUrl: lesson.driveUrl, fileId: lesson.fileId, resourceKey: lesson.resourceKey, status: lesson.status, hidden: lesson.hidden }; const response = lesson.id.startsWith('lesson-') ? await api.post('/lessons', payload) : await api.patch(`/lessons/${lesson.id}`, payload); const saved = normalizeLesson(response.data.data); set((state) => ({ lessons: state.lessons.some((item) => item.id === saved.id) ? state.lessons.map((item) => item.id === saved.id ? saved : item) : [saved, ...state.lessons] })); },
  deleteLesson: async (id) => { await primeCsrf(); await api.delete(`/lessons/${id}`); set((state) => ({ lessons: state.lessons.filter((item) => item.id !== id) })); },
  toggleLesson: async (id) => { await primeCsrf(); const response = await api.post(`/lessons/${id}/toggle-hidden`); const saved = normalizeLesson(response.data.data); set((state) => ({ lessons: state.lessons.map((item) => item.id === id ? saved : item) })); },
  toggleStudent: async (id) => { await primeCsrf(); const response = await api.patch(`/students/${id}/status`); const active = response.data.data.active as boolean; set((state) => ({ students: state.students.map((item) => item.id === id ? { ...item, status: active ? 'active' : 'locked' } : item) })); }
}));
