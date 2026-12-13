import { supabase } from '../../lib/supabase';
import { logger } from '../../utils/logger';
import { Exercise } from '../types';
import { syncExerciseDetailServer } from './exerciseDbService';
import {
  hydrateExercisesMedia,
  resolveExerciseForLibraryOpen,
  searchAndCacheExercises,
} from './exerciseLibrarySearchService';

export type { ResolveExerciseResult, SearchAndCacheResult } from './exerciseLibrarySearchService';
export { hydrateExercisesMedia, resolveExerciseForLibraryOpen, searchAndCacheExercises };

export type ExerciseMediaDetail = {
  exercise: Exercise;
  mediaUri: string | null;
  fromCache: boolean;
};

const THIRTY_DAYS = 1000 * 60 * 60 * 24 * 30;

export async function getExerciseDetailWithMedia(
  exerciseName: string,
  options: { forceRefresh?: boolean } = {},
): Promise<ExerciseMediaDetail | null> {
  const { forceRefresh = false } = options;

  logger.info('getExerciseDetailWithMedia called', { exerciseName, forceRefresh });

  const { data: existingExerciseRows, error } = await supabase
    .from('exercises')
    .select('*')
    .ilike('name', exerciseName)
    .order('id', { ascending: true })
    .limit(1);

  const existingExercise = (existingExerciseRows?.[0] as Exercise | undefined) ?? null;

  if (error) {
    logger.error('Failed to lookup exercise in Supabase', { error, exerciseName });
  }

  if (existingExercise) {
    const requiresRefresh = shouldRefreshExercise(existingExercise);

    if (requiresRefresh || forceRefresh) {
      logger.info('Exercise requires server-side media refresh', {
        requiresRefresh,
        forceRefresh,
      });
      try {
        const synced = await syncExerciseDetailServer({
          exerciseId: existingExercise.id,
          exerciseName: existingExercise.name,
          forceRefresh,
        });
        if (synced.exercise) {
          return buildMediaResult(synced.exercise);
        }
      } catch (syncError) {
        logger.warn('Server exercise sync failed, falling back to cached metadata', {
          exerciseName,
          error: syncError,
        });
      }
    }

    return buildMediaResult(existingExercise);
  }

  logger.info('Exercise not found in Supabase, requesting server-side sync', { exerciseName });
  try {
    const synced = await syncExerciseDetailServer({ exerciseName, forceRefresh: true });
    if (synced.exercise) {
      return buildMediaResult(synced.exercise);
    }
  } catch (syncError) {
    logger.warn('Server exercise sync failed for missing exercise', {
      exerciseName,
      error: syncError,
    });
  }

  return null;
}

async function buildMediaResult(exercise: Exercise): Promise<ExerciseMediaDetail> {
  if (exercise.image_url) {
    return {
      exercise,
      mediaUri: exercise.image_url,
      fromCache: false,
    };
  }

  if (exercise.supabase_gif_path) {
    const { ensureExerciseMediaCached } = await import('../utils/exerciseMediaCache');
    const cachedMedia = await ensureExerciseMediaCached(exercise);
    if (cachedMedia?.uri) {
      return {
        exercise,
        mediaUri: cachedMedia.uri,
        fromCache: cachedMedia.fromCache,
      };
    }
  }

  return {
    exercise,
    mediaUri: null,
    fromCache: false,
  };
}

function shouldRefreshExercise(exercise: Exercise): boolean {
  if (!exercise.supabase_gif_path && !exercise.image_url) return true;
  if (!exercise.instructions || exercise.instructions.length === 0) return true;
  if (!exercise.target_muscle) return true;

  if (exercise.last_synced_at) {
    const lastSync = new Date(exercise.last_synced_at).getTime();
    if (!Number.isFinite(lastSync) || Date.now() - lastSync > THIRTY_DAYS) {
      return true;
    }
  }

  return false;
}
