import { bearerToken, IdentityService } from '@hl/identity/server';
import { IngestionApiModule } from '@hl/ingestion/server';
import { ConfigService } from '@nestjs/config';
import { accountsModule, ledgerModule } from './accounts-ledger.module.js';
import type { Env } from './env.js';
import { identityModule } from './identity.module.js';

// `POST /imports` authenticates with the same IdentityService as GraphQL (ingestion may not import identity).
export const ingestionModule = IngestionApiModule.registerAsync({
  imports: [identityModule, accountsModule, ledgerModule],
  inject: [ConfigService, IdentityService],
  useFactory: (
    config: ConfigService<Env, true>,
    identity: IdentityService,
  ) => ({
    databaseUrl: config.get('DATABASE_URL', { infer: true }),
    uploadDir: config.get('UPLOAD_DIR', { infer: true }),
    authenticate: (authorization: string | undefined) =>
      identity.authenticate(bearerToken(authorization)),
  }),
});
