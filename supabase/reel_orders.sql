-- ChefVision: zlecenia rolek na social media (Premium, 4 rolki / miesiąc).
-- Uruchom w Supabase → SQL Editor (po menu_service.sql, bo używa is_platform_staff()).
--
-- Przepływ:
--   1. Klient Premium klika „Stwórz rolkę” przy daniu → API (/api/reel-orders, service role)
--      sprawdza plan i limit, zapisuje zlecenie ze „zdjęciem stanu” dania i wysyła Discord.
--   2. Admin/staff renderuje rolkę u siebie, w zakładce „Zlecenia” wgrywa MP4 + opis posta.
--   3. Klient widzi status „Gotowa” i pobiera plik.
--
-- Pliki: bucket `reels` (publiczny odczyt), ścieżka {client_user_id}/{order_id}.mp4.
-- Ścieżki zawierają losowe UUID, a rolki i tak trafiają do publicznych mediów klienta.

begin;

create table if not exists public.reel_orders (
  id uuid primary key default gen_random_uuid(),
  client_user_id uuid not null references auth.users (id) on delete cascade,
  -- Danie może zostać później usunięte — wtedy zostaje „zdjęcie stanu” poniżej.
  dish_id uuid null references public.dishes (id) on delete set null,
  dish_name text not null,
  dish_image_url text null,
  dish_description text null,
  dish_ingredients text[] not null default '{}',
  dish_price text null,
  -- Od klienta: co podkreślić w rolce (max 200 znaków) i klimat (muzyka + tempo lektora).
  client_note text null check (char_length(client_note) <= 200),
  mood text null check (mood in ('spokojna', 'energiczna')),
  -- Obiecany termin: 2 dni robocze od zamówienia (liczy API).
  due_at timestamptz null,
  status text not null default 'requested'
    check (status in ('requested', 'in_progress', 'done', 'cancelled')),
  video_path text null,
  caption text null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Gdyby tabela powstała z wcześniejszej wersji tego pliku — dołóż nowe kolumny.
alter table public.reel_orders
  add column if not exists client_note text null check (char_length(client_note) <= 200);
alter table public.reel_orders
  add column if not exists mood text null check (mood in ('spokojna', 'energiczna'));
alter table public.reel_orders
  add column if not exists due_at timestamptz null;

create index if not exists reel_orders_client_created_idx
  on public.reel_orders (client_user_id, created_at desc);

create index if not exists reel_orders_status_idx
  on public.reel_orders (status);

-- To samo danie nie może mieć dwóch otwartych zleceń naraz (chroni przed podwójnym kliknięciem).
create unique index if not exists reel_orders_one_open_per_dish_idx
  on public.reel_orders (client_user_id, dish_id)
  where status in ('requested', 'in_progress');

create or replace function public.set_reel_orders_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists reel_orders_updated_at on public.reel_orders;
create trigger reel_orders_updated_at
  before update on public.reel_orders
  for each row
  execute function public.set_reel_orders_updated_at();

alter table public.reel_orders enable row level security;

-- Klient widzi własne zlecenia, staff wszystkie.
drop policy if exists "reel_orders_select_own" on public.reel_orders;
create policy "reel_orders_select_own"
  on public.reel_orders
  for select
  to authenticated
  using (auth.uid() = client_user_id or public.is_platform_staff());

-- Status, plik i opis zmienia tylko staff.
drop policy if exists "reel_orders_update_staff" on public.reel_orders;
create policy "reel_orders_update_staff"
  on public.reel_orders
  for update
  to authenticated
  using (public.is_platform_staff())
  with check (public.is_platform_staff());

-- Brak polityki INSERT dla klientów: zlecenia zapisuje tylko API (service role),
-- bo tam jest sprawdzany plan Premium i limit miesięczny.

-- Bucket na gotowe rolki (limit rozmiaru = globalny limit projektu).
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('reels', 'reels', true, array['video/mp4'])
on conflict (id) do nothing;

drop policy if exists "staff_reels_insert" on storage.objects;
create policy "staff_reels_insert"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'reels' and public.is_platform_staff());

-- Podmiana pliku (upsert przy poprawce rolki) wymaga też SELECT.
drop policy if exists "staff_reels_select" on storage.objects;
create policy "staff_reels_select"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'reels' and public.is_platform_staff());

drop policy if exists "staff_reels_update" on storage.objects;
create policy "staff_reels_update"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'reels' and public.is_platform_staff())
  with check (bucket_id = 'reels' and public.is_platform_staff());

drop policy if exists "staff_reels_delete" on storage.objects;
create policy "staff_reels_delete"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'reels' and public.is_platform_staff());

commit;
