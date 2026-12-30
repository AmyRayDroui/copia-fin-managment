import { billOperations } from './bills.js';
import { connectionOperations } from './connections.js';
import { createExport } from './exports.js';
import { householdOperations } from './household.js';
import { createUpload, importOperations } from './imports.js';
import { ledgerOperations } from './ledger.js';
import { netWorthOperations } from './networth.js';
import { settingsOperations } from './settings.js';
import {
  DemoState,
  type Listener,
  type Operations,
  type Result,
  type Vars,
} from './state.js';
import { suggestionOperations } from './suggestions.js';
import { summaryOperations } from './summary.js';

/** Subscription operation -> the field its payload goes in. */
export const SUBSCRIPTION_FIELDS: Record<string, string> = {
  ImportProgress: 'importProgress',
  TransactionsChanged: 'transactionsChanged',
  SummaryChanged: 'summaryChanged',
  BillsChanged: 'billsChanged',
};

export interface DemoBackendOptions {
  now?: Date;
  /** Delay between the simulated import's events. */
  stepMs?: number;
}

/** An in-memory stand-in for the API, with state that lives as long as the page. */
export function createDemoBackend({
  now = new Date(),
  stepMs = 400,
}: DemoBackendOptions = {}) {
  const state = new DemoState(now, stepMs);
  const operations: Operations = {
    ...ledgerOperations(state),
    ...suggestionOperations(state),
    ...summaryOperations(state),
    ...billOperations(state),
    ...netWorthOperations(state),
    ...settingsOperations(state),
    ...householdOperations(state),
    ...connectionOperations(state),
    ...importOperations(state),
  };
  return {
    /** `undefined` = not an operation the demo knows. */
    resolve: (op: string | undefined, v: Vars = {}): Result | undefined =>
      operations[op ?? '']?.(v),
    subscribe: (op: string, listener: Listener) =>
      state.subscribe(op, listener),
    emit: (op: string, payload: Record<string, unknown>) =>
      state.emit(op, payload),
    upload: createUpload(state),
    exportCsv: createExport(state, operations),
  };
}

export type DemoBackend = ReturnType<typeof createDemoBackend>;
