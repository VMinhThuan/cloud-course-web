import { describe, expect, it } from 'vitest';
import { parseDriveUrl } from './drive';

describe('parseDriveUrl', () => {
  const fileId = '1AbCdEfGhIjKlMnOpQrStUvWxYz';
  it.each([
    `https://drive.google.com/file/d/${fileId}/view`,
    `https://drive.google.com/file/d/${fileId}/view?usp=sharing`,
    `https://drive.google.com/open?id=${fileId}`,
    `https://drive.google.com/file/d/${fileId}/preview`
  ])('accepts %s', (value) => { expect(parseDriveUrl(value)).toMatchObject({ valid: true, fileId }); });
  it('preserves resourcekey in the embed URL', () => { const result = parseDriveUrl(`https://drive.google.com/file/d/${fileId}/view?resourcekey=abc123`); expect(result.embedUrl).toContain('resourcekey=abc123'); });
  it('rejects a non-Google Drive hostname', () => { expect(parseDriveUrl(`https://example.com/file/d/${fileId}/view`).valid).toBe(false); });
  it('rejects a malformed URL', () => { expect(parseDriveUrl('not-a-url').valid).toBe(false); });
});
