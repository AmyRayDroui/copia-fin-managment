import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { LOCALES, tr, type Locale } from './catalogs';
import { fakeStatement, FAKE_ROWS } from './fixtures';

// Demo mode (NEXT_PUBLIC_HL_DEMO=1): fake in-memory API, no Clerk, no secrets. Every test runs
// in English and in Hebrew (right-to-left).

const other = (l: Locale): Locale => (l === 'en' ? 'he' : 'en');
const dirOf = (l: Locale) => (l === 'he' ? 'rtl' : 'ltr');

async function open(page: Page, locale: Locale, path = '/') {
  await page
    .context()
    .addCookies([
      { name: 'hl-locale', value: locale, domain: 'localhost', path: '/' },
    ]);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}

const nav = (page: Page, l: Locale) =>
  page.getByRole('navigation', { name: tr(l, 'common.nav.label') });
const goTo = async (
  page: Page,
  l: Locale,
  item:
    'dashboard' | 'transactions' | 'bills' | 'networth' | 'import' | 'settings',
) => {
  await nav(page, l)
    .getByRole('link', { name: tr(l, `common.nav.${item}`) })
    .click();
};
const tableRows = (page: Page) => page.locator('tbody tr');
/** Rows with a category to choose: everything but transfers. */
const spendingRows = (page: Page) =>
  tableRows(page).filter({ has: page.getByRole('combobox') });

