// Supabase Edge Function: recommend-exercises
// Calls Gemini API server-side and returns goal-based exercise recommendations.

// NOTE: This file runs on Supabase Edge Runtime (Deno).
// Declaring Deno keeps TypeScript in the Expo app (tsc) from erroring.
declare const Deno: {
  env: { get: (key: string) => string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => void;
};

type GoalType =
  | 'mass_gain'
  | 'fat_loss'
  | 'muscle_gain'
  | 'strength'
  | 'endurance'
  | 'mobility';

type GoalRecommendation = {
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

type RequestBody = {
  mode?: 'recommendations' | 'critique' | 'rest_day';
  goal?: GoalType;
  count?: number;
  fitnessLevel?: string;
  bio?: string;
  recentWorkouts?: string[];
  musclesWorkedRecently?: string[];
};

type WorkoutCritique = {
  strengths: string[];
  gaps: string[];
  suggestions: string[];
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders,
      ...(init?.headers ?? {}),
    },
  });
}

function clampCount(count: unknown) {
  const n = typeof count === 'number' ? count : Number(count);
  if (!Number.isFinite(n)) return 5;
  return Math.max(1, Math.min(10, Math.floor(n)));
}

function isGoalType(goal: unknown): goal is GoalType {
  return (
    goal === 'mass_gain' ||
    goal === 'fat_loss' ||
    goal === 'muscle_gain' ||
    goal === 'strength' ||
    goal === 'endurance' ||
    goal === 'mobility'
  );
}

function coerceCategory(v: unknown): GoalRecommendation['category'] {
  if (v === 'gym' || v === 'cardio' || v === 'mobility' || v === 'mixed') return v;
  return 'mixed';
}

function sanitizeRecommendations(input: unknown): GoalRecommendation[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((item) => {
      const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
      const name = obj?.name;
      if (typeof name !== 'string' || name.trim().length === 0) return null;

      const rec: GoalRecommendation = {
        name: name.trim(),
        category: coerceCategory(obj?.category),
      };

      const maybeStringArray = (v: unknown) =>
        Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;

      const primaryMuscles = maybeStringArray(obj?.primaryMuscles);
      if (primaryMuscles?.length) rec.primaryMuscles = primaryMuscles;

      const equipment = maybeStringArray(obj?.equipment);
      if (equipment?.length) rec.equipment = equipment;

      if (typeof obj?.sets === 'string' && obj.sets.trim()) rec.sets = obj.sets.trim();
      if (typeof obj?.duration === 'string' && obj.duration.trim()) rec.duration = obj.duration.trim();

      const steps = maybeStringArray(obj?.steps);
      if (steps?.length) rec.steps = steps;

      const safetyTips = maybeStringArray(obj?.safetyTips);
      if (safetyTips?.length) rec.safetyTips = safetyTips;

      if (typeof obj?.rationale === 'string' && obj.rationale.trim()) rec.rationale = obj.rationale.trim();

      return rec;
    })
    .filter((x): x is GoalRecommendation => !!x);
}

