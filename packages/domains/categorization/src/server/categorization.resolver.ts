import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Args,
  Field,
  ID,
  InputType,
  Int,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import { CategorizationService } from './categorization.service.js';

@ObjectType('Rule')
export class RuleObject {
  @Field(() => ID) id!: string;
  /** `contains` or `regex` */
  @Field(() => String) match!: string;
  @Field(() => String) pattern!: string;
  /** Exactly one of the two is set: the category, or the account of the transfer. */
  @Field(() => ID, { nullable: true }) categoryId!: string | null;
  @Field(() => ID, { nullable: true }) transferAccountId!: string | null;
  /** Lower runs first. */
  @Field(() => Int) priority!: number;
}

@InputType()
export class CreateRuleInput {
  @Field(() => String) match!: string;
  @Field(() => String) pattern!: string;
  /** Exactly one of the two. */
  @Field(() => ID, { nullable: true }) categoryId?: string | null;
  @Field(() => ID, { nullable: true }) transferAccountId?: string | null;
  @Field(() => Int) priority!: number;
}

@InputType()
export class UpdateRuleInput {
  @Field(() => String, { nullable: true }) match?: string;
  @Field(() => String, { nullable: true }) pattern?: string;
  /** Setting one of the two clears the other. */
  @Field(() => ID, { nullable: true }) categoryId?: string | null;
  @Field(() => ID, { nullable: true }) transferAccountId?: string | null;
  @Field(() => Int, { nullable: true }) priority?: number;
}

// Tenant from the context only; id arguments are matched inside it by the repository.
@Resolver()
@UseGuards(TenantGuard)
export class CategorizationResolver {
  constructor(
    @Inject(CategorizationService)
    private readonly service: CategorizationService,
  ) {}

  @Query(() => [RuleObject], { name: 'rules' })
  listRules(@Tenant() t: TenantContext) {
    return this.service.list(t);
  }

  @Mutation(() => RuleObject)
  createRule(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => CreateRuleInput }) input: CreateRuleInput,
  ) {
    return this.service.create(t, input);
  }

  @Mutation(() => RuleObject)
  updateRule(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdateRuleInput }) input: UpdateRuleInput,
  ) {
    return this.service.update(t, id, input);
  }

  /** Re-runs the rules over uncategorized transactions; returns how many changed. */
  @Mutation(() => Int)
  applyRules(@Tenant() t: TenantContext) {
    return this.service.applyRules(t);
  }

  @Mutation(() => Boolean)
  deleteRule(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.service.delete(t, id);
  }
}
