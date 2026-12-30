import { MAX_UPLOAD_BYTES, UPLOAD_EXTENSIONS } from '../shared/index.js';

/** A failed upload, carrying the API's error code (`ingestion.errors.<code>` in the catalogs). */
export class UploadError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** Client-side mirror of the server's checks (extension, size); the server still decides. */
export function precheckFile(file: {
  name: string;
  size: number;
}): string | undefined {
  const dot = file.name.lastIndexOf('.');
  const extension = dot < 0 ? '' : file.name.slice(dot).toLowerCase();
  if (!(UPLOAD_EXTENSIONS as readonly string[]).includes(extension))
    return 'IMPORT_FILE_TYPE';
  if (file.size === 0) return 'IMPORT_FILE_REQUIRED';
  if (file.size > MAX_UPLOAD_BYTES) return 'IMPORT_FILE_TOO_LARGE';
  return undefined;
}

/** A browser's `File`, or the phone's (expo-file-system), which can be sent the same way. */
export type StatementFile = Blob & { readonly name: string };

export interface UploadInput {
  file: StatementFile;
  accountId: string;
  /** Parser id; empty / omitted = detect from the file. */
  source?: string;
}

export type UploadFn = (input: UploadInput) => Promise<{ id: string }>;

export interface UploadOptions {
  apiUrl: string;
  /** The session token (`null` when signed out). */
  getToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

/** `POST /imports` (multipart) with the session token. Resolves `{ id }`, rejects `UploadError`. */
export async function uploadImport(
  { file, accountId, source }: UploadInput,
  { apiUrl, getToken, fetchImpl = fetch }: UploadOptions,
): Promise<{ id: string }> {
  const early = precheckFile(file);
  if (early) throw new UploadError(early);
  const body = new FormData();
  body.set('file', file);
  body.set('accountId', accountId);
  if (source) body.set('source', source);
  let response: Response;
  try {
    const token = await getToken();
    response = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}/imports`, {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body,
    });
  } catch {
    throw new UploadError('NETWORK');
  }
  const json: unknown = await response.json().catch(() => undefined);
  if (response.ok && typeof (json as { id?: unknown })?.id === 'string')
    return { id: (json as { id: string }).id };
  const code = (json as { code?: unknown } | undefined)?.code;
  throw new UploadError(
    typeof code === 'string'
      ? code
      : response.status === 401
        ? 'UNAUTHENTICATED'
        : 'UPLOAD_FAILED',
  );
}
