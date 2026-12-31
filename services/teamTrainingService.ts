import { supabase } from './supabaseService';
import { generateTeamPreviewToken, isTeamPreviewToken } from '../utils/teamPreviewRoute';
import type { StaffNoteTranslations } from '../utils/teamPreviewI18n';

export const TRAINING_NOTES_MAX = 4000;

const LOCAL_NOTES_KEY = 'chefvision_training_notes_v1';
const LOCAL_ACCESS_KEY = 'chefvision_team_preview_access_v1';

export type TeamPreviewAccess = {
  userId: string;
  token: string;
  enabled: boolean;
};

export type TeamPreviewDish = {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  allergens: string[];
  ingredients: string[];
  dietaryTags: string[];
  spiceLevel: string | null;
  menuPrice: string | null;
  menuPriceCurrency: string | null;
  category: string | null;
  imageObjectPosition: string | null;
  imageScale: number | null;
  technique: string;
  trainingNotes: string;
  staffTranslations: StaffNoteTranslations;
  isOnline: boolean;
  visibleInHotelHub: boolean;
};

export type TeamPreviewPayload = {
  restaurantName: string;
  logoUrl: string | null;
  coverUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  fontFamily: string | null;
  menuCategories: string[];
  dishes: TeamPreviewDish[];
};

function missingRelation(message?: string): boolean {
  if (!message) return false;
  return /dish_training_notes|team_preview_access|get_team_preview|schema cache|does not exist|could not find/i.test(
    message,
  );
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return asStringArray(parsed);
    } catch {
      /* zwykły tekst */
    }
    return value.split(/[,;]/).map((part) => part.trim()).filter(Boolean);
  }
  return [];
}

