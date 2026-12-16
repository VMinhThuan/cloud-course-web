import { ActivityLog } from '../models/ActivityLog.js';
export function logActivity(actorId: string, action: string, resourceType: string, resourceId?: string, metadata: Record<string, unknown> = {}) { return ActivityLog.create({ actorId, action, resourceType, resourceId, metadata }); }
