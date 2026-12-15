import { RealtimeService } from '@hl/realtime/server';
import { Tenant, TenantGuard, type TenantContext } from '@hl/tenancy/server';
import { Inject, UseGuards } from '@nestjs/common';
import {
  Field,
  ID,
  Int,
  ObjectType,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import {
  IMPORT_COMPLETED,
  IMPORT_FAILED,
  IMPORT_PROGRESS,
  IMPORT_STARTED,
} from '../shared/index.js';

@ObjectType('ImportProgress')
export class ImportProgressObject {
  @Field(() => ID) importJobId!: string;
  /** started | progress | completed | failed */
  @Field(() => String) event!: string;
  @Field(() => Int, { nullable: true }) total!: number | null;
  @Field(() => Int, { nullable: true }) inserted!: number | null;
  @Field(() => Int, { nullable: true }) duplicates!: number | null;
  @Field(() => Int, { nullable: true }) failed!: number | null;
  /** Error code when event = failed. */
  @Field(() => String, { nullable: true }) error!: string | null;
}

interface ImportEvent {
  importJobId: string;
  event: string;
  total?: number;
  inserted?: number;
  duplicates?: number;
  failed?: number;
  error?: string;
}

/** `ingestion.import.<x>` -> `<x>` */
const PREFIX = 'ingestion.import.';

export const toImportProgress = (e: ImportEvent): ImportProgressObject => ({
  importJobId: e.importJobId,
  event: e.event.startsWith(PREFIX) ? e.event.slice(PREFIX.length) : e.event,
  total: e.total ?? null,
  inserted: e.inserted ?? null,
  duplicates: e.duplicates ?? null,
  failed: e.failed ?? null,
  error: e.error ?? null,
});

/** API-only (the worker has no GraphQL surface). Tenant comes from the WS connection context. */
@Resolver()
@UseGuards(TenantGuard)
export class ImportsSubscriptionsResolver {
  constructor(
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}

  @Subscription(() => ImportProgressObject, { resolve: toImportProgress })
  importProgress(@Tenant() t: TenantContext) {
    return this.realtime.subscribe(t, [
      IMPORT_STARTED,
      IMPORT_PROGRESS,
      IMPORT_COMPLETED,
      IMPORT_FAILED,
    ]);
  }
}
