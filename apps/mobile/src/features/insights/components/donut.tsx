import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../../../providers/app';
import { arcs, geometry, type Arc } from '../lib/pie';
import { MAX_SLICES, type Slice } from '../lib/slices';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SIZE = 220;
const STAGGER_MS = 70;
const DRAW_MS = 800;
const g = geometry('donut');

/** One palette colour's arc: sweeps in (staggered) on first load and morphs when the data changes. */
function Segment({
  index,
  arc,
  color,
  dimmed,
  intro,
}: {
  index: number;
  arc: Arc | undefined;
  color: string;
  dimmed: boolean;
  intro: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const dash = useSharedValue(0);
  const offset = useSharedValue(0);
  const targetDash = arc?.dash ?? 0;
  const targetOffset = arc?.offset ?? 0;
  useEffect(() => {
    const config = {
      duration: reduceMotion ? 0 : DRAW_MS,
      easing: Easing.out(Easing.cubic),
    };
    const delay = reduceMotion || !intro ? 0 : index * STAGGER_MS;
    dash.value = withDelay(delay, withTiming(targetDash, config));
    offset.value = withDelay(delay, withTiming(targetOffset, config));
    // `intro` only matters for the first run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetDash, targetOffset, reduceMotion]);
  const props = useAnimatedProps(() => ({
    strokeDasharray: `${dash.value} ${g.circumference - dash.value}`,
    strokeDashoffset: offset.value,
  }));
  return (
    <AnimatedCircle
      cx={100}
      cy={100}
      r={g.r}
      stroke={color}
      strokeWidth={g.strokeWidth}
      fill="none"
      opacity={dimmed ? 0.3 : 1}
      // Start at 12 o'clock, like the web chart.
      rotation={-90}
      origin="100, 100"
      animatedProps={props}
    />
  );
}

/**
 * The donut of category spending. Six fixed circles (one per palette colour) whose dash length and
 * offset animate, so a month change morphs the ring instead of redrawing it; Reduce Motion makes the
 * change instant. `label` describes the whole chart for screen readers (the legend repeats it).
 */
export function Donut({
  slices,
  active,
  label,
  center,
}: {
  slices: Slice[];
  active: string | null;
  label: string;
  center: ReactNode;
}) {
  const colors = useTheme();
  const drawn = arcs(
    slices.map((s) => s.amount),
    'donut',
  );
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);
  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      <Svg width={SIZE} height={SIZE} viewBox="0 0 200 200">
        {Array.from({ length: MAX_SLICES }, (_, i) => (
          <Segment
            key={i}
            index={i}
            arc={drawn[i]}
            color={colors.c[i]!}
            dimmed={active !== null && slices[i]?.key !== active}
            intro={first.current}
          />
        ))}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        {center}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: SIZE, height: SIZE, alignSelf: 'center' },
  center: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 50,
  },
});
