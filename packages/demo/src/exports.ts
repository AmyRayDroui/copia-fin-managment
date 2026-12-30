import {
  csvHeader,
  csvRows,
  tables,
  valuationRows,
  type ExportKind,
  type Translate,
} from '@hl/exports';
import { matches, type Filter } from './ledger.js';
import type { DemoState, Operations } from './state.js';

type Rows<K extends keyof typeof tables> = Parameters<
  (typeof tables)[K]['cells']
>[0][];

/** The text of one CSV file, from the same tables as the API. `t` is the page's own. */
export const createExport =
  (s: DemoState, operations: Operations) =>
  async (kind: ExportKind, filter: Filter, t: Translate): Promise<string> => {
    const list = (op: string, field: string) => operations[op]!({})[field];
    const holdings = list('Holdings', 'holdings') as {
      id: string;
      kind: string;
      name: string;
      closedOn: string | null;
      valuations: { date: string; value: number }[];
    }[];
    const nameIn =
      (rows: readonly { id: string; name?: unknown }[]) => (id: string) =>
        String(rows.find((r) => r.id === id)?.name ?? '');
    const names = {
      account: nameIn(s.accounts),
      category: (id: string) => {
        const c = s.categories.find((x) => x.id === id);
        return (
          (c &&
            String(
              c['name'] ?? t(`ledger.categories.${String(c['systemKey'])}`),
            )) ??
          null
        );
      },
      holding: nameIn(holdings),
    };
    const files = {
      transactions: () =>
        csvHeader(tables.transactions, t) +
        csvRows(
          tables.transactions,
          s.transactions.filter((r) => matches(r, filter)),
          names,
          t,
        ),
      bills: () =>
        csvHeader(tables.bills, t) +
        csvRows(
          tables.bills,
          list('Bills', 'bills') as Rows<'bills'>,
          names,
          t,
        ),
      valuations: () =>
        csvHeader(tables.valuations, t) +
        csvRows(tables.valuations, valuationRows(holdings), names, t),
      goals: () =>
        csvHeader(tables.goals, t) +
        csvRows(
          tables.goals,
          list('Goals', 'goals') as Rows<'goals'>,
          names,
          t,
        ),
    };
    return files[kind]();
  };
