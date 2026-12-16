import { MyHomework } from './pages/MyHomework';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layouts/AppLayout';
import { DashboardPage } from './pages/DashboardPage';
import { ClassesPage } from './pages/ClassesPage';
import { LessonsPage } from './pages/LessonsPage';
import { LessonForm } from './components/lessons/LessonForm';
import { StudentsPage } from './pages/StudentsPage';
import { VideoPage } from './pages/VideoPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { ChangePasswordPage, ForgotPasswordPage, LoginPage } from './pages/AuthPages';
import { SystemPage } from './pages/SystemPages';

const queryClient = new QueryClient();
export function App() { return <QueryClientProvider client={queryClient}><Routes><Route path="/login" element={<LoginPage />} /><Route path="/forgot-password" element={<ForgotPasswordPage />} /><Route path="/change-password" element={<ChangePasswordPage />} /><Route element={<AppLayout />}><Route path="/" element={<Navigate to="/teacher/dashboard" replace />} /><Route path="/teacher/dashboard" element={<DashboardPage />} /><Route path="/teacher/classes" element={<ClassesPage />} /><Route path="/teacher/classes/:classId" element={<ClassesPage />} /><Route path="/teacher/students" element={<StudentsPage />} /><Route path="/teacher/lessons" element={<LessonsPage />} /><Route path="/teacher/lessons/new" element={<LessonForm />} /><Route path="/teacher/lessons/:lessonId/edit" element={<LessonForm />} /><Route path="/teacher/settings" element={<SettingsPage />} /><Route path="/student/dashboard" element={<DashboardPage student />} /><Route path="/student/classes" element={<ClassesPage student />} /><Route path="/student/classes/:classId" element={<ClassesPage student />} /><Route path="/student/classes/:classId/lessons/:lessonId" element={<VideoPage />} /><Route path="/student/homework" element={<MyHomework />} /><Route path="/student/profile" element={<ProfilePage />} /></Route><Route path="/403" element={<SystemPage code="403" />} /><Route path="*" element={<SystemPage />} /></Routes></QueryClientProvider>; }
