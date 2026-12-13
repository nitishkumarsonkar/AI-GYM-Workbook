-- 20261210000100_workout_logs_sets_data
-- Store per-set logged weights and reps alongside summary sets/reps counts.

alter table
    if exists public.workout_logs
add
    column if not exists sets_data jsonb not null default '[]' :: jsonb;
