import {
  Exercise,
  FitnessLevel,
  getLocalDateString,
  GoalRecommendation,
  GoalType,
  WorkoutLog,
} from "../types";
import {
  recommendToday,
  TodayRecommendation,
} from "../recommendation/recommendationEngine";
import {
  readJsonCache,
  removeJsonCache,
  writeJsonCache,
} from "../utils/fileCache";

export type WorkoutCritique = {
  strengths: string[];
  gaps: string[];
  suggestions: string[];
};

export type CachedGoalRecommendations = {
  items: GoalRecommendation[];
  updatedAt: string;
};

export type CachedRestSuggestions = {
  items: GoalRecommendation[];
  dateStr: string;
  updatedAt: string;
};

export type CachedCritique = {
  data: WorkoutCritique;
  updatedAt: string;
};

export type HomeSnapshotFallback = {
  displayName: string;
  todayFocus: string;
  todaysExerciseCount: number;
  isRestDay: boolean;
};

export type HomePageCache = {
  version: 1;
  userId: string;
  dateStr: string;
  updatedAt: string;
  logsLast7d: WorkoutLog[];
  logsSyncedAt: string | null;
  logsDateStr: string | null;
  streak: number;
  weeklyLogsCount: number;
  todayEngineRecs: TodayRecommendation[];
  engineGoal: GoalType;
  engineFitnessLevel: FitnessLevel;
  selectedGoal: GoalType | null;
  goalRecommendationsByGoal: Partial<Record<GoalType, CachedGoalRecommendations>>;
  restSuggestions: CachedRestSuggestions | null;
  critique: CachedCritique | null;
  snapshotFallback: HomeSnapshotFallback;
};

export const HOME_CACHE_VERSION = 1;

export function getHomeCacheKey(userId: string): string {
  return `home_${userId}`;
}

export function createEmptyHomeCache(
  userId: string,
  todayStr: string = getLocalDateString(),
): HomePageCache {
  return {
    version: HOME_CACHE_VERSION,
    userId,
    dateStr: todayStr,
    updatedAt: new Date().toISOString(),
    logsLast7d: [],
    logsSyncedAt: null,
    logsDateStr: null,
    streak: 0,
    weeklyLogsCount: 0,
    todayEngineRecs: [],
    engineGoal: "fat_loss",
    engineFitnessLevel: "beginner",
    selectedGoal: null,
    goalRecommendationsByGoal: {},
    restSuggestions: null,
    critique: null,
    snapshotFallback: {
      displayName: "Athlete",
      todayFocus: "Workout",
      todaysExerciseCount: 0,
      isRestDay: false,
    },
  };
}

export function filterLogsLast7Days(
  logs: WorkoutLog[],
  today: Date = new Date(),
): WorkoutLog[] {
  const from = new Date(today);
  from.setDate(from.getDate() - 6);
  const fromDate = getLocalDateString(from);
  const toDate = getLocalDateString(today);

  return logs.filter(
    (log) => log.performed_at >= fromDate && log.performed_at <= toDate,
  );
}

/**
 * Keep cached 7-day logs aligned with local today-log additions/removals
 * so Home stats and recommendations reflect local workout logging without a server round-trip.
 */
export function syncTodayLogsIntoCachedWindow(params: {
  logsLast7d: WorkoutLog[];
  userId: string;
  todayStr: string;
  todayLoggedIds: number[];
  today?: Date;
}): WorkoutLog[] {
  const {
    logsLast7d,
    userId,
    todayStr,
    todayLoggedIds,
    today = new Date(),
  } = params;

  const loggedIdSet = new Set(todayLoggedIds.map((id) => Number(id)));
  const windowed = filterLogsLast7Days(logsLast7d, today).filter(
    (log) =>
      log.performed_at !== todayStr || loggedIdSet.has(Number(log.exercise_id)),
  );

  const presentTodayIds = new Set(
    windowed
      .filter((log) => log.performed_at === todayStr)
      .map((log) => Number(log.exercise_id)),
  );

  const nowIso = new Date().toISOString();
  const additions: WorkoutLog[] = [];
  for (const exerciseId of loggedIdSet) {
    if (!presentTodayIds.has(exerciseId)) {
      additions.push({
        id: `local-${todayStr}-${exerciseId}`,
        user_id: userId,
        performed_at: todayStr,
        exercise_id: exerciseId,
        sets: null,
        reps: null,
        intensity: null,
        created_at: nowIso,
      });
    }
  }

  return [...additions, ...windowed];
}

