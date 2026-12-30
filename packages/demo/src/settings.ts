import {
  drop,
  fail,
  find,
  input,
  typed,
  typedAll,
  type DemoState,
  type Operations,
} from './state.js';

const NO_TARGET = { categoryId: null, transferAccountId: null };

export function settingsOperations(s: DemoState): Operations {
  const checkCurrency = (currency: unknown) => {
    const household = s.accounts[0]?.['currency'];
    if (household && (currency ?? household) !== household)
      throw fail('CURRENCY_MISMATCH');
  };
  return {
    Accounts: () => ({ accounts: typedAll('Account', s.accounts) }),
    CreateAccount: (v) => {
      checkCurrency(input(v)['currency']);
      const a = {
        id: s.nextId('acc'),
        importSource: null,
        openingBalance: null,
        openingDate: null,
        ...input(v),
      };
      s.accounts.push(a);
      return { createAccount: typed('Account', a) };
    },
    UpdateAccount: (v) => {
      checkCurrency(input(v)['currency']);
      const a = Object.assign(find(s.accounts, v['id']), input(v));
      return { updateAccount: typed('Account', a) };
    },
    DeleteAccount: (v) => {
      if (s.transactions.some((t) => t.accountId === v['id']))
        throw fail('ACCOUNT_IN_USE');
      for (const t of s.transactions)
        if (t.counterpartAccountId === v['id']) t.counterpartAccountId = null;
      return { deleteAccount: drop(s.accounts, v['id']) };
    },
    Rules: () => ({ rules: typedAll('Rule', s.rules) }),
    CreateRule: (v) => {
      const r = { id: s.nextId('rule'), ...NO_TARGET, ...input(v) };
      s.rules.push(r);
      return { createRule: typed('Rule', r) };
    },
    UpdateRule: (v) => ({
      updateRule: typed(
        'Rule',
        Object.assign(
          find(s.rules, v['id']),
          (input(v)['categoryId'] || input(v)['transferAccountId']) &&
            NO_TARGET,
          input(v),
        ),
      ),
    }),
    DeleteRule: (v) => ({ deleteRule: drop(s.rules, v['id']) }),
  };
}
