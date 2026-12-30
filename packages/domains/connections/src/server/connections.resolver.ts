import type { AuthTenant } from '@hl/identity/server';
import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  InputType,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import { ConnectionsService } from './connections.service.js';

@ObjectType('Connection')
export class ConnectionObject {
  @Field(() => ID) id!: string;
  /** Where the other app is, such as chores.example.com. */
  @Field(() => String) host!: string;
  /** Where its purchases wait; null = the oldest account. */
  @Field(() => ID, { nullable: true }) draftAccountId!: string | null;
  @Field(() => Date) createdAt!: Date;
  /** The other app could not be reached lately. */
  @Field(() => Boolean) failing!: boolean;
}

@ObjectType('Connections')
export class ConnectionsObject {
  /** False when this server has no key for it (CONNECTIONS_KEY, PUBLIC_API_URL). */
  @Field(() => Boolean) enabled!: boolean;
  /** What to type into the other app. */
  @Field(() => String, { nullable: true }) baseUrl!: string | null;
  @Field(() => [ConnectionObject]) links!: ConnectionObject[];
}

@ObjectType('PairingCode')
export class PairingCodeObject {
  /** Shown once: only its hash is stored. */
  @Field(() => String) code!: string;
  @Field(() => Date) expiresAt!: Date;
}

@InputType()
export class ConnectAppInput {
  @Field(() => String) url!: string;
  @Field(() => String) code!: string;
  @Field(() => ID) draftAccountId!: string;
}

/** Members see the connections; owners change them. */
@Resolver()
@UseGuards(TenantGuard)
export class ConnectionsResolver {
  constructor(
    @Inject(ConnectionsService) private readonly service: ConnectionsService,
  ) {}

  @Query(() => ConnectionsObject)
  connections(@Tenant() t: TenantContext) {
    return this.service.connections(t);
  }

  /** Works once, for ten minutes. A new one replaces it. */
  @Mutation(() => PairingCodeObject)
  createPairingCode(
    @Tenant() t: AuthTenant,
    @Args('draftAccountId', { type: () => ID }) draftAccountId: string,
  ) {
    return this.service.createPairingCode(t, draftAccountId);
  }

  /** With an address and a code from the other app. */
  @Mutation(() => ConnectionObject)
  connectApp(
    @Tenant() t: AuthTenant,
    @Args('input', { type: () => ConnectAppInput }) input: ConnectAppInput,
  ) {
    return this.service.connect(t, input);
  }

  @Mutation(() => ConnectionObject)
  setConnectionAccount(
    @Tenant() t: AuthTenant,
    @Args('id', { type: () => ID }) id: string,
    @Args('draftAccountId', { type: () => ID }) draftAccountId: string,
  ) {
    return this.service.setDraftAccount(t, id, draftAccountId);
  }

  @Mutation(() => Boolean)
  disconnectApp(
    @Tenant() t: AuthTenant,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.disconnect(t, id);
  }
}
