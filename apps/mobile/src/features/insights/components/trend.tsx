import { I18nManager, StyleSheet } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { AppText, Card } from '../../../components/ui';
import { formatMoney, monthLabel } from '../../../lib/format';
import { fontFamily } from '../../../lib/theme/tokens';
import { useApp } from '../../../providers/app';
import { TREND_VIEW, trendGeometry, type TrendMonth } from '../lib/trend';

/** Income vs spending per month; the shown month, if any, is the bold pair. */
export function TrendChart({
  title,
  trend,
  month,
}: {
  title: string;
  trend: TrendMonth[];
  month?: string;
}) {
  const { t, locale, colors } = useApp();
  // The SVG is not mirrored by React Native: the geometry mirrors the time axis for RTL.
  const geo = trendGeometry(trend, month ?? '', I18nManager.isRTL);
  const { width, height } = TREND_VIEW;
  const strong = (selected: boolean) => selected || !month;
  const summary = `${title}: ${trend
    .map(
      (m) =>
        `${monthLabel(m.month, locale)} ${t('insights.dashboard.income')} ${formatMoney(m.income, locale)}, ${t('insights.dashboard.expense')} ${formatMoney(m.expense, locale)}`,
    )
    .join('; ')}`;
  return (
    <Card style={styles.card}>
      <AppText weight="extrabold" size={17}>
        {title}
      </AppText>
      <Svg
        width="100%"
        height={180}
        viewBox={`0 0 ${width} ${height}`}
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary}
      >
        {geo.gridY.map((y) => (
          <Line
            key={y}
            x1={0}
            x2={width}
            y1={y}
            y2={y}
            stroke={colors.line}
            strokeWidth={1}
          />
        ))}
        {geo.bars.map((b) => (
          <Rect
            key={`${b.month}-i`}
            {...b.income}
            rx={3}
            fill={colors.inc}
            opacity={strong(b.selected) ? 1 : 0.5}
          />
        ))}
        {geo.bars.map((b) => (
          <Rect
            key={`${b.month}-e`}
            {...b.expense}
            rx={3}
            fill={colors.exp}
            opacity={strong(b.selected) ? 1 : 0.5}
          />
        ))}
        {geo.bars.map((b) => (
          <SvgText
            key={`${b.month}-l`}
            x={b.labelX}
            y={height - 6}
            fontSize={13}
            fontFamily={fontFamily(locale, b.selected ? 'bold' : 'regular')}
            fill={b.selected ? colors.ink : colors.muted}
            textAnchor="middle"
          >
            {monthLabel(b.month, locale)}
          </SvgText>
        ))}
      </Svg>
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: 8 } });
