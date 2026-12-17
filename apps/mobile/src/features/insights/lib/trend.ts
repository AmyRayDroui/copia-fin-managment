export interface TrendMonth {
  month: string;
  income: number;
  expense: number;
}

export const TREND_VIEW = { width: 560, height: 200 } as const;
const PAD = { start: 12, end: 12, top: 10, bottom: 26 } as const;

/** Round `value` up to a 1/2/2.5/5/10 step of its magnitude, for a tidy top gridline. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= value)!;
  return step * magnitude;
}

export interface TrendGeometry {
  gridY: number[];
  bars: {
    month: string;
    selected: boolean;
    labelX: number;
    income: { x: number; y: number; width: number; height: number };
    expense: { x: number; y: number; width: number; height: number };
  }[];
}

/**
 * Paired income/expense bars, one slot per month. In RTL the time axis is mirrored (oldest month
 * on the right), as the design requires.
 */
export function trendGeometry(
  trend: TrendMonth[],
  selectedMonth: string,
  rtl: boolean,
): TrendGeometry {
  const { width: W, height: H } = TREND_VIEW;
  const max = niceMax(
    Math.max(0, ...trend.flatMap((t) => [t.income, t.expense])),
  );
  const slot = (W - PAD.start - PAD.end) / Math.max(1, trend.length);
  const barWidth = slot * 0.3;
  const x = (i: number) => {
    const fromStart = PAD.start + (i + 0.5) * slot;
    return rtl ? W - fromStart : fromStart;
  };
  const y = (v: number) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - v / max);
  const rect = (cx: number, offset: number, v: number) => ({
    x: cx + offset,
    y: y(v),
    width: barWidth,
    height: y(0) - y(v),
  });
  return {
    gridY: [0, 0.5, 1].map((k) => y(max * k)),
    bars: trend.map((t, i) => {
      const cx = x(i);
      return {
        month: t.month,
        selected: t.month === selectedMonth,
        labelX: cx,
        income: rect(cx, -barWidth - 2, Math.max(0, t.income)),
        expense: rect(cx, 2, Math.max(0, t.expense)),
      };
    }),
  };
}
