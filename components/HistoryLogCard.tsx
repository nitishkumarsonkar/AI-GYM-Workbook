import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Link } from "expo-router";
import { FontAwesome6 } from "@expo/vector-icons";
import { Colors, Radii, SharedStyles } from "../constants/theme";
import { Exercise, IntensityLevel, WorkoutLog } from "../app/types";
import {
  formatSetRowValues,
  summarizeSetMetrics,
} from "../app/utils/historySummary";

export interface HistoryLogItem extends WorkoutLog {
  exerciseDetails?: Exercise;
}

type HistoryLogCardProps = {
  log: HistoryLogItem;
  isExpanded: boolean;
  selectionMode: boolean;
  isSelected: boolean;
  onToggleExpand: (logId: string) => void;
  onToggleSelect: (logId: string) => void;
};

const INTENSITY_STYLES: Record<
  IntensityLevel,
  { badge: object; text: object }
> = {
  low: {
    badge: { backgroundColor: Colors.successTint },
    text: { color: Colors.success },
  },
  moderate: {
    badge: { backgroundColor: Colors.warningTint },
    text: { color: Colors.warning },
  },
  high: {
    badge: { backgroundColor: Colors.dangerTint },
    text: { color: Colors.danger },
  },
};

/**
 * Displays a history exercise card with a compact summary by default.
 * Tapping the card expands/collapses the full row-per-set details (sets, weight, reps)
 * and a link to the exercise guide; in selectionMode, tapping toggles batch selection.
 */
