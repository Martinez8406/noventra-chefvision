/**
 * Odczyt publicznego menu kluczem anon (RLS), tą samą ścieżką co przeglądarka gościa.
 * Nie używa service role.
 */

import { createClient } from '@supabase/supabase-js';
import { canUseHotelHub } from '../utils/tokens.js';
import { isUuid } from './publicMenuRender.js';
import { getSupabaseServerCredentials } from './supabaseServerEnv.js';

export const PUBLIC_MENU_PROFILE_COLUMNS = [
  'id',
  'restaurant_name',
  'logo_url',
  'cover_url',
  'menu_categories',
  'hotel_hub_enabled',
  'restaurant_info_enabled',
  'restaurant_info',
  'plan',
  'subscription_status',
  'trial_ends_at',
  'lifetime_purchased_at',
].join(', ');

const DISH_COLUMNS = [
  'id',
  'name',
  'description',
  'allergens',
  'dietary_tags',
  'ingredients',
  'menu_price',
  'menu_price_currency',
  'category',
  'translations',
  'isOnline',
  'visible_in_hotel_hub',
  'imageUrl',
  'createdAt',
].join(', ');

export function safeError(error) {
  return String(error?.message || error || 'error').replace(/eyJ[a-zA-Z0-9._-]+/g, '[redacted]');
}

function missingRelation(message) {
  return /schema cache|does not exist|could not find|menu_profiles/i.test(String(message || ''));
}

function jwtRole(key) {
  try {
    const part = String(key || '').split('.')[1];
    if (!part) return '';
    const json = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return typeof json.role === 'string' ? json.role : '';
  } catch {
    return '';
  }
}

export function createAnonSupabase() {
  const { url, key } = getSupabaseServerCredentials();
  if (!url || !key || !url.startsWith('https://') || url.includes('placeholder')) return null;
  const role = jwtRole(key);
  if (role && role !== 'anon') {
    console.error('[public-menu] klucz Supabase nie jest kluczem anon — odczyt pominięty');
    return null;
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function fetchProfile(client, userId) {
  const fromView = await client
    .from('menu_profiles')
    .select(PUBLIC_MENU_PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle();
  if (!fromView.error) return { row: fromView.data, error: null };
  if (!missingRelation(fromView.error.message)) return { row: null, error: fromView.error };
  const fromTable = await client
    .from('profiles')
    .select(PUBLIC_MENU_PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle();
  if (fromTable.error) return { row: null, error: fromTable.error };
  return { row: fromTable.data, error: null };
}

async function fetchDishes(client, userId, assignedIds) {
  const run = (columns, orFilter) => {
    let query = client.from('dishes').select(columns).eq('userId', userId);
    if (orFilter) query = query.or(orFilter);
    else query = query.eq('isOnline', true);
    return query.order('createdAt', { ascending: false }).limit(400);
  };

  let orFilter = '';
  if (assignedIds) {
    const ids = assignedIds.filter(isUuid);
    orFilter = 'isOnline.eq.true,visible_in_hotel_hub.eq.true';
    if (ids.length > 0) orFilter += `,id.in.(${ids.join(',')})`;
  }

  let result = await run(DISH_COLUMNS, orFilter);
  if (result.error && /visible_in_hotel_hub|dietary_tags|menu_price_currency|imageUrl|createdAt/i.test(result.error.message || '')) {
    result = await client
      .from('dishes')
      .select(DISH_COLUMNS)
      .eq('userId', userId)
      .eq('isOnline', true)
      .limit(400);
  }
  if (result.error) return { rows: [], error: result.error };
  return { rows: result.data || [], error: null };
}

async function fetchHub(client, userId) {
  const [sections, categories, assignments] = await Promise.all([
    client.from('hotel_hub_sections').select('*').eq('user_id', userId).order('sort_order'),
    client.from('hotel_hub_categories').select('*').eq('user_id', userId).order('sort_order'),
    client.from('product_section_assignments').select('*').eq('user_id', userId),
  ]);
  const error = sections.error || categories.error || assignments.error;
  if (error) return { sections: [], categories: [], assignments: [], error };
  return {
    sections: sections.data || [],
    categories: categories.data || [],
    assignments: assignments.data || [],
    error: null,
  };
}

export async function loadPublicMenuSource(client, userId) {
  if (!client || !isUuid(userId)) return { ok: true, profile: null };
  try {
    const profileResult = await fetchProfile(client, userId);
    if (profileResult.error) return { ok: false, error: safeError(profileResult.error) };
    if (!profileResult.row) return { ok: true, profile: null };

    const hubAllowed = canUseHotelHub(profileResult.row) && profileResult.row.hotel_hub_enabled === true;
    let hub = { sections: [], categories: [], assignments: [], error: null };
    if (hubAllowed) hub = await fetchHub(client, userId);

    const assignedIds = hubAllowed
      ? (hub.assignments || []).map((row) => row.dish_id ?? row.dishId)
      : null;
    const dishesResult = await fetchDishes(client, userId, assignedIds);
    if (dishesResult.error) return { ok: false, error: safeError(dishesResult.error) };
    if (hub.error) {
      return {
        ok: true,
        profile: profileResult.row,
        dishes: dishesResult.rows,
        sections: [],
        categories: [],
        assignments: [],
        hubDegraded: true,
      };
    }
    return {
      ok: true,
      profile: profileResult.row,
      dishes: dishesResult.rows,
      sections: hub.sections,
      categories: hub.categories,
      assignments: hub.assignments,
      hubDegraded: false,
    };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function loadActiveMenuIds(client) {
  if (!client) return [];
  const ids = new Set();
  const pageSize = 1000;
  for (let from = 0; from < 2000; from += pageSize) {
    const { data, error } = await client
      .from('dishes')
      .select('userId')
      .eq('isOnline', true)
      .range(from, from + pageSize - 1);
    if (error) return [];
    for (const row of data || []) {
      const id = row.userId ?? row.user_id;
      if (isUuid(String(id || ''))) ids.add(String(id).toLowerCase());
    }
    if (!data || data.length < pageSize) break;
  }
  const list = [...ids];
  if (list.length === 0) return [];
  const active = [];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const { data, error } = await client.from('menu_profiles').select('id').in('id', chunk);
    if (error) return active;
    for (const row of data || []) {
      if (isUuid(String(row.id || ''))) active.push(String(row.id).toLowerCase());
    }
  }
  return active;
}
