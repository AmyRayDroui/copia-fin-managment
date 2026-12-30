'use client';

import { useTranslations } from 'next-intl';
import { useHouseholds } from '../features/settings/lib/use-households';

/** Only for people in more than one household: whose data the whole app shows. */
export function HouseholdSwitcher() {
  const t = useTranslations();
  const { households, currentId, label, switchTo, switching } = useHouseholds();
  if (households.length < 2) return null;
  return (
    <select
      className="input !w-auto"
      aria-label={t('identity.household.switcher')}
      value={currentId}
      disabled={switching}
      onChange={(e) => switchTo(e.target.value)}
    >
      {households.map((h) => (
        <option key={h.id} value={h.id}>
          {label(h)}
        </option>
      ))}
    </select>
  );
}
