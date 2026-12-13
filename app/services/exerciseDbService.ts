import { supabase } from '../../lib/supabase';
import { logger } from '../../utils/logger';
import { Exercise } from '../types';

export type ExerciseDbExercise = {
  id: string;
  name: string;
  gifUrl: string | null;
  imageUrl: string | null;
  instructions: string[];
  category: string | null;
  target: string;
  bodyPart: string | null;
  equipment: string | null;
  secondaryMuscles: string[];
};

export type ExerciseDbErrorCode =
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR'
  | 'NETWORK_ERROR';

export class ExerciseDbError extends Error {
  code: ExerciseDbErrorCode;
  status?: number;

  constructor(code: ExerciseDbErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ExerciseDbError';
    this.code = code;
    this.status = status;
  }
}

export type ExerciseSyncSearchResponse = {
  exercises: Exercise[];
  hasMoreRemote: boolean;
  newlyCachedCount: number;
};

export type ExerciseSyncResolveResponse = {
  exercise: Exercise | null;
  wasInserted: boolean;
};

export type ExerciseSyncHydrateResponse = {
  exercises: Exercise[];
};

export type ExerciseSyncDetailResponse = {
  exercise: Exercise | null;
};

async function invokeExerciseSync<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('exercise-sync', {
    body,
  });

  if (error) {
    const status = (error as { context?: { status?: number } })?.context?.status;
    if (status === 401 || status === 403) {
      throw new ExerciseDbError('UNAUTHORIZED', 'Sign in required to sync exercises.', status);
    }
    if (status === 429) {
      throw new ExerciseDbError(
        'RATE_LIMITED',
        'ExerciseDB rate limit reached. Showing cached exercises.',
        status,
      );
    }
    logger.warn('exercise-sync edge function invocation failed', { error, action: body.action });
    throw new ExerciseDbError(
      'HTTP_ERROR',
      'Could not reach exercise sync service. Showing cached exercises.',
      status,
    );
  }

  if (!data) {
    throw new ExerciseDbError('HTTP_ERROR', 'Empty response from exercise sync service.');
  }

  return data;
}

export function syncSearchExercisesServer(params: {
  query: string;
  limit?: number;
  offset?: number;
}): Promise<ExerciseSyncSearchResponse> {
  return invokeExerciseSync<ExerciseSyncSearchResponse>({
    action: 'search',
    query: params.query,
    limit: params.limit ?? 10,
    offset: params.offset ?? 0,
  });
}

export function syncResolveExerciseServer(
  exercisedbId: string,
): Promise<ExerciseSyncResolveResponse> {
  return invokeExerciseSync<ExerciseSyncResolveResponse>({
    action: 'resolve',
    exercisedbId,
  });
}

export function syncHydrateExercisesBatchServer(
  exerciseIds: number[],
): Promise<ExerciseSyncHydrateResponse> {
  return invokeExerciseSync<ExerciseSyncHydrateResponse>({
    action: 'hydrate_batch',
    exerciseIds,
  });
}

export function syncExerciseDetailServer(params: {
  exerciseId?: number;
  exerciseName: string;
  forceRefresh?: boolean;
}): Promise<ExerciseSyncDetailResponse> {
  return invokeExerciseSync<ExerciseSyncDetailResponse>({
    action: 'sync_detail',
    exerciseId: params.exerciseId,
    exerciseName: params.exerciseName,
    forceRefresh: Boolean(params.forceRefresh),
  });
}
