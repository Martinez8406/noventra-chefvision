import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getSupabaseAdmin } from './stripe/supabaseAdmin.js';
import {
  getClientIp,
  isValidEmail,
  isValidUuid,
  sanitizeText,
  sendResendEmail,
} from './feedbackUtils.js';
import { consumeRateLimit } from './rateLimitStore.js';
import { hashToken } from './promoCodes.js';
import { resolveRestaurantUserId, verifyOwnerToken } from './promoAuth.js';
import { canUseGuestClub } from '../utils/tokens.js';
import {
  grantWelcomeBonus,
  parseWelcomePercent,
  readWelcomeSnapshot,
  snapshotWelcomeOffer,
  welcomeGuestView,
} from './welcomeBonus.js';

const PROFILE_PLAN_COLUMNS =
  'plan, subscription_status, trial_ends_at, lifetime_purchased_at, stripe_subscription_id, stripe_subscription_status';

export const GUEST_CLUB_PLAN_ERROR = 'Klub gości Premium jest dostępny tylko w planie Premium.';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_EXPIRES_DAYS = 14;

function hasResend() {
  if (process.env.CHEFVISION_EMAIL_SINK === 'memory') return true;
  return !!process.env.RESEND_API_KEY?.trim() && !!process.env.RESEND_FROM_EMAIL?.trim();
}

function appBaseUrl(req) {
  const fromEnv = (process.env.BASE_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  const origin = typeof req?.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  if (origin) return origin.replace(/\/+$/, '');
  return 'https://app.chefvision.pl';
}

export function maskEmail(email) {
  const value = String(email || '').trim().toLowerCase();
  const at = value.indexOf('@');
  if (at < 1) return '***';
  return `${value[0]}***@${value.slice(at + 1)}`;
}

export function normalizeGuestEmail(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toLowerCase();
  if (!isValidEmail(cleaned)) return null;
  return cleaned.slice(0, 254);
}

function createConfirmToken() {
  return randomBytes(32).toString('base64url');
}

/** Stable HMAC — ten sam link działa w mailu DOI i w przyszłych kampaniach, bez surowego tokenu w bazie. */
function unsubscribeSigningKey() {
  const explicit = process.env.PROMO_UNSUB_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '').trim();
  if (!service) return '';
  return createHash('sha256').update(`chefvision-unsub-v1:${service}`).digest('hex');
}

export function createUnsubscribeToken(leadId) {
  const key = unsubscribeSigningKey();
  if (!key || !isValidUuid(leadId)) return null;
  const sig = createHmac('sha256', key).update(`unsub:v1:${leadId}`).digest('base64url');
  return `${leadId}.${sig}`;
}

export function parseUnsubscribeToken(token) {
  if (typeof token !== 'string') return null;
  const trimmed = token.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot < 36) return null;
  const leadId = trimmed.slice(0, dot);
  const sig = trimmed.slice(dot + 1);
  if (!isValidUuid(leadId) || !sig || sig.length < 16) return null;
  const expected = createUnsubscribeToken(leadId);
  if (!expected) return null;
  const expectedSig = expected.slice(leadId.length + 1);
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return null;
  return timingSafeEqual(a, b) ? leadId : null;
}

export function unsubscribePageUrl(req, leadId) {
  const token = createUnsubscribeToken(leadId);
  if (!token) return null;
  return `${appBaseUrl(req)}/promo/unsubscribe?token=${encodeURIComponent(token)}`;
}

export function unsubscribeApiUrl(req, leadId) {
  const token = createUnsubscribeToken(leadId);
  if (!token) return null;
  return `${appBaseUrl(req)}/api/promo-codes?op=unsubscribe&token=${encodeURIComponent(token)}`;
}

export { appBaseUrl as guestAppBaseUrl };

