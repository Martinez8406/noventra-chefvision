-- Ten plik jest nieaktualny.
-- Wcześniejsza wersja otwierała SELECT całej tabeli profiles dla anonimowych gości.
-- Aktualne menu publiczne jest w supabase/security_lockdown.sql (widok public_menu_profiles).
--
-- Jeśli widok już istnieje, skrypt tylko usuwa starą, zbyt szeroką politykę.
-- Jeśli widoku nie ma, nic nie zmienia — uruchom security_lockdown.sql.

do $$
begin
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'public_menu_profiles'
  ) then
    drop policy if exists "profiles_select_public_menu" on public.profiles;
  else
    raise notice 'Pomiń ten plik. Uruchom supabase/security_lockdown.sql.';
  end if;
end $$;
