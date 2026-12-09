// Zlecenia rolek na social media (Premium) — strona przeglądarki.
// Klient: zamawia i czyta przez /api/reel-orders (tam jest sprawdzany plan i limit).
// Admin/staff: czyta i aktualizuje tabelę reel_orders bezpośrednio (RLS: is_platform_staff),
// gotowy MP4 wgrywa do bucketu `reels`.
import { supabase } from './supabaseService';
import type { AdminReelOrder, ReelMood, ReelOrder, ReelOrderStatus, ReelQuota } from '../types';

const REELS_BUCKET = 'reels';

function publicVideoUrl(path: string | null | undefined): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from(REELS_BUCKET).getPublicUrl(path).data.publicUrl || null;
}

function normalizeMood(raw: unknown): ReelMood | null {
  return raw === 'spokojna' || raw === 'energiczna' ? raw : null;
}

function normalizeStatus(raw: unknown): ReelOrderStatus {
  return raw === 'in_progress' || raw === 'done' || raw === 'cancelled' ? raw : 'requested';
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!supabase) return headers;
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  return headers;
}

function mapClientOrder(row: any): ReelOrder {
  return {
    id: row.id,
    dishId: row.dishId ?? null,
    dishName: row.dishName ?? '',
    dishImageUrl: row.dishImageUrl ?? null,
    note: row.note ?? null,
    mood: normalizeMood(row.mood),
    dueAt: row.dueAt ?? null,
    status: normalizeStatus(row.status),
    videoUrl: row.status === 'done' ? publicVideoUrl(row.videoPath) : null,
    caption: row.caption ?? null,
    completedAt: row.completedAt ?? null,
    createdAt: row.createdAt,
  };
}

export class ReelOrderError extends Error {}

export const reelOrders = {
  /** Limit w tym miesiącu + rolki zalogowanego klienta. */
  async getMine(): Promise<{ quota: ReelQuota; orders: ReelOrder[] }> {
    const res = await fetch('/api/reel-orders', { method: 'GET', headers: await authHeaders() });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ReelOrderError(body?.error || 'Nie udało się wczytać rolek.');
    return {
      quota: {
        canOrder: body.canOrder === true,
        limit: Number(body.limit) || 0,
        used: Number(body.used) || 0,
        remaining: Number(body.remaining) || 0,
      },
      orders: Array.isArray(body.orders) ? body.orders.map(mapClientOrder) : [],
    };
  },

  /** Zamów rolkę dla dania. Błąd ma czytelny komunikat (limit, brak zdjęcia, plan). */
  async request(dishId: string, options: { note?: string; mood?: ReelMood | null } = {}): Promise<void> {
    const res = await fetch('/api/reel-orders', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ dishId, note: options.note?.trim() || undefined, mood: options.mood || undefined }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ReelOrderError(body?.error || 'Nie udało się zamówić rolki.');
  },
};

export const adminReelOrders = {
  async list(): Promise<AdminReelOrder[]> {
    if (!supabase) return [];
    const { data: rows, error } = await supabase
      .from('reel_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    if (!rows?.length) return [];

    const clientIds = Array.from(new Set(rows.map((r: any) => r.client_user_id).filter(Boolean)));
    const profiles: Record<string, { restaurant_name?: string | null; name?: string | null; email?: string | null }> = {};
    const { data: profileRows } = await supabase
      .from('profiles')
      .select('id, restaurant_name, name, email')
      .in('id', clientIds);
    for (const p of profileRows || []) profiles[p.id] = p;

    return rows.map((row: any) => {
      const p = profiles[row.client_user_id];
      return {
        id: row.id,
        dishId: row.dish_id ?? null,
        dishName: row.dish_name ?? '',
        dishImageUrl: row.dish_image_url ?? null,
        note: row.client_note ?? null,
        mood: normalizeMood(row.mood),
        dueAt: row.due_at ?? null,
        status: normalizeStatus(row.status),
        videoPath: row.video_path ?? null,
        videoUrl: publicVideoUrl(row.video_path),
        caption: row.caption ?? null,
        completedAt: row.completed_at ?? null,
        createdAt: row.created_at,
        clientUserId: row.client_user_id,
        clientName: p?.restaurant_name || p?.name || p?.email || 'Klient',
        clientEmail: p?.email ?? null,
        dishDescription: row.dish_description ?? null,
        dishIngredients: Array.isArray(row.dish_ingredients) ? row.dish_ingredients : [],
        dishPrice: row.dish_price ?? null,
      };
    });
  },

  async setStatus(orderId: string, status: ReelOrderStatus): Promise<void> {
    if (!supabase) throw new Error('Brak połączenia z bazą.');
    const patch: Record<string, unknown> = { status };
    if (status !== 'done') patch.completed_at = null;
    const { error } = await supabase.from('reel_orders').update(patch).eq('id', orderId);
    if (error) throw new Error(error.message);
  },

  /** Wgraj gotowy MP4 i opis posta → status „Gotowa” (klient może pobrać). */
  async deliver(order: AdminReelOrder, file: File, caption: string): Promise<void> {
    if (!supabase) throw new Error('Brak połączenia z bazą.');
    if (file.type && file.type !== 'video/mp4') throw new Error('Wgraj plik MP4.');
    const path = `${order.clientUserId}/${order.id}.mp4`;
    const { error: uploadError } = await supabase.storage
      .from(REELS_BUCKET)
      .upload(path, file, { contentType: 'video/mp4', upsert: true, cacheControl: '60' });
    if (uploadError) throw new Error(`Wgrywanie nie powiodło się: ${uploadError.message}`);
    const { error } = await supabase
      .from('reel_orders')
      .update({
        status: 'done',
        video_path: path,
        caption: caption.trim() || null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', order.id);
    if (error) throw new Error(error.message);
  },
};
