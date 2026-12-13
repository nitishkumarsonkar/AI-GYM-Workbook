import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
} from "react-native";
import { Stack, useRouter } from "expo-router";
import { FontAwesome6 } from "@expo/vector-icons";
import { useWorkout } from "../context/WorkoutContext";
import { isRestFocus } from "./types";
import { Colors, Radii, SharedStyles } from "../constants/theme";
import DayFocusPickerModal from "../components/DayFocusPickerModal";

const DAYS_ORDER = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export default function WeeklyPlannerScreen() {
  const router = useRouter();
  const {
    state,
    getExercisesByIds,
    isExerciseLoggedToday,
    getDayFocus,
    updateDayFocus,
  } = useWorkout();
  const [editingDay, setEditingDay] = useState<string | null>(null);
  const todayName = new Date().toLocaleDateString("en-US", { weekday: "long" });

  const weeklyStats = useMemo(() => {
    let totalExercises = 0;
    let activeDays = 0;
    DAYS_ORDER.forEach((day) => {
      const count = (state.dayPlan[day] || []).length;
      if (count > 0) {
        totalExercises += count;
        activeDays++;
      }
    });
    return { totalExercises, activeDays };
  }, [state.dayPlan]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
    >
      <Stack.Screen
        options={{
          title: "",
          headerStyle: { backgroundColor: Colors.canvas },
          headerShadowVisible: false,
          headerTintColor: Colors.cobalt,
        }}
      />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Weekly Plan</Text>
        <View style={styles.headerPills}>
          <View style={styles.activePill}>
            <Text style={styles.activePillText}>{weeklyStats.activeDays} active days</Text>
          </View>
          <View style={styles.exercisesPill}>
            <Text style={styles.exercisesPillText}>{weeklyStats.totalExercises} exercises</Text>
          </View>
        </View>
      </View>

      <View style={styles.list}>
        {DAYS_ORDER.map((day) => {
          const exercises = getExercisesByIds(state.dayPlan[day] || []);
          const isToday = day === todayName;
          const focus = getDayFocus(day);
          const isRest = exercises.length === 0 && isRestFocus(focus);

          if (isToday) {
            const loggedTodayCount = exercises.filter((ex) =>
              isExerciseLoggedToday(ex.id),
            ).length;
            const allLogged =
              exercises.length > 0 && loggedTodayCount === exercises.length;

            return (
              <TouchableOpacity
                key={day}
                activeOpacity={0.85}
                onPress={() => router.push(`/day/${day}`)}
                style={[styles.card, styles.cardToday]}
              >
                <View style={styles.todayCardContentRow}>
                  <View style={styles.todayCardLeft}>
                    <View style={styles.todayBadgeRow}>
                      <View style={styles.todayBadge}>
                        <Text style={styles.todayBadgeText}>TODAY</Text>
                      </View>
                      {exercises.length > 0 ? (
                        <View
                          style={[
                            styles.todayLoggedPill,
                            allLogged && styles.todayLoggedPillComplete,
                          ]}
                        >
                          <Text style={styles.todayLoggedPillText}>
                            {allLogged
                              ? "All logged ✓"
                              : `${loggedTodayCount}/${exercises.length} logged`}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.todayDayName}>{day}</Text>
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        setEditingDay(day);
                      }}
                      style={styles.todayFocusPill}
                      accessibilityRole="button"
                      accessibilityLabel={`Change ${day} focus, currently ${focus}`}
                    >
                      <Text style={styles.todayFocusText}>{focus}</Text>
                      <FontAwesome6
                        name="pen"
                        size={10}
                        color="rgba(255,255,255,0.78)"
                      />
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                    <Text style={styles.todayStartText}>
                      {allLogged ? "VIEW / LOGGED ✓ →" : "OPEN & LOG TODAY →"}
                    </Text>
                  </View>
                  <View style={styles.todayCardRight}>
                    <Text style={styles.todayCountNum}>{exercises.length}</Text>
                    <Text style={styles.todayCountLabel}>exercises</Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          }

          return (
            <TouchableOpacity
              key={day}
              activeOpacity={0.8}
              onPress={() => router.push(`/day/${day}`)}
              style={[
                styles.card,
                isRest ? styles.cardRest : styles.cardActive,
              ]}
            >
              <View style={styles.cardContent}>
                <View style={styles.cardHeader}>
                  <View style={styles.dayContainer}>
                    <View style={[styles.statusDot, isRest ? styles.dotRest : styles.dotActive]} />
                    <Text style={styles.dayName}>{day}</Text>
                  </View>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      setEditingDay(day);
                    }}
                    style={styles.focusBadge}
                    accessibilityRole="button"
                    accessibilityLabel={`Change ${day} focus, currently ${focus}`}
                  >
                    <Text style={styles.focusText}>{focus}</Text>
                    <FontAwesome6 name="pen" size={10} color={Colors.slate} />
                  </TouchableOpacity>
                </View>

                <View style={styles.cardFooter}>
                  <View style={styles.statsRow}>
                    <Text style={styles.statsIcon}>
                      {isRest ? "🧘" : "💪"}
                    </Text>
                    <Text style={styles.statsText}>
                      {isRest ? "Rest Day" : `${exercises.length} Exercises`}
                    </Text>
                  </View>
                  <View style={styles.actionButton}>
                    <Text style={styles.actionText}>
                      {isRest ? "View" : exercises.length === 0 ? "Plan" : "Start"}
                    </Text>
                    <Text style={styles.arrow}>→</Text>
                  </View>
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.bottomSpacer} />

      <DayFocusPickerModal
        visible={editingDay !== null}
        dayName={editingDay ?? "Monday"}
        currentFocus={editingDay ? getDayFocus(editingDay) : ""}
        onClose={() => setEditingDay(null)}
        onSelectFocus={(nextFocus) => {
          if (editingDay) {
            updateDayFocus(editingDay, nextFocus);
          }
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 140,
  },
  header: {
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: "700",
    color: Colors.navy,
    letterSpacing: -0.3,
    marginBottom: 12,
  },
  headerPills: {
    flexDirection: "row",
    gap: 8,
  },
  activePill: {
    backgroundColor: Colors.cobaltTint,
    borderRadius: Radii.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  activePillText: {
    color: Colors.cobalt,
    fontSize: 12,
    fontWeight: "700",
  },
  exercisesPill: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.full,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  exercisesPillText: {
    color: Colors.slate,
    fontSize: 12,
    fontWeight: "700",
  },
  list: {
    gap: 16,
  },
  card: {
    borderRadius: Radii.card,
    borderWidth: 1.5,
    borderColor: "rgba(37, 56, 91, 0.18)",
  },
  cardToday: {
    height: 160,
    backgroundColor: Colors.navy,
    borderColor: Colors.navy,
    ...SharedStyles.ctaShadow,
    shadowColor: Colors.navy,
    padding: 20,
  },
  todayCardContentRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    flex: 1,
  },
  todayCardLeft: {
    flex: 1,
    justifyContent: "flex-start",
  },
  todayBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  todayBadge: {
    alignSelf: "flex-start",
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  todayBadgeText: {
    color: Colors.white,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  todayLoggedPill: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: Radii.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  todayLoggedPillComplete: {
    backgroundColor: Colors.success,
  },
  todayLoggedPillText: {
    color: Colors.white,
    fontSize: 10,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  todayDayName: {
    color: Colors.white,
    fontSize: 26,
    fontWeight: "700",
  },
  todayFocusPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    marginTop: 6,
  },
  todayFocusText: {
    color: "rgba(255,255,255,0.86)",
    fontSize: 13,
    fontWeight: "600",
  },
  todayStartText: {
    color: Colors.periwinkle,
    fontWeight: "700",
    fontSize: 13,
  },
  todayCardRight: {
    alignItems: "flex-end",
    justifyContent: "center",
  },
  todayCountNum: {
    fontSize: 54,
    fontWeight: "700",
    color: Colors.white,
    lineHeight: 62,
    fontVariant: ["tabular-nums"],
  },
  todayCountLabel: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 12,
  },
  cardActive: {
    backgroundColor: Colors.surface,
    borderLeftWidth: 5,
    borderLeftColor: Colors.cobalt,
    shadowColor: Colors.navy,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardRest: {
    backgroundColor: "#F3F1E4",
    borderLeftWidth: 5,
    borderLeftColor: Colors.slate,
  },
  cardContent: {
    padding: 18,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  dayContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotActive: {
    backgroundColor: Colors.cobalt,
  },
  dotRest: {
    backgroundColor: Colors.slate,
    opacity: 0.4,
  },
  dayName: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.navy,
  },
  focusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.tintSubtle,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  focusText: {
    fontSize: 12,
    color: Colors.slate,
    fontWeight: "600",
  },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statsIcon: {
    fontSize: 14,
  },
  statsText: {
    fontSize: 14,
    color: Colors.slate,
    fontWeight: "500",
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  actionText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.cobalt,
  },
  arrow: {
    fontSize: 16,
    fontWeight: "600",
    color: Colors.cobalt,
  },
  bottomSpacer: {
    height: 20,
  },
});
