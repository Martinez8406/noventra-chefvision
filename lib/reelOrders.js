// Zlecenia rolek na social media (Premium).
// GET  /api/reel-orders → limit w tym miesiącu + lista zleceń zalogowanego klienta
// POST /api/reel-orders { dishId } → nowe zlecenie rolki dla dania klienta
//
// Zapis idzie przez service role, bo tu (a nie w przeglądarce) sprawdzamy plan i limit.
// Rolkę renderuje admin u siebie i wgrywa ją w panelu „Zlecenia” (supabase/reel_orders.sql).

import { getSupabaseAdmin } from './stripe/supabaseAdmin.js';
import { sendDiscordNotification } from './discord.js';
import { canOrderReels, REEL_ORDERS_MONTHLY_LIMIT } from '../utils/tokens.js';
import { isValidUuid, sanitizeText } from './feedbackUtils.js';

const ORDER_COLUMNS =
  'id, dish_id, dish_name, dish_image_url, client_note, mood, due_at, status, video_path, caption, completed_at, created_at';

export const REEL_NOTE_MAX = 200;
export const REEL_MOODS = ['spokojna', 'energiczna'];
/** Obiecany czas realizacji. */
export const REEL_TURNAROUND_BUSINESS_DAYS = 2;

/** Dzień tygodnia w Polsce (0 = niedziela, 6 = sobota). */
function warsawWeekday(date) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Warsaw', weekday: 'short' }).format(date);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
}

/**
 * Termin: dodaje dni robocze, pomijając soboty i niedziele (czas polski).
 * Pt 20:00 → wt 20:00, sob 10:00 → wt 10:00. Święta nie są brane pod uwagę.
 */
