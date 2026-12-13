import type { PlannedSet } from "../types";

export type SetMetricsSummary = {
  totalSets: number;
  totalReps: number | null;
  totalVolumeKg: number | null;
};

const KG_PER_LB = 1 / 2.2046226218;

function parsePositiveOrZeroNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

/**
 * Computes total sets, total numeric reps, and total volume (kg) for a logged set list.
 */
export function summarizeSetMetrics(setsData: PlannedSet[]): SetMetricsSummary {
  let totalReps = 0;
  let hasNumericReps = false;
  let totalVolumeKg = 0;
  let hasVolume = false;

  for (const row of setsData) {
    const reps = parsePositiveOrZeroNumber(row.reps ?? "");
    const storedWeight = parsePositiveOrZeroNumber(row.weight ?? "");
    const weight = storedWeight === null
      ? null
      : row.weight_unit === "lbs"
        ? storedWeight * KG_PER_LB
        : storedWeight;

    if (reps !== null) {
      totalReps += reps;
      hasNumericReps = true;
    }

    if (reps !== null && weight !== null && weight > 0 && reps > 0) {
      totalVolumeKg += weight * reps;
      hasVolume = true;
    }
  }

  return {
    totalSets: setsData.length,
    totalReps: hasNumericReps ? totalReps : null,
    totalVolumeKg: hasVolume ? Math.round(totalVolumeKg * 100) / 100 : null,
  };
}

/**
 * Formats a single set's weight and reps labels for row-per-set display.
 */
export function formatSetRowValues(row: PlannedSet): {
  setLabel: string;
  weightLabel: string;
  repsLabel: string;
} {
  const weight = (row.weight ?? "").trim();
  const reps = (row.reps ?? "").trim();

  return {
    setLabel: `Set ${row.set}`,
    weightLabel: weight ? `${weight} ${row.weight_unit ?? "kg"}` : "—",
    repsLabel: reps ? `${reps} reps` : "—",
  };
}
