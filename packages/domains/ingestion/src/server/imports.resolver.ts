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
import type { ImportJobView } from './import-job.repository.js';
import { ImportsService } from './imports.service.js';

@ObjectType('ImportRowError')
export class ImportRowErrorObject {
  /** 1-based row in the uploaded file. */
  @Field(() => Int) row!: number;
  /** i18n code (`ingestion.rowErrors.*`). */
  @Field(() => String) code!: string;
}

@ObjectType('ImportJob')
export class ImportJobObject {
  @Field(() => ID) id!: string;
  @Field(() => ID) accountId!: string;
  @Field(() => String, { nullable: true }) source!: string | null;
  /** queued | processing | completed | failed */
  @Field(() => String) status!: string;
  @Field(() => Int) total!: number;
  @Field(() => Int) inserted!: number;
  @Field(() => Int) duplicates!: number;
  @Field(() => Int) failed!: number;
  @Field(() => [ImportRowErrorObject]) errors!: ImportRowErrorObject[];
  /** Error code when status = failed. */
  @Field(() => String, { nullable: true }) error!: string | null;
  @Field(() => String) createdAt!: string;
  @Field(() => String, { nullable: true }) startedAt!: string | null;
  @Field(() => String, { nullable: true }) finishedAt!: string | null;
  @Field(() => Boolean) rolledBack!: boolean;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;
export const toObject = (j: ImportJobView): ImportJobObject => ({
  id: j.id,
  accountId: j.accountId,
  source: j.source,
  status: j.status,
  total: j.total,
  inserted: j.inserted,
  duplicates: j.duplicates,
  failed: j.failed,
  errors: j.errors,
  error: j.error,
  createdAt: j.createdAt.toISOString(),
  startedAt: iso(j.startedAt),
  finishedAt: iso(j.finishedAt),
  rolledBack: j.rolledBackAt !== null,
});

// Tenant from the context only; ids are matched inside it.
@Resolver()
@UseGuards(TenantGuard)
export class ImportsResolver {
  constructor(
    @Inject(ImportsService) private readonly imports: ImportsService,
  ) {}

  @Query(() => [ImportJobObject])
  async importJobs(@Tenant() t: TenantContext) {
    return (await this.imports.list(t)).map(toObject);
  }

  @Query(() => ImportJobObject)
  async importJob(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return toObject(await this.imports.get(t, id));
  }

  /** Removes the transactions this import inserted. */
  @Mutation(() => ImportJobObject)
  async rollbackImport(
    @Tenant() t: TenantContext,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return toObject(await this.imports.rollback(t, id));
  }
}
