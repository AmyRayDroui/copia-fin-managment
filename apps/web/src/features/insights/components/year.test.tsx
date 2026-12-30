import { ApolloLink } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { createDemoBackend, createDemoLink } from '@hl/demo';
import type { YearSummaryQuery } from '@hl/insights/client';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApolloClient } from '../../../lib/apollo/client';
import { formatMoney } from '../../../lib/format';
import { REDUCED, stubMatchMedia } from '../../../testing/matchmedia';
import { catalogs, renderApp } from '../../../testing/render';
import { Year } from './year';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 16) });
  stubMatchMedia({ [REDUCED]: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const summaryOf = (year: number) =>
  createDemoBackend().resolve('YearSummary', { year })![
    'yearSummary'
  ] as YearSummaryQuery['yearSummary'];
const kpi = (name: string) => screen.getByTestId(`kpi-${name}`);

describe('Year (fake demo data)', () => {
  it('shows this year next to the same part of the one before', async () => {
    renderApp(<Year />);
    const s = summaryOf(2026);
    await waitFor(() =>
      expect(kpi('expense')).toHaveTextContent(formatMoney(s.expense, 'en')),
    );
    expect(
      screen.getByText(`${formatMoney(s.previous!.expense, 'en')} in 2025`),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/2025 is counted up to 16 Dec 2025/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Show the transactions' }),
    ).toHaveAttribute('href', '/transactions?year=2026');
    expect(
      screen.getByRole('img', { name: 'Month by month' }),
    ).toBeInTheDocument();
  });

  it('has every month and category as numbers too', async () => {
    renderApp(<Year />);
    const spent = await screen.findByRole('table', { name: 'Spent' });
    const s = summaryOf(2026);
    expect(within(spent).getAllByRole('row')).toHaveLength(
      s.byCategory.filter((c) => c.kind === 'expense').length + 1,
    );
    expect(
      within(spent)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Category', '2026', '2025']);
    await userEvent.click(screen.getByText('Show the numbers'));
    expect(screen.getByRole('link', { name: 'March' })).toHaveAttribute(
      'href',
      '/transactions?month=2026-03',
    );
  });

  it('goes back to the first year and beyond, but not into the future', async () => {
    renderApp(<Year />);
    await screen.findByTestId('kpi-net');
    expect(screen.getByRole('button', { name: 'Next year' })).toBeDisabled();
    const back = screen.getByRole('button', { name: 'Previous year' });
    await userEvent.click(back);
    expect(
      await screen.findByText('There is nothing from 2024 to compare with.'),
    ).toBeInTheDocument();
    const spent = screen.getByRole('table', { name: 'Spent' });
    expect(within(spent).getAllByRole('columnheader')).toHaveLength(2);
    await userEvent.click(back);
    expect(
      await screen.findByText('Nothing was recorded in 2024.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next year' }));
    await screen.findByTestId('kpi-net');
  });

  it('renders in Hebrew', async () => {
    renderApp(<Year />, 'he');
    expect(
      await screen.findByRole('table', { name: 'הוצאות' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'השנה' })).toBeInTheDocument();
  });

  it('shows a translated error with retry, then recovers', async () => {
    let failing = true;
    const link = new ApolloLink((operation, forward) =>
      failing
        ? new Observable((o) => o.error(new Error('network down')))
        : forward(operation),
    ).concat(createDemoLink(0));
    render(
      <NextIntlClientProvider locale="en" messages={catalogs.en}>
        <ApolloProvider
          client={createApolloClient({ getToken: async () => null, link })}
        >
          <Year />
        </ApolloProvider>
      </NextIntlClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    );
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('kpi-income');
  });
});
