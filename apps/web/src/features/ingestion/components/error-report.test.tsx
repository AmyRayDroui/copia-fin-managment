import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../../testing/render';
import type { ImportJob } from '@hl/ingestion/client';
import { ErrorReport } from './error-report';

const job = (over: Partial<ImportJob> = {}): ImportJob => ({
  id: 'j',
  accountId: 'a',
  source: null,
  status: 'completed',
  total: 9,
  inserted: 4,
  duplicates: 0,
  failed: 5,
  errors: [
    { row: 2, code: 'ROW_INVALID_AMOUNT' },
    { row: 7, code: 'ROW_UNSUPPORTED_CURRENCY' },
    { row: 8, code: 'ROW_FROM_THE_FUTURE' },
  ],
  error: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  startedAt: null,
  finishedAt: null,
  rolledBack: false,
  ...over,
});

describe('ErrorReport', () => {
  it('translates each row code, falls back for unknown ones, and says how many are not listed', () => {
    renderApp(<ErrorReport job={job()} />);
    expect(
      screen.getByText('The amount is missing or not a valid number.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/only shekel amounts can be imported/),
    ).toBeInTheDocument();
    expect(screen.getByText('This row could not be read.')).toBeInTheDocument();
    expect(
      screen.getByText('2 more failed rows are not listed.'),
    ).toBeInTheDocument();
  });

  it('is translated to Hebrew', () => {
    renderApp(<ErrorReport job={job({ failed: 3 })} />, 'he');
    expect(
      screen.getByText('הסכום חסר או אינו מספר תקין.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'שורה' }),
    ).toBeInTheDocument();
  });
});
