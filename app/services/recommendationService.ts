import { supabase } from '../../lib/supabase';
import { GoalRecommendation, GoalType } from '../types';
import { logger } from '../../utils/logger';

type RecommendExercisesResponse = {
  goal: string;
  recommendations: GoalRecommendation[];
};

export async function getGoalRecommendations(params: {
  goal: GoalType;
  count?: number;
  fitnessLevel?: string;
  bio?: string;
  recentWorkouts?: string[];
}): Promise<GoalRecommendation[]> {
  const { goal, count = 5, fitnessLevel, bio, recentWorkouts } = params;

  logger.info('Requesting goal recommendations', { goal, count });

  const { data, error } = await supabase.functions.invoke<RecommendExercisesResponse>(
    'recommend-exercises',
    {
      body: { goal, count, fitnessLevel, bio, recentWorkouts },
    }
  );

  if (error) {
    logger.error('Failed to fetch goal recommendations', {
      goal,
      count,
      error,
    });
    throw error;
  }

  const recs = data?.recommendations ?? [];
  logger.info('Received goal recommendations', { goal, count: recs.length });
  return recs;
}

export async function getWorkoutCritique(params: {
  recentWorkouts: string[];
  fitnessLevel?: string;
  bio?: string;
}): Promise<{ strengths: string[]; gaps: string[]; suggestions: string[] }> {
  const { recentWorkouts, fitnessLevel, bio } = params;
  logger.info('Requesting workout critique');

  const { data, error } = await supabase.functions.invoke(
    'recommend-exercises',
    {
      body: { mode: 'critique', recentWorkouts, fitnessLevel, bio },
    }
  );

  if (error) {
    logger.error('Failed to fetch workout critique', { error });
    throw error;
  }

  return data?.critique ?? { strengths: [], gaps: [], suggestions: [] };
}

export async function getRestDaySuggestions(params: {
  musclesWorkedRecently: string[];
  fitnessLevel?: string;
}): Promise<GoalRecommendation[]> {
  const { musclesWorkedRecently, fitnessLevel } = params;
  logger.info('Requesting rest day suggestions');

  const { data, error } = await supabase.functions.invoke(
    'recommend-exercises',
    {
      body: { mode: 'rest_day', musclesWorkedRecently, fitnessLevel },
    }
  );

  if (error) {
    logger.error('Failed to fetch rest day suggestions', { error });
    throw error;
  }

  return data?.recommendations ?? [];
}
