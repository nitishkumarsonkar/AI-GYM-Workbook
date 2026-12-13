import { supabase } from '../../lib/supabase';
import { GoalRecommendation, GoalType } from '../types';
import { logger } from '../../utils/logger';

type RecommendExercisesResponse = {
  goal: string;
  recommendations: GoalRecommendation[];
};

const GOAL_FALLBACK_CATALOG: Record<GoalType, GoalRecommendation[]> = {
  mass_gain: [
    {
      name: 'Barbell Squat',
      category: 'gym',
      primaryMuscles: ['Quads', 'Glutes'],
      equipment: ['Barbell', 'Rack'],
      sets: '4 sets x 6-8 reps',
      rationale: 'Compound lower-body lift that drives overall hypertrophy and strength.',
    },
    {
      name: 'Incline Dumbbell Press',
      category: 'gym',
      primaryMuscles: ['Upper Chest', 'Shoulders'],
      equipment: ['Dumbbells', 'Incline Bench'],
      sets: '4 sets x 8-10 reps',
      rationale: 'Targets upper chest fibers for balanced upper-body mass.',
    },
    {
      name: 'Barbell Bent-Over Row',
      category: 'gym',
      primaryMuscles: ['Lats', 'Rhomboids'],
      equipment: ['Barbell'],
      sets: '4 sets x 8-10 reps',
      rationale: 'Builds back thickness and posterior chain stability.',
    },
    {
      name: 'Romanian Deadlift',
      category: 'gym',
      primaryMuscles: ['Hamstrings', 'Glutes'],
      equipment: ['Barbell'],
      sets: '3 sets x 8-10 reps',
      rationale: 'High-tension hip hinge for hamstring and glute growth.',
    },
    {
      name: 'Overhead Dumbbell Press',
      category: 'gym',
      primaryMuscles: ['Shoulders', 'Triceps'],
      equipment: ['Dumbbells'],
      sets: '3 sets x 8-12 reps',
      rationale: 'Develops shoulder width and pressing stability.',
    },
  ],
  muscle_gain: [
    {
      name: 'Dumbbell Bench Press',
      category: 'gym',
      primaryMuscles: ['Chest', 'Triceps'],
      equipment: ['Dumbbells', 'Bench'],
      sets: '4 sets x 8-12 reps',
      rationale: 'Allows full range of motion for chest hypertrophy.',
    },
    {
      name: 'Lat Pulldown',
      category: 'gym',
      primaryMuscles: ['Lats', 'Biceps'],
      equipment: ['Cable Machine'],
      sets: '4 sets x 10-12 reps',
      rationale: 'Controlled vertical pull for lat width and mind-muscle connection.',
    },
    {
      name: 'Bulgarian Split Squat',
      category: 'gym',
      primaryMuscles: ['Quads', 'Glutes'],
      equipment: ['Dumbbells', 'Bench'],
      sets: '3 sets x 10 reps/leg',
      rationale: 'Unilateral leg hypertrophy while fixing left-right imbalances.',
    },
    {
      name: 'Cable Lateral Raise',
      category: 'gym',
      primaryMuscles: ['Side Delts'],
      equipment: ['Cable Machine'],
      sets: '3 sets x 12-15 reps',
      rationale: 'Constant tension on lateral delts for shoulder definition.',
    },
    {
      name: 'Face Pulls',
      category: 'gym',
      primaryMuscles: ['Rear Delts', 'Upper Back'],
      equipment: ['Cable Machine'],
      sets: '3 sets x 15 reps',
      rationale: 'Balances pressing volume and supports shoulder health.',
    },
  ],
  fat_loss: [
    {
      name: 'Kettlebell Swings',
      category: 'cardio',
      primaryMuscles: ['Glutes', 'Hamstrings', 'Core'],
      equipment: ['Kettlebell'],
      sets: '4 sets x 20 reps',
      rationale: 'High-output posterior chain conditioning that elevates heart rate.',
    },
    {
      name: 'Thrusters (Dumbbell)',
      category: 'mixed',
      primaryMuscles: ['Quads', 'Shoulders', 'Core'],
      equipment: ['Dumbbells'],
      sets: '4 sets x 12 reps',
      rationale: 'Full-body compound movement maximizing caloric expenditure.',
    },
    {
      name: 'Rowing Machine Intervals',
      category: 'cardio',
      primaryMuscles: ['Back', 'Legs', 'Cardio'],
      equipment: ['Rowing Machine'],
      duration: '15 min (30s hard / 30s easy)',
      rationale: 'Low-impact HIIT conditioning for fat loss.',
    },
    {
      name: 'Mountain Climbers',
      category: 'cardio',
      primaryMuscles: ['Core', 'Hip Flexors'],
      equipment: ['Bodyweight'],
      sets: '3 sets x 40 seconds',
      rationale: 'Zero-equipment metabolic finisher.',
    },
    {
      name: 'Goblet Squat to Press',
      category: 'mixed',
      primaryMuscles: ['Quads', 'Shoulders'],
      equipment: ['Dumbbell'],
      sets: '3 sets x 12-15 reps',
      rationale: 'Keeps heart rate high while preserving lean muscle mass.',
    },
  ],
  strength: [
    {
      name: 'Barbell Back Squat',
      category: 'gym',
      primaryMuscles: ['Quads', 'Glutes'],
      equipment: ['Barbell', 'Rack'],
      sets: '5 sets x 5 reps',
      rationale: 'Foundational strength builder with progressive overload.',
    },
    {
      name: 'Barbell Bench Press',
      category: 'gym',
      primaryMuscles: ['Chest', 'Triceps'],
      equipment: ['Barbell', 'Bench'],
      sets: '5 sets x 5 reps',
      rationale: 'Primary horizontal push for maximal upper-body strength.',
    },
    {
      name: 'Conventional Deadlift',
      category: 'gym',
      primaryMuscles: ['Hamstrings', 'Lower Back', 'Glutes'],
      equipment: ['Barbell'],
      sets: '3 sets x 5 reps',
      rationale: 'Builds total-body force production and grip strength.',
    },
    {
      name: 'Weighted Pull-Ups',
      category: 'gym',
      primaryMuscles: ['Lats', 'Biceps'],
      equipment: ['Pull-Up Bar'],
      sets: '4 sets x 5-6 reps',
      rationale: 'Heavy vertical pulling strength.',
    },
    {
      name: 'Standing Overhead Press',
      category: 'gym',
      primaryMuscles: ['Shoulders', 'Core'],
      equipment: ['Barbell'],
      sets: '4 sets x 5 reps',
      rationale: 'Strict overhead strength and core bracing.',
    },
  ],
  endurance: [
    {
      name: 'Tempo Running',
      category: 'cardio',
      primaryMuscles: ['Legs', 'Cardio'],
      equipment: ['None'],
      duration: '25-30 min steady pace',
      rationale: 'Improves lactate threshold and aerobic capacity.',
    },
    {
      name: 'Cycling Intervals',
      category: 'cardio',
      primaryMuscles: ['Quads', 'Cardio'],
      equipment: ['Stationary Bike'],
      duration: '20 min (1 min fast / 1 min recovery)',
      rationale: 'Builds leg stamina with minimal joint impact.',
    },
    {
      name: 'Walking Lunges',
      category: 'mixed',
      primaryMuscles: ['Quads', 'Glutes'],
      equipment: ['Bodyweight'],
      sets: '3 sets x 24 steps',
      rationale: 'Muscular endurance for lower body.',
    },
    {
      name: 'Jump Rope',
      category: 'cardio',
      primaryMuscles: ['Calves', 'Shoulders'],
      equipment: ['Jump Rope'],
      duration: '4 rounds x 2 min',
      rationale: 'Develops rhythm, footwork, and cardiovascular stamina.',
    },
    {
      name: 'Plank Shoulder Taps',
      category: 'mixed',
      primaryMuscles: ['Core', 'Shoulders'],
      equipment: ['Bodyweight'],
      sets: '3 sets x 20 taps',
      rationale: 'Anti-rotation core endurance.',
    },
  ],
  mobility: [
    {
      name: 'World’s Greatest Stretch',
      category: 'mobility',
      primaryMuscles: ['Hips', 'Thoracic Spine'],
      equipment: ['Bodyweight'],
      sets: '3 sets x 6 reps/side',
      rationale: 'Opens hip flexors, hamstrings, and thoracic rotation.',
    },
    {
      name: 'Cat-Cow Flow',
      category: 'mobility',
      primaryMuscles: ['Spine', 'Core'],
      equipment: ['Yoga Mat'],
      sets: '3 sets x 10 reps',
      rationale: 'Restores gentle spinal flexion and extension.',
    },
    {
      name: '90/90 Hip Switches',
      category: 'mobility',
      primaryMuscles: ['Hips', 'Glutes'],
      equipment: ['Bodyweight'],
      sets: '3 sets x 10 switches',
      rationale: 'Improves internal and external hip rotation.',
    },
    {
      name: 'Band Pull-Aparts',
      category: 'mobility',
      primaryMuscles: ['Rear Delts', 'Upper Back'],
      equipment: ['Resistance Band'],
      sets: '3 sets x 15 reps',
      rationale: 'Counters rounded-shoulder posture.',
    },
    {
      name: 'Deep Squat Hold with Reach',
      category: 'mobility',
      primaryMuscles: ['Ankles', 'Hips', 'Thoracic Spine'],
      equipment: ['Bodyweight'],
      duration: '3 rounds x 30 seconds',
      rationale: 'Improves ankle dorsiflexion and squat depth.',
    },
  ],
};

