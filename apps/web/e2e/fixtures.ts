/**
 * FAKE statement for the import tests (SPEC §13: no real data, nothing committed as a file).
 * Generic format (`Date,Description,Amount`), dated this month so it shows on the dashboard;
 * three good rows and one bad one (file row 5), so the error report has something to show.
 */
export const FAKE_ROWS = {
  inserted: 3,
  failed: 1,
  badRow: 5,
  expense: 23.5 + 88,
  descriptions: ['Fake Cafe Alpha', 'Fake Market Beta', 'Fake Refund Gamma'],
};

export function fakeStatement(now = new Date()) {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const csv = [
    'Date,Description,Amount',
    `${month}-02,Fake Cafe Alpha,-23.50`,
    `${month}-03,Fake Market Beta,-88.00`,
    `${month}-04,Fake Refund Gamma,15.25`,
    'not-a-date,Fake Broken Row,-1',
    '',
  ].join('\n');
  return {
    name: 'fake-statement.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  };
}
