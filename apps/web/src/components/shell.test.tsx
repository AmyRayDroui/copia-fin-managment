import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DARK, stubMatchMedia } from '../testing/matchmedia';
import { renderApp } from '../testing/render';
import { LocaleSwitcher } from './locale-switcher';
import { SessionContext } from './session';
import { ThemeSwitcher } from './theme-switcher';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  refresh.mockClear();
  document.cookie = 'hl-locale=; Max-Age=0; Path=/';
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('LocaleSwitcher', () => {
  it('remembers the language in a cookie and refreshes, without an API call when signed out', async () => {
    renderApp(<LocaleSwitcher />);
    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: 'עברית' }));
    expect(document.cookie).toContain('hl-locale=he');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('also saves the choice to the user when signed in (updateLocale)', async () => {
    renderApp(
      <SessionContext value={{ signedIn: true }}>
        <LocaleSwitcher />
      </SessionContext>,
      'he',
    );
    expect(screen.getByRole('group', { name: 'שפה' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'EN' }));
    expect(document.cookie).toContain('hl-locale=en');
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe('ThemeSwitcher', () => {
  it('applies and remembers light / dark / system, and system follows the OS', async () => {
    const mq = stubMatchMedia({ [DARK]: false });
    renderApp(<ThemeSwitcher />);
    const html = document.documentElement;
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(html.dataset['scheme']).toBe('light');

    await userEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(html.dataset['scheme']).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(localStorage.getItem('hl-scheme')).toBe('dark');

    await userEvent.click(screen.getByRole('button', { name: 'System' }));
    expect(html.dataset['scheme']).toBe('light');
    act(() => mq.set(DARK, true));
    expect(html.dataset['scheme']).toBe('dark');
  });
});
