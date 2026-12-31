-- Szkolenie zespołu: prywatne notatki do dań + tajny link „Podgląd dla zespołu”.
-- Uruchom w Supabase → SQL Editor (po profiles, dishes i menu_service.sql).
-- Skrypt jest idempotentny. Nie dodawaj tych tabel do publicznych odczytów menu.
--
-- 1. Notatki szkoleniowe są w osobnej tabeli. Gość menu (anon) nie ma do niej SELECT.
-- 2. Link zespołu działa tylko przez funkcję get_team_preview(token).
--    Wyłączenie albo regeneracja unieważnia stary adres.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Notatki szkoleniowe (nigdy w publicznym menu)
-- ---------------------------------------------------------------------------

create table if not exists public.dish_training_notes (
  dish_id uuid primary key references public.dishes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  notes text not null default '',
  updated_at timestamptz not null default now(),
  constraint dish_training_notes_notes_len check (char_length(notes) <= 4000)
);

create index if not exists dish_training_notes_user_id_idx
  on public.dish_training_notes (user_id);

create or replace function public.set_dish_training_notes_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists dish_training_notes_updated_at on public.dish_training_notes;
create trigger dish_training_notes_updated_at
  before update on public.dish_training_notes
  for each row
  execute function public.set_dish_training_notes_updated_at();

alter table public.dish_training_notes enable row level security;

revoke all on table public.dish_training_notes from public, anon, authenticated;
grant select, insert, update, delete on table public.dish_training_notes to authenticated;

drop policy if exists "dish_training_notes_select_own" on public.dish_training_notes;
create policy "dish_training_notes_select_own"
  on public.dish_training_notes
  for select
  to authenticated
  using (auth.uid() = user_id or public.is_platform_staff());

drop policy if exists "dish_training_notes_insert_own" on public.dish_training_notes;
create policy "dish_training_notes_insert_own"
  on public.dish_training_notes
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.dishes d
      where d.id = dish_id
        and d."userId"::text = user_id::text
    )
    and (auth.uid() = user_id or public.is_platform_staff())
  );

drop policy if exists "dish_training_notes_update_own" on public.dish_training_notes;
create policy "dish_training_notes_update_own"
  on public.dish_training_notes
  for update
  to authenticated
  using (auth.uid() = user_id or public.is_platform_staff())
  with check (
    exists (
      select 1 from public.dishes d
      where d.id = dish_id
        and d."userId"::text = user_id::text
    )
    and (auth.uid() = user_id or public.is_platform_staff())
  );

drop policy if exists "dish_training_notes_delete_own" on public.dish_training_notes;
create policy "dish_training_notes_delete_own"
  on public.dish_training_notes
  for delete
  to authenticated
  using (auth.uid() = user_id or public.is_platform_staff());

-- ---------------------------------------------------------------------------
-- Tajny link podglądu dla zespołu
-- ---------------------------------------------------------------------------

create table if not exists public.team_preview_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null unique,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint team_preview_access_token_format check (token ~ '^[0-9a-f]{64}$')
);

create or replace function public.set_team_preview_access_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists team_preview_access_updated_at on public.team_preview_access;
create trigger team_preview_access_updated_at
  before update on public.team_preview_access
  for each row
  execute function public.set_team_preview_access_updated_at();

alter table public.team_preview_access enable row level security;

revoke all on table public.team_preview_access from public, anon, authenticated;
grant select, insert, update, delete on table public.team_preview_access to authenticated;

drop policy if exists "team_preview_access_select_own" on public.team_preview_access;
create policy "team_preview_access_select_own"
  on public.team_preview_access
  for select
  to authenticated
  using (auth.uid() = user_id or public.is_platform_staff());

drop policy if exists "team_preview_access_insert_own" on public.team_preview_access;
create policy "team_preview_access_insert_own"
  on public.team_preview_access
  for insert
  to authenticated
  with check (auth.uid() = user_id or public.is_platform_staff());

drop policy if exists "team_preview_access_update_own" on public.team_preview_access;
create policy "team_preview_access_update_own"
  on public.team_preview_access
  for update
  to authenticated
  using (auth.uid() = user_id or public.is_platform_staff())
  with check (auth.uid() = user_id or public.is_platform_staff());

drop policy if exists "team_preview_access_delete_own" on public.team_preview_access;
create policy "team_preview_access_delete_own"
  on public.team_preview_access
  for delete
  to authenticated
  using (auth.uid() = user_id or public.is_platform_staff());

