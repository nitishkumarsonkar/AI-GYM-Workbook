import React, {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useRef,
  ReactNode,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  buildDefaultSets,
  DayExerciseSets,
  DEFAULT_DAY_PLAN,
  DayPlan,
  Exercise,
  PlannedSet,
} from "../app/types";
import { supabase } from "../lib/supabase";
import {
  fetchUserPlan,
  addExerciseToPlan,
  removeExerciseFromPlan,
  updateExerciseSetsInPlan,
  fetchExercises,
} from "../app/services/workoutService";
import { getSessionUser } from "../app/services/authService";
import { logger } from "../utils/logger";
import { flushPendingLogs } from "../app/services/workoutLogService";

// ─── Types ───────────────────────────────────────────────────────────

type Action =
  | { type: "SET_PLAN"; payload: DayPlan }
  | { type: "SET_DAY_SETS"; payload: DayExerciseSets }
  | { type: "ADD_EXERCISE_TO_DAY"; day: string; exerciseId: number }
  | { type: "REMOVE_EXERCISE_FROM_DAY"; day: string; exerciseId: number }
  | { type: "UPDATE_EXERCISE_SETS"; day: string; exerciseId: number; sets: PlannedSet[] }
  | { type: "UPSERT_EXERCISE"; payload: Exercise };

type WorkoutState = {
  dayPlan: DayPlan;
  daySets: DayExerciseSets;
  exercises: Exercise[];
};

type WorkoutContextType = {
  state: WorkoutState;
  isOffline: boolean;
  addExerciseToDay: (day: string, exerciseId: number) => void;
  removeExerciseFromDay: (day: string, exerciseId: number) => void;
  getExerciseSets: (day: string, exerciseId: number) => PlannedSet[];
  updateExerciseSets: (day: string, exerciseId: number, sets: PlannedSet[]) => void;
  upsertExercise: (exercise: Exercise) => void;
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
    case "ADD_EXERCISE_TO_DAY": {
      const current = state.dayPlan[action.day] || [];
      const normalizedId = Number(action.exerciseId);
      if (current.some(id => Number(id) === normalizedId)) return state;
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
    default:
      return state;
  }
}

// ─── Context ─────────────────────────────────────────────────────────

const WorkoutContext = createContext<WorkoutContextType | undefined>(undefined);

const STORAGE_KEY = "@gym_workout_plan";
const SETS_STORAGE_KEY = "@gym_workout_sets";
const EXERCISES_CACHE_KEY = "@gym_exercises_cache";

