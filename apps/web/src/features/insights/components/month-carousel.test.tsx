import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubMatchMedia } from '../../../testing/matchmedia';
import { renderApp } from '../../../testing/render';
import { MonthCarousel } from './month-carousel';

const MONTHS = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

function Harness({ start = '2026-10' }: { start?: string }) {
  const [month, setMonth] = useState(start);
  return (
    <>
      <MonthCarousel months={MONTHS} value={month} onChange={setMonth} />
      <output data-testid="selected">{month}</output>
    </>
  );
}
const selected = () => screen.getByTestId('selected').textContent;

describe('MonthCarousel', () => {
  beforeEach(() => stubMatchMedia());
  afterEach(() => {
    cleanup(); // unmount before the stub goes away
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('marks the selected month and steps with the arrow buttons', async () => {
    renderApp(<Harness />);
    expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName(
      'October 2026',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(selected()).toBe('2026-11');
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous month' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous month' }),
    );
    expect(selected()).toBe('2026-09');
  });

  it('disables the arrows at either end', () => {
    renderApp(<Harness start="2026-08" />);
    expect(
      screen.getByRole('button', { name: 'Previous month' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled();
  });

  it('selects a clicked card', async () => {
    renderApp(<Harness />);
    await userEvent.click(
      screen.getByRole('option', { name: 'December 2026' }),
    );
    expect(selected()).toBe('2026-12');
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  });

  it('LTR keyboard: ArrowRight is later, ArrowLeft earlier, clamped at the ends', () => {
    renderApp(<Harness start="2026-11" />);
    const list = screen.getByRole('listbox', { name: 'Month' });
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(selected()).toBe('2026-12');
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(selected()).toBe('2026-12');
    fireEvent.keyDown(list, { key: 'ArrowLeft' });
    expect(selected()).toBe('2026-11');
    fireEvent.keyDown(list, { key: 'Enter' });
    expect(selected()).toBe('2026-11');
  });

  it('RTL (Hebrew): keys are mirrored and labels are Hebrew', () => {
    renderApp(<Harness start="2026-11" />, 'he');
    expect(document.documentElement.dir).toBe('rtl');
    const list = screen.getByRole('listbox', { name: 'חודש' });
    fireEvent.keyDown(list, { key: 'ArrowLeft' });
    expect(selected()).toBe('2026-12');
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(selected()).toBe('2026-10');
    expect(screen.getByRole('button', { name: 'חודש הבא' })).toBeEnabled();
  });

  it('follows the card nearest the centre when the user scrolls', () => {
    vi.useFakeTimers();
    renderApp(<Harness />);
    const rect = (left: number, width: number) =>
      ({
        left,
        width,
        right: left + width,
        top: 0,
        bottom: 0,
        height: 0,
      }) as DOMRect;
    const list = screen.getByRole('listbox');
    list.getBoundingClientRect = () => rect(0, 300); // centre line at 150
    screen.getAllByRole('option').forEach((el, i) => {
      el.getBoundingClientRect = () => rect(150 - 54 + (i - 3) * 118, 108); // index 3 is centred
    });
    fireEvent.scroll(list);
    act(() => void vi.advanceTimersByTime(200));
    expect(selected()).toBe('2026-11');
  });
});
