import { create } from 'zustand';
import { api, apiLogin, apiLogout, apiRegisterStudent, primeCsrf } from '../services/api';
import type { AuthUser, Classroom, Lesson, Mode, Student } from '../types';

type ApiClass = { _id: string; name: string; schedule?: string; color?: Classroom['color']; archived?: boolean; students?: number };
type ApiLesson = Omit<Lesson, 'id' | 'classId'> & { _id: string; classId: string };
type ApiStudent = { _id: string; name: string; email: string; active: boolean; classIds?: string[] };
const normalizeClass = (item: ApiClass): Classroom => ({ id: item._id, name: item.name, schedule: item.schedule || '', students: item.students ?? 0, color: item.color || 'lavender', archived: item.archived });
const normalizeLesson = (item: ApiLesson): Lesson => ({ ...item, id: item._id, classId: String(item.classId) });
const normalizeStudent = (item: ApiStudent): Student => ({ id: item._id, name: item.name, email: item.email, status: item.active ? 'active' : 'locked', classIds: item.classIds || [], progress: 0 });
const syncClassStudentCounts = (classes: Classroom[], students: Student[]): Classroom[] =>
  classes.map((classroom) => ({ ...classroom, students: students.filter((student) => student.classIds.includes(classroom.id)).length }));

interface AppState { mode: Mode; user: AuthUser | null; classes: Classroom[]; lessons: Lesson[]; students: Student[]; selectedLessonId?: string; loading: boolean; authChecked: boolean; error: string | null; setMode: (mode: Mode) => void; setSelectedLesson: (id: string) => void; loadSession: () => Promise<void>; loadData: () => Promise<void>; login: (email: string, password: string) => Promise<AuthUser>; logout: () => Promise<void>; createClass: (payload: Pick<Classroom, 'name' | 'schedule' | 'color'>) => Promise<void>; archiveClass: (id: string) => Promise<void>; upsertLesson: (lesson: Lesson) => Promise<Lesson>; deleteLesson: (id: string) => Promise<void>; toggleLesson: (id: string) => Promise<void>; createStudent: (payload: { name: string; email: string; password: string; classIds: string[] }) => Promise<void>; toggleStudent: (id: string) => Promise<void>; enrollStudent: (studentId: string, classroomId: string) => Promise<void>; enrollStudents: (studentIds: string[], classroomId: string) => Promise<void>; removeStudentFromClass: (studentId: string, classroomId: string) => Promise<void>; }
export const useAppStore = create<AppState>((set, get) => ({
  mode: 'teacher', user: null, classes: [], lessons: [], students: [], loading: false, authChecked: false, error: null,
  setMode: (mode) => set({ mode }), setSelectedLesson: (selectedLessonId) => set({ selectedLessonId }),
  loadSession: async () => { try { const { data } = await api.get('/auth/me'); const user = data.user as AuthUser; set({ user, mode: user.role, authChecked: true }); await get().loadData(); } catch { set({ user: null, authChecked: true, classes: [], lessons: [], students: [] }); } },
  loadData: async () => { const user = get().user; if (!user) return; set({ loading: true, error: null }); try { const [classResponse, lessonResponse] = await Promise.all([api.get('/classes'), api.get('/lessons?limit=50')]); const next: Partial<AppState> = { classes: classResponse.data.data.map(normalizeClass), lessons: lessonResponse.data.data.map(normalizeLesson) }; if (user.role === 'teacher') { const studentResponse = await api.get('/students?limit=200'); next.students = studentResponse.data.data.map(normalizeStudent); } set({ ...next, loading: false }); } catch (error) { set({ loading: false, error: error instanceof Error ? error.message : 'Không thể tải dữ liệu từ máy chủ.' }); throw error; } },
  login: async (email, password) => { const { data } = await apiLogin(email, password); const user = data.user as AuthUser; set({ user, mode: user.role, authChecked: true }); await get().loadData(); return user; },
  logout: async () => { await apiLogout(); set({ user: null, classes: [], lessons: [], students: [], authChecked: true }); },
  createClass: async (payload) => { await primeCsrf(); const response = await api.post('/classes', payload); const saved = normalizeClass(response.data.data); set((state) => ({ classes: [saved, ...state.classes] })); },
  archiveClass: async (id) => { await primeCsrf(); await api.delete(`/classes/${id}`); set((state) => ({ classes: state.classes.filter((item) => item.id !== id) })); },
  upsertLesson: async (lesson) => { const payload = { classId: lesson.classId, chapterId: lesson.chapterId || null, session: lesson.session, title: lesson.title, date: lesson.date, description: lesson.description, driveUrl: lesson.driveUrl, fileId: lesson.fileId, resourceKey: lesson.resourceKey, status: lesson.status, hidden: lesson.hidden }; const response = lesson.id.startsWith('lesson-') ? await api.post('/lessons', payload) : await api.patch(`/lessons/${lesson.id}`, payload); const saved = normalizeLesson(response.data.data); set((state) => ({ lessons: state.lessons.some((item) => item.id === saved.id) ? state.lessons.map((item) => item.id === saved.id ? saved : item) : [saved, ...state.lessons] })); return saved; },
  deleteLesson: async (id) => { await primeCsrf(); await api.delete(`/lessons/${id}`); set((state) => ({ lessons: state.lessons.filter((item) => item.id !== id) })); },
  toggleLesson: async (id) => { await primeCsrf(); const response = await api.post(`/lessons/${id}/toggle-hidden`); const saved = normalizeLesson(response.data.data); set((state) => ({ lessons: state.lessons.map((item) => item.id === id ? saved : item) })); },
  createStudent: async (payload) => { await apiRegisterStudent(payload); await get().loadData(); },
  toggleStudent: async (id) => { await primeCsrf(); const response = await api.patch(`/students/${id}/status`); const active = response.data.data.active as boolean; set((state) => ({ students: state.students.map((item) => item.id === id ? { ...item, status: active ? 'active' : 'locked' } : item) })); },
  enrollStudent: async (studentId, classroomId) => { await get().enrollStudents([studentId], classroomId); },
  enrollStudents: async (studentIds, classroomId) => {
    if (!studentIds.length) return;
    await primeCsrf();
    await Promise.all(studentIds.map((studentId) => api.post(`/students/${studentId}/enrollments`, { classroomId })));
    set((state) => {
      const targetIds = new Set(studentIds);
      const students = state.students.map((item) =>
        targetIds.has(item.id) && !item.classIds.includes(classroomId)
          ? { ...item, classIds: [...item.classIds, classroomId] }
          : item,
      );
      return { students, classes: syncClassStudentCounts(state.classes, students) };
    });
  },
  removeStudentFromClass: async (studentId, classroomId) => {
    await primeCsrf();
    await api.delete(`/students/${studentId}/enrollments`, { data: { classroomId } });
    set((state) => {
      const students = state.students.map((item) =>
        item.id === studentId ? { ...item, classIds: item.classIds.filter((id) => id !== classroomId) } : item,
      );
      return { students, classes: syncClassStudentCounts(state.classes, students) };
    });
  },
}));
