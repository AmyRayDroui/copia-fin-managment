/** What the "other side" select holds: a matching transaction, only an account, or nothing. */
export const pairValue = (id: string) => `pair:${id}`;
export const accountValue = (id: string) => `account:${id}`;

/** The select's value -> the arguments of `markTransfer`. */
export function transferTarget(value: string): {
  pairWithId?: string;
  counterpartAccountId?: string;
} {
  const at = value.indexOf(':');
  const id = value.slice(at + 1);
  if (value.startsWith('pair:')) return { pairWithId: id };
  if (value.startsWith('account:')) return { counterpartAccountId: id };
  return {};
}
