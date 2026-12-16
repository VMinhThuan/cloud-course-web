export type Mode = 'teacher' | 'student';
export type LessonStatus = 'draft' | 'published';
export type ClassColor = 'lavender' | 'mint' | 'peach';

export interface Lesson { id: string; classId: string; chapterId?: string | null; session: string; title: string; date: string; description: string; driveUrl: string; fileId: string; resourceKey: string; status: LessonStatus; hidden: boolean; }
export interface LessonVideo { id: string; title: string; description: string; originalUrl: string; driveFileId: string; resourceKey: string; order: number; status: 'visible' | 'hidden'; }
export interface Submission { _id: string; filename: string; submittedAt: string; }
export interface LessonMaterial { submission?: Submission; id: string; title: string; description: string; url: string; externalUrl?: string; category?: 'handwritten' | 'printed' | 'homework' | 'answer' | 'reference'; storageProvider?: 'cloudinary' | 'google_drive'; resourceType?: string; pageCount?: number; originalFilename?: string; type: 'lesson' | 'homework' | 'answer' | 'reference'; order: number; status: 'visible' | 'hidden'; }
export interface Classroom { id: string; name: string; schedule: string; students: number; color: ClassColor; archived?: boolean; }
export interface Student { id: string; name: string; email: string; status: 'active' | 'locked'; classIds: string[]; progress: number; }
export interface AuthUser { id: string; name: string; email: string; role: 'teacher' | 'student'; active: boolean; }
