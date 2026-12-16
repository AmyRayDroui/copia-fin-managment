'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '../../../lib/cn';
import { useAfterPaint } from '../../../lib/use-after-paint';
import { arcs, geometry, type Shape } from '../lib/pie';
import { MAX_SLICES, type Slice } from '../lib/slices';

const INTRO_STAGGER_MS = 70;
const INTRO_MS = 1500;

/**
 * Donut / pie of category spending. Segments are fixed circles (one per palette colour) whose
 * dash length and offset are CSS-transitioned: they sweep in on load (staggered) and morph on
 * month or shape change. `prefers-reduced-motion` turns every transition off (globals.css).
 */
export function PieChart({
  slices,
  shape,
  active,
  onActive,
  label,
  center,
}: {
  slices: Slice[];
  shape: Shape;
  active: string | null;
  onActive: (key: string | null) => void;
  /** Accessible description of the whole chart. */
  label: string;
  /** Donut hole content (hidden in pie mode). */
  center: ReactNode;
}) {
  const g = geometry(shape);
  const drawn = arcs(
    slices.map((s) => s.amount),
    shape,
  );
  const ready = useAfterPaint();
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setIntro(false), INTRO_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  return (
    <div
      className={cn(
        'pie',
        active !== null && 'hl',
        shape === 'pie' && 'is-pie',
      )}
      data-shape={shape}
    >
      <svg
        viewBox="0 0 200 200"
        role="img"
        aria-label={label}
        onMouseLeave={() => onActive(null)}
      >
        {Array.from({ length: MAX_SLICES }, (_, i) => {
          const slice = slices[i];
          const arc = drawn[i];
          const dash = ready && arc ? arc.dash : 0;
          return (
            <circle
              key={i}
              data-seg={i}
              className={cn(slice && slice.key === active && 'on')}
              cx={100}
              cy={100}
              r={g.r}
              stroke={`var(--c${i})`}
              strokeWidth={g.strokeWidth}
              style={{
                strokeDasharray: `${dash} ${g.circumference - dash}`,
                strokeDashoffset: ready && arc ? arc.offset : 0,
                transitionDelay: intro ? `${i * INTRO_STAGGER_MS}ms` : '0ms',
              }}
              onMouseEnter={() => slice && onActive(slice.key)}
            />
          );
        })}
      </svg>
      <div className="ctr">{center}</div>
    </div>
  );
}
