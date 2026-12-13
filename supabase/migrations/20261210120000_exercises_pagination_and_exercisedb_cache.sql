-- 20261210120000_exercises_pagination_and_exercisedb_cache
-- Add exercisedb_id for deduplicated ExerciseDB caching and indexes for keyset/tag pagination.

alter table if exists public.exercises
  add column if not exists exercisedb_id text;

comment on column public.exercises.exercisedb_id is 'Source ID from ExerciseDB API for deduplicated caching';

create unique index if not exists exercises_exercisedb_id_uidx
  on public.exercises (exercisedb_id)
  where exercisedb_id is not null;

create index if not exists exercises_category_id_idx
  on public.exercises (category, id);

create index if not exists exercises_tags_gin_idx
  on public.exercises using gin (tags);

create index if not exists exercises_lower_name_idx
  on public.exercises (lower(trim(name)));
