import { supabase } from '../../lib/supabase';
import { DAY_FOCUS, DayExerciseSets, DayFocusMap, DayPlan, DEFAULT_DAY_PLAN, Exercise, PlannedSet } from '../types';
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
        throw error;
    }

    logger.info('Exercises fetched', { count: data?.length ?? 0 });
    return data as Exercise[];
};

export type ExercisePageResult = {
    items: Exercise[];
    hasMore: boolean;
    nextCursorId: number | null;
};

export const fetchExercisesPage = async ({
    category = null,
    tag = null,
    afterId = null,
    excludeIds = [],
    limit = 10,
}: {
    category?: 'cardio' | 'gym' | null;
    tag?: string | null;
    afterId?: number | null;
    excludeIds?: number[];
    limit?: number;
}): Promise<ExercisePageResult> => {
    let query = supabase
        .from('exercises')
        .select('*');

    if (category) {
        query = query.eq('category', category);
    }

    if (tag) {
        query = query.contains('tags', [tag]);
    }

    const sanitizedExcludeIds = excludeIds.filter((id) => Number.isFinite(id));
    if (sanitizedExcludeIds.length > 0) {
        query = query.not('id', 'in', `(${sanitizedExcludeIds.join(',')})`);
    }

    if (afterId != null) {
        query = query.gt('id', afterId);
    }

    const { data, error } = await query
        .order('id', { ascending: true })
        .limit(limit + 1);

    if (error) {
        logger.error('Error fetching paginated exercises', {
            error,
            category: category ?? 'all',
            tag,
            afterId,
            excludeCount: sanitizedExcludeIds.length,
            limit,
        });
        throw error;
    }

    const rows = (data as Exercise[] | null) ?? [];
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursorId = items.length > 0 ? items[items.length - 1].id : afterId;

    logger.info('Paginated exercises fetched', {
        category: category ?? 'all',
        tag: tag ?? 'all',
        afterId,
        returned: items.length,
        hasMore,
    });

    return { items, hasMore, nextCursorId };
};

export const fetchExerciseByIdFromDb = async (id: number): Promise<Exercise | null> => {
    const { data, error } = await supabase
        .from('exercises')
        .select('*')
        .eq('id', id)
        .maybeSingle();

    if (error) {
        logger.error('Error fetching exercise by id', { error, id });
        return null;
    }

    return (data as Exercise | null) ?? null;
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

export const fetchUserPlan = async (
    options?: { throwOnError?: boolean },
): Promise<UserPlanResult> => {
    const throwOnError = options?.throwOnError ?? false;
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
            const isMissingSetsColumn =
                error.code === '42703' ||
                (typeof error.message === 'string' && error.message.includes('sets_data'));
            if (!isMissingSetsColumn) {
                logger.error('Error fetching plan', { error });
                if (throwOnError) throw error;
                return { plan: createEmptyPlan(), sets: {} };
            }
            logger.warn('sets_data column missing, retrying base columns', { error });
            const fallback = await supabase
                .from('weekly_plans')
                .select('day_name, exercise_id')
                .eq('user_id', session.user.id);
            if (fallback.error) {
                logger.error('Error fetching plan', { error: fallback.error });
                if (throwOnError) throw fallback.error;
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
        if (throwOnError) throw e;
        return { plan: createEmptyPlan(), sets: {} };
    }
};

export const addExerciseToPlan = async (day: string, exerciseId: number, initialSets?: PlannedSet[]): Promise<boolean> => {
    const user = await getSessionUser();
    if (!user) {
        logger.warn('Cannot add to plan: no authenticated session.');
        return false;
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

    // 23505 = unique violation: the exercise is already in this day's plan.
    if (error && error.code !== '23505') {
        logger.error('Error adding to plan', { error, day, exerciseId });
        return false;
    }
    logger.info('Exercise added to plan', { day, exerciseId, userId: user.id });
    return true;
};

export const updateExerciseSetsInPlan = async (
    day: string,
    exerciseId: number,
    sets: PlannedSet[]
): Promise<boolean> => {
    const user = await getSessionUser();
    if (!user) {
        logger.warn('Cannot update sets in plan: no authenticated session.');
        return false;
    }

    const { error } = await supabase
        .from('weekly_plans')
        .update({ sets_data: sets })
        .eq('user_id', user.id)
        .eq('day_name', day)
        .eq('exercise_id', exerciseId);

    if (error) {
        logger.error('Error updating exercise sets in plan', { error, day, exerciseId });
        return false;
    }
    logger.info('Exercise sets updated in plan', { day, exerciseId, count: sets.length });
    return true;
};

export const removeExerciseFromPlan = async (day: string, exerciseId: number): Promise<boolean> => {
    const user = await getSessionUser();
    if (!user) {
        logger.warn('Cannot remove from plan: no authenticated session (local-only removal).');
        return true;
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
        return false;
    }

    logger.info('Exercise removed from plan', { day, exerciseId, userId: user.id });
    return true;
};

// ─── Day Focus Service ──────────────────────────────────────────────

export const fetchUserDayFocus = async (): Promise<DayFocusMap | null> => {
    const defaults: DayFocusMap = { ...DAY_FOCUS };
    try {
        const user = await getSessionUser();
        if (!user) {
            return null;
        }

        const { data, error } = await supabase
            .from('user_day_focus')
            .select('day_name, focus')
            .eq('user_id', user.id);

        if (error) {
            logger.warn('Error fetching user day focus, falling back to cache/defaults', { error });
            return null;
        }

        const result: DayFocusMap = { ...defaults };
        (data ?? []).forEach((row: { day_name?: string; focus?: string }) => {
            if (row.day_name && typeof row.focus === 'string' && row.focus.trim().length > 0) {
                result[row.day_name] = row.focus.trim();
            }
        });

        logger.info('Fetched user day focus', { userId: user.id, count: data?.length ?? 0 });
        return result;
    } catch (e) {
        logger.error('Exception fetching user day focus', { error: e });
        return null;
    }
};

export const upsertUserDayFocus = async (dayName: string, focus: string): Promise<boolean> => {
    const trimmed = focus.trim();
    if (!trimmed) {
        return false;
    }

    const user = await getSessionUser();
    if (!user) {
        logger.warn('Cannot persist day focus remotely: no authenticated session.');
        return false;
    }

    const { error } = await supabase
        .from('user_day_focus')
        .upsert(
            {
                user_id: user.id,
                day_name: dayName,
                focus: trimmed,
            },
            { onConflict: 'user_id,day_name' }
        );

    if (error) {
        logger.error('Error saving user day focus', { error, dayName, focus: trimmed });
        return false;
    }

    logger.info('Saved user day focus', { userId: user.id, dayName, focus: trimmed });
    return true;
};
