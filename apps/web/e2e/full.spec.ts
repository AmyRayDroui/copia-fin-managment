import { clerk, setupClerkTestingToken } from '@clerk/testing/playwright';
import { expect, test, type Page } from '@playwright/test';
import { LOCALES, tr, type Locale } from './catalogs';
import { fullModeEnv } from './env';
import { fakeStatement, FAKE_ROWS } from './fixtures';

// Full flow against a real Clerk DEVELOPMENT instance and a running stack (web, API, worker,
// Postgres, RabbitMQ): sign in -> upload a fake statement -> rows in the ledger and on the
// dashboard. Skips itself, with the reason, unless the env described in ./env.ts is present.
const env = fullModeEnv();
test.skip(!env.ready, env.reason);
test.describe.configure({ mode: 'serial' });

const rows = (page: Page) => page.locator('tbody tr');

/** A household with no account yet gets one, so the import has somewhere to go. */
async function ensureAccount(page: Page, l: Locale) {
  await page.goto('/import');
  const addLink = page.getByRole('link', {
    name: tr(l, 'ingestion.upload.addAccount'),
  });
  const options = page
    .getByLabel(tr(l, 'ingestion.upload.account'), { exact: true })
    .locator('option');
  await expect(addLink.or(options.first())).toBeAttached();
  if (!(await addLink.isVisible())) return;
  await addLink.click();
  await page.getByRole('button', { name: tr(l, 'accounts.add') }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(tr(l, 'accounts.form.name')).fill('E2E Checking');
  await dialog
    .getByRole('button', { name: tr(l, 'common.action.save') })
    .click();
  await expect(page.getByText('E2E Checking')).toBeVisible();
  await page.goto('/import');
}

for (const locale of LOCALES) {
  test(`sign in, upload a fake statement, find it in transactions and on the dashboard (${locale})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([
      {
        name: 'hl-locale',
        value: locale,
        domain: new URL(baseURL!).hostname,
        path: '/',
      },
    ]);
    await setupClerkTestingToken({ page });
    await page.goto('/sign-in');
    await clerk.signIn({ page, emailAddress: env.email });

    await ensureAccount(page, locale);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);

    try {
      await page.getByTestId('import-file').setInputFiles(fakeStatement());
      await page
        .getByRole('button', {
          name: tr(locale, 'ingestion.upload.submit'),
          exact: true,
        })
        .click();

      // The worker processes it; progress and the final state arrive over the subscription.
      const job = page.getByTestId('import-job').first();
      await expect(job).toHaveAttribute('data-status', 'completed', {
        timeout: 60_000,
      });
      await expect(
        page.getByRole('status').filter({
          hasText: tr(locale, 'ingestion.toast.completed', {
            inserted: FAKE_ROWS.inserted,
            duplicates: 0,
            failed: FAKE_ROWS.failed,
          }),
        }),
      ).toBeVisible();

      await page.goto('/transactions');
      await page
        .getByRole('searchbox', { name: tr(locale, 'ledger.filters.text') })
        .fill('Fake ');
      await expect(rows(page)).toHaveCount(FAKE_ROWS.inserted);
      for (const d of FAKE_ROWS.descriptions)
        await expect(
          page.getByRole('cell', { name: d, exact: true }),
        ).toBeVisible();

      await page.goto('/');
      await expect(page.getByTestId('kpi-expense')).not.toHaveText(/^[^1-9]*$/);
    } finally {
      // Leave the household as found: roll the import back.
      await page.goto('/import');
      const rollback = page
        .getByRole('button', {
          name: tr(locale, 'ingestion.history.rollback'),
        })
        .first();
      if (await rollback.isVisible().catch(() => false)) {
        await rollback.click();
        await page
          .getByRole('dialog')
          .getByRole('button', {
            name: tr(locale, 'ingestion.rollback.confirm'),
          })
          .click();
        await expect(
          page.getByText(tr(locale, 'ingestion.status.rolledBack')).first(),
        ).toBeVisible();
      }
    }
  });
}
