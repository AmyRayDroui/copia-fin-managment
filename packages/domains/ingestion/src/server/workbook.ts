import ExcelJS from 'exceljs';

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
