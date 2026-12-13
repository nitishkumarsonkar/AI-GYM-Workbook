export type Exercise = {
    id: number;
    name: string;
    category: 'cardio' | 'gym';
    tags: string[];
    sets: string;
    steps: string[];
    image_url?: string;
    instructions?: string[];
    target_muscle?: string | null;
    supabase_gif_path?: string | null;
    last_synced_at?: string | null;
    exercisedb_id?: string | null;
};

export type GoalType =
    | 'mass_gain'
    | 'fat_loss'
    | 'muscle_gain'
    | 'strength'
    | 'endurance'
    | 'mobility';

export type FitnessLevel = 'beginner' | 'intermediate' | 'advanced';

export type IntensityLevel = 'low' | 'moderate' | 'high';

export type WeightUnit = 'kg' | 'lbs';

export type WorkoutLog = {
    id: string;
    user_id: string;
    performed_at: string; // YYYY-MM-DD
    exercise_id: number;
    sets: number | null;
    reps: number | null;
    sets_data?: PlannedSet[];
    intensity: IntensityLevel | null;
    created_at: string;
};

export type GoalRecommendation = {
    name: string;
    category: 'gym' | 'cardio' | 'mobility' | 'mixed';
    primaryMuscles?: string[];
    equipment?: string[];
    sets?: string;
    duration?: string;
    steps?: string[];
    safetyTips?: string[];
    rationale?: string;
};

export interface RecommendationContextPayload {
    goal: GoalType;
    count?: number;
    fitnessLevel?: FitnessLevel;
    bio?: string;
    recentWorkouts?: string[]; // Simplified string like "Monday: Squats (High intensity)"
}

export type DayPlan = {
    [dayName: string]: number[]; // exercise IDs
};

export type PlannedSet = {
    set: number;
    weight: string;
    reps: string;
    weight_unit?: WeightUnit;
};

export type DayExerciseSets = {
    [dayName: string]: {
        [exerciseId: number]: PlannedSet[];
    };
};

export function buildDefaultSets(setsText?: string): PlannedSet[] {
    let count = 3;
    let defaultReps = '';

    if (setsText) {
        const setsMatch = setsText.match(/(\d+)\s*set/i);
        if (setsMatch) {
            const parsed = Number(setsMatch[1]);
            if (Number.isFinite(parsed) && parsed > 0 && parsed <= 20) {
                count = parsed;
            }
        }
        const repsMatch =
            setsText.match(/(\d+)(?:\s*-\s*\d+)?\s*rep/i) ??
            setsText.match(/\bx\s*(\d+)(?:\s*-\s*\d+)?\b/i);
        if (repsMatch) {
            defaultReps = repsMatch[1];
        }
    }

    return Array.from({ length: count }, (_, idx) => ({
        set: idx + 1,
        weight: '',
        reps: defaultReps,
    }));
}

export const DEFAULT_DAY_PLAN: DayPlan = {
    Monday: [],
    Tuesday: [],
    Wednesday: [],
    Thursday: [],
    Friday: [],
    Saturday: [],
    Sunday: [],
};

export const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];


export type DayFocusMap = {
    [dayName: string]: string;
};

export const DAY_FOCUS: DayFocusMap = {
    Monday: 'Chest & Triceps',
    Tuesday: 'Back & Biceps',
    Wednesday: 'Legs & Shoulders',
    Thursday: 'Rest Day',
    Friday: 'Full Body',
    Saturday: 'Cardio',
    Sunday: 'Rest Day',
};

export const DAY_FOCUS_PRESETS: string[] = [
    'Chest & Triceps',
    'Back & Biceps',
    'Legs & Shoulders',
    'Push',
    'Pull',
    'Legs',
    'Upper Body',
    'Lower Body',
    'Full Body',
    'Arms',
    'Core & Abs',
    'Cardio',
    'Active Recovery',
    'Rest Day',
];

export function isRestFocus(focus?: string): boolean {
    return (focus ?? '').trim().toLowerCase().includes('rest');
}

export function getTodayName(): string {
    return DAYS_OF_WEEK[new Date().getDay()];
}

export function getLocalDateString(date: Date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
