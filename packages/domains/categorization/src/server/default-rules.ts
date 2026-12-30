import type { RuleLike } from '../shared/index.js';

/** Built-in rules run after every user rule. */
export const DEFAULT_PRIORITY = 1_000_000;

/**
 * Keywords per system category. They match whole words only; a trailing `*` marks a stem that may
 * continue (`מסעד*` covers מסעדה and מסעדת). Words that are common on their own (כללית, "general")
 * are listed only inside a phrase that is specific enough.
 */
export const DEFAULT_RULES: Record<string, readonly string[]> = {
  salary: ['משכורת'],
  groceries: [
    'שופרסל',
    'רמי לוי',
    'ויקטורי',
    'יוחננוף',
    'טיב טעם',
    'אושר עד',
    'יינות ביתן',
    'חצי חינם',
    'am:pm',
  ],
  dining: [
    'מסעד*',
    'ארומה',
    'קפה',
    'wolt',
    'וולט',
    'תן ביס',
    '10bis',
    'מקדונלד*',
    'פיצה',
  ],
  transport: [
    'דלק',
    'סונול',
    'דור אלון',
    'רב קו',
    'רב-קו',
    'gett',
    'פנגו',
    'pango',
    'רכבת ישראל',
    'כביש 6',
  ],
  utilities: [
    'חברת החשמל',
    'בזק',
    'פרטנר',
    'סלקום',
    'הוט',
    'גולן טלקום',
    'ארנונה',
    'תאגיד מים',
    'תאגיד המים',
  ],
  health: [
    'סופר-פארם',
    'סופר פארם',
    'מכבי שירותי בריאות',
    'כללית שירותי בריאות',
    'שירותי בריאות כללית',
    'מאוחדת קופת חולים',
    'לאומית שירותי בריאות',
    'קופת חולים',
    'קופ"ח',
  ],
  entertainment: ['netflix', 'spotify', 'סינמה', 'yes planet'],
  shopping: ['aliexpress', 'amazon', 'איקאה', 'ikea', 'zara', 'ksp'],
  housing: ['שכר דירה', 'משכנתא'],
};

/** The built-in rules, pointed at one household's own system categories. */
export function defaultRules(
  categories: readonly { id: string; systemKey: string | null }[],
): RuleLike[] {
  return categories.flatMap(({ id: categoryId, systemKey }) =>
    (DEFAULT_RULES[systemKey ?? ''] ?? []).map((word, i) => ({
      id: `default:${systemKey}:${i}`,
      match: 'contains' as const,
      pattern: word.replace(/\*$/, ''),
      whole: word.endsWith('*') ? ('stem' as const) : ('word' as const),
      categoryId,
      priority: DEFAULT_PRIORITY,
    })),
  );
}
