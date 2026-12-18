import { Tabs } from 'expo-router';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName, color } from '../../components/ui';
import { useSession } from '../../session';
import { useTravelMode } from '../../travel-mode';
import { useWorkMode } from '../../work-mode';

const tabs = [
  { name: 'index', title: 'Daybook', icon: 'book-outline' },
  { name: 'circles', title: 'Circles', icon: 'people-outline' },
  { name: 'inbox', title: 'Inbox', icon: 'mail-outline' },
  { name: 'account', title: 'You', icon: 'person-circle-outline' },
] as const satisfies { name: string; title: string; icon: IconName }[];

export default function TabLayout() {
  const { employee } = useSession();
  const { mode } = useWorkMode();
  const { travelActive, palette } = useTravelMode();
  const accent = travelActive && mode === 'personal' && !employee ? palette.accent : color.violet;
  const mist = travelActive && mode === 'personal' && !employee ? palette.mist : color.lilac;
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const visibleTabs = tabs.map(tab => {
    if (mode !== 'work') return tab;
    if (employee && tab.name === 'index') return { ...tab, title:'Commute', icon:'route-outline' as const };
    if (employee && tab.name === 'circles') return { ...tab, title:'My shift', icon:'briefcase-outline' as const };
    if (tab.name === 'index') return { ...tab, title: 'Journeys', icon: 'route-outline' as const };
    if (tab.name === 'circles') return { ...tab, title: 'Teams' };
    return tab;
  });
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: accent,
      tabBarInactiveTintColor: color.muted,
      tabBarLabelPosition: 'below-icon',
      tabBarStyle: [styles.bar, { height: 72 + bottom + Math.max(0, fontScale - 1) * 20 }],
      tabBarIconStyle: styles.iconSlot,
    }}>
      {visibleTabs.map(tab => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarAccessibilityLabel: tab.title,
            tabBarIcon: ({ focused }) => (
              <View style={[styles.icon, focused && { backgroundColor: mist }]}><Icon name={tab.icon} tint={focused ? accent : color.muted} size={21} /></View>
            ),
            tabBarLabel: ({ color: tint }) => <Text style={[styles.label, { color: tint }]}>{tab.title}</Text>,
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: color.paper, borderTopColor: color.line, paddingTop: 4 },
  iconSlot: { width: 44, height: 29, marginBottom: 3 },
  icon: { width: 44, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: color.lilac },
  label: { fontFamily: 'DMSans_700Bold', fontSize: 12, lineHeight: 17, textAlign: 'center' },
});
