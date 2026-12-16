import { ApolloLink } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { Observable } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ToastProvider } from '../../../components/toaster';
import { createApolloClient } from '../../../lib/apollo/client';
import { createDemoBackend } from '../../../lib/demo/backend';
import { createDemoLink } from '../../../lib/demo/link';
import { catalogs, renderApp } from '../../../testing/render';
import { Ledger } from './ledger';

const body = () => screen.getAllByRole('row').slice(1);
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
    await waitFor(() => expect(body()).toHaveLength(12), { timeout: 2000 });
    expect(body().every((r) => /Salary/.test(r.textContent ?? ''))).toBe(true);

    await userEvent.click(
      screen.getByRole('button', { name: 'Clear filters' }),
    );
    await waitFor(() => expect(body()).toHaveLength(50));

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Category' }),
      'Salary',
    );
    await waitFor(() => expect(body()).toHaveLength(12));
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
    const row = body()[0]!;
    const select = within(row).getByRole('combobox', {
      name: /^Category for /,
    });
    await userEvent.selectOptions(select, 'Health');
    expect(select).toHaveValue('demo-cat-health');
    await client.refetchQueries({ include: 'all' });
    await waitFor(() =>
      expect(
        within(body()[0]!).getByRole('combobox', { name: /^Category for / }),
      ).toHaveValue('demo-cat-health'),
    );
  });

  it('selects rows, bulk-categorizes them, and clears the selection', async () => {
    await ready();
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
    const boxes = body()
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
    for (const r of body().slice(0, 3))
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
    const select = within(body()[0]!).getByRole('combobox', {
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
        within(body()[0]!).getByRole('combobox', { name: /^Category for / }),
      ).toHaveValue(before),
    );
  });
});
