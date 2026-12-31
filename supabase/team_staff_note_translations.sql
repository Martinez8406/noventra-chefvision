-- Tłumaczenia notatek zespołu (technika wykonania + notatki szkoleniowe) na UK i EN.
-- Uruchom w Supabase → SQL Editor PO supabase/team_training.sql.
-- Skrypt jest addytywny i idempotentny. Nie dodawaj tych kolumn do publicznych odczytów menu.
--
-- Tłumaczenia są w dish_training_notes.translations — ta tabela nie jest dostępna dla gościa.
-- get_team_preview oddaje je tylko przy włączonym, aktualnym tokenie zespołu.

begin;

alter table public.dish_training_notes
  add column if not exists translations jsonb not null default '{}'::jsonb;

alter table public.dish_training_notes
  add column if not exists source_hash text;

comment on column public.dish_training_notes.translations is
  'Prywatne tłumaczenia notatek zespołu: { uk: { technique, training_notes }, en: { ... } }.';
comment on column public.dish_training_notes.source_hash is
  'Skrót polskiego źródła (technika + notatki). Zmiana źródła wymusza ponowne tłumaczenie.';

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

revoke all on table public.dish_training_notes from public, anon;
grant select, insert, update, delete on table public.dish_training_notes to authenticated;

comment on function public.get_team_preview(text) is
  'Zwraca wszystkie dania lokalu oraz prywatne notatki zespołu (także UK/EN) tylko dla włączonego tokenu.';

commit;

notify pgrst, 'reload schema';
