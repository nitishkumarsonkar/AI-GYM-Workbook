-- Pin search_path on trigger function
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- Revoke anon access from user-private tables
revoke all on table public.users from anon;
revoke all on table public.weekly_plans from anon;
revoke all on table public.workout_logs from anon;

-- Restrict anon on exercises to read-only
revoke insert, update, delete, truncate, references, trigger on table public.exercises from anon;
