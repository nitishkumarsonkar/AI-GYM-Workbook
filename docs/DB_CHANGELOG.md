# Database Changelog (Supabase)

This file is a human-readable changelog for database changes.

Source of truth for DDL is `supabase/migrations/*.sql`.

## 2026-12-13
- Security hardening migration (`20261213192201_harden_exercises_storage_and_user_rls.sql`):
  - Revoked `INSERT`/`UPDATE`/`DELETE` on `public.exercises` from `authenticated` (and dropped client insert/update RLS policies); writes now happen server-side via the `exercise-sync` Edge Function using `service_role`.
  - Dropped `authenticated` upload/update policies on `storage.objects` for `exercise-gifs` (kept public `SELECT`).
  - Hardened RLS policies on `public.users`, `public.weekly_plans`, and `public.workout_logs` with `TO authenticated`, `(select auth.uid())`, and explicit `WITH CHECK` on `UPDATE`.
  - Enforced `NOT NULL` on `weekly_plans.user_id` and `ON DELETE CASCADE` on user foreign keys across `users`, `weekly_plans`, and `workout_logs`.

## 2026-12-10
- Added `exercisedb_id text` column with partial unique index (`exercises_exercisedb_id_uidx`) and query indexes (`exercises_category_id_idx`, `exercises_tags_gin_idx`, `exercises_lower_name_idx`) on `public.exercises` for 10-item cursor pagination, tag filtering, and deduplicated ExerciseDB search caching.
- Added `public.user_day_focus` table (`user_id`, `day_name`, `focus`, `created_at`, `updated_at`) with RLS policies, `anon` revocation, and `updated_at` trigger to store user-customizable workout focuses per weekday.
- Added `sets_data jsonb` column (default `'[]'::jsonb`) to `public.workout_logs` to store logged per-set weights and reps alongside summary `sets`/`reps`.

## 2026-12-06
- Added `sets_data jsonb` column (default `'[]'::jsonb`) to `public.weekly_plans` to store per-exercise planned sets (`set`, `weight`, `reps`).

## 2026-02-20
- Migrated schema management into `supabase/migrations/`.
- Added baseline migrations: core tables + RLS/policies, workout logs, and exercise media metadata columns.
- Split seed data into `supabase/seed.sql`.

## 2026-02-18
- Extended `public.exercises` with media metadata:
  - `instructions`, `target_muscle`, `supabase_gif_path`, `last_synced_at`

## 2026-02-17
- Added `public.workout_logs` table with indexes + RLS policies.

## 2026-02-16
- Added core tables:
  - `public.exercises`
  - `public.weekly_plans`
  - `public.users` (profile)
- Added profile fields `gender`, `age`, `bio`.
- Added `updated_at` trigger.