function readLocalNotes(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_NOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalNotes(notes: Record<string, string>) {
  localStorage.setItem(LOCAL_NOTES_KEY, JSON.stringify(notes));
}

function readLocalAccess(): Record<string, TeamPreviewAccess> {
  try {
    const raw = localStorage.getItem(LOCAL_ACCESS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalAccess(rows: Record<string, TeamPreviewAccess>) {
  localStorage.setItem(LOCAL_ACCESS_KEY, JSON.stringify(rows));
}

export function clipTrainingNotes(value: string): string {
  return value.replace(/\u0000/g, '').slice(0, TRAINING_NOTES_MAX);
}

export const teamTrainingDb = {
  async getNotesForUser(userId: string): Promise<Record<string, string>> {
    if (!userId) return {};
    if (supabase && userId !== 'local-chef') {
      const { data, error } = await supabase
        .from('dish_training_notes')
        .select('dish_id, notes')
        .eq('user_id', userId);
      if (!error && data) {
        const map: Record<string, string> = {};
        for (const row of data) {
          map[String(row.dish_id)] = typeof row.notes === 'string' ? row.notes : '';
        }
        return map;
      }
      if (error && !missingRelation(error.message)) {
        console.error('[teamTrainingDb.getNotesForUser]', error.message);
      }
      return {};
    }
    return readLocalNotes();
  },

  async getNote(dishId: string, userId: string): Promise<string> {
    if (!dishId) return '';
    if (supabase && userId && userId !== 'local-chef') {
      const { data, error } = await supabase
        .from('dish_training_notes')
        .select('notes')
        .eq('dish_id', dishId)
        .maybeSingle();
      if (!error) return typeof data?.notes === 'string' ? data.notes : '';
      if (!missingRelation(error.message)) {
        console.error('[teamTrainingDb.getNote]', error.message);
      }
      return '';
    }
    return readLocalNotes()[dishId] ?? '';
  },

  async saveNote(dishId: string, userId: string, notes: string): Promise<boolean> {
    const clipped = clipTrainingNotes(notes);
    if (!dishId || !userId) return false;
    if (supabase && userId !== 'local-chef') {
      const { error } = await supabase.from('dish_training_notes').upsert(
        {
          dish_id: dishId,
          user_id: userId,
          notes: clipped,
        },
        { onConflict: 'dish_id' },
      );
      if (error) {
        console.error('[teamTrainingDb.saveNote]', error.message);
        return false;
      }
      return true;
    }
    const all = readLocalNotes();
    if (!clipped.trim()) delete all[dishId];
    else all[dishId] = clipped;
    writeLocalNotes(all);
    return true;
  },

  async listStaffNoteState(userId: string): Promise<
    Array<{ dishId: string; notes: string; translations: StaffNoteTranslations; sourceHash: string | null }>
  > {
    if (!userId || !supabase || userId === 'local-chef') return [];
    const { data, error } = await supabase
      .from('dish_training_notes')
      .select('dish_id, notes, translations, source_hash')
      .eq('user_id', userId);
    if (error) {
      if (!missingRelation(error.message) && !/translations|source_hash/i.test(error.message || '')) {
        console.error('[teamTrainingDb.listStaffNoteState]', error.message);
      }
      const fallback = await supabase
        .from('dish_training_notes')
        .select('dish_id, notes')
        .eq('user_id', userId);
      return (fallback.data || []).map((row) => ({
        dishId: String(row.dish_id),
        notes: typeof row.notes === 'string' ? row.notes : '',
        translations: {},
        sourceHash: null,
      }));
    }
    return (data || []).map((row) => ({
      dishId: String(row.dish_id),
      notes: typeof row.notes === 'string' ? row.notes : '',
      translations:
        row.translations && typeof row.translations === 'object'
          ? (row.translations as StaffNoteTranslations)
          : {},
      sourceHash: typeof row.source_hash === 'string' ? row.source_hash : null,
    }));
  },

  async getAccess(userId: string): Promise<TeamPreviewAccess | null> {
    if (!userId) return null;
    if (supabase && userId !== 'local-chef') {
      const { data, error } = await supabase
        .from('team_preview_access')
        .select('user_id, token, enabled')
        .eq('user_id', userId)
        .maybeSingle();
      if (!error && data && isTeamPreviewToken(data.token)) {
        return {
          userId: String(data.user_id),
          token: String(data.token).toLowerCase(),
          enabled: data.enabled === true,
        };
      }
      if (error && !missingRelation(error.message)) {
        console.error('[teamTrainingDb.getAccess]', error.message);
      }
      return null;
    }
    return readLocalAccess()[userId] ?? null;
  },

  async setEnabled(userId: string, enabled: boolean): Promise<TeamPreviewAccess | null> {
    if (!userId) return null;
    const existing = await this.getAccess(userId);
    const token = existing?.token || generateTeamPreviewToken();
    if (supabase && userId !== 'local-chef') {
      const { data, error } = await supabase
        .from('team_preview_access')
        .upsert(
          { user_id: userId, token, enabled },
          { onConflict: 'user_id' },
        )
        .select('user_id, token, enabled')
        .single();
      if (error || !data) {
        console.error('[teamTrainingDb.setEnabled]', error?.message);
        return null;
      }
      return {
        userId: String(data.user_id),
        token: String(data.token).toLowerCase(),
        enabled: data.enabled === true,
      };
    }
    const next = { userId, token, enabled };
    const all = readLocalAccess();
    all[userId] = next;
    writeLocalAccess(all);
    return next;
  },

  async regenerate(userId: string): Promise<TeamPreviewAccess | null> {
    if (!userId) return null;
    const existing = await this.getAccess(userId);
    const token = generateTeamPreviewToken();
    const enabled = existing?.enabled ?? true;
    if (supabase && userId !== 'local-chef') {
      const { data, error } = await supabase
        .from('team_preview_access')
        .upsert(
          { user_id: userId, token, enabled },
          { onConflict: 'user_id' },
        )
        .select('user_id, token, enabled')
        .single();
      if (error || !data) {
        console.error('[teamTrainingDb.regenerate]', error?.message);
        return null;
      }
      return {
        userId: String(data.user_id),
        token: String(data.token).toLowerCase(),
        enabled: data.enabled === true,
      };
    }
    const next = { userId, token, enabled };
    const all = readLocalAccess();
    all[userId] = next;
    writeLocalAccess(all);
    return next;
  },

  async loadPreview(token: string): Promise<TeamPreviewPayload | null> {
    if (!isTeamPreviewToken(token) || !supabase) return null;
    const { data, error } = await supabase.rpc('get_team_preview', { p_token: token });
    if (error) {
      console.error('[teamTrainingDb.loadPreview]', error.message);
      return null;
    }
    if (!data || typeof data !== 'object') return null;
    const raw = data as { profile?: Record<string, unknown>; dishes?: unknown };
    const profile = raw.profile && typeof raw.profile === 'object' ? raw.profile : null;
    if (!profile) return null;
    const dishesRaw = Array.isArray(raw.dishes) ? raw.dishes : [];
    return {
      restaurantName:
        typeof profile.restaurant_name === 'string' && profile.restaurant_name.trim()
          ? profile.restaurant_name.trim()
          : 'Restauracja',
      logoUrl: typeof profile.logo_url === 'string' ? profile.logo_url : null,
      coverUrl: typeof profile.cover_url === 'string' ? profile.cover_url : null,
      primaryColor: typeof profile.primary_color === 'string' ? profile.primary_color : null,
      secondaryColor: typeof profile.secondary_color === 'string' ? profile.secondary_color : null,
      fontFamily: typeof profile.font_family === 'string' ? profile.font_family : null,
      menuCategories: asStringArray(profile.menu_categories),
      dishes: dishesRaw.map((row) => {
        const dish = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
        const scale = Number(dish.image_scale ?? dish.imageScale);
        return {
          id: String(dish.id ?? ''),
          name: String(dish.name ?? ''),
          description: String(dish.description ?? ''),
          imageUrl: String(dish.imageUrl ?? dish.image_url ?? ''),
          allergens: asStringArray(dish.allergens),
          ingredients: asStringArray(dish.ingredients),
          dietaryTags: asStringArray(dish.dietary_tags ?? dish.dietaryTags),
          spiceLevel: typeof dish.spice_level === 'string' ? dish.spice_level : null,
          menuPrice:
            dish.menu_price != null && String(dish.menu_price).trim()
              ? String(dish.menu_price)
              : dish.menuPrice != null && String(dish.menuPrice).trim()
                ? String(dish.menuPrice)
                : null,
          menuPriceCurrency:
            typeof dish.menu_price_currency === 'string'
              ? dish.menu_price_currency
              : typeof dish.menuPriceCurrency === 'string'
                ? dish.menuPriceCurrency
                : null,
          category: typeof dish.category === 'string' && dish.category.trim() ? dish.category : null,
          imageObjectPosition:
            typeof dish.image_object_position === 'string' ? dish.image_object_position : null,
          imageScale: Number.isFinite(scale) ? scale : 1,
          technique: typeof dish.technique === 'string' ? dish.technique : '',
          trainingNotes:
            typeof dish.training_notes === 'string'
              ? dish.training_notes
              : typeof dish.trainingNotes === 'string'
                ? dish.trainingNotes
                : '',
          staffTranslations:
            dish.staff_translations && typeof dish.staff_translations === 'object'
              ? (dish.staff_translations as StaffNoteTranslations)
              : dish.staffTranslations && typeof dish.staffTranslations === 'object'
                ? (dish.staffTranslations as StaffNoteTranslations)
                : {},
          isOnline: dish.isOnline === true || dish.is_online === true,
          visibleInHotelHub: dish.visible_in_hotel_hub === true || dish.visibleInHotelHub === true,
        };
      }).filter((dish) => dish.id),
    };
  },
};
