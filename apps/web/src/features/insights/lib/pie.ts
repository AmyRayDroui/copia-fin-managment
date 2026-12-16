export type Shape = 'donut' | 'pie';

/** Gap between segments, in viewBox units of circumference. */
export const SEGMENT_GAP = 1.6;

/**
 * Both shapes are the same circles: a donut is a thin ring at a larger radius, a pie one thick
 * stroke at half-radius that fills the disc. Switching shape animates `r` and `stroke-width`.
 */
export function geometry(shape: Shape) {
  const donut = shape === 'donut';
  const r = donut ? 70 : 46;
  return { r, strokeWidth: donut ? 34 : 92, circumference: 2 * Math.PI * r };
}

export interface Arc {
  /** Share of the total, 0..1. */
  fraction: number;
  /** stroke-dasharray = `${dash} ${circumference - dash}`. */
  dash: number;
  /** stroke-dashoffset (negative: segments are drawn clockwise from 12 o'clock). */
  offset: number;
}

/** One arc per value (non-positive values and an empty total give empty arcs). */
export function arcs(values: number[], shape: Shape): Arc[] {
  const { circumference } = geometry(shape);
  const positive = values.map((v) => Math.max(0, v));
  const total = positive.reduce((a, b) => a + b, 0);
  let acc = 0;
  return positive.map((v) => {
    const fraction = total > 0 ? v / total : 0;
    const dash = Math.max(0, fraction * circumference - SEGMENT_GAP);
    const offset = -(acc * circumference + SEGMENT_GAP / 2);
    acc += fraction;
    return { fraction, dash, offset };
  });
}
