-- Menu demo: lokal bez konta klienta, publiczny link /menu/{id}, przejęcie e-mailem.
-- Uruchom w Supabase → SQL Editor.
-- Nie zmienia cen ani kuponów. Po przejęciu klient płaci istniejącym checkoutem Stripe.

begin;

alter table public.profiles
  add column if not exists demo_venue boolean not null default false;

alter table public.profiles
  add column if not exists demo_claimed_at timestamptz null;

create index if not exists profiles_demo_venue_idx
  on public.profiles (demo_venue)
  where demo_venue = true;

comment on column public.profiles.demo_venue is
  'Menu przygotowane przez ChefVision zanim lokal kupi konto. Publiczny link działa bez logowania.';

comment on column public.profiles.demo_claimed_at is
  'Moment, w którym właściciel lokalu przypisał własny e-mail. Puste = przycisk Aktywuj jest widoczny.';

-- Staff buduje kartę na koncie demo (osobno od zleceń menu).
drop policy if exists "dishes_staff_select_demo_venue" on public.dishes;
create policy "dishes_staff_select_demo_venue"
  on public.dishes
  for select
  to authenticated
  using (
    public.is_platform_staff()
    and exists (
      select 1 from public.profiles p
      where p.id::text = dishes."userId"::text
        and p.demo_venue = true
    )
  );

drop policy if exists "dishes_staff_insert_demo_venue" on public.dishes;
create policy "dishes_staff_insert_demo_venue"
  on public.dishes
  for insert
  to authenticated
  with check (
    public.is_platform_staff()
    and exists (
      select 1 from public.profiles p
      where p.id::text = dishes."userId"::text
        and p.demo_venue = true
    )
  );

drop policy if exists "dishes_staff_update_demo_venue" on public.dishes;
create policy "dishes_staff_update_demo_venue"
  on public.dishes
  for update
  to authenticated
  using (
    public.is_platform_staff()
    and exists (
      select 1 from public.profiles p
      where p.id::text = dishes."userId"::text
        and p.demo_venue = true
    )
  )
  with check (
    public.is_platform_staff()
    and exists (
      select 1 from public.profiles p
      where p.id::text = dishes."userId"::text
        and p.demo_venue = true
    )
  );

drop policy if exists "dishes_staff_delete_demo_venue" on public.dishes;
create policy "dishes_staff_delete_demo_venue"
  on public.dishes
  for delete
  to authenticated
  using (
    public.is_platform_staff()
    and exists (
      select 1 from public.profiles p
      where p.id::text = dishes."userId"::text
        and p.demo_venue = true
    )
  );

commit;
