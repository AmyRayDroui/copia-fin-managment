import type {
  MarkTransferMutationVariables,
  TransactionRowFragment,
} from '@hl/ledger/client';
import type { PickOption } from '../components/pick-sheet';

export type TransferTarget = Omit<MarkTransferMutationVariables, 'id'>;

/** What the other side of a transfer can be: a matching row (likeliest first), an account, or unknown. */
export function transferOptions(
  tx: TransactionRowFragment,
  matches: readonly TransactionRowFragment[],
  accounts: readonly { id: string; name: string }[],
  text: { day: (date: string) => string; unknown: string },
): PickOption<TransferTarget>[] {
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  return [
    ...matches.map((m) => ({
      key: m.id,
      label: `${m.description} · ${text.day(m.date)} · ${nameOf(m.accountId)}`,
      value: { pairWithId: m.id },
    })),
    ...accounts
      .filter((a) => a.id !== tx.accountId)
      .map((a) => ({
        key: a.id,
        label: a.name,
        value: { counterpartAccountId: a.id },
      })),
    { key: 'unknown', label: text.unknown, value: {} },
  ];
}
