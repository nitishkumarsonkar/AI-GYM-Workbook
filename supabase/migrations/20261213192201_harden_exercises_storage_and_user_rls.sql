-- 20261213192201_harden_exercises_storage_and_user_rls
-- Security hardening:
-- 1. Lock down public.exercises and storage.objects (exercise-gifs) to read-only for clients;
--    server-side Edge Functions (exercise-sync) perform verified writes using service_role.
-- 2. Harden RLS policies on public.users, public.weekly_plans, and public.workout_logs with
--    TO authenticated, (select auth.uid()) initPlan caching, and explicit WITH CHECK on UPDATE.
-- 3. Enforce NOT NULL on weekly_plans.user_id and ON DELETE CASCADE on user foreign keys.

-- 1. Lock down public.exercises writes from client roles
drop policy if exists "Authenticated users can update exercises." on public.exercises;
drop policy if exists "Authenticated users can insert exercises." on public.exercises;

revoke insert, update, delete, truncate, references, trigger on table public.exercises from authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.exercises from anon;

-- 2. Lock down exercise-gifs storage bucket writes from client roles
drop policy if exists "Allow authenticated upload exercise gifs" on storage.objects;
drop policy if exists "Allow authenticated update exercise gifs" on storage.objects;

-- 3. Enforce NOT NULL and ON DELETE CASCADE on user foreign keys
delete from public.weekly_plans where user_id is null;
alter table public.weekly_plans alter column user_id set not null;

do $$
declare
  fk_record record;
begin
  for fk_record in
    select con.conname, rel.relname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname in ('users', 'weekly_plans', 'workout_logs')
      and con.contype = 'f'
      and con.confrelid = 'auth.users'::regclass
  loop
    execute format('alter table public.%I drop constraint if exists %I', fk_record.relname, fk_record.conname);
  end loop;
end
$$;

alter table public.users
  add constraint users_id_fkey
  foreign key (id) references auth.users(id) on delete cascade;

alter table public.weekly_plans
  add constraint weekly_plans_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;

alter table public.workout_logs
  add constraint workout_logs_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;

-- 4. Harden RLS policies on public.weekly_plans
drop policy if exists "Users can view own plans." on public.weekly_plans;
create policy "Users can view own plans."
  on public.weekly_plans for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own plans." on public.weekly_plans;
create policy "Users can insert own plans."
  on public.weekly_plans for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own plans." on public.weekly_plans;
create policy "Users can update own plans."
  on public.weekly_plans for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own plans." on public.weekly_plans;
create policy "Users can delete own plans."
  on public.weekly_plans for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 5. Harden RLS policies on public.users
drop policy if exists "Users can view own profile." on public.users;
create policy "Users can view own profile."
  on public.users for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can insert own profile." on public.users;
create policy "Users can insert own profile."
  on public.users for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Users can update own profile." on public.users;
create policy "Users can update own profile."
  on public.users for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Users can delete own profile." on public.users;
create policy "Users can delete own profile."
  on public.users for delete
  to authenticated
  using ((select auth.uid()) = id);

-- 6. Harden RLS policies on public.workout_logs
drop policy if exists "Users can view own workout logs." on public.workout_logs;
create policy "Users can view own workout logs."
  on public.workout_logs for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own workout logs." on public.workout_logs;
create policy "Users can insert own workout logs."
  on public.workout_logs for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own workout logs." on public.workout_logs;
create policy "Users can update own workout logs."
  on public.workout_logs for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own workout logs." on public.workout_logs;
create policy "Users can delete own workout logs."
  on public.workout_logs for delete
  to authenticated
  using ((select auth.uid()) = user_id);
