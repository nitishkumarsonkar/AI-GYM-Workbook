import React, {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  ReactNode,
} from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  buildDefaultSets,
  DAY_FOCUS,
  DayExerciseSets,
  DayFocusMap,
  DEFAULT_DAY_PLAN,
  DayPlan,
  Exercise,
  getLocalDateString,
  getTodayName,
  IntensityLevel,
  PlannedSet,
  WeightUnit,
} from "../app/types";
import {
  fetchUserPlan,
  addExerciseToPlan,
  removeExerciseFromPlan,
  updateExerciseSetsInPlan,
  fetchExercises,
  fetchUserDayFocus,
  upsertUserDayFocus,
} from "../app/services/workoutService";
import { getSessionUser } from "../app/services/authService";
import { logger } from "../utils/logger";
import {
  deleteWorkoutLogsForDate,
  fetchLoggedSnapshotsForDate,
  flushPendingLogs,
  LEGACY_LOG_SNAPSHOT,
  serializeSetsSnapshot,
  upsertWorkoutLogForDate,
} from "../app/services/workoutLogService";
import { readJsonCache, writeJsonCache } from "../app/utils/fileCache";
import { useAuth } from "./AuthContext";

// ─── Types ───────────────────────────────────────────────────────────

const LB_PER_KG = 2.2046226218;

function prepareSetsForHistory(sets: PlannedSet[], unit: WeightUnit): PlannedSet[] {
  if (unit !== "lbs") {
    return sets.map((row) => ({
      ...row,
      weight_unit: "kg",
    }));
  }
  return sets.map((row) => {
    const weightKg = Number(row.weight);
    return {
      ...row,
      weight:
        row.weight.trim() !== "" && Number.isFinite(weightKg)
          ? String(Number((weightKg * LB_PER_KG).toFixed(1)))
          : row.weight,
      weight_unit: "lbs",
    };
  });
}

type Action =
  | { type: "SET_PLAN"; payload: DayPlan }
  | { type: "SET_DAY_SETS"; payload: DayExerciseSets }
  | { type: "SET_DAY_FOCUS"; payload: DayFocusMap }
  | { type: "UPDATE_DAY_FOCUS"; day: string; focus: string }
  | {
      type: "SET_TODAY_SNAPSHOTS";
      date: string;
      payload: Record<number, string>;
      units?: Record<number, WeightUnit>;
    }
  | {
      type: "UPSERT_TODAY_SNAPSHOTS";
      date: string;
      entries: Array<{ exerciseId: number; snapshot: string; unit?: WeightUnit }>;
    }
  | { type: "REMOVE_TODAY_SNAPSHOT"; exerciseId: number }
  | { type: "MARK_LEGACY_DIRTY"; exerciseId: number }
  | { type: "ADD_EXERCISE_TO_DAY"; day: string; exerciseId: number }
  | { type: "REMOVE_EXERCISE_FROM_DAY"; day: string; exerciseId: number }
  | { type: "UPDATE_EXERCISE_SETS"; day: string; exerciseId: number; sets: PlannedSet[] }
  | { type: "UPSERT_EXERCISE"; payload: Exercise }
  | { type: "UPSERT_EXERCISES"; payload: Exercise[] };

type WorkoutState = {
  dayPlan: DayPlan;
  daySets: DayExerciseSets;
  dayFocus: DayFocusMap;
  exercises: Exercise[];
  /** Local date (YYYY-MM-DD) that the logged snapshots below belong to. */
  todayLogDate: string;
  todayLoggedSnapshots: Record<number, string>;
  todayLoggedUnits: Record<number, WeightUnit>;
};

export type LogSingleResult = {
  ok: boolean;
  queuedOffline: boolean;
  requiresAuth?: boolean;
};

export type LogAllResult = {
  loggedCount: number;
  queuedCount: number;
  requiresAuth?: boolean;
};

