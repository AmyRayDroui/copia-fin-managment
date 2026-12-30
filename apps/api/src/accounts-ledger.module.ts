import { AccountsModule } from '@hl/accounts/server';
import { BillsModule } from '@hl/bills/server';
import { BudgetingModule } from '@hl/budgeting/server';
import { GoalsModule } from '@hl/goals/server';
import { InsightsModule } from '@hl/insights/server';
import { NetWorthModule } from '@hl/networth/server';
import { CategorizationModule } from '@hl/categorization/server';
import { LedgerModule } from '@hl/ledger/server';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.js';

const databaseUrl = (config: ConfigService<Env, true>) => ({
  databaseUrl: config.get('DATABASE_URL', { infer: true }),
});

// One shared accounts instance: imported by ledger (ownership checks) and the app.
export const accountsModule = AccountsModule.registerAsync({
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const ledgerModule = LedgerModule.registerAsync({
  imports: [accountsModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const categorizationModule = CategorizationModule.registerAsync({
  imports: [ledgerModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const budgetingModule = BudgetingModule.registerAsync({
  imports: [ledgerModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const billsModule = BillsModule.registerAsync({
  imports: [ledgerModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const netWorthModule = NetWorthModule.registerAsync({
  imports: [ledgerModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const goalsModule = GoalsModule.registerAsync({
  imports: [netWorthModule],
  inject: [ConfigService],
  useFactory: databaseUrl,
});

export const insightsModule = InsightsModule.register({
  imports: [ledgerModule],
});