export default function HistoryLogCard({
  log,
  isExpanded,
  selectionMode,
  isSelected,
  onToggleExpand,
  onToggleSelect,
}: HistoryLogCardProps) {
  const isPending = log.id.startsWith("pending-");
  const exerciseTitle =
    log.exerciseDetails?.name || `Exercise #${log.exercise_id}`;
  const hasSetsData = Boolean(log.sets_data && log.sets_data.length > 0);
  const summary = hasSetsData ? summarizeSetMetrics(log.sets_data!) : null;
  const intensityStyle = log.intensity
    ? INTENSITY_STYLES[log.intensity]
    : null;

  const handleCardPress = () => {
    if (selectionMode) {
      onToggleSelect(log.id);
    } else {
      onToggleExpand(log.id);
    }
  };

  const compactSummaryText =
    hasSetsData && summary
      ? [
          `${summary.totalSets} ${summary.totalSets === 1 ? "set" : "sets"}`,
          summary.totalReps !== null ? `${summary.totalReps} reps` : null,
          summary.totalVolumeKg !== null
            ? `${summary.totalVolumeKg.toLocaleString()} kg vol`
            : null,
        ]
          .filter(Boolean)
          .join("  ·  ")
      : `Sets: ${log.sets ?? (log.exerciseDetails?.sets || "—")}  ·  Weight: —  ·  Reps: ${log.reps ?? "—"}`;

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={handleCardPress}
      accessibilityRole={selectionMode ? "checkbox" : "button"}
      accessibilityState={
        selectionMode ? { checked: isSelected } : { expanded: isExpanded }
      }
      accessibilityLabel={
        selectionMode
          ? `Select ${exerciseTitle}`
          : `${exerciseTitle}, ${compactSummaryText}. Tap to ${isExpanded ? "hide" : "show"} set details`
      }
      style={[
        styles.logCard,
        selectionMode && isSelected && styles.logCardSelected,
      ]}
    >
      {/* Compact Header */}
      <View style={styles.cardHeaderRow}>
        {selectionMode ? (
          <View
            style={[styles.checkbox, isSelected && styles.checkboxSelected]}
          >
            {isSelected ? (
              <FontAwesome6 name="check" size={11} color={Colors.white} />
            ) : null}
          </View>
        ) : null}

        <View style={styles.titleBlock}>
          <Text style={styles.exerciseName} numberOfLines={2}>
            {exerciseTitle}
          </Text>
          <Text style={styles.compactSummary} numberOfLines={1}>
            {compactSummaryText}
          </Text>
        </View>

        <View style={styles.badgesRow}>
          {isPending ? (
            <View style={styles.pendingBadge}>
              <Text style={styles.pendingBadgeText}>Pending Sync</Text>
            </View>
          ) : null}

          {intensityStyle && log.intensity ? (
            <View style={[styles.intensityBadge, intensityStyle.badge]}>
              <Text style={[styles.intensityText, intensityStyle.text]}>
                {log.intensity}
              </Text>
            </View>
          ) : null}

          {!selectionMode ? (
            <View style={styles.expandIconWrap}>
              <FontAwesome6
                name={isExpanded ? "chevron-up" : "chevron-down"}
                size={12}
                color={Colors.cobalt}
              />
            </View>
          ) : null}
        </View>
      </View>

      {/* Expanded Set / Weight / Reps Details */}
      {isExpanded && !selectionMode ? (
        <View style={styles.expandedBody}>
          {hasSetsData && log.sets_data ? (
            <View style={styles.setsSection}>
              {log.sets_data.map((row, sIdx) => {
                const { setLabel, weightLabel } = formatSetRowValues(row);
                const repsValue = (row.reps ?? "").trim() || "—";
                const isLast = sIdx === log.sets_data!.length - 1;
                return (
                  <View
                    key={`${log.id}-set-${sIdx}`}
                    style={[styles.setRow, !isLast && styles.setRowDivider]}
                  >
                    <View style={styles.setBadge}>
                      <Text style={styles.setBadgeText}>{setLabel}</Text>
                    </View>
                    <Text style={styles.setMetricLabel}>
                      Weight:{" "}
                      <Text style={styles.setMetricText}>{weightLabel}</Text>
                    </Text>
                    <Text style={styles.setMetricDivider}>·</Text>
                    <Text style={styles.setMetricLabel}>
                      Reps:{" "}
                      <Text style={styles.setMetricText}>{repsValue}</Text>
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.legacySection}>
              <Text style={styles.legacyNote}>
                Per-set weight & rep details were not saved for this older log.
                To record per-set details for today, swipe left to delete and
                re-log from Today&apos;s Workout.
              </Text>
            </View>
          )}

          <View style={styles.expandedFooter}>
            <Link href={`/exercise/${log.exercise_id}`} asChild>
              <TouchableOpacity
                style={styles.guideLinkBtn}
                activeOpacity={0.75}
                accessibilityRole="link"
                accessibilityLabel={`View exercise guide for ${exerciseTitle}`}
              >
                <Text style={styles.guideLinkText}>View Exercise Guide</Text>
                <FontAwesome6
                  name="chevron-right"
                  size={10}
                  color={Colors.cobalt}
                />
              </TouchableOpacity>
            </Link>
          </View>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  logCard: {
    ...SharedStyles.surfaceCard,
    padding: 14,
  },
  logCardSelected: {
    borderColor: Colors.cobalt,
    backgroundColor: Colors.cobaltTintRow,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxSelected: {
    backgroundColor: Colors.cobalt,
    borderColor: Colors.cobalt,
  },
  titleBlock: {
    flex: 1,
    gap: 3,
  },
  exerciseName: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.navy,
    textTransform: "capitalize",
  },
  compactSummary: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.slate,
    fontVariant: ["tabular-nums"],
  },
  badgesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pendingBadge: {
    backgroundColor: Colors.warningTint,
    borderRadius: Radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pendingBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    color: Colors.warning,
  },
  intensityBadge: {
    borderRadius: Radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  intensityText: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  expandIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.cobaltTint,
    alignItems: "center",
    justifyContent: "center",
  },
  expandedBody: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  setsSection: {
    gap: 2,
  },
  setRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    gap: 8,
  },
  setRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  setBadge: {
    backgroundColor: Colors.tintSubtle,
    borderRadius: Radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    minWidth: 52,
    alignItems: "center",
  },
  setBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.navy,
    fontVariant: ["tabular-nums"],
  },
  setMetricLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: Colors.slate,
    fontVariant: ["tabular-nums"],
  },
  setMetricText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.navy,
    fontVariant: ["tabular-nums"],
  },
  setMetricDivider: {
    fontSize: 13,
    color: Colors.slate,
  },
  legacySection: {
    gap: 4,
    paddingVertical: 4,
  },
  legacyRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  legacyMetric: {
    fontSize: 13,
    color: Colors.slate,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  legacyValue: {
    color: Colors.navy,
    fontWeight: "600",
  },
  legacyNote: {
    fontSize: 11,
    color: Colors.slate,
    fontWeight: "500",
  },
  expandedFooter: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  guideLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    backgroundColor: Colors.cobaltTint,
  },
  guideLinkText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.cobalt,
  },
});
