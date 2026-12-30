import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  Int,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import { TransactionObject } from './ledger.resolver.js';
import { SuggestionsService } from './suggestions.service.js';

@ObjectType('Suggestion')
export class SuggestionObject {
  @Field(() => ID) id!: string;
  /** transfer_pair | card_settlement */
  @Field(() => String) kind!: string;
  /** The money going out first; for a pair, then its other side. */
  @Field(() => [TransactionObject]) transactions!: TransactionObject[];
  @Field(() => ID) counterpartAccountId!: string;
  /** card_settlement: the purchases it pays for. */
  @Field(() => Int, { nullable: true }) chargeCount!: number | null;
  @Field(() => String, { nullable: true }) chargesFrom!: string | null;
  @Field(() => String, { nullable: true }) chargesTo!: string | null;
}

// Tenant from the context only.
@Resolver()
@UseGuards(TenantGuard)
export class SuggestionsResolver {
  constructor(
    @Inject(SuggestionsService) private readonly service: SuggestionsService,
  ) {}

  /** Transactions that look like transfers between the household's own accounts, newest first. */
  @Query(() => [SuggestionObject])
  suggestions(@Tenant() t: TenantContext) {
    return this.service.list(t);
  }

  @Mutation(() => Boolean)
  acceptSuggestion(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.accept(t, id);
  }

  /** It is never suggested again. */
  @Mutation(() => Boolean)
  dismissSuggestion(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.dismiss(t, id);
  }
}
