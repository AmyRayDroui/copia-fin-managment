import type { TenantContext } from '@hl/tenancy';

/** Port the app provides: bearer-token auth shared with GraphQL (kernel can't know identity; the DAG forbids importing it). */
export type Authenticate = (
  authorization: string | undefined,
) => Promise<TenantContext>;

export interface ApiOptions {
  databaseUrl: string;
  uploadDir: string;
  authenticate: Authenticate;
}
export interface WorkerOptions {
  databaseUrl: string;
  uploadDir: string;
  maxAttempts: number;
  backoffMs: number;
  prefetch: number;
  /** Uploaded files are deleted this long after their job finished. */
  fileRetentionMs: number;
  /** 0 disables the cleanup timer. */
  cleanupIntervalMs: number;
}

export const API_OPTIONS = Symbol('INGESTION_API_OPTIONS');
export const WORKER_OPTIONS = Symbol('INGESTION_WORKER_OPTIONS');
