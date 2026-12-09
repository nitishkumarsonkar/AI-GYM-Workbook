-- 20261206000100_weekly_plan_sets
-- Store per-exercise planned sets (set number, weight in kg, reps) in weekly_plans.

alter table
    if exists public.weekly_plans
add
    column if not exists sets_data jsonb not null default '[]' :: jsonb;