type WorkoutContextType = {
  state: WorkoutState;
  isInitialized: boolean;
  isOffline: boolean;
  todayLoggedIds: number[];
  todayLoggedSet: Set<number>;
  isExerciseLoggedToday: (exerciseId: number) => boolean;
  isExerciseLogDirty: (
    dayName: string,
    exerciseId: number,
    weightUnit?: WeightUnit,
  ) => boolean;
  getLoggedWeightUnit: (exerciseId: number) => WeightUnit;
  addExerciseToDay: (day: string, exerciseId: number) => Promise<boolean>;
  removeExerciseFromDay: (day: string, exerciseId: number) => Promise<boolean>;
  getExerciseSets: (day: string, exerciseId: number) => PlannedSet[];
  updateExerciseSets: (day: string, exerciseId: number, sets: PlannedSet[]) => void;
  getDayFocus: (day: string) => string;
  updateDayFocus: (day: string, focus: string) => Promise<boolean>;
  logTodayExercise: (params: {
    exerciseId: number;
    dayName?: string;
    intensity?: IntensityLevel | null;
    weightUnit?: WeightUnit;
  }) => Promise<LogSingleResult>;
  logAllTodayExercises: (params: {
    exerciseIds: number[];
    dayName?: string;
    intensity?: IntensityLevel | null;
    weightUnits?: Record<number, WeightUnit>;
  }) => Promise<LogAllResult>;
  refreshTodayLogs: () => Promise<void>;
  upsertExercise: (exercise: Exercise) => void;
  upsertExercises: (exercises: Exercise[]) => void;
  // Helpers mimicking old exerciseData API
  getExerciseById: (id: number) => Exercise | undefined;
  getExercisesByCategory: (category: "cardio" | "gym") => Exercise[];
  getExercisesByTag: (tag: string) => Exercise[];
  getUniqueTags: (category?: "cardio" | "gym") => string[];
  getExercisesByIds: (ids: number[]) => Exercise[];
};

// ─── Reducer ─────────────────────────────────────────────────────────

function workoutReducer(
  state: WorkoutState,
  action: Action | { type: "SET_EXERCISES"; payload: Exercise[] },
): WorkoutState {
  switch (action.type) {
    case "SET_EXERCISES":
      return { ...state, exercises: action.payload };
    case "SET_PLAN":
      return { ...state, dayPlan: action.payload };
    case "SET_DAY_SETS":
      return { ...state, daySets: action.payload };
    case "SET_DAY_FOCUS":
      return { ...state, dayFocus: action.payload };
    case "UPDATE_DAY_FOCUS":
      return {
        ...state,
        dayFocus: {
          ...state.dayFocus,
          [action.day]: action.focus,
        },
      };
    case "SET_TODAY_SNAPSHOTS":
      // Ignore a response for a day that has already ended.
      if (action.date !== getLocalDateString()) return state;
      return {
        ...state,
        todayLogDate: action.date,
        todayLoggedSnapshots: action.payload,
        todayLoggedUnits: action.units ?? {},
      };
    case "UPSERT_TODAY_SNAPSHOTS": {
      if (action.date !== getLocalDateString()) return state;
      const isSameDay = action.date === state.todayLogDate;
      if (isSameDay && action.entries.length === 0) return state;
      const next = isSameDay ? { ...state.todayLoggedSnapshots } : {};
      const nextUnits = isSameDay ? { ...state.todayLoggedUnits } : {};
      action.entries.forEach(({ exerciseId, snapshot, unit }) => {
        const normalizedId = Number(exerciseId);
        next[normalizedId] = snapshot;
        if (unit) {
          nextUnits[normalizedId] = unit;
        }
      });
      return {
        ...state,
        todayLogDate: action.date,
        todayLoggedSnapshots: next,
        todayLoggedUnits: nextUnits,
      };
    }
    case "REMOVE_TODAY_SNAPSHOT": {
      const normalizedId = Number(action.exerciseId);
      if (!Object.prototype.hasOwnProperty.call(state.todayLoggedSnapshots, normalizedId)) {
        return state;
      }
      const next = { ...state.todayLoggedSnapshots };
      const nextUnits = { ...state.todayLoggedUnits };
      delete next[normalizedId];
      delete nextUnits[normalizedId];
      return {
        ...state,
        todayLoggedSnapshots: next,
        todayLoggedUnits: nextUnits,
      };
    }
    case "MARK_LEGACY_DIRTY": {
      const normalizedId = Number(action.exerciseId);
      if (state.todayLoggedSnapshots[normalizedId] !== LEGACY_LOG_SNAPSHOT) {
        return state;
      }
      return {
        ...state,
        todayLoggedSnapshots: {
          ...state.todayLoggedSnapshots,
          [normalizedId]: "",
        },
      };
    }
    case "ADD_EXERCISE_TO_DAY": {
      const current = state.dayPlan[action.day] || [];
      const normalizedId = Number(action.exerciseId);
      if (current.some((id) => Number(id) === normalizedId)) return state;
      return {
        ...state,
        dayPlan: {
          ...state.dayPlan,
          [action.day]: [...current, normalizedId],
        },
      };
    }
    case "REMOVE_EXERCISE_FROM_DAY": {
      const current = state.dayPlan[action.day] || [];
      const normalizedId = Number(action.exerciseId);
      const daySetsForDay = { ...(state.daySets[action.day] || {}) };
      delete daySetsForDay[normalizedId];
      return {
        ...state,
        dayPlan: {
          ...state.dayPlan,
          [action.day]: current.filter((id) => Number(id) !== normalizedId),
        },
        daySets: {
          ...state.daySets,
          [action.day]: daySetsForDay,
        },
      };
    }
    case "UPDATE_EXERCISE_SETS": {
      const normalizedId = Number(action.exerciseId);
      return {
        ...state,
        daySets: {
          ...state.daySets,
          [action.day]: {
            ...(state.daySets[action.day] || {}),
            [normalizedId]: action.sets,
          },
        },
      };
    }
    case "UPSERT_EXERCISE": {
      const existingIndex = state.exercises.findIndex(
        (exercise) => exercise.id === action.payload.id,
      );

      if (existingIndex === -1) {
        return { ...state, exercises: [...state.exercises, action.payload] };
      }

      const nextExercises = [...state.exercises];
      nextExercises[existingIndex] = action.payload;
      return { ...state, exercises: nextExercises };
    }
    case "UPSERT_EXERCISES": {
      if (action.payload.length === 0) return state;
      const indexById = new Map<number, number>();
      state.exercises.forEach((ex, idx) => indexById.set(ex.id, idx));

      const nextExercises = [...state.exercises];
      for (const item of action.payload) {
        const idx = indexById.get(item.id);
        if (idx === undefined) {
          indexById.set(item.id, nextExercises.length);
          nextExercises.push(item);
        } else {
          nextExercises[idx] = item;
        }
      }
      return { ...state, exercises: nextExercises };
    }
    default:
      return state;
  }
}

