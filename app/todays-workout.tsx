import React, { useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  TextInput,
  Image,
  Animated,
} from "react-native";
import { Link, Stack } from "expo-router";
import { useWorkout } from "../context/WorkoutContext";
import { getTodayName, DAY_FOCUS, Exercise } from "./types";
import { useAuth } from "../context/AuthContext";
import { insertWorkoutLog } from "./services/workoutLogService";
import { logger } from "../utils/logger";
import { Colors, Radii, SharedStyles } from "../constants/theme";

function ExerciseCardList({
  exercise,
  onLog,
  index,
  isLogged,
}: {
  exercise: Exercise;
  onLog: (exercise: Exercise) => void;
  index: number;
  isLogged: boolean;
}) {
  const imageUrl = exercise.image_url || exercise.supabase_gif_path;
  const badgeAnim = useRef(new Animated.Value(isLogged ? 1 : 0)).current;

  useEffect(() => {
    if (isLogged) {
      Animated.spring(badgeAnim, {
        toValue: 1,
        useNativeDriver: true,
        friction: 5,
        tension: 40,
      }).start();
    }
  }, [isLogged]);

  const indexStr = String(index + 1).padStart(2, "0");

  return (
    <View style={styles.cardContainer}>
      <Link href={`/exercise/${exercise.id}`} asChild>
        <TouchableOpacity style={styles.listCardPressable}>
          {imageUrl ? (
            <Image 
              source={{ uri: imageUrl }} 
              style={styles.cardImage} 
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.cardImage, styles.placeholderImage]}>
               <Text style={styles.placeholderText}>No Image</Text>
            </View>
          )}
          
          <View style={styles.overlayFull} />
          <View style={styles.overlayBottom} />

          <View style={styles.badgeIndex}>
            <Text style={styles.badgeIndexText}>{indexStr}</Text>
          </View>

          {isLogged ? (
            <Animated.View style={[styles.badgeLogged, { transform: [{ scale: badgeAnim }] }]}>
              <Text style={styles.badgeLoggedText}>✓ Logged</Text>
            </Animated.View>
          ) : (
            <View style={styles.badgeCategory}>
              <Text style={styles.badgeCategoryText}>Exercise</Text>
            </View>
          )}

          <View style={styles.listCardOverlayTextContainer}>
            <Text style={styles.listCardNameOverlay}>{exercise.name}</Text>
          </View>
        </TouchableOpacity>
      </Link>

      <TouchableOpacity
        style={[styles.logButton, isLogged && styles.logButtonDisabled]}
        onPress={() => !isLogged && onLog(exercise)}
        activeOpacity={isLogged ? 1 : 0.7}
        accessibilityRole="button"
      >
        <Text style={[styles.logButtonText, isLogged && styles.logButtonTextDisabled]}>
          {isLogged ? "Logged ✓" : "✓ Log Workout"}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export default function TodaysWorkoutScreen() {
  const { state, getExercisesByIds } = useWorkout();
  const { user } = useAuth();
  const todayName = getTodayName();
  const todayExercises = getExercisesByIds(state.dayPlan[todayName] || []);

  const [logModalOpen, setLogModalOpen] = React.useState(false);
  const [logExercise, setLogExercise] = React.useState<Exercise | null>(null);
  const [logSets, setLogSets] = React.useState<string>("3");
  const [logReps, setLogReps] = React.useState<string>("10");
  const [logIntensity, setLogIntensity] = React.useState<
    "low" | "moderate" | "high"
  >("moderate");
  const [savingLog, setSavingLog] = React.useState(false);
  const [loggedExercises, setLoggedExercises] = React.useState<Set<number>>(new Set());

  const handleLog = React.useCallback(
    (exercise: Exercise) => {
      if (!user?.id) {
        Alert.alert("Please sign in", "Sign in to log workouts.");
        return;
      }

      setLogExercise(exercise);
      setLogModalOpen(true);
      logger.info("Workout log modal opened", { exerciseId: exercise.id });
    },
    [user?.id],
  );

  const saveLog = React.useCallback(async () => {
    if (!user?.id || !logExercise) return;
    setSavingLog(true);
    try {
      const performedAt = new Date().toISOString().slice(0, 10);

      const sets = logSets ? Number(logSets.replace(/[^0-9]/g, "")) : null;
      const reps = logReps ? Number(logReps.replace(/[^0-9]/g, "")) : null;

      const ok = await insertWorkoutLog({
        userId: user.id,
        exerciseId: logExercise.id,
        performedAt,
        sets: Number.isFinite(sets as number) ? (sets as number) : null,
        reps: Number.isFinite(reps as number) ? (reps as number) : null,
        intensity: logIntensity,
      });

      if (!ok) {
        Alert.alert("Failed", "Could not save log.");
        return;
      }

      setLoggedExercises(prev => new Set([...prev, logExercise.id]));
      setLogModalOpen(false);
      setLogExercise(null);
      Alert.alert("Saved", "Workout logged.");
    } finally {
      setSavingLog(false);
    }
  }, [user?.id, logExercise, logSets, logReps, logIntensity]);

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <Stack.Screen options={{ title: "Today's Workout" }} />

      <View style={styles.content}>
        <View style={styles.todayBanner}>
          <View style={styles.todayBannerRow}>
            <View>
              <Text style={styles.todayDay}>{todayName}</Text>
              <Text style={styles.todayFocus}>
                {DAY_FOCUS[todayName] || "Workout"}
              </Text>
            </View>
            <View style={styles.todayPill}>
              <Text style={styles.todayPillText}>{todayExercises.length} exercises</Text>
            </View>
          </View>
        </View>

        {todayExercises.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyEmoji}>🧘</Text>
            <Text style={styles.emptyTitle}>Rest Day</Text>
            <Text style={styles.emptyText}>No exercises scheduled today</Text>
          </View>
        ) : (
          <View>
            {todayExercises.map((ex, idx) => (
              <ExerciseCardList
                key={ex.id}
                exercise={ex}
                onLog={handleLog}
                index={idx}
                isLogged={loggedExercises.has(ex.id)}
              />
            ))}
          </View>
        )}
      </View>

      <Modal
        visible={logModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setLogModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.dragHandle} />
            <Text style={styles.modalTitle}>Log workout</Text>
            <Text style={styles.modalSubtitle}>{logExercise?.name}</Text>

            <View style={styles.modalRow}>
              <View style={styles.modalField}>
                <Text style={styles.modalLabel}>Sets</Text>
                <TextInput
                  style={styles.modalInput}
                  value={logSets}
                  onChangeText={setLogSets}
                  keyboardType="numeric"
                  placeholder="3"
                />
              </View>
              <View style={styles.modalField}>
                <Text style={styles.modalLabel}>Reps</Text>
                <TextInput
                  style={styles.modalInput}
                  value={logReps}
                  onChangeText={setLogReps}
                  keyboardType="numeric"
                  placeholder="10"
                />
              </View>
            </View>

            <Text style={styles.modalLabel}>Intensity</Text>
            <View style={styles.intensityRow}>
              {(
                [
                  { key: "low", label: "Low" },
                  { key: "moderate", label: "Moderate" },
                  { key: "high", label: "High" },
                ] as const
              ).map((opt) => {
                const active = logIntensity === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[
                      styles.intensityChip,
                      active && styles.intensityChipActive,
                    ]}
                    onPress={() => setLogIntensity(opt.key)}
                  >
                    <Text
                      style={[
                         styles.intensityChipText,
                        active && styles.intensityChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setLogModalOpen(false)}
                disabled={savingLog}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSave}
                onPress={saveLog}
                disabled={savingLog}
              >
                <Text style={styles.modalSaveText}>
                  {savingLog ? "Saving…" : "Save"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  content: {
    paddingBottom: 112,
  },
  todayBanner: {
    height: 110,
    backgroundColor: Colors.navy,
    borderRadius: Radii.card,
    padding: 20,
    marginHorizontal: 20,
    marginTop: 12,
    marginBottom: 20,
    justifyContent: "center",
  },
  todayBannerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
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
    paddingVertical: 5,
  },
  todayPillText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
  emptyCard: {
    ...SharedStyles.surfaceCard,
    padding: 40,
    marginHorizontal: 20,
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
  cardContainer: {
    ...SharedStyles.surfaceCard,
    marginBottom: 18,
    marginHorizontal: 20,
    overflow: 'hidden',
  },
  listCardPressable: {
    height: 240,
    position: 'relative',
  },
  cardImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  placeholderImage: {
    backgroundColor: Colors.tintSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    color: Colors.slate,
    fontSize: 16,
  },
  overlayFull: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(37,56,91,0.12)',
  },
  overlayBottom: {
    position: 'absolute',
    left: 0, right: 0, bottom: 0,
    height: 70,
    backgroundColor: 'rgba(37,56,91,0.78)',
  },
  badgeIndex: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(37,56,91,0.72)',
    borderRadius: Radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  badgeIndexText: {
    color: Colors.white,
    fontWeight: '700',
    fontSize: 13,
  },
  badgeCategory: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: Radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeCategoryText: {
    color: Colors.white,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  badgeLogged: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: Colors.success,
    borderRadius: Radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeLoggedText: {
    color: Colors.white,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  listCardOverlayTextContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  listCardNameOverlay: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.white,
    textTransform: 'capitalize',
  },
  logButton: {
    height: 52,
    backgroundColor: Colors.cobalt,
    alignItems: "center",
    justifyContent: "center",
  },
  logButtonDisabled: {
    backgroundColor: Colors.tintSubtle,
  },
  logButtonText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 16,
  },
  logButtonTextDisabled: {
    color: Colors.slate,
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(37,56,91,0.45)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: Colors.surface,
    padding: 20,
    paddingTop: 12,
    borderTopLeftRadius: Radii.card,
    borderTopRightRadius: Radii.card,
  },
  dragHandle: {
    width: 36,
    height: 4,
    backgroundColor: Colors.borderStrong,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.navy,
  },
  modalSubtitle: {
    marginTop: 4,
    fontSize: 17,
    fontWeight: "700",
    color: Colors.cobalt,
    marginBottom: 14,
  },
  modalRow: {
    flexDirection: "row",
    gap: 12,
  },
  modalField: {
    flex: 1,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.slate,
    marginBottom: 6,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.tile,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    fontWeight: "700",
    fontSize: 17,
    color: Colors.navy,
    height: 50,
    backgroundColor: Colors.surface,
  },
  intensityRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
    marginBottom: 12,
  },
  intensityChip: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radii.tile,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  intensityChipActive: {
    backgroundColor: Colors.cobaltTint,
    borderColor: Colors.highlightBorder,
  },
  intensityChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.slate,
  },
  intensityChipTextActive: {
    color: Colors.cobalt,
  },
  modalActions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 6,
  },
  modalCancel: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    height: 50,
    borderRadius: Radii.tile,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surface,
  },
  modalCancelText: {
    fontWeight: "700",
    color: Colors.navy,
  },
  modalSave: {
    flex: 1,
    backgroundColor: Colors.cobalt,
    height: 50,
    borderRadius: Radii.tile,
    alignItems: "center",
    justifyContent: "center",
    ...SharedStyles.ctaShadow,
  },
  modalSaveText: {
    fontWeight: "700",
    color: Colors.white,
  },
});
