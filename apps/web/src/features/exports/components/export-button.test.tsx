import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportContext } from '../../../components/session';
import { renderApp } from '../../../testing/render';
import { EMPTY_FILTERS } from '../../ledger/lib/filters';
import { Ledger } from '../../ledger/components/ledger';
import { ExportError, saveFile } from '../lib/download';
import { ExportButton } from './export-button';

vi.mock('../lib/download', async (original) => ({
  ...(await original<typeof import('../lib/download')>()),
  saveFile: vi.fn(),
}));
const saved = vi.mocked(saveFile);
beforeEach(() => saved.mockClear());

describe('ExportButton', () => {
  it('on Transactions, saves exactly the rows the filters show', async () => {
    const { backend } = renderApp(
      <Ledger initial={{ ...EMPTY_FILTERS, text: 'cafe' }} />,
      'en',
      { signedIn: true },
    );
    const button = await screen.findByRole('button', {
      name: 'Download these as CSV',
    });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    const [file, name] = saved.mock.calls[0]!;
    expect(name).toMatch(/^copia-transactions-\d{4}-\d\d-\d\d\.csv$/);
    const lines = (await file.text()).trimEnd().split('\r\n');
    expect(lines[0]).toContain('Date,Account,Description');
    const shown = backend.resolve('Transactions', {
      first: 9999,
      filter: { text: 'cafe' },
    }) as { transactions: { edges: unknown[] } };
    expect(lines).toHaveLength(shown.transactions.edges.length + 1);
  });

  it('says what went wrong, and can be pressed again', async () => {
    renderApp(
      <ExportContext
        value={() => Promise.reject(new ExportError('EXPORT_FAILED'))}
      >
        <ExportButton kind="goals" label="Download CSV" />
      </ExportContext>,
      'en',
      { signedIn: true },
    );
    const button = screen.getByRole('button', { name: 'Download CSV' });
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The download did not finish. Try again.',
    );
    expect(button).toBeEnabled();
    expect(saved).not.toHaveBeenCalled();
  });
});
