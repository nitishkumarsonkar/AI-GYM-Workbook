// Supabase Edge Function: exercise-sync
// Server-side proxy for ExerciseDB API requests, public.exercises caching,
// and validated GIF uploads to the exercise-gifs Storage bucket using service_role.

declare const Deno: {
  env: { get: (key: string) => string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => void;
};

type ExerciseRow = {
  id: number;
  name: string;
  category: 'cardio' | 'gym';
  tags: string[];
  sets: string;
  steps: string[];
  image_url?: string | null;
  instructions?: string[] | null;
  target_muscle?: string | null;
  supabase_gif_path?: string | null;
  last_synced_at?: string | null;
  exercisedb_id?: string | null;
};

type ExerciseDbApiExercise = {
  id: string;
  name: string;
  gifUrl?: string | null;
  instructions?: string[];
  category?: string;
  target?: string;
  bodyPart?: string;
  equipment?: string;
  secondaryMuscles?: string[];
};

type RequestBody =
  | { action: 'search'; query?: string; limit?: number; offset?: number }
  | { action: 'resolve'; exercisedbId?: string }
  | { action: 'hydrate_batch'; exerciseIds?: number[] }
  | {
      action: 'sync_detail';
      exerciseId?: number;
      exerciseName?: string;
      forceRefresh?: boolean;
    };

const BUCKET = 'exercise-gifs';
const MAX_MEDIA_BYTES = 5 * 1024 * 1024; // 5 MB limit per cached GIF
const THIRTY_DAYS_MS = 1000 * 60 * 60 * 24 * 30;

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  '.rapidapi.com',
  '.exercisedb.io',
  '.cloudfront.net',
  '.giphy.com',
];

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

function normalizeText(value?: string | null): string {
  return (value ?? '').trim().toLowerCase();
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function sanitizeSafeFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^\.+/, '');
  return (cleaned || 'exercise.gif').slice(0, 120);
}

function isAllowedRemoteMediaUrl(rawUrl: string, configuredHost: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === configuredHost.toLowerCase()) return true;
    return ALLOWED_MEDIA_HOST_SUFFIXES.some(
      (suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix),
    );
  } catch {
    return false;
  }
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

type ServerConfig = {
  supabaseUrl: string;
  serviceRoleKey: string;
  exerciseDbApiKey: string;
  exerciseDbBaseUrl: string;
  exerciseDbHost: string;
};

function getServerConfig(): ServerConfig {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const exerciseDbApiKey = Deno.env.get('EXERCISEDB_API_KEY') ?? '';
  const rawBaseUrl =
    Deno.env.get('EXERCISEDB_BASE_URL') || 'https://exercisedb.p.rapidapi.com';
  const exerciseDbHost =
    Deno.env.get('EXERCISEDB_HOST') || 'exercisedb.p.rapidapi.com';

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(rawBaseUrl);
  } catch {
    throw new Error('Invalid EXERCISEDB_BASE_URL configuration.');
  }
  if (parsedBase.protocol !== 'https:') {
    throw new Error('EXERCISEDB_BASE_URL must use https://.');
  }

  return {
    supabaseUrl: supabaseUrl.replace(/\/+$/, ''),
    serviceRoleKey,
    exerciseDbApiKey,
    exerciseDbBaseUrl: parsedBase.toString().replace(/\/+$/, ''),
    exerciseDbHost,
  };
}

class UpstreamExerciseDbError extends Error {
  status: number;
  code: 'MISSING_API_KEY' | 'UNAUTHORIZED' | 'RATE_LIMITED' | 'HTTP_ERROR';

