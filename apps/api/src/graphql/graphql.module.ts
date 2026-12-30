import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { bearerToken, IdentityService } from '@hl/identity/server';
import { ImportsSubscriptionsResolver } from '@hl/ingestion/server';
import { BillsSubscriptionsResolver } from '@hl/bills/server';
import { LedgerSubscriptionsResolver } from '@hl/ledger/server';
import { MoneyScalar } from '@hl/money/server';
import { graphqlWsOptions, RealtimeService } from '@hl/realtime/server';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import depthLimit from 'graphql-depth-limit';
import { join } from 'node:path';
import { identityModule } from '../identity.module.js';
import { ComplexityPlugin } from './complexity.plugin.js';
import { formatError } from './format-error.js';
import { PingResolver } from './ping.resolver.js';

// Marker class for Nest's scalarsMap; fields use MoneyScalar directly.
class MoneyType {}

export const MAX_DEPTH = 10;

@Module({
  imports: [
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [identityModule],
      inject: [IdentityService, RealtimeService],
      useFactory: (identity: IdentityService, realtime: RealtimeService) => ({
        // Code-first: generated into apps/api/schema.gql (feeds codegen).
        autoSchemaFile: join(import.meta.dirname, '..', '..', 'schema.gql'),
        sortSchema: true,
        // Registers the scalar in the schema; domains use it via @Field(() => MoneyScalar).
        buildSchemaOptions: {
          scalarsMap: [{ type: MoneyType, scalar: MoneyScalar }],
        },
        validationRules: [depthLimit(MAX_DEPTH)],
        formatError,
        // graphql-ws on the same server; the token comes in connectionParams and is verified on connect
        // by the same IdentityService as HTTP (SPEC §9).
        subscriptions: {
          'graphql-ws': graphqlWsOptions(
            (params) =>
              identity.authenticate(
                bearerToken(
                  params?.['authorization'] ?? params?.['Authorization'],
                ),
              ),
            realtime,
          ),
        },
      }),
    }),
  ],
  // Subscription resolvers of the domains the worker also loads live here: they need the API-only RealtimeModule.
  providers: [
    PingResolver,
    ComplexityPlugin,
    LedgerSubscriptionsResolver,
    BillsSubscriptionsResolver,
    ImportsSubscriptionsResolver,
  ],
})
export class AppGraphQLModule {}
