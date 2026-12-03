-- Darts sweepstake: run this once in the Supabase SQL Editor. Safe to run again.
--
-- Everyone (signed out) can READ the sweepstake.
-- Only users listed in public.admins can CHANGE it.

create table if not exists public.docs (
  id         text primary key,                 -- 'main' or 'fixtures'
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.docs   enable row level security;
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

drop policy if exists "docs: anyone can read"   on public.docs;
drop policy if exists "docs: admins can insert" on public.docs;
drop policy if exists "docs: admins can update" on public.docs;
drop policy if exists "docs: admins can delete" on public.docs;
drop policy if exists "admins: see yourself"    on public.admins;

create policy "docs: anyone can read"   on public.docs for select to anon, authenticated using (true);
create policy "docs: admins can insert" on public.docs for insert to authenticated with check (public.is_admin());
create policy "docs: admins can update" on public.docs for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "docs: admins can delete" on public.docs for delete to authenticated using (public.is_admin());
create policy "admins: see yourself"    on public.admins for select to authenticated using (user_id = auth.uid());

grant select on public.docs to anon, authenticated;
grant insert, update, delete on public.docs to authenticated;
grant select on public.admins to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- Live updates for everyone watching.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- AFTER creating your login (Authentication → Users → Add user), make it the admin.
-- Replace the email, then run just this line:
--
-- insert into public.admins (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;
