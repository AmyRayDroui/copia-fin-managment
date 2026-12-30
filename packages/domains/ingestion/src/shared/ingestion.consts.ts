// Ingestion constants, source-agnostic. Parser-specific vocabulary (e.g. Max's header labels) stays
// with its parser; everything the API, worker and clients share lives here.

// Work message `{ importJobId }`: routing key and queue (DLQ is `imports.dlq`).
export const IMPORT_PROCESS = 'imports.process';
export const IMPORT_QUEUE = 'imports';

// Events (payload: `{ householdId, importJobId, ...counts }`; `failed` adds `error`).
export const IMPORT_STARTED = 'ingestion.import.started';
export const IMPORT_PROGRESS = 'ingestion.import.progress';
export const IMPORT_COMPLETED = 'ingestion.import.completed';
export const IMPORT_FAILED = 'ingestion.import.failed';

// Upload limits.
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_EXTENSIONS = ['.xlsx', '.csv'] as const;
/** Formats (parser ids) someone can choose; none = detect it from the file. */
export const IMPORT_SOURCES = ['max', 'otsar', 'generic'] as const;

// Processing: rows per insert batch, and how many bad rows a job's error report keeps.
export const BATCH_SIZE = 500;
export const MAX_ERROR_REPORT = 1000;

export const importStatuses = [
  'queued',
  'processing',
  'completed',
  'failed',
] as const;

// Row error codes: the i18n keys under `ingestion.rowErrors.*`. Any parser may use any of them.
export const ROW_ERROR = {
  INVALID_DATE: 'ROW_INVALID_DATE',
  INVALID_AMOUNT: 'ROW_INVALID_AMOUNT',
  MISSING_DESCRIPTION: 'ROW_MISSING_DESCRIPTION',
  UNSUPPORTED_CURRENCY: 'ROW_UNSUPPORTED_CURRENCY',
} as const;
