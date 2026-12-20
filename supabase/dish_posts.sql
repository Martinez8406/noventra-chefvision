-- ChefVision: automatyczne posty na Facebook i Instagram (Premium, 30 / miesiąc).
-- Uruchom w Supabase → SQL Editor.
--
-- Tekst posta pisze AI w /api/dish-posts (service role), obraz składa przeglądarka klienta
-- (zdjęcie dania w szablonie). Ta tabela to tylko dziennik wygenerowanych tekstów:
-- z niej liczymy miesięczny limit. Obrazy nie są nigdzie zapisywane.

begin;

create table if not exists public.dish_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  dish_id uuid null references public.dishes (id) on delete set null,
  style text not null check (style in ('elegancki', 'luz', 'danie_dnia', 'promocja')),
  caption text not null,
  created_at timestamptz not null default now()
);

create index if not exists dish_posts_user_created_idx
  on public.dish_posts (user_id, created_at desc);

alter table public.dish_posts enable row level security;

-- Klient widzi swoje wpisy. Zapis tylko przez API (service role), bo tam jest limit.
drop policy if exists "dish_posts_select_own" on public.dish_posts;
create policy "dish_posts_select_own"
  on public.dish_posts
  for select
  to authenticated
  using (auth.uid() = user_id);

commit;
