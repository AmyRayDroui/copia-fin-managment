'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { LocaleSwitcher } from '../../../components/locale-switcher';
import { AccountsSection } from './accounts-section';
import { BudgetsSection } from './budgets-section';
import { CategoriesSection } from './categories-section';
import { ConnectionsSection } from './connections-section';
import { DataSection } from './data-section';
import { HouseholdSection } from './household-section';
import { RulesSection } from './rules-section';
import { Section } from './section';

export const SECTIONS = [
  'accounts',
  'categories',
  'rules',
  'budgets',
  'household',
  'connections',
  'data',
  'language',
] as const;
export type SectionId = (typeof SECTIONS)[number];

/** Settings: one section at a time (accounts, categories, rules, budgets, household, connections, data, language). */
export function Settings() {
  const t = useTranslations();
  // An invite link (`/settings?invite=<token>`) opens the household section with the token filled in.
  const [invite, setInvite] = useState('');
  const [section, setSection] = useState<SectionId>('accounts');
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('invite');
    if (!token) return;
    setInvite(token);
    setSection('household');
  }, []);
  return (
    <div className="grid grid-cols-1 gap-5">
      <h1 className="text-2xl font-extrabold tracking-tight">
        {t('common.settings.title')}
      </h1>
      <nav aria-label={t('common.settings.sections')} className="tabs">
        {SECTIONS.map((id) => (
          <button
            key={id}
            type="button"
            aria-current={id === section ? 'true' : undefined}
            onClick={() => setSection(id)}
          >
            {t(`common.settings.${id}`)}
          </button>
        ))}
      </nav>
      {section === 'accounts' ? <AccountsSection /> : null}
      {section === 'categories' ? <CategoriesSection /> : null}
      {section === 'rules' ? <RulesSection /> : null}
      {section === 'budgets' ? <BudgetsSection /> : null}
      {section === 'household' ? (
        <HouseholdSection initialToken={invite} />
      ) : null}
      {section === 'connections' ? <ConnectionsSection /> : null}
      {section === 'data' ? <DataSection /> : null}
      {section === 'language' ? (
        <Section title={t('common.settings.language')}>
          <p className="text-sm text-muted">
            {t('common.settings.languageHint')}
          </p>
          <div>
            <LocaleSwitcher />
          </div>
        </Section>
      ) : null}
    </div>
  );
}
