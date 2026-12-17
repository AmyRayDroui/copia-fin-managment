export const clampIndex = (index: number, length: number): number =>
  Math.max(0, Math.min(length - 1, index));

/**
 * The month chip to select for an accessibility `increment` / `decrement` action. Months run
 * oldest-first in the reading direction (React Native mirrors the list under RTL itself), so
 * "next" is always the next index.
 */
export const stepIndex = (
  index: number,
  action: 'increment' | 'decrement',
  length: number,
): number => clampIndex(index + (action === 'increment' ? 1 : -1), length);
