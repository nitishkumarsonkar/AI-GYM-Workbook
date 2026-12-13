import { supabase } from '../../lib/supabase';
import { logger } from '../../utils/logger';
import { Exercise } from '../types';
import { getSessionUser } from './authService';
import {
  ExerciseDbError,
  ExerciseDbExercise,
  syncHydrateExercisesBatchServer,
  syncResolveExerciseServer,
  syncSearchExercisesServer,
} from './exerciseDbService';

export type ResolveExerciseResult =
  | {
      status: 'ok';
      exercise: Exercise;
      wasInserted: boolean;
    }
  | {
      status: 'auth_required';
    }
  | {
      status: 'error';
      message: string;
    };

export type SearchAndCacheResult = {
  exercises: Exercise[];
  uncachedResults: ExerciseDbExercise[];
  newlyCachedCount: number;
  hasMoreRemote: boolean;
  source: 'exercisedb_cached' | 'cache_only' | 'exercisedb_unauthenticated';
  warning?: string;
};

function normalizeText(value?: string | null): string {
  return (value ?? '').trim().toLowerCase();
}

async function queryCachedExercisesByQuery(query: string): Promise<Exercise[]> {
  const sanitizedQuery = query.replace(/[,()*%\\]/g, ' ').trim();
  if (!sanitizedQuery) {
    return [];
  }

  const { data, error } = await supabase
    .from('exercises')
    .select('*')
    .or(`name.ilike.%${sanitizedQuery}%,target_muscle.ilike.%${sanitizedQuery}%`)
    .order('id', { ascending: true })
    .limit(50);

  if (error) {
    logger.warn('Failed querying cached exercises by query, trying name-only ilike', {
      error,
      query: sanitizedQuery,
    });
    const fallback = await supabase
      .from('exercises')
      .select('*')
      .ilike('name', `%${sanitizedQuery}%`)
      .order('id', { ascending: true })
      .limit(50);

    if (fallback.error) {
      logger.error('Failed fallback cached exercises query', { error: fallback.error, query });
      return [];
    }

    return (fallback.data as Exercise[] | null) ?? [];
  }

  return (data as Exercise[] | null) ?? [];
}

export async function hydrateExercisesMedia(
  exercises: Exercise[],
  options: { limit?: number } = {},
): Promise<Exercise[]> {
  const limit = options.limit ?? 10;
  const targets = exercises
    .filter((ex) => !ex.image_url && !ex.supabase_gif_path)
    .slice(0, limit);

  if (targets.length === 0) {
    return [];
  }

  const user = await getSessionUser();
  if (!user) {
    return [];
  }

  try {
    const result = await syncHydrateExercisesBatchServer(targets.map((ex) => ex.id));
    return Array.isArray(result.exercises) ? result.exercises : [];
  } catch (error) {
    logger.warn('Failed to hydrate exercises media via server', { error });
    return [];
  }
}

export async function searchAndCacheExercises(
  query: string,
  options: { offset?: number; limit?: number } = {},
): Promise<SearchAndCacheResult> {
  const normalizedQuery = normalizeText(query);
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 10;

  if (!normalizedQuery) {
    return {
      exercises: [],
      uncachedResults: [],
      newlyCachedCount: 0,
      hasMoreRemote: false,
      source: 'cache_only',
    };
  }

  const cachedMatches =
    offset === 0 ? await queryCachedExercisesByQuery(normalizedQuery) : [];

  const user = await getSessionUser();
  if (!user) {
    return {
      exercises: cachedMatches,
      uncachedResults: [],
      newlyCachedCount: 0,
      hasMoreRemote: false,
      source: 'exercisedb_unauthenticated',
      warning: 'Sign in to search ExerciseDB.',
    };
  }

  try {
    const remote = await syncSearchExercisesServer({
      query: normalizedQuery,
      limit,
      offset,
    });

    const mergedById = new Map<number, Exercise>();
    for (const ex of remote.exercises ?? []) {
      mergedById.set(ex.id, ex);
    }
    if (offset === 0) {
      for (const cached of cachedMatches) {
        if (!mergedById.has(cached.id)) {
          mergedById.set(cached.id, cached);
        }
      }
    }

    return {
      exercises: Array.from(mergedById.values()),
      uncachedResults: [],
      newlyCachedCount: remote.newlyCachedCount ?? 0,
      hasMoreRemote: Boolean(remote.hasMoreRemote),
      source: 'exercisedb_cached',
    };
  } catch (error) {
    const warning =
      error instanceof ExerciseDbError
        ? error.message
        : 'ExerciseDB search failed. Showing locally cached exercises.';
    logger.warn('Server ExerciseDB search failed, falling back to cached matches', {
      query: normalizedQuery,
      offset,
      error,
      cachedCount: cachedMatches.length,
    });
    return {
      exercises: cachedMatches,
      uncachedResults: [],
      newlyCachedCount: 0,
      hasMoreRemote: false,
      source: 'cache_only',
      warning,
    };
  }
}

async function findExerciseInSupabaseByName(name: string): Promise<Exercise | null> {
  const { data, error } = await supabase
    .from('exercises')
    .select('*')
    .ilike('name', name)
    .order('id', { ascending: true })
    .limit(1);

  if (error) {
    logger.error('Failed to find exercise in Supabase by name', { error, name });
    return null;
  }

  return (data?.[0] as Exercise | undefined) ?? null;
}

export async function resolveExerciseForLibraryOpen(
  searchResult: ExerciseDbExercise,
): Promise<ResolveExerciseResult> {
  try {
    const existing = await findExerciseInSupabaseByName(searchResult.name);
    if (existing) {
      return { status: 'ok', exercise: existing, wasInserted: false };
    }

    const user = await getSessionUser();
    if (!user) {
      return { status: 'auth_required' };
    }

    const resolved = await syncResolveExerciseServer(searchResult.id);
    if (!resolved.exercise) {
      return {
        status: 'error',
        message: 'Could not save this exercise right now. Please try again.',
      };
    }

    return {
      status: 'ok',
      exercise: resolved.exercise,
      wasInserted: Boolean(resolved.wasInserted),
    };
  } catch (error) {
    logger.error('Unexpected error resolving search exercise', { error, searchResult });
    return {
      status: 'error',
      message: 'Something went wrong while opening this exercise.',
    };
  }
}
