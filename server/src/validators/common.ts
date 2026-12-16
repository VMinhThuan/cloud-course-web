import { z } from 'zod';
export const idSchema = z.object({ id: z.string().min(1) });
export const lessonSchema = z.object({ classId: z.string().min(1), title: z.string().min(2), session: z.string().min(1), date: z.string().min(1), description: z.string().default(''), driveUrl: z.string().url().optional() });