function parseOffer(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const expires = Number(src.expires_in_days ?? src.expiresInDays ?? DEFAULT_EXPIRES_DAYS);
  const expiresInDays = Number.isFinite(expires) ? Math.min(90, Math.max(1, Math.round(expires))) : DEFAULT_EXPIRES_DAYS;
  const rewardName =
    typeof src.reward_name === 'string' && src.reward_name.trim()
      ? src.reward_name.trim().slice(0, 120)
      : typeof src.rewardName === 'string' && src.rewardName.trim()
        ? src.rewardName.trim().slice(0, 120)
        : '';
  const rewardDescription =
    typeof src.reward_description === 'string' && src.reward_description.trim()
      ? src.reward_description.trim().slice(0, 400)
      : typeof src.rewardDescription === 'string' && src.rewardDescription.trim()
        ? src.rewardDescription.trim().slice(0, 400)
        : '';
  const maxPerEmail = Number(src.max_per_email ?? src.maxPerEmail ?? 1);
  const welcomeParsed = parseWelcomePercent(src.welcome_percent ?? src.welcomePercent);
  return {
    active: src.active === true,
    rewardName,
    rewardDescription,
    expiresInDays,
    maxPerEmail: Number.isFinite(maxPerEmail) && maxPerEmail > 0 ? Math.round(maxPerEmail) : 1,
    welcomeEnabled: src.welcome_enabled === true || src.welcomeEnabled === true,
    welcomePercent: welcomeParsed.ok ? welcomeParsed.percent : null,
    welcomePercentInvalid: !welcomeParsed.ok,
  };
}

function toDbOffer(offer) {
  return {
    active: offer.active === true,
    reward_name: offer.rewardName || null,
    reward_description: offer.rewardDescription || null,
    expires_in_days: offer.expiresInDays,
    max_per_email: offer.maxPerEmail || 1,
    welcome_enabled: offer.welcomeEnabled === true,
    welcome_percent: offer.welcomePercent ?? null,
  };
}

function genericSignupBody(email) {
  return {
    ok: true,
    checkInbox: true,
    maskedEmail: maskEmail(email),
  };
}

function joinedBody(extra = {}) {
  return { outcome: 'joined', ...extra };
}

async function loadOffer(admin, userId) {
  const { data, error } = await admin
    .from('profiles')
    .select(`id, restaurant_name, guest_promo, ${PROFILE_PLAN_COLUMNS}`)
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    restaurantName: (typeof data.restaurant_name === 'string' && data.restaurant_name.trim()) || 'Restauracja',
    offer: parseOffer(data.guest_promo),
    guestClubAllowed: canUseGuestClub(data),
  };
}

export async function guestClubAllowedForRestaurant(admin, userId) {
  const loaded = await loadOffer(admin, userId);
  return loaded?.guestClubAllowed === true;
}