  constructor(
    code: 'MISSING_API_KEY' | 'UNAUTHORIZED' | 'RATE_LIMITED' | 'HTTP_ERROR',
    status: number,
    message: string,
  ) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function fetchExerciseDbJson<T>(
  cfg: ServerConfig,
  path: string,
): Promise<T> {
  if (!cfg.exerciseDbApiKey) {
    throw new UpstreamExerciseDbError(
      'MISSING_API_KEY',
      500,
      'Missing EXERCISEDB_API_KEY secret on Edge Function.',
    );
  }

  const res = await fetch(`${cfg.exerciseDbBaseUrl}${path}`, {
    headers: {
      'x-rapidapi-key': cfg.exerciseDbApiKey,
      'x-rapidapi-host': cfg.exerciseDbHost,
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new UpstreamExerciseDbError(
      'UNAUTHORIZED',
      502,
      'ExerciseDB upstream authentication failed.',
    );
  }
  if (res.status === 429) {
    throw new UpstreamExerciseDbError(
      'RATE_LIMITED',
      429,
      'ExerciseDB rate limit reached. Showing cached exercises.',
    );
  }
  if (!res.ok) {
    throw new UpstreamExerciseDbError(
      'HTTP_ERROR',
      502,
      `ExerciseDB request failed (${res.status}).`,
    );
  }

  return (await res.json()) as T;
}

async function fetchExerciseDbImageBuffer(
  cfg: ServerConfig,
  exerciseDbId: string,
  resolution: '180' | '360' = '360',
): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  if (!cfg.exerciseDbApiKey || !exerciseDbId) return null;

  const res = await fetch(
    `${cfg.exerciseDbBaseUrl}/image?exerciseId=${encodeURIComponent(exerciseDbId)}&resolution=${resolution}`,
    {
      headers: {
        'x-rapidapi-key': cfg.exerciseDbApiKey,
        'x-rapidapi-host': cfg.exerciseDbHost,
      },
    },
  );
  if (!res.ok) return null;

  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.startsWith('image/')) return null;

  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader && Number(contentLengthHeader) > MAX_MEDIA_BYTES) {
    return null;
  }

  const buffer = await res.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_MEDIA_BYTES) {
    return null;
  }
  return { buffer, contentType: contentType.split(';')[0] || 'image/gif' };
}

async function fetchRemoteGifBuffer(
  cfg: ServerConfig,
  gifUrl: string,
): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  if (!isAllowedRemoteMediaUrl(gifUrl, cfg.exerciseDbHost)) {
    return null;
  }

  const res = await fetch(gifUrl);
  if (!res.ok) return null;

  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.startsWith('image/')) return null;

  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader && Number(contentLengthHeader) > MAX_MEDIA_BYTES) {
    return null;
  }

  const buffer = await res.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_MEDIA_BYTES) {
    return null;
  }
  return { buffer, contentType: contentType.split(';')[0] || 'image/gif' };
}

async function uploadMediaToStorage(
  cfg: ServerConfig,
  fileName: string,
  buffer: ArrayBuffer,
  contentType: string,
): Promise<string | null> {
  const safeName = sanitizeSafeFilename(fileName);
  const uploadUrl = `${cfg.supabaseUrl}/storage/v1/object/${BUCKET}/${encodeURIComponent(safeName)}`;

  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
    body: buffer,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error('[exercise-sync] Storage upload failed:', res.status, errText);
    return null;
  }

  return safeName;
}

function getPublicStorageUrl(cfg: ServerConfig, safePath: string): string {
  return `${cfg.supabaseUrl}/storage/v1/object/public/${BUCKET}/${encodeURIComponent(safePath)}`;
}

async function resolveAndUploadMedia(params: {
  cfg: ServerConfig;
  exerciseDbId?: string | null;
  exerciseName: string;
  gifUrl?: string | null;
  existingSupabasePath?: string | null;
  resolution?: '180' | '360';
}): Promise<{ imageUrl: string | null; supabaseGifPath: string | null }> {
  const {
    cfg,
    exerciseDbId,
    exerciseName,
    gifUrl,
    existingSupabasePath = null,
    resolution = '360',
  } = params;

  const defaultName = sanitizeSafeFilename(
    existingSupabasePath ||
      `gif-${exerciseDbId ?? normalizeText(exerciseName).replace(/[^a-z0-9]+/g, '-')}.gif`,
  );

  if (gifUrl) {
    const downloaded = await fetchRemoteGifBuffer(cfg, gifUrl);
    if (downloaded) {
      const uploadedPath = await uploadMediaToStorage(
        cfg,
        defaultName,
        downloaded.buffer,
        downloaded.contentType,
      );
      if (uploadedPath) {
        return {
          imageUrl: getPublicStorageUrl(cfg, uploadedPath),
          supabaseGifPath: uploadedPath,
        };
      }
    }
  }

  if (exerciseDbId) {
    const downloaded = await fetchExerciseDbImageBuffer(cfg, exerciseDbId, resolution);
    if (downloaded) {
      const uploadedPath = await uploadMediaToStorage(
        cfg,
        defaultName,
        downloaded.buffer,
        downloaded.contentType,
      );
      if (uploadedPath) {
        return {
          imageUrl: getPublicStorageUrl(cfg, uploadedPath),
          supabaseGifPath: uploadedPath,
        };
      }
    }
  }

  return {
    imageUrl: null,
    supabaseGifPath: existingSupabasePath,
  };
}

