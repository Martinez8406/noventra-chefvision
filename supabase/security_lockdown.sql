-- ChefVision: zamknięcie pól planu/tokenów/roli, publiczne menu bez danych wrażliwych,
-- limity zapytań w bazie i upload plików tylko do własnego folderu.
--
-- Uruchom RAZ w Supabase → SQL Editor, po pozostałych plikach z katalogu supabase/
-- (w szczególności menu_service.sql, stripe_subscription.sql, feedback_settings.sql,
-- waiter_call_settings.sql, hotel_hub.sql, restaurant_info.sql, demo_venues.sql).
--
-- Nie uruchamiaj tego na ślepo przed wgraniem wersji aplikacji z tego pull requestu
-- albo tuż po niej. Widok public_menu_profiles jest tym, z czego korzysta menu gościa.
-- Stara polityka „każdy może czytać cały profil” jest tu usuwana.

begin;

-- Kolumny, których widok i trigger potrzebują. Istniejące zostają bez zmian.
alter table public.profiles
  add column if not exists name text,
  add column if not exists restaurant_name text,
  add column if not exists logo_url text,
  add column if not exists cover_url text,
  add column if not exists primary_color text,
  add column if not exists secondary_color text,
  add column if not exists font_family text,
  add column if not exists google_place_id text,
  add column if not exists plan text default 'trial',
  add column if not exists subscription_status text,
  add column if not exists trial_tokens integer default 50,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists subscription_tokens integer default 0,
  add column if not exists extra_tokens integer default 0,
  add column if not exists ai_credits integer,
  add column if not exists platform_role text default 'user',
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text,
  add column if not exists stripe_subscription_status text,
  add column if not exists current_period_end timestamptz,
  add column if not exists payment_failed_at timestamptz,
  add column if not exists subscription_period_start bigint,
  add column if not exists tokens_reset_at timestamptz,
  add column if not exists lifetime_purchased_at timestamptz,
  add column if not exists lifetime_price_pln integer,
  add column if not exists hotel_hub_enabled boolean not null default false,
  add column if not exists restaurant_info_enabled boolean not null default false,
  add column if not exists restaurant_info jsonb not null default '{}'::jsonb,
  add column if not exists demo_venue boolean not null default false,
  add column if not exists demo_claimed_at timestamptz,
  add column if not exists menu_categories text[] not null default '{}',
  add column if not exists menu_category_translations jsonb not null default '{}'::jsonb,
  add column if not exists logo_object_position text default 'center',
  add column if not exists logo_scale numeric default 1,
  add column if not exists cover_object_position text default 'center',
  add column if not exists cover_scale numeric default 1,
  add column if not exists waiter_call_enabled boolean not null default false,
  add column if not exists discord_waiter_webhook_url text,
  add column if not exists feedback_enabled boolean not null default true,
  add column if not exists feedback_email text;

-- Publiczne flagi (bez ujawniania e-maila i webhooka). Tworzone tylko gdy ich nie ma.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'waiter_call_available'
  ) then
    alter table public.profiles
      add column waiter_call_available boolean
      generated always as (
        coalesce(waiter_call_enabled, false)
        and discord_waiter_webhook_url is not null
        and length(trim(discord_waiter_webhook_url)) > 0
      ) stored;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'feedback_available'
  ) then
    alter table public.profiles
      add column feedback_available boolean
      generated always as (
        coalesce(feedback_enabled, false)
        and feedback_email is not null
        and length(trim(feedback_email)) > 0
      ) stored;
  end if;
end $$;

-- 1) Plan, tokeny, rola i dane Stripe: zapis tylko z service role / SQL editora.
create or replace function public.is_profile_privileged_writer()
returns boolean
language sql
stable
set search_path = public
as $$
  select
    coalesce(auth.role(), '') = 'service_role'
    or current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin');
$$;

revoke all on function public.is_profile_privileged_writer() from public;
grant execute on function public.is_profile_privileged_writer() to anon, authenticated, service_role;

do $protect$
declare
  protected text[] := array[
    'plan',
    'subscription_status',
    'trial_tokens',
    'subscription_tokens',
    'extra_tokens',
    'ai_credits',
    'platform_role',
    'stripe_customer_id',
    'stripe_subscription_id',
    'stripe_subscription_status',
    'current_period_end',
    'payment_failed_at',
    'subscription_period_start',
    'tokens_reset_at',
    'trial_ends_at',
    'lifetime_purchased_at',
    'lifetime_price_pln'
  ];
  col text;
  update_sql text := '';
  insert_sql text := '';
  literal text;
  fn text;
