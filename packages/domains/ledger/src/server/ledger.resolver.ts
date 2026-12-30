import { MoneyScalar } from '@hl/money/server';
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
import type { TransactionKind } from '../shared/index.js';
import { LedgerService } from './ledger.service.js';

@ObjectType('Category')
export class CategoryObject {
  @Field(() => ID) id!: string;
  @Field(() => ID, { nullable: true }) parentId!: string | null;
  @Field(() => String) kind!: string;
  @Field(() => String) color!: string;
  /** Translated client-side; null for user-created categories. */
  @Field(() => String, { nullable: true }) systemKey!: string | null;
  /** Literal name of user-created categories; null for system ones. */
  @Field(() => String, { nullable: true }) name!: string | null;
}

@ObjectType('Transaction')
export class TransactionObject {
  @Field(() => ID) id!: string;
  @Field(() => ID) accountId!: string;
  /** YYYY-MM-DD */
  @Field(() => String) date!: string;
  @Field(() => MoneyScalar) amount!: number;
  @Field(() => String) currency!: string;
  @Field(() => String) description!: string;
  @Field(() => String, { nullable: true }) merchant!: string | null;
  @Field(() => ID, { nullable: true }) categoryId!: string | null;
  @Field(() => String, { nullable: true }) note!: string | null;
  @Field(() => ID, { nullable: true }) importJobId!: string | null;
  /** import | manual | draft; only a manual row can be edited in full. */
  @Field(() => String) origin!: string;
  /** regular | transfer; transfers count as neither income nor expense. */
  @Field(() => String) kind!: string;
  /** Transfers: the other account, when known. */
  @Field(() => ID, { nullable: true }) counterpartAccountId!: string | null;
  /** Transfers: the same value on both sides of a pair. */
  @Field(() => ID, { nullable: true }) transferPairId!: string | null;
}

@ObjectType('TransactionEdge')
export class TransactionEdge {
  @Field(() => String) cursor!: string;
  @Field(() => TransactionObject) node!: TransactionObject;
}

@ObjectType('PageInfo')
export class PageInfo {
  @Field(() => Boolean) hasNextPage!: boolean;
  @Field(() => String, { nullable: true }) endCursor!: string | null;
}

@ObjectType('TransactionConnection')
export class TransactionConnectionObject {
  @Field(() => [TransactionEdge]) edges!: TransactionEdge[];
  @Field(() => PageInfo) pageInfo!: PageInfo;
}

@InputType()
export class TransactionFilterInput {
  @Field(() => String, { nullable: true }) from?: string;
  @Field(() => String, { nullable: true }) to?: string;
  @Field(() => ID, { nullable: true }) accountId?: string;
  @Field(() => ID, { nullable: true }) categoryId?: string;
  @Field(() => String, { nullable: true }) text?: string;
  /** regular | transfer; omitted = both. */
  @Field(() => String, { nullable: true }) kind?: TransactionKind;
}

@InputType()
export class CreateCategoryInput {
  @Field(() => String) name!: string;
  @Field(() => String) kind!: string;
  @Field(() => String) color!: string;
  @Field(() => ID, { nullable: true }) parentId?: string | null;
}

@InputType()
export class UpdateCategoryInput {
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => String, { nullable: true }) color?: string;
  @Field(() => ID, { nullable: true }) parentId?: string | null;
}

@InputType()
export class UpdateTransactionInput {
  /** null = uncategorized; omitted = unchanged. */
  @Field(() => ID, { nullable: true }) categoryId?: string | null;
  @Field(() => String, { nullable: true }) merchant?: string | null;
  @Field(() => String, { nullable: true }) note?: string | null;
}

@InputType()
export class CreateTransactionInput {
  @Field(() => ID) accountId!: string;
  /** YYYY-MM-DD */
  @Field(() => String) date!: string;
  /** Signed: negative is money out. */
  @Field(() => MoneyScalar) amount!: number;
  @Field(() => String) description!: string;
  @Field(() => ID, { nullable: true }) categoryId?: string | null;
  @Field(() => String, { nullable: true }) note?: string | null;
}

