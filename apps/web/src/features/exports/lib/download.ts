import type { ExportKind } from '@hl/exports';
import type { Locale } from '@hl/i18n';
import type { TransactionsQueryVariables } from '@hl/ledger/client';
import {
  authorization,
  DEFAULT_API_URL,
  type GetToken,
} from '../../../lib/apollo/client';

/** A failed export, carrying the API's error code (`exports.errors.<code>` in the catalogs). */
export class ExportError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export interface ExportInput {
  kind: ExportKind;
  /** The language of the column names and of the built-in categories. */
  locale: Locale;
  filter?: TransactionsQueryVariables['filter'];
}
export type ExportFn = (input: ExportInput) => Promise<Blob>;

/** `POST /exports/:kind` with the bearer token. Rejects `ExportError`, also when cut off halfway. */
export async function downloadCsv(
  { kind, locale, filter }: ExportInput,
  {
    apiUrl = DEFAULT_API_URL,
    getToken,
    fetchImpl = fetch,
  }: {
    apiUrl?: string | undefined;
    getToken: GetToken;
    fetchImpl?: typeof fetch;
  },
): Promise<Blob> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${apiUrl.replace(/\/+$/, '')}/exports/${kind}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(await authorization(getToken)),
        },
        body: JSON.stringify({ locale, filter }),
      },
    );
    if (response.ok) return await response.blob();
  } catch {
    throw new ExportError('EXPORT_FAILED');
  }
  const json: unknown = await response.json().catch(() => undefined);
  const code = (json as { code?: unknown } | undefined)?.code;
  throw new ExportError(typeof code === 'string' ? code : 'EXPORT_FAILED');
}

/** Hands the file to the browser, which saves it like any other download. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers only start reading it after this task.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
