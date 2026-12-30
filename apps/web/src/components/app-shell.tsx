import { Show, UserButton } from '@clerk/nextjs';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { HouseholdSwitcher } from './household-switcher';
import { LiveUpdates } from './live-updates';
import { LocaleSwitcher } from './locale-switcher';
import { Nav } from './nav';
import { ThemeSwitcher } from './theme-switcher';
import { ToastProvider } from './toaster';

/** App bar + page container. `demo` swaps the Clerk user menu for nothing (no Clerk in demo mode). */
export function AppShell({
  children,
  demo,
}: {
  children: ReactNode;
  demo: boolean;
}) {
  const t = useTranslations();
  return (
    <ToastProvider>
      <LiveUpdates />
      <div className="mx-auto grid max-w-[1040px] grid-cols-1 gap-5 px-5 pt-5 pb-28 md:pb-[60px] *:min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight">
            <i className="logo-mark" aria-hidden="true" />
            <span>{t('common.app.name')}</span>
          </div>
          <Nav />
          <div className="flex flex-wrap items-center gap-2.5">
            <HouseholdSwitcher />
            <LocaleSwitcher />
            <ThemeSwitcher />
            {demo ? null : (
              <Show when="signed-in">
                <UserButton />
              </Show>
            )}
          </div>
        </header>
        <main>{children}</main>
      </div>
    </ToastProvider>
  );
}