function deriveCategory(exercise: ExerciseDbApiExercise): 'cardio' | 'gym' {
  const explicitCategory = normalizeText(exercise.category);
  if (explicitCategory.includes('cardio') || explicitCategory.includes('cardiovascular')) {
    return 'cardio';
  }
  if (
    explicitCategory.includes('gym') ||
    explicitCategory.includes('strength') ||
    explicitCategory.includes('resistance')
  ) {
    return 'gym';
  }

  const corpus = [exercise.bodyPart, exercise.target, exercise.equipment, exercise.name]
    .map((v) => normalizeText(v))
    .join(' ');
  const cardioHints = ['cardio', 'cardiovascular', 'aerobic', 'conditioning', 'endurance'];
  return cardioHints.some((hint) => corpus.includes(hint)) ? 'cardio' : 'gym';
}

function deriveTags(exercise: ExerciseDbApiExercise): string[] {
  const rawTags = [exercise.target, exercise.bodyPart, exercise.equipment]
    .map((v) => normalizeText(v))
    .filter((v) => v.length > 0);

  const combined = rawTags.join(' ');
  const broadTags: string[] = [];
  if (/\b(leg|legs|quad|quads|hamstring|hamstrings|calf|calves|glute|glutes)\b/.test(combined)) {
    broadTags.push('legs');
  }
  if (/\b(arm|arms|bicep|biceps|tricep|triceps|forearm|forearms)\b/.test(combined)) {
    broadTags.push('arms');
  }

  const unique = Array.from(new Set([...broadTags, ...rawTags]));
  return unique.length > 0 ? unique : ['general'];
}

function buildInsertPayload(
  exercise: ExerciseDbApiExercise,
  includeExerciseDbId: boolean,
): Record<string, unknown> {
  const category = deriveCategory(exercise);
  const steps =
    Array.isArray(exercise.instructions) && exercise.instructions.length > 0
      ? exercise.instructions
      : ['No instructions available yet.'];

  const payload: Record<string, unknown> = {
    name: exercise.name,
    category,
    tags: deriveTags(exercise),
    sets: category === 'cardio' ? '20-30 minutes' : '3x10',
    steps,
    instructions: steps,
    target_muscle: exercise.target ?? null,
    image_url: exercise.gifUrl ?? null,
    supabase_gif_path: null,
    last_synced_at: new Date().toISOString(),
  };

  if (includeExerciseDbId && exercise.id) {
    payload.exercisedb_id = exercise.id;
  }

  return payload;
}

async function dbSelectExercises(
  cfg: ServerConfig,
  queryString: string,
): Promise<ExerciseRow[]> {
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/exercises?${queryString}`, {
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
    },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DB select failed (${res.status}): ${errText}`);
  }
  return (await res.json()) as ExerciseRow[];
}

async function dbInsertExercise(
  cfg: ServerConfig,
  payload: Record<string, unknown>,
): Promise<ExerciseRow | null> {
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/exercises`, {
    method: 'POST',
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    return null;
  }
  const rows = (await res.json()) as ExerciseRow[];
  return rows[0] ?? null;
}

async function dbUpdateExercise(
  cfg: ServerConfig,
  id: number,
  updates: Record<string, unknown>,
): Promise<ExerciseRow | null> {
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/exercises?id=eq.${id}`, {
    method: 'PATCH',
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(updates),
  });

  if (!res.ok) {
    // 409: another row already owns this exercisedb_id. Save everything else.
    if (res.status === 409 && 'exercisedb_id' in updates) {
      const { exercisedb_id: _conflicting, ...rest } = updates;
      return dbUpdateExercise(cfg, id, rest);
    }
    const errText = await res.text().catch(() => '');
    console.error('[exercise-sync] DB update failed:', id, res.status, errText);
    return null;
  }
  const rows = (await res.json()) as ExerciseRow[];
  return rows[0] ?? null;
}