for (const locale of LOCALES) {
  test.describe(`demo mode, ${locale}`, () => {
    test.beforeEach(async ({ page }) => {
      await open(page, locale);
    });

    test('dashboard renders with direction, KPIs, charts and the month carousel', async ({
      page,
    }) => {
      await expect(page.locator('html')).toHaveAttribute('dir', dirOf(locale));
      await expect(
        page.getByRole('heading', {
          name: tr(locale, 'insights.dashboard.title'),
        }),
      ).toBeVisible();
      for (const kpi of ['income', 'expense', 'net'])
        await expect(page.getByTestId(`kpi-${kpi}`)).toContainText(/\d/);
      await expect(
        page.getByText(tr(locale, 'insights.dashboard.trend')),
      ).toBeVisible();

      const selected = page.getByRole('option', { selected: true });
      const before = await selected.getAttribute('aria-label');
      await page
        .getByRole('button', {
          name: tr(locale, 'insights.dashboard.previousMonth'),
        })
        .click();
      await expect(selected).not.toHaveAttribute('aria-label', before ?? '');
      await expect(page.getByTestId('kpi-expense')).toContainText(/\d/);
    });

    test('the language switch flips the document direction and the copy', async ({
      page,
    }) => {
      const to = other(locale);
      await page
        .getByRole('button', {
          name: to === 'he' ? 'עברית' : 'EN',
          exact: true,
        })
        .click();
      await expect(page.locator('html')).toHaveAttribute('dir', dirOf(to));
      await expect(page.locator('html')).toHaveAttribute('lang', to);
      await expect(
        page.getByRole('heading', { name: tr(to, 'insights.dashboard.title') }),
      ).toBeVisible();
      // And it is remembered across a reload.
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', to);
    });

    test('the theme switch applies and persists', async ({ page }) => {
      const html = page.locator('html');
      await page
        .getByRole('button', {
          name: tr(locale, 'common.theme.dark'),
          exact: true,
        })
        .click();
      await expect(html).toHaveAttribute('data-scheme', 'dark');
      await page.reload();
      await expect(html).toHaveAttribute('data-scheme', 'dark');
      await page
        .getByRole('button', {
          name: tr(locale, 'common.theme.light'),
          exact: true,
        })
        .click();
      await expect(html).toHaveAttribute('data-scheme', 'light');
    });

    test('navigation reaches every page, and the app bar follows the direction', async ({
      page,
    }) => {
      const first = nav(page, locale).getByRole('link').first();
      const last = nav(page, locale).getByRole('link').last();
      const [a, b] = [await first.boundingBox(), await last.boundingBox()];
      // Dashboard is first in reading order: left of Settings in LTR, right of it in RTL.
      expect(locale === 'he' ? a!.x > b!.x : a!.x < b!.x).toBe(true);

      await goTo(page, locale, 'transactions');
      await expect(page).toHaveURL(/\/transactions$/);
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: tr(locale, 'ledger.transactions.title'),
        }),
      ).toBeVisible();
      await goTo(page, locale, 'bills');
      await expect(
        page.getByRole('region', {
          name: tr(locale, 'bills.page.upcoming'),
        }),
      ).toBeVisible();
      await goTo(page, locale, 'networth');
      await expect(
        page.getByRole('region', { name: tr(locale, 'goals.title') }),
      ).toBeVisible();
      await goTo(page, locale, 'import');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: tr(locale, 'ingestion.title'),
        }),
      ).toBeVisible();
      await goTo(page, locale, 'settings');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: tr(locale, 'common.settings.title'),
        }),
      ).toBeVisible();
      await expect(
        nav(page, locale).getByRole('link', {
          name: tr(locale, 'common.nav.settings'),
        }),
      ).toHaveAttribute('aria-current', 'page');
    });

    test('transactions: infinite pagination, text filter, inline and bulk categorize', async ({
      page,
    }) => {
      await goTo(page, locale, 'transactions');
      await expect(tableRows(page)).toHaveCount(50);
      // Scrolling the sentinel into view loads the next page.
      await page
        .getByRole('button', {
          name: tr(locale, 'ledger.transactions.loadMore'),
        })
        .scrollIntoViewIfNeeded();
      await expect(tableRows(page)).toHaveCount(100);

      await page
        .getByRole('searchbox', { name: tr(locale, 'ledger.filters.text') })
        .fill('salary');
      await expect(tableRows(page)).toHaveCount(18);
      await page
        .getByRole('button', { name: tr(locale, 'ledger.filters.clear') })
        .click();
      // Back to the unfiltered list (still the 100 rows loaded before, from the cache).
      await expect
        .poll(() => tableRows(page).count())
        .toBeGreaterThanOrEqual(50);

      // Inline: the select changes at once (optimistic) and sticks.
      const select = spendingRows(page).first().getByRole('combobox');
      const health = await page
        .locator('option', { hasText: tr(locale, 'ledger.categories.health') })
        .first()
        .getAttribute('value');
      await select.selectOption(health!);
      await expect(select).toHaveValue(health!);

      // Bulk: select two rows, then apply a category to both.
      await spendingRows(page).nth(1).getByRole('checkbox').check();
      await spendingRows(page).nth(2).getByRole('checkbox').check();
      const bar = page.getByRole('region', {
        name: tr(locale, 'ledger.bulk.label'),
      });
      await expect(bar).toBeVisible();
      const transport = await page
        .locator('option', {
          hasText: tr(locale, 'ledger.categories.transport'),
        })
        .first()
        .getAttribute('value');
      await bar.getByRole('combobox').selectOption(transport!);
      await bar
        .getByRole('button', { name: tr(locale, 'ledger.bulk.apply') })
        .click();
      await expect(bar).toBeHidden();
      await expect(spendingRows(page).nth(1).getByRole('combobox')).toHaveValue(
        transport!,
      );
      await expect(spendingRows(page).nth(2).getByRole('combobox')).toHaveValue(
        transport!,
      );
    });

    test('transfers: the dashboard links to them, and undoing one adds it to the spending', async ({
      page,
    }) => {
      // The previous month: complete, whatever day it is today.
      await page
        .getByRole('button', {
          name: tr(locale, 'insights.dashboard.previousMonth'),
        })
        .click();
      const spent = page.getByTestId('kpi-expense');
      const show = page.getByRole('link', {
        name: tr(locale, 'insights.dashboard.showTransfers'),
      });
      await expect(show).toHaveAttribute('href', /month=.*kind=transfer/);
      await page.waitForTimeout(1500); // the numbers count up
      const before = await spent.textContent();
      await show.click();
      await expect(tableRows(page)).toHaveCount(1);
      await expect(tableRows(page)).toContainText(
        tr(locale, 'ledger.transfer.marker'),
      );
      await tableRows(page).getByRole('button').click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: tr(locale, 'ledger.transfer.unmark') })
        .click();
      await expect(tableRows(page)).toHaveCount(0); // the filter shows transfers only
      await goTo(page, locale, 'dashboard');
      await page
        .getByRole('button', {
          name: tr(locale, 'insights.dashboard.previousMonth'),
        })
        .click();
      await expect(show).toHaveCount(0);
      await expect(spent).not.toHaveText(before!);
    });

    test('import: upload a fake statement, see progress, the finished toast, the error report, and the rows', async ({
      page,
    }) => {
      await goTo(page, locale, 'import');
      await page.getByTestId('import-file').setInputFiles(fakeStatement());
      await page
        .getByRole('button', {
          name: tr(locale, 'ingestion.upload.submit'),
          exact: true,
        })
        .click();

      const job = page.getByTestId('import-job').first();
      await expect(job).toHaveAttribute('data-status', 'completed');
      await expect(
        page.getByRole('status').filter({
          hasText: tr(locale, 'ingestion.toast.completed', {
            inserted: FAKE_ROWS.inserted,
            duplicates: 0,
            failed: FAKE_ROWS.failed,
          }),
        }),
      ).toBeVisible();

      // Error report: the bad row with its (translated) reason.
      await job.getByRole('button', { name: /./ }).first().click();
      await expect(job.getByTestId('error-report')).toContainText(
        tr(locale, 'ingestion.rowErrors.ROW_INVALID_DATE'),
      );
      await expect(
        job
          .getByTestId('error-report')
          .getByRole('cell', { name: String(FAKE_ROWS.badRow), exact: true }),
      ).toBeVisible();

      // The imported rows are in the ledger.
      await goTo(page, locale, 'transactions');
      await page
        .getByRole('searchbox', { name: tr(locale, 'ledger.filters.text') })
        .fill('Fake ');
      await expect(tableRows(page)).toHaveCount(FAKE_ROWS.inserted);
      for (const d of FAKE_ROWS.descriptions)
        await expect(
          page.getByRole('cell', { name: d, exact: true }),
        ).toBeVisible();
    });

    test('import: a wrong file type is refused before anything is sent', async ({
      page,
    }) => {
      await goTo(page, locale, 'import');
      await page.getByTestId('import-file').setInputFiles({
        name: 'notes.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('x'),
      });
      await expect(page.locator('main').getByRole('alert')).toHaveText(
        tr(locale, 'ingestion.errors.IMPORT_FILE_TYPE'),
      );
      await expect(
        page.getByRole('button', {
          name: tr(locale, 'ingestion.upload.submit'),
          exact: true,
        }),
      ).toBeDisabled();
    });

    test('import: rolling back asks for confirmation', async ({ page }) => {
      await goTo(page, locale, 'import');
      await page.getByTestId('import-file').setInputFiles(fakeStatement());
      await page
        .getByRole('button', {
          name: tr(locale, 'ingestion.upload.submit'),
          exact: true,
        })
        .click();
      const job = page.getByTestId('import-job').first();
      await expect(job).toHaveAttribute('data-status', 'completed');
      await job
        .getByRole('button', { name: tr(locale, 'ingestion.history.rollback') })
        .click();
      const dialog = page.getByRole('dialog', {
        name: tr(locale, 'ingestion.rollback.title'),
      });
      await dialog
        .getByRole('button', {
          name: tr(locale, 'common.action.cancel'),
          exact: true,
        })
        .click();
      await expect(dialog).toBeHidden();
      await job
        .getByRole('button', { name: tr(locale, 'ingestion.history.rollback') })
        .click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: tr(locale, 'ingestion.rollback.confirm') })
        .click();
      await expect(
        job.getByText(tr(locale, 'ingestion.status.rolledBack')),
      ).toBeVisible();
    });

    test('the year: from the dashboard, back a year, and down to its transactions', async ({
      page,
    }) => {
      await page
        .getByRole('link', { name: tr(locale, 'insights.year.open') })
        .click();
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: tr(locale, 'insights.year.title'),
        }),
      ).toBeVisible();
      await expect(page.getByTestId('kpi-expense')).toContainText(/\d/);
      await expect(page.getByRole('table')).not.toHaveCount(0);
      await page
        .getByRole('button', {
          name: tr(locale, 'insights.year.previousYear'),
        })
        .click();
      const link = page.getByRole('link', {
        name: tr(locale, 'insights.year.transactions'),
      });
      await expect(link).toHaveAttribute(
        'href',
        `/transactions?year=${new Date().getFullYear() - 1}`,
      );
      await link.click();
      await expect(tableRows(page)).toHaveCount(50);
    });

    test('your data: downloads what the filters show, then deletes the household', async ({
      page,
    }) => {
      await goTo(page, locale, 'transactions');
      await page
        .getByRole('searchbox', { name: tr(locale, 'ledger.filters.text') })
        .fill('salary');
      await expect(tableRows(page)).toHaveCount(18);
      const download = page.waitForEvent('download');
      await page
        .getByRole('button', { name: tr(locale, 'exports.downloadShown') })
        .click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/^copia-transactions-.*\.csv$/);
      const text = await readFile(await file.path(), 'utf8');
      const [header, ...lines] = text.trimEnd().split('\r\n');
      expect(header).toMatch(
        new RegExp(`^\uFEFF${tr(locale, 'exports.columns.date')},`),
      );
      expect(lines).toHaveLength(18);

      await goTo(page, locale, 'settings');
      await page
        .getByRole('button', { name: tr(locale, 'common.settings.data') })
        .click();
      const title = tr(locale, 'identity.household.delete.title');
      await page.getByRole('button', { name: title }).click();
      const dialog = page.getByRole('dialog', { name: title });
      const go = dialog.getByRole('button', {
        name: tr(locale, 'common.action.delete'),
      });
      await expect(go).toBeDisabled();
      await dialog
        .getByRole('textbox')
        .fill(tr(locale, 'identity.household.delete.word'));
      await go.click();
      await expect(dialog).toBeHidden();
      await goTo(page, locale, 'transactions');
      await expect(
        page.getByText(tr(locale, 'ledger.transactions.empty')),
      ).toBeVisible();
    });

    test('connected apps: a purchase paid in cash joins the list, and disconnecting asks first', async ({
      page,
    }) => {
      await goTo(page, locale, 'transactions');
      const drafts = page.getByRole('region', {
        name: tr(locale, 'ledger.drafts.title'),
      });
      const row = tableRows(page).filter({ hasText: '184.90' });
      await expect(drafts).toContainText('184.90');
      await expect(row).toHaveCount(0);
      await drafts
        .getByText(tr(locale, 'ledger.drafts.confirm'), { exact: true })
        .click();
      await expect(drafts).toHaveCount(0);
      await expect(row).toHaveCount(1);

      await goTo(page, locale, 'settings');
      await page
        .getByRole('button', {
          name: tr(locale, 'common.settings.connections'),
        })
        .click();
      await expect(page.getByText('chores.example.com')).toBeVisible();
      const disconnect = tr(locale, 'connections.disconnect.button');
      await page.getByText(disconnect, { exact: true }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: disconnect, exact: true })
        .click();
      await expect(
        page.getByText(tr(locale, 'connections.none')),
      ).toBeVisible();
    });

    test('settings: add an account', async ({ page }) => {
      await goTo(page, locale, 'settings');
      await page
        .getByRole('button', { name: tr(locale, 'accounts.add') })
        .click();
      const dialog = page.getByRole('dialog');
      await dialog
        .getByLabel(tr(locale, 'accounts.form.name'))
        .fill('Fake Savings');
      await dialog
        .getByRole('button', { name: tr(locale, 'common.action.save') })
        .click();
      await expect(page.getByText('Fake Savings')).toBeVisible();
    });
  });
}

test('mobile: the page links become a bottom tab bar', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, 'en');
  const bar = nav(page, 'en');
  const box = await bar.boundingBox();
  expect(box!.y + box!.height).toBeCloseTo(812, 0);
  expect(box!.width).toBeCloseTo(375, 0);
  await bar.getByRole('link', { name: tr('en', 'common.nav.import') }).click();
  await expect(page).toHaveURL(/\/import$/);
});

for (const locale of LOCALES)
  test(`mobile: no page is wider than the phone, ${locale}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of [
      '/',
      '/transactions',
      '/bills',
      '/net-worth',
      '/year',
      '/import',
      '/settings',
    ]) {
      await open(page, locale, path);
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        path,
      ).toBeLessThanOrEqual(375);
    }
    // The widest settings section: addresses and codes do not wrap.
    await page
      .getByRole('button', { name: tr(locale, 'common.settings.connections') })
      .click();
    await page
      .getByRole('button', { name: tr(locale, 'connections.create.button') })
      .click();
    await expect(
      page.getByLabel(tr(locale, 'connections.create.code'), { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      'connected apps',
    ).toBeLessThanOrEqual(375);
  });
