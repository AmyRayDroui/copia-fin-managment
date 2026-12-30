import { ConnectionsModule } from '@hl/connections/server';
import { ConfigService } from '@nestjs/config';
import { accountsModule, ledgerModule } from './accounts-ledger.module.js';
import type { Env } from './env.js';
import { identityModule } from './identity.module.js';

export const connectionsModule = ConnectionsModule.registerAsync({
  imports: [identityModule, accountsModule, ledgerModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => ({
    databaseUrl: config.get('DATABASE_URL', { infer: true }),
    key: config.get('CONNECTIONS_KEY', { infer: true }),
    publicUrl: config.get('PUBLIC_API_URL', { infer: true }),
  }),
});
