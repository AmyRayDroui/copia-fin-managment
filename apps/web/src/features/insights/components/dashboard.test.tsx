import { ApolloLink } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { dir } from '@hl/i18n';
import type { MonthSummaryQuery } from '@hl/insights/client';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApolloClient } from '../../../lib/apollo/client';
import { formatMoney } from '../../../lib/format';
import { REDUCED, stubMatchMedia } from '../../../testing/matchmedia';
import { catalogs, renderApp } from '../../../testing/render';
import { render } from '@testing-library/react';
import { createDemoBackend, createDemoLink } from '@hl/demo';
import { Dashboard } from './dashboard';

// "Today" is mid-December 2026, so the carousel ends at 2026-12 and covers 2026-01..2026-12.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 16) });
  stubMatchMedia({ [REDUCED]: true }); // numbers land instantly; transitions are CSS anyway
});
afterEach(() => {
  cleanup(); // unmount before the stub goes away
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const summaryOf = (month: string) =>
  createDemoBackend().resolve('MonthSummary', { month })![
    'monthSummary'
  ] as MonthSummaryQuery['monthSummary'];
const kpi = (name: 'income' | 'expense' | 'net') =>
  screen.getByTestId(`kpi-${name}`);

describe('Dashboard (fake demo data)', () => {
  it('shows a loading skeleton, then the month from the API in English', async () => {
    const { container } = renderApp(<Dashboard />);
    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument();

    const s = summaryOf('2026-12');
    await waitFor(() =>
      expect(kpi('income')).toHaveTextContent(formatMoney(s.income, 'en')),
    );
    expect(kpi('expense')).toHaveTextContent(formatMoney(s.expense, 'en'));
    expect(kpi('net')).toHaveTextContent(formatMoney(s.net, 'en'));
    expect(
      screen.getByRole('heading', { name: 'Where the money went' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Six-month trend')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'See the whole year' }),
    ).toHaveAttribute('href', '/year');
    expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName(
      'December 2026',
    );
  });

  it('says how many transfers were left out, and links to them', async () => {
    renderApp(<Dashboard />);
    expect(
      await screen.findByText(
        /1 transfer between your accounts is not counted here/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Show transfers' }),
    ).toHaveAttribute('href', '/transactions?month=2026-12&kind=transfer');
  });

  it('lists categories largest first with budget status, merging the tail into "Other"', async () => {
    const { container } = renderApp(<Dashboard />);
    await screen.findByTestId('kpi-income');
    const rows = [
      ...container.querySelectorAll('.legend .item'),
    ] as HTMLElement[];
    expect(rows).toHaveLength(6);
    expect(within(rows.at(-1)!).getByText('Other')).toBeInTheDocument();
    for (const row of rows) {
      expect(row.textContent).toMatch(/ (left|over) · .* budget/);
    }
    // The chart's accessible name lists the categories too.
    expect(
      screen.getByRole('img', { name: /Where the money went: .*Housing/ }),
    ).toBeInTheDocument();
  });

  it('switches between donut and pie, and highlights a segment from the legend', async () => {
    const { container } = renderApp(<Dashboard />);
    await screen.findByTestId('kpi-income');
    const pie = container.querySelector('.pie')!;
    expect(pie).not.toHaveClass('is-pie');
    await userEvent.click(screen.getByRole('button', { name: 'Pie' }));
    expect(pie).toHaveClass('is-pie');
    expect(screen.getByRole('button', { name: 'Pie' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await userEvent.hover(container.querySelector('.legend .item')!);
    expect(pie).toHaveClass('hl');
    expect(container.querySelector('[data-seg="0"]')).toHaveClass('on');
    await userEvent.unhover(container.querySelector('.legend .item')!);
    expect(pie).not.toHaveClass('hl');
  });

  it('loads another month when the carousel selection changes', async () => {
    renderApp(<Dashboard />);
    await screen.findByTestId('kpi-income');
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous month' }),
    );
    const s = summaryOf('2026-11');
    await waitFor(() =>
      expect(kpi('expense')).toHaveTextContent(formatMoney(s.expense, 'en')),
    );
    expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName(
      'November 2026',
    );
  });

  it('renders in Hebrew: translated, with html dir=rtl', async () => {
    renderApp(<Dashboard />, 'he');
    await screen.findByTestId('kpi-income');
    expect(dir('he')).toBe('rtl');
    expect(document.documentElement.dir).toBe('rtl');
    expect(
      screen.getByRole('heading', { name: 'לאן הלך הכסף' }),
    ).toBeInTheDocument();
    expect(screen.getByText('מגמה ל־6 חודשים')).toBeInTheDocument();
    expect(screen.getAllByText(/תקציב/).length).toBeGreaterThan(0);
    const s = summaryOf('2026-12');
    const squash = (x: string | null) => (x ?? '').replace(/\s/g, '');
    expect(squash(kpi('income').textContent)).toBe(
      squash(formatMoney(s.income, 'he')),
    );
  });

  it('shows a translated error with retry when the API fails, then recovers', async () => {
    let failing = true;
    const failThenServe = new ApolloLink((operation, forward) =>
      failing
        ? new Observable((o) => o.error(new Error('network down')))
        : forward(operation),
    );
    const client = createApolloClient({
      getToken: async () => null,
      link: failThenServe.concat(createDemoLink(0)),
    });
    render(
      <NextIntlClientProvider locale="en" messages={catalogs.en}>
        <ApolloProvider client={client}>
          <Dashboard />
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
