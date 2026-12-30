import { createDemoBackend } from '@hl/demo';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../../testing/render';
import { Bills } from './bills';
import { NextBills } from './next-bills';

const region = async (name: string) =>
  within(await screen.findByRole('region', { name }));
const dialog = async () => within(await screen.findByRole('dialog'));
const click = (el: HTMLElement) => userEvent.click(el);

async function ready(backend = createDemoBackend({ stepMs: 5 })) {
  const utils = renderApp(<Bills />, 'en', { signedIn: true, backend });
  await screen.findByRole('region', { name: 'Coming up' });
  return utils;
}

describe('Bills', () => {
  it('shows what is overdue, coming and paid', async () => {
    await ready();
    const overdue = await region('Overdue');
    expect(overdue.getByText('Water')).toBeInTheDocument();
    expect(overdue.getByText(/4 days late/)).toBeInTheDocument();
    const next = await region('Coming up');
    expect(next.getByText(/In 12 days/)).toBeInTheDocument();
    expect(next.getAllByText('about ₪730.00').length).toBeGreaterThan(0);
    const settled = await region('Paid and skipped');
    expect(settled.getAllByText('Paid').length).toBeGreaterThan(1);
  });

  it('pays by hand with a transaction, and undoes it', async () => {
    await ready();
    await click(
      (await region('Overdue')).getByRole('button', {
        name: /^Mark as paid: Water/,
      }),
    );
    const d = await dialog();
    const options = await d.findAllByRole('listitem');
    await click(within(options[0]!).getByRole('button'));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Overdue' })).toBeNull(),
    );
    await click(
      (await region('Paid and skipped')).getByRole('button', {
        name: /^Undo: Water/,
      }),
    );
    expect((await region('Overdue')).getByText('Water')).toBeInTheDocument();
  });

  it('marks as paid another way, and skips', async () => {
    await ready();
    await click(
      (await region('Overdue')).getByRole('button', {
        name: /^Mark as paid: Water/,
      }),
    );
    await click(
      (await dialog()).getByRole('button', { name: 'Paid another way' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await click(
      (await region('Coming up')).getByRole('button', {
        name: /^Skip: Car insurance/,
      }),
    );
    expect(
      await (await region('Paid and skipped')).findByText('Skipped'),
    ).toBeInTheDocument();
  });

  it('adds a suggested bill with its details filled in; "No" forgets it', async () => {
    const { unmount } = await ready();
    const card = await region('Are these bills?');
    expect(
      card.getByText(/Phone Demo.*₪120\.00 · Every month · seen \d+ times/),
    ).toBeInTheDocument();
    await click(card.getByRole('button', { name: 'Add as a bill' }));
    const d = await dialog();
    expect(d.getByLabelText('Name')).toHaveValue('Phone Demo');
    expect(d.getByLabelText('Amount')).toHaveValue('120');
    await click(d.getByRole('button', { name: 'Save' }));
    const gone = () =>
      waitFor(() =>
        expect(
          screen.queryByRole('region', { name: 'Are these bills?' }),
        ).toBeNull(),
      );
    await gone();
    expect(
      (await region('All bills')).getByText('Phone Demo'),
    ).toBeInTheDocument();
    unmount();

    await ready();
    await click(
      (await region('Are these bills?')).getByRole('button', { name: 'No' }),
    );
    await gone();
  });

  it('refuses a form that is not complete, then adds, edits and deletes', async () => {
    await ready();
    await click(screen.getByRole('button', { name: 'Add bill' }));
    let d = await dialog();
    await userEvent.type(d.getByLabelText('Name'), 'Gym');
    await userEvent.type(d.getByLabelText('Amount'), 'abc');
    await click(d.getByRole('button', { name: 'Save' }));
    expect(d.getByRole('alert')).toHaveTextContent(
      'The bill details are not valid.',
    );
    await userEvent.clear(d.getByLabelText('Amount'));
    await userEvent.type(d.getByLabelText('Amount'), '99,90');
    await click(d.getByLabelText('The amount changes'));
    await userEvent.selectOptions(d.getByLabelText('How often'), 'Every year');
    const due = d.getByLabelText('First due date');
    await userEvent.clear(due);
    await userEvent.type(due, '2027-04-30');
    await click(d.getByLabelText('Always on the last day of the month'));
    await userEvent.type(d.getByLabelText('Ends on (optional)'), '2030-01-01');
    await userEvent.selectOptions(d.getByLabelText('Account'), 'Demo Checking');
    await userEvent.selectOptions(d.getByLabelText('Category'), 'Health');
    await userEvent.type(
      d.getByLabelText('Text in the bank description (optional)'),
      'gym',
    );
    await click(d.getByRole('button', { name: 'Save' }));
    const all = await region('All bills');
    expect(await all.findByText('Gym')).toBeInTheDocument();
    expect(all.getByText('Every year · about ₪99.90')).toBeInTheDocument();

    await click(all.getByRole('button', { name: 'Edit Gym' }));
    d = await dialog();
    expect(
      d.getByLabelText('Always on the last day of the month'),
    ).toBeChecked();
    await userEvent.clear(d.getByLabelText('Name'));
    await userEvent.type(d.getByLabelText('Name'), 'Pool');
    await click(d.getByRole('button', { name: 'Save' }));
    expect(await all.findByText('Pool')).toBeInTheDocument();

    await click(all.getByRole('button', { name: 'Delete Pool' }));
    await click((await dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(all.queryByText('Pool')).toBeNull());
  });

  it('says so when a write fails, and when loading does', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    const real = backend.resolve;
    let broken = ['SkipBill', 'MatchBill', 'DeleteBill', 'CreateBill'];
    backend.resolve = (op, v) => {
      if (op && broken.includes(op))
        throw Object.assign(new Error(), { code: 'BILL_NOT_FOUND' });
      return real(op, v);
    };
    const { unmount } = await ready(backend);
    const message = 'This bill does not exist.';
    const overdue = await region('Overdue');
    await click(overdue.getByRole('button', { name: /^Skip: Water/ }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    await click(overdue.getByRole('button', { name: /^Mark as paid: Water/ }));
    let d = await dialog();
    await click(d.getByRole('button', { name: 'Paid another way' }));
    expect(await d.findByRole('alert')).toHaveTextContent(message);
    await click(d.getByRole('button', { name: 'Cancel' }));
    await click(
      (await region('All bills')).getByRole('button', { name: 'Delete Rent' }),
    );
    d = await dialog();
    await click(d.getByRole('button', { name: 'Delete' }));
    expect(await d.findByRole('alert')).toHaveTextContent(message);
    unmount();

    broken = ['Bills'];
    renderApp(<Bills />, 'en', { signedIn: true, backend });
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    broken = [];
    await click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('region', { name: 'Coming up' }),
    ).toBeInTheDocument();
  });

  it('invites to add the first one', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    const real = backend.resolve;
    backend.resolve = (op, v) =>
      op === 'Bills'
        ? { bills: [] }
        : op === 'BillOccurrences'
          ? { billOccurrences: [] }
          : real(op, v);
    renderApp(<Bills />, 'en', { signedIn: true, backend });
    expect(await screen.findByText(/^No bills yet\./)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Coming up' })).toBeNull();
  });
});

describe('NextBills', () => {
  it('puts overdue bills first, then the next 30 days, and links to all', async () => {
    renderApp(<NextBills />, 'he', { signedIn: true });
    const card = await region('התשלומים הבאים');
    const rows = card.getAllByRole('listitem');
    expect(within(rows[0]!).getByText('Water')).toBeInTheDocument();
    expect(within(rows[0]!).getByText(/באיחור של 4 ימים/)).toBeInTheDocument();
    expect(rows.length).toBeLessThanOrEqual(4);
    expect(card.getByRole('link', { name: 'לכל התשלומים' })).toHaveAttribute(
      'href',
      '/bills',
    );
  });

  it('is not there without bills', async () => {
    const backend = createDemoBackend({ stepMs: 5 });
    const resolve = vi.fn(() => ({ billOccurrences: [] }));
    backend.resolve = resolve;
    const { container } = renderApp(<NextBills />, 'en', {
      signedIn: true,
      backend,
    });
    await waitFor(() => expect(resolve).toHaveBeenCalled());
    expect(container.querySelector('section')).toBeNull();
  });
});
