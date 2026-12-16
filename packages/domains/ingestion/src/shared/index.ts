export * from './ingestion.consts.js';
import { importStatuses } from './ingestion.consts.js';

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
