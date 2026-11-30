-- ChefVision: zamknięcie luk z audytu.
-- Uruchom w Supabase → SQL Editor (albo jako migrację). Skrypt jest idempotentny.
--
-- 1. Właściciel nie może sam zmienić planu, tokenów, roli, Stripe ani PIN-u kelnera.
-- 2. Gość menu czyta widok menu_profiles (nazwa, logo, wygląd, publiczne flagi) — nie e-mail, płatności, webhook ani PIN.
-- 3. Licznik zapytań AI jest w bazie (wspólny dla wszystkich instancji serwera).
-- 4. Kasowanie zdjęć w Storage tylko z własnego folderu albo przez admin/staff.

-- ---------------------------------------------------------------------------
-- Plan, tokeny, rola
-- ---------------------------------------------------------------------------

create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  privileged boolean;
begin
  privileged := jwt_role = 'service_role'
    or current_user in ('postgres', 'supabase_admin');

  if privileged then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.plan := 'trial';
    new.subscription_status := 'trial';
    new.platform_role := 'user';
    new.ai_credits := 50;
    new.trial_tokens := 50;
    new.subscription_tokens := 0;
    new.extra_tokens := 0;
    new.trial_ends_at := now() + interval '14 days';
    new.tokens_reset_at := null;
    new.subscription_period_start := null;
    new.stripe_customer_id := null;
    new.stripe_subscription_id := null;
    new.stripe_subscription_status := null;
    new.current_period_end := null;
    new.payment_failed_at := null;
    new.lifetime_purchased_at := null;
    new.lifetime_price_pln := null;
    new.waiter_pin_hash := null;
    new.waiter_pin_updated_at := null;
    new.discord_registration_notified_at := null;
    new.guest_promo := '{}'::jsonb;
    new.demo_venue := false;
    new.demo_claimed_at := null;
    new.qr_scans := 0;
    return new;
  end if;

  new.plan := old.plan;
  new.subscription_status := old.subscription_status;
  new.platform_role := old.platform_role;
  new.ai_credits := old.ai_credits;
  new.trial_tokens := old.trial_tokens;
  new.subscription_tokens := old.subscription_tokens;
  new.extra_tokens := old.extra_tokens;
  new.tokens_reset_at := old.tokens_reset_at;
  new.subscription_period_start := old.subscription_period_start;
  new.stripe_customer_id := old.stripe_customer_id;
  new.stripe_subscription_id := old.stripe_subscription_id;
  new.stripe_subscription_status := old.stripe_subscription_status;
  new.current_period_end := old.current_period_end;
  new.payment_failed_at := old.payment_failed_at;
  new.lifetime_purchased_at := old.lifetime_purchased_at;
  new.lifetime_price_pln := old.lifetime_price_pln;
  new.waiter_pin_hash := old.waiter_pin_hash;
  new.waiter_pin_updated_at := old.waiter_pin_updated_at;
  new.discord_registration_notified_at := old.discord_registration_notified_at;
  new.guest_promo := old.guest_promo;
  new.demo_venue := old.demo_venue;
  new.demo_claimed_at := old.demo_claimed_at;
  new.qr_scans := old.qr_scans;

  -- Puste trial_ends_at może uzupełnić wyłącznie domyślne 14 dni, nie data z klienta.
  if old.trial_ends_at is not null then
    new.trial_ends_at := old.trial_ends_at;
  elsif new.trial_ends_at is null or new.trial_ends_at > now() + interval '15 days' then
    new.trial_ends_at := now() + interval '14 days';
  end if;

  return new;
end;
$$;

drop trigger if exists zzz_profiles_protect_privileged_columns on public.profiles;
create trigger zzz_profiles_protect_privileged_columns
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileged_columns();

-- Odebranie uprawnienia do całej tabeli. Samo REVOKE kolumny nie działa,
-- dopóki rola ma UPDATE/SELECT na tabeli.
revoke select, insert, update, delete on table public.profiles from anon;
revoke insert, update on table public.profiles from authenticated;

do $$
declare
  col text;
  locked text[] := array[
    'plan', 'subscription_status', 'platform_role',
    'ai_credits', 'trial_tokens', 'subscription_tokens', 'extra_tokens',
    'trial_ends_at', 'tokens_reset_at', 'subscription_period_start',
    'stripe_customer_id', 'stripe_subscription_id', 'stripe_subscription_status',
    'current_period_end', 'payment_failed_at',
    'lifetime_purchased_at', 'lifetime_price_pln',
    'waiter_pin_hash', 'waiter_pin_updated_at',
    'discord_registration_notified_at', 'guest_promo',
    'demo_venue', 'demo_claimed_at', 'qr_scans'
  ];
begin
  for col in
    select c.column_name
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'profiles'
      and c.is_generated = 'NEVER'
      and not (c.column_name = any (locked))
  loop
    execute format('grant insert (%I), update (%I) on table public.profiles to authenticated', col, col);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Publiczne menu: tylko kolumny dla gościa
-- ---------------------------------------------------------------------------

drop view if exists public.menu_profiles;
create view public.menu_profiles
with (security_invoker = false, security_barrier = true) as
select
  id,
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
  lifetime_purchased_at,
  demo_venue,
  demo_claimed_at
from public.profiles;

comment on view public.menu_profiles is
  'Dane restauracji widoczne w menu gościa. Bez e-maila, Stripe, webhooka kelnera i PIN-u.';

revoke all on public.menu_profiles from public, anon, authenticated;
grant select on public.menu_profiles to anon, authenticated;

drop policy if exists "profiles_select_public_menu" on public.profiles;

