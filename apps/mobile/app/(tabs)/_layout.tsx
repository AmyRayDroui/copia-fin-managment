import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { LiveUpdates } from '../../src/components/live-updates';
import { BillReminders } from '../../src/features/bills/components/bill-reminders';
import { fontFamily } from '../../src/lib/theme/tokens';
import { useApp } from '../../src/providers/app';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const screens: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'common.nav.dashboard', icon: 'pie-chart' },
  { name: 'transactions', title: 'common.nav.transactions', icon: 'list' },
  { name: 'bills', title: 'common.nav.bills', icon: 'receipt' },
  { name: 'net-worth', title: 'common.nav.networth', icon: 'trending-up' },
  { name: 'settings', title: 'common.nav.settings', icon: 'settings' },
];

export default function TabsLayout() {
  const { t, colors, locale } = useApp();
  return (
    <>
      <LiveUpdates />
      <BillReminders />
      <Tabs
        screenOptions={{
          sceneStyle: { backgroundColor: colors.bg },
          headerStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: fontFamily(locale, 'extrabold') },
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.muted,
          tabBarStyle: {
            backgroundColor: colors.card,
            borderTopColor: colors.line,
          },
          tabBarLabelStyle: { fontFamily: fontFamily(locale, 'bold') },
        }}
      >
        {screens.map((s) => (
          <Tabs.Screen
            key={s.name}
            name={s.name}
            options={{
              title: t(s.title),
              tabBarAccessibilityLabel: t(s.title),
              tabBarIcon: ({ color, size }) => (
                <Ionicons name={s.icon} color={color as string} size={size} />
              ),
            }}
          />
        ))}
      </Tabs>
    </>
  );
}
