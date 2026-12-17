import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { AppText } from '../../../components/ui';
import { formatMoney } from '../../../lib/format';
import { useApp } from '../../../providers/app';
import { budgetStatus } from '../lib/status';

/** Planned-vs-actual bar plus its "X left · Y budget" line, for one category row. */
export function BudgetBar({
  planned,
  actual,
  color,
}: {
  planned: number | null;
  actual: number;
  /** Palette index of the category's chart colour. */
  color: number;
}) {
  const { t, locale, colors } = useApp();
  const reduceMotion = useReducedMotion();
  const status = budgetStatus(planned, actual);
  const target = status.kind === 'none' ? 0 : status.progress;
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(target, {
      duration: reduceMotion ? 0 : 600,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress, target, reduceMotion]);
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  const money = (v: number) => formatMoney(v, locale);
  const text =
    status.kind === 'none'
      ? t('budgeting.dashboard.none')
      : t(`budgeting.dashboard.${status.kind}`, {
          amount: money(status.amount),
          planned: money(status.planned),
        });
  return (
    <View accessible accessibilityLabel={text}>
      <View style={[styles.track, { backgroundColor: colors.soft }]}>
        <Animated.View
          style={[
            styles.fill,
            fill,
            {
              backgroundColor:
                status.kind === 'over' ? colors.exp : colors.c[color],
            },
          ]}
        />
      </View>
      <AppText
        size={12}
        weight={status.kind === 'over' ? 'bold' : 'regular'}
        color={status.kind === 'over' ? colors.exp : colors.muted}
      >
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 7, borderRadius: 4, marginVertical: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
});