begin
  foreach col in array protected loop
    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name = col
    ) then
      continue;
    end if;

    if col = 'trial_ends_at' then
      update_sql := update_sql || format(
        'if old.%1$I is null and new.%1$I is not null and new.%1$I <= now() + interval ''14 days'' + interval ''5 minutes'' then null; else new.%1$I := old.%1$I; end if;',
        col
      );
    else
      update_sql := update_sql || format('new.%1$I := old.%1$I;', col);
    end if;

    literal := case col
      when 'plan' then '''trial'''
      when 'subscription_status' then '''trial'''
      when 'platform_role' then '''user'''
      when 'trial_tokens' then '50'
      when 'ai_credits' then '50'
      when 'subscription_tokens' then '0'
      when 'extra_tokens' then '0'
      when 'trial_ends_at' then 'now() + interval ''14 days'''
      else 'null'
    end;
    insert_sql := insert_sql || format('new.%1$I := %2$s;', col, literal);
  end loop;

  fn := format($fn$
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $body$
begin
  if public.is_profile_privileged_writer() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    %s
  else
    %s
  end if;
  return new;
end;
$body$;
$fn$, insert_sql, update_sql);

  execute fn;
end
$protect$;

drop trigger if exists zz_protect_profile_privileged_columns on public.profiles;
create trigger zz_protect_profile_privileged_columns
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileged_columns();

-- 2) Menu gościa: tylko kolumny potrzebne do wyglądu i funkcji menu.
drop policy if exists "profiles_select_public_menu" on public.profiles;

create or replace view public.public_menu_profiles
with (security_barrier = true, security_invoker = false) as
select
  id,
  name,
  restaurant_name,
  logo_url,
  logo_object_position,
  logo_scale,
  cover_url,
  cover_object_position,
  cover_scale,
  primary_color,
  secondary_color,
  font_family,
  google_place_id,
  menu_categories,
  menu_category_translations,
  feedback_available,
  waiter_call_available,
  waiter_call_enabled,
  hotel_hub_enabled,
  restaurant_info_enabled,
  restaurant_info,
  plan,
  subscription_status,
  trial_ends_at,
  (
    lifetime_purchased_at is not null
    or stripe_subscription_id = 'lifetime'
    or coalesce(stripe_subscription_status, '') = 'lifetime'
  ) as is_lifetime,
  demo_venue,
  demo_claimed_at
from public.profiles;

comment on view public.public_menu_profiles is
  'Menu gościa: nazwa, logo, wygląd i treść menu. Bez e-maila, płatności, webhooka kelnera i kodów.';

revoke all on table public.public_menu_profiles from public;
grant select on table public.public_menu_profiles to anon, authenticated;

