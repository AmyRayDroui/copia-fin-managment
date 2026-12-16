import { MAX_UPLOAD_BYTES, UPLOAD_EXTENSIONS } from '@hl/ingestion';
import {
  authorization,
  DEFAULT_API_URL,
  type GetToken,
} from '../../../lib/apollo/client';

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

export interface UploadInput {
  file: File;
  accountId: string;
  /** Parser id; empty / omitted = detect from the file. */
  source?: string;
}

export type UploadFn = (input: UploadInput) => Promise<{ id: string }>;

export interface UploadOptions {
  apiUrl?: string | undefined;
  getToken: GetToken;
  fetchImpl?: typeof fetch;
}

/** `POST /imports` (multipart) with the Clerk bearer token. Resolves `{ id }`, rejects `UploadError`. */
export async function uploadImport(
  { file, accountId, source }: UploadInput,
  { apiUrl = DEFAULT_API_URL, getToken, fetchImpl = fetch }: UploadOptions,
): Promise<{ id: string }> {
  const early = precheckFile(file);
  if (early) throw new UploadError(early);
  const body = new FormData();
  body.set('file', file);
  body.set('accountId', accountId);
  if (source) body.set('source', source);
  let response: Response;
  try {
    response = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}/imports`, {
      method: 'POST',
      headers: await authorization(getToken),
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