function shouldRefreshExercise(exercise: ExerciseRow): boolean {
  if (!exercise.supabase_gif_path && !exercise.image_url) return true;
  if (!exercise.instructions || exercise.instructions.length === 0) return true;
  if (!exercise.target_muscle) return true;

  if (exercise.last_synced_at) {
    const lastSync = new Date(exercise.last_synced_at).getTime();
    if (!Number.isFinite(lastSync) || Date.now() - lastSync > THIRTY_DAYS_MS) {
      return true;
    }
  }
  return false;
}

function normalizeName(value?: string | null): string {
  return normalizeText(value).replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Name search is a partial match, so only an exact name identifies the same exercise. */
function pickNameMatch(
  matches: ExerciseDbApiExercise[],
  name: string,
): { match: ExerciseDbApiExercise | null; isExact: boolean } {
  const list = Array.isArray(matches) ? matches : [];
  const target = normalizeName(name);
  const exact = list.find((item) => normalizeName(item?.name) === target);
  if (exact) return { match: exact, isExact: true };
  return { match: list[0] ?? null, isExact: false };
}

async function findByName(cfg: ServerConfig, name: string): Promise<ExerciseRow | null> {
  const rows = await dbSelectExercises(
    cfg,
    `select=*&name=ilike.${encodeURIComponent(name)}&order=id.asc&limit=1`,
  );
  return rows[0] ?? null;
}

async function findByExerciseDbId(
  cfg: ServerConfig,
  exercisedbId: string,
): Promise<ExerciseRow | null> {
  const rows = await dbSelectExercises(
    cfg,
    `select=*&exercisedb_id=eq.${encodeURIComponent(exercisedbId)}&limit=1`,
  );
  return rows[0] ?? null;
}

async function hydrateExerciseRow(
  cfg: ServerConfig,
  exercise: ExerciseRow,
  resolution: '180' | '360' = '180',
): Promise<ExerciseRow> {
  if (exercise.image_url && exercise.supabase_gif_path) {
    return exercise;
  }

  let dbId = exercise.exercisedb_id ?? null;
  let gifUrl: string | null = null;
  let canLinkId = false;

  if (!dbId) {
    const matches = await fetchExerciseDbJson<ExerciseDbApiExercise[]>(
      cfg,
      `/exercises/name/${encodeURIComponent(normalizeText(exercise.name))}`,
    ).catch(() => []);
    const { match, isExact } = pickNameMatch(matches, exercise.name);
    if (match) {
      dbId = match.id;
      gifUrl = match.gifUrl ?? null;
      canLinkId = isExact;
    }
  }

  const media = await resolveAndUploadMedia({
    cfg,
    exerciseDbId: dbId,
    exerciseName: exercise.name,
    gifUrl,
    existingSupabasePath: exercise.supabase_gif_path ?? null,
    resolution,
  });

  if (!media.imageUrl && !media.supabaseGifPath) {
    return exercise;
  }

  const updates: Record<string, unknown> = {
    image_url: media.imageUrl ?? exercise.image_url ?? null,
    supabase_gif_path: media.supabaseGifPath,
    last_synced_at: new Date().toISOString(),
  };
  if (dbId && canLinkId) {
    updates.exercisedb_id = dbId;
  }

  const updated = await dbUpdateExercise(cfg, exercise.id, updates);
  return updated ?? exercise;
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => next(),
  );
  await Promise.all(runners);
  return results;
}

async function handleSearch(cfg: ServerConfig, body: Extract<RequestBody, { action: 'search' }>) {
  const normalizedQuery = normalizeText(body.query).slice(0, 80);
  const limit = clampInt(body.limit, 1, 20, 10);
  const offset = clampInt(body.offset, 0, 500, 0);

  if (!normalizedQuery) {
    return jsonResponse({ exercises: [], hasMoreRemote: false, newlyCachedCount: 0 });
  }

  const apiResults = await fetchExerciseDbJson<ExerciseDbApiExercise[]>(
    cfg,
    `/exercises/name/${encodeURIComponent(normalizedQuery)}?limit=${limit}&offset=${offset}`,
  );
  const list = Array.isArray(apiResults) ? apiResults : [];
  const hasMoreRemote = list.length >= limit;

  const resolvedRows: ExerciseRow[] = [];
  let newlyCachedCount = 0;
  const seenKeys = new Set<string>();

  for (const item of list) {
    if (!item?.id || !item?.name) continue;
    const key = normalizeText(item.name);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    let existing =
      (await findByExerciseDbId(cfg, item.id).catch(() => null)) ??
      (await findByName(cfg, item.name).catch(() => null));

    if (!existing) {
      const inserted =
        (await dbInsertExercise(cfg, buildInsertPayload(item, true))) ??
        (await findByName(cfg, item.name).catch(() => null));
      if (inserted) {
        existing = inserted;
        newlyCachedCount++;
      }
    }

    if (existing) {
      resolvedRows.push(existing);
    }
  }

  const hydrated = await runWithConcurrency(
    resolvedRows.slice(0, limit),
    4,
    async (row) => {
      if (row.image_url || row.supabase_gif_path) return row;
      return hydrateExerciseRow(cfg, row, '180').catch(() => row);
    },
  );

  return jsonResponse({
    exercises: hydrated,
    hasMoreRemote,
    newlyCachedCount,
  });
}

