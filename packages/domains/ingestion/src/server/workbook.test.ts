import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { xlsxBuffer, FAKE_ROWS } from './testing.js';
import {
  assertWorkbookBounded,
  loadWorkbook,
  MAX_XLSX_EXPANDED_BYTES,
  WorkbookTooLargeError,
} from './workbook.js';

const zipOf = async (files: Record<string, Buffer | string>) => {
  const zip = new JSZip();
  for (const [name, body] of Object.entries(files)) zip.file(name, body);
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
};
const limits = { maxBytes: 1024 * 1024, maxEntries: 5 };

describe('assertWorkbookBounded (zip bombs)', () => {
  it('accepts a real workbook and loadWorkbook still reads it', async () => {
    const data = await xlsxBuffer(FAKE_ROWS);
    await expect(assertWorkbookBounded(data)).resolves.toBeUndefined();
    const wb = await loadWorkbook(data, '.xlsx');
    expect(wb.sheets[0]!.rows.length).toBeGreaterThan(0);
  });

  it('rejects an entry that inflates past the limit although the file is tiny', async () => {
    const bomb = await zipOf({
      'xl/worksheets/sheet1.xml': Buffer.alloc(8 << 20),
    });
    expect(bomb.length).toBeLessThan(100 * 1024); // 8 MB of zeros, ~8 KB on the wire
    await expect(assertWorkbookBounded(bomb, limits)).rejects.toBeInstanceOf(
      WorkbookTooLargeError,
    );
  });

  it('counts all entries together, not each one alone', async () => {
    const half = Buffer.alloc(700 * 1024);
    const data = await zipOf({ a: half, b: half });
    await expect(assertWorkbookBounded(data, limits)).rejects.toBeInstanceOf(
      WorkbookTooLargeError,
    );
    await expect(
      assertWorkbookBounded(await zipOf({ a: half }), limits),
    ).resolves.toBeUndefined();
  });

  it('rejects too many entries', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => [`f${i}`, 'x']),
    );
    await expect(
      assertWorkbookBounded(await zipOf(files), limits),
    ).rejects.toBeInstanceOf(WorkbookTooLargeError);
  });

  it('does not trust the size the zip declares about itself', async () => {
    const bomb = await zipOf({ big: Buffer.alloc(8 << 20) });
    const central = bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    expect(central).toBeGreaterThan(0);
    bomb.writeUInt32LE(10, central + 24); // "uncompressed size: 10 bytes"
    // Stopped by the byte count, not by JSZip's after-the-fact "size mismatch" error.
    await expect(assertWorkbookBounded(bomb, limits)).rejects.toBeInstanceOf(
      WorkbookTooLargeError,
    );
  });

  it('applies the default limit through loadWorkbook', async () => {
    const bomb = await zipOf({
      'xl/worksheets/sheet1.xml': Buffer.alloc(MAX_XLSX_EXPANDED_BYTES + 1),
    });
    await expect(loadWorkbook(bomb, '.xlsx')).rejects.toBeInstanceOf(
      WorkbookTooLargeError,
    );
  }, 60_000);

  it('still fails on something that is not a zip', async () => {
    await expect(
      assertWorkbookBounded(Buffer.from('not a zip at all'), limits),
    ).rejects.toThrow();
  });
});
