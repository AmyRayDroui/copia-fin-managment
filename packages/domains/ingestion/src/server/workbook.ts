import { type Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

export type Cell = string | number | boolean | Date | null;
export interface Sheet {
  name: string;
  /** Raw cell values, row by row (0-based; a sheet row number is index + 1). */
  rows: Cell[][];
}
/** What parsers see: independent of exceljs, so a parser is a pure function of cell values. */
export interface Workbook {
  sheets: Sheet[];
}

const BIDI = /[‎‏‪-‮]/g;

function cellValue(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (
    typeof v === 'string' ||
    typeof v === 'number' ||
    typeof v === 'boolean' ||
    v instanceof Date
  )
    return v;
  const o = v as {
    richText?: { text: string }[];
    result?: unknown;
    text?: unknown;
  };
  if (o.richText) return o.richText.map((r) => r.text).join('');
  if ('result' in o) return cellValue(o.result);
  if (typeof o.text === 'string') return o.text;
  return null;
}

/** Minimal RFC 4180 reader: quoted fields, doubled quotes, CRLF; delimiter `,` `;` or tab by the first line. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].reduce((best, d) =>
    first.split(d).length > first.split(best).length ? d : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** UTF-8, else windows-1255 (legacy Hebrew exports). */
function decode(data: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1255').decode(data);
  }
}

/** A 10 MB upload inflates to ~50-100 MB at most for a real statement; this is 10x the upload cap. */
export const MAX_XLSX_EXPANDED_BYTES = 100 * 1024 * 1024;
export const MAX_XLSX_ENTRIES = 1000;

/** Thrown when an .xlsx expands past the limits (a zip bomb, or simply not a bank statement). */
export class WorkbookTooLargeError extends Error {
  constructor() {
    super('IMPORT_FILE_TOO_LARGE');
  }
}

/**
 * An .xlsx is a zip, and exceljs inflates all of it into memory, so a few MB can become gigabytes.
 * This inflates every entry once, throw-away, and stops at the first byte over the limit. It reads
 * the file with the same parser exceljs uses and counts real output: the sizes a zip declares
 * about itself are attacker input (a lying header only fails after a full inflate).
 */
export async function assertWorkbookBounded(
  data: Buffer,
  limits: { maxBytes: number; maxEntries: number } = {
    maxBytes: MAX_XLSX_EXPANDED_BYTES,
    maxEntries: MAX_XLSX_ENTRIES,
  },
): Promise<void> {
  const zip = await JSZip.loadAsync(data); // reads the directory; inflates nothing yet
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  if (entries.length > limits.maxEntries) throw new WorkbookTooLargeError();
  let total = 0;
  for (const entry of entries) {
    await new Promise<void>((resolve, reject) => {
      const stream = entry.nodeStream('nodebuffer') as Readable;
      stream
        .on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > limits.maxBytes) {
            stream.destroy(); // JSZip pauses the inflater once nothing reads: the rest is never produced
            reject(new WorkbookTooLargeError());
          }
        })
        .on('error', reject)
        .on('end', resolve);
    });
  }
}

export async function loadWorkbook(
  data: Buffer,
  extension: string,
): Promise<Workbook> {
  if (extension === '.csv') {
    const rows = parseCsv(decode(data)).map((r) =>
      r.map((v): Cell => (v === '' ? null : v.replace(BIDI, ''))),
    );
    return { sheets: [{ name: 'csv', rows }] };
  }
  await assertWorkbookBounded(data);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  return {
    sheets: wb.worksheets.map((ws) => {
      const rows: Cell[][] = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => {
        while (rows.length < n - 1) rows.push([]);
        rows.push(Array.from((row.values as unknown[]).slice(1), cellValue));
      });
      return { name: ws.name, rows };
    }),
  };
}
