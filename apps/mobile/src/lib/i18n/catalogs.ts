// The SAME catalogs as the web app (SPEC §11): every domain's locales/<locale>.json, the shared
// `common` strings, and the mobile-only strings in apps/mobile/locales. `loadCatalogs` (node fs) is
// not available to Metro, so they are imported statically; catalogs.test.ts fails if a domain is
// missing from here. Namespaces are the domain names, so keys read `ledger.transactions.title`.
import type { Locale } from '@hl/i18n';
import accounts_en from '@hl/accounts/locales/en.json';
import bills_en from '@hl/bills/locales/en.json';
import budgeting_en from '@hl/budgeting/locales/en.json';
import categorization_en from '@hl/categorization/locales/en.json';
import identity_en from '@hl/identity/locales/en.json';
import ingestion_en from '@hl/ingestion/locales/en.json';
import insights_en from '@hl/insights/locales/en.json';
import ledger_en from '@hl/ledger/locales/en.json';
import common_en from '@hl/i18n/locales/en.json';
import mobile_en from '../../../locales/en.json';
import accounts_he from '@hl/accounts/locales/he.json';
import bills_he from '@hl/bills/locales/he.json';
import budgeting_he from '@hl/budgeting/locales/he.json';
import categorization_he from '@hl/categorization/locales/he.json';
import identity_he from '@hl/identity/locales/he.json';
import ingestion_he from '@hl/ingestion/locales/he.json';
import insights_he from '@hl/insights/locales/he.json';
import ledger_he from '@hl/ledger/locales/he.json';
import common_he from '@hl/i18n/locales/he.json';
import mobile_he from '../../../locales/he.json';

export type Messages = { [key: string]: string | Messages };

export const catalogs: Record<Locale, Record<string, Messages>> = {
  en: {
    accounts: accounts_en,
    bills: bills_en,
    budgeting: budgeting_en,
    categorization: categorization_en,
    identity: identity_en,
    ingestion: ingestion_en,
    insights: insights_en,
    ledger: ledger_en,
    common: common_en,
    mobile: mobile_en,
  },
  he: {
    accounts: accounts_he,
    bills: bills_he,
    budgeting: budgeting_he,
    categorization: categorization_he,
    identity: identity_he,
    ingestion: ingestion_he,
    insights: insights_he,
    ledger: ledger_he,
    common: common_he,
    mobile: mobile_he,
  },
};
