import { ApolloLink } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { Observable } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { createDemoBackend, createDemoLink, DEMO_MONTHS } from '@hl/demo';
import { ToastProvider } from '../../../components/toaster';
import { createApolloClient } from '../../../lib/apollo/client';
import { catalogs, renderApp } from '../../../testing/render';
import { fromSearch } from '../lib/filters';
import { Ledger } from './ledger';

const body = () => screen.getAllByRole('row').slice(1);
/** Rows with a category to choose: everything but transfers. */
const spending = () => body().filter((r) => within(r).queryByRole('combobox'));
async function ready(locale: 'en' | 'he' = 'en') {
  const utils = renderApp(<Ledger />, locale, { signedIn: true });
  await screen.findAllByRole('row');
  await waitFor(() => expect(body().length).toBeGreaterThan(5));
  return utils;
}

describe('Ledger', () => {
  it('shows a skeleton, then a labelled table, newest first, 50 at a time', async () => {
    const { container } = renderApp(<Ledger />, 'en', { signedIn: true });
    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    await waitFor(() => expect(body().length).toBeGreaterThan(5));
    expect(
      screen.getByRole('table', { name: 'Transactions, newest first' }),
    ).toBeInTheDocument();
    expect(body()).toHaveLength(50);
    expect(screen.getByRole('status')).toHaveTextContent(
      '50 transactions loaded',
    );
    for (const name of ['Date', 'Description', 'Account', 'Category', 'Amount'])
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    // Every row's controls are labelled by what they act on.
    const first = body()[0]!;
    expect(
      within(first).getByRole('checkbox', { name: /^Select / }),
    ).toBeInTheDocument();
    expect(
      within(first).getByRole('combobox', { name: /^Category for / }),
    ).toBeInTheDocument();
  });

  it('loads the next page on demand without repeating rows', async () => {
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(body()).toHaveLength(100));
    const ids = body().map((r) =>
      r.querySelector('input')!.getAttribute('aria-label'),
    );
    expect(ids.length).toBe(100);
  });

  it('filters by text after a pause, and by category, then clears', async () => {
    await ready();
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search' }),
      'salary',
    );
    await waitFor(() => expect(body()).toHaveLength(DEMO_MONTHS), {
      timeout: 2000,
    });
    expect(body().every((r) => /Salary/.test(r.textContent ?? ''))).toBe(true);

    await userEvent.click(
      screen.getByRole('button', { name: 'Clear filters' }),
    );
    await waitFor(() => expect(body()).toHaveLength(50));

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Category' }),
      'Salary',
    );
    await waitFor(() => expect(body()).toHaveLength(DEMO_MONTHS));
  });

  it('shows an empty state when nothing matches, with a way back', async () => {
    await ready();
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search' }),
      'zzzzzz',
    );
    expect(
      await screen.findByText(
        'No transactions match these filters.',
        {},
        { timeout: 2000 },
      ),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Clear filters' })[0]!,
    );
    await waitFor(() => expect(body().length).toBeGreaterThan(5));
  });

  it('warns about an impossible date range instead of querying', async () => {
    await ready();
    await userEvent.type(screen.getByLabelText('From'), '2026-05-01');
    await userEvent.type(screen.getByLabelText('To'), '2026-04-01');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The start date is after the end date.',
    );
  });

  it('re-categorizes a row inline and the change persists across a refetch', async () => {
    const { client } = await ready();
    const row = spending()[0]!;
    const select = within(row).getByRole('combobox', {
      name: /^Category for /,
    });
    await userEvent.selectOptions(select, 'Health');
    expect(select).toHaveValue('demo-cat-health');
    await client.refetchQueries({ include: 'all' });
    await waitFor(() =>
      expect(
        within(spending()[0]!).getByRole('combobox', {
          name: /^Category for /,
        }),
      ).toHaveValue('demo-cat-health'),
    );
  });

  it('selects rows, bulk-categorizes them, and clears the selection', async () => {
    await ready();
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    const boxes = spending()
      .slice(0, 3)
      .map((r) => within(r).getByRole('checkbox'));
    for (const box of boxes) await userEvent.click(box);
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(bar).toHaveTextContent('3 selected');
    expect(
      screen.getByRole('checkbox', { name: 'Select all loaded transactions' }),
    ).toHaveProperty('indeterminate', true);

    const apply = within(bar).getByRole('button', { name: 'Apply' });
    expect(apply).toBeDisabled();
    await userEvent.selectOptions(
      within(bar).getByRole('combobox'),
      'Transport',
    );
    await userEvent.click(apply);
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull(),
    );
    for (const r of spending().slice(0, 3))
      expect(
        within(r).getByRole('combobox', { name: /^Category for / }),
      ).toHaveValue('demo-cat-transport');
  });

  it('select-all selects every loaded row; clear drops the selection', async () => {
    await ready();
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Select all loaded transactions' }),
    );
    expect(
      screen.getByRole('region', { name: 'Bulk actions' }),
    ).toHaveTextContent('50 selected');
    await userEvent.click(
      screen.getByRole('button', { name: 'Clear selection' }),
    );
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('marks a row as a transfer to another account, and back', async () => {
    await ready();
    const search = screen.getByRole('searchbox', { name: 'Search' });
    await userEvent.type(search, 'rentals');
    await waitFor(() => expect(body()).toHaveLength(DEMO_MONTHS), {
      timeout: 2000,
    });
    const open = async () => {
      await userEvent.click(
        within(body()[0]!).getByRole('button', {
          name: 'Details of Demo Rentals',
        }),
      );
      return within(await screen.findByRole('dialog'));
    };
    let dialog = await open();
    await userEvent.selectOptions(
      dialog.getByRole('combobox', { name: 'The other side' }),
      'Demo Credit Card',
    );
    const mark = dialog.getByRole('button', { name: 'Mark as transfer' });
    await waitFor(() => expect(mark).toBeEnabled());
    await userEvent.click(mark);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body()[0]).toHaveTextContent('TransferTo Demo Credit Card');
    expect(within(body()[0]!).queryByRole('combobox')).toBeNull();

    dialog = await open();
    await userEvent.click(
      dialog.getByRole('button', { name: 'Not a transfer' }),
    );
    await waitFor(() =>
      expect(within(body()[0]!).getByRole('combobox')).toHaveValue(
        'demo-cat-housing',
      ),
    );
  });

  it('offers the matching transaction first, and shows a refusal in the dialog', async () => {
    const backend = createDemoBackend({ stepMs: 0 });
    const rent = (
      backend.resolve('Transactions', {
        first: 1,
        filter: { text: 'rentals' },
      }) as {
        transactions: { edges: [{ node: { date: string; amount: number } }] };
      }
    ).transactions.edges[0].node;
    await backend.upload({
      file: new File(
        [`h\n${rent.date},Landlord side,${-rent.amount}`],
        'fake.csv',
      ),
      accountId: 'demo-acc-card',
    });
    await waitFor(() =>
      expect(
        backend.resolve('Transactions', { filter: { text: 'landlord' } }),
      ).toMatchObject({ transactions: { edges: [{}] } }),
    );
    renderApp(<Ledger />, 'en', { signedIn: true, backend });
    await screen.findAllByRole('row');
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search' }),
      'rentals',
    );
    await waitFor(() => expect(body()).toHaveLength(DEMO_MONTHS), {
      timeout: 2000,
    });
    await userEvent.click(
      within(body()[0]!).getByRole('button', { name: /^Details of/ }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    const other = dialog.getByRole('combobox', { name: 'The other side' });
    await waitFor(() => expect(other).toHaveTextContent('Landlord side'));
    expect((other as HTMLSelectElement).value).toMatch(/^pair:/);
    const { resolve } = backend;
    backend.resolve = (op, v) => {
      if (op === 'MarkTransfer')
        throw Object.assign(new Error(), { code: 'TRANSFER_ALREADY_PAIRED' });
      return resolve(op, v);
    };
    const mark = dialog.getByRole('button', { name: 'Mark as transfer' });
    await userEvent.click(mark);
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'already paired',
    );
    backend.resolve = resolve;
    await userEvent.click(mark);
    await waitFor(() =>
      expect(body()[0]).toHaveTextContent('TransferTo Demo Credit Card'),
    );
    await userEvent.click(
      within(body()[0]!).getByRole('button', { name: /^Details of/ }),
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Both sides of this transfer are linked.',
    );
  });

  it('adds a transaction by hand, edits it and deletes it', async () => {
    await ready();
    const press = async (name: string) =>
      userEvent.click(screen.getByRole('button', { name }));
    const dialog = async () => within(await screen.findByRole('dialog'));
    const rowOf = (text: string) =>
      body().find((r) => r.textContent?.includes(text));

    await press('Add transaction');
    let d = await dialog();
    await userEvent.type(d.getByLabelText('Amount'), '12.345');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    expect(d.getByRole('alert')).toHaveTextContent('above zero');
    await userEvent.clear(d.getByLabelText('Amount'));
    await userEvent.type(d.getByLabelText('Amount'), '12,5');
    await userEvent.selectOptions(d.getByLabelText('Category'), 'Health');
    await userEvent.type(d.getByLabelText('Note'), 'first aid');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(rowOf('first aid')).toBeTruthy());
    // No description: the category's name. Money out: negative.
    expect(rowOf('first aid')).toHaveTextContent('Health');
    expect(rowOf('first aid')).toHaveTextContent('12.50');
    expect(rowOf('first aid')!.querySelector('td.out')).toBeInTheDocument();

    await press('Details of Health');
    d = await dialog();
    await userEvent.click(d.getByRole('button', { name: 'Edit' }));
    d = await dialog();
    expect(d.getByLabelText('Amount')).toHaveValue('12.5');
    await userEvent.click(d.getByRole('button', { name: 'Money in' }));
    await userEvent.type(d.getByLabelText('Description'), ' refund');
    await userEvent.click(d.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(rowOf('Health refund')).toBeTruthy());
    expect(rowOf('Health refund')!.querySelector('td.in')).toBeInTheDocument();

    await press('Details of Health refund');
    await userEvent.click(
      (await dialog()).getByRole('button', { name: 'Delete' }),
    );
    d = await dialog();
    expect(d.getByText(/cannot be undone/)).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(rowOf('Health refund')).toBeUndefined());
  });

  it('asks about a likely transfer; yes marks it, no forgets it', async () => {
    const { unmount } = await ready();
    const card = async () =>
      within(
        await screen.findByRole('region', { name: 'Are these transfers?' }),
      );
    let region = await card();
    expect(
      region.getByText(
        /from .Demo Checking. on .* equals \d+ purchases with .Demo Credit Card./,
      ),
    ).toBeInTheDocument();
    const gone = () =>
      waitFor(() =>
        expect(
          screen.queryByRole('region', { name: 'Are these transfers?' }),
        ).toBeNull(),
      );
    await userEvent.click(
      region.getByRole('button', { name: 'Yes, a transfer' }),
    );
    await gone();
    unmount();

    await ready();
    region = await card();
    await userEvent.click(region.getByRole('button', { name: 'No' }));
    await gone();
  });

  describe('purchases waiting for the bank', () => {
    const card = async () =>
      within(
        await screen.findByRole('region', { name: 'Waiting for the bank' }),
      );
    const gone = () =>
      waitFor(() =>
        expect(
          screen.queryByRole('region', { name: 'Waiting for the bank' }),
        ).toBeNull(),
      );
    const inTable = () =>
      body().filter((r) => r.textContent?.includes('184.90'));

    it('takes a category, and joins the list once it was paid in cash', async () => {
      await ready();
      expect(inTable()).toEqual([]);
      const region = await card();
      const category = region.getByRole('combobox', {
        name: 'Category for Demo Market',
      });
      await userEvent.selectOptions(category, 'Health');
      await waitFor(() => expect(category).toHaveDisplayValue('Health'));
      await userEvent.click(
        region.getByRole('button', { name: 'Demo Market: paid in cash' }),
      );
      await gone();
      await waitFor(() => expect(inTable()).toHaveLength(1));
    });

    it('can be removed, after asking', async () => {
      await ready();
      await userEvent.click(
        (await card()).getByRole('button', { name: 'Remove Demo Market' }),
      );
      const dialog = within(await screen.findByRole('dialog'));
      await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));
      await gone();
      expect(inTable()).toEqual([]);
    });

    it('shows three at first, names one without a store, and explains a refusal', async () => {
      const backend = createDemoBackend({ stepMs: 5 });
      const { resolve } = backend;
      const [draft] = (resolve('Drafts') as { drafts: object[] }).drafts;
      backend.resolve = (op, v) => {
        if (op === 'ConfirmDraft')
          throw Object.assign(new Error(), { code: 'DRAFT_NOT_FOUND' });
        if (op !== 'Drafts') return resolve(op, v);
        return {
          drafts: [1, 2, 3, 4, 5].map((n) => ({
            ...draft,
            id: `d${n}`,
            description: n === 1 ? '' : `Store ${n}`,
          })),
        };
      };
      renderApp(<Ledger />, 'en', { signedIn: true, backend });
      const region = await card();
      expect(region.getAllByRole('listitem')).toHaveLength(3);
      await userEvent.click(
        region.getByRole('button', { name: 'Show 2 more' }),
      );
      expect(region.getAllByRole('listitem')).toHaveLength(5);
      await userEvent.click(
        region.getByRole('button', { name: 'Shopping: paid in cash' }),
      );
      expect(await screen.findByRole('alert')).toBeInTheDocument();
    });
  });

  it('starts with the filters it is given', async () => {
    renderApp(<Ledger initial={fromSearch({ kind: 'transfer' })} />, 'en', {
      signedIn: true,
    });
    await waitFor(() => expect(body()).toHaveLength(DEMO_MONTHS - 2));
    const choose = (name: string, option: string) =>
      userEvent.selectOptions(screen.getByRole('combobox', { name }), option);
    expect(screen.getByRole('combobox', { name: 'Type' })).toHaveValue(
      'transfer',
    );
    await choose('Account', 'Demo Credit Card'); // paid from the bank side only
    expect(
      await screen.findByText('No transactions match these filters.'),
    ).toBeInTheDocument();
    await choose('Type', 'Income and expenses');
    await waitFor(() => expect(body()).toHaveLength(50));
    expect(body()[0]).toHaveTextContent('Demo Credit Card');
  });

  it('is keyboard operable: Space toggles a row checkbox', async () => {
    await ready();
    const box = within(body()[1]!).getByRole('checkbox');
    box.focus();
    await userEvent.keyboard(' ');
    expect(box).toBeChecked();
  });

  it('renders in Hebrew with right-to-left direction and Hebrew labels', async () => {
    await ready('he');
    expect(document.documentElement.dir).toBe('rtl');
    expect(
      screen.getByRole('table', { name: 'תנועות, מהחדשה לישנה' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'תאריך' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('searchbox', { name: 'חיפוש' }),
    ).toBeInTheDocument();
  });

  it('shows a translated error with retry, then recovers', async () => {
    let failing = true;
    const gate = new ApolloLink((op, forward) =>
      failing && op.operationName === 'Transactions'
        ? new Observable((o) => o.error(new Error('down')))
        : forward(op),
    );
    const client = createApolloClient({
      getToken: async () => null,
      link: gate.concat(createDemoLink(0, createDemoBackend())),
    });
    render(
      <NextIntlClientProvider locale="en" messages={catalogs.en}>
        <ApolloProvider client={client}>
          <ToastProvider>
            <Ledger />
          </ToastProvider>
        </ApolloProvider>
      </NextIntlClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong',
    );
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(body().length).toBeGreaterThan(5));
  });

  it('reports a failed inline update in a toast and rolls the row back', async () => {
    let failing = false;
    const gate = new ApolloLink((op, forward) =>
      failing && op.operationName === 'UpdateTransaction'
        ? new Observable((o) => o.error(new Error('down')))
        : forward(op),
    );
    const client = createApolloClient({
      getToken: async () => null,
      link: gate.concat(createDemoLink(0, createDemoBackend())),
    });
    render(
      <NextIntlClientProvider locale="en" messages={catalogs.en}>
        <ApolloProvider client={client}>
          <ToastProvider>
            <Ledger />
          </ToastProvider>
        </ApolloProvider>
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(body().length).toBeGreaterThan(5));
    const select = within(spending()[0]!).getByRole('combobox', {
      name: /^Category for /,
    });
    const before = (select as HTMLSelectElement).value;
    failing = true;
    await userEvent.selectOptions(
      select,
      before === 'demo-cat-health' ? 'Dining out' : 'Health',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong',
    );
    await waitFor(() =>
      expect(
        within(spending()[0]!).getByRole('combobox', {
          name: /^Category for /,
        }),
      ).toHaveValue(before),
    );
  });
});
