import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome6 } from '@expo/vector-icons';
import { Colors } from '../constants/theme';

const tabs = [
  { label: 'Home', href: '/' as const, icon: 'dumbbell', matchPrefixes: [] as string[] },
  { label: 'Planner', href: '/weekly-planner' as const, icon: 'calendar-days', matchPrefixes: ['/weekly-planner', '/day'] },
  { label: 'Account', href: '/profile' as const, icon: 'user', matchPrefixes: ['/profile'] },
];

export default function BottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const currentIndex = tabs.findIndex(
    (tab) =>
      pathname === tab.href ||
      tab.matchPrefixes.some((prefix) => pathname.startsWith(prefix)),
  );
  const activeIndex = currentIndex === -1 ? 0 : currentIndex;
  const safeBottom = insets.bottom || Platform.select({ ios: 20, default: 10 });

  return (
    <View style={[styles.container, { paddingBottom: safeBottom }]}>
      {tabs.map((tab, index) => {
        const isActive = index === activeIndex;
        return (
          <TouchableOpacity
            key={tab.href}
            style={styles.tab}
            activeOpacity={0.75}
            onPress={() => router.replace(tab.href)}
          >
            <FontAwesome6
              name={tab.icon as any}
              size={20}
              color={isActive ? Colors.cobalt : Colors.slate}
              solid={isActive}
            />
            <Text style={[styles.label, isActive && styles.activeLabel]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 10,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 4,
  },
  label: {
    fontSize: 11,
    fontWeight: '500',
    color: Colors.slate,
  },
  activeLabel: {
    color: Colors.cobalt,
    fontWeight: '700',
  },
});
