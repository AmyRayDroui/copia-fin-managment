import { useEffect, useRef } from 'react';
import {
  FlatList,
  I18nManager,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { AppText, MIN_TARGET } from '../../../components/ui';
import { monthLabel, monthYear } from '../../../lib/format';
import { useApp } from '../../../providers/app';
import { clampIndex, stepIndex } from '../lib/carousel';

const CHIP_WIDTH = 92;
const GAP = 8;
const STEP = CHIP_WIDTH + GAP;

/**
 * The month shown on the dashboard, as a horizontal carousel of chips that snap to the centre, with
 * previous/next buttons. The months run oldest-first in the reading direction; React Native mirrors
 * the list itself under RTL, so indexes mean the same in both languages.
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
  const { t, locale, colors } = useApp();
  const list = useRef<FlatList<string>>(null);
  const index = clampIndex(months.indexOf(value), months.length);

  useEffect(() => {
    list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
  }, [index]);

  const go = (action: 'increment' | 'decrement') =>
    onChange(months[stepIndex(index, action, months.length)]!);
  // Chevrons point along the reading direction.
  const flip = { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] };

  const arrow = (action: 'increment' | 'decrement', glyph: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(
        action === 'increment'
          ? 'insights.dashboard.nextMonth'
          : 'insights.dashboard.previousMonth',
      )}
      accessibilityState={{
        disabled:
          action === 'increment' ? index === months.length - 1 : index === 0,
      }}
      onPress={() => go(action)}
      style={[styles.arrow, { backgroundColor: colors.soft }]}
    >
      <AppText weight="extrabold" size={22} style={flip}>
        {glyph}
      </AppText>
    </Pressable>
  );

  return (
    <View style={styles.row} accessibilityLabel={t('insights.dashboard.month')}>
      {arrow('decrement', '‹')}
      <FlatList
        ref={list}
        style={styles.list}
        data={months}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyExtractor={(m) => m}
        initialScrollIndex={index}
        getItemLayout={(_, i) => ({ length: STEP, offset: STEP * i, index: i })}
        snapToInterval={STEP}
        decelerationRate="fast"
        onScrollToIndexFailed={() => {}}
        renderItem={({ item }) => {
          const selected = item === value;
          const label = t('mobile.dashboard.monthChip', {
            month: monthLabel(item, locale),
            year: monthYear(item, locale),
          });
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => onChange(item)}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.accent : colors.card,
                  borderColor: selected ? colors.accent : colors.line,
                },
              ]}
            >
              <AppText
                weight="bold"
                size={15}
                color={selected ? colors.onAccent : colors.ink}
              >
                {monthLabel(item, locale)}
              </AppText>
              <AppText
                size={12}
                color={selected ? colors.onAccent : colors.muted}
              >
                {monthYear(item, locale)}
              </AppText>
            </Pressable>
          );
        }}
      />
      {arrow('increment', '›')}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  list: { flex: 1 },
  arrow: {
    width: MIN_TARGET,
    height: MIN_TARGET,
    borderRadius: MIN_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    width: CHIP_WIDTH,
    minHeight: MIN_TARGET + 8,
    marginEnd: GAP,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