function buildFallbackCritique(recentWorkouts: string[]): {
  strengths: string[];
  gaps: string[];
  suggestions: string[];
} {
  if (recentWorkouts.length === 0) {
    return {
      strengths: ['You are ready to establish a consistent baseline this week.'],
      gaps: ['No workouts logged in the last 7 days yet.'],
      suggestions: [
        'Start with 2–3 full-body sessions focusing on compound movements.',
        'Log sets, reps, and weights after each exercise to track progression.',
      ],
    };
  }

  const lower = recentWorkouts.join(' ').toLowerCase();
  const hasCardio = /run|cycl|row|jump|burpee|climber|cardio/.test(lower);
  const hasLower = /squat|deadlift|lunge|leg|calf|hamstring|quad/.test(lower);
  const hasPull = /row|pull|lat|curl|face pull/.test(lower);

  const strengths = [
    `Logged ${recentWorkouts.length} workout ${recentWorkouts.length === 1 ? 'entry' : 'entries'} over the last 7 days.`,
  ];
  if (hasLower) strengths.push('Included lower-body training in your recent sessions.');
  if (hasPull) strengths.push('Included pulling movements for balanced back development.');

  const gaps: string[] = [];
  if (!hasCardio) gaps.push('Limited cardiovascular conditioning logged this week.');
  if (!hasLower) gaps.push('Lower-body volume appears light in the last 7 days.');
  if (!hasPull) gaps.push('Pulling exercises are underrepresented compared to pushing.');
  if (gaps.length === 0) gaps.push('Overall movement balance looks solid; focus on progressive overload.');

  const suggestions = [
    'Aim for 1–2 extra reps or +2.5 kg on your primary lifts next session.',
    'Schedule at least 1 active recovery or mobility session between heavy days.',
  ];

  return { strengths, gaps, suggestions };
}

