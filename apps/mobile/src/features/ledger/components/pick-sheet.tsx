import type { ReactNode } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, MIN_TARGET } from '../../../components/ui';
import { useApp } from '../../../providers/app';

export interface PickOption<T> {
  key: string;
  label: string;
  value: T;
  selected?: boolean;
}

/** Bottom sheet that picks one of a list, with room for one more action below it. */
export function PickSheet<T>({
  visible,
  title,
  subtitle,
  options,
  onPick,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle: string;
  options: PickOption<T>[];
  onPick: (value: T) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t, colors } = useApp();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.backdrop}
        accessibilityRole="button"
        accessibilityLabel={t('mobile.transactions.close')}
        onPress={onClose}
      />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <AppText accessibilityRole="header" weight="extrabold" size={18}>
          {title}
        </AppText>
        <AppText color={colors.muted}>{subtitle}</AppText>
        <FlatList
          data={options}
          keyExtractor={(o) => o.key}
          renderItem={({ item }) => {
            const selected = Boolean(item.selected);
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={item.label}
                onPress={() => onPick(item.value)}
                style={[
                  styles.option,
                  { borderColor: colors.line },
                  selected && { backgroundColor: colors.soft },
                ]}
              >
                <AppText weight={selected ? 'bold' : 'regular'}>
                  {item.label}
                </AppText>
              </Pressable>
            );
          }}
        />
        {children}
        <Button
          variant="outline"
          label={t('common.action.cancel')}
          onPress={onClose}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#00000066' },
  sheet: {
    maxHeight: '70%',
    borderTopStartRadius: 24,
    borderTopEndRadius: 24,
    padding: 16,
    gap: 8,
  },
  option: {
    minHeight: MIN_TARGET,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
