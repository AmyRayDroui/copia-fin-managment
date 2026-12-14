import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { MoneyScalar } from '@hl/money/server';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import depthLimit from 'graphql-depth-limit';
import { join } from 'node:path';
import { ComplexityPlugin } from './complexity.plugin.js';
import { formatError } from './format-error.js';
import { PingResolver } from './ping.resolver.js';

// Marker class for Nest's scalarsMap; fields use MoneyScalar directly.
class MoneyType {}

export const MAX_DEPTH = 10;

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      // Code-first: generated into apps/api/schema.gql (feeds codegen).
      autoSchemaFile: join(import.meta.dirname, '..', '..', 'schema.gql'),
      sortSchema: true,
      // Registers the scalar in the schema; domains use it via @Field(() => MoneyScalar).
      buildSchemaOptions: {
        scalarsMap: [{ type: MoneyType, scalar: MoneyScalar }],
      },
      validationRules: [depthLimit(MAX_DEPTH)],
      formatError,
    }),
  ],
  providers: [PingResolver, ComplexityPlugin],
})
export class AppGraphQLModule {}
