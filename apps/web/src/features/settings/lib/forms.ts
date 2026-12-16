/** A money field's text -> a non-negative amount with at most 2 decimals, else undefined. */
export function parseAmount(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return undefined;
  return Number(normalized);
}

/** A priority field's text -> an integer in the server's accepted range, else undefined. */
export function parsePriority(text: string): number | undefined {
  if (!/^\d+$/.test(text.trim())) return undefined;
  const n = Number(text);
  return n >= 0 && n <= 100_000 ? n : undefined;
}

export const isCurrency = (text: string) => /^[A-Za-z]{3}$/.test(text.trim());
export const isColor = (text: string) => /^#[0-9a-fA-F]{6}$/.test(text);

/** An invite token from a pasted link (`…?invite=<token>`) or the token itself. */
export function inviteToken(input: string): string {
  const text = input.trim();
  try {
    return new URL(text).searchParams.get('invite') ?? text;
  } catch {
    return text;
  }
}

export const inviteLink = (origin: string, token: string) =>
  `${origin}/settings?invite=${encodeURIComponent(token)}`;