// ─── Context ─────────────────────────────────────────────────────────

const WorkoutContext = createContext<WorkoutContextType | undefined>(undefined);

const STORAGE_KEY = "@gym_workout_plan";
const SETS_STORAGE_KEY = "@gym_workout_sets";
const DAY_FOCUS_STORAGE_KEY = "@gym_day_focus";
const LEGACY_EXERCISES_CACHE_KEY = "@gym_exercises_cache";
const EXERCISES_FILE_CACHE_KEY = "exercises";
const getPlanFileCacheKey = (userId: string) => `plan_${userId}`;
const getSetsFileCacheKey = (userId: string) => `sets_${userId}`;
const getTodayLogsFileCacheKey = (userId: string) => `today_logs_${userId}`;
// Also bounds how long a queued log waits once the connection returns.
const DAY_AND_SYNC_CHECK_MS = 60_000;

type TodayLogsCache = {
  date: string;
  snapshots: Record<number, string>;
  units: Record<number, WeightUnit>;
};

const getFocusFileCacheKey = (userId: string) => `day_focus_${userId}`;

const getUserStorageKey = (baseKey: string, userId: string) =>
  `${baseKey}_${userId}`;

async function readMigratedJsonCache<T>(
  fileKey: string,
  legacyStorageKey: string,
): Promise<T | null> {
  const fromFile = await readJsonCache<T>(fileKey);
  if (fromFile !== null) {
    return fromFile;
  }

  try {
    const legacyRaw = await AsyncStorage.getItem(legacyStorageKey);
    if (!legacyRaw) return null;
    const parsed = JSON.parse(legacyRaw) as T;
    await writeJsonCache(fileKey, parsed);
    return parsed;
  } catch (error) {
    logger.warn("Failed to migrate legacy workout cache", {
      fileKey,
      legacyStorageKey,
      error,
    });
    return null;
  }
}

