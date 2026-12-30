import { ExportsModule } from '@hl/exports/server';
import { bearerToken, IdentityService } from '@hl/identity/server';
import {
  accountsModule,
  billsModule,
  goalsModule,
  ledgerModule,
  netWorthModule,
} from './accounts-ledger.module.js';
import { identityModule } from './identity.module.js';

// `POST /exports/:kind` authenticates with the same IdentityService as GraphQL.
export const exportsModule = ExportsModule.registerAsync({
  imports: [
    identityModule,
    accountsModule,
    ledgerModule,
    billsModule,
    netWorthModule,
    goalsModule,
  ],
  inject: [IdentityService],
  useFactory: (identity: IdentityService) => ({
    authenticate: (authorization: string | undefined) =>
      identity.authenticate(bearerToken(authorization)),
  }),
});
