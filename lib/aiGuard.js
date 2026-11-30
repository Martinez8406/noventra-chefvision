import { createHash } from 'node:crypto';
import { getClientIp } from './feedbackUtils.js';
import { getSupabaseAdmin } from './stripe/supabaseAdmin.js';

const memoryHits = new Map();

const STATIC_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  'app.chefvision.pl',
  'chefvision.pl',
  'www.chefvision.pl',
]);

function header(req, name) {
  const value = req?.headers?.[name] ?? req?.headers?.[name.toLowerCase()];
  return typeof value === 'string' ? value.trim() : '';
}

export function isAllowedAppHost(url) {
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return false;
  if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    return false;
  }
  if (STATIC_HOSTS.has(url.hostname)) return true;
  if (url.hostname.endsWith('.vercel.app')) return true;
  const base = (process.env.BASE_URL || process.env.VERCEL_URL || '').trim();
  if (!base) return false;
  try {
    const baseUrl = base.startsWith('http') ? new URL(base) : new URL(`https://${base}`);
    return baseUrl.host === url.host;
  } catch {
    return false;
  }
}

/** Zostawia adres aplikacji. Obcy success/cancel URL nie przechodzi do Stripe. */
export function sanitizeAppUrl(value, fallback) {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const probe = value.replaceAll('{CHECKOUT_SESSION_ID}', 'cs_test_placeholder');
  try {
    const url = new URL(probe);
    return isAllowedAppHost(url) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function originAllowed(req) {
  const origin = header(req, 'origin');
  if (!origin || origin === 'null') return !origin;
  try {
    return isAllowedAppHost(new URL(origin));
  } catch {
    return false;
  }
}

function memoryAllow(key, windowMs, max) {
  const now = Date.now();
  const prev = memoryHits.get(key) || [];
  const fresh = prev.filter((stamp) => now - stamp < windowMs);
  if (fresh.length >= max) {
    memoryHits.set(key, fresh);
    return false;
  }
  fresh.push(now);
  memoryHits.set(key, fresh);
  return true;
}

function missingLimiter(error) {
  const message = String(error?.message || error?.details || '');
  return /consume_api_rate_limit|schema cache|does not exist|could not find the function/i.test(message);
}

/**
 * Wspólny licznik. Przy braku migracji spada do pamięci procesu,
 * ale i tak bierze prawdziwy adres klienta (x-real-ip), nie pierwszy X-Forwarded-For.
 */
export async function consumeRateLimit(key, windowMs, max) {
  const admin = getSupabaseAdmin();
  if (!admin) return memoryAllow(key, windowMs, max);

  const { data, error } = await admin.rpc('consume_api_rate_limit', {
    p_key: key,
    p_window_ms: windowMs,
    p_max: max,
  });

  if (error) {
    if (missingLimiter(error)) return memoryAllow(key, windowMs, max);
    console.error('[ai-guard] rate limit', error.message || error);
    return false;
  }
  return data === true;
}

function cacheKey(scope, payload) {
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return `${scope}:${digest}`;
}

export async function lookupAiCache(scope, payload) {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data, error } = await admin
    .from('ai_public_cache')
    .select('payload, created_at')
    .eq('cache_key', cacheKey(scope, payload))
    .maybeSingle();
  if (error || !data?.payload) return null;
  const age = Date.now() - new Date(data.created_at).getTime();
  if (!Number.isFinite(age) || age > 14 * 24 * 60 * 60 * 1000) return null;
  return data.payload;
}

export async function storeAiCache(scope, payload, body) {
  const admin = getSupabaseAdmin();
  if (!admin || !body) return;
  const { error } = await admin.from('ai_public_cache').upsert({
    cache_key: cacheKey(scope, payload),
    payload: body,
    created_at: new Date().toISOString(),
  });
  if (error && !missingLimiter(error) && !/ai_public_cache/i.test(error.message || '')) {
    console.warn('[ai-guard] cache', error.message);
  }
}

const BLOCKED_ORIGIN = { status: 403, body: { error: 'To żądanie nie pochodzi z aplikacji.' } };
const TOO_MANY = { status: 429, body: { error: 'Za dużo zapytań. Spróbuj za chwilę.' } };

/** Origin + krótki limit na IP, zanim poleci płatne wywołanie modelu. */
export async function guardPublicAi(req, scope) {
  if (!originAllowed(req)) return BLOCKED_ORIGIN;
  const ip = getClientIp(req);
  const ok = await consumeRateLimit(`${scope}:burst:${ip}`, 60_000, 60);
  return ok ? null : TOO_MANY;
}

export async function chargeAiBudget(req, scope, { ipDailyMax, globalDailyMax }) {
  const ip = getClientIp(req);
  const ipOk = await consumeRateLimit(`${scope}:ip-day:${ip}`, 86_400_000, ipDailyMax);
  if (!ipOk) return TOO_MANY;
  const globalOk = await consumeRateLimit(`${scope}:global-day`, 86_400_000, globalDailyMax);
  return globalOk ? null : TOO_MANY;
}

export async function guardSignedInAi(req, buckets) {
  if (!originAllowed(req)) return BLOCKED_ORIGIN;
  for (const bucket of buckets) {
    const ok = await consumeRateLimit(bucket.key, bucket.windowMs, bucket.max);
    if (!ok) return TOO_MANY;
  }
  return null;
}
