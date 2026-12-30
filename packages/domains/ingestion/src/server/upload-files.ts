import { randomUUID } from 'node:crypto';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { UPLOAD_EXTENSIONS } from '../shared/index.js';

/** Thrown with an i18n error code (`errors.*`). */
export class UploadError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const looksLikeZip = (d: Buffer) => ZIP.every((b, i) => d[i] === b);

/**
 * Extension AND content must agree; the client's Content-Type is ignored.
 * .xlsx: a zip signature. .csv: not a zip, and text (no NUL bytes) in the first 8 KB.
 * Returns the normalized extension.
 */
export function checkUpload(clientName: string, data: Buffer): string {
  const ext = extname(clientName).toLowerCase();
  if (!(UPLOAD_EXTENSIONS as readonly string[]).includes(ext))
    throw new UploadError('IMPORT_FILE_TYPE');
  if (data.length === 0) throw new UploadError('IMPORT_FILE_REQUIRED');
  const ok =
    ext === '.xlsx'
      ? looksLikeZip(data)
      : !looksLikeZip(data) && !data.subarray(0, 8192).includes(0);
  if (!ok) throw new UploadError('IMPORT_FILE_TYPE');
  return ext;
}

/** Saves under a random server-chosen name (the client's name never touches the file system). */
export async function saveUpload(
  dir: string,
  ext: string,
  data: Buffer,
): Promise<string> {
  const name = `${randomUUID()}${ext}`;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), data, { flag: 'wx', mode: 0o600 });
  return name;
}

const STORED_NAME = /^[0-9a-f-]{36}\.(xlsx|csv)$/;

/** Stored uploads last written before `before`; nothing else that may lie in the directory. */
export async function uploadsBefore(
  dir: string,
  before: number,
): Promise<string[]> {
  const names = await readdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return []; // no upload yet
    throw e;
  });
  const old: string[] = [];
  for (const name of names.filter((n) => STORED_NAME.test(n))) {
    const file = await stat(join(dir, name)).catch(() => undefined); // just removed
    if (file && file.mtimeMs < before) old.push(name);
  }
  return old;
}

/** Resolves a stored name inside the uploads dir; refuses anything that is not a plain file name. */
export function uploadPath(dir: string, name: string): string {
  if (!STORED_NAME.test(name)) throw new Error('Invalid stored file name');
  return join(dir, name);
}

export async function removeUpload(dir: string, name: string): Promise<void> {
  try {
    await unlink(uploadPath(dir, name));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
}
