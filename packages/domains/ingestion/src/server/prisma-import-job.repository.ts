import { clientFor, inTransaction } from '@hl/db';
import type { Prisma, PrismaClient } from '@hl/db';
import type { OnModuleDestroy } from '@nestjs/common';
import type { ImportStatus, RowError } from '../shared/index.js';
import {
  ImportJobRepository,
  type ImportJobRecord,
  type ImportJobView,
} from './import-job.repository.js';

type Row = Prisma.ImportJobGetPayload<object>;
const toRecord = (r: Row): ImportJobRecord => ({
  id: r.id,
  householdId: r.householdId,
  accountId: r.accountId,
  source: r.source,
  filePath: r.filePath,
  status: r.status as ImportStatus,
  total: r.total,
  inserted: r.inserted,
  duplicates: r.duplicates,
  failed: r.failed,
  errors: (r.errorReport as RowError[] | null) ?? [],
  error: r.error,
  createdAt: r.createdAt,
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  rolledBackAt: r.rolledBackAt,
});
const toView = (r: ImportJobRecord): ImportJobView => {
  const view: Partial<ImportJobRecord> = { ...r };
  delete view.householdId;
  delete view.filePath;
  return view as ImportJobView;
};

// Covered by ingestion.int.test.ts (real Postgres), not by the unit run.
export class PrismaImportJobRepository
  extends ImportJobRepository
  implements OnModuleDestroy
{
  constructor(private readonly db: PrismaClient) {
    super();
  }

  onModuleDestroy() {
    return this.db.$disconnect();
  }

  async create(
    householdId: string,
    data: { accountId: string; source: string | null; filePath: string },
  ) {
    return toView(
      toRecord(
        await this.db.importJob.create({ data: { ...data, householdId } }),
      ),
    );
  }

  async list(householdId: string, take: number) {
    const rows = await this.db.importJob.findMany({
      where: { householdId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
    return rows.map((r) => toView(toRecord(r)));
  }

  async get(householdId: string, id: string) {
    const row = await this.db.importJob.findFirst({
      where: { id, householdId },
    });
    return row && toView(toRecord(row));
  }

  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return inTransaction(this.db, fn);
  }

  async setCounts(id: string, c: { inserted: number; duplicates: number }) {
    await this.db.importJob.update({ where: { id }, data: c });
  }

  async markRolledBack(householdId: string, id: string) {
    const { count } = await clientFor(this.db).importJob.updateMany({
      where: {
        id,
        householdId,
        status: { in: ['completed', 'failed'] },
        rolledBackAt: null,
      },
      data: { rolledBackAt: new Date() },
    });
    return count > 0;
  }

  async findById(id: string) {
    const row = await this.db.importJob.findUnique({ where: { id } });
    return row && toRecord(row);
  }

  async markProcessing(id: string) {
    await this.db.importJob.update({
      where: { id },
      data: { status: 'processing', startedAt: new Date() },
    });
  }

  async start(id: string, total: number, failed: number) {
    await this.db.importJob.update({
      where: { id },
      data: { total, failed, inserted: 0, duplicates: 0 },
    });
  }

  async addCounts(id: string, d: { inserted: number; duplicates: number }) {
    await this.db.importJob.update({
      where: { id },
      data: {
        inserted: { increment: d.inserted },
        duplicates: { increment: d.duplicates },
      },
    });
  }

  async complete(id: string, errors: RowError[]) {
    await this.db.importJob.update({
      where: { id },
      data: {
        status: 'completed',
        finishedAt: new Date(),
        errorReport: errors as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async fail(id: string, error: string) {
    const { count } = await this.db.importJob.updateMany({
      where: { id, status: { in: ['queued', 'processing'] } },
      data: { status: 'failed', error, finishedAt: new Date() },
    });
    return count > 0;
  }

  async staleFiles(before: Date) {
    const rows = await this.db.importJob.findMany({
      where: {
        status: { in: ['completed', 'failed'] },
        finishedAt: { lt: before },
        filePath: { not: null },
      },
      select: { id: true, filePath: true },
    });
    return rows.map((r) => ({ id: r.id, filePath: r.filePath! }));
  }

  async knownFiles(names: string[]) {
    const rows = await this.db.importJob.findMany({
      where: { filePath: { in: names } },
      select: { filePath: true },
    });
    return rows.map((r) => r.filePath!);
  }

  async clearFile(id: string) {
    await this.db.importJob.update({ where: { id }, data: { filePath: null } });
  }
}
