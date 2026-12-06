import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
  ActivityIndicator,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { FontAwesome6 } from '@expo/vector-icons';
import { Colors, Radii, SharedStyles, Typography } from '../../constants/theme';

// ─── Hero Gradient Card ───────────────────────────────────────────────────────

type HeroGradientCardProps = {
  children: React.ReactNode;
  footer?: React.ReactNode;
  style?: ViewStyle;
};

export function HeroGradientCard({ children, footer, style }: HeroGradientCardProps) {
  return (
    <LinearGradient
      colors={[...Colors.heroGradient]}
      locations={[0, 0.55, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0.85, y: 1 }}
      style={[styles.heroCard, style]}
    >
      <View>{children}</View>
      {footer ? <View style={styles.heroFooter}>{footer}</View> : null}
    </LinearGradient>
  );
}

// ─── 3-Column Stats Strip ─────────────────────────────────────────────────────

export type StatItem = {
  icon: string;
  value: string | number;
  label: string;
  accent?: boolean;
};

export function StatsStrip({ items, style }: { items: StatItem[]; style?: ViewStyle }) {
  return (
    <View style={[styles.statsStrip, style]}>
      {items.map((item, index) => (
        <View
          key={item.label}
          style={[
            styles.statCol,
            index < items.length - 1 && styles.statColDivider,
          ]}
        >
          <FontAwesome6
            name={item.icon as any}
            size={16}
            color={item.accent ? Colors.cobalt : Colors.navy}
            style={styles.statIcon}
          />
          <Text style={[styles.statValue, item.accent && { color: Colors.cobalt }]}>
            {item.value}
          </Text>
          <Text style={styles.statLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

// ─── Section Header Label ─────────────────────────────────────────────────────

export function SectionLabel({
  children,
  style,
}: {
  children: string;
  style?: ViewStyle;
}) {
  return <Text style={[Typography.sectionLabel, styles.sectionLabel, style]}>{children}</Text>;
}

// ─── Dark Navy Alert / Notice Banner ──────────────────────────────────────────

type DarkBannerProps = {
  icon?: string;
  text: string;
  onPress?: () => void;
  style?: ViewStyle;
};

export function DarkBanner({ icon = 'triangle-exclamation', text, onPress, style }: DarkBannerProps) {
  const content = (
    <View style={[styles.darkBanner, style]}>
      <FontAwesome6 name={icon as any} size={15} color={Colors.white} />
      <Text style={styles.darkBannerText} numberOfLines={2}>
        {text}
      </Text>
      {onPress ? (
        <FontAwesome6 name="chevron-right" size={12} color={Colors.navyDividerLight} />
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.85}>
        {content}
      </TouchableOpacity>
    );
  }
  return content;
}

// ─── Segmented Control ────────────────────────────────────────────────────────

type SegmentedOption<T extends string> = {
  key: T;
  label: string;
};

type SegmentedControlProps<T extends string> = {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: ViewStyle;
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: SegmentedControlProps<T>) {
  return (
    <View style={[styles.segmentedTrack, style]}>
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <TouchableOpacity
            key={opt.key}
            style={[styles.segmentedPill, active && styles.segmentedPillActive]}
            onPress={() => onChange(opt.key)}
            activeOpacity={0.8}
          >
            <Text style={[styles.segmentedText, active && styles.segmentedTextActive]}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ─── Primary Cobalt CTA Button ────────────────────────────────────────────────

type PrimaryButtonProps = {
  label: string;
  onPress: () => void;
  iconRight?: string;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
};

export function PrimaryButton({
  label,
  onPress,
  iconRight,
  loading,
  disabled,
  style,
}: PrimaryButtonProps) {
  return (
    <TouchableOpacity
      style={[styles.primaryButton, (disabled || loading) && { opacity: 0.65 }, style]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator color={Colors.white} />
      ) : (
        <View style={styles.primaryButtonInner}>
          <Text style={styles.primaryButtonText}>{label}</Text>
          {iconRight ? (
            <FontAwesome6 name={iconRight as any} size={14} color={Colors.white} />
          ) : null}
        </View>
      )}
    </TouchableOpacity>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: Radii.card,
    padding: 24,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  heroFooter: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(37, 56, 91, 0.12)',
  },
  statsStrip: {
    ...SharedStyles.surfaceCard,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  statColDivider: {
    borderRightWidth: 1,
    borderRightColor: Colors.divider,
  },
  statIcon: {
    marginBottom: 6,
  },
  statValue: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.navy,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.slate,
    marginTop: 2,
  },
  sectionLabel: {
    marginBottom: 10,
  },
  darkBanner: {
    backgroundColor: Colors.navy,
    borderRadius: Radii.tile,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  darkBannerText: {
    flex: 1,
    color: Colors.white,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    padding: 4,
    gap: 4,
  },
  segmentedPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedPillActive: {
    backgroundColor: Colors.cobalt,
  },
  segmentedText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.slate,
  },
  segmentedTextActive: {
    color: Colors.white,
    fontWeight: '700',
  },
  primaryButton: {
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.tile,
    minHeight: 50,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    ...SharedStyles.ctaShadow,
  },
  primaryButtonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  primaryButtonText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
});