export async function getGoalRecommendations(params: {
  goal: GoalType;
  count?: number;
  fitnessLevel?: string;
  bio?: string;
  recentWorkouts?: string[];
}): Promise<GoalRecommendation[]> {
  const { goal, count = 5, fitnessLevel, bio, recentWorkouts } = params;

  logger.info('Requesting goal recommendations', { goal, count });

  try {
    const { data, error } = await supabase.functions.invoke<RecommendExercisesResponse>(
      'recommend-exercises',
      {
        body: { goal, count, fitnessLevel, bio, recentWorkouts },
      }
    );

    if (error) {
      logger.warn('AI edge function unavailable for goal recommendations, using local fallback', {
        goal,
        count,
        error,
      });
      return (GOAL_FALLBACK_CATALOG[goal] ?? GOAL_FALLBACK_CATALOG.fat_loss).slice(0, count);
    }

    if (!data || !Array.isArray(data.recommendations) || data.recommendations.length === 0) {
      logger.warn('Malformed or empty goal recommendations response, using local fallback', { goal, data });
      return (GOAL_FALLBACK_CATALOG[goal] ?? GOAL_FALLBACK_CATALOG.fat_loss).slice(0, count);
    }

    const recs = data.recommendations;
    logger.info('Received goal recommendations', { goal, count: recs.length });
    return recs;
  } catch (err) {
    logger.warn('Goal recommendations request threw, using local fallback', { goal, err });
    return (GOAL_FALLBACK_CATALOG[goal] ?? GOAL_FALLBACK_CATALOG.fat_loss).slice(0, count);
  }
}

