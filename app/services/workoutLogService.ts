import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";
import { IntensityLevel, WorkoutLog } from "../types";

export const PENDING_LOGS_KEY = '@gym_pending_logs';

export async function fetchWorkoutLogsLast7Days(params: {
  userId: string;
  today: Date;
}): Promise<WorkoutLog[]> {
  const { userId, today } = params;

  const from = new Date(today);
  from.setDate(from.getDate() - 6);

  const fromDate = from.toISOString().slice(0, 10);
  const toDate = today.toISOString().slice(0, 10);

  logger.info("Fetching workout logs", { userId, fromDate, toDate });

  const { data, error } = await supabase
    .from("workout_logs")
    .select("*")
    .eq("user_id", userId)
    .gte("performed_at", fromDate)
    .lte("performed_at", toDate)
    .order("performed_at", { ascending: false });

  if (error) {
    logger.error("Failed to fetch workout logs", { userId, error });
    return [];
  }

  return (data ?? []) as WorkoutLog[];
}

export async function insertWorkoutLog(params: {
  userId: string;
  exerciseId: number;
  performedAt: string; // YYYY-MM-DD
  sets?: number | null;
  reps?: number | null;
  intensity?: IntensityLevel | null;
}): Promise<boolean> {
  const { userId, exerciseId, performedAt, sets = null, reps = null, intensity = null } =
    params;

  const { error } = await supabase.from("workout_logs").insert({
    user_id: userId,
    exercise_id: exerciseId,
    performed_at: performedAt,
    sets,
    reps,
    intensity,
  });

  if (error) {
    logger.error("Failed to insert workout log", {
      userId,
      exerciseId,
      performedAt,
      error,
    });

    try {
      const stored = await AsyncStorage.getItem(PENDING_LOGS_KEY);
      const pendingLogs = stored ? JSON.parse(stored) : [];
      pendingLogs.push({ userId, exerciseId, performedAt, sets, reps, intensity });
      await AsyncStorage.setItem(PENDING_LOGS_KEY, JSON.stringify(pendingLogs));
      logger.warn("Workout log queued for offline syncing", { userId, exerciseId });
    } catch (e) {
      logger.error("Failed to queue pending workout log", { error: e });
    }

    return false;
  }

  logger.info("Workout log inserted", { userId, exerciseId, performedAt });
  return true;
}

export async function fetchAllWorkoutLogs(params: {
  userId: string;
}): Promise<WorkoutLog[]> {
  const { userId } = params;

  logger.info("Fetching all workout logs", { userId });

  const { data, error } = await supabase
    .from("workout_logs")
    .select("*")
    .eq("user_id", userId)
    order("performed_at", { ascending: false });

  if (error) {
    logger.error("Failed to fetch all workout logs", { userId, error });
    return [];
  }

  return (data ?? []) as WorkoutLog[];
}

export async function flushPendingLogs(userId: string): Promise<void> {
  try {
    const stored = await AsyncStorage.getItem(PENDING_LOGS_KEY);
    if (!stored) return;

    const pendingLogs = JSON.parse(stored);
    if (!Array.isArray(pendingLogs) || pendingLogs.length === 0) return;

    const userLogs = pendingLogs.filter((log: any) => log.userId === userId);
    const otherLogs = pendingLogs.filter((log: any) => log.userId !== userId);

    if (userLogs.length === 0) return;

    logger.info("Flushing pending logs", { count: userLogs.length, userId });

    const failedLogs = [];

    for (const log of userLogs) {
      const { error } = await supabase.from("workout_logs").insert({
        user_id: log.userId,
        exercise_id: log.exerciseId,
        performed_at: log.performedAt,
        sets: log.sets,
        reps: log.reps,
        intensity: log.intensity,
      });

      if (error) {
        logger.error("Failed to insert pending workout log", { error, log });
        failedLogs.push(log);
      } else {
        logger.info("Successfully flushed pending workout log", { exerciseId: log.exerciseId });
      }
    }

    const nextPendingLogs = [...otherLogs, ...failedLogs];
    
    if (nextPendingLogs.length > 0) {
      await AsyncStorage.setItem(PENDING_LOGS_KEY, JSON.stringify(nextPendingLogs));
    } else {
      await AsyncStorage.removeItem(PENDING_LOGS_KEY);
    }
  } catch (e) {
    logger.error("Error flushing pending logs", { error: e });
  }
}
