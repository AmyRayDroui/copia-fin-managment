// Masked structure inspector for a real bank/card export. Prints shapes, never values.
// usage: node .claude/skills/add-import-source/scripts/inspect.mjs <file.xlsx> [--show-enums]
// --show-enums also prints the distinct values of small digit-free text columns (e.g. a transaction-type
// column). That can expose merchant names: use only after the user agrees.
// Digits -> 9, Latin -> a, Hebrew -> א. Header-like rows (3+ text cells, none with digits) print
// verbatim: they are generic labels. If a header label itself contains a digit it prints masked;
// then read that label from the row's neighbours or ask the user.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const ExcelJS = createRequire(
  resolve(root, 'packages/domains/ingestion/package.json'),
)('exceljs');

const SHOW_ENUMS = process.argv.includes('--show-enums');
const file = process.argv.find((a, i) => i >= 2 && !a.startsWith('--'));
if (!file) {
  console.error('usage: inspect.mjs <file.xlsx>');
  process.exit(1);
}
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);

const mask = (s) =>
  String(s)
    .replace(/[0-9]/g, '9')
    .replace(/[A-Za-z]/g, 'a')
    .replace(/[֐-׿]/g, 'א');
const plain = (v) =>
  v && typeof v === 'object' && 'richText' in v
    ? v.richText.map((r) => r.text).join('')
    : v;
const kind = (v) =>
  v == null || v === ''
    ? 'empty'
    : v instanceof Date
      ? 'Date'
      : typeof v === 'object'
        ? 'object'
        : typeof v;

for (const [i, ws] of wb.worksheets.entries()) {
  console.log(
    `\n=== SHEET ${i + 1}: ${JSON.stringify(mask(ws.name))} rows=${ws.rowCount} cols=${ws.columnCount} state=${ws.state}`,
  );
  let header = 0;
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const vals = row.values.slice(1).map(plain);
    const filled = vals.filter((v) => kind(v) !== 'empty');
    const isHeader =
      filled.length >= 3 &&
      filled.every((v) => typeof v === 'string' && !/\d/.test(v));
    if (isHeader && !header) header = n;
    const cells = vals.map((v) =>
      isHeader
        ? JSON.stringify(v)
        : kind(v) === 'empty'
          ? ''
          : `${kind(v)}:${mask(typeof v === 'object' && !(v instanceof Date) ? '' : v instanceof Date ? v.toISOString() : v)}`,
    );
    console.log(`r${n}${isHeader ? ' [HEADER]' : ''}: ${cells.join(' | ')}`);
  });
  if (!header) continue;
  // per-column shape of the rows below the header (types, enum-like text, date format hints)
  const hv = ws.getRow(header).values.slice(1).map(plain);
  const data = [];
  for (let r = header + 1; r <= ws.rowCount; r++) {
    const v = ws.getRow(r).values.slice(1).map(plain);
    if (v.every((x) => kind(x) === 'empty')) break;
    data.push(v);
  }
  console.log(
    `-- ${data.length} data rows below the header (to the first blank row)`,
  );
  hv.forEach((h, c) => {
    const col = data.map((d) => d[c]);
    const types = {};
    for (const x of col) types[kind(x)] = (types[kind(x)] ?? 0) + 1;
    const strs = [...new Set(col.filter((x) => typeof x === 'string' && x))];
    const enumLike =
      SHOW_ENUMS &&
      strs.length > 0 &&
      strs.length <= 8 &&
      strs.every((s) => !/\d/.test(s));
    const shapes = [...new Set(strs.map(mask))].slice(0, 3);
    console.log(
      `   ${JSON.stringify(h)}: ${JSON.stringify(types)}${enumLike ? ` enum=${JSON.stringify(strs)}` : ` distinct=${strs.length} text-shapes=${JSON.stringify(shapes)}`}`,
    );
  });
}
