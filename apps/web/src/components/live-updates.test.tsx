import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ImportPage } from '../features/ingestion/components/import-page';
import { Ledger } from '../features/ledger/components/ledger';
import { createDemoBackend } from '../lib/demo/backend';
import { renderApp } from '../testing/render';
import { LiveUpdates } from './live-updates';

const csv = (rows: string) =>
  new File([`Date,Description,Amount\n${rows}`], 'fake.csv', {
    type: 'text/csv',
  });

describe('LiveUpdates', () => {
  it('refetches the open ledger when transactions change, and toasts the finished import', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    renderApp(
      <>
        <LiveUpdates />
        <Ledger />
      </>,
      'en',
      { backend, signedIn: true },
    );
    await waitFor(() =>
      expect(screen.getAllByRole('row').length).toBeGreaterThan(5),
    );
    expect(screen.queryByText('Fake Live Row')).toBeNull();

    await backend.upload({
      file: csv('2099-01-01,Fake Live Row,-5\n'),
      accountId: 'demo-acc-checking',
    });
    expect(await screen.findByText('Fake Live Row')).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Import finished: 1 added, 0 already there, 0 failed.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the import finished toast in Hebrew, and a failure as an alert', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    renderApp(<LiveUpdates />, 'he', { backend, signedIn: true });
    await backend.upload({
      file: csv('2099-01-01,Fake,-5\n'),
      accountId: 'demo-acc-card',
    });
    expect(
      await screen.findByText(/הייבוא הסתיים: 1 נוספו/),
    ).toBeInTheDocument();

    backend.emit('ImportProgress', {
      __typename: 'ImportProgress',
      importJobId: 'x',
      event: 'failed',
      total: null,
      inserted: null,
      duplicates: null,
      failed: null,
      error: 'IMPORT_PROCESSING_FAILED',
    });
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/הייבוא נכשל/)).toBeInTheDocument();
  });

  it('does not subscribe while signed out', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    renderApp(<LiveUpdates />, 'en', { backend, signedIn: false });
    await backend.upload({
      file: csv('2099-01-01,Fake,-5\n'),
      accountId: 'demo-acc-card',
    });
    await new Promise((r) => setTimeout(r, 60));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('moves a running import on the import page to completed', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    renderApp(
      <>
        <LiveUpdates />
        <ImportPage />
      </>,
      'en',
      { backend, signedIn: true },
    );
    await screen.findByText('No imports yet.');
    await backend.upload({
      file: csv('2099-01-01,Fake,-5\nbad,Fake,1\n'),
      accountId: 'demo-acc-card',
    });
    const job = await screen.findByTestId('import-job', {}, { timeout: 2000 });
    await waitFor(
      () => expect(job).toHaveAttribute('data-status', 'completed'),
      { timeout: 2000 },
    );
    expect(job).toHaveTextContent('2 rows: 1 added, 0 already there, 1 failed');
  });
});
