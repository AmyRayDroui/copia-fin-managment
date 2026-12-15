import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limiter.js';
import { FAKE_ROWS, xlsxBuffer } from './testing.js';
import {
  checkUpload,
  removeUpload,
  saveUpload,
  uploadPath,
  UploadError,
} from './upload-files.js';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as UploadError).code;
  }
};

describe('checkUpload (extension AND magic bytes; client name is not trusted)', () => {
  it('accepts a real xlsx and a text csv, normalizing the extension case', async () => {
    expect(checkUpload('Statement.XLSX', await xlsxBuffer(FAKE_ROWS))).toBe(
      '.xlsx',
    );
    expect(checkUpload('a.csv', Buffer.from('Date,Amount\n1,2\n'))).toBe(
      '.csv',
    );
    expect(checkUpload('../../etc/a.csv', Buffer.from('x,y'))).toBe('.csv');
  });

  it('rejects other extensions, whatever the content', () => {
    for (const name of ['a.exe', 'a.xls', 'a', 'a.csv.exe', '.xlsx.txt'])
      expect(code(() => checkUpload(name, Buffer.from('a,b')))).toBe(
        'IMPORT_FILE_TYPE',
      );
  });

  it('rejects an .xlsx that is not a zip, and a .csv that is a zip or binary', async () => {
    expect(code(() => checkUpload('a.xlsx', Buffer.from('a,b\n1,2')))).toBe(
      'IMPORT_FILE_TYPE',
    );
    expect(
      code(() =>
        checkUpload('a.csv', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x61])),
      ),
    ).toBe('IMPORT_FILE_TYPE');
    expect(
      code(() => checkUpload('a.csv', Buffer.from([0x61, 0x00, 0x62]))),
    ).toBe('IMPORT_FILE_TYPE');
    expect(
      code(() => checkUpload('a.csv', Buffer.from('%PDF-1.7\u0000\u0001'))),
    ).toBe('IMPORT_FILE_TYPE');
  });

  it('rejects an empty file', () => {
    expect(code(() => checkUpload('a.csv', Buffer.alloc(0)))).toBe(
      'IMPORT_FILE_REQUIRED',
    );
  });
});

describe('stored files', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'hl-uploads-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('saves under a random server-side name, creating the directory', async () => {
    const nested = join(dir, 'a', 'b');
    const one = await saveUpload(nested, '.csv', Buffer.from('x'));
    const two = await saveUpload(nested, '.csv', Buffer.from('x'));
    expect(one).toMatch(/^[0-9a-f-]{36}\.csv$/);
    expect(one).not.toBe(two);
    expect(await readFile(uploadPath(nested, one), 'utf8')).toBe('x');
    expect(await readdir(nested)).toHaveLength(2);
  });

  it('only resolves plain generated names (no traversal)', () => {
    expect(() => uploadPath(dir, '../etc/passwd')).toThrow(
      'Invalid stored file name',
    );
    expect(() => uploadPath(dir, 'a.csv')).toThrow();
    expect(() => uploadPath(dir, `${'a'.repeat(36)}.exe`)).toThrow();
    expect(uploadPath(dir, `${'a'.repeat(36)}.xlsx`)).toBe(
      join(dir, `${'a'.repeat(36)}.xlsx`),
    );
  });

  it('removes a file, tolerates a missing one, and rethrows other errors', async () => {
    const name = await saveUpload(dir, '.csv', Buffer.from('x'));
    await removeUpload(dir, name);
    await removeUpload(dir, name);
    await expect(removeUpload(dir, '../x')).rejects.toThrow();
    // a directory with a valid-looking name: unlink fails with EISDIR/EPERM, not ENOENT
    const { mkdir } = await import('node:fs/promises');
    const dirName = `${'b'.repeat(36)}.csv`;
    await mkdir(join(dir, dirName));
    await expect(removeUpload(dir, dirName)).rejects.toThrow();
  });
});

describe('RateLimiter', () => {
  it('allows `limit` hits per window per key, then recovers', () => {
    let now = 0;
    const l = new RateLimiter(2, 1000, () => now);
    expect([l.allow('a'), l.allow('a'), l.allow('a')]).toEqual([
      true,
      true,
      false,
    ]);
    expect(l.allow('b')).toBe(true);
    now = 1001;
    expect(l.allow('a')).toBe(true);
  });

  it('defaults to the real clock', () => {
    const l = new RateLimiter(1, 60_000);
    expect([l.allow('k'), l.allow('k')]).toEqual([true, false]);
  });
});
