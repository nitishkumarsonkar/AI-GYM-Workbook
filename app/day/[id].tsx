import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { useLocalSearchParams, Stack, useRouter } from "expo-router";
import { FontAwesome6 } from "@expo/vector-icons";
import { useWorkout } from "../../context/WorkoutContext";
import { Colors, Radii, SharedStyles, Spacing } from "../../constants/theme";
import { DAYS_OF_WEEK, getTodayName, isRestFocus, WeightUnit } from "../types";
import ExerciseSetTable from "../../components/ExerciseSetTable";
import LogWorkoutModal from "../../components/LogWorkoutModal";
import ConfirmModal from "../../components/ConfirmModal";
import StatusNoticeBanner from "../../components/StatusNoticeBanner";
import DayFocusPickerModal from "../../components/DayFocusPickerModal";
import { useTodayWorkoutLogging } from "../../hooks/useTodayWorkoutLogging";

export default function DayDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const dayName = id && DAYS_OF_WEEK.includes(id) ? id : "Monday";
  const isToday = dayName === getTodayName();
  const {
    state,
    getExercisesByIds,
    getExerciseSets,
    updateExerciseSets,
    getDayFocus,
    updateDayFocus,
    isExerciseLoggedToday,
    isExerciseLogDirty,
    getLoggedWeightUnit,
  } = useWorkout();
  const [focusModalVisible, setFocusModalVisible] = useState(false);
  const [weightUnits, setWeightUnits] = useState<Record<number, WeightUnit>>({});
  const [isSwipingField, setIsSwipingField] = useState(false);
  const router = useRouter();

  const getEffectiveWeightUnit = (exerciseId: number): WeightUnit =>
    weightUnits[exerciseId] ?? (isToday ? getLoggedWeightUnit(exerciseId) : "kg");

  const currentFocus = getDayFocus(dayName);
  const isRest = isRestFocus(currentFocus);
  const exercises = getExercisesByIds(state.dayPlan[dayName] || []);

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
  } = useTodayWorkoutLogging(dayName, exercises, weightUnits);

  const allLogged = exercises.length > 0 && pendingLogExercises.length === 0;
  const hasAnyLogged = syncedLoggedCount > 0;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      <Stack.Screen
        options={{
          title: "",
          headerStyle: { backgroundColor: Colors.canvas },
          headerShadowVisible: false,
          headerTintColor: Colors.cobalt,
          headerRight: () => (
            <TouchableOpacity
              onPress={() => router.push(`/day/add-exercise?day=${dayName}`)}
              style={styles.addButton}
            >
              <Text style={styles.addButtonText}>+ Add Exercise</Text>
            </TouchableOpacity>
          ),
        }}
      />

      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.titleRow}>
            <Text style={styles.headerTitle}>{dayName}</Text>
            {isToday ? (
              <View style={styles.todayPill}>
                <Text style={styles.todayPillText}>TODAY</Text>
              </View>
            ) : null}
          </View>
          <TouchableOpacity
            style={styles.focusBadge}
            onPress={() => setFocusModalVisible(true)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`Change ${dayName} focus, currently ${currentFocus}`}
          >
            <Text style={styles.focusText}>{currentFocus}</Text>
            <FontAwesome6 name="pen" size={11} color={Colors.cobalt} />
          </TouchableOpacity>
        </View>
        <View style={styles.statsBadge}>
          <Text style={styles.statsCount}>
            {isToday
              ? `${syncedLoggedCount}/${exercises.length}`
              : exercises.length}
          </Text>
          <Text style={styles.statsLabel}>
            {isToday ? "Logged" : "Exercises"}
          </Text>
        </View>
      </View>

      {exercises.length === 0 ? (
        <View style={styles.emptyContainer}>
          <StatusNoticeBanner notice={statusNotice} />
          <View style={styles.emptyIconCircle}>
            <Text style={styles.emptyEmoji}>{isRest ? "🧘" : "💪"}</Text>
          </View>
          <Text style={styles.emptyTitle}>
            {isRest ? "Rest Day" : currentFocus}
          </Text>
          <Text style={styles.emptySubtitle}>
            {isRest
              ? "No exercises scheduled for today."
              : `No exercises scheduled for ${dayName}.`}
          </Text>
          <Text style={styles.emptySubtitle}>
            {isRest
              ? "Enjoy your recovery!"
              : "Add exercises to start building this session."}
          </Text>
          <TouchableOpacity
            style={styles.emptyAddButton}
            onPress={() => router.push(`/day/add-exercise?day=${dayName}`)}
          >
            <Text style={styles.emptyAddButtonText}>Add Workout</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={exercises}
          keyExtractor={(item) => item.id.toString()}
          scrollEnabled={!isSwipingField}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              <StatusNoticeBanner notice={statusNotice} />
              {isToday ? (
                <TouchableOpacity
                  style={[
                    styles.logAllButton,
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
              ) : null}
            </View>
          }
          renderItem={({ item, index }) => {
            const unit = getEffectiveWeightUnit(item.id);
            return (
              <ExerciseSetTable
                exercise={item}
                index={index}
                sets={getExerciseSets(dayName, item.id)}
                weightUnit={unit}
                onChangeSets={(nextSets) =>
                  updateExerciseSets(dayName, item.id, nextSets)
                }
                onWeightUnitChange={(nextUnit) =>
                  setWeightUnits((previous) => ({
                    ...previous,
                    [item.id]: nextUnit,
                  }))
                }
                onRemoveExercise={requestRemoveExercise}
                onSwipeActiveChange={setIsSwipingField}
                showLogButton={isToday}
                isLogged={isToday ? isExerciseLoggedToday(item.id) : false}
                needsUpdate={
                  isToday ? isExerciseLogDirty(dayName, item.id, unit) : false
                }
                logging={isToday ? loggingExerciseId === item.id : false}
                onPressLog={isToday ? handleLogSingleExercise : undefined}
              />
            );
          }}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        />
      )}

      {isToday ? (
        <LogWorkoutModal
          visible={logAllModalVisible}
          exercises={pendingLogExercises}
          dayName={dayName}
          getExerciseSets={getExerciseSets}
          getWeightUnit={getEffectiveWeightUnit}
          onClose={closeLogAllModal}
          onConfirm={handleConfirmLogAll}
          saving={savingAll}
        />
      ) : null}

      <ConfirmModal
        visible={removeTarget !== null}
        title="Remove Exercise"
        message={
          removeTarget
            ? isToday && isExerciseLoggedToday(removeTarget.id)
              ? `Remove "${removeTarget.name}" from ${dayName}? Today's logged history for this exercise will also be removed.`
              : `Remove "${removeTarget.name}" from ${dayName}?`
            : ""
        }
        confirmLabel="Remove"
        destructive
        loading={removingExercise}
        onCancel={cancelRemoveExercise}
        onConfirm={confirmRemoveExercise}
      />

      <DayFocusPickerModal
        visible={focusModalVisible}
        dayName={dayName}
        currentFocus={currentFocus}
        onClose={() => setFocusModalVisible(false)}
        onSelectFocus={(nextFocus) => updateDayFocus(dayName, nextFocus)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  headerLeft: {
    flex: 1,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  headerTitle: {
    fontSize: 30,
    fontWeight: "700",
    color: Colors.navy,
    letterSpacing: -0.5,
  },
  todayPill: {
    backgroundColor: Colors.cobalt,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  todayPillText: {
    color: Colors.white,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  focusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: Colors.cobaltTint,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    alignSelf: "flex-start",
  },
  focusText: {
    color: Colors.cobalt,
    fontSize: 13,
    fontWeight: "600",
  },
  statsBadge: {
    ...SharedStyles.surfaceCard,
    borderRadius: Radii.tile,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: "center",
  },
  statsCount: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.navy,
    fontVariant: ["tabular-nums"],
  },
  statsLabel: {
    fontSize: 10,
    color: Colors.slate,
    fontWeight: "600",
    marginTop: 2,
    textTransform: "uppercase",
  },
  addButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.full,
    marginRight: 8,
  },
  addButtonText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 13,
  },
  logAllButton: {
    minHeight: 48,
    backgroundColor: Colors.cobalt,
    borderRadius: Radii.tile,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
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
  list: {
    padding: 20,
    paddingTop: 0,
    paddingBottom: Spacing.bottomClearance,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 40,
    marginTop: 40,
  },
  emptyIconCircle: {
    ...SharedStyles.surfaceCard,
    width: 100,
    height: 100,
    borderRadius: 50,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 24,
  },
  emptyEmoji: {
    fontSize: 40,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: Colors.navy,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 15,
    color: Colors.slate,
    textAlign: "center",
    lineHeight: 22,
  },
  emptyAddButton: {
    backgroundColor: Colors.cobalt,
    paddingHorizontal: 28,
    paddingVertical: 15,
    borderRadius: Radii.tile,
    marginTop: 28,
    ...SharedStyles.ctaShadow,
  },
  emptyAddButtonText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 16,
  },
});
