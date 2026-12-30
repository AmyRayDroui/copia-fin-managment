import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '../testing/render';
import { isActive, Nav } from './nav';

const path = vi.hoisted(() => ({ current: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => path.current }));

describe('isActive', () => {
  it('matches the dashboard only on /, and sections by prefix', () => {
    expect(isActive('/', '/')).toBe(true);
    expect(isActive('/transactions', '/')).toBe(false);
    expect(isActive('/settings/x', '/settings')).toBe(true);
    expect(isActive(null, '/import')).toBe(false);
  });
});

describe('Nav', () => {
  it('links the pages and marks the current one', () => {
    path.current = '/transactions';
    renderApp(<Nav />, 'en', { signedIn: true });
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    expect(
      [...nav.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    ).toEqual([
      '/',
      '/transactions',
      '/bills',
      '/net-worth',
      '/import',
      '/settings',
    ]);
    expect(screen.getByRole('link', { name: 'Transactions' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('is in Hebrew, and hidden while signed out (sign-in pages)', () => {
    path.current = '/';
    const { unmount } = renderApp(<Nav />, 'he', { signedIn: true });
    expect(screen.getByRole('link', { name: 'לוח בקרה' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    unmount();
    renderApp(<Nav />, 'he');
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});
