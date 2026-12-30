import { AccountsModule } from '@hl/accounts/server';
import { BillsWorkerModule } from '@hl/bills/server';
import { CategorizationModule } from '@hl/categorization/server';
import { ConnectionsWorkerModule } from '@hl/connections/server';
import { IngestionWorkerModule } from '@hl/ingestion/server';
import { LedgerModule } from '@hl/ledger/server';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.js';

const databaseUrl = (config: ConfigService<Env, true>) => ({
  databaseUrl: config.get('DATABASE_URL', { infer: true }),
});

// The worker has no GraphQL or HTTP surface: it composes the same domain services the API uses.
const accountsModule = AccountsModule.registerAsync({
  inject: [ConfigService],
  useFactory: databaseUrl,
});
const ledgerModule = LedgerModule.registerAsync({
  imports: [accountsModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});
const categorizationModule = CategorizationModule.registerAsync({
  imports: [ledgerModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const billsWorkerModule = BillsWorkerModule.registerAsync({
  imports: [ledgerModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => ({
    ...databaseUrl(config),
    scheduleIntervalMs:
      config.get('BILLS_INTERVAL_MINUTES', { infer: true }) * 60_000,
  }),
});

export const connectionsWorkerModule = ConnectionsWorkerModule.registerAsync({
  imports: [accountsModule, billsWorkerModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => ({
    ...databaseUrl(config),
    key: config.get('CONNECTIONS_KEY', { infer: true }),
    intervalMs:
      config.get('CONNECTIONS_INTERVAL_SECONDS', { infer: true }) * 1000,
  }),
});

export const ingestionWorkerModule = IngestionWorkerModule.registerAsync({
  imports: [accountsModule, ledgerModule, categorizationModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => {
    const get = <K extends keyof Env>(key: K) =>
      config.get(key, { infer: true });
    return {
      ...databaseUrl(config),
      uploadDir: get('UPLOAD_DIR'),
      maxAttempts: get('IMPORT_MAX_ATTEMPTS'),
      backoffMs: get('IMPORT_BACKOFF_MS'),
      prefetch: get('IMPORT_PREFETCH'),
      fileRetentionMs: get('IMPORT_FILE_RETENTION_HOURS') * 3_600_000,
      cleanupIntervalMs: get('IMPORT_CLEANUP_INTERVAL_MINUTES') * 60_000,
    };
  },
});
