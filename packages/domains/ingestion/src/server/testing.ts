// Test helpers (unit + integration). FAKE data only: no real statements anywhere.
import ExcelJS from 'exceljs';
import type { RowError } from '../shared/index.js';
import {
  ImportJobRepository,
  type ImportJobRecord,
  type ImportJobView,
} from './import-job.repository.js';

type Row = (string | number | Date | null)[];

/** Builds an .xlsx in memory. */
export async function xlsxBuffer(
  rows: Row[],
  sheet = 'Sheet1',
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** An English-header fixture with fake merchants, including two identical same-day purchases. */
export const FAKE_ROWS: Row[] = [
  ['Date', 'Description', 'Amount'],
  ['05/03/2026', 'Cafe Roma', '-12.50'],
  ['05/03/2026', 'Cafe Roma', '-12.50'],
  ['06/03/2026', 'שופרסל דיל', '(1,234.56)'],
  ['07/03/2026', 'Salary ACME', '10,000.00'],
];

export class MemoryJobs extends ImportJobRepository {
  jobs: ImportJobRecord[] = [];
  private n = 0;
  async create(
    householdId: string,
    data: { accountId: string; source: string | null; filePath: string },
  ) {
    const job: ImportJobRecord = {
      id: `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`,
      householdId,
      status: 'queued',
      total: 0,
      inserted: 0,
      duplicates: 0,
      failed: 0,
      errors: [],
      error: null,
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
      rolledBackAt: null,
      ...data,
    };
    this.jobs.push(job);
    return job;
  }
  async list(hh: string, take: number) {
    return this.jobs.filter((j) => j.householdId === hh).slice(0, take);
  }
  async get(hh: string, id: string): Promise<ImportJobView | null> {
    return this.jobs.find((j) => j.id === id && j.householdId === hh) ?? null;
  }
  async markRolledBack(hh: string, id: string) {
    const j = this.jobs.find((x) => x.id === id && x.householdId === hh);
    if (!j || j.rolledBackAt || !['completed', 'failed'].includes(j.status))
      return false;
    j.rolledBackAt = new Date();
    return true;
  }
  async findById(id: string) {
    return this.jobs.find((j) => j.id === id) ?? null;
  }
  private must(id: string) {
    return this.jobs.find((j) => j.id === id)!;
  }
  async markProcessing(id: string) {
    Object.assign(this.must(id), {
      status: 'processing',
      startedAt: new Date(),
    });
  }
  async start(id: string, total: number, failed: number) {
    Object.assign(this.must(id), { total, failed, inserted: 0, duplicates: 0 });
  }
  async addCounts(id: string, d: { inserted: number; duplicates: number }) {
    const j = this.must(id);
    j.inserted += d.inserted;
    j.duplicates += d.duplicates;
  }
  async complete(id: string, errors: RowError[]) {
    Object.assign(this.must(id), {
      status: 'completed',
      errors,
      finishedAt: new Date(),
    });
  }
  async fail(id: string, error: string) {
    const j = this.must(id);
    if (!['queued', 'processing'].includes(j.status)) return false;
    Object.assign(j, { status: 'failed', error, finishedAt: new Date() });
    return true;
  }
  async staleFiles(before: Date) {
    return this.jobs
      .filter((j) => j.finishedAt && j.finishedAt < before && j.filePath)
      .map((j) => ({ id: j.id, filePath: j.filePath! }));
  }
  async clearFile(id: string) {
    this.must(id).filePath = null;
  }
}
