export const accountTypes = ['bank', 'card', 'cash'] as const;
export type AccountType = (typeof accountTypes)[number];