-- ---------------------------------------------------------------------------
-- Publiczny odczyt wyłącznie po poprawnym, włączonym tokenie
-- ---------------------------------------------------------------------------

create or replace function public.get_team_preview(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text := lower(trim(coalesce(p_token, '')));
  v_user_id uuid;
  v_profile_row jsonb;
  v_profile jsonb;
  v_dishes jsonb;
begin
  if v_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select a.user_id
    into v_user_id
  from public.team_preview_access a
  where a.token = v_token
    and a.enabled = true;

  if v_user_id is null then
    return null;
  end if;

  -- to_jsonb: profiles nie ma kolumny name; brakująca kolumna nie może wywalić podglądu.
  select to_jsonb(p)
    into v_profile_row
  from public.profiles p
  where p.id = v_user_id;

  if v_profile_row is null then
    return null;
  end if;

  v_profile := jsonb_build_object(
    'restaurant_name', coalesce(nullif(trim(v_profile_row ->> 'restaurant_name'), ''), 'Restauracja'),
    'logo_url', v_profile_row ->> 'logo_url',
    'cover_url', v_profile_row ->> 'cover_url',
    'primary_color', v_profile_row ->> 'primary_color',
    'secondary_color', v_profile_row ->> 'secondary_color',
    'font_family', v_profile_row ->> 'font_family',
    'menu_categories', coalesce(v_profile_row -> 'menu_categories', '[]'::jsonb)
  );

  -- to_jsonb: działa też gdy nowsza kolumna dania jeszcze nie istnieje.
  select coalesce(jsonb_agg(item order by item ->> 'category', item ->> 'name'), '[]'::jsonb)
    into v_dishes
  from (
    select jsonb_build_object(
      'id', dish_row ->> 'id',
      'name', dish_row ->> 'name',
      'description', dish_row ->> 'description',
      'imageUrl', coalesce(dish_row ->> 'imageUrl', dish_row ->> 'image_url'),
      'allergens', coalesce(dish_row -> 'allergens', '[]'::jsonb),
      'ingredients', coalesce(dish_row -> 'ingredients', '[]'::jsonb),
      'dietary_tags', coalesce(dish_row -> 'dietary_tags', dish_row -> 'dietaryTags', '[]'::jsonb),
      'spice_level', coalesce(dish_row ->> 'spice_level', dish_row ->> 'spiceLevel'),
      'menu_price', coalesce(dish_row ->> 'menu_price', dish_row ->> 'menuPrice'),
      'menu_price_currency', coalesce(dish_row ->> 'menu_price_currency', dish_row ->> 'menuPriceCurrency'),
      'category', dish_row ->> 'category',
      'image_object_position', coalesce(dish_row ->> 'image_object_position', dish_row ->> 'imageObjectPosition'),
      'image_scale', coalesce(dish_row -> 'image_scale', dish_row -> 'imageScale'),
      'technique', dish_row ->> 'technique',
      'training_notes', coalesce(note_row ->> 'notes', ''),
      'staff_translations', coalesce(note_row -> 'translations', '{}'::jsonb),
      'isOnline', coalesce((dish_row ->> 'isOnline')::boolean, (dish_row ->> 'is_online')::boolean, false),
      'visible_in_hotel_hub', coalesce((dish_row ->> 'visible_in_hotel_hub')::boolean, false)
    ) as item
    from public.dishes d
    cross join lateral (select to_jsonb(d) as dish_row) src
    left join public.dish_training_notes n
      on n.dish_id = d.id
     and n.user_id = v_user_id
    left join lateral (select to_jsonb(n) as note_row) notes on true
    where coalesce(dish_row ->> 'userId', dish_row ->> 'user_id') = v_user_id::text
    order by dish_row ->> 'category' nulls last, dish_row ->> 'name'
    limit 400
  ) listed;

  return jsonb_build_object(
    'profile', v_profile,
    'dishes', v_dishes
  );
end;
$$;

revoke all on function public.get_team_preview(text) from public;
grant execute on function public.get_team_preview(text) to anon, authenticated;

comment on table public.dish_training_notes is
  'Prywatne notatki szkoleniowe do dań. Niedostępne dla gościa menu.';
comment on table public.team_preview_access is
  'Tajny link Podgląd dla zespołu. Token nie jest publiczny — odczyt tylko przez get_team_preview.';
comment on function public.get_team_preview(text) is
  'Zwraca wszystkie dania lokalu oraz notatki szkoleniowe tylko dla włączonego, aktualnego tokenu.';

commit;

notify pgrst, 'reload schema';
