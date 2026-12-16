import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOAST_MS } from '../lib/toast';
import { catalogs } from '../testing/render';
import { ToastProvider, useToast } from './toaster';

function Pusher() {
  const { push } = useToast();
  return (
    <>
      <button onClick={() => push('success', 'All done')}>ok</button>
      <button onClick={() => push('error', 'It broke')}>bad</button>
    </>
  );
}

const setup = (locale: 'en' | 'he' = 'en') =>
  render(
    <NextIntlClientProvider locale={locale} messages={catalogs[locale]}>
      <ToastProvider>
        <Pusher />
      </ToastProvider>
    </NextIntlClientProvider>,
  );

describe('toasts', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('announces success politely and failure as an alert', async () => {
    setup();
    await userEvent.click(screen.getByText('ok'));
    expect(screen.getByRole('status')).toHaveTextContent('All done');
    await userEvent.click(screen.getByText('bad'));
    expect(screen.getByRole('alert')).toHaveTextContent('It broke');
  });

  it('dismisses itself after the timeout', async () => {
    setup();
    await userEvent.click(screen.getByText('ok'));
    act(() => vi.advanceTimersByTime(TOAST_MS - 100));
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('can be dismissed with its (translated) close button', async () => {
    setup('he');
    await userEvent.click(screen.getByText('ok'));
    await userEvent.click(screen.getByRole('button', { name: 'סגירה' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('does nothing outside a provider', async () => {
    render(<Pusher />);
    await userEvent.click(screen.getByText('ok'));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
