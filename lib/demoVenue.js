import { randomBytes, randomUUID } from 'crypto';
import { isValidEmail, isValidUuid, rateLimitOk, sanitizeText } from './feedbackUtils.js';
import { verifyOwnerToken } from './promoAuth.js';
import { getSupabaseAdmin } from './stripe/supabaseAdmin.js';

const TRIAL_DAYS = 14;
const TRIAL_TOKENS = 50;
const CREATE_WINDOW_MS = 60 * 60 * 1000;
const CREATE_MAX = 20;
const CLAIM_WINDOW_MS = 60 * 60 * 1000;
const CLAIM_MAX = 8;

export const MIGRATION_HINT =
  'Brak kolumn demo w tabeli profiles. Uruchom w Supabase SQL Editor plik supabase/demo_venues.sql.';

export const CLAIM_NEXT = 'cennik';

function missingDemoColumn(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return msg.includes('demo_venue') || msg.includes('demo_claimed_at');
}

function placeholderEmail() {
  return `demo+${randomUUID().replace(/-/g, '')}@chefvision.invalid`;
}

function isPlaceholderEmail(email) {
  return typeof email === 'string' && email.toLowerCase().endsWith('@chefvision.invalid');
}

async function requireStaff(admin, userId) {
  const { data, error } = await admin
    .from('profiles')
    .select('platform_role')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    return { ok: false, status: 500, error: 'Nie udało się sprawdzić uprawnień.' };
  }
  const role = data?.platform_role;
  if (role !== 'admin' && role !== 'staff') {
    return {
      ok: false,
      status: 403,
      error: 'Menu demo jest tylko dla konta administratora lub pracownika ChefVision.',
    };
  }
  return { ok: true, role };
}

async function markDemoProfile(admin, { userId, email, venueName }) {
  const trialEnds = new Date();
  trialEnds.setDate(trialEnds.getDate() + TRIAL_DAYS);
  const attempts = [
    {
      id: userId,
      email,
      name: venueName,
      restaurant_name: venueName,
      plan: 'trial',
      subscription_status: 'trial',
      trial_tokens: TRIAL_TOKENS,
      trial_ends_at: trialEnds.toISOString(),
      ai_credits: TRIAL_TOKENS,
      demo_venue: true,
      demo_claimed_at: null,
    },
    {
      id: userId,
      email,
      name: venueName,
      restaurant_name: venueName,
      demo_venue: true,
      demo_claimed_at: null,
    },
    {
      id: userId,
      email,
      name: venueName,
      demo_venue: true,
      demo_claimed_at: null,
    },
  ];

  let lastError = null;
  for (const row of attempts) {
    const { error } = await admin.from('profiles').upsert(row, { onConflict: 'id' });
    if (!error) return { ok: true };
    lastError = error;
    if (missingDemoColumn(error)) return { ok: false, missingColumn: true, error };
  }
  return { ok: false, error: lastError };
}

function publicVenue(row) {
  const email = isPlaceholderEmail(row.email) ? null : row.email || null;
  return {
    id: row.id,
    name: row.restaurant_name || row.name || 'Menu demo',
    email,
    claimed: Boolean(row.demo_claimed_at),
    menuPath: `/menu/${row.id}`,
  };
}

async function handleList(admin) {
  const { data, error } = await admin
    .from('profiles')
    .select('id, restaurant_name, name, email, demo_claimed_at, demo_venue')
    .eq('demo_venue', true);
  if (error) {
    if (missingDemoColumn(error)) return { status: 503, body: { error: MIGRATION_HINT } };
    return { status: 500, body: { error: error.message || 'Nie udało się pobrać menu demo.' } };
  }
  const venues = (data || []).map(publicVenue).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  return { status: 200, body: { venues } };
}

async function handleCreate(admin, body) {
  const venueName = sanitizeText(body?.venueName || body?.name, 80);
  if (!venueName) {
    return { status: 400, body: { error: 'Podaj nazwę lokalu.' } };
  }

  const email = placeholderEmail();
  const password = randomBytes(24).toString('base64url');
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { demo_venue: true, restaurant_name: venueName },
  });
  const userId = created.data?.user?.id;
  if (!userId) {
    return {
      status: 500,
      body: { error: created.error?.message || 'Nie udało się utworzyć konta demo.' },
    };
  }

  const marked = await markDemoProfile(admin, { userId, email, venueName });
  if (!marked.ok) {
    await admin.auth.admin.deleteUser(userId).catch(() => {});
    if (marked.missingColumn) return { status: 503, body: { error: MIGRATION_HINT } };
    return {
      status: 500,
      body: { error: marked.error?.message || 'Nie udało się zapisać profilu demo.' },
    };
  }

  return {
    status: 200,
    body: {
      venue: publicVenue({
        id: userId,
        restaurant_name: venueName,
        name: venueName,
        email,
        demo_claimed_at: null,
      }),
    },
  };
}

async function findOtherProfileByEmail(admin, email, userId) {
  const { data, error } = await admin
    .from('profiles')
    .select('id')
    .ilike('email', email)
    .maybeSingle();
  if (error) throw error;
  if (data?.id && data.id !== userId) return data;
  return null;
}