export function WorkoutProvider({ children }: { children: ReactNode }) {
  const [isInitialized, setIsInitialized] = React.useState(false);
  const [isOffline, setIsOffline] = React.useState(false);
  const saveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const [state, dispatch] = useReducer(workoutReducer, {
    dayPlan: DEFAULT_DAY_PLAN,
    daySets: {},
    exercises: [],
  });

  // Load data on mount
  useEffect(() => {
    (async () => {
      try {
        // Fetch Exercises
        logger.info("Fetching exercises from Supabase...");
        try {
          const exercisesData = await fetchExercises();
          logger.info("Fetched exercises", { count: exercisesData.length });
          dispatch({ type: "SET_EXERCISES", payload: exercisesData });
          setIsOffline(false);
          await AsyncStorage.setItem(EXERCISES_CACHE_KEY, JSON.stringify(exercisesData));
        } catch (e) {
          logger.warn("Failed to fetch exercises, attempting offline cache", { error: e });
          setIsOffline(true);
          const cachedExercises = await AsyncStorage.getItem(EXERCISES_CACHE_KEY);
          if (cachedExercises) {
            dispatch({ type: "SET_EXERCISES", payload: JSON.parse(cachedExercises) });
          }
        }

        // Authenticate & Fetch Plan
        const user = await getSessionUser();

        if (user) {
          logger.info("User logged in, fetching plan from Supabase...");
          const { plan: remotePlan, sets: remoteSets } = await fetchUserPlan();
          dispatch({ type: "SET_PLAN", payload: remotePlan });

          const storedSetsRaw = await AsyncStorage.getItem(SETS_STORAGE_KEY);
          const cachedSets: DayExerciseSets = storedSetsRaw ? JSON.parse(storedSetsRaw) : {};
          const mergedSets: DayExerciseSets = { ...cachedSets };
          Object.keys(remoteSets).forEach((dayKey) => {
            mergedSets[dayKey] = {
              ...(mergedSets[dayKey] || {}),
              ...remoteSets[dayKey],
            };
          });
          dispatch({ type: "SET_DAY_SETS", payload: mergedSets });

          await flushPendingLogs(user.id);
        } else {
          logger.info("No user, loading plan from local storage...");
          const stored = await AsyncStorage.getItem(STORAGE_KEY);
          if (stored) {
            dispatch({ type: "SET_PLAN", payload: JSON.parse(stored) });
          }
          const storedSets = await AsyncStorage.getItem(SETS_STORAGE_KEY);
          if (storedSets) {
            dispatch({ type: "SET_DAY_SETS", payload: JSON.parse(storedSets) });
          }
        }
      } catch (e) {
        logger.warn("Failed to load data", { error: e });
      } finally {
        setIsInitialized(true);
      }
    })();
  }, []);

  // Persist to Local Storage on every change (as cache/offline)
  useEffect(() => {
    if (!isInitialized) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state.dayPlan)).catch(
      (e) => logger.warn("Failed to persist day plan to storage", { error: e }),
    );
  }, [state.dayPlan, isInitialized]);

  useEffect(() => {
    if (!isInitialized) return;
    AsyncStorage.setItem(SETS_STORAGE_KEY, JSON.stringify(state.daySets)).catch(
      (e) => logger.warn("Failed to persist day sets to storage", { error: e }),
    );
  }, [state.daySets, isInitialized]);

  const addExerciseToDay = (day: string, exerciseId: number) => {
    const existing = state.daySets[day]?.[exerciseId];
    const exercise = getExerciseById(exerciseId);
    const initialSets = existing ?? buildDefaultSets(exercise?.sets);
    dispatch({ type: "ADD_EXERCISE_TO_DAY", day, exerciseId });
    if (!existing) {
      dispatch({ type: "UPDATE_EXERCISE_SETS", day, exerciseId, sets: initialSets });
    }
    addExerciseToPlan(day, exerciseId, initialSets);
  };

  const removeExerciseFromDay = (day: string, exerciseId: number) => {
    dispatch({ type: "REMOVE_EXERCISE_FROM_DAY", day, exerciseId });
    logger.info('Cross icon clicked to remove exercise from db', { day, exerciseId: exerciseId});
    removeExerciseFromPlan(day, exerciseId);
  };

  const getExerciseSets = (day: string, exerciseId: number): PlannedSet[] => {
    const saved = state.daySets[day]?.[exerciseId];
    if (saved && saved.length > 0) return saved;
    const exercise = getExerciseById(exerciseId);
    return buildDefaultSets(exercise?.sets);
  };

  const updateExerciseSets = (day: string, exerciseId: number, sets: PlannedSet[]) => {
    dispatch({ type: "UPDATE_EXERCISE_SETS", day, exerciseId, sets });
    const key = `${day}:${exerciseId}`;
    if (saveTimersRef.current[key]) {
      clearTimeout(saveTimersRef.current[key]);
    }
    saveTimersRef.current[key] = setTimeout(() => {
      updateExerciseSetsInPlan(day, exerciseId, sets);
      delete saveTimersRef.current[key];
    }, 500);
  };

  const upsertExercise = (exercise: Exercise) => {
    dispatch({ type: "UPSERT_EXERCISE", payload: exercise });
  };

  const getExerciseById = (id: number) =>
    state.exercises.find((ex) => ex.id === id);

  const getExercisesByCategory = (category: "cardio" | "gym") =>
    state.exercises.filter((ex) => ex.category === category);

  const getExercisesByTag = (tag: string) =>
    state.exercises.filter((ex) => ex.tags.includes(tag));

  const getUniqueTags = (category?: "cardio" | "gym") => {
    const exercises = category
      ? getExercisesByCategory(category)
      : state.exercises;
    const tagSet = new Set<string>();
    exercises.forEach((ex) => ex.tags.forEach((t) => tagSet.add(t)));
    return Array.from(tagSet).sort();
  };

  const getExercisesByIds = (ids: number[]) =>
    ids.map((id) => getExerciseById(id)).filter((ex): ex is Exercise => !!ex);

  return (
    <WorkoutContext.Provider
      value={{
        state,
        isOffline,
        addExerciseToDay,
        removeExerciseFromDay,
        getExerciseSets,
        updateExerciseSets,
        upsertExercise,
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
