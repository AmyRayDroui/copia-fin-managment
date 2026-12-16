import { MAX_UPLOAD_BYTES } from '@hl/ingestion';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { LiveUpdates } from '../../../components/live-updates';
import { createDemoBackend } from '../../../lib/demo/backend';
import { renderApp } from '../../../testing/render';
import { UploadError } from '../lib/upload';
import { ImportPage } from './import-page';

const user = () => userEvent.setup({ applyAccept: false });
const csv = (rows: string, name = 'fake.csv') =>
  new File([`Date,Description,Amount\n${rows}`], name, { type: 'text/csv' });

function setup(
  locale: 'en' | 'he' = 'en',
  backend = createDemoBackend({ stepMs: 5 }),
) {
  renderApp(
    <>
      <LiveUpdates />
      <ImportPage />
    </>,
    locale,
    { backend, signedIn: true },
  );
  return backend;
}
const fileInput = () => screen.getByTestId('import-file') as HTMLInputElement;
const upload = () => screen.getByRole('button', { name: 'Upload' });

describe('Import page', () => {
  it('lists accounts and formats, and starts disabled until a file is chosen', async () => {
    setup();
    await screen.findByRole('option', { name: 'Demo Checking' });
    expect(
      screen.getByRole('option', { name: 'Detect automatically' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'Max credit card' }),
    ).toBeInTheDocument();
    expect(upload()).toBeDisabled();
    expect(
      screen.getByText('.xlsx, .csv files, up to 10 MB'),
    ).toBeInTheDocument();
    // The account's own default format is preselected (the demo credit card imports Max).
    await user().selectOptions(
      screen.getByLabelText('Account'),
      'Demo Credit Card',
    );
    expect(screen.getByLabelText('Format')).toHaveValue('max');
  });

  it('rejects a wrong type and an oversized file before uploading, in the server wording', async () => {
    setup();
    await screen.findByRole('option', { name: 'Demo Checking' });
    await user().upload(fileInput(), new File(['x'], 'notes.pdf'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Only .xlsx and .csv files are supported, and the file contents must match its type.',
    );
    expect(upload()).toBeDisabled();
    await user().upload(
      fileInput(),
      new File([new ArrayBuffer(MAX_UPLOAD_BYTES + 1)], 'big.csv'),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The file is too large (10 MB at most).',
    );
  });

  it('uploads, shows live progress in the history, the error report, and rolls back after confirming', async () => {
    setup();
    await screen.findByRole('option', { name: 'Demo Checking' });
    const u = user();
    await u.upload(
      fileInput(),
      csv(
        '2099-01-01,Fake Import A,-5\n2099-01-02,Fake Import B,-6\nnot-a-date,Fake C,1\n',
      ),
    );
    expect(screen.getByTestId('import-selected')).toHaveTextContent('fake.csv');
    await u.click(upload());
    expect(
      await screen.findByText(/Uploaded\. Processing has started/),
    ).toBeInTheDocument();

    const job = await screen.findByTestId('import-job');
    await waitFor(
      () => expect(job).toHaveAttribute('data-status', 'completed'),
      { timeout: 2000 },
    );
    expect(job).toHaveTextContent('3 rows: 2 added, 0 already there, 1 failed');
    expect(job).toHaveTextContent('Demo Checking');

    await u.click(
      within(job).getByRole('button', { name: 'Show the failed row' }),
    );
    const report = within(job).getByTestId('error-report');
    expect(
      within(report).getByRole('row', {
        name: /4 The date is missing or not valid\./,
      }),
    ).toBeInTheDocument();

    await u.click(within(job).getByRole('button', { name: 'Roll back' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Roll back this import?',
    });
    expect(dialog).toHaveTextContent(
      'The 2 transactions added by this import will be removed.',
    );
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(job).toHaveAttribute('data-status', 'completed');

    await u.click(within(job).getByRole('button', { name: 'Roll back' }));
    await u.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Roll back',
      }),
    );
    await waitFor(() =>
      expect(
        within(screen.getByTestId('import-job')).getByText('Rolled back'),
      ).toBeInTheDocument(),
    );
    expect(
      within(screen.getByTestId('import-job')).queryByRole('button', {
        name: 'Roll back',
      }),
    ).toBeNull();
  });

  it('maps a server error code to a message', async () => {
    const backend = createDemoBackend();
    setup('en', {
      ...backend,
      upload: async () => {
        throw new UploadError('IMPORT_RATE_LIMITED');
      },
    });
    await screen.findByRole('option', { name: 'Demo Checking' });
    const u = user();
    await u.upload(fileInput(), csv('2099-01-01,Fake,-5\n'));
    await u.click(upload());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many uploads. Please try again in a minute.',
    );
  });

  it('falls back to a generic message for an unknown code', async () => {
    setup('en', {
      ...createDemoBackend(),
      upload: async () => {
        throw new UploadError('SOMETHING_NEW');
      },
    });
    await screen.findByRole('option', { name: 'Demo Checking' });
    const u = user();
    await u.upload(fileInput(), csv('2099-01-01,Fake,-5\n'));
    await u.click(upload());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong',
    );
  });

  it('accepts a dropped file', async () => {
    setup();
    await screen.findByRole('option', { name: 'Demo Checking' });
    const zone = screen.getByText('Drag a statement here, or').parentElement!;
    const file = csv('2099-01-01,Fake,-5\n', 'dropped.csv');
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.dragOver(zone);
    expect(zone).toHaveAttribute('data-over', 'true');
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(zone).toHaveAttribute('data-over', 'false');
    expect(screen.getByTestId('import-selected')).toHaveTextContent(
      'dropped.csv',
    );
  });

  it('renders in Hebrew, right-to-left', async () => {
    setup('he');
    expect(
      await screen.findByRole('heading', { name: 'ייבוא' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'העלאת דף חשבון' }),
    ).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(await screen.findByText('אין עדיין ייבואים.')).toBeInTheDocument();
  });

  it('sends a household with no accounts to add one', async () => {
    const backend = createDemoBackend();
    const resolve = backend.resolve;
    renderApp(<ImportPage />, 'en', {
      backend: {
        ...backend,
        resolve: (op, v, f) =>
          op === 'Accounts' ? { accounts: [] } : resolve(op, v, f),
      },
      signedIn: true,
    });
    expect(
      await screen.findByRole('link', { name: 'Add an account' }),
    ).toHaveAttribute('href', '/settings');
  });
});
