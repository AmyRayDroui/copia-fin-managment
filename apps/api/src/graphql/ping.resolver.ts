import { Query, Resolver } from '@nestjs/graphql';

// Placeholder so the schema is non-empty; domains add the real operations.
@Resolver()
export class PingResolver {
  @Query(() => String)
  ping() {
    return 'pong';
  }
}