export function WorkoutProvider({ children }: { children: ReactNode }) {
  const { user: authUser, isLoading: authLoading } = useAuth();
  const [isInitialized, setIsInitialized] = React.useState(false);
  const [isOffline, setIsOffline] = React.useState(false);
  const saveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const [state, dispatch] = useReducer(workoutReducer, {
    dayPlan: DEFAULT_DAY_PLAN,
    daySets: {},
    dayFocus: { ...DAY_FOCUS },
    exercises: [],
    todayLogDate: getLocalDateString(),
    todayLoggedSnapshots: {},
    todayLoggedUnits: {},
  });
  const activeUserIdRef = useRef<string | null>(null);
  activeUserIdRef.current = authUser?.id ?? null;

  // Clear pending debounce timers on unmount
  useEffect(() => {
    return () => {
      Object.values(saveTimersRef.current).forEach(clearTimeout);
      saveTimersRef.current = {};
    };
  }, []);

  const refreshTodayLogs = useCallback(async () => {
    const userId = authUser?.id;
    if (!userId) {
      dispatch({
        type: "SET_TODAY_SNAPSHOTS",
        date: getLocalDateString(),
        payload: {},
        units: {},
      });
      return;
    }

    await flushPendingLogs(userId);
    const date = getLocalDateString();
    const { remoteOk, snapshots, units } = await fetchLoggedSnapshotsForDate({
      userId,
      dateStr: date,
    });
    if (activeUserIdRef.current !== userId) return;

    if (remoteOk) {
      dispatch({ type: "SET_TODAY_SNAPSHOTS", date, payload: snapshots, units });
      return;
    }
    // Server unreachable: keep what is already known and only add queued logs.
    dispatch({
      type: "UPSERT_TODAY_SNAPSHOTS",
      date,
      entries: Object.entries(snapshots).map(([id, snapshot]) => ({
        exerciseId: Number(id),
        snapshot,
        unit: units[Number(id)],
      })),
    });
  }, [authUser?.id]);

  // Load exercises & plan only once auth is resolved and a user is signed in
  useEffect(() => {
    if (authLoading) return;

    let active = true;

    if (!authUser) {
      Object.values(saveTimersRef.current).forEach(clearTimeout);
      saveTimersRef.current = {};
      dispatch({ type: "SET_PLAN", payload: DEFAULT_DAY_PLAN });
      dispatch({ type: "SET_DAY_SETS", payload: {} });
      dispatch({ type: "SET_DAY_FOCUS", payload: { ...DAY_FOCUS } });
      dispatch({ type: "SET_EXERCISES", payload: [] });
      dispatch({
        type: "SET_TODAY_SNAPSHOTS",
        date: getLocalDateString(),
        payload: {},
        units: {},
      });
      setIsOffline(false);
      setIsInitialized(false);
      // Remove legacy unscoped keys so signed-out state never retains prior user data
      AsyncStorage.multiRemove([
        STORAGE_KEY,
        SETS_STORAGE_KEY,
        DAY_FOCUS_STORAGE_KEY,
      ]).catch((e) =>
        logger.warn("Failed to clear legacy workout storage keys", { error: e }),
      );
      return;
    }

    const userId = authUser.id;
    const planKey = getUserStorageKey(STORAGE_KEY, userId);
    const setsKey = getUserStorageKey(SETS_STORAGE_KEY, userId);
    const focusKey = getUserStorageKey(DAY_FOCUS_STORAGE_KEY, userId);
    const planFileKey = getPlanFileCacheKey(userId);
    const setsFileKey = getSetsFileCacheKey(userId);
    const focusFileKey = getFocusFileCacheKey(userId);

    (async () => {
      try {
        // Hydrate exercises, plan, sets, and focus immediately from file cache (stale-while-revalidate)
        let cachedExercises = await readJsonCache<Exercise[]>(
          EXERCISES_FILE_CACHE_KEY,
        );
        if (!cachedExercises) {
          const legacyRaw = await AsyncStorage.getItem(LEGACY_EXERCISES_CACHE_KEY);
          if (legacyRaw) {
            try {
              const parsed = JSON.parse(legacyRaw);
              if (Array.isArray(parsed)) {
                cachedExercises = parsed as Exercise[];
                await writeJsonCache(EXERCISES_FILE_CACHE_KEY, cachedExercises);
              }
            } catch (parseErr) {
              logger.warn("Failed to parse legacy exercises cache", { error: parseErr });
            }
            AsyncStorage.removeItem(LEGACY_EXERCISES_CACHE_KEY).catch(() => undefined);
          }
        }
        if (cachedExercises && cachedExercises.length > 0 && active) {
          dispatch({ type: "SET_EXERCISES", payload: cachedExercises });
        }

        const [cachedPlan, cachedSetsRaw, cachedFocusRaw, cachedTodayLogs] = await Promise.all([
          readMigratedJsonCache<DayPlan>(planFileKey, planKey),
          readMigratedJsonCache<DayExerciseSets>(setsFileKey, setsKey),
          readMigratedJsonCache<DayFocusMap>(focusFileKey, focusKey),
          readJsonCache<TodayLogsCache>(getTodayLogsFileCacheKey(userId)),
        ]);
        const cachedSets: DayExerciseSets = cachedSetsRaw ?? {};
        const cachedFocus: DayFocusMap = cachedFocusRaw
          ? { ...DAY_FOCUS, ...cachedFocusRaw }
          : { ...DAY_FOCUS };

        if (active) {
          if (cachedPlan) {
            dispatch({ type: "SET_PLAN", payload: cachedPlan });
          }
          if (cachedSetsRaw) {
            dispatch({ type: "SET_DAY_SETS", payload: cachedSets });
          }
          if (cachedFocusRaw) {
            dispatch({ type: "SET_DAY_FOCUS", payload: cachedFocus });
          }
          if (cachedTodayLogs?.date === getLocalDateString()) {
            dispatch({
              type: "SET_TODAY_SNAPSHOTS",
              date: cachedTodayLogs.date,
              payload: cachedTodayLogs.snapshots ?? {},
              units: cachedTodayLogs.units ?? {},
            });
          }
        }

        // Fetch fresh Exercises from Supabase
        logger.info("Fetching exercises from Supabase...");
        try {
          const exercisesData = await fetchExercises();
          if (!active) return;
          logger.info("Fetched exercises", { count: exercisesData.length });
          dispatch({ type: "SET_EXERCISES", payload: exercisesData });
          setIsOffline(false);
          await writeJsonCache(EXERCISES_FILE_CACHE_KEY, exercisesData);
        } catch (e) {
          logger.warn("Failed to fetch exercises, using file cache", {
            error: e,
            cachedCount: cachedExercises?.length ?? 0,
          });
          if (!active) return;
          setIsOffline(true);
        }

        if (!active) return;

        logger.info("User logged in, fetching plan from Supabase...");
        try {
          const { plan: remotePlan, sets: remoteSets } = await fetchUserPlan({
            throwOnError: true,
          });
          if (!active) return;
          dispatch({ type: "SET_PLAN", payload: remotePlan });

          const mergedSets: DayExerciseSets = { ...cachedSets };
          Object.keys(remoteSets).forEach((dayKey) => {
            mergedSets[dayKey] = {
              ...(mergedSets[dayKey] || {}),
              ...remoteSets[dayKey],
            };
          });
          dispatch({ type: "SET_DAY_SETS", payload: mergedSets });
        } catch (planErr) {
          logger.warn("Failed to fetch user plan, preserving cached plan", {
            error: planErr,
            hasCachedPlan: Boolean(cachedPlan),
          });
          if (active) {
            setIsOffline(true);
          }
        }

        if (!active) return;

        const remoteFocus = await fetchUserDayFocus();
        if (!active) return;
        dispatch({
          type: "SET_DAY_FOCUS",
          payload: remoteFocus ?? cachedFocus,
        });

        await refreshTodayLogs();
      } catch (e) {
        logger.warn("Failed to load data", { error: e });
      } finally {
        if (active) setIsInitialized(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [authUser?.id, authLoading, refreshTodayLogs]);

  // Start a fresh "today" when the local date changes, and retry queued logs while the app is
  // open so they sync soon after the connection returns.
  const todayLogDateRef = useRef(state.todayLogDate);
  todayLogDateRef.current = state.todayLogDate;
  useEffect(() => {
    if (!isInitialized || !authUser?.id) return;
    const userId = authUser.id;

    const checkDayAndSync = () => {
      const date = getLocalDateString();
      if (date !== todayLogDateRef.current) {
        dispatch({ type: "SET_TODAY_SNAPSHOTS", date, payload: {}, units: {} });
        refreshTodayLogs().catch((e) =>
          logger.warn("Failed to refresh logs for the new day", { error: e }),
        );
        return;
      }
      flushPendingLogs(userId);
    };

    const timer = setInterval(checkDayAndSync, DAY_AND_SYNC_CHECK_MS);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") checkDayAndSync();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [isInitialized, authUser?.id, refreshTodayLogs]);

  useEffect(() => {
    if (!isInitialized || !authUser?.id) return;
    writeJsonCache<TodayLogsCache>(getTodayLogsFileCacheKey(authUser.id), {
      date: state.todayLogDate,
      snapshots: state.todayLoggedSnapshots,
      units: state.todayLoggedUnits,
    }).catch((e) =>
      logger.warn("Failed to persist today's logs to file cache", { error: e }),
    );
  }, [
    state.todayLogDate,
    state.todayLoggedSnapshots,
    state.todayLoggedUnits,
    isInitialized,
    authUser?.id,
  ]);

  // Persist to user-scoped file cache on every change (for fast cold start & offline)
  useEffect(() => {
    if (!isInitialized || !authUser?.id) return;
    writeJsonCache(getPlanFileCacheKey(authUser.id), state.dayPlan).catch((e) =>
      logger.warn("Failed to persist day plan to file cache", { error: e }),
    );
  }, [state.dayPlan, isInitialized, authUser?.id]);

  useEffect(() => {
    if (!isInitialized || !authUser?.id) return;
    writeJsonCache(getSetsFileCacheKey(authUser.id), state.daySets).catch((e) =>
      logger.warn("Failed to persist day sets to file cache", { error: e }),
    );
  }, [state.daySets, isInitialized, authUser?.id]);

  useEffect(() => {
    if (!isInitialized || !authUser?.id) return;
    writeJsonCache(getFocusFileCacheKey(authUser.id), state.dayFocus).catch((e) =>
      logger.warn("Failed to persist day focus to file cache", { error: e }),
    );
  }, [state.dayFocus, isInitialized, authUser?.id]);

  // Persist exercises list (including upserted/paginated items) to file cache
  useEffect(() => {
    if (!isInitialized || !authUser?.id || state.exercises.length === 0) return;
    const timer = setTimeout(() => {
      writeJsonCache(EXERCISES_FILE_CACHE_KEY, state.exercises).catch((e) =>
        logger.warn("Failed to persist exercises to file cache", { error: e }),
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [state.exercises, isInitialized, authUser?.id]);

  const getExerciseById = useCallback(
    (id: number) => state.exercises.find((ex) => ex.id === id),
    [state.exercises],
  );

  const getExerciseSets = useCallback(
    (day: string, exerciseId: number): PlannedSet[] => {
      const saved = state.daySets[day]?.[exerciseId];
      if (saved && saved.length > 0) return saved;
      const exercise = getExerciseById(exerciseId);
      return buildDefaultSets(exercise?.sets);
    },
    [state.daySets, getExerciseById],
  );

  /** Saves first, then updates local state. Resolves to false if the save failed. */
  const addExerciseToDay = async (
    day: string,
    exerciseId: number,
  ): Promise<boolean> => {
    const existing = state.daySets[day]?.[exerciseId];
    const exercise = getExerciseById(exerciseId);
    const initialSets = existing ?? buildDefaultSets(exercise?.sets);
    const ok = await addExerciseToPlan(day, exerciseId, initialSets);
    if (!ok) return false;

    dispatch({ type: "ADD_EXERCISE_TO_DAY", day, exerciseId });
    if (!existing) {
      dispatch({
        type: "UPDATE_EXERCISE_SETS",
        day,
        exerciseId,
        sets: initialSets,
      });
    }
    return true;
  };

  const removeExerciseFromDay = useCallback(
    async (day: string, exerciseId: number): Promise<boolean> => {
      const key = `${day}:${exerciseId}`;
      if (saveTimersRef.current[key]) {
        clearTimeout(saveTimersRef.current[key]);
        delete saveTimersRef.current[key];
      }

      const removed = await removeExerciseFromPlan(day, exerciseId);
      if (!removed) {
        return false;
      }

      dispatch({ type: "REMOVE_EXERCISE_FROM_DAY", day, exerciseId });

      if (day === getTodayName()) {
        const userId = authUser?.id ?? (await getSessionUser())?.id;
        if (userId) {
          await deleteWorkoutLogsForDate({
            userId,
            exerciseId,
            dateStr: getLocalDateString(),
          });
        }
        dispatch({ type: "REMOVE_TODAY_SNAPSHOT", exerciseId });
      }

      return true;
    },
    [authUser?.id],
  );

  const updateExerciseSets = (
    day: string,
    exerciseId: number,
    sets: PlannedSet[],
  ) => {
    dispatch({ type: "UPDATE_EXERCISE_SETS", day, exerciseId, sets });
    if (day === getTodayName()) {
      dispatch({ type: "MARK_LEGACY_DIRTY", exerciseId });
    }
    const key = `${day}:${exerciseId}`;
    if (saveTimersRef.current[key]) {
      clearTimeout(saveTimersRef.current[key]);
    }
    saveTimersRef.current[key] = setTimeout(() => {
      updateExerciseSetsInPlan(day, exerciseId, sets);
      delete saveTimersRef.current[key];
    }, 500);
  };

  const todayLoggedIds = useMemo(
    () => Object.keys(state.todayLoggedSnapshots).map(Number),
    [state.todayLoggedSnapshots],
  );

  const todayLoggedSet = useMemo(
    () => new Set(todayLoggedIds),
    [todayLoggedIds],
  );

  const isExerciseLoggedToday = useCallback(
    (exerciseId: number) => todayLoggedSet.has(Number(exerciseId)),
    [todayLoggedSet],
  );

  const getLoggedWeightUnit = useCallback(
    (exerciseId: number): WeightUnit =>
      state.todayLoggedUnits[Number(exerciseId)] ?? "kg",
    [state.todayLoggedUnits],
  );

  const isExerciseLogDirty = useCallback(
    (
      dayName: string,
      exerciseId: number,
      weightUnit: WeightUnit = "kg",
    ): boolean => {
      const normalizedId = Number(exerciseId);
      const snapshot = state.todayLoggedSnapshots[normalizedId];
      if (snapshot === undefined) return true;
      if (snapshot === LEGACY_LOG_SNAPSHOT) {
        return weightUnit !== (state.todayLoggedUnits[normalizedId] ?? "kg");
      }
      const currentSets = prepareSetsForHistory(
        getExerciseSets(dayName, normalizedId),
        weightUnit,
      );
      const currentSnapshot = serializeSetsSnapshot(currentSets);
      return currentSnapshot !== snapshot;
    },
    [state.todayLoggedSnapshots, state.todayLoggedUnits, getExerciseSets],
  );

  const logTodayExercise = useCallback(
    async ({
      exerciseId,
      dayName,
      intensity = null,
      weightUnit = "kg",
    }: {
      exerciseId: number;
      dayName?: string;
      intensity?: IntensityLevel | null;
      weightUnit?: WeightUnit;
    }): Promise<LogSingleResult> => {
      const userId = authUser?.id ?? (await getSessionUser())?.id;
      if (!userId) {
        return { ok: false, queuedOffline: false, requiresAuth: true };
      }

      const targetDay = dayName ?? getTodayName();
      const setsData = getExerciseSets(targetDay, exerciseId);
      const historySets = prepareSetsForHistory(setsData, weightUnit);
      const performedAt = getLocalDateString();

      const ok = await upsertWorkoutLogForDate({
        userId,
        exerciseId,
        performedAt,
        setsData: historySets,
        intensity,
      });

      const snapshot = serializeSetsSnapshot(historySets);
      dispatch({
        type: "UPSERT_TODAY_SNAPSHOTS",
        date: performedAt,
        entries: [{ exerciseId, snapshot, unit: weightUnit }],
      });
      return { ok, queuedOffline: !ok };
    },
    [authUser?.id, getExerciseSets],
  );

  const logAllTodayExercises = useCallback(
    async ({
      exerciseIds,
      dayName,
      intensity = null,
      weightUnits = {},
    }: {
      exerciseIds: number[];
      dayName?: string;
      intensity?: IntensityLevel | null;
      weightUnits?: Record<number, WeightUnit>;
    }): Promise<LogAllResult> => {
      const userId = authUser?.id ?? (await getSessionUser())?.id;
      if (!userId) {
        return { loggedCount: 0, queuedCount: 0, requiresAuth: true };
      }

      const targetDay = dayName ?? getTodayName();
      const performedAt = getLocalDateString();
      const resolveUnit = (id: number): WeightUnit =>
        weightUnits[id] ?? getLoggedWeightUnit(id);
      const pendingIds = exerciseIds.filter((id) =>
        isExerciseLogDirty(targetDay, id, resolveUnit(id)),
      );

      if (pendingIds.length === 0) {
        return { loggedCount: 0, queuedCount: 0 };
      }

      let loggedCount = 0;
      let queuedCount = 0;
      const entries: Array<{
        exerciseId: number;
        snapshot: string;
        unit: WeightUnit;
      }> = [];

      for (const exerciseId of pendingIds) {
        const unit = resolveUnit(exerciseId);
        const setsData = getExerciseSets(targetDay, exerciseId);
        const historySets = prepareSetsForHistory(setsData, unit);
        const ok = await upsertWorkoutLogForDate({
          userId,
          exerciseId,
          performedAt,
          setsData: historySets,
          intensity,
        });
        if (ok) {
          loggedCount++;
        } else {
          queuedCount++;
        }
        entries.push({
          exerciseId,
          snapshot: serializeSetsSnapshot(historySets),
          unit,
        });
      }

      dispatch({ type: "UPSERT_TODAY_SNAPSHOTS", date: performedAt, entries });
      return { loggedCount, queuedCount };
    },
    [authUser?.id, getExerciseSets, getLoggedWeightUnit, isExerciseLogDirty],
  );

  const getDayFocus = useCallback(
    (day: string): string => state.dayFocus[day] ?? DAY_FOCUS[day] ?? "Workout",
    [state.dayFocus],
  );

  const updateDayFocus = useCallback(
    async (day: string, focus: string): Promise<boolean> => {
      const trimmed = focus.trim();
      if (!trimmed) return false;
      const previousFocus = state.dayFocus[day] ?? DAY_FOCUS[day] ?? "Workout";
      dispatch({ type: "UPDATE_DAY_FOCUS", day, focus: trimmed });
      const ok = await upsertUserDayFocus(day, trimmed);
      if (!ok) {
        dispatch({ type: "UPDATE_DAY_FOCUS", day, focus: previousFocus });
      }
      return ok;
    },
    [state.dayFocus],
  );

  const upsertExercise = useCallback((exercise: Exercise) => {
    dispatch({ type: "UPSERT_EXERCISE", payload: exercise });
  }, []);

  const upsertExercises = useCallback((exercises: Exercise[]) => {
    dispatch({ type: "UPSERT_EXERCISES", payload: exercises });
  }, []);

  const getExercisesByCategory = useCallback(
    (category: "cardio" | "gym") =>
      state.exercises.filter((ex) => ex.category === category),
    [state.exercises],
  );

  const getExercisesByTag = useCallback(
    (tag: string) => state.exercises.filter((ex) => ex.tags.includes(tag)),
    [state.exercises],
  );

  const getUniqueTags = useCallback(
    (category?: "cardio" | "gym") => {
      const exercises = category
        ? getExercisesByCategory(category)
        : state.exercises;
      const tagSet = new Set<string>();
      exercises.forEach((ex) => ex.tags.forEach((t) => tagSet.add(t)));
      return Array.from(tagSet).sort();
    },
    [getExercisesByCategory, state.exercises],
  );

  const getExercisesByIds = useCallback(
    (ids: number[]) =>
      ids.map((id) => getExerciseById(id)).filter((ex): ex is Exercise => !!ex),
    [getExerciseById],
  );

  return (
    <WorkoutContext.Provider
      value={{
        state,
        isInitialized,
        isOffline,
        todayLoggedIds,
        todayLoggedSet,
        isExerciseLoggedToday,
        isExerciseLogDirty,
        getLoggedWeightUnit,
        addExerciseToDay,
        removeExerciseFromDay,
        getExerciseSets,
        updateExerciseSets,
        getDayFocus,
        updateDayFocus,
        logTodayExercise,
        logAllTodayExercises,
        refreshTodayLogs,
        upsertExercise,
        upsertExercises,
        getExerciseById,
        getExercisesByCategory,
        getExercisesByTag,
        getUniqueTags,
        getExercisesByIds,
      }}
    >
      {children}
    </WorkoutContext.Provider>
  );
}

export function useWorkout() {
  const context = useContext(WorkoutContext);
  if (!context) {
    throw new Error("useWorkout must be used within a WorkoutProvider");
  }
  return context;
}
