import { CombinedGraphQLErrors } from '@apollo/client';

/** The API's `extensions.code` of the first GraphQL error (clients translate it; SPEC §11). */
export function errorCode(error: unknown): string | undefined {
  if (!CombinedGraphQLErrors.is(error)) {
    // Errors the web raises itself with the same vocabulary (e.g. a failed upload).
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' ? code : undefined;
  }
  const code = error.errors[0]?.extensions?.['code'];
  return typeof code === 'string' ? code : undefined;
}

const ERROR_NAMESPACES = [
  'identity',
  'accounts',
  'ledger',
  'categorization',
  'budgeting',
  'bills',
  'networth',
  'goals',
  'exports',
  'connections',
  'ingestion',
  'insights',
];

/** Message key (`<domain>.errors.<CODE>`) for an API error code, if some domain has one. */
export function errorMessageKey(
  code: string | undefined,
  has: (key: string) => boolean,
): string | undefined {
  if (!code) return undefined;
  return ERROR_NAMESPACES.map((ns) => `${ns}.errors.${code}`).find(has);
}
