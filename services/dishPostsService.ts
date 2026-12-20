// Automatyczne posty FB/IG — tekst z /api/dish-posts (limit liczony na serwerze).
import { supabase } from './supabaseService';
import type { PostStyle } from '../utils/postImage';

export interface PostQuota {
  canCreate: boolean;
  limit: number;
  used: number;
  remaining: number;
  restaurantName: string;
}

export interface GeneratedPostText {
  caption: string;
  hashtags: string[];
  /** caption + pusta linia + hashtagi — gotowe do wklejenia. */
  text: string;
  restaurantName: string;
  remaining: number;
  limit: number;
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!supabase) return headers;
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  return headers;
}

export class DishPostError extends Error {}

export const dishPosts = {
  async getQuota(): Promise<PostQuota> {
    const res = await fetch('/api/dish-posts', { method: 'GET', headers: await authHeaders() });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new DishPostError(body?.error || 'Nie udało się wczytać limitu postów.');
    return {
      canCreate: body.canCreate === true,
      limit: Number(body.limit) || 0,
      used: Number(body.used) || 0,
      remaining: Number(body.remaining) || 0,
      restaurantName: typeof body.restaurantName === 'string' ? body.restaurantName : '',
    };
  },

  async generateText(params: {
    dishId: string;
    style: PostStyle;
    promo?: string;
    showPrice?: boolean;
  }): Promise<GeneratedPostText> {
    const res = await fetch('/api/dish-posts', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({
        dishId: params.dishId,
        style: params.style,
        promo: params.style === 'promocja' ? params.promo?.trim() : undefined,
        showPrice: params.showPrice === true,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new DishPostError(body?.error || 'Nie udało się napisać posta.');
    return {
      caption: body.caption ?? '',
      hashtags: Array.isArray(body.hashtags) ? body.hashtags : [],
      text: body.text ?? '',
      restaurantName: body.restaurantName ?? '',
      remaining: Number(body.remaining) || 0,
      limit: Number(body.limit) || 0,
    };
  },
};
