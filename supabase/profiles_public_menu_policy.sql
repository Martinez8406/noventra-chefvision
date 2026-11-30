-- Ten plik wcześniej otwierał SELECT wszystkich kolumn profiles dla gościa menu.
-- Tego nie wolno przywracać: e-mail, Stripe, webhook kelnera i PIN były wtedy publiczne.
--
-- Aktualna ścieżka: widok public.menu_profiles w supabase/security_hardening.sql.
-- Uruchomienie tego pliku nic nie zmienia.

select 1;
