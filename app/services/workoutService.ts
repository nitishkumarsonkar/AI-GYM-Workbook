import { supabase } from '../../lib/supabase';
import { DayExerciseSets, DayPlan, DEFAULT_DAY_PLAN, Exercise, PlannedSet } from '../types';
import { getSessionUser } from './authService';
import { logger } from '../../utils/logger';

// ─── Exercise Service ────────────────────────────────────────────────

export const fetchExercises = async (): Promise<Exercise[]> => {
    const { data, error } = await supabase
        .from('exercises')
        .select('*')
        .order('id');

    if (error) {
        logger.error('Error fetching exercises', { error });
        return [];
    }

    logger.info('Exercises fetched', { count: data?.length ?? 0 });
    return data as Exercise[];
};

// ─── Plan Service ───────────────────────────────────────────────────

export type UserPlanResult = {
    plan: DayPlan;
    sets: DayExerciseSets;
};

function createEmptyPlan(): DayPlan {
    const plan: DayPlan = { ...DEFAULT_DAY_PLAN };
    Object.keys(plan).forEach(key => {
        plan[key] = [];
    });
    return plan;
}

function normalizeSetsData(raw: unknown): PlannedSet[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const normalized = raw
        .map((item, idx) => {
            if (!item || typeof item !== 'object') return null;
            const record = item as Record<string, unknown>;
            const setNum = Number(record.set);
            return {
                set: Number.isFinite(setNum) && setNum > 0 ? setNum : idx + 1,
                weight: record.weight != null ? String(record.weight) : '',
                reps: record.reps != null ? String(record.reps) : '',
            };
        })
        .filter((item): item is PlannedSet => item !== null);
    return normalized.length > 0 ? normalized : null;
}

export const fetchUserPlan = async (): Promise<UserPlanResult> => {
    try {
        const { data: { session } } = await supabase.auth.getSession();

        // If no user, return default plan (or handle anonymous/local storage)
        if (!session?.user) {
            logger.info('No user session found, using default plan');
            return { plan: createEmptyPlan(), sets: {} };
        }

        let { data, error } = await supabase
            .from('weekly_plans')
            .select('day_name, exercise_id, sets_data')
            .eq('user_id', session.user.id);

        if (error) {
            logger.warn('Error fetching plan with sets_data, retrying base columns', { error });
            const fallback = await supabase
                .from('weekly_plans')
                .select('day_name, exercise_id')
                .eq('user_id', session.user.id);
            if (fallback.error) {
                logger.error('Error fetching plan', { error: fallback.error });
                return { plan: createEmptyPlan(), sets: {} };
            }
            data = (fallback.data ?? []).map((row) => ({ ...row, sets_data: [] }));
        }

        if (!data || data.length === 0) {
            return { plan: createEmptyPlan(), sets: {} };
        }

        const plan = createEmptyPlan();
        const sets: DayExerciseSets = {};

        data.forEach((row: { day_name: string; exercise_id: number; sets_data?: unknown }) => {
            const normalizedId = Number(row.exercise_id);
            if (!Number.isFinite(normalizedId)) {
                logger.warn('Skipping invalid exercise id from plan', { row });
                return;
            }

            if (plan[row.day_name]) {
                plan[row.day_name].push(normalizedId);
            }

            const parsedSets = normalizeSetsData(row.sets_data);
            if (parsedSets) {
                if (!sets[row.day_name]) {
                    sets[row.day_name] = {};
                }
                sets[row.day_name][normalizedId] = parsedSets;
            }
        });

        logger.info('Fetched user plan', { userId: session.user.id });
        return { plan, sets };
    } catch (e) {
        logger.error('Exception fetching plan', { error: e });
        return { plan: createEmptyPlan(), sets: {} };
    }
};

export const addExerciseToPlan = async (day: string, exerciseId: number, initialSets?: PlannedSet[]) => {
    const user = await getSessionUser();
    if (!user) {
        logger.warn('Cannot add to plan: no authenticated session.');
        return;
    }

    const payload: {
        user_id: string;
        day_name: string;
        exercise_id: number;
        sets_data?: PlannedSet[];
    } = {
        user_id: user.id,
        day_name: day,
        exercise_id: exerciseId,
    };

    if (initialSets && initialSets.length > 0) {
        payload.sets_data = initialSets;
    }

    const { error } = await supabase
        .from('weekly_plans')
        .insert(payload);

    if (error) {
        logger.error('Error adding to plan', { error, day, exerciseId });
    } else {
        logger.info('Exercise added to plan', { day, exerciseId, userId: user.id });
    }
};

export const updateExerciseSetsInPlan = async (
    day: string,
    exerciseId: number,
    sets: PlannedSet[]
): Promise<void> => {
    const user = await getSessionUser();
    if (!user) {
        logger.warn('Cannot update sets in plan: no authenticated session.');
        return;
    }

    const { error } = await supabase
        .from('weekly_plans')
        .update({ sets_data: sets })
        .eq('user_id', user.id)
        .eq('day_name', day)
        .eq('exercise_id', exerciseId);

    if (error) {
        logger.error('Error updating exercise sets in plan', { error, day, exerciseId });
    } else {
        logger.info('Exercise sets updated in plan', { day, exerciseId, count: sets.length });
    }
};

export const removeExerciseFromPlan = async (day: string, exerciseId: number) => {
    const user = await getSessionUser();
    if (!user) {
        logger.warn('Cannot remove from plan: no authenticated session.');
        return;
    }
    logger.info('Cross icon clicked to remove exercise from db', { day, exerciseId: exerciseId, userId: user.id });

    const { error } = await supabase
        .from('weekly_plans')
        .delete()
        .eq('user_id', user.id)
        .eq('day_name', day)
        .eq('exercise_id', exerciseId);

    if (error) {
        logger.error('Error removing from plan', { error, day, exerciseId });
    } else {
        logger.info('Exercise removed from plan', { day, exerciseId, userId: user.id });
    }
};
