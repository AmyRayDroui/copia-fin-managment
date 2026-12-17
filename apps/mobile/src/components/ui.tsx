import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { fontFamily, type Weight } from '../lib/theme/tokens';
import { useApp, useT, useTheme } from '../providers/app';

/** Touch targets are at least 44pt (iOS HIG / WCAG 2.5.8). */
export const MIN_TARGET = 44;

/** Text in the Garden type: Nunito for English, Heebo for Hebrew. Scales with the system text size. */
export function AppText({
  weight = 'regular',
  size = 16,
  color,
  style,
  ...props
}: TextProps & { weight?: Weight; size?: number; color?: string }) {
  const { locale, colors } = useApp();
  return (
    <Text
      maxFontSizeMultiplier={1.6}
      {...props}
      style={[
        {
          fontFamily: fontFamily(locale, weight),
          fontSize: size,
          color: color ?? colors.ink,
        },
        style,
      ]}
    />
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.line },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled,
  accessibilityLabel,
  variant = 'solid',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  variant?: 'solid' | 'outline';
}) {
  const colors = useTheme();
  const solid = variant === 'solid';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: solid ? colors.accent : 'transparent',
          borderColor: colors.accent,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      <AppText
        weight="bold"
        color={solid ? colors.onAccent : colors.accent}
        style={styles.buttonText}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

/** A one-of-N control (language, theme, shape): a radio group of pills. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const colors = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.segmented, { backgroundColor: colors.soft }]}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            style={[
              styles.segment,
              selected && { backgroundColor: colors.accent },
            ]}
          >
            <AppText
              weight="bold"
              size={14}
              color={selected ? colors.onAccent : colors.ink}
            >
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Failure state: the message (mapped from the API's error code) and a way to retry. */
export function ErrorBox({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const t = useT();
  return (
    <Card style={styles.errorBox}>
      <AppText accessibilityRole="alert">{message}</AppText>
      <Button label={t('common.state.retry')} onPress={onRetry} />
    </Card>
  );
}

/** Loading placeholder block. */
export function Skeleton({ height }: { height: number }) {
  const colors = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.skeleton, { height, backgroundColor: colors.soft }]}
    />
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: 1, padding: 16 },
  button: {
    minHeight: MIN_TARGET,
    borderRadius: 999,
    borderWidth: 1.5,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { textAlign: 'center' },
  segmented: { flexDirection: 'row', borderRadius: 999, padding: 3 },
  segment: {
    flex: 1,
    minHeight: MIN_TARGET,
    borderRadius: 999,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: { gap: 12, alignItems: 'flex-start' },
  skeleton: { borderRadius: 20 },
});