async function handleResolve(
  cfg: ServerConfig,
  body: Extract<RequestBody, { action: 'resolve' }>,
) {
  const exercisedbId = typeof body.exercisedbId === 'string' ? body.exercisedbId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(exercisedbId)) {
    return jsonResponse({ error: 'Invalid exercisedbId' }, { status: 400 });
  }

  const byDbId = await findByExerciseDbId(cfg, exercisedbId).catch(() => null);
  if (byDbId) {
    return jsonResponse({ exercise: byDbId, wasInserted: false });
  }

  const detail = await fetchExerciseDbJson<ExerciseDbApiExercise>(
    cfg,
    `/exercises/exercise/${encodeURIComponent(exercisedbId)}`,
  );
  if (!detail?.name) {
    return jsonResponse({ error: 'Exercise not found on ExerciseDB' }, { status: 404 });
  }

  const byName = await findByName(cfg, detail.name).catch(() => null);
  if (byName) {
    return jsonResponse({ exercise: byName, wasInserted: false });
  }

  const media = await resolveAndUploadMedia({
    cfg,
    exerciseDbId: detail.id || exercisedbId,
    exerciseName: detail.name,
    gifUrl: detail.gifUrl ?? null,
    resolution: '360',
  });

  const payload = buildInsertPayload(detail, true);
  if (media.imageUrl) payload.image_url = media.imageUrl;
  payload.supabase_gif_path = media.supabaseGifPath;

  const inserted = await dbInsertExercise(cfg, payload);
  if (!inserted) {
    const fallback = await findByName(cfg, detail.name).catch(() => null);
    if (fallback) {
      return jsonResponse({ exercise: fallback, wasInserted: false });
    }
    return jsonResponse({ error: 'Failed to save exercise' }, { status: 500 });
  }

  return jsonResponse({ exercise: inserted, wasInserted: true });
}

