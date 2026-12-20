'use client';

import type { Locale } from '@hl/i18n';
import { dir } from '@hl/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { usePrefersReducedMotion } from '../../../lib/count-up';
import { monthLabel, monthYear } from '../../../lib/format';
import { clampIndex, keyStep, nearestIndex } from '../lib/carousel';

const SETTLE_MS = 110;

/**
 * Snap-scrolling month picker. Selection follows the card nearest the centre line when the user
 * scrolls, the arrow buttons, clicks, and the arrow keys (mirrored in RTL).
 */
export function MonthCarousel({
  months,
  value,
  onChange,
}: {
  months: string[];
  value: string;
  onChange: (month: string) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const rtl = dir(locale) === 'rtl';
  const reduced = usePrefersReducedMotion();
  const list = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fromScroll = useRef(false);
  const index = months.indexOf(value);

  const center = (smooth: boolean): void => {
    list.current?.querySelector(`[data-month="${value}"]`)?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: smooth && !reduced ? 'smooth' : 'auto',
    });
  };

  // Centre instantly on first paint and when the direction flips (the layout mirrors).
  useEffect(() => {
    center(false);
  }, [rtl]); // eslint-disable-line react-hooks/exhaustive-deps
  // Centre after a selection made by click/arrows; selections that came from scrolling are already centred.
  useEffect(() => {
    if (fromScroll.current) fromScroll.current = false;
    else center(true);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(settle.current), []);

  const select = (i: number) => onChange(months[clampIndex(i, months.length)]!);

  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const box = list.current;
      if (!box) return;
      const r = box.getBoundingClientRect();
      const items = [...box.querySelectorAll<HTMLElement>('[data-month]')];
      const centers = items.map((el) => {
        const b = el.getBoundingClientRect();
        return b.left + b.width / 2;
      });
      const best = items[nearestIndex(centers, r.left + r.width / 2)];
      const month = best?.dataset['month'];
      if (month && month !== value) {
        fromScroll.current = true;
        onChange(month);
      }
    }, SETTLE_MS);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const step = keyStep(e.key, rtl);
    if (step === 0) return;
    e.preventDefault();
    select(index + step);
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="arrow"
        aria-label={t('insights.dashboard.previousMonth')}
        disabled={index <= 0}
        onClick={() => select(index - 1)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>
      <div
        ref={list}
        className="car"
        role="listbox"
        tabIndex={0}
        aria-label={t('insights.dashboard.month')}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
      >
        {months.map((m) => (
          <button
            key={m}
            type="button"
            role="option"
            tabIndex={-1}
            data-month={m}
            className="mcard"
            aria-selected={m === value}
            aria-label={`${monthLabel(m, locale, 'long')} ${monthYear(m, locale)}`}
            onClick={() => select(months.indexOf(m))}
          >
            <b>{monthLabel(m, locale)}</b>
            {(m.endsWith('-01') || m === months[0]) && (
              <span className="num">{monthYear(m, locale)}</span>
            )}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="arrow"
        aria-label={t('insights.dashboard.nextMonth')}
        disabled={index >= months.length - 1}
        onClick={() => select(index + 1)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </div>
  );
}
