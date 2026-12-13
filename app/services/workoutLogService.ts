import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../../lib/supabase";
import { logger } from "../../utils/logger";
import {
  readJsonCache,
  removeJsonCache,
  writeJsonCache,
} from "../utils/fileCache";
import {
  getLocalDateString,
  IntensityLevel,
  PlannedSet,
  WeightUnit,
  WorkoutLog,
} from "../types";

export const PENDING_LOGS_KEY = "@gym_pending_logs";
export const LEGACY_LOG_SNAPSHOT = "__legacy__";

const getHistoryCacheKey = (userId: string) => `history_${userId}`;

type CachedHistoryPayload = {
  logs: WorkoutLog[];
  updatedAt: string;
};

type PendingWorkoutLog = {
  userId: string;
  exerciseId: number;
  performedAt: string;
  sets: number | null;
  reps: number | null;
  setsData?: PlannedSet[];
  intensity: IntensityLevel | null;
  createdAt?: string;
};

type InsertWorkoutLogRow = {
  user_id: string;
  exercise_id: number;
  performed_at: string;
  sets: number | null;
  reps: number | null;
  intensity: IntensityLevel | null;
  sets_data?: PlannedSet[];
};

export function serializeSetsSnapshot(sets?: PlannedSet[]): string {
  if (!sets || sets.length === 0) return "[]";
  const normalized = sets.map((row, idx) => ({
    set: idx + 1,
    weight: String(row.weight ?? "").trim(),
    reps: String(row.reps ?? "").trim(),
    weight_unit: row.weight_unit === "lbs" ? "lbs" : "kg",
  }));
  return JSON.stringify(normalized);
}

export function extractLoggedWeightUnit(sets?: PlannedSet[]): WeightUnit {
  if (!sets || sets.length === 0) return "kg";
  return sets.some((row) => row.weight_unit === "lbs") ? "lbs" : "kg";
}

export function summarizePlannedSets(setsData?: PlannedSet[]): {
  sets: number | null;
  reps: number | null;
} {
  if (!setsData || setsData.length === 0) {
    return { sets: null, reps: null };
  }

  let parsedReps: number | null = null;
  for (const row of setsData) {
    const match = String(row.reps ?? "").match(/(\d+)/);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > 0) {
        parsedReps = value;
        break;
      }
    }
  }

  return {
    sets: setsData.length,
    reps: parsedReps,
  };
}

function normalizeSetsData(raw: unknown): PlannedSet[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const normalized = raw
    .map((item, idx) => {
      if (!item || typeof item !== "object") return null;
      const record = item as Record<string, unknown>;
      const setNum = Number(record.set);
      return {
        set: Number.isFinite(setNum) && setNum > 0 ? setNum : idx + 1,
        weight: record.weight != null ? String(record.weight) : "",
        reps: record.reps != null ? String(record.reps) : "",
        ...(record.weight_unit === "lbs" || record.weight_unit === "kg"
          ? { weight_unit: record.weight_unit }
          : {}),
      };
    })
    .filter((item): item is PlannedSet => item !== null);

  return normalized.length > 0 ? normalized : undefined;
}

function normalizeWorkoutLog(row: Record<string, unknown>): WorkoutLog {
  return {
    id: String(row.id ?? ""),
    user_id: String(row.user_id ?? ""),
    performed_at: String(row.performed_at ?? ""),
    exercise_id: Number(row.exercise_id),
    sets: row.sets != null ? Number(row.sets) : null,
    reps: row.reps != null ? Number(row.reps) : null,
    sets_data: normalizeSetsData(row.sets_data),
    intensity: (row.intensity as IntensityLevel | null) ?? null,
    created_at: String(row.created_at ?? ""),
  };
}

