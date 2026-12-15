/** Routing key of the work message `{ importJobId }`; the queue is `imports` (DLQ `imports.dlq`). */
export const IMPORT_PROCESS = 'imports.process';
export const IMPORT_QUEUE = 'imports';

/** Events (payload: `{ householdId, importJobId, ...counts }`; `failed` adds `error`). */
export const IMPORT_STARTED = 'ingestion.import.started';
export const IMPORT_PROGRESS = 'ingestion.import.progress';
export const IMPORT_COMPLETED = 'ingestion.import.completed';
export const IMPORT_FAILED = 'ingestion.import.failed';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_EXTENSIONS = ['.xlsx', '.csv'] as const;
export const BATCH_SIZE = 500;
export const MAX_ERROR_REPORT = 1000;

export const importStatuses = [
  'queued',
  'processing',
  'completed',
  'failed',
] as const;
export type ImportStatus = (typeof importStatuses)[number];

export interface ImportProcessPayload {
  importJobId: string;
}

/** A row that could not be imported: 1-based row number in the file and an i18n code (`rowErrors.*`). */
export interface RowError {
  row: number;
  code: string;
}

export interface ImportCounts {
  total: number;
  inserted: number;
  duplicates: number;
  failed: number;
}