async function handleClaim(admin, body) {
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!isValidUuid(userId)) return { status: 400, body: { error: 'Brak menu demo.' } };
  if (!isValidEmail(email) || isPlaceholderEmail(email)) {
    return { status: 400, body: { error: 'Podaj prawidłowy adres e-mail.' } };
  }

  const { data: profile, error } = await admin
    .from('profiles')
    .select('id, demo_venue, demo_claimed_at, stripe_subscription_id, email')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    if (missingDemoColumn(error)) return { status: 503, body: { error: MIGRATION_HINT } };
    return { status: 500, body: { error: 'Nie udało się odczytać menu demo.' } };
  }
  if (!profile?.demo_venue) {
    return { status: 404, body: { error: 'To menu nie jest wersją demo do przejęcia.' } };
  }
  if (profile.stripe_subscription_id) {
    return { status: 409, body: { error: 'To menu jest już aktywne.' } };
  }
  if (profile.demo_claimed_at && profile.email && profile.email.toLowerCase() !== email) {
    return {
      status: 409,
      body: { error: 'To demo zostało już przejęte. Poproś ChefVision o reset, jeśli e-mail był błędny.' },
    };
  }

  const taken = await findOtherProfileByEmail(admin, email, userId);
  if (taken) {
    return { status: 409, body: { error: 'Ten e-mail ma już konto ChefVision. Użyj innego adresu.' } };
  }

  const updated = await admin.auth.admin.updateUserById(userId, {
    email,
    email_confirm: true,
  });
  if (!updated.data?.user?.id) {
    const message = String(updated.error?.message || '');
    if (/already|registered|exists/i.test(message)) {
      return { status: 409, body: { error: 'Ten e-mail ma już konto ChefVision. Użyj innego adresu.' } };
    }
    return { status: 500, body: { error: message || 'Nie udało się przypisać e-maila.' } };
  }

  const { error: profileError } = await admin
    .from('profiles')
    .update({
      email,
      demo_claimed_at: new Date().toISOString(),
    })
    .eq('id', userId);
  if (profileError) {
    return { status: 500, body: { error: profileError.message || 'Nie udało się zapisać przejęcia.' } };
  }

  return {
    status: 200,
    body: {
      ok: true,
      email,
      next: CLAIM_NEXT,
    },
  };
}

async function handleReset(admin, body) {
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
  if (!isValidUuid(userId)) return { status: 400, body: { error: 'Brak menu demo.' } };

  const { data: profile, error } = await admin
    .from('profiles')
    .select('id, demo_venue, stripe_subscription_id, restaurant_name, name')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    if (missingDemoColumn(error)) return { status: 503, body: { error: MIGRATION_HINT } };
    return { status: 500, body: { error: 'Nie udało się odczytać menu demo.' } };
  }
  if (!profile?.demo_venue) return { status: 404, body: { error: 'To nie jest menu demo.' } };
  if (profile.stripe_subscription_id) {
    return { status: 409, body: { error: 'To menu ma już subskrypcję. Nie cofam przejęcia.' } };
  }

  const email = placeholderEmail();
  const updated = await admin.auth.admin.updateUserById(userId, {
    email,
    email_confirm: true,
  });
  if (!updated.data?.user?.id) {
    return { status: 500, body: { error: updated.error?.message || 'Nie udało się zresetować e-maila.' } };
  }
  const { error: profileError } = await admin
    .from('profiles')
    .update({ email, demo_claimed_at: null })
    .eq('id', userId);
  if (profileError) {
    return { status: 500, body: { error: profileError.message || 'Nie udało się cofnąć przejęcia.' } };
  }
  return { status: 200, body: { ok: true, venue: publicVenue({ ...profile, email, demo_claimed_at: null }) } };
}

export async function handleDemoVenues({
  method,
  authorization,
  body = {},
  query = {},
  req,
  deps = {},
} = {}) {
  const op = typeof query?.op === 'string' && query.op ? query.op : typeof body?.op === 'string' ? body.op : '';
  const verify = deps.verifyToken || verifyOwnerToken;
  const getAdmin = deps.getAdmin || getSupabaseAdmin;
  const limit = deps.rateLimitOk || rateLimitOk;

  const needsStaff = method === 'GET' || op === 'reset' || (method === 'POST' && op !== 'claim');
  let staffUser = null;
  if (needsStaff) {
    staffUser = await verify(authorization);
    if (!staffUser) return { status: 401, body: { error: 'Unauthorized' } };
  }

  const admin = getAdmin();
  if (!admin) {
    return { status: 503, body: { error: 'Brak SUPABASE_SERVICE_ROLE_KEY na serwerze.' } };
  }

  if (needsStaff) {
    const staff = await requireStaff(admin, staffUser.id);
    if (!staff.ok) return { status: staff.status, body: { error: staff.error } };
  }

  try {
    if (method === 'GET') return await handleList(admin);
    if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };

    if (op === 'claim') {
      const ip = req?.headers?.['x-forwarded-for'] || req?.ip || 'unknown';
      const ipKey = String(ip).split(',')[0].trim() || 'unknown';
      if (!limit(`demo-claim:${ipKey}`, CLAIM_WINDOW_MS, CLAIM_MAX)) {
        return { status: 429, body: { error: 'Zbyt wiele prób. Spróbuj ponownie za godzinę.' } };
      }
      return await handleClaim(admin, body);
    }

    if (op === 'reset') return await handleReset(admin, body);

    if (!limit(`demo-create:${staffUser.id}`, CREATE_WINDOW_MS, CREATE_MAX)) {
      return { status: 429, body: { error: 'Zbyt wiele menu demo. Spróbuj ponownie za godzinę.' } };
    }
    return await handleCreate(admin, body);
  } catch (err) {
    console.error('[demo-venues]', err);
    return { status: 500, body: { error: err?.message || 'Błąd serwera.' } };
  }
}