export function addBusinessDays(from, days) {
  const d = new Date(from.getTime());
  let left = days;
  while (left > 0) {
    d.setTime(d.getTime() + 24 * 60 * 60 * 1000);
    const wd = warsawWeekday(d);
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d;
}

/** Początek bieżącego miesiąca (UTC) — od tej chwili liczymy limit. */
export function startOfMonthIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

function bearerToken(authorization) {
  const token = String(authorization || '').replace(/^Bearer\s+/i, '').trim();
  return token || null;
}

function mapOrder(row) {
  return {
    id: row.id,
    dishId: row.dish_id ?? null,
    dishName: row.dish_name ?? '',
    dishImageUrl: row.dish_image_url ?? null,
    note: row.client_note ?? null,
    mood: row.mood ?? null,
    dueAt: row.due_at ?? null,
    status: row.status,
    videoPath: row.video_path ?? null,
    caption: row.caption ?? null,
    completedAt: row.completed_at ?? null,
    createdAt: row.created_at,
  };
}

/** Ile rolek klient zamówił w tym miesiącu (anulowane się nie liczą). */
async function countUsedThisMonth(admin, userId) {
  const { count, error } = await admin
    .from('reel_orders')
    .select('id', { count: 'exact', head: true })
    .eq('client_user_id', userId)
    .neq('status', 'cancelled')
    .gte('created_at', startOfMonthIso());
  if (error) throw new Error(error.message);
  return count ?? 0;
}

function quota(used) {
  const limit = REEL_ORDERS_MONTHLY_LIMIT;
  return { limit, used, remaining: Math.max(0, limit - used) };
}

export function buildReelOrderMessage({ restaurantName, email, dishName, used, limit, note, mood, dueAt }) {
  const due = dueAt
    ? new Date(dueAt).toLocaleString('pl-PL', {
        timeZone: 'Europe/Warsaw',
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
  return [
    '🎬 NOWE ZLECENIE — ROLKA',
    `Restauracja: ${restaurantName || '—'}`,
    `Klient: ${email || '—'}`,
    `Danie: ${dishName}`,
    `Klimat: ${mood || 'do wyboru'}`,
    `Co podkreślić: ${note || '—'}`,
    `Termin: ${due}`,
    `Wykorzystane w tym miesiącu: ${used}/${limit}`,
    'Panel: zakładka „Zlecenia” → Zlecenia rolek',
  ].join('\n');
}

export async function handleReelOrders({ method, authorization, body = {} }) {
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Serwer nie jest skonfigurowany.' } };

  const token = bearerToken(authorization);
  if (!token) return { status: 401, body: { error: 'Brak autoryzacji.' } };
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return { status: 401, body: { error: 'Brak autoryzacji.' } };

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();
  if (profileError || !profile) {
    return { status: 404, body: { error: 'Nie znaleziono konta.' } };
  }
  const allowed = canOrderReels(profile);

  if (method === 'GET') {
    const { data: rows, error } = await admin
      .from('reel_orders')
      .select(ORDER_COLUMNS)
      .eq('client_user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) return { status: 500, body: { error: 'Nie udało się wczytać rolek.' } };
    const used = await countUsedThisMonth(admin, user.id);
    return {
      status: 200,
      body: { canOrder: allowed, ...quota(used), orders: (rows || []).map(mapOrder) },
    };
  }

  if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };

  if (!allowed) {
    return { status: 403, body: { error: 'Rolki są dostępne w planie Premium.' } };
  }

  const dishId = typeof body?.dishId === 'string' ? body.dishId.trim() : '';
  if (!isValidUuid(dishId)) {
    return { status: 400, body: { error: 'Nieprawidłowe danie.' } };
  }

  const moodRaw = typeof body?.mood === 'string' ? body.mood.trim() : '';
  if (moodRaw && !REEL_MOODS.includes(moodRaw)) {
    return { status: 400, body: { error: 'Nieprawidłowy klimat rolki.' } };
  }
  const mood = moodRaw || null;
  const note = sanitizeText(body?.note, REEL_NOTE_MAX);

  const { data: dish, error: dishError } = await admin
    .from('dishes')
    .select('*')
    .eq('id', dishId)
    .maybeSingle();
  if (dishError || !dish || dish.userId !== user.id) {
    return { status: 404, body: { error: 'Nie znaleziono dania w Twoim menu.' } };
  }
  const imageUrl = dish.imageUrl ?? dish.image_url ?? '';
  if (!imageUrl) {
    return { status: 400, body: { error: 'Dodaj zdjęcie dania — bez niego nie zrobimy rolki.' } };
  }

  const used = await countUsedThisMonth(admin, user.id);
  if (used >= REEL_ORDERS_MONTHLY_LIMIT) {
    return {
      status: 429,
      body: {
        error: `Wykorzystano limit ${REEL_ORDERS_MONTHLY_LIMIT} rolek w tym miesiącu.`,
        ...quota(used),
      },
    };
  }

  const ingredients = Array.isArray(dish.ingredients)
    ? dish.ingredients.filter((x) => typeof x === 'string').slice(0, 40)
    : [];
  const price = dish.menu_price ?? dish.menuPrice ?? null;
  const currency = dish.menu_price_currency ?? dish.menuPriceCurrency ?? 'PLN';

  const { data: inserted, error: insertError } = await admin
    .from('reel_orders')
    .insert({
      client_user_id: user.id,
      dish_id: dish.id,
      dish_name: String(dish.name || '').slice(0, 200) || 'Danie',
      dish_image_url: imageUrl,
      dish_description: dish.description ? String(dish.description).slice(0, 2000) : null,
      dish_ingredients: ingredients,
      dish_price: price ? `${price} ${currency}` : null,
      client_note: note,
      mood,
      due_at: addBusinessDays(new Date(), REEL_TURNAROUND_BUSINESS_DAYS).toISOString(),
    })
    .select(ORDER_COLUMNS)
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      return { status: 409, body: { error: 'Rolka tego dania jest już w przygotowaniu.' } };
    }
    console.error('[reel-orders] insert failed', insertError.message);
    return { status: 500, body: { error: 'Nie udało się zapisać zlecenia.' } };
  }

  // Powiadomienie dla Ciebie — błąd Discorda nie blokuje zlecenia.
  try {
    await sendDiscordNotification(
      buildReelOrderMessage({
        restaurantName: profile.restaurant_name,
        email: profile.email || user.email,
        dishName: inserted.dish_name,
        used: used + 1,
        limit: REEL_ORDERS_MONTHLY_LIMIT,
        note: inserted.client_note,
        mood: inserted.mood,
        dueAt: inserted.due_at,
      }),
    );
  } catch (err) {
    console.warn('[reel-orders] Discord failed', err?.message || err);
  }

  return {
    status: 200,
    body: { ok: true, order: mapOrder(inserted), ...quota(used + 1) },
  };
}