-- ---------------------------------------------------------------------------
-- Licznik zapytań AI (wspólny, nie w pamięci jednej instancji)
-- ---------------------------------------------------------------------------

create table if not exists public.api_rate_limits (
  bucket_key text primary key,
  window_start timestamptz not null,
  hit_count integer not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_public_cache (
  cache_key text primary key,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.api_rate_limits enable row level security;
alter table public.ai_public_cache enable row level security;

revoke all on public.api_rate_limits from public, anon, authenticated;
revoke all on public.ai_public_cache from public, anon, authenticated;
grant select, insert, update, delete on public.api_rate_limits to service_role;
grant select, insert, update, delete on public.ai_public_cache to service_role;

create or replace function public.consume_api_rate_limit(
  p_key text,
  p_window_ms integer,
  p_max integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_start timestamptz;
  v_count integer;
begin
  if jwt_role is distinct from 'service_role' then
    return false;
  end if;
  if p_key is null or char_length(p_key) < 3 or char_length(p_key) > 200 then
    return false;
  end if;
  if p_window_ms is null or p_window_ms < 1000 or p_window_ms > 172800000 then
    return false;
  end if;
  if p_max is null or p_max < 1 or p_max > 1000000 then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_key, 0));

  select window_start, hit_count
    into v_start, v_count
  from public.api_rate_limits
  where bucket_key = p_key
  for update;

  if not found or v_start <= now() - (p_window_ms * interval '1 millisecond') then
    insert into public.api_rate_limits as t (bucket_key, window_start, hit_count)
    values (p_key, clock_timestamp(), 1)
    on conflict (bucket_key) do update
      set window_start = excluded.window_start,
          hit_count = 1,
          updated_at = clock_timestamp();
    return true;
  end if;

  if v_count >= p_max then
    return false;
  end if;

  update public.api_rate_limits
     set hit_count = hit_count + 1,
         updated_at = clock_timestamp()
   where bucket_key = p_key;
  return true;
end;
$$;

revoke all on function public.consume_api_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_api_rate_limit(text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Storage: własne zdjęcia, nie cały magazyn
-- ---------------------------------------------------------------------------

create or replace function public.caller_owns_storage_object(p_bucket_id text, p_name text)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select case
    when auth.uid() is null then false
    when p_bucket_id in ('food-images', 'restaurant-covers', 'restaurant-backgrounds', 'backgrounds') then
      coalesce((storage.foldername(p_name))[1], '') = auth.uid()::text
    when p_bucket_id = 'restaurant-logos' then
      split_part(coalesce(p_name, ''), '/', 1) = 'logos'
      and split_part(coalesce(p_name, ''), '/', 2) like (auth.uid()::text || '.%')
      and split_part(coalesce(p_name, ''), '/', 3) = ''
    else false
  end;
$$;

revoke all on function public.caller_owns_storage_object(text, text) from public;
grant execute on function public.caller_owns_storage_object(text, text) to authenticated;

drop policy if exists "Allow authenticated upload 9jtozr_0" on storage.objects;
drop policy if exists "food_images_insert_own" on storage.objects;
drop policy if exists "food_images_update_own" on storage.objects;
drop policy if exists "food_images_delete_own" on storage.objects;
drop policy if exists "Authenticated delete covers" on storage.objects;
drop policy if exists "Authenticated insert covers" on storage.objects;
drop policy if exists "Authenticated update covers" on storage.objects;
drop policy if exists "restaurant_covers_insert_own" on storage.objects;
drop policy if exists "restaurant_covers_update_own" on storage.objects;
drop policy if exists "restaurant_covers_delete_own" on storage.objects;
drop policy if exists "Authenticated delete restaurant-logos" on storage.objects;
drop policy if exists "Authenticated update restaurant-logos" on storage.objects;
drop policy if exists "Authenticated upload restaurant-logos" on storage.objects;
drop policy if exists "restaurant_logos_insert_own" on storage.objects;
drop policy if exists "restaurant_logos_update_own" on storage.objects;
drop policy if exists "restaurant_logos_delete_own" on storage.objects;
drop policy if exists "Allow upload own backgrounds 1mv4bjp_0" on storage.objects;
drop policy if exists "Allow view own backgrounds 1mv4bjp_0" on storage.objects;
drop policy if exists "restaurant_backgrounds_insert_own" on storage.objects;
drop policy if exists "restaurant_backgrounds_select_own" on storage.objects;
drop policy if exists "restaurant_backgrounds_update_own" on storage.objects;
drop policy if exists "restaurant_backgrounds_delete_own" on storage.objects;

create policy "food_images_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'food-images'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "food_images_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'food-images'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  )
  with check (
    bucket_id = 'food-images'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "food_images_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'food-images'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_covers_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'restaurant-covers'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_covers_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'restaurant-covers'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  )
  with check (
    bucket_id = 'restaurant-covers'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_covers_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'restaurant-covers'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_logos_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'restaurant-logos'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_logos_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'restaurant-logos'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  )
  with check (
    bucket_id = 'restaurant-logos'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_logos_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'restaurant-logos'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_backgrounds_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'restaurant-backgrounds'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_backgrounds_select_own"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'restaurant-backgrounds'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_backgrounds_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'restaurant-backgrounds'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  )
  with check (
    bucket_id = 'restaurant-backgrounds'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

create policy "restaurant_backgrounds_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'restaurant-backgrounds'
    and (
      public.caller_owns_storage_object(bucket_id, name)
      or public.is_platform_staff()
    )
  );

notify pgrst, 'reload schema';