export async function getWorkoutCritique(params: {
  recentWorkouts: string[];
  fitnessLevel?: string;
  bio?: string;
}): Promise<{ strengths: string[]; gaps: string[]; suggestions: string[] }> {
  const { recentWorkouts, fitnessLevel, bio } = params;
  logger.info('Requesting workout critique');

  try {
    const { data, error } = await supabase.functions.invoke(
      'recommend-exercises',
      {
        body: { mode: 'critique', recentWorkouts, fitnessLevel, bio },
      }
    );

    if (error) {
      logger.warn('AI edge function unavailable for workout critique, using local fallback', { error });
      return buildFallbackCritique(recentWorkouts);
    }

    const critique = data?.critique;
    if (!critique || typeof critique !== 'object') {
      logger.warn('Malformed workout critique response, using local fallback', { data });
      return buildFallbackCritique(recentWorkouts);
    }

    return {
      strengths: Array.isArray(critique.strengths) ? critique.strengths : [],
      gaps: Array.isArray(critique.gaps) ? critique.gaps : [],
      suggestions: Array.isArray(critique.suggestions) ? critique.suggestions : [],
    };
  } catch (err) {
    logger.warn('Workout critique request threw, using local fallback', { err });
    return buildFallbackCritique(recentWorkouts);
  }
}

export async function getRestDaySuggestions(params: {
  musclesWorkedRecently: string[];
  fitnessLevel?: string;
}): Promise<GoalRecommendation[]> {
  const { musclesWorkedRecently, fitnessLevel } = params;
  logger.info('Requesting rest day suggestions');

  try {
    const { data, error } = await supabase.functions.invoke(
      'recommend-exercises',
      {
        body: { mode: 'rest_day', musclesWorkedRecently, fitnessLevel },
      }
    );

    if (error) {
      logger.warn('AI edge function unavailable for rest day suggestions, using local fallback', { error });
      return GOAL_FALLBACK_CATALOG.mobility.slice(0, 3);
    }

    if (!data || !Array.isArray(data.recommendations) || data.recommendations.length === 0) {
      logger.warn('Malformed rest day suggestions response, using local fallback', { data });
      return GOAL_FALLBACK_CATALOG.mobility.slice(0, 3);
    }

    return data.recommendations;
  } catch (err) {
    logger.warn('Rest day suggestions request threw, using local fallback', { err });
    return GOAL_FALLBACK_CATALOG.mobility.slice(0, 3);
  }
}
