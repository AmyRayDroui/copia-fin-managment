import { lineChart } from '@hl/networth';
import type { NetWorthQuery } from '@hl/networth/client';
import { useState } from 'react';
import { I18nManager, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { AppText, Button, Card } from '../../../components/ui';
import {
  formatCompact,
  formatMoney,
  monthLabel,
  monthYear,
} from '../../../lib/format';
import { fontFamily } from '../../../lib/theme/tokens';
import { useApp } from '../../../providers/app';

type Point = NetWorthQuery['netWorth'][number];

const VIEW = { width: 330, height: 190 };
/** Room for the amounts at the reading side's start, and for the months below. */
const PLOT = { start: 62, end: 12, top: 12, bottom: 28 };

/** Net worth per month as one line, with the numbers a tap away. */
export function NetWorthChart({ points }: { points: readonly Point[] }) {
  const { t, locale, colors } = useApp();
  const [numbers, setNumbers] = useState(false);
  const chart = lineChart(points.map((p) => p.net));
  // The SVG is not mirrored by React Native: mirror it here for RTL.
  const mirror = (x: number) => (I18nManager.isRTL ? VIEW.width - x : x);
  const width = VIEW.width - PLOT.start - PLOT.end;
  const height = VIEW.height - PLOT.top - PLOT.bottom;
  const at = chart.points.map(({ x, y }) => ({
    x: mirror(PLOT.start + (x / 100) * width),
    y: PLOT.top + (y / 100) * height,
  }));
  const last = points.length - 1;
  const name = (m: string) =>
    `${monthLabel(m, locale, 'long')} ${monthYear(m, locale)}`;
  const read = (p: Point) => `${name(p.month)}: ${formatMoney(p.net, locale)}`;
  return (
    <Card style={styles.card}>
      <AppText accessibilityRole="header" weight="extrabold" size={18}>
        {t('networth.page.history')}
      </AppText>
      <Svg
        width="100%"
        height={VIEW.height}
        viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${t('networth.page.history')}. ${read(points[0]!)}. ${read(points[last]!)}`}
      >
        {chart.ticks.map(({ value, y }) => {
          const top = PLOT.top + (y / 100) * height;
          return (
            <Line
              key={value}
              x1={mirror(PLOT.start)}
              x2={mirror(VIEW.width - PLOT.end)}
              y1={top}
              y2={top}
              stroke={colors.line}
              strokeWidth={1}
            />
          );
        })}
        {chart.ticks.map(({ value, y }) => (
          <SvgText
            key={value}
            x={mirror(PLOT.start - 8)}
            y={PLOT.top + (y / 100) * height + 4}
            fontSize={12}
            fontFamily={fontFamily(locale, 'regular')}
            fill={colors.muted}
            textAnchor={I18nManager.isRTL ? 'start' : 'end'}
          >
            {formatCompact(value, locale)}
          </SvgText>
        ))}
        <Path
          d={at.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x},${y}`).join('')}
          stroke={colors.accent}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          fill="none"
        />
        <Circle
          cx={at[last]!.x}
          cy={at[last]!.y}
          r={5}
          fill={colors.accent}
          stroke={colors.card}
          strokeWidth={2}
        />
        {points.map((p, i) =>
          (last - i) % 2 ? null : (
            <SvgText
              key={p.month}
              x={at[i]!.x}
              y={VIEW.height - 8}
              fontSize={12}
              fontFamily={fontFamily(locale, 'regular')}
              fill={colors.muted}
              textAnchor="middle"
            >
              {monthLabel(p.month, locale)}
            </SvgText>
          ),
        )}
      </Svg>
      <Button
        variant="outline"
        label={t('networth.page.numbers')}
        onPress={() => setNumbers(!numbers)}
      />
      {numbers
        ? [...points].reverse().map((p) => (
            <View key={p.month} style={styles.row}>
              <AppText color={colors.muted}>{name(p.month)}</AppText>
              <AppText weight="bold">{formatMoney(p.net, locale)}</AppText>
            </View>
          ))
        : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
});