async function sendConfirmEmail({ req, to, firstName, restaurantName, token, leadId, welcomePercent = null }) {
  const confirmUrl = `${appBaseUrl(req)}/promo/confirm?token=${encodeURIComponent(token)}`;
  const unsubUrl = unsubscribePageUrl(req, leadId);
  const name = firstName || 'Gościu';
  const unsubBlock = unsubUrl
    ? `\nNie chcesz dostawać wiadomości? Wypisz się tutaj (bez kontaktu z restauracją):\n${unsubUrl}\n`
    : '';
  const welcomeBlock =
    welcomePercent
      ? [
          '',
          `Po potwierdzeniu zobaczysz jednorazowy rabat ${welcomePercent}% na cały rachunek.`,
          'Rabat jest ważny przez 7 dni od potwierdzenia. Pokaż kod obsłudze przed rozliczeniem.',
          'Nie łączy się z innymi rabatami. Obsługa nalicza go ręcznie na kasie.',
          '',
        ].join('\n')
      : '';
  const clubBlock = [
    '',
    'Jako członek Klubu gości Premium masz dostęp do ofert specjalnych, których nie ma w zwykłym menu, oraz do rabatów okolicznościowych przygotowywanych przez restaurację.',
    '',
  ].join('\n');
  const text = [
    `Cześć ${name},`,
    '',
    'potwierdź swój adres email, aby dołączyć do Klubu gości Premium.',
    welcomeBlock,
    clubBlock,
    confirmUrl,
    '',
    'Jeśli to nie Ty wysłałeś formularz, zignoruj tę wiadomość.',
    unsubBlock,
    `ChefVision / ${restaurantName}`,
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#111;line-height:1.5">
      <p>Cześć ${escapeHtml(name)},</p>
      <p>potwierdź swój adres email, aby dołączyć do Klubu gości Premium.</p>
      ${
        welcomePercent
          ? `<p>Po potwierdzeniu zobaczysz jednorazowy rabat <strong>${welcomePercent}%</strong> na cały rachunek. Rabat jest ważny przez 7 dni od potwierdzenia. Pokaż kod obsłudze przed rozliczeniem. Nie łączy się z innymi rabatami.</p>`
          : ''
      }
      <p>Jako członek Klubu gości Premium masz dostęp do ofert specjalnych, których nie ma w zwykłym menu, oraz do rabatów okolicznościowych przygotowywanych przez restaurację.</p>
      <p style="margin:28px 0">
        <a href="${confirmUrl}" style="display:inline-block;background:#c4a574;color:#0a1a12;text-decoration:none;font-weight:800;letter-spacing:.04em;padding:14px 22px;border-radius:14px">
          POTWIERDZAM EMAIL
        </a>
      </p>
      <p style="color:#666;font-size:13px">Jeśli to nie Ty wysłałeś formularz, zignoruj tę wiadomość.</p>
      ${
        unsubUrl
          ? `<p style="color:#888;font-size:12px;margin-top:28px">Nie chcesz dostawać wiadomości? <a href="${unsubUrl}" style="color:#888">Wypisz się z Klubu gości Premium</a>. Działa od razu, bez kontaktu z restauracją.</p>`
          : ''
      }
      <p style="color:#666;font-size:13px">ChefVision / ${escapeHtml(restaurantName)}</p>
    </div>
  `;

  await sendResendEmail({
    to,
    subject: 'Potwierdź dołączenie do Klubu gości Premium',
    text,
    html,
  });
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function attachToken(admin, leadId, token) {
  const now = new Date();
  const { error } = await admin
    .from('promo_leads')
    .update({
      confirmation_token_hash: hashToken(token),
      confirmation_sent_at: now.toISOString(),
      confirmation_expires_at: new Date(now.getTime() + TOKEN_TTL_MS).toISOString(),
    })
    .eq('id', leadId);
  if (error) throw error;
}

export async function handlePublicPromoOffer({ query = {} }) {
  const restaurantId = typeof query.restaurantId === 'string' ? query.restaurantId.trim() : '';
  if (!isValidUuid(restaurantId)) {
    return { status: 200, body: { active: false } };
  }
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 200, body: { active: false } };
  const loaded = await loadOffer(admin, restaurantId);
  if (!loaded || !loaded.guestClubAllowed || !loaded.offer.active) {
    return { status: 200, body: { active: false } };
  }
  const welcomePercent =
    loaded.offer.welcomeEnabled && loaded.offer.welcomePercent ? loaded.offer.welcomePercent : null;
  return {
    status: 200,
    body: {
      active: true,
      restaurantName: loaded.restaurantName,
      welcomePercent,
    },
  };
}

export async function handleGuestPromoSignup({ req, body = {} }) {
  const ip = getClientIp(req);
  const restaurantId = typeof body.restaurantId === 'string' ? body.restaurantId.trim() : '';
  const firstName = sanitizeText(body.firstName || body.name, 80);
  const email = normalizeGuestEmail(body.email);
  const termsAccepted = body.termsAccepted === true;
  const marketingConsent = body.marketingConsent === true;

  if (!isValidUuid(restaurantId) || !firstName || !email || !termsAccepted || !marketingConsent) {
    return { status: 400, body: { error: 'Uzupełnij imię, email i wymagane zgody.' } };
  }

  const limitAdmin = getSupabaseAdmin();
  if (!(await consumeRateLimit({ key: `promo-signup-ip:${ip}`, windowMs: 60 * 60 * 1000, max: 8, admin: limitAdmin }))) {
    return { status: 429, body: { error: 'Zbyt wiele prób. Spróbuj ponownie za chwilę.' } };
  }
  if (!(await consumeRateLimit({ key: `promo-signup-email:${restaurantId}:${email}`, windowMs: 60 * 60 * 1000, max: 5, admin: limitAdmin }))) {
    return { status: 200, body: genericSignupBody(email) };
  }

  if (!hasResend()) {
    return { status: 503, body: { error: 'Wysyłka e-mail nie jest teraz dostępna. Spróbuj później.' } };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { status: 503, body: { error: 'Klub gości Premium jest tymczasowo niedostępny.' } };
  }

  const loaded = await loadOffer(admin, restaurantId);
  if (!loaded || !loaded.guestClubAllowed || !loaded.offer.active) {
    return { status: 400, body: { error: 'Zapis do Klubu gości Premium nie jest obecnie dostępny.' } };
  }

  const now = new Date();
  const token = createConfirmToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS).toISOString();

  const { data: existing } = await admin
    .from('promo_leads')
    .select('id, status, metadata')
    .eq('user_id', restaurantId)
    .eq('email', email)
    .maybeSingle();

  const welcomeForNewLead =
    loaded.offer.welcomeEnabled && loaded.offer.welcomePercent
      ? snapshotWelcomeOffer(loaded.offer.welcomePercent, now)
      : null;

  try {
    let leadId = existing?.id || null;
    let welcomePercent = null;
    if (!existing) {
      const metadata = { source: 'guest_club' };
      if (welcomeForNewLead) {
        metadata.welcome_offer = welcomeForNewLead;
        welcomePercent = welcomeForNewLead.percent;
      }
      const { data: inserted, error } = await admin
        .from('promo_leads')
        .insert({
          user_id: restaurantId,
          first_name: firstName,
          email,
          status: 'pending',
          terms_accepted_at: now.toISOString(),
          marketing_consent_at: now.toISOString(),
          confirmation_token_hash: tokenHash,
          confirmation_sent_at: now.toISOString(),
          confirmation_expires_at: expiresAt,
          promo_code_id: null,
          metadata,
        })
        .select('id')
        .maybeSingle();
      if (error) throw error;
      leadId = inserted?.id || null;
    } else if (existing.status === 'blocked') {
      return { status: 200, body: genericSignupBody(email) };
    } else {
      welcomePercent = readWelcomeSnapshot(existing.metadata)?.percent ?? null;
      const patch = {
        first_name: firstName,
        terms_accepted_at: now.toISOString(),
        marketing_consent_at: now.toISOString(),
        confirmation_token_hash: tokenHash,
        confirmation_sent_at: now.toISOString(),
        confirmation_expires_at: expiresAt,
      };
      if (existing.status === 'unsubscribed') {
        patch.status = 'pending';
        patch.unsubscribed_at = null;
      }
      await admin.from('promo_leads').update(patch).eq('id', existing.id);
    }

    await sendConfirmEmail({
      req,
      to: email,
      firstName,
      restaurantName: loaded.restaurantName,
      token,
      leadId,
      welcomePercent,
    });
  } catch (err) {
    console.error('[promo-signup]', err);
    return { status: 502, body: { error: 'Nie udało się wysłać wiadomości. Spróbuj ponownie później.' } };
  }

  return { status: 200, body: genericSignupBody(email) };
}

export async function handleGuestPromoResend({ req, body = {} }) {
  const ip = getClientIp(req);
  const restaurantId = typeof body.restaurantId === 'string' ? body.restaurantId.trim() : '';
  const email = normalizeGuestEmail(body.email);

  if (!isValidUuid(restaurantId) || !email) {
    return { status: 400, body: { error: 'Podaj prawidłowy adres e-mail.' } };
  }

  if (!(await consumeRateLimit({ key: `promo-resend:${ip}:${restaurantId}:${email}`, windowMs: 60 * 1000, max: 1, admin: getSupabaseAdmin() }))) {
    return { status: 429, body: { error: 'Poczekaj chwilę, zanim wyślesz wiadomość ponownie.', retryAfter: 60 } };
  }

  if (!hasResend()) {
    return { status: 200, body: genericSignupBody(email) };
  }

  const admin = getSupabaseAdmin();
  if (!admin) return { status: 200, body: genericSignupBody(email) };

  const loaded = await loadOffer(admin, restaurantId);
  if (!loaded || !loaded.guestClubAllowed || !loaded.offer.active) {
    return { status: 200, body: genericSignupBody(email) };
  }

  const { data: lead } = await admin
    .from('promo_leads')
    .select('id, first_name, status, metadata')
    .eq('user_id', restaurantId)
    .eq('email', email)
    .maybeSingle();

  if (!lead || lead.status === 'blocked' || lead.status === 'unsubscribed') {
    return { status: 200, body: genericSignupBody(email) };
  }

  const token = createConfirmToken();
  try {
    await attachToken(admin, lead.id, token);
    await sendConfirmEmail({
      req,
      to: email,
      firstName: lead.first_name,
      restaurantName: loaded.restaurantName,
      token,
      leadId: lead.id,
      welcomePercent: readWelcomeSnapshot(lead.metadata)?.percent ?? null,
    });
  } catch (err) {
    console.error('[promo-resend]', err);
    return { status: 502, body: { error: 'Nie udało się wysłać wiadomości. Spróbuj ponownie później.' } };
  }

  return { status: 200, body: genericSignupBody(email) };
}

export async function handleGuestPromoConfirm({ req, query = {} }) {
  const token = typeof query.token === 'string' ? query.token.trim() : '';
  if (!token || token.length < 16) {
    return { status: 400, body: { outcome: 'invalid', error: 'Link jest nieprawidłowy.' } };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { status: 503, body: { outcome: 'invalid', error: 'Potwierdzenie jest tymczasowo niedostępne.' } };
  }

  const tokenHash = hashToken(token);
  const { data: lead } = await admin
    .from('promo_leads')
    .select('*')
    .eq('confirmation_token_hash', tokenHash)
    .maybeSingle();

  if (!lead || lead.status === 'blocked' || lead.status === 'unsubscribed') {
    return { status: 400, body: { outcome: 'invalid', error: 'Link jest nieprawidłowy lub wygasł.' } };
  }

  const loaded = await loadOffer(admin, lead.user_id);
  const restaurantName = loaded?.restaurantName || 'Restauracja';

  if (lead.status === 'confirmed') {
    return confirmJoined(admin, lead, restaurantName, loaded?.guestClubAllowed === true, req);
  }

  if (lead.status !== 'pending') {
    return { status: 400, body: { outcome: 'invalid', error: 'Link jest nieprawidłowy.' } };
  }

  if (lead.confirmation_expires_at && new Date(lead.confirmation_expires_at).getTime() <= Date.now()) {
    return { status: 400, body: { outcome: 'expired', error: 'Link wygasł. Wyślij formularz ponownie.' } };
  }

  const { data: won } = await admin
    .from('promo_leads')
    .update({
      status: 'confirmed',
      confirmed_at: new Date().toISOString(),
    })
    .eq('id', lead.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();

  if (!won) {
    const { data: again } = await admin.from('promo_leads').select('*').eq('id', lead.id).maybeSingle();
    if (again?.status === 'confirmed') {
      return confirmJoined(admin, again, restaurantName, loaded?.guestClubAllowed === true, req);
    }
    return { status: 400, body: { outcome: 'invalid', error: 'Link jest nieprawidłowy.' } };
  }

  return confirmJoined(admin, { ...lead, status: 'confirmed' }, restaurantName, loaded?.guestClubAllowed === true, req);
}

async function confirmJoined(admin, lead, restaurantName, allowNewGrant, req) {
  let welcome = null;
  try {
    const granted = await grantWelcomeBonus(admin, lead, { allowNewGrant });
    welcome = welcomeGuestView(granted.code);
  } catch (err) {
    console.error('[promo-confirm-welcome]', err);
  }
  return {
    status: 200,
    body: joinedBody({
      unsubscribeUrl: unsubscribePageUrl(req, lead.id),
      restaurantName,
      welcome,
    }),
  };
}

function invalidUnsubBody() {
  return { outcome: 'invalid' };
}

async function applyUnsubscribe(admin, lead) {
  const now = new Date().toISOString();
  const { data: won } = await admin
    .from('promo_leads')
    .update({
      status: 'unsubscribed',
      unsubscribed_at: now,
      marketing_consent_at: null,
    })
    .eq('id', lead.id)
    .in('status', ['pending', 'confirmed'])
    .select('id')
    .maybeSingle();

  if (won) return true;
  const { data: again } = await admin.from('promo_leads').select('status').eq('id', lead.id).maybeSingle();
  return again?.status === 'unsubscribed' || again?.status === 'blocked';
}

export async function handleGuestPromoUnsubscribe({ req, query = {}, body = {}, method }) {
  const verb = String(method || 'GET').toUpperCase();
  const token =
    (typeof query.token === 'string' && query.token.trim()) ||
    (typeof body?.token === 'string' && body.token.trim()) ||
    '';
  const ip = getClientIp(req);

  if (!(await consumeRateLimit({ key: `promo-unsub:${ip}`, windowMs: 60 * 60 * 1000, max: 40, admin: getSupabaseAdmin() }))) {
    return { status: 429, body: { ...invalidUnsubBody(), error: 'Zbyt wiele prób. Spróbuj później.' } };
  }
  if (!token || token.length < 20) {
    return { status: 200, body: invalidUnsubBody() };
  }

  const admin = getSupabaseAdmin();
  if (!admin || !unsubscribeSigningKey()) {
    return { status: 503, body: { ...invalidUnsubBody(), error: 'Wypis jest tymczasowo niedostępny.' } };
  }

  const leadId = parseUnsubscribeToken(token);
  if (!leadId) return { status: 200, body: invalidUnsubBody() };

  const { data: lead } = await admin
    .from('promo_leads')
    .select('id, email, status, user_id')
    .eq('id', leadId)
    .maybeSingle();

  if (!lead) return { status: 200, body: invalidUnsubBody() };

  const loaded = await loadOffer(admin, lead.user_id);
  const restaurantName = loaded?.restaurantName || 'Restauracja';
  const alreadyOut = lead.status === 'unsubscribed' || lead.status === 'blocked';

  if (verb === 'GET') {
    if (alreadyOut) {
      return { status: 200, body: { outcome: 'unsubscribed', restaurantName } };
    }
    return {
      status: 200,
      body: {
        outcome: 'prompt',
        maskedEmail: maskEmail(lead.email),
        restaurantName,
      },
    };
  }

  if (verb !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };

  if (alreadyOut) {
    return { status: 200, body: { outcome: 'unsubscribed', restaurantName } };
  }

  const ok = await applyUnsubscribe(admin, lead);
  if (!ok) return { status: 200, body: invalidUnsubBody() };
  return { status: 200, body: { outcome: 'unsubscribed', restaurantName } };
}

export async function handleOwnerPromoOffer({ req, authorization, query = {}, body = {}, method }) {
  const verb = String(method || 'GET').toUpperCase();
  const user = await verifyOwnerToken(authorization || req?.headers?.authorization);
  if (!user) return { status: 401, body: { error: 'Brak autoryzacji.' } };

  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Brak SUPABASE_SERVICE_ROLE_KEY na serwerze.' } };

  const targetUserId = query.targetUserId || query.userId || body.targetUserId || body.userId || null;
  const resolved = await resolveRestaurantUserId(admin, { user, targetUserId });
  if (!resolved.ok) return { status: resolved.status, body: { error: resolved.error } };

  if (verb === 'GET') {
    const loaded = await loadOffer(admin, resolved.userId);
    if (!loaded) return { status: 404, body: { error: 'Nie znaleziono restauracji.' } };
    return {
      status: 200,
      body: {
        active: loaded.offer.active === true,
        guestClubAllowed: loaded.guestClubAllowed === true,
        welcomeEnabled: loaded.offer.welcomeEnabled === true,
        welcomePercent: loaded.offer.welcomePercent,
      },
    };
  }

  if (verb !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };

  const loaded = await loadOffer(admin, resolved.userId);
  if (!loaded) return { status: 404, body: { error: 'Nie znaleziono restauracji.' } };
  if (!loaded.guestClubAllowed) return { status: 403, body: { error: GUEST_CLUB_PLAN_ERROR } };

  const welcomeTouched = body.welcomeEnabled !== undefined || body.welcomePercent !== undefined;
  const welcomeParsed = parseWelcomePercent(
    body.welcomePercent !== undefined ? body.welcomePercent : loaded.offer.welcomePercent,
  );
  if (body.welcomePercent !== undefined && !welcomeParsed.ok) {
    return { status: 400, body: { error: 'Podaj rabat jako liczbę całkowitą od 1 do 90.' } };
  }
  const welcomeEnabled = body.welcomeEnabled !== undefined ? body.welcomeEnabled === true : loaded.offer.welcomeEnabled;
  if (welcomeEnabled && welcomeParsed.percent == null) {
    return { status: 400, body: { error: 'Ustaw wysokość rabatu, zanim go włączysz.' } };
  }

  const next = parseOffer({
    ...(loaded?.offer || {}),
    active: body.active === undefined ? loaded.offer.active : body.active === true,
    welcomeEnabled,
    welcomePercent: welcomeTouched ? welcomeParsed.percent : loaded.offer.welcomePercent,
  });

  const { error } = await admin
    .from('profiles')
    .update({ guest_promo: toDbOffer(next) })
    .eq('id', resolved.userId);

  if (error) {
    return { status: 500, body: { error: error.message || 'Nie udało się zapisać ustawień Klubu gości Premium.' } };
  }

  return { status: 200, body: { active: next.active === true, welcomeEnabled: next.welcomeEnabled === true, welcomePercent: next.welcomePercent } };
}

function ownerLeadView(row) {
  return {
    id: row.id,
    firstName: row.first_name || '',
    email: row.email || '',
    status: row.status,
    createdAt: row.created_at || null,
    confirmedAt: row.confirmed_at || null,
    unsubscribedAt: row.unsubscribed_at || null,
    marketingConsentAt: row.marketing_consent_at || null,
  };
}

export async function handleOwnerPromoLeads({ req, authorization, query = {}, method }) {
  const verb = String(method || 'GET').toUpperCase();
  if (verb !== 'GET') return { status: 405, body: { error: 'Method not allowed' } };

  const user = await verifyOwnerToken(authorization || req?.headers?.authorization);
  if (!user) return { status: 401, body: { error: 'Brak autoryzacji.' } };

  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Brak SUPABASE_SERVICE_ROLE_KEY na serwerze.' } };

  const targetUserId = query.targetUserId || query.userId || null;
  const resolved = await resolveRestaurantUserId(admin, { user, targetUserId });
  if (!resolved.ok) return { status: resolved.status, body: { error: resolved.error } };

  const { data, error } = await admin
    .from('promo_leads')
    .select('id, first_name, email, status, created_at, confirmed_at, unsubscribed_at, marketing_consent_at')
    .eq('user_id', resolved.userId)
    .order('created_at', { ascending: false })
    .limit(1000);

  if (error) {
    return { status: 500, body: { error: error.message || 'Nie udało się pobrać listy Klubu gości Premium.' } };
  }

  const leads = (data || []).map(ownerLeadView);
  const confirmedCount = leads.filter((row) => row.status === 'confirmed').length;
  return { status: 200, body: { leads, confirmedCount, total: leads.length } };
}
