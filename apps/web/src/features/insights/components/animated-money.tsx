'use client';

import type { Locale } from '@hl/i18n';
import { useLocale } from 'next-intl';
import { useCountUp } from '../../../lib/count-up';
import { formatMoney } from '../../../lib/format';

/** A money amount that counts up to its value (instantly under prefers-reduced-motion). */
export function AnimatedMoney({ value }: { value: number }) {
  const locale = useLocale() as Locale;
  return <>{formatMoney(useCountUp(value), locale)}</>;
}
