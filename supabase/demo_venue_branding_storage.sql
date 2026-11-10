-- Logo i cover menu demo, gdy staff/admin jest w trybie „Edytujesz menu klienta”.
-- Uruchom w Supabase → SQL Editor (po menu_service.sql i demo_venues.sql).
--
-- Aplikacja zapisuje:
--   bucket restaurant-logos  → logos/{id-lokalu-demo}.{ext}
--   bucket restaurant-covers → {id-lokalu-demo}/cover.{ext}
--   kolumny profiles.logo_url / cover_url (+ kadrowanie) na WIERSZU lokalu demo
--
-- Ten skrypt NIE zmienia cennika, planów ani Stripe.
-- Nie rusza polityk właściciela (upload na własne konto zostaje jak był).
-- Dokłada tylko uprawnienie: admin/staff może wgrać logo i cover do folderu
-- lokalu, który ma profiles.demo_venue = true, i zaktualizować branding tego wiersza.
--
-- Po uruchomieniu nie trzeba przeładowywać schemy, chyba że SQL Editor zgłosi błąd
-- „function does not exist” — wtedy najpierw uruchom supabase/menu_service.sql.

begin;

create or replace function public.demo_venue_owns_branding_object(p_bucket_id text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.demo_venue = true
      and (
        (
          p_bucket_id = 'restaurant-logos'
          and left(p_name, char_length('logos/' || p.id::text || '.')) = 'logos/' || p.id::text || '.'
          and strpos(substr(p_name, 7), '/') = 0
        )
        or (
          p_bucket_id = 'restaurant-covers'
          and left(p_name, char_length(p.id::text || '/cover.')) = p.id::text || '/cover.'
          and split_part(p_name, '/', 1) = p.id::text
          and split_part(p_name, '/', 3) = ''
        )
      )
  );
$$;

revoke all on function public.demo_venue_owns_branding_object(text, text) from public;
grant execute on function public.demo_venue_owns_branding_object(text, text) to authenticated;

-- Staff aktualizuje wyłącznie wiersze demo (logo, cover, kadrowanie idą zwykłym UPDATE).
-- with check zostawia demo_venue = true, więc tym update'em nie da się zdjąć flagi demo.
drop policy if exists "profiles_staff_update_demo_venue_branding" on public.profiles;
create policy "profiles_staff_update_demo_venue_branding"
  on public.profiles
  for update
  to authenticated
  using (public.is_platform_staff() and demo_venue = true)
  with check (public.is_platform_staff() and demo_venue = true);

drop policy if exists "staff_demo_branding_insert" on storage.objects;
create policy "staff_demo_branding_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    public.is_platform_staff()
    and public.demo_venue_owns_branding_object(bucket_id, name)
  );

drop policy if exists "staff_demo_branding_update" on storage.objects;
create policy "staff_demo_branding_update"
  on storage.objects
  for update
  to authenticated
  using (
    public.is_platform_staff()
    and public.demo_venue_owns_branding_object(bucket_id, name)
  )
  with check (
    public.is_platform_staff()
    and public.demo_venue_owns_branding_object(bucket_id, name)
  );

drop policy if exists "staff_demo_branding_select" on storage.objects;
create policy "staff_demo_branding_select"
  on storage.objects
  for select
  to authenticated
  using (
    public.is_platform_staff()
    and public.demo_venue_owns_branding_object(bucket_id, name)
  );

drop policy if exists "staff_demo_branding_delete" on storage.objects;
create policy "staff_demo_branding_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    public.is_platform_staff()
    and public.demo_venue_owns_branding_object(bucket_id, name)
  );

commit;