/** Omitted = unchanged. */
@InputType()
export class UpdateManualTransactionInput {
  @Field(() => ID, { nullable: true }) accountId?: string;
  @Field(() => String, { nullable: true }) date?: string;
  @Field(() => MoneyScalar, { nullable: true }) amount?: number;
  @Field(() => String, { nullable: true }) description?: string;
  @Field(() => ID, { nullable: true }) categoryId?: string | null;
  @Field(() => String, { nullable: true }) note?: string | null;
}

// Tenant from the context only; id arguments are matched inside it by the repository.
@Resolver()
@UseGuards(TenantGuard)
export class LedgerResolver {
  constructor(@Inject(LedgerService) private readonly ledger: LedgerService) {}

  @Query(() => TransactionConnectionObject)
  transactions(
    @Tenant() t: TenantContext,
    @Args('filter', { type: () => TransactionFilterInput, nullable: true })
    filter?: TransactionFilterInput,
    @Args('after', { type: () => String, nullable: true }) after?: string,
    @Args('first', { type: () => Int, nullable: true }) first?: number,
  ) {
    return this.ledger.transactions(t, filter ?? {}, after, first);
  }

  @Query(() => [CategoryObject])
  categories(@Tenant() t: TenantContext) {
    return this.ledger.categories(t);
  }

  @Mutation(() => CategoryObject)
  createCategory(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => CreateCategoryInput })
    input: CreateCategoryInput,
  ) {
    return this.ledger.createCategory(t, input);
  }

  @Mutation(() => CategoryObject)
  updateCategory(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdateCategoryInput })
    input: UpdateCategoryInput,
  ) {
    return this.ledger.updateCategory(t, id, input);
  }

  @Mutation(() => Boolean)
  deleteCategory(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.ledger.deleteCategory(t, id);
  }

  @Mutation(() => TransactionObject)
  updateTransaction(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdateTransactionInput })
    input: UpdateTransactionInput,
  ) {
    return this.ledger.updateTransaction(t, id, input);
  }

  @Mutation(() => TransactionObject)
  createTransaction(
    @Tenant() t: TenantContext,
    @Args('input', { type: () => CreateTransactionInput })
    input: CreateTransactionInput,
  ) {
    return this.ledger.createTransaction(t, input);
  }

  /** Rows added by hand only; an imported one keeps its account, date, amount and description. */
  @Mutation(() => TransactionObject)
  updateManualTransaction(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdateManualTransactionInput })
    input: UpdateManualTransactionInput,
  ) {
    return this.ledger.updateManualTransaction(t, id, input);
  }

  /** Purchases a connected app reported. They are in no total and not in `transactions`. */
  @Query(() => [TransactionObject])
  drafts(@Tenant() t: TenantContext) {
    return this.ledger.drafts(t);
  }

  /**
   * For what no import will show, such as cash: the draft becomes an ordinary row added by hand.
   * `description` is used only when the draft has none.
   */
  @Mutation(() => TransactionObject)
  confirmDraft(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('description', { type: () => String, nullable: true })
    description?: string | null,
  ) {
    return this.ledger.confirmDraft(t, id, description);
  }

  /** Rows added by hand, and drafts; imported ones go with their import (`rollbackImport`). */
  @Mutation(() => Boolean)
  deleteTransaction(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.ledger.deleteTransaction(t, id);
  }

  /** Transactions that could be the other side of a transfer, nearest date first. */
  @Query(() => [TransactionObject])
  transferCandidates(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.ledger.transferCandidates(t, id);
  }

  @Mutation(() => TransactionObject)
  markTransfer(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
    @Args('counterpartAccountId', { type: () => ID, nullable: true })
    counterpartAccountId?: string | null,
    @Args('pairWithId', { type: () => ID, nullable: true })
    pairWithId?: string | null,
  ) {
    return this.ledger.markTransfer(t, id, {
      counterpartAccountId,
      pairWithId,
    });
  }

  /** Also turns the other side of a pair back into regular income or expense. */
  @Mutation(() => TransactionObject)
  unmarkTransfer(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return this.ledger.unmarkTransfer(t, id);
  }

  @Mutation(() => Int)
  bulkCategorize(
    @Tenant() t: TenantContext,
    @Args('ids', { type: () => [ID] }) ids: string[],
    @Args('categoryId', { type: () => ID, nullable: true })
    categoryId?: string | null,
  ) {
    return this.ledger.bulkCategorize(t, ids, categoryId ?? null);
  }
}
