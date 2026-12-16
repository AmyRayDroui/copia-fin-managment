export const clampIndex = (index: number, length: number): number =>
  Math.max(0, Math.min(length - 1, index));

/** Index of the item whose centre is closest to `mid` (the carousel's centre line). */
export function nearestIndex(centers: number[], mid: number): number {
  let best = 0;
  let bestDistance = Infinity;
  centers.forEach((c, i) => {
    const d = Math.abs(c - mid);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  });
  return best;
}

/**
 * Index change for an arrow key. Months run oldest-first along the reading direction, so in RTL
 * "later" is to the left: ArrowLeft moves forward and ArrowRight backward.
 */
export function keyStep(key: string, rtl: boolean): number {
  const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  return step === 0 || !rtl ? step : -step;
}
