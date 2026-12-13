import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FitnessLevel,
  getLocalDateString,
  getTodayName,
  GoalRecommendation,
  GoalType,
  isRestFocus,
  WorkoutLog,
} from "../app/types";
import { TodayRecommendation } from "../app/recommendation/recommendationEngine";
import {
  buildRecentWorkoutSummaries,
  collectRecentMusclesWorked,
  computeHomeStatsAndEngine,
  createEmptyHomeCache,
  HomePageCache,
  readHomeCache,
  syncTodayLogsIntoCachedWindow,
  WorkoutCritique,
  writeHomeCache,
} from "../app/services/homeCacheService";
import {
  getGoalRecommendations,
  getRestDaySuggestions,
  getWorkoutCritique,
} from "../app/services/recommendationService";
import { fetchWorkoutLogsLast7Days } from "../app/services/workoutLogService";
import { logger } from "../utils/logger";
import { useAuth } from "./AuthContext";
import { useWorkout } from "./WorkoutContext";

type HomeDataContextValue = {
  isHydrated: boolean;
  isRefreshing: boolean;
  displayName: string;
  todayFocus: string;
  todaysExerciseCount: number;
  isRestDay: boolean;
  streak: number;
  weeklyLogsCount: number;
  todayEngineRecs: TodayRecommendation[];
  engineLoading: boolean;
  engineError: string | null;
  selectedGoal: GoalType | null;
  recommendations: GoalRecommendation[];
  goalLoading: boolean;
  goalError: string | null;
  restSuggestions: GoalRecommendation[];
  restLoading: boolean;
  restError: string | null;
  critique: WorkoutCritique | null;
  critiqueLoaded: boolean;
  critiqueLoading: boolean;
  critiqueError: string | null;
  ensureHomeDataLoaded: () => Promise<void>;
  refreshHomeData: () => Promise<void>;
  selectAndLoadGoalRecommendations: (
    goal: GoalType,
    options?: { force?: boolean },
  ) => Promise<void>;
  loadRestSuggestionsIfNeeded: (options?: { force?: boolean }) => Promise<void>;
  loadWeeklyCritique: (options?: { force?: boolean }) => Promise<void>;
  invalidateLogsCache: () => void;
};

const HomeDataContext = createContext<HomeDataContextValue | undefined>(
  undefined,
);

