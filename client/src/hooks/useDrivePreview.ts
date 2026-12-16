import { useMemo } from 'react';
import { parseDriveUrl } from '../utils/drive';
export function useDrivePreview(value: string) { return useMemo(() => parseDriveUrl(value), [value]); }
