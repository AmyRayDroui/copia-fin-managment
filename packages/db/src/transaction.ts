import { AsyncLocalStorage } from 'node:async_hooks';
import type { PrismaClient } from './generated/client.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
interface Open {
  tx: Tx;
  afterCommit: (() => Promise<void>)[];
}
const current = new AsyncLocalStorage<Open>();

/**
 * Runs `fn` in one database transaction. Repositories reached from `fn` (even through other
 * domains' services, each with its own client) join it by getting their client from `clientFor`.
 * Nested calls join the transaction that is already open, so it stays all or nothing.
 */
export async function inTransaction<T>(
  db: PrismaClient,
  fn: () => Promise<T>,
): Promise<T> {
  if (current.getStore()) return fn();
  const afterCommit: Open['afterCommit'] = [];
  const result = await db.$transaction((tx) =>
    current.run({ tx, afterCommit }, fn),
  );
  for (const run of afterCommit) await run();
  return result;
}

/**
 * Runs `fn` once the open transaction has committed (never if it rolls back), or at once without
 * one. For telling others about a change: they must not look before it is visible.
 */
export async function afterCommit(fn: () => Promise<void>): Promise<void> {
  const open = current.getStore();
  if (open) open.afterCommit.push(fn);
  else await fn();
}

/** The ambient transaction when inside `inTransaction`, else `db`. */
export const clientFor = (db: PrismaClient): PrismaClient =>
  (current.getStore()?.tx as unknown as PrismaClient | undefined) ?? db;
