/**
 * Convert snake_case, hyphenated, or lowercase strings into Title Case.
 */
export function formatTitleCase(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/_/g, ' ')
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Normalize shorthand set strings like "3x10" into "3 sets of 10 reps".
 */
export function formatSetsDisplay(sets: string | null | undefined): string {
  if (!sets) return '';
  const trimmed = sets.trim();
  const match = trimmed.match(/^(\d+)\s*[xX×]\s*(\d+(?:-\d+)?)$/);
  if (match) {
    return `${match[1]} sets of ${match[2]} reps`;
  }
  return trimmed;
}

/**
 * Deduplicate muscle/equipment labels case-insensitively and format in Title Case.
 */
export function dedupeLabels(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of values) {
    if (!val) continue;
    const formatted = formatTitleCase(val);
    const key = formatted.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(formatted);
  }
  return result;
}
