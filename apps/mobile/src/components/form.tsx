import { dayInMonth, shiftDays } from '@hl/bills';
import type { ComponentProps, ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDay } from '../lib/format';
import { fontFamily } from '../lib/theme/tokens';
import { useErrorText } from '../lib/use-error-text';
import { useApp } from '../providers/app';
import { AppText, Button, MIN_TARGET } from './ui';

export interface Choice {
  id: string;
  label: string;
}

/** Wrapping pills to pick one of a few: an account or a category. */
export function Chips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Choice[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const { colors } = useApp();
  return (
    <View style={styles.group}>
      <AppText weight="bold" size={14} color={colors.muted}>
        {label}
      </AppText>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {options.map((o) => {
          const selected = o.id === value;
          return (
            <Pressable
              key={o.id}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected }}
              onPress={() => onChange(o.id)}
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
                size={14}
                color={selected ? colors.onAccent : colors.ink}
              >
                {o.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Moves a date by day, and with `months` by month too. */
export function DayStepper({
  label,
  value,
  months = false,
  onChange,
}: {
  label: string;
  value: string;
  months?: boolean;
  onChange: (day: string) => void;
}) {
  const { t, locale, colors } = useApp();
  const byMonth = (n: number) =>
    onChange(dayInMonth(value, n, Number(value.slice(8))));
  const names = {
    previousDay: t('mobile.date.previousDay'),
    nextDay: t('mobile.date.nextDay'),
    previousMonth: t('mobile.date.previousMonth'),
    nextMonth: t('mobile.date.nextMonth'),
  };
  return (
    <View style={styles.group}>
      <AppText weight="bold" size={14} color={colors.muted}>
        {label}
      </AppText>
      <View style={styles.date}>
        <Button
          variant="outline"
          label="−"
          accessibilityLabel={`${label}: ${names.previousDay}`}
          onPress={() => onChange(shiftDays(value, -1))}
        />
        <AppText weight="bold" accessibilityLiveRegion="polite">
          {formatDay(value, locale)}
        </AppText>
        <Button
          variant="outline"
          label="+"
          accessibilityLabel={`${label}: ${names.nextDay}`}
          onPress={() => onChange(shiftDays(value, 1))}
        />
      </View>
      {months ? (
        <View style={styles.date}>
          <Button
            variant="outline"
            label={names.previousMonth}
            onPress={() => byMonth(-1)}
          />
          <Button
            variant="outline"
            label={names.nextMonth}
            onPress={() => byMonth(1)}
          />
        </View>
      ) : null}
    </View>
  );
}

/** A full-screen form: fields that scroll, and cancel and save that stay in reach. */
export function FormSheet({
  title,
  intro,
  saveLabel,
  onSave,
  busy,
  error,
  onClose,
  children,
}: {
  title: string;
  intro?: string;
  saveLabel?: string;
  /** Undefined while the fields are not valid. */
  onSave: (() => void) | undefined;
  busy: boolean;
  error?: unknown;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t, colors } = useApp();
  const errorText = useErrorText();
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.sheet, { backgroundColor: colors.bg }]}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.sheetContent}
        >
          <AppText accessibilityRole="header" weight="extrabold" size={20}>
            {title}
          </AppText>
          {intro ? <AppText color={colors.muted}>{intro}</AppText> : null}
          {children}
          {error ? (
            <AppText accessibilityRole="alert" weight="bold" color={colors.exp}>
              {errorText(error)}
            </AppText>
          ) : null}
        </ScrollView>
        <View style={styles.sheetActions}>
          <Button
            variant="outline"
            label={t('common.action.cancel')}
            onPress={onClose}
          />
          <View style={styles.grow}>
            <Button
              label={saveLabel ?? t('common.action.save')}
              disabled={!onSave || busy}
              onPress={() => onSave?.()}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function TextField({
  label,
  hint,
  onChange,
  ...input
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (text: string) => void;
} & Pick<ComponentProps<typeof TextInput>, 'maxLength' | 'keyboardType'>) {
  const { locale, colors } = useApp();
  return (
    <View style={styles.group}>
      <AppText weight="bold" size={14} color={colors.muted}>
        {label}
      </AppText>
      <TextInput
        {...input}
        accessibilityLabel={label}
        accessibilityHint={hint}
        onChangeText={onChange}
        style={[
          styles.input,
          {
            borderColor: colors.line,
            backgroundColor: colors.card,
            color: colors.ink,
            fontFamily: fontFamily(locale, 'regular'),
          },
        ]}
      />
      {hint ? (
        <AppText size={13} color={colors.muted}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  sheetContent: { padding: 16, gap: 14 },
  sheetActions: { flexDirection: 'row', gap: 10, padding: 16 },
  grow: { flex: 1 },
  group: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: MIN_TARGET,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  date: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  input: {
    minHeight: MIN_TARGET,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 16,
  },
});
