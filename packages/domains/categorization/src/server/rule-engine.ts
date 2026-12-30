import { createContext, Script } from 'node:vm';
import { MAX_PATTERN_LENGTH, type RuleLike } from '../shared/index.js';

// Strip bidi marks (common in Hebrew bank exports), compose, unify Hebrew quotes/maqaf and
// whitespace, and fold case (a no-op for Hebrew).
const norm = (s: string) =>
  s
    .replace(/[‎‏‪-‮]/g, '')
    .normalize('NFC')
    .replace(/[\u05f4\u201c\u201d]/g, '"') // gershayim / curly -> "
    .replace(/[\u05f3\u2018\u2019]/g, "'") // geresh / curly -> '
    .replace(/\u05be/g, '-') // maqaf -> hyphen
    .replace(/\s+/g, ' ') // includes NBSP
    .toLowerCase();

// Cheap first filter for the classic (a+)+ shape. It is NOT a safety guarantee: (a|a)*$ and many
// others backtrack just as badly and pass it. The real defence is the time budget below.
const NESTED_QUANTIFIER = /\([^)]*[+*][^)]*\)[+*{]/;

/** All of a description's regex rules together get this long (they take microseconds when sane). */
export const REGEX_BUDGET_MS = 100;
/** Then each rule is retried alone with this budget to find the one that is too slow. */
export const REGEX_PROBE_MS = 50;

const compiled = new Map<string, RegExp | null>();
/** Rules that blew their budget: they never match again in this process. */
const retired = new WeakSet<RegExp>();

/** Compiles a user regex (case-insensitive, unicode); null when invalid, too long, risky or retired. */
export function compilePattern(pattern: string): RegExp | null {
  if (pattern.length === 0 || pattern.length > MAX_PATTERN_LENGTH) return null;
  if (NESTED_QUANTIFIER.test(pattern)) return null;
  const cached = compiled.get(pattern);
  if (cached !== undefined)
    return cached && retired.has(cached) ? null : cached;
  let re: RegExp | null;
  try {
    re = new RegExp(pattern, 'iu');
  } catch {
    re = null;
  }
  if (compiled.size > 1000) compiled.clear();
  compiled.set(pattern, re);
  return re;
}

// A regex cannot be interrupted from inside JavaScript, but V8 can abort a running script: the
// `timeout` of vm.Script turns a catastrophic backtrack into an error after a bounded time. The
// script is a constant (user text only ever reaches it as data), so the context is just a timer.
// A bounded call costs ~65 µs whatever it runs, so all of a row's regexes go through one call.
const sandbox = createContext({ regexes: [] as RegExp[], text: '' });
const firstHit = new Script(
  `(() => {
    for (let i = 0; i < regexes.length; i++) if (regexes[i].test(text)) return i;
    return -1;
  })()`,
);

function boundedFirstHit(
  regexes: RegExp[],
  text: string,
  timeout: number,
): number {
  sandbox['regexes'] = regexes;
  sandbox['text'] = text;
  return firstHit.runInContext(sandbox, { timeout }) as number;
}

/** Index of the first regex that matches, in order. A regex that is too slow is retired and skipped. */
function firstRegexHit(regexes: RegExp[], text: string): number {
  if (regexes.length === 0) return -1;
  try {
    return boundedFirstHit(regexes, text, REGEX_BUDGET_MS);
  } catch {
    // Some rule is too slow on this text. Find which, retire it, and keep the others working.
  }
  for (const [i, re] of regexes.entries()) {
    if (retired.has(re)) continue;
    try {
      if (boundedFirstHit([re], text, REGEX_PROBE_MS) === 0) return i;
    } catch {
      retired.add(re);
    }
  }
  return -1;
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Does `needle` occur in `text` as a whole word (or, for a stem, at the start of a word)? */
function containsWord(text: string, needle: string, stem: boolean): boolean {
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + 1))
    if (
      !WORD_CHAR.test(text.charAt(i - 1)) &&
      (stem || !WORD_CHAR.test(text.charAt(i + needle.length)))
    )
      return true;
  return false;
}

export interface RuleOutcome {
  categoryId: string | null;
  kind: 'regular' | 'transfer';
  counterpartAccountId: string | null;
}

/** What the rules make of a transaction. A transfer rule says nothing about its own account's rows. */
export function applyRule(
  txn: { description: string; accountId: string },
  rules: readonly RuleLike[],
): RuleOutcome {
  const rule = matchRule(
    txn,
    rules.filter((r) => r.transferAccountId !== txn.accountId),
  );
  const counterpartAccountId = rule?.transferAccountId ?? null;
  return {
    categoryId: rule?.categoryId ?? null,
    kind: counterpartAccountId ? 'transfer' : 'regular',
    counterpartAccountId,
  };
}

/**
 * The first matching rule in priority order (lower `priority` first, ties by
 * `id`), or null when nothing matches. An invalid, risky or too-slow regex never matches.
 * Regex rules run under a time budget: rules are user input and so are the descriptions.
 */
function matchRule(
  txn: { description: string },
  rules: readonly RuleLike[],
): RuleLike | null {
  const description = norm(txn.description);
  const ordered = [...rules].sort(
    (a, b) => a.priority - b.priority || a.id.localeCompare(b.id),
  );
  const containsAt = ordered.findIndex((r) => {
    if (r.match !== 'contains') return false;
    const needle = norm(r.pattern).trim();
    if (needle === '') return false;
    return r.whole
      ? containsWord(description, needle, r.whole === 'stem')
      : description.includes(needle);
  });
  // Only regex rules that outrank the first `contains` hit can change the answer.
  const candidates: { re: RegExp; at: number }[] = [];
  for (const [at, r] of ordered.entries()) {
    if (containsAt !== -1 && at > containsAt) break;
    const re = r.match === 'regex' ? compilePattern(r.pattern) : null;
    if (re) candidates.push({ re, at });
  }
  const hit = firstRegexHit(
    candidates.map((c) => c.re),
    description,
  );
  const winner = hit === -1 ? containsAt : candidates[hit]!.at;
  return winner === -1 ? null : ordered[winner]!;
}