export function computeStreakAndWeeklyCount(params: {
  logsLast7d: WorkoutLog[];
  todayLoggedIds: number[];
  today?: Date;
}): { streak: number; weeklyLogsCount: number } {
  const { logsLast7d, todayLoggedIds, today = new Date() } = params;
  const windowedLogs = filterLogsLast7Days(logsLast7d, today);
  const todayStr = getLocalDateString(today);

  const todayRemoteIds = new Set(
    windowedLogs
      .filter((l) => l.performed_at === todayStr)
      .map((l) => Number(l.exercise_id)),
  );
  const extraLocalCount = todayLoggedIds.filter(
    (id) => !todayRemoteIds.has(Number(id)),
  ).length;
  const todayHasLogs = todayRemoteIds.size > 0 || todayLoggedIds.length > 0;
  const weeklyLogsCount = windowedLogs.length + extraLocalCount;

  let streak = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = getLocalDateString(d);
    const hasLog =
      (i === 0 && todayHasLogs) ||
      windowedLogs.some((l) => l.performed_at === dateStr);
    if (hasLog) {
      streak++;
    } else {
      break;
    }
  }

  return { streak, weeklyLogsCount };
}

export function computeHomeStatsAndEngine(params: {
  logsLast7d: WorkoutLog[];
  todayLoggedIds: number[];
  exercises: Exercise[];
  goal: GoalType;
  fitnessLevel: FitnessLevel;
  today?: Date;
}): {
  logsLast7d: WorkoutLog[];
  streak: number;
  weeklyLogsCount: number;
  todayEngineRecs: TodayRecommendation[];
} {
  const {
    logsLast7d,
    todayLoggedIds,
    exercises,
    goal,
    fitnessLevel,
    today = new Date(),
  } = params;

  const windowedLogs = filterLogsLast7Days(logsLast7d, today);
  const { streak, weeklyLogsCount } = computeStreakAndWeeklyCount({
    logsLast7d: windowedLogs,
    todayLoggedIds,
    today,
  });

  const todayEngineRecs =
    exercises.length > 0
      ? recommendToday({
          goal,
          fitnessLevel,
          logsLast7d: windowedLogs,
          exercises,
          today,
        })
      : [];

  return {
    logsLast7d: windowedLogs,
    streak,
    weeklyLogsCount,
    todayEngineRecs,
  };
}

export function buildRecentWorkoutSummaries(
  logsLast7d: WorkoutLog[],
  exercises: Exercise[],
): string[] {
  const exerciseNameById = new Map(exercises.map((e) => [e.id, e.name]));
  return logsLast7d.map((log) => {
    const exerciseName =
      exerciseNameById.get(log.exercise_id) ?? `Exercise #${log.exercise_id}`;
    return `${log.performed_at}: ${exerciseName} (Intensity: ${log.intensity ?? "unknown"})`;
  });
}

export function collectRecentMusclesWorked(
  logsLast7d: WorkoutLog[],
  exercises: Exercise[],
  today: Date = new Date(),
): string[] {
  const todayLocalMs = new Date(`${getLocalDateString(today)}T00:00:00Z`).getTime();
  const exerciseById = new Map(exercises.map((e) => [e.id, e]));
  const recentMuscles = new Set<string>();

  for (const log of logsLast7d) {
    const daysAgo =
      (todayLocalMs - new Date(`${log.performed_at}T00:00:00Z`).getTime()) /
      (1000 * 60 * 60 * 24);
    if (daysAgo <= 2) {
      const ex = exerciseById.get(log.exercise_id);
      ex?.tags.forEach((t) => recentMuscles.add(t));
      if (ex?.target_muscle) recentMuscles.add(ex.target_muscle);
    }
  }

  return Array.from(recentMuscles);
}

export async function readHomeCache(
  userId: string,
): Promise<HomePageCache | null> {
  const cached = await readJsonCache<HomePageCache>(getHomeCacheKey(userId));
  if (
    !cached ||
    typeof cached !== "object" ||
    cached.version !== HOME_CACHE_VERSION ||
    cached.userId !== userId
  ) {
    return null;
  }

  const base = createEmptyHomeCache(userId, cached.dateStr);
  return {
    ...base,
    ...cached,
    logsLast7d: Array.isArray(cached.logsLast7d) ? cached.logsLast7d : [],
    todayEngineRecs: Array.isArray(cached.todayEngineRecs)
      ? cached.todayEngineRecs
      : [],
    goalRecommendationsByGoal:
      cached.goalRecommendationsByGoal &&
      typeof cached.goalRecommendationsByGoal === "object"
        ? cached.goalRecommendationsByGoal
        : {},
    restSuggestions: cached.restSuggestions ?? null,
    critique: cached.critique ?? null,
    snapshotFallback: {
      ...base.snapshotFallback,
      ...(cached.snapshotFallback ?? {}),
    },
  };
}

export async function writeHomeCache(
  userId: string,
  cache: HomePageCache,
): Promise<void> {
  await writeJsonCache<HomePageCache>(getHomeCacheKey(userId), {
    ...cache,
    version: HOME_CACHE_VERSION,
    userId,
    updatedAt: new Date().toISOString(),
  });
}

export async function clearHomeCache(userId: string): Promise<void> {
  await removeJsonCache(getHomeCacheKey(userId));
}
