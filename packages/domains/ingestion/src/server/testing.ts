// Test helpers (unit + integration). FAKE data only: no real statements anywhere.
import ExcelJS from 'exceljs';
import type { RowError } from '../shared/index.js';
import {
  ImportJobRepository,
  type ImportJobRecord,
  type ImportJobView,
} from './import-job.repository.js';

type Row = (string | number | Date | null)[];

/** Builds an .xlsx in memory, one worksheet per entry. */
export async function xlsxSheetsBuffer(
  sheets: { name: string; rows: Row[] }[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const { name, rows } of sheets) {
    const ws = wb.addWorksheet(name);
    rows.forEach((r) => ws.addRow(r));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Builds a single-sheet .xlsx in memory. */
export const xlsxBuffer = (rows: Row[], sheet = 'Sheet1'): Promise<Buffer> =>
  xlsxSheetsBuffer([{ name: sheet, rows }]);

/** An English-header fixture with fake merchants, including two identical same-day purchases. */
export const FAKE_ROWS: Row[] = [
  ['Date', 'Description', 'Amount'],
  ['05/03/2026', 'Cafe Roma', '-12.50'],
  ['05/03/2026', 'Cafe Roma', '-12.50'],
  ['06/03/2026', 'שופרסל דיל', '(1,234.56)'],
  ['07/03/2026', 'Salary ACME', '10,000.00'],
];

export const MAX_DOMESTIC_SHEET = 'עסקאות במועד החיוב';
export const MAX_FOREIGN_SHEET = 'עסקאות חו"ל ומט"ח';
export const MAX_HEADER = [
  'תאריך עסקה',
  'שם בית העסק',
  'קטגוריה',
  '4 ספרות אחרונות של כרטיס האשראי',
  'סוג עסקה',
  'סכום חיוב',
  'מטבע חיוב',
  'סכום עסקה מקורי',
  'מטבע עסקה מקורי',
  'תאריך חיוב',
  'הערות',
  'תיוגים',
  'מועדון הנחות',
  'מפתח דיסקונט',
  'אופן ביצוע ההעסקה',
  'שער המרה ממטבע מקור/התחשבנות לש"ח',
];

/** One row of a Max export: dates as `dd-mm-yyyy` text, amounts as numbers, like the real file. */
export interface MaxFakeTxn {
  date: string;
  merchant: string;
  type?: string;
  charge: number;
  original?: number;
  originalCurrency?: string;
  chargeDate: string;
  notes?: string | null;
  rate?: string | null;
}

/** A Max table as worksheet rows: title block, header (row 4), rows, a blank row, then the total. */
export function maxTable(txns: MaxFakeTxn[]): Row[] {
  const total = txns.reduce((sum, t) => sum + Math.round(t.charge * 100), 0);
  return [
    ['דנה דוגמה-0000*****', null, ''],
    ['0000-בינלאומי', null, ''],
    ['01/2026', null, ''],
    MAX_HEADER,
    ...txns.map((t): Row => [
      t.date,
      t.merchant,
      'קטגוריה לדוגמה',
      '0000',
      t.type ?? 'רגילה',
      t.charge,
      '₪',
      t.original ?? t.charge,
      t.originalCurrency ?? '₪',
      t.chargeDate,
      t.notes ?? '',
      '',
      '',
      '',
      'אינטרנט',
      t.rate ?? '',
    ]),
    [],
    ['סך הכל'],
    [`${(total / 100).toFixed(2)}₪`],
  ];
}

/** FAKE statement in the Max layout, charged on 02-02-2026: domestic table (regular, repeated, standing order, two instalment plans, a refund). */
export const MAX_FAKE_DOMESTIC: MaxFakeTxn[] = [
  {
    date: '03-01-2026',
    merchant: 'קפה דוגמה',
    charge: 12.5,
    chargeDate: '02-02-2026',
  },
  {
    date: '03-01-2026',
    merchant: 'קפה דוגמה',
    charge: 12.5,
    chargeDate: '02-02-2026',
  },
  {
    date: '20-01-2026',
    merchant: 'סופר לדוגמה',
    charge: 80,
    notes: 'הוראת קבע',
    chargeDate: '02-02-2026',
  },
  {
    date: '15-11-2025',
    merchant: 'ריהוט דמה',
    type: 'תשלומים',
    charge: 83.33,
    original: 1000,
    notes: 'תשלום 3 מתוך 12',
    chargeDate: '02-02-2026',
  },
  {
    date: '10-10-2024',
    merchant: 'מחשבים דמה',
    type: 'קרדיט',
    charge: 150,
    original: 2700,
    notes: 'תשלום 15 מתוך 18',
    chargeDate: '02-02-2026',
  },
  {
    date: '30-01-2026',
    merchant: 'החזר דמה',
    charge: -25,
    original: 25,
    notes: 'החזר מדמי כרטיס',
    chargeDate: '02-02-2026',
  },
];

/** The foreign / FX table: a USD purchase already converted to ₪ (padded merchant name, rate as text), and a ₪ one. */
export const MAX_FAKE_FOREIGN: MaxFakeTxn[] = [
  {
    date: '05-01-2026',
    merchant: '  Demo Stream            Inc   ',
    charge: 345.6,
    original: 99.99,
    originalCurrency: '$',
    rate: ' 3.4561',
    chargeDate: '02-02-2026',
  },
  {
    date: '06-01-2026',
    merchant: 'Shop Demo',
    charge: 20,
    notes: 'חיוב עסקת חו"ל בש"ח ',
    chargeDate: '10-02-2026',
  },
];

/** A two-worksheet Max export, as downloaded. */
export const maxBuffer = (
  domestic: MaxFakeTxn[] = MAX_FAKE_DOMESTIC,
  foreign: MaxFakeTxn[] = MAX_FAKE_FOREIGN,
): Promise<Buffer> =>
  xlsxSheetsBuffer([
    { name: MAX_DOMESTIC_SHEET, rows: maxTable(domestic) },
    { name: MAX_FOREIGN_SHEET, rows: maxTable(foreign) },
  ]);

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