-- 3) Limity AI i e-mail trzymane w bazie (pamięć procesu na Vercel nic nie pamięta).
create table if not exists public.api_rate_limits (
  bucket text primary key,
  window_start timestamptz not null,
  hit_count integer not null check (hit_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.api_rate_limits enable row level security;
revoke all on table public.api_rate_limits from public, anon, authenticated;

create or replace function public.consume_rate_limit(
  p_bucket text,
  p_window_ms integer,
  p_max integer
) returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  now_ts timestamptz := clock_timestamp();
  new_count integer;
begin
  if p_bucket is null or length(p_bucket) < 16 or length(p_bucket) > 128 then
    return false;
  end if;
  if p_window_ms is null or p_window_ms < 1000 or p_window_ms > 86400000 then
    return false;
  end if;
  if p_max is null or p_max < 1 or p_max > 10000 then
    return false;
  end if;
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    return false;
  end if;

  if random() < 0.02 then
    delete from public.api_rate_limits
    where updated_at < now_ts - interval '2 days';
  end if;

  insert into public.api_rate_limits as rl (bucket, window_start, hit_count)
  values (p_bucket, now_ts, 1)
  on conflict (bucket) do update
    set
      window_start = case
        when rl.window_start + (p_window_ms * interval '1 millisecond') <= now_ts then now_ts
        else rl.window_start
      end,
      hit_count = case
        when rl.window_start + (p_window_ms * interval '1 millisecond') <= now_ts then 1
        else rl.hit_count + 1
      end,
      updated_at = now_ts
  returning hit_count into new_count;

  return new_count <= p_max;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- 4) Storage: zalogowany użytkownik pisze tylko we własnym folderze.
create or replace function public.storage_object_is_own(p_bucket text, p_name text)
returns boolean
language sql
stable
set search_path = public
as $$
  select
    auth.uid() is not null
    and p_name is not null
    and (
      (
        p_bucket in ('dish-images', 'food-images')
        and (storage.foldername(p_name))[1] = auth.uid()::text
      )
      or (
        p_bucket = 'restaurant-logos'
        and p_name ~ ('^logos/' || auth.uid()::text || '\.[A-Za-z0-9]+$')
      )
      or (
        p_bucket = 'restaurant-covers'
        and p_name ~ ('^' || auth.uid()::text || '/cover\.[A-Za-z0-9]+$')
      )
    );
$$;

revoke all on function public.storage_object_is_own(text, text) from public;
grant execute on function public.storage_object_is_own(text, text) to authenticated;

create or replace function public.storage_staff_may_write_object(p_bucket text, p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  folder text;
begin
  if to_regprocedure('public.is_platform_staff()') is null or not public.is_platform_staff() then
    return false;
  end if;
  if p_name is null or p_bucket is null then
    return false;
  end if;

  folder := (storage.foldername(p_name))[1];

  if p_bucket = 'restaurant-logos'
     and p_name ~ '^logos/[0-9a-fA-F-]{36}\.[A-Za-z0-9]+$'
     and exists (
       select 1 from public.profiles p
       where p.demo_venue = true
         and p_name like 'logos/' || p.id::text || '.%'
     ) then
    return true;
  end if;

  if p_bucket in ('dish-images', 'food-images', 'restaurant-covers') and folder is not null then
    if exists (
      select 1 from public.profiles p
      where p.demo_venue = true and p.id::text = folder
    ) then
      return true;
    end if;
    if to_regclass('public.menu_service_orders') is not null
       and exists (
         select 1 from public.menu_service_orders o
         where o.client_user_id::text = folder
           and o.status in ('paid', 'in_progress', 'done')
       ) then
      return true;
    end if;
  end if;

  return false;
end;
$$;

revoke all on function public.storage_staff_may_write_object(text, text) from public;
grant execute on function public.storage_staff_may_write_object(text, text) to authenticated;

-- Zdejmij szerokie polityki zapisu (USING/CHECK = true albo brak auth.uid / staff).
do $$
declare
  pol record;
begin
  for pol in
    select policyname, coalesce(qual, '') as qual, coalesce(with_check, '') as chk
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  loop
    if pol.qual !~* 'auth\.uid|is_platform_staff|demo_venue|storage_object_is_own|storage_staff_may_write_object'
       and pol.chk !~* 'auth\.uid|is_platform_staff|demo_venue|storage_object_is_own|storage_staff_may_write_object'
    then
      execute format('drop policy if exists %I on storage.objects', pol.policyname);
    end if;
  end loop;
end $$;

drop policy if exists "own_folder_insert_media" on storage.objects;
create policy "own_folder_insert_media"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id in ('dish-images', 'food-images', 'restaurant-logos', 'restaurant-covers')
    and public.storage_object_is_own(bucket_id, name)
  );

drop policy if exists "own_folder_update_media" on storage.objects;
create policy "own_folder_update_media"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id in ('dish-images', 'food-images', 'restaurant-logos', 'restaurant-covers')
    and public.storage_object_is_own(bucket_id, name)
  )
  with check (
    bucket_id in ('dish-images', 'food-images', 'restaurant-logos', 'restaurant-covers')
    and public.storage_object_is_own(bucket_id, name)
  );

drop policy if exists "own_folder_delete_media" on storage.objects;
create policy "own_folder_delete_media"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id in ('dish-images', 'food-images', 'restaurant-logos', 'restaurant-covers')
    and public.storage_object_is_own(bucket_id, name)
  );

drop policy if exists "staff_client_folder_insert_media" on storage.objects;
create policy "staff_client_folder_insert_media"
  on storage.objects
  for insert
  to authenticated
  with check (public.storage_staff_may_write_object(bucket_id, name));

drop policy if exists "staff_client_folder_update_media" on storage.objects;
create policy "staff_client_folder_update_media"
  on storage.objects
  for update
  to authenticated
  using (public.storage_staff_may_write_object(bucket_id, name))
  with check (public.storage_staff_may_write_object(bucket_id, name));

drop policy if exists "staff_client_folder_delete_media" on storage.objects;
create policy "staff_client_folder_delete_media"
  on storage.objects
  for delete
  to authenticated
  using (public.storage_staff_may_write_object(bucket_id, name));

drop policy if exists "public_read_menu_media" on storage.objects;
create policy "public_read_menu_media"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id in ('dish-images', 'food-images', 'restaurant-logos', 'restaurant-covers')
  );

commit;
