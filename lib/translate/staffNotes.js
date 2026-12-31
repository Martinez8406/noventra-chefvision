import { createHash } from 'node:crypto';
import OpenAI from 'openai';
import { createClient } from '@supabase/supabase-js';
import { getOpenAIChatOptions } from '../openaiConfig.js';
import { getDishOwnerId, getSupabaseServerCredentials } from '../supabaseServerEnv.js';
import { staffMayTranslateDemoDish } from './demoAccess.js';
import { guardSignedInAi } from '../aiGuard.js';

const STAFF_LOCALES = ['uk', 'en'];

async function verifyToken(authHeader) {
  const token = authHeader?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { url, key } = getSupabaseServerCredentials();
  if (!url || !key) return null;
  const client = createClient(url, key);
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error) return null;
  return user;
}

function clip(value, max) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

export function staffNotesSourceHash(technique, trainingNotes) {
  return createHash('sha256')
    .update(`${clip(technique, 8000)}\n${clip(trainingNotes, 4000)}`)
    .digest('hex');
}

function stripMarkdownJsonFence(raw) {
  let s = String(raw ?? '').trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:json)?\s*/i, '');
    s = s.replace(/\s*```\s*$/i, '');
    s = s.trim();
  }
  return s;
}

function normalizeStaffTranslations(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const out = {};
  for (const locale of STAFF_LOCALES) {
    const entry = parsed[locale];
    if (!entry || typeof entry !== 'object') return null;
    const technique = typeof entry.technique === 'string' ? entry.technique.trim() : '';
    const trainingNotes =
      typeof entry.training_notes === 'string'
        ? entry.training_notes.trim()
        : typeof entry.trainingNotes === 'string'
          ? entry.trainingNotes.trim()
          : '';
    out[locale] = { technique, training_notes: trainingNotes };
  }
  return out;
}

function translationsComplete(translations, technique, trainingNotes) {
  if (!translations || typeof translations !== 'object') return false;
  return STAFF_LOCALES.every((locale) => {
    const entry = translations[locale];
    if (!entry || typeof entry !== 'object') return false;
    if (technique && !(typeof entry.technique === 'string' && entry.technique.trim())) return false;
    if (trainingNotes && !(typeof entry.training_notes === 'string' && entry.training_notes.trim())) return false;
    return true;
  });
}

async function assertDishAccess(userClient, user, row) {
  const ownerId = getDishOwnerId(row);
  if (!ownerId) return { ok: false, status: 403, error: 'Brak uprawnień do tego dania.' };
  if (ownerId === user.id) return { ok: true, ownerId };

  const { data: me, error: meError } = await userClient
    .from('profiles')
    .select('platform_role')
    .eq('id', user.id)
    .maybeSingle();
  if (meError) return { ok: false, status: 500, error: 'Błąd odczytu profilu.' };

  const { data: owner, error: ownerError } = await userClient
    .from('profiles')
    .select('demo_venue')
    .eq('id', ownerId)
    .maybeSingle();
  if (ownerError) return { ok: false, status: 403, error: 'Brak uprawnień do tego dania.' };

  const staff = me?.platform_role === 'admin' || me?.platform_role === 'staff';
  if (
    !staff &&
    !staffMayTranslateDemoDish({
      callerRole: me?.platform_role,
      ownerIsDemoVenue: owner?.demo_venue === true,
    })
  ) {
    return { ok: false, status: 403, error: 'Brak uprawnień do tego dania.' };
  }
  return { ok: true, ownerId };
}

/**
 * Tłumaczy prywatne notatki zespołu (technika + notatki szkoleniowe) PL → UK i EN.
 * Zapis wyłącznie w dish_training_notes — nigdy w dishes.translations.
 */
export async function handleTranslateStaffNotes({ authorization, body = {}, req }) {
  const user = await verifyToken(authorization);
  if (!user) {
    return { status: 401, body: { error: 'Brak autoryzacji.' } };
  }

  const limited = await guardSignedInAi(req, [
    { key: `staff-notes:1h:${user.id}`, windowMs: 60 * 60 * 1000, max: 80 },
  ]);
  if (limited) return limited;

  const dishId = typeof body.dishId === 'string' ? body.dishId.trim() : '';
  if (!dishId) {
    return { status: 400, body: { error: 'Wymagane pole dishId.' } };
  }

  const { url: supabaseUrl, key: supabaseKey } = getSupabaseServerCredentials();
  if (!supabaseUrl || !supabaseKey) {
    return { status: 503, body: { error: 'Brak konfiguracji Supabase na serwerze.' } };
  }

  const userClient = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: authorization } },
  });

  const { data: row, error: fetchError } = await userClient
    .from('dishes')
    .select('id, userId, user_id, technique')
    .eq('id', dishId)
    .maybeSingle();
  if (fetchError) {
    return { status: 500, body: { error: fetchError.message || 'Błąd odczytu dania.' } };
  }
  if (!row) {
    return { status: 404, body: { error: 'Nie znaleziono dania (RLS lub złe id).' } };
  }

  const access = await assertDishAccess(userClient, user, row);
  if (!access.ok) {
    return { status: access.status, body: { error: access.error } };
  }

  const technique = clip(row.technique, 8000);
  const { data: noteRow, error: noteError } = await userClient
    .from('dish_training_notes')
    .select('dish_id, notes, translations, source_hash')
    .eq('dish_id', dishId)
    .maybeSingle();
  if (noteError && !/translations|source_hash|schema cache|does not exist|could not find/i.test(noteError.message || '')) {
    return { status: 500, body: { error: noteError.message || 'Błąd odczytu notatek.' } };
  }
  if (noteError) {
    return {
      status: 503,
      body: { error: 'Brak kolumn tłumaczeń. Uruchom supabase/team_staff_note_translations.sql.' },
    };
  }

  const trainingNotes = clip(noteRow?.notes, 4000);
  const sourceHash = staffNotesSourceHash(technique, trainingNotes);

  if (!technique && !trainingNotes) {
    if (noteRow) {
      await userClient
        .from('dish_training_notes')
        .update({ translations: {}, source_hash: sourceHash })
        .eq('dish_id', dishId);
    }
    return { status: 200, body: { translations: {}, skipped: true } };
  }

  if (noteRow?.source_hash === sourceHash && translationsComplete(noteRow.translations, technique, trainingNotes)) {
    return { status: 200, body: { translations: noteRow.translations, skipped: true } };
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return { status: 503, body: { error: 'OPENAI_API_KEY nie jest skonfigurowany na serwerze.' } };
  }

  const prompt = `Jesteś tłumaczem kuchennym. Przetłumacz prywatne notatki dla kelnerów i kuchni z polskiego na ukraiński i brytyjski angielski.
Nie dodawaj komentarzy. Jeśli pole źródłowe jest puste, w tłumaczeniu też zostaw pusty string.
Zwróć WYŁĄCZNIE JSON:
{"uk":{"technique":"...","training_notes":"..."},"en":{"technique":"...","training_notes":"..."}}

Technika wykonania (PL):
${technique || '(puste)'}

Notatki szkoleniowe (PL):
${trainingNotes || '(puste)'}`;

  const openai = new OpenAI({ apiKey });
  try {
    const completion = await openai.chat.completions.create({
      ...getOpenAIChatOptions(),
      messages: [
        {
          role: 'system',
          content: 'Zwracasz wyłącznie poprawny JSON zgodny ze specyfikacją. Bez markdown.',
        },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
    });

    const raw = completion.choices[0]?.message?.content;
    if (!raw) return { status: 502, body: { error: 'Pusta odpowiedź modelu.' } };

    let parsed;
    try {
      parsed = JSON.parse(stripMarkdownJsonFence(raw));
    } catch {
      return { status: 502, body: { error: 'Nieprawidłowy JSON z modelu.' } };
    }

    const translations = normalizeStaffTranslations(parsed);
    if (!translations) {
      return { status: 502, body: { error: 'Niepoprawna struktura tłumaczeń.' } };
    }
    if (!technique) {
      translations.uk.technique = '';
      translations.en.technique = '';
    }
    if (!trainingNotes) {
      translations.uk.training_notes = '';
      translations.en.training_notes = '';
    }

    const { error: upsertError } = await userClient.from('dish_training_notes').upsert(
      {
        dish_id: dishId,
        user_id: access.ownerId,
        notes: trainingNotes,
        translations,
        source_hash: sourceHash,
      },
      { onConflict: 'dish_id' },
    );
    if (upsertError) {
      return { status: 500, body: { error: upsertError.message || 'Błąd zapisu tłumaczeń.' } };
    }

    return { status: 200, body: { translations } };
  } catch (err) {
    console.error('[translate-staff-notes]', err);
    const message = err instanceof Error ? err.message : String(err);
    return { status: 500, body: { error: message || 'Błąd API OpenAI.' } };
  }
}
