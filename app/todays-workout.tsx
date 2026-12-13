import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Stack, useRouter } from "expo-router";
import { useWorkout } from "../context/WorkoutContext";
import { getTodayName, isRestFocus, WeightUnit } from "./types";
import { Colors, Radii, SharedStyles, Spacing } from "../constants/theme";
import ExerciseSetTable from "../components/ExerciseSetTable";
import LogWorkoutModal from "../components/LogWorkoutModal";
import ConfirmModal from "../components/ConfirmModal";
import StatusNoticeBanner from "../components/StatusNoticeBanner";
import { useTodayWorkoutLogging } from "../hooks/useTodayWorkoutLogging";

export default function TodaysWorkoutScreen() {
  const router = useRouter();
  const [weightUnits, setWeightUnits] = useState<Record<number, WeightUnit>>({});
  const [isSwipingField, setIsSwipingField] = useState(false);
  const {
    state,
    getExercisesByIds,
    getExerciseSets,
    updateExerciseSets,
    getDayFocus,
    isExerciseLoggedToday,
    isExerciseLogDirty,
    getLoggedWeightUnit,
  } = useWorkout();

  const getEffectiveWeightUnit = (exerciseId: number): WeightUnit =>
    weightUnits[exerciseId] ?? getLoggedWeightUnit(exerciseId);

  const todayName = getTodayName();
  const todayFocus = getDayFocus(todayName);
  const isRest = isRestFocus(todayFocus);
  const todayExercises = getExercisesByIds(state.dayPlan[todayName] || []);

  const {
    syncedLoggedCount,
    pendingLogExercises,
    logAllModalVisible,
    loggingExerciseId,
    savingAll,
    removeTarget,
    removingExercise,
    statusNotice,
    handleLogSingleExercise,
    openLogAllModal,
    closeLogAllModal,
    handleConfirmLogAll,
    requestRemoveExercise,
    cancelRemoveExercise,
    confirmRemoveExercise,
  } = useTodayWorkoutLogging(todayName, todayExercises, weightUnits);

  const allLogged =
    todayExercises.length > 0 && pendingLogExercises.length === 0;
  const hasAnyLogged = syncedLoggedCount > 0;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      <Stack.Screen options={{ title: "Today's Workout" }} />

      <FlatList
        data={todayExercises}
        keyExtractor={(item) => item.id.toString()}
        scrollEnabled={!isSwipingField}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View>
            <View style={styles.todayBanner}>
              <View style={styles.todayBannerRow}>
                <View style={styles.todayBannerLeft}>
                  <Text style={styles.todayDay}>{todayName}</Text>
                  <Text style={styles.todayFocus}>
                    {todayFocus}
                  </Text>
                </View>
                <View
                  style={[
                    styles.todayPill,
                    allLogged && styles.todayPillComplete,
                  ]}
                >
                  <Text style={styles.todayPillText}>
                    {todayExercises.length === 0
                      ? isRest
                        ? "Rest Day"
                        : "0 exercises"
                      : `${syncedLoggedCount}/${todayExercises.length} logged`}
                  </Text>
                </View>
              </View>
            </View>

            <StatusNoticeBanner notice={statusNotice} />

            {todayExercises.length > 0 ? (
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[
                    styles.logAllButton,
                    styles.logAllFlex,
                    allLogged && styles.logAllButtonDone,
                  ]}
                  onPress={openLogAllModal}
                  disabled={allLogged}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.logAllButtonText,
                      allLogged && styles.logAllButtonTextDone,
                    ]}
                  >
                    {allLogged
                      ? "All Exercises Logged ✓"
                      : hasAnyLogged
                        ? `↻ Log / Update All (${pendingLogExercises.length} pending)`
                        : `✓ Log All (${pendingLogExercises.length} remaining)`}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.addExerciseBtn}
                  onPress={() => router.push(`/day/add-exercise?day=${encodeURIComponent(todayName)}`)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Text style={styles.addExerciseBtnText}>+ Add</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={styles.emptyEmoji}>{isRest ? "🧘" : "💪"}</Text>
            <Text style={styles.emptyTitle}>
              {isRest ? "Rest Day" : todayFocus}
            </Text>
            <Text style={styles.emptyText}>No exercises scheduled today</Text>
            <TouchableOpacity
              style={styles.planButton}
              onPress={() => router.push(`/day/${todayName}`)}
              accessibilityRole="button"
            >
              <Text style={styles.planButtonText}>Plan {todayName}</Text>
            </TouchableOpacity>
          </View>
        }
        renderItem={({ item, index }) => {
          const unit = getEffectiveWeightUnit(item.id);
          return (
            <ExerciseSetTable
              exercise={item}
              index={index}
              sets={getExerciseSets(todayName, item.id)}
              weightUnit={unit}
              onChangeSets={(nextSets) =>
                updateExerciseSets(todayName, item.id, nextSets)
              }
              onWeightUnitChange={(nextUnit) =>
                setWeightUnits((previous) => ({
                  ...previous,
                  [item.id]: nextUnit,
                }))
              }
              onRemoveExercise={requestRemoveExercise}
              onSwipeActiveChange={setIsSwipingField}
              showLogButton
              isLogged={isExerciseLoggedToday(item.id)}
              needsUpdate={isExerciseLogDirty(todayName, item.id, unit)}
              logging={loggingExerciseId === item.id}
              onPressLog={handleLogSingleExercise}
            />
          );
        }}
      />

      <LogWorkoutModal
        visible={logAllModalVisible}
        exercises={pendingLogExercises}
        dayName={todayName}
        getExerciseSets={getExerciseSets}
        getWeightUnit={getEffectiveWeightUnit}
        onClose={closeLogAllModal}
        onConfirm={handleConfirmLogAll}
        saving={savingAll}
      />

      <ConfirmModal
        visible={removeTarget !== null}
        title="Remove Exercise"
        message={
          removeTarget
            ? isExerciseLoggedToday(removeTarget.id)
              ? `Remove "${removeTarget.name}" from ${todayName}? Today's logged history for this exercise will also be removed.`
              : `Remove "${removeTarget.name}" from ${todayName}?`
            : ""
        }
        confirmLabel="Remove"
        destructive
        loading={removingExercise}
        onCancel={cancelRemoveExercise}
        onConfirm={confirmRemoveExercise}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Spacing.bottomClearance,
  },
  todayBanner: {
    minHeight: 104,
    backgroundColor: Colors.navy,
    borderRadius: Radii.card,
    padding: 20,
    marginBottom: 14,
    justifyContent: "center",
  },
  todayBannerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  todayBannerLeft: {
    flex: 1,
  },
  todayDay: {
    color: Colors.white,
    fontSize: 26,
    fontWeight: "700",
  },
  todayFocus: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 14,
    marginTop: 2,
  },
  todayPill: {
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  todayPillComplete: {
    backgroundColor: Colors.success,
  },
  todayPillText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 18,
  },
  logAllFlex: {
    flex: 1,
    marginBottom: 0,
  },
  addExerciseBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: Radii.tile,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  addExerciseBtnText: {
    color: Colors.cobalt,
    fontSize: 14,
    fontWeight: "700",
  },
  logAllButton: {
    minHeight: 48,
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.tile,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
    paddingHorizontal: 16,
    ...SharedStyles.ctaShadow,
  },
  logAllButtonDone: {
    backgroundColor: Colors.successTint,
    borderWidth: 1,
    borderColor: "rgba(22, 163, 74, 0.25)",
    shadowOpacity: 0,
    elevation: 0,
  },
  logAllButtonText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: "700",
  },
  logAllButtonTextDone: {
    color: Colors.success,
  },
  emptyCard: {
    ...SharedStyles.surfaceCard,
    padding: 36,
    alignItems: "center",
  },
  emptyEmoji: {
    fontSize: 48,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 4,
  },
  emptyText: {
    fontSize: 14,
    color: Colors.slate,
  },
  planButton: {
    marginTop: 18,
    backgroundColor: Colors.cobalt,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: Radii.tile,
  },
  planButtonText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 14,
  },
});