async function callGemini(params: { apiKey: string; prompt: string }) {
  const { apiKey, prompt } = params;

  // Using Gemini REST API (Generative Language API)
  const url =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' +
    encodeURIComponent(apiKey);

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        temperature: 0.7,
        topP: 0.9,
        maxOutputTokens: 4096,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gemini request failed: ${res.status} ${text}`);
  }

  return (await res.json()) as any;
}

function buildPrompt(params: {
  goal: GoalType;
  count: number;
  fitnessLevel?: string;
  bio?: string;
  recentWorkouts?: string[];
}) {
  const { goal, count, fitnessLevel, bio, recentWorkouts } = params;
  const historyText = recentWorkouts?.length
    ? recentWorkouts.join('\n')
    : 'No recent workouts recorded.';

  return `You are a certified personal trainer.

Goal: ${goal}
Return exactly ${count} exercise recommendations.

User Context:
- Fitness Level: ${fitnessLevel || 'Unknown'}
- Bio constraints/equipment: ${bio || 'None provided'}
- Recent Workouts (Last 7 days):
${historyText}

Based on this context, return exactly ${count} safe and personalized exercise recommendations.
IMPORTANT: DO NOT overtrain muscle groups heavily worked in the recent workouts. Tailor the exercises to their fitness level and equipment constraints mentioned in the bio.

Rules:
- Output MUST be valid JSON only (no markdown, no code fences).
- Each recommendation should be safe for a general healthy adult.
- Include a short rationale for why it fits the goal.
- Category must be one of: "gym", "cardio", "mobility", "mixed".

JSON schema:
{
  "goal": string,
  "recommendations": [
    {
      "name": string,
      "category": "gym"|"cardio"|"mobility"|"mixed",
      "primaryMuscles": string[] (optional),
      "equipment": string[] (optional),
      "sets": string (optional),
      "duration": string (optional),
      "steps": string[] (optional),
      "safetyTips": string[] (optional),
      "rationale": string (optional)
    }
  ]
}
`;
}

function buildCritiquePrompt(params: {
  recentWorkouts: string[];
  fitnessLevel?: string;
  bio?: string;
}) {
  const { recentWorkouts, fitnessLevel, bio } = params;
  const historyText = recentWorkouts.length
    ? recentWorkouts.join('\n')
    : 'No recent workouts recorded.';

  return `You are a certified personal trainer analyzing a user's recent workouts.
  
User Context:
- Fitness Level: ${fitnessLevel || 'Unknown'}
- Bio constraints/equipment: ${bio || 'None provided'}
- Recent Workouts (Last 7 days):
${historyText}

Analyze their workout history and provide a critique with strengths, gaps, and suggestions for improvement.

Rules:
- Output MUST be valid JSON only (no markdown, no code fences).

JSON schema:
{
  "strengths": string[],
  "gaps": string[],
  "suggestions": string[]
}
`;
}

function buildRestDayPrompt(params: {
  musclesWorkedRecently: string[];
  fitnessLevel?: string;
}) {
  const { musclesWorkedRecently, fitnessLevel } = params;
  
  return `You are a certified personal trainer suggesting active recovery exercises.
  
User Context:
- Fitness Level: ${fitnessLevel || 'Unknown'}
- Muscles Worked Recently (need recovery): ${musclesWorkedRecently.join(', ') || 'None provided'}

Provide 3 to 5 light active recovery or mobility exercise recommendations that avoid stressing the recently worked muscles.

Rules:
- Output MUST be valid JSON only (no markdown, no code fences).
- Category must be "mobility" or "cardio".
- Include a short rationale.

JSON schema:
{
  "recommendations": [
    {
      "name": string,
      "category": "gym"|"cardio"|"mobility"|"mixed",
      "primaryMuscles": string[] (optional),
      "equipment": string[] (optional),
      "sets": string (optional),
      "duration": string (optional),
      "steps": string[] (optional),
      "safetyTips": string[] (optional),
      "rationale": string (optional)
    }
  ]
}
`;
}

function sanitizeCritique(input: unknown): WorkoutCritique {
  const obj = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const maybeStringArray = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  
  return {
    strengths: maybeStringArray(obj.strengths),
    gaps: maybeStringArray(obj.gaps),
    suggestions: maybeStringArray(obj.suggestions),
  };
}

function sanitizeText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function sanitizeStringList(value: unknown, maxItems: number, maxItemLen: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

async function verifyRequestUser(req: Request): Promise<string | null> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Missing Supabase auth verification environment variables.');
  }

  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: authHeader,
      apikey: supabaseAnonKey,
    },
  });
  if (!res.ok) {
    return null;
  }

  const user = (await res.json().catch(() => null)) as { id?: unknown } | null;
  return typeof user?.id === 'string' && user.id.length > 0 ? user.id : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const userId = await verifyRequestUser(req);
    if (!userId) {
      return jsonResponse({ error: 'Unauthorized' }, { status: 401 });
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return jsonResponse(
        { error: 'Missing GEMINI_API_KEY secret on Edge Function.' },
        { status: 500 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as RequestBody;
    const mode = body.mode || 'recommendations';
    const safeFitnessLevel = sanitizeText(body.fitnessLevel, 50);
    const safeBio = sanitizeText(body.bio, 500);
    const safeRecentWorkouts = sanitizeStringList(body.recentWorkouts, 30, 120);
    const safeMusclesWorked = sanitizeStringList(body.musclesWorkedRecently, 20, 60);

    let prompt = '';
    
    if (mode === 'critique') {
      prompt = buildCritiquePrompt({
        recentWorkouts: safeRecentWorkouts,
        fitnessLevel: safeFitnessLevel,
        bio: safeBio,
      });
    } else if (mode === 'rest_day') {
      prompt = buildRestDayPrompt({
        musclesWorkedRecently: safeMusclesWorked,
        fitnessLevel: safeFitnessLevel,
      });
    } else {
      if (!isGoalType(body.goal)) {
        return jsonResponse(
          {
            error:
              'Invalid goal. Expected one of: mass_gain, fat_loss, muscle_gain, strength, endurance, mobility.',
          },
          { status: 400 }
        );
      }
      const count = clampCount(body.count);
      prompt = buildPrompt({
        goal: body.goal,
        count,
        fitnessLevel: safeFitnessLevel,
        bio: safeBio,
        recentWorkouts: safeRecentWorkouts,
      });
    }

    const raw = await callGemini({ apiKey, prompt });

    // Gemini returns text inside candidates[0].content.parts[0].text
    const text =
      raw?.candidates?.[0]?.content?.parts?.[0]?.text ??
      raw?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text).join('') ??
      '';

    const parsed = typeof text === 'string' ? JSON.parse(text) : text;

    if (mode === 'critique') {
      const critique = sanitizeCritique(parsed);
      return jsonResponse({ critique });
    } else if (mode === 'rest_day') {
      const recommendations = sanitizeRecommendations(parsed?.recommendations);
      return jsonResponse({ recommendations });
    } else {
      const recommendations = sanitizeRecommendations(parsed?.recommendations);
      return jsonResponse({ goal: body.goal, recommendations });
    }
  } catch (e) {
    console.error('[recommend-exercises] Error:', e instanceof Error ? e.message : String(e));
    return jsonResponse(
      { error: 'Failed to generate recommendations' },
      { status: 500 }
    );
  }
});
