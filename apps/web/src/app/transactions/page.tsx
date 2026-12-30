import { Ledger } from '../../features/ledger/components/ledger';
import { fromSearch } from '../../features/ledger/lib/filters';

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const initial = fromSearch(await searchParams);
  // A new link starts over with its own filters.
  return <Ledger key={JSON.stringify(initial)} initial={initial} />;
}
