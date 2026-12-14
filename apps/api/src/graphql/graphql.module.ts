import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import depthLimit from 'graphql-depth-limit';
import { join } from 'node:path';
import { ComplexityPlugin } from './complexity.plugin.js';
import { formatError } from './format-error.js';
import { PingResolver } from './ping.resolver.js';

export const MAX_DEPTH = 10;

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      // Code-first: generated into apps/api/schema.gql (feeds codegen).
      autoSchemaFile: join(import.meta.dirname, '..', '..', 'schema.gql'),
      sortSchema: true,
      validationRules: [depthLimit(MAX_DEPTH)],
      formatError,
    }),
  ],
  providers: [PingResolver, ComplexityPlugin],
})
export class AppGraphQLModule {}
