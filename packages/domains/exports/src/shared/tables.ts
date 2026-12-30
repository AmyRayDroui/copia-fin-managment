import { CSV_START, csvLine, type Cell } from './csv.js';

export type Translate = (key: string) => string;
/** Ids as people know them. */
export interface Names {
  account: (id: string) => string;
  /** Null for a category that is gone. */
  category: (id: string) => string | null;
  holding: (id: string) => string;
}
export interface Table<Row> {
  /** Message keys, under `exports.columns`. */
  columns: readonly string[];
  cells: (row: Row, names: Names, t: Translate) => Cell[];
}

export interface TransactionRow {
  date: string;
  accountId: string;
  description: string;
  merchant: string | null;
  amount: number;
  currency: string;
  categoryId: string | null;
  kind: string;
  counterpartAccountId: string | null;
  origin: string;
  note: string | null;
}
export interface BillRow {
  name: string;
  expectedAmount: number;
  isEstimate: boolean;
  everyMonths: number;
  startsOn: string;
  endsOn: string | null;
  accountId: string | null;
  categoryId: string | null;
}
export interface HoldingRow {
  kind: string;
  name: string;
  closedOn: string | null;
  valuations: readonly { date: string; value: number }[];
}
export interface ValuationRow extends Omit<HoldingRow, 'valuations'> {
  date: string;
  value: number;
}
export interface GoalRow {
  name: string;
  target: number;
  targetDate: string | null;
  saved: number | null;
  linkedAccountId: string | null;
  linkedHoldingId: string | null;
}

const transactions: Table<TransactionRow> = {
  columns: [
    'date',
    'account',
    'description',
    'merchant',
    'amount',
    'currency',
    'category',
    'kind',
    'otherAccount',
    'origin',
    'note',
  ],
  cells: (r, names, t) => [
    r.date,
    names.account(r.accountId),
    r.description,
    r.merchant,
    r.amount,
    r.currency,
    (r.categoryId && names.category(r.categoryId)) ||
      (r.kind === 'transfer' ? null : t('ledger.categories.uncategorized')),
    t(`exports.kinds.${r.kind}`),
    r.counterpartAccountId && names.account(r.counterpartAccountId),
    t(`exports.origins.${r.origin}`),
    r.note,
  ],
};
const bills: Table<BillRow> = {
  columns: [
    'name',
    'expected',
    'estimate',
    'everyMonths',
    'startsOn',
    'endsOn',
    'account',
    'category',
  ],
  cells: (r, names, t) => [
    r.name,
    r.expectedAmount,
    t(r.isEstimate ? 'exports.yes' : 'exports.no'),
    r.everyMonths,
    r.startsOn,
    r.endsOn,
    r.accountId && names.account(r.accountId),
    r.categoryId && names.category(r.categoryId),
  ],
};
const valuations: Table<ValuationRow> = {
  columns: ['name', 'type', 'date', 'value', 'closedOn'],
  cells: (r, _names, t) => [
    r.name,
    t(`networth.kinds.${r.kind}`),
    r.date,
    r.value,
    r.closedOn,
  ],
};
const goals: Table<GoalRow> = {
  columns: ['name', 'target', 'targetDate', 'saved', 'follows'],
  cells: (r, names) => [
    r.name,
    r.target,
    r.targetDate,
    r.saved,
    (r.linkedAccountId && names.account(r.linkedAccountId)) ||
      (r.linkedHoldingId && names.holding(r.linkedHoldingId)),
  ],
};
export const tables = { transactions, bills, valuations, goals };

/** One row per value of each holding. */
export const valuationRows = (holdings: readonly HoldingRow[]) =>
  holdings.flatMap(({ kind, name, closedOn, valuations: values }) =>
    values.map((v) => ({ kind, name, closedOn, ...v })),
  );

/** The start of the file: its encoding mark and the header. */
export const csvHeader = <Row>(table: Table<Row>, t: Translate): string =>
  CSV_START + csvLine(table.columns.map((c) => t(`exports.columns.${c}`)));

export const csvRows = <Row>(
  table: Table<Row>,
  rows: readonly Row[],
  names: Names,
  t: Translate,
): string => rows.map((r) => csvLine(table.cells(r, names, t))).join('');
