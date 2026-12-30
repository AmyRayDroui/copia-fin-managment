import { AccountsService } from '@hl/accounts/server';
import { BillsService } from '@hl/bills/server';
import { GoalsService } from '@hl/goals/server';
import type { Locale } from '@hl/i18n';
import type { TransactionKind } from '@hl/ledger';
import { LedgerService, MAX_PAGE } from '@hl/ledger/server';
import { NetWorthService } from '@hl/networth/server';
import type { TenantContext } from '@hl/tenancy';
import { Inject, Injectable } from '@nestjs/common';
import {
  csvHeader,
  csvRows,
  tables,
  valuationRows,
  type ExportFilter,
  type ExportKind,
  type Names,
} from '../shared/index.js';
import { translator } from './catalog.js';

@Injectable()
export class ExportsService {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(BillsService) private readonly bills: BillsService,
    @Inject(NetWorthService) private readonly netWorth: NetWorthService,
    @Inject(GoalsService) private readonly goals: GoalsService,
  ) {}

  /**
   * The file, piece by piece. Resolves only once the first rows are there, so that a wrong filter
   * is an error and not the start of a file.
   */
  async csv(
    tenant: TenantContext,
    kind: ExportKind,
    locale: Locale,
    filter: ExportFilter = {},
  ): Promise<AsyncIterable<string>> {
    const t = translator(locale);
    const names = await this.names(tenant, locale);
    if (kind === 'transactions') {
      const table = tables.transactions;
      const page = (after?: string | null) =>
        this.ledger.transactions(
          tenant,
          { ...filter, kind: filter.kind as TransactionKind | undefined },
          after,
          MAX_PAGE,
        );
      let current = await page();
      return (async function* () {
        yield csvHeader(table, t);
        for (;;) {
          yield csvRows(
            table,
            current.edges.map((e) => e.node),
            names,
            t,
          );
          if (!current.pageInfo.hasNextPage) return;
          current = await page(current.pageInfo.endCursor);
        }
      })();
    }
    const whole = {
      bills: async () =>
        csvHeader(tables.bills, t) +
        csvRows(tables.bills, await this.bills.list(tenant), names, t),
      valuations: async () =>
        csvHeader(tables.valuations, t) +
        csvRows(
          tables.valuations,
          valuationRows(await this.netWorth.holdings(tenant)),
          names,
          t,
        ),
      goals: async () =>
        csvHeader(tables.goals, t) +
        csvRows(tables.goals, await this.goals.list(tenant), names, t),
    };
    const file = await whole[kind]();
    return (async function* () {
      yield file;
    })();
  }

  private async names(tenant: TenantContext, locale: Locale): Promise<Names> {
    const t = translator(locale);
    const [accounts, categories, holdings] = await Promise.all([
      this.accounts.list(tenant),
      this.ledger.categories(tenant),
      this.netWorth.holdings(tenant),
    ]);
    const account = new Map(accounts.map((a) => [a.id, a.name]));
    const category = new Map(
      categories.map((c) => [
        c.id,
        c.name ?? t(`ledger.categories.${c.systemKey}`),
      ]),
    );
    const holding = new Map(holdings.map((h) => [h.id, h.name]));
    return {
      account: (id) => account.get(id) ?? '',
      category: (id) => category.get(id) ?? null,
      holding: (id) => holding.get(id) ?? '',
    };
  }
}
