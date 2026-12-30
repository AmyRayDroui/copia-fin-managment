import type { Locale } from '@hl/i18n';
import { dir } from '@hl/i18n';
import { lineChart } from '@hl/networth';
import type { NetWorthQuery } from '@hl/networth/client';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type PointerEvent } from 'react';
import { formatCompact, formatMoney, monthLabel } from '../../../lib/format';

type Point = NetWorthQuery['netWorth'][number];

/** Net worth per month as one line; point at a month to read it. Mirrored in RTL. */
export function NetWorthChart({ points }: { points: readonly Point[] }) {
  const t = useTranslations('networth.page');
  const locale = useLocale() as Locale;
  const [hovered, setHovered] = useState<number>();
  const rtl = dir(locale) === 'rtl';
  const { ticks, points: at } = lineChart(points.map((p) => p.net));
  const last = points.length - 1;
  const shown = Math.min(hovered ?? last, last);
  const name = (month: string) =>
    `${monthLabel(month, locale, 'long')} ${month.slice(0, 4)}`;
  const follow = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const along = (e.clientX - box.x) / box.width;
    setHovered(
      Math.min(last, Math.max(0, Math.round((rtl ? 1 - along : along) * last))),
    );
  };
  // The SVG stretches to the plot, so it only draws lines; text and dots are HTML on top.
  const line = at
    .map(({ x, y }, i) => `${i ? 'L' : 'M'}${rtl ? 100 - x : x},${y}`)
    .join('');
  const place = (i: number) => ({
    insetInlineStart: `${at[i]!.x}%`,
    insetBlockStart: `${at[i]!.y}%`,
  });
  return (
    <section className="card trend nw" aria-label={t('history')}>
      <h2>{t('history')}</h2>
      <p className="text-sm text-muted" data-testid="nw-readout">
        {name(points[shown]!.month)} ·{' '}
        <b className="num text-ink">
          {formatMoney(points[shown]!.net, locale)}
        </b>
      </p>
      <div
        className="nw-plot"
        role="img"
        aria-label={`${t('history')}: ${name(points[0]!.month)} ${formatMoney(points[0]!.net, locale)}, ${name(points[last]!.month)} ${formatMoney(points[last]!.net, locale)}`}
        onPointerMove={follow}
        onPointerDown={follow}
        onPointerLeave={() => setHovered(undefined)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {ticks.map(({ y }) => (
            <line key={y} className="nw-grid" x1={0} x2={100} y1={y} y2={y} />
          ))}
          <path className="nw-line" d={line} />
        </svg>
        {ticks.map(({ value, y }) => (
          <span
            key={y}
            className="nw-tick num"
            style={{ insetBlockStart: `${y}%` }}
          >
            {formatCompact(value, locale)}
          </span>
        ))}
        <i
          className="nw-cross"
          style={{ insetInlineStart: `${at[shown]!.x}%` }}
        />
        <i className="nw-dot" style={place(shown)} />
      </div>
      <div className="nw-months" aria-hidden="true">
        {points.map((p, i) => (
          <span
            key={p.month}
            style={{ insetInlineStart: `${at[i]!.x}%` }}
            // Every other one on a phone, always with the newest.
            className={(last - i) % 2 ? 'nw-odd' : undefined}
          >
            {monthLabel(p.month, locale)}
          </span>
        ))}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-bold">
          {t('numbers')}
        </summary>
        <div className="overflow-x-auto">
          <table className="nw-table">
            <thead>
              <tr>
                {(['month', 'assets', 'debts', 'net'] as const).map((k) => (
                  <th key={k} scope="col">
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.month}>
                  <th scope="row">{name(p.month)}</th>
                  {[p.assets, p.debts, p.net].map((v, i) => (
                    <td key={i} className="num">
                      {formatMoney(v, locale)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
