import { AsyncLocalStorage } from 'node:async_hooks';
import type { PrismaClient } from './generated/client.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
const current = new AsyncLocalStorage<Tx>();

/**
 * Runs `fn` in one database transaction. Repositories reached from `fn` (even through other
 * domains' services, each with its own client) join it by getting their client from `clientFor`.
 * Nested calls join the transaction that is already open, so it stays all or nothing.
 */
export const inTransaction = <T>(
  db: PrismaClient,
  fn: () => Promise<T>,
): Promise<T> =>
  current.getStore() ? fn() : db.$transaction((tx) => current.run(tx, fn));

/** The ambient transaction when inside `inTransaction`, else `db`. */
export const clientFor = (db: PrismaClient): PrismaClient =>
  (current.getStore() as unknown as PrismaClient | undefined) ?? db;
