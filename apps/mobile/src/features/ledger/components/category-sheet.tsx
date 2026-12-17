import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, MIN_TARGET } from '../../../components/ui';
import { useApp } from '../../../providers/app';

export interface CategoryOption {
  id: string;
  label: string;
}

/** Bottom sheet that picks a category for one transaction (or "Uncategorized"). */
export function CategorySheet({
  visible,
  title,
  current,
  options,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  current: string | null;
  options: CategoryOption[];
  onPick: (categoryId: string | null) => void;
  onClose: () => void;
}) {
  const { t, colors } = useApp();
  const all: { id: string | null; label: string }[] = [
    { id: null, label: t('ledger.categories.uncategorized') },
    ...options,
  ];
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
          {t('mobile.transactions.pickCategory')}
        </AppText>
        <AppText color={colors.muted} numberOfLines={1}>
          {title}
        </AppText>
        <FlatList
          data={all}
          keyExtractor={(o) => o.id ?? 'none'}
          renderItem={({ item }) => {
            const selected = item.id === current;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={item.label}
                onPress={() => onPick(item.id)}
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
