-- 20261209204531_user_day_focus
-- Store per-user custom focus labels for each day of the week.

create table if not exists public.user_day_focus (
    id uuid default gen_random_uuid() primary key,
    user_id uuid references auth.users(id) on delete cascade not null,
    day_name text not null check (
        day_name in (
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday',
            'Sunday'
        )
    ),
    focus text not null check (char_length(trim(focus)) between 1 and 60),
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
    unique (user_id, day_name)
);

drop trigger if exists set_public_user_day_focus_updated_at on public.user_day_focus;

create trigger set_public_user_day_focus_updated_at
before update on public.user_day_focus
for each row execute function public.handle_updated_at();

alter table public.user_day_focus enable row level security;

revoke all on table public.user_day_focus from anon;
grant select, insert, update, delete on table public.user_day_focus to authenticated;

drop policy if exists "Users can view own day focus." on public.user_day_focus;
create policy "Users can view own day focus."
on public.user_day_focus for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own day focus." on public.user_day_focus;
create policy "Users can insert own day focus."
on public.user_day_focus for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own day focus." on public.user_day_focus;
create policy "Users can update own day focus."
on public.user_day_focus for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own day focus." on public.user_day_focus;
create policy "Users can delete own day focus."
on public.user_day_focus for delete
to authenticated
using ((select auth.uid()) = user_id);
