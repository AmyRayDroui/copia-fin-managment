export { CSV_START, csvLine, type Cell } from './csv.js';
export {
  csvHeader,
  csvRows,
  tables,
  valuationRows,
  type Names,
  type Translate,
} from './tables.js';

export const exportKinds = [
  'transactions',
  'bills',
  'valuations',
  'goals',
] as const;
export type ExportKind = (typeof exportKinds)[number];

/** The same filters as the transactions page; the other files have none. */
export interface ExportFilter {
  from?: string;
  to?: string;
  accountId?: string;
  categoryId?: string;
  kind?: string;
  text?: string;
}
