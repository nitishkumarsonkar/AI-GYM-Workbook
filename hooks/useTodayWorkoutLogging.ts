import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { Exercise, WeightUnit } from "../app/types";
import { useAuth } from "../context/AuthContext";
import { useWorkout } from "../context/WorkoutContext";
import { logger } from "../utils/logger";

export type StatusNotice = {
  tone: "success" | "warning" | "danger";
  message: string;
};

export function useTodayWorkoutLogging(
  dayName: string,
  exercises: Exercise[],
  weightUnits: Record<number, WeightUnit> = {},
) {
  const { user } = useAuth();
  const {
    getExerciseSets,
    isExerciseLoggedToday,
    isExerciseLogDirty,
    getLoggedWeightUnit,
    logTodayExercise,
    logAllTodayExercises,
    removeExerciseFromDay,
  } = useWorkout();

  const resolveWeightUnit = useCallback(
    (exerciseId: number): WeightUnit =>
      weightUnits[exerciseId] ?? getLoggedWeightUnit(exerciseId),
    [weightUnits, getLoggedWeightUnit],
  );

  const validateExerciseSets = useCallback(
    (exercise: Exercise): string | null => {
      const sets = getExerciseSets(dayName, exercise.id);
      if (sets.length === 0) {
        return `Add at least one set for ${exercise.name} before logging.`;
      }
      for (const s of sets) {
        const wTrim = s.weight.trim();
        const rTrim = s.reps.trim();
        const wNum = Number(wTrim);
        const isValidWeight = wTrim.length > 0 && Number.isFinite(wNum) && wNum >= 0;
        const isValidReps = /^\d+$/.test(rTrim) && Number(rTrim) > 0;
        if (!isValidWeight || !isValidReps) {
          return `Enter numeric weight (kg) and reps for each set of ${exercise.name} before logging.`;
        }
      }
      return null;
    },
    [dayName, getExerciseSets],
  );

  const [logAllModalVisible, setLogAllModalVisible] = useState(false);
  const [loggingExerciseId, setLoggingExerciseId] = useState<number | null>(
    null,
  );
  const [savingAll, setSavingAll] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<Exercise | null>(null);
  const [removingExercise, setRemovingExercise] = useState(false);

  const [statusNotice, setStatusNotice] = useState<StatusNotice | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback((notice: StatusNotice) => {
    setStatusNotice(notice);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      setStatusNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const pendingLogExercises = useMemo(
    () =>
      exercises.filter((ex) =>
        isExerciseLogDirty(dayName, ex.id, resolveWeightUnit(ex.id)),
      ),
    [exercises, dayName, isExerciseLogDirty, resolveWeightUnit],
  );

  const syncedLoggedCount = useMemo(
    () =>
      exercises.filter(
        (ex) =>
          isExerciseLoggedToday(ex.id) &&
          !isExerciseLogDirty(dayName, ex.id, resolveWeightUnit(ex.id)),
      ).length,
    [exercises, dayName, isExerciseLoggedToday, isExerciseLogDirty, resolveWeightUnit],
  );

  const handleLogSingleExercise = useCallback(
    async (exercise: Exercise) => {
      if (!user?.id) {
        showNotice({
          tone: "warning",
          message: "Please sign in to log workouts.",
        });
        return;
      }

      const validationError = validateExerciseSets(exercise);
      if (validationError) {
        showNotice({
          tone: "warning",
          message: validationError,
        });
        return;
      }

      setLoggingExerciseId(exercise.id);
      try {
        const wasLogged = isExerciseLoggedToday(exercise.id);
        const result = await logTodayExercise({
          exerciseId: exercise.id,
          dayName,
          weightUnit: resolveWeightUnit(exercise.id),
        });
        if (result.requiresAuth) {
          showNotice({
            tone: "warning",
            message: "Please sign in to log workouts.",
          });
          return;
        }
        showNotice({
          tone: result.queuedOffline ? "warning" : "success",
          message: result.queuedOffline
            ? `${exercise.name} saved offline — will sync automatically.`
            : wasLogged
              ? `Updated today's log for ${exercise.name}.`
              : `Logged ${exercise.name} for today.`,
        });
      } finally {
        setLoggingExerciseId(null);
      }
    },
    [
      user?.id,
      dayName,
      isExerciseLoggedToday,
      logTodayExercise,
      showNotice,
      resolveWeightUnit,
      validateExerciseSets,
    ],
  );

  const openLogAllModal = useCallback(() => {
    if (!user?.id) {
      showNotice({
        tone: "warning",
        message: "Please sign in to log workouts.",
      });
      return;
    }
    if (pendingLogExercises.length === 0) {
      showNotice({
        tone: "success",
        message: "All exercises for today are already up to date.",
      });
      return;
    }
    for (const ex of pendingLogExercises) {
      const validationError = validateExerciseSets(ex);
      if (validationError) {
        showNotice({
          tone: "warning",
          message: validationError,
        });
        return;
      }
    }
    setLogAllModalVisible(true);
    logger.info("Log-all workout modal opened", {
      dayName,
      pendingCount: pendingLogExercises.length,
    });
  }, [user?.id, dayName, pendingLogExercises, validateExerciseSets, showNotice]);

  const closeLogAllModal = useCallback(() => {
    if (savingAll) return;
    setLogAllModalVisible(false);
  }, [savingAll]);

  const handleConfirmLogAll = useCallback(async () => {
    setSavingAll(true);
    try {
      const result = await logAllTodayExercises({
        exerciseIds: pendingLogExercises.map((ex) => ex.id),
        dayName,
        weightUnits,
      });
      if (result.requiresAuth) {
        showNotice({
          tone: "warning",
          message: "Please sign in to log workouts.",
        });
        return;
      }
      setLogAllModalVisible(false);
      const total = result.loggedCount + result.queuedCount;
      showNotice({
        tone: result.queuedCount > 0 ? "warning" : "success",
        message:
          result.queuedCount > 0
            ? `${total} exercise${total === 1 ? "" : "s"} saved (${result.queuedCount} queued offline).`
            : `${total} exercise${total === 1 ? "" : "s"} logged for today.`,
      });
    } finally {
      setSavingAll(false);
    }
  }, [pendingLogExercises, dayName, logAllTodayExercises, showNotice, weightUnits]);

  const requestRemoveExercise = useCallback(
    (exercise: Exercise) => {
      logger.info("Cross icon clicked to remove exercise", {
        dayName,
        exerciseId: exercise.id,
        exerciseName: exercise.name,
      });
      setRemoveTarget(exercise);
    },
    [dayName],
  );

  const cancelRemoveExercise = useCallback(() => {
    if (removingExercise) return;
    setRemoveTarget(null);
  }, [removingExercise]);

  const confirmRemoveExercise = useCallback(async () => {
    if (!removeTarget) return;
    setRemovingExercise(true);
    try {
      const target = removeTarget;
      const ok = await removeExerciseFromDay(dayName, target.id);
      setRemoveTarget(null);
      if (!ok) {
        showNotice({
          tone: "danger",
          message: `Could not remove ${target.name}. Please try again.`,
        });
        return;
      }
      showNotice({
        tone: "success",
        message: `Removed ${target.name} from ${dayName}.`,
      });
    } finally {
      setRemovingExercise(false);
    }
  }, [removeTarget, dayName, removeExerciseFromDay, showNotice]);

  return {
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
  };
}