export function HomeDataProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const {
    state: workoutState,
    isInitialized: workoutInitialized,
    todayLoggedIds,
    getDayFocus,
    refreshTodayLogs,
  } = useWorkout();

  const [cache, setCache] = useState<HomePageCache | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [engineLoading, setEngineLoading] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [goalLoading, setGoalLoading] = useState(false);
  const [goalError, setGoalError] = useState<string | null>(null);

  const [restLoading, setRestLoading] = useState(false);
  const [restError, setRestError] = useState<string | null>(null);

  const [critiqueLoading, setCritiqueLoading] = useState(false);
  const [critiqueError, setCritiqueError] = useState<string | null>(null);

  const cacheRef = useRef<HomePageCache | null>(null);
  const syncedDateStrRef = useRef<string | null>(null);
  const logsDirtyRef = useRef<boolean>(false);
  const inFlightLogsSyncRef = useRef<Promise<WorkoutLog[]> | null>(null);
  const inFlightRestRef = useRef<Promise<void> | null>(null);
  const activeUserIdRef = useRef<string | null>(null);
  const prevTodayLoggedKeyRef = useRef<string | null>(null);

  const commitCache = useCallback(
    (
      updater: (prev: HomePageCache) => HomePageCache,
      options?: { persist?: boolean },
    ) => {
      const userId = activeUserIdRef.current;
      if (!userId) return null;

      const base = cacheRef.current ?? createEmptyHomeCache(userId);
      const next = updater(base);
      cacheRef.current = next;
      setCache(next);

      if (options?.persist !== false) {
        writeHomeCache(userId, next).catch((error) =>
          logger.warn("Failed to persist home page cache", { userId, error }),
        );
      }

      return next;
    },
    [],
  );

  // Hydrate Home cache immediately from app file cache on user sign-in / app start
  useEffect(() => {
    const userId = user?.id ?? null;
    activeUserIdRef.current = userId;
    syncedDateStrRef.current = null;
    logsDirtyRef.current = false;
    inFlightLogsSyncRef.current = null;
    inFlightRestRef.current = null;
    prevTodayLoggedKeyRef.current = null;
    setEngineError(null);
    setGoalError(null);
    setRestError(null);
    setCritiqueError(null);
    setEngineLoading(false);
    setGoalLoading(false);
    setRestLoading(false);
    setCritiqueLoading(false);

    if (!userId) {
      cacheRef.current = null;
      setCache(null);
      setIsHydrated(false);
      return;
    }

    let active = true;
    setIsHydrated(false);

    readHomeCache(userId)
      .then((loaded) => {
        if (!active) return;
        const initial = loaded ?? createEmptyHomeCache(userId);
        cacheRef.current = initial;
        setCache(initial);
        setIsHydrated(true);
      })
      .catch((error) => {
        if (!active) return;
        logger.warn("Failed to hydrate home cache from file", { userId, error });
        const fallback = createEmptyHomeCache(userId);
        cacheRef.current = fallback;
        setCache(fallback);
        setIsHydrated(true);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  const effectiveGoal: GoalType = useMemo(() => {
    const profileGoal = profile?.goals?.[0] as GoalType | undefined;
    return cache?.selectedGoal ?? profileGoal ?? "fat_loss";
  }, [cache?.selectedGoal, profile?.goals]);

  const effectiveFitnessLevel: FitnessLevel = useMemo(
    () => (profile?.fitness_level as FitnessLevel | undefined) ?? "beginner",
    [profile?.fitness_level],
  );

  const todayName = getTodayName();
  const liveTodayFocus = getDayFocus(todayName);
  const liveTodaysExerciseCount = (workoutState.dayPlan[todayName] ?? []).length;
  const liveDisplayName =
    profile?.display_name || user?.email?.split("@")[0] || "Athlete";

  const displayName =
    profile?.display_name ||
    cache?.snapshotFallback.displayName ||
    liveDisplayName;
  const todayFocus = workoutInitialized
    ? liveTodayFocus
    : (cache?.snapshotFallback.todayFocus ?? liveTodayFocus);
  const todaysExerciseCount = workoutInitialized
    ? liveTodaysExerciseCount
    : (cache?.snapshotFallback.todaysExerciseCount ?? liveTodaysExerciseCount);
  const isRestDay = isRestFocus(todayFocus);

  // Keep snapshotFallback persisted when live context values change
  useEffect(() => {
    if (!user?.id || !isHydrated) return;
    const prev = cacheRef.current?.snapshotFallback;
    const nextFallback = {
      displayName: profile?.display_name || prev?.displayName || liveDisplayName,
      todayFocus: workoutInitialized ? liveTodayFocus : (prev?.todayFocus ?? liveTodayFocus),
      todaysExerciseCount: workoutInitialized
        ? liveTodaysExerciseCount
        : (prev?.todaysExerciseCount ?? liveTodaysExerciseCount),
      isRestDay: isRestFocus(
        workoutInitialized ? liveTodayFocus : (prev?.todayFocus ?? liveTodayFocus),
      ),
    };

    if (
      prev &&
      prev.displayName === nextFallback.displayName &&
      prev.todayFocus === nextFallback.todayFocus &&
      prev.todaysExerciseCount === nextFallback.todaysExerciseCount &&
      prev.isRestDay === nextFallback.isRestDay
    ) {
      return;
    }

    commitCache((current) => ({
      ...current,
      snapshotFallback: nextFallback,
    }));
  }, [
    user?.id,
    isHydrated,
    workoutInitialized,
    profile?.display_name,
    liveDisplayName,
    liveTodayFocus,
    liveTodaysExerciseCount,
    commitCache,
  ]);

  const syncLogsFromServer = useCallback(
    async (options?: { force?: boolean }): Promise<WorkoutLog[]> => {
      const userId = activeUserIdRef.current;
      if (!userId) return [];

      const today = new Date();
      const todayStr = getLocalDateString(today);
      const current = cacheRef.current;

      if (
        !options?.force &&
        syncedDateStrRef.current === todayStr &&
        !logsDirtyRef.current &&
        current
      ) {
        return current.logsLast7d;
      }

      if (inFlightLogsSyncRef.current) {
        return inFlightLogsSyncRef.current;
      }

      const promise = (async () => {
        try {
          const logs = await fetchWorkoutLogsLast7Days({
            userId,
            today,
            throwOnError: true,
          });

          if (activeUserIdRef.current !== userId) return [];

          const computed = computeHomeStatsAndEngine({
            logsLast7d: logs,
            todayLoggedIds,
            exercises: workoutState.exercises,
            goal: effectiveGoal,
            fitnessLevel: effectiveFitnessLevel,
            today,
          });

          syncedDateStrRef.current = todayStr;
          logsDirtyRef.current = false;

          commitCache((prev) => ({
            ...prev,
            dateStr: todayStr,
            logsLast7d: computed.logsLast7d,
            logsSyncedAt: new Date().toISOString(),
            logsDateStr: todayStr,
            streak: computed.streak,
            weeklyLogsCount: computed.weeklyLogsCount,
            todayEngineRecs: computed.todayEngineRecs,
            engineGoal: effectiveGoal,
            engineFitnessLevel: effectiveFitnessLevel,
          }));

          return computed.logsLast7d;
        } finally {
          inFlightLogsSyncRef.current = null;
        }
      })();

      inFlightLogsSyncRef.current = promise;
      return promise;
    },
    [
      todayLoggedIds,
      workoutState.exercises,
      effectiveGoal,
      effectiveFitnessLevel,
      commitCache,
    ],
  );

  const ensureHomeDataLoaded = useCallback(async () => {
    const userId = user?.id;
    if (!userId || !isHydrated) return;

    const today = new Date();
    const todayStr = getLocalDateString(today);
    const current = cacheRef.current;

    // Already synced in this session for today & no log invalidations -> zero server calls
    if (
      syncedDateStrRef.current === todayStr &&
      !logsDirtyRef.current &&
      current
    ) {
      return;
    }

    const hasUsableCache = Boolean(
      current &&
        (current.logsSyncedAt !== null || current.todayEngineRecs.length > 0),
    );

    try {
      if (!hasUsableCache) {
        setEngineLoading(true);
      }
      setEngineError(null);
      await syncLogsFromServer();
    } catch (error) {
      logger.error("Failed to load home engine/logs data", { error, userId });
      if (!hasUsableCache) {
        setEngineError("Could not load today's recommendations.");
      }
    } finally {
      setEngineLoading(false);
    }
  }, [user?.id, isHydrated, syncLogsFromServer]);

  // Recompute Smart Engine locally whenever exercises, goal, or fitnessLevel change (0 server calls)
  useEffect(() => {
    if (!user?.id || !isHydrated || workoutState.exercises.length === 0) {
      return;
    }

    const current = cacheRef.current;
    if (!current) return;

    const today = new Date();
    const todayStr = getLocalDateString(today);
    const needsRecompute =
      current.dateStr !== todayStr ||
      current.todayEngineRecs.length === 0 ||
      current.engineGoal !== effectiveGoal ||
      current.engineFitnessLevel !== effectiveFitnessLevel;

    if (!needsRecompute) return;

    const computed = computeHomeStatsAndEngine({
      logsLast7d: current.logsLast7d,
      todayLoggedIds,
      exercises: workoutState.exercises,
      goal: effectiveGoal,
      fitnessLevel: effectiveFitnessLevel,
      today,
    });

    commitCache((prev) => ({
      ...prev,
      dateStr: todayStr,
      logsLast7d: computed.logsLast7d,
      streak: computed.streak,
      weeklyLogsCount: computed.weeklyLogsCount,
      todayEngineRecs: computed.todayEngineRecs,
      engineGoal: effectiveGoal,
      engineFitnessLevel: effectiveFitnessLevel,
    }));
  }, [
    user?.id,
    isHydrated,
    workoutState.exercises,
    effectiveGoal,
    effectiveFitnessLevel,
    todayLoggedIds,
    commitCache,
  ]);

  // Sync today's logged/unlogged exercises locally into cached logs & stats (0 server calls)
  useEffect(() => {
    if (!user?.id || !isHydrated || !workoutInitialized) return;

    const key = [...todayLoggedIds].sort((a, b) => a - b).join(",");
    if (prevTodayLoggedKeyRef.current === null) {
      prevTodayLoggedKeyRef.current = key;
      // Still reconcile initial todayLoggedIds into streak/count locally
    } else if (prevTodayLoggedKeyRef.current === key) {
      return;
    }
    prevTodayLoggedKeyRef.current = key;

    const current = cacheRef.current;
    if (!current) return;

    const today = new Date();
    const todayStr = getLocalDateString(today);
    const syncedWindowLogs = syncTodayLogsIntoCachedWindow({
      logsLast7d: current.logsLast7d,
      userId: user.id,
      todayStr,
      todayLoggedIds,
      today,
    });

    const computed = computeHomeStatsAndEngine({
      logsLast7d: syncedWindowLogs,
      todayLoggedIds,
      exercises: workoutState.exercises,
      goal: effectiveGoal,
      fitnessLevel: effectiveFitnessLevel,
      today,
    });

    if (
      computed.streak === current.streak &&
      computed.weeklyLogsCount === current.weeklyLogsCount &&
      computed.logsLast7d.length === current.logsLast7d.length &&
      current.todayEngineRecs.length === computed.todayEngineRecs.length
    ) {
      return;
    }

    commitCache((prev) => ({
      ...prev,
      dateStr: todayStr,
      logsLast7d: computed.logsLast7d,
      streak: computed.streak,
      weeklyLogsCount: computed.weeklyLogsCount,
      todayEngineRecs:
        workoutState.exercises.length > 0
          ? computed.todayEngineRecs
          : prev.todayEngineRecs,
      engineGoal: effectiveGoal,
      engineFitnessLevel: effectiveFitnessLevel,
    }));
  }, [
    user?.id,
    isHydrated,
    workoutInitialized,
    todayLoggedIds,
    workoutState.exercises,
    effectiveGoal,
    effectiveFitnessLevel,
    commitCache,
  ]);

  const getLogsForAI = useCallback(async (): Promise<WorkoutLog[]> => {
    const current = cacheRef.current;
    const todayStr = getLocalDateString();

    if (
      current &&
      (syncedDateStrRef.current === todayStr || current.logsSyncedAt !== null) &&
      !logsDirtyRef.current
    ) {
      return current.logsLast7d;
    }

    try {
      return await syncLogsFromServer();
    } catch (error) {
      logger.warn("Using cached 7d logs for AI request after sync failure", {
        error,
      });
      return current?.logsLast7d ?? [];
    }
  }, [syncLogsFromServer]);

  const selectAndLoadGoalRecommendations = useCallback(
    async (goal: GoalType, options?: { force?: boolean }) => {
      const force = options?.force ?? false;
      const current = cacheRef.current;
      const existing = current?.goalRecommendationsByGoal?.[goal];

      setGoalError(null);
      commitCache((prev) => ({
        ...prev,
        selectedGoal: goal,
      }));

      if (!force && existing && existing.items.length > 0) {
        return;
      }

      try {
        setGoalLoading(true);
        const logs = user?.id ? await getLogsForAI() : [];
        const recentWorkouts = buildRecentWorkoutSummaries(
          logs,
          workoutState.exercises,
        );

        const recs = await getGoalRecommendations({
          goal,
          count: 5,
          fitnessLevel: profile?.fitness_level ?? undefined,
          bio: profile?.bio ?? undefined,
          recentWorkouts,
        });

        commitCache((prev) => ({
          ...prev,
          selectedGoal: goal,
          goalRecommendationsByGoal: {
            ...prev.goalRecommendationsByGoal,
            [goal]: {
              items: recs,
              updatedAt: new Date().toISOString(),
            },
          },
        }));
        logger.info("Goal recommendations loaded", {
          goal,
          count: recs.length,
        });
      } catch (error) {
        logger.error("Goal recommendations failed", { goal, error });
        setGoalError("Could not load recommendations. Please try again.");
      } finally {
        setGoalLoading(false);
      }
    },
    [
      user?.id,
      profile?.fitness_level,
      profile?.bio,
      workoutState.exercises,
      getLogsForAI,
      commitCache,
    ],
  );

  const loadRestSuggestionsIfNeeded = useCallback(
    async (options?: { force?: boolean }) => {
      if (!user?.id || !isHydrated) return;

      // This callback is recreated as startup data arrives; share one request between calls.
      if (inFlightRestRef.current) return inFlightRestRef.current;

      const userId = user.id;
      const force = options?.force ?? false;
      const today = new Date();
      const todayStr = getLocalDateString(today);
      const cachedRest = cacheRef.current?.restSuggestions;

      if (
        !force &&
        cachedRest &&
        cachedRest.dateStr === todayStr &&
        cachedRest.items.length > 0
      ) {
        return;
      }

      const run = async () => {
        try {
          setRestLoading(true);
          setRestError(null);

          const logs = await getLogsForAI();
          const recentMuscles = collectRecentMusclesWorked(
            logs,
            workoutState.exercises,
            today,
          );

          const recs = await getRestDaySuggestions({
            musclesWorkedRecently: recentMuscles,
            fitnessLevel: profile?.fitness_level ?? undefined,
          });
          if (activeUserIdRef.current !== userId) return;

          commitCache((prev) => ({
            ...prev,
            restSuggestions: {
              items: recs,
              dateStr: todayStr,
              updatedAt: new Date().toISOString(),
            },
          }));
          logger.info("Rest day suggestions loaded", { count: recs.length });
        } catch (error) {
          logger.error("Failed to load rest day suggestions", { error });
          if (activeUserIdRef.current === userId) {
            setRestError("Could not load recovery suggestions.");
          }
        } finally {
          if (activeUserIdRef.current === userId) setRestLoading(false);
        }
      };

      const promise = run().finally(() => {
        if (inFlightRestRef.current === promise) inFlightRestRef.current = null;
      });
      inFlightRestRef.current = promise;
      return promise;
    },
    [
      user?.id,
      isHydrated,
      workoutState.exercises,
      profile?.fitness_level,
      getLogsForAI,
      commitCache,
    ],
  );

  const loadWeeklyCritique = useCallback(
    async (options?: { force?: boolean }) => {
      if (!user?.id || !isHydrated) return;

      const force = options?.force ?? false;
      if (!force && cacheRef.current?.critique) {
        return;
      }

      try {
        setCritiqueLoading(true);
        setCritiqueError(null);

        const logs = await getLogsForAI();
        const recentWorkouts = buildRecentWorkoutSummaries(
          logs,
          workoutState.exercises,
        );

        const result = await getWorkoutCritique({
          recentWorkouts,
          fitnessLevel: profile?.fitness_level ?? undefined,
          bio: profile?.bio ?? undefined,
        });

        commitCache((prev) => ({
          ...prev,
          critique: {
            data: result,
            updatedAt: new Date().toISOString(),
          },
        }));
        logger.info("Workout critique loaded");
      } catch (error) {
        logger.error("Failed to load workout critique", { error });
        setCritiqueError(
          "Could not load your weekly analysis. Try again later.",
        );
      } finally {
        setCritiqueLoading(false);
      }
    },
    [
      user?.id,
      isHydrated,
      workoutState.exercises,
      profile?.fitness_level,
      profile?.bio,
      getLogsForAI,
      commitCache,
    ],
  );

  const refreshHomeData = useCallback(async () => {
    if (!user?.id) return;

    setIsRefreshing(true);
    setEngineError(null);
    try {
      // Syncs queued logs first, so the fetch below includes them.
      await refreshTodayLogs();
      await syncLogsFromServer({ force: true });
      if (isRestDay) {
        await loadRestSuggestionsIfNeeded({ force: true });
      }
    } catch (error) {
      logger.error("Failed to refresh home data", { error, userId: user.id });
      setEngineError("Could not refresh today's data.");
    } finally {
      setIsRefreshing(false);
    }
  }, [
    user?.id,
    isRestDay,
    refreshTodayLogs,
    syncLogsFromServer,
    loadRestSuggestionsIfNeeded,
  ]);

  const invalidateLogsCache = useCallback(() => {
    logsDirtyRef.current = true;
  }, []);

  const selectedGoal = cache?.selectedGoal ?? null;
  const recommendations = useMemo(() => {
    if (!selectedGoal) return [];
    return cache?.goalRecommendationsByGoal?.[selectedGoal]?.items ?? [];
  }, [selectedGoal, cache?.goalRecommendationsByGoal]);

  const restSuggestions = useMemo(() => {
    const todayStr = getLocalDateString();
    if (cache?.restSuggestions?.dateStr !== todayStr) return [];
    return cache.restSuggestions.items;
  }, [cache?.restSuggestions]);

  const value = useMemo<HomeDataContextValue>(
    () => ({
      isHydrated,
      isRefreshing,
      displayName,
      todayFocus,
      todaysExerciseCount,
      isRestDay,
      streak: cache?.streak ?? 0,
      weeklyLogsCount: cache?.weeklyLogsCount ?? 0,
      todayEngineRecs: cache?.todayEngineRecs ?? [],
      engineLoading,
      engineError,
      selectedGoal,
      recommendations,
      goalLoading,
      goalError,
      restSuggestions,
      restLoading,
      restError,
      critique: cache?.critique?.data ?? null,
      critiqueLoaded: Boolean(cache?.critique),
      critiqueLoading,
      critiqueError,
      ensureHomeDataLoaded,
      refreshHomeData,
      selectAndLoadGoalRecommendations,
      loadRestSuggestionsIfNeeded,
      loadWeeklyCritique,
      invalidateLogsCache,
    }),
    [
      isHydrated,
      isRefreshing,
      displayName,
      todayFocus,
      todaysExerciseCount,
      isRestDay,
      cache?.streak,
      cache?.weeklyLogsCount,
      cache?.todayEngineRecs,
      cache?.critique,
      engineLoading,
      engineError,
      selectedGoal,
      recommendations,
      goalLoading,
      goalError,
      restSuggestions,
      restLoading,
      restError,
      critiqueLoading,
      critiqueError,
      ensureHomeDataLoaded,
      refreshHomeData,
      selectAndLoadGoalRecommendations,
      loadRestSuggestionsIfNeeded,
      loadWeeklyCritique,
      invalidateLogsCache,
    ],
  );

  return (
    <HomeDataContext.Provider value={value}>
      {children}
    </HomeDataContext.Provider>
  );
}

export function useHomeData() {
  const context = useContext(HomeDataContext);
  if (!context) {
    throw new Error("useHomeData must be used within a HomeDataProvider");
  }
  return context;
}