async function handleHydrateBatch(
  cfg: ServerConfig,
  body: Extract<RequestBody, { action: 'hydrate_batch' }>,
) {
  const rawIds = Array.isArray(body.exerciseIds) ? body.exerciseIds : [];
  const ids = Array.from(
    new Set(
      rawIds
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  ).slice(0, 10);

  if (ids.length === 0) {
    return jsonResponse({ exercises: [] });
  }

  const rows = await dbSelectExercises(
    cfg,
    `select=*&id=in.(${ids.join(',')})`,
  );
  const targets = rows.filter((ex) => !ex.image_url && !ex.supabase_gif_path);
  const hydrated = await runWithConcurrency(targets, 4, (row) =>
    hydrateExerciseRow(cfg, row, '180').catch(() => row),
  );

  return jsonResponse({ exercises: hydrated });
}

async function handleSyncDetail(
  cfg: ServerConfig,
  body: Extract<RequestBody, { action: 'sync_detail' }>,
) {
  const exerciseName = typeof body.exerciseName === 'string' ? body.exerciseName.trim() : '';
  const exerciseId =
    typeof body.exerciseId === 'number' && Number.isInteger(body.exerciseId) && body.exerciseId > 0
      ? body.exerciseId
      : null;
  const forceRefresh = Boolean(body.forceRefresh);

  if (!exerciseName && !exerciseId) {
    return jsonResponse({ error: 'Missing exerciseId or exerciseName' }, { status: 400 });
  }

  let existing: ExerciseRow | null = null;
  if (exerciseId) {
    const rows = await dbSelectExercises(cfg, `select=*&id=eq.${exerciseId}&limit=1`);
    existing = rows[0] ?? null;
  } else if (exerciseName) {
    existing = await findByName(cfg, exerciseName);
  }

  if (existing && !forceRefresh && !shouldRefreshExercise(existing)) {
    return jsonResponse({ exercise: existing });
  }

  const lookupName = existing?.name ?? exerciseName;
  let apiMatch: ExerciseDbApiExercise | null = null;
  let isSameExercise = false;
  if (existing?.exercisedb_id) {
    apiMatch = await fetchExerciseDbJson<ExerciseDbApiExercise>(
      cfg,
      `/exercises/exercise/${encodeURIComponent(existing.exercisedb_id)}`,
    ).catch(() => null);
    isSameExercise = Boolean(apiMatch);
  }
  if (!apiMatch && lookupName) {
    const matches = await fetchExerciseDbJson<ExerciseDbApiExercise[]>(
      cfg,
      `/exercises/name/${encodeURIComponent(normalizeText(lookupName))}`,
    ).catch(() => []);
    const picked = pickNameMatch(matches, lookupName);
    apiMatch = picked.match;
    isSameExercise = picked.isExact;
  }

  if (!apiMatch) {
    return jsonResponse({ exercise: existing });
  }

  // The requested name is unknown and only a similar exercise was found: reuse its saved row.
  if (!existing) {
    const saved = await findByExerciseDbId(cfg, apiMatch.id).catch(() => null);
    if (saved) return jsonResponse({ exercise: saved });
  }

  // A merely similar exercise may fill gaps, but must never replace existing details.
  const fillOnly = Boolean(existing) && !isSameExercise;
  const keepMedia = fillOnly && Boolean(existing?.image_url || existing?.supabase_gif_path);
  const media = keepMedia
    ? { imageUrl: existing?.image_url ?? null, supabaseGifPath: existing?.supabase_gif_path ?? null }
    : await resolveAndUploadMedia({
        cfg,
        exerciseDbId: apiMatch.id,
        exerciseName: existing?.name ?? apiMatch.name,
        gifUrl: apiMatch.gifUrl ?? null,
        existingSupabasePath: existing?.supabase_gif_path ?? null,
        resolution: '360',
      });

  const resolvedImageUrl = media.imageUrl ?? existing?.image_url ?? null;
  const ownSteps = [existing?.instructions, existing?.steps].find(
    (list) => Array.isArray(list) && list.length > 0,
  );
  const apiSteps =
    Array.isArray(apiMatch.instructions) && apiMatch.instructions.length > 0
      ? apiMatch.instructions
      : null;
  const steps =
    (fillOnly ? ownSteps ?? apiSteps : apiSteps ?? ownSteps) ??
    ['No instructions available yet.'];
  const targetMuscle = fillOnly
    ? existing?.target_muscle ?? apiMatch.target ?? null
    : apiMatch.target ?? existing?.target_muscle ?? null;

  const updates: Record<string, unknown> = {
    steps,
    instructions: steps,
    target_muscle: targetMuscle,
    last_synced_at: new Date().toISOString(),
    image_url: resolvedImageUrl,
    supabase_gif_path: media.supabaseGifPath,
  };
  if (!existing || (isSameExercise && !existing.exercisedb_id)) {
    updates.exercisedb_id = apiMatch.id;
  }

  if (existing) {
    const updated = await dbUpdateExercise(cfg, existing.id, updates);
    return jsonResponse({ exercise: updated ?? { ...existing, ...updates } });
  }

  const insertPayload = {
    ...buildInsertPayload(apiMatch, true),
    ...updates,
  };
  const inserted = await dbInsertExercise(cfg, insertPayload);
  return jsonResponse({ exercise: inserted });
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

    const cfg = getServerConfig();
    const body = (await req.json().catch(() => ({}))) as RequestBody;

    switch (body.action) {
      case 'search':
        return await handleSearch(cfg, body);
      case 'resolve':
        return await handleResolve(cfg, body);
      case 'hydrate_batch':
        return await handleHydrateBatch(cfg, body);
      case 'sync_detail':
        return await handleSyncDetail(cfg, body);
      default:
        return jsonResponse({ error: 'Invalid action' }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof UpstreamExerciseDbError) {
      return jsonResponse(
        { error: err.message, errorCode: err.code },
        { status: err.status },
      );
    }
    console.error('[exercise-sync] Error:', err instanceof Error ? err.message : String(err));
    return jsonResponse({ error: 'Exercise sync failed' }, { status: 500 });
  }
});
