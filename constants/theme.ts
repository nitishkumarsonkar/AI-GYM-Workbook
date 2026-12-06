import { Platform, StyleSheet } from 'react-native';

export const Colors = {
  // Core Canvas & Surfaces
  canvas: '#FFFCEF',
  surface: '#FFFFFF',
  navy: '#25385B',
  slate: '#56617C',
  cobalt: '#3252F4',
  periwinkle: '#C7D0F7',
  heroGradient: ['#C9D3F7', '#E7DFF5', '#FFF7DE'] as const,

  // Borders & Dividers
  border: 'rgba(37, 56, 91, 0.10)',
  borderStrong: 'rgba(37, 56, 91, 0.14)',
  divider: 'rgba(37, 56, 91, 0.08)',
  highlightBorder: 'rgba(50, 82, 244, 0.30)',

  // Tinted Fills
  tintSubtle: 'rgba(37, 56, 91, 0.05)',
  cobaltTint: 'rgba(50, 82, 244, 0.08)',
  cobaltTintRow: 'rgba(50, 82, 244, 0.06)',
  navyDividerLight: 'rgba(255, 255, 255, 0.70)',

  // Semantic Status
  success: '#16A34A',
  successTint: 'rgba(22, 163, 74, 0.10)',
  warning: '#D97706',
  warningTint: 'rgba(217, 119, 6, 0.10)',
  danger: '#DC2626',
  dangerTint: 'rgba(220, 38, 38, 0.10)',
  white: '#FFFFFF',
};

export const Radii = {
  card: 24,
  tile: 12,
  pill: 8,
  full: 999,
} as const;

export const Spacing = {
  screenX: 20,
  sectionGap: 20,
  cardPad: 20,
  heroPad: 24,
  bottomClearance: 112,
} as const;

export const Typography = StyleSheet.create({
  heroDisplay: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '700',
    color: Colors.navy,
    fontVariant: ['tabular-nums'],
  },
  screenTitle: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    color: Colors.navy,
  },
  metricDisplay: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    color: Colors.navy,
    fontVariant: ['tabular-nums'],
  },
  cardTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.navy,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
    color: Colors.navy,
  },
  bodyMuted: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400',
    color: Colors.slate,
  },
  sectionLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.slate,
    textTransform: 'uppercase',
    letterSpacing: 0.9,
  },
  micro: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.slate,
  },
});

export const SharedStyles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  scrollContent: {
    paddingHorizontal: Spacing.screenX,
    paddingTop: 12,
    paddingBottom: Spacing.bottomClearance,
  },
  surfaceCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tile: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  ctaShadow: Platform.select({
    ios: {
      shadowColor: Colors.cobalt,
      shadowOpacity: 0.28,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
    },
    android: {
      elevation: 6,
    },
    default: {
      shadowColor: Colors.cobalt,
      shadowOpacity: 0.28,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
    },
  }) as object,
});