function isMissingSetsDataColumnError(error: {
  message?: string;
  details?: string;
  hint?: string;
  code?: string;
}): boolean {
  const combined = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`.toLowerCase();
  return (
    combined.includes("sets_data") ||
    error.code === "PGRST204" ||
    error.code === "42703"
  );
}

async function insertRowWithFallback(row: InsertWorkoutLogRow) {
  const { error } = await supabase.from("workout_logs").insert(row);
  if (
    error &&
    row.sets_data !== undefined &&
    isMissingSetsDataColumnError(error)
  ) {
    logger.warn("workout_logs.sets_data unavailable, retrying base insert", {
      code: error.code,
      message: error.message,
    });
    const { sets_data: _ignored, ...baseRow } = row;
    return supabase.from("workout_logs").insert(baseRow);
  }
  return { error };
}

async function updateRowWithFallback(
  rowId: string,
  userId: string,
  payload: Omit<InsertWorkoutLogRow, "user_id" | "exercise_id" | "performed_at">,
) {
  const { error } = await supabase
    .from("workout_logs")
    .update(payload)
    .eq("id", rowId)
    .eq("user_id", userId);

  if (
    error &&
    payload.sets_data !== undefined &&
    isMissingSetsDataColumnError(error)
  ) {
    logger.warn("workout_logs.sets_data unavailable, retrying base update", {
      code: error.code,
      message: error.message,
    });
    const { sets_data: _ignored, ...basePayload } = payload;
    return supabase
      .from("workout_logs")
      .update(basePayload)
      .eq("id", rowId)
      .eq("user_id", userId);
  }
  return { error };
}

function createKeyedLock() {
  const tails = new Map<string, Promise<unknown>>();
  return <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(task, task);
    const tail = result.catch(() => undefined);
    tails.set(key, tail);
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return result;
  };
}

// Serializes read-modify-write access to the pending queue in storage.
const withQueueLock = createKeyedLock();
// Serializes writes of one exercise's log for one day, so a flush cannot overwrite a newer edit.
const withKeyedLogLock = createKeyedLock();

function withLogLock<T>(
  userId: string,
  exerciseId: number,
  performedAt: string,
  task: () => Promise<T>,
): Promise<T> {
  return withKeyedLogLock(`${userId}:${Number(exerciseId)}:${performedAt}`, task);
}

async function readAllPendingLogs(): Promise<PendingWorkoutLog[]> {
  try {
    const stored = await AsyncStorage.getItem(PENDING_LOGS_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? (parsed as PendingWorkoutLog[]) : [];
  } catch (e) {
    logger.warn("Failed to read pending workout logs", { error: e });
    return [];
  }
}

async function writeAllPendingLogs(logs: PendingWorkoutLog[]): Promise<void> {
  if (logs.length > 0) {
    await AsyncStorage.setItem(PENDING_LOGS_KEY, JSON.stringify(logs));
  } else {
    await AsyncStorage.removeItem(PENDING_LOGS_KEY);
  }
}

async function readPendingLogsForUser(
  userId: string,
): Promise<PendingWorkoutLog[]> {
  const all = await readAllPendingLogs();
  return all.filter(
    (log): log is PendingWorkoutLog =>
      Boolean(log && typeof log === "object" && log.userId === userId),
  );
}

async function upsertPendingLog(entry: PendingWorkoutLog): Promise<void> {
  await withQueueLock(PENDING_LOGS_KEY, async () => {
    const all = await readAllPendingLogs();
    const filtered = all.filter(
      (item) =>
        !(
          item.userId === entry.userId &&
          Number(item.exerciseId) === Number(entry.exerciseId) &&
          item.performedAt === entry.performedAt
        ),
    );
    filtered.push(entry);
    await writeAllPendingLogs(filtered);
  });
}

async function filterOutPendingLogs(
  shouldRemove: (item: PendingWorkoutLog) => boolean,
): Promise<void> {
  await withQueueLock(PENDING_LOGS_KEY, async () => {
    const all = await readAllPendingLogs();
    const filtered = all.filter((item) => !shouldRemove(item));
    if (filtered.length !== all.length) {
      await writeAllPendingLogs(filtered);
    }
  });
}

async function removePendingLog(
  userId: string,
  exerciseId: number,
  performedAt: string,
): Promise<void> {
  await filterOutPendingLogs(
    (item) =>
      item.userId === userId &&
      Number(item.exerciseId) === Number(exerciseId) &&
      item.performedAt === performedAt,
  );
}

export async function fetchWorkoutLogsLast7Days(params: {
  userId: string;
  today: Date;
  throwOnError?: boolean;
}): Promise<WorkoutLog[]> {
  const { userId, today, throwOnError = false } = params;

  const from = new Date(today);
  from.setDate(from.getDate() - 6);

  const fromDate = getLocalDateString(from);
  const toDate = getLocalDateString(today);

  logger.info("Fetching workout logs", { userId, fromDate, toDate });

  const { data, error } = await supabase
    .from("workout_logs")
    .select("*")
    .eq("user_id", userId)
    .gte("performed_at", fromDate)
    .lte("performed_at", toDate)
    .order("performed_at", { ascending: false });

  if (error) {
    logger.error("Failed to fetch workout logs", { userId, error });
    if (throwOnError) {
      throw error;
    }
    return [];
  }

  return (data ?? []).map((row) =>
    normalizeWorkoutLog(row as Record<string, unknown>),
  );
}

/**
 * Logged state for one day. When `remoteOk` is false the server could not be read and the
 * result holds only queued entries, so callers must keep the state they already have.
 */
export async function fetchLoggedSnapshotsForDate(params: {
  userId: string;
  dateStr: string;
}): Promise<{
  remoteOk: boolean;
  snapshots: Record<number, string>;
  units: Record<number, WeightUnit>;
}> {
  const { userId, dateStr } = params;
  const snapshots: Record<number, string> = {};
  const units: Record<number, WeightUnit> = {};

  let { data, error } = await supabase
    .from("workout_logs")
    .select("exercise_id, sets_data, created_at")
    .eq("user_id", userId)
    .eq("performed_at", dateStr)
    .order("created_at", { ascending: true });

  if (error && isMissingSetsDataColumnError(error)) {
    const fallback = await supabase
      .from("workout_logs")
      .select("exercise_id, created_at")
      .eq("user_id", userId)
      .eq("performed_at", dateStr)
      .order("created_at", { ascending: true });
    error = fallback.error;
    data = (fallback.data ?? []).map((row) => ({ ...row, sets_data: [] }));
  }

  if (error) {
    logger.error("Failed to fetch logged snapshots for date", {
      userId,
      dateStr,
      error,
    });
  } else {
    (data ?? []).forEach(
      (row: { exercise_id: number | string; sets_data?: unknown }) => {
        const id = Number(row.exercise_id);
        if (!Number.isFinite(id)) return;
        const parsed = normalizeSetsData(row.sets_data);
        snapshots[id] = parsed
          ? serializeSetsSnapshot(parsed)
          : LEGACY_LOG_SNAPSHOT;
        units[id] = extractLoggedWeightUnit(parsed);
      },
    );
  }

  const pendingLogs = await readPendingLogsForUser(userId);
  pendingLogs.forEach((log) => {
    if (log.performedAt === dateStr) {
      const id = Number(log.exerciseId);
      if (!Number.isFinite(id)) return;
      snapshots[id] =
        log.setsData && log.setsData.length > 0
          ? serializeSetsSnapshot(log.setsData)
          : LEGACY_LOG_SNAPSHOT;
      units[id] = extractLoggedWeightUnit(log.setsData);
    }
  });

  return { remoteOk: !error, snapshots, units };
}

type LogWriteError = { message?: string; code?: string };

async function writeLogToServer(params: {
  userId: string;
  exerciseId: number;
  performedAt: string;
  sets: number | null;
  reps: number | null;
  setsData?: PlannedSet[];
  intensity: IntensityLevel | null;
}): Promise<LogWriteError | null> {
  const { userId, exerciseId, performedAt, sets, reps, setsData, intensity } = params;

  const { data: existingRows, error: lookupError } = await supabase
    .from("workout_logs")
    .select("id")
    .eq("user_id", userId)
    .eq("exercise_id", exerciseId)
    .eq("performed_at", performedAt)
    .order("created_at", { ascending: false })
    .limit(1);

  // Without a reliable lookup an insert could duplicate an existing log.
  if (lookupError) return lookupError;

  if (existingRows && existingRows.length > 0) {
    const targetId = String(existingRows[0].id);
    const { error } = await updateRowWithFallback(targetId, userId, {
      sets,
      reps,
      intensity,
      ...(setsData && setsData.length > 0 ? { sets_data: setsData } : { sets_data: [] }),
    });
    return error;
  }

  const { error } = await insertRowWithFallback({
    user_id: userId,
    exercise_id: exerciseId,
    performed_at: performedAt,
    sets,
    reps,
    intensity,
    ...(setsData && setsData.length > 0 ? { sets_data: setsData } : {}),
  });
  return error;
}

export async function upsertWorkoutLogForDate(params: {
  userId: string;
  exerciseId: number;
  performedAt: string; // YYYY-MM-DD
  sets?: number | null;
  reps?: number | null;
  setsData?: PlannedSet[];
  intensity?: IntensityLevel | null;
}): Promise<boolean> {
  const { userId, exerciseId, performedAt, setsData, intensity = null } = params;

  const summary = summarizePlannedSets(setsData);
  const sets = params.sets !== undefined ? params.sets : summary.sets;
  const reps = params.reps !== undefined ? params.reps : summary.reps;

  return withLogLock(userId, exerciseId, performedAt, async () => {
    const writeError = await writeLogToServer({
      userId,
      exerciseId,
      performedAt,
      sets,
      reps,
      setsData,
      intensity,
    });

    if (writeError) {
      logger.error("Failed to upsert workout log", {
        userId,
        exerciseId,
        performedAt,
        error: writeError,
      });

      try {
        await upsertPendingLog({
          userId,
          exerciseId,
          performedAt,
          sets,
          reps,
          setsData,
          intensity,
          createdAt: new Date().toISOString(),
        });
        logger.warn("Workout log queued for offline syncing", {
          userId,
          exerciseId,
        });
      } catch (e) {
        logger.error("Failed to queue pending workout log", { error: e });
      }

      return false;
    }

    await removePendingLog(userId, exerciseId, performedAt);
    logger.info("Workout log saved", { userId, exerciseId, performedAt });
    return true;
  });
}

export async function deleteWorkoutLogsForDate(params: {
  userId: string;
  exerciseId: number;
  dateStr: string;
}): Promise<boolean> {
  const { userId, exerciseId, dateStr } = params;

  const { error } = await withLogLock(userId, exerciseId, dateStr, async () => {
    await removePendingLog(userId, exerciseId, dateStr);
    return supabase
      .from("workout_logs")
      .delete()
      .eq("user_id", userId)
      .eq("exercise_id", exerciseId)
      .eq("performed_at", dateStr);
  });

  if (error) {
    logger.error("Failed to delete workout logs for date", {
      userId,
      exerciseId,
      dateStr,
      error,
    });
    return false;
  }

  await pruneHistoryCache(
    userId,
    (l) => l.exercise_id === exerciseId && l.performed_at === dateStr,
  );
  logger.info("Deleted workout logs for date", {
    userId,
    exerciseId,
    dateStr,
  });
  return true;
}

export type BatchDeleteEntry = {
  id: string;
  exerciseId: number;
  performedAt: string;
};

export async function deleteWorkoutLogEntry(params: {
  userId: string;
  logId: string;
  exerciseId: number;
  performedAt: string;
}): Promise<boolean> {
  const { userId, logId, exerciseId, performedAt } = params;
  const isPending = logId.startsWith("pending-");

  const query = isPending
    ? supabase
        .from("workout_logs")
        .delete()
        .eq("user_id", userId)
        .eq("exercise_id", exerciseId)
        .eq("performed_at", performedAt)
    : supabase
        .from("workout_logs")
        .delete()
        .eq("id", logId)
        .eq("user_id", userId);

  const { error } = await query;

  if (error) {
    logger.error("Failed to delete workout log entry", {
      userId,
      logId,
      exerciseId,
      performedAt,
      error,
    });
    return false;
  }

  await removePendingLog(userId, exerciseId, performedAt);
  await pruneHistoryCache(
    userId,
    (l) =>
      l.id === logId ||
      (isPending && l.exercise_id === exerciseId && l.performed_at === performedAt),
  );
  logger.info("Deleted workout log entry", {
    userId,
    logId,
    exerciseId,
    performedAt,
  });
  return true;
}

export async function deleteWorkoutLogsBatch(params: {
  userId: string;
  entries: BatchDeleteEntry[];
}): Promise<boolean> {
  const { userId, entries } = params;
  if (entries.length === 0) return true;

  const remoteIds = entries
    .filter((e) => !e.id.startsWith("pending-"))
    .map((e) => e.id);
  const pendingShadowEntries = entries.filter((e) =>
    e.id.startsWith("pending-"),
  );

  // Chunk remote IDs to keep PostgREST query string within safe bounds
  const CHUNK_SIZE = 100;
  for (let i = 0; i < remoteIds.length; i += CHUNK_SIZE) {
    const chunk = remoteIds.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase
      .from("workout_logs")
      .delete()
      .eq("user_id", userId)
      .in("id", chunk);

    if (error) {
      logger.error("Failed to batch delete workout logs", {
        userId,
        count: chunk.length,
        error,
      });
      return false;
    }
  }

  for (const entry of pendingShadowEntries) {
    const { error } = await supabase
      .from("workout_logs")
      .delete()
      .eq("user_id", userId)
      .eq("exercise_id", entry.exerciseId)
      .eq("performed_at", entry.performedAt);

    if (error) {
      logger.error("Failed to delete shadowed remote workout log", {
        userId,
        exerciseId: entry.exerciseId,
        performedAt: entry.performedAt,
        error,
      });
      return false;
    }
  }

  const targetKeys = new Set(
    entries.map((e) => `${e.performedAt}:${Number(e.exerciseId)}`),
  );
  await filterOutPendingLogs(
    (item) =>
      item.userId === userId &&
      targetKeys.has(`${item.performedAt}:${Number(item.exerciseId)}`),
  );
  const remoteIdSet = new Set(remoteIds);
  await pruneHistoryCache(
    userId,
    (l) =>
      remoteIdSet.has(l.id) ||
      targetKeys.has(`${l.performed_at}:${Number(l.exercise_id)}`),
  );

  logger.info("Batch deleted workout logs", {
    userId,
    count: entries.length,
  });
  return true;
}

export async function deleteWorkoutLogsByDate(params: {
  userId: string;
  performedAt: string;
}): Promise<boolean> {
  const { userId, performedAt } = params;

  const { error } = await supabase
    .from("workout_logs")
    .delete()
    .eq("user_id", userId)
    .eq("performed_at", performedAt);

  if (error) {
    logger.error("Failed to delete workout logs by date", {
      userId,
      performedAt,
      error,
    });
    return false;
  }

  await filterOutPendingLogs(
    (item) => item.userId === userId && item.performedAt === performedAt,
  );
  await pruneHistoryCache(userId, (l) => l.performed_at === performedAt);
  logger.info("Deleted workout logs by date", { userId, performedAt });
  return true;
}

export async function deleteWorkoutLogsBeforeDate(params: {
  userId: string;
  beforeDateStr: string;
}): Promise<boolean> {
  const { userId, beforeDateStr } = params;

  const { error } = await supabase
    .from("workout_logs")
    .delete()
    .eq("user_id", userId)
    .lt("performed_at", beforeDateStr);

  if (error) {
    logger.error("Failed to delete workout logs before date", {
      userId,
      beforeDateStr,
      error,
    });
    return false;
  }

  await filterOutPendingLogs(
    (item) => item.userId === userId && item.performedAt < beforeDateStr,
  );
  await pruneHistoryCache(userId, (l) => l.performed_at < beforeDateStr);
  logger.info("Deleted workout logs before date", { userId, beforeDateStr });
  return true;
}

export async function deleteAllWorkoutLogs(params: {
  userId: string;
}): Promise<boolean> {
  const { userId } = params;

  const { error } = await supabase
    .from("workout_logs")
    .delete()
    .eq("user_id", userId);

  if (error) {
    logger.error("Failed to delete all workout logs", { userId, error });
    return false;
  }

  await filterOutPendingLogs((item) => item.userId === userId);
  await clearHistoryCache(userId);
  logger.info("Deleted all workout logs", { userId });
  return true;
}

function mapPendingLogs(pendingLogs: PendingWorkoutLog[]): WorkoutLog[] {
  return pendingLogs.map((log, idx) => ({
    id: `pending-${log.performedAt}-${log.exerciseId}-${idx}`,
    user_id: log.userId,
    performed_at: log.performedAt,
    exercise_id: Number(log.exerciseId),
    sets: log.sets ?? null,
    reps: log.reps ?? null,
    sets_data: normalizeSetsData(log.setsData),
    intensity: log.intensity ?? null,
    created_at: log.createdAt ?? new Date().toISOString(),
  }));
}

function mergePendingAndRemoteLogs(
  localPendingMapped: WorkoutLog[],
  remoteLogs: WorkoutLog[],
): WorkoutLog[] {
  // If a pending offline log shares (performed_at, exercise_id) with a remote log,
  // prefer the newer local pending update in History until flushed.
  const pendingKeys = new Set(
    localPendingMapped.map((l) => `${l.performed_at}:${l.exercise_id}`),
  );
  const dedupedRemote = remoteLogs.filter(
    (l) => !pendingKeys.has(`${l.performed_at}:${l.exercise_id}`),
  );

  return [...localPendingMapped, ...dedupedRemote].sort((a, b) => {
    if (a.performed_at !== b.performed_at) {
      return b.performed_at.localeCompare(a.performed_at);
    }
    return b.created_at.localeCompare(a.created_at);
  });
}

export async function readHistoryCache(userId: string): Promise<WorkoutLog[]> {
  const [cached, pendingLogs] = await Promise.all([
    readJsonCache<CachedHistoryPayload>(getHistoryCacheKey(userId)),
    readPendingLogsForUser(userId),
  ]);
  const cachedLogs = Array.isArray(cached?.logs) ? cached.logs : [];
  const localPendingMapped = mapPendingLogs(pendingLogs);
  return mergePendingAndRemoteLogs(localPendingMapped, cachedLogs);
}

export async function writeHistoryCache(
  userId: string,
  logs: WorkoutLog[],
): Promise<void> {
  const seen = new Set<string>();
  const remoteOnly = logs
    .filter((l) => l.id && !l.id.startsWith("pending-"))
    .filter((l) => {
      if (seen.has(l.id)) return false;
      seen.add(l.id);
      return true;
    })
    .sort((a, b) => {
      if (a.performed_at !== b.performed_at) {
        return b.performed_at.localeCompare(a.performed_at);
      }
      return b.created_at.localeCompare(a.created_at);
    });

  await writeJsonCache<CachedHistoryPayload>(getHistoryCacheKey(userId), {
    logs: remoteOnly,
    updatedAt: new Date().toISOString(),
  });
}

export async function mergeHistoryCache(
  userId: string,
  incomingLogs: WorkoutLog[],
): Promise<void> {
  const cached = await readJsonCache<CachedHistoryPayload>(
    getHistoryCacheKey(userId),
  );
  const existing = Array.isArray(cached?.logs) ? cached.logs : [];
  const byId = new Map<string, WorkoutLog>();
  for (const item of existing) {
    if (item.id && !item.id.startsWith("pending-")) {
      byId.set(item.id, item);
    }
  }
  for (const item of incomingLogs) {
    if (item.id && !item.id.startsWith("pending-")) {
      byId.set(item.id, item);
    }
  }
  await writeHistoryCache(userId, Array.from(byId.values()));
}

async function pruneHistoryCache(
  userId: string,
  predicate: (log: WorkoutLog) => boolean,
): Promise<void> {
  const cached = await readJsonCache<CachedHistoryPayload>(
    getHistoryCacheKey(userId),
  );
  if (!cached || !Array.isArray(cached.logs)) return;
  const remaining = cached.logs.filter((log) => !predicate(log));
  if (remaining.length !== cached.logs.length) {
    await writeHistoryCache(userId, remaining);
  }
}

export async function clearHistoryCache(userId: string): Promise<void> {
  await removeJsonCache(getHistoryCacheKey(userId));
}

export type WorkoutLogCursor = {
  performedAt: string;
  createdAt: string;
};

export type WorkoutLogsPageResult = {
  items: WorkoutLog[];
  hasMore: boolean;
  nextCursor: WorkoutLogCursor | null;
};

export async function fetchWorkoutLogsPage(params: {
  userId: string;
  cursor?: WorkoutLogCursor | null;
  limit?: number;
}): Promise<WorkoutLogsPageResult> {
  const { userId, cursor = null, limit = 20 } = params;

  let query = supabase
    .from("workout_logs")
    .select("*")
    .eq("user_id", userId)
    .order("performed_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit + 1);

  if (cursor) {
    query = query.or(
      `performed_at.lt.${cursor.performedAt},and(performed_at.eq.${cursor.performedAt},created_at.lt.${cursor.createdAt})`,
    );
  }

  const { data, error } = await query;

  if (error) {
    logger.error("Failed to fetch paginated workout logs", {
      userId,
      cursor,
      limit,
      error,
    });
    throw error;
  }

  const rows = ((data as Record<string, unknown>[] | null) ?? []).map(
    normalizeWorkoutLog,
  );
  const hasMore = rows.length > limit;
  const remotePageItems = hasMore ? rows.slice(0, limit) : rows;

  const lastRemote = remotePageItems[remotePageItems.length - 1];
  const nextCursor: WorkoutLogCursor | null = lastRemote
    ? { performedAt: lastRemote.performed_at, createdAt: lastRemote.created_at }
    : cursor;

  if (!cursor) {
    const pendingLogs = await readPendingLogsForUser(userId);
    const localPendingMapped = mapPendingLogs(pendingLogs);
    return {
      items: mergePendingAndRemoteLogs(localPendingMapped, remotePageItems),
      hasMore,
      nextCursor,
    };
  }

  return {
    items: remotePageItems,
    hasMore,
    nextCursor,
  };
}

export type WorkoutLogCounts = {
  total: number;
  olderThan30: number;
  olderThan90: number;
};

export async function fetchWorkoutLogCounts(params: {
  userId: string;
  cutoff30: string;
  cutoff90: string;
}): Promise<WorkoutLogCounts> {
  const { userId, cutoff30, cutoff90 } = params;

  const [totalRes, older30Res, older90Res, pendingLogs] = await Promise.all([
    supabase
      .from("workout_logs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    supabase
      .from("workout_logs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .lt("performed_at", cutoff30),
    supabase
      .from("workout_logs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .lt("performed_at", cutoff90),
    readPendingLogsForUser(userId),
  ]);

  if (totalRes.error || older30Res.error || older90Res.error) {
    throw totalRes.error || older30Res.error || older90Res.error;
  }

  const pendingOlder30 = pendingLogs.filter((l) => l.performedAt < cutoff30).length;
  const pendingOlder90 = pendingLogs.filter((l) => l.performedAt < cutoff90).length;

  return {
    total: (totalRes.count ?? 0) + pendingLogs.length,
    olderThan30: (older30Res.count ?? 0) + pendingOlder30,
    olderThan90: (older90Res.count ?? 0) + pendingOlder90,
  };
}

/** Number of logs (saved and queued) for one date, or null if the server could not be read. */
export async function fetchWorkoutLogCountForDate(params: {
  userId: string;
  performedAt: string;
}): Promise<number | null> {
  const { userId, performedAt } = params;
  const { data, error } = await supabase
    .from("workout_logs")
    .select("exercise_id")
    .eq("user_id", userId)
    .eq("performed_at", performedAt);

  if (error) {
    logger.warn("Failed to count workout logs for date", { performedAt, error });
    return null;
  }

  const rows = data ?? [];
  const savedIds = new Set(rows.map((row) => Number(row.exercise_id)));
  const queuedOnly = (await readPendingLogsForUser(userId)).filter(
    (log) =>
      log.performedAt === performedAt && !savedIds.has(Number(log.exerciseId)),
  );
  return rows.length + queuedOnly.length;
}

export async function fetchAllWorkoutLogs(params: {
  userId: string;
}): Promise<WorkoutLog[]> {
  const { userId } = params;

  logger.info("Fetching all workout logs", { userId });

  const { data, error } = await supabase
    .from("workout_logs")
    .select("*")
    .eq("user_id", userId)
    .order("performed_at", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    logger.error("Failed to fetch all workout logs", { userId, error });
  }

  const remoteLogs: WorkoutLog[] = (data ?? []).map((row) =>
    normalizeWorkoutLog(row as Record<string, unknown>),
  );

  if (!error) {
    writeHistoryCache(userId, remoteLogs).catch((e) =>
      logger.warn("Failed to update history file cache", { error: e }),
    );
  }

  const pendingLogs = await readPendingLogsForUser(userId);
  if (error && pendingLogs.length === 0) {
    throw error;
  }
  const localPendingMapped = mapPendingLogs(pendingLogs);
  return mergePendingAndRemoteLogs(localPendingMapped, remoteLogs);
}

const inFlightFlushes = new Map<string, Promise<void>>();

/**
 * Send queued logs for a user. Safe to call often: overlapping calls share one run,
 * and entries queued while it is running are left in place for the next run.
 */
export function flushPendingLogs(userId: string): Promise<void> {
  const running = inFlightFlushes.get(userId);
  if (running) return running;

  const promise = runFlushPendingLogs(userId).finally(() => {
    inFlightFlushes.delete(userId);
  });
  inFlightFlushes.set(userId, promise);
  return promise;
}

async function runFlushPendingLogs(userId: string): Promise<void> {
  try {
    const userLogs = await readPendingLogsForUser(userId);
    if (userLogs.length === 0) return;

    logger.info("Flushing pending logs", { count: userLogs.length, userId });

    for (const { exerciseId, performedAt } of userLogs) {
      await withLogLock(userId, exerciseId, performedAt, async () => {
        // Re-read: the entry may have been replaced, saved or deleted since the flush began.
        const entry = (await readPendingLogsForUser(userId)).find(
          (item) =>
            Number(item.exerciseId) === Number(exerciseId) &&
            item.performedAt === performedAt,
        );
        if (!entry) return;

        const error = await writeLogToServer({
          userId,
          exerciseId,
          performedAt,
          sets: entry.sets,
          reps: entry.reps,
          setsData: entry.setsData,
          intensity: entry.intensity ?? null,
        });
        if (error) {
          logger.warn("Pending workout log still not synced", {
            userId,
            exerciseId,
            performedAt,
            error,
          });
          return;
        }
        await removePendingLog(userId, exerciseId, performedAt);
      });
    }
  } catch (e) {
    logger.error("Error flushing pending logs", { error: e });
  }
}
