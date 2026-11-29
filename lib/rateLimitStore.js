import { createHash } from 'node:crypto';
import { getClientIp, isValidUuid } from './feedbackUtils.js';
import { getSupabaseAdmin } from './stripe/supabaseAdmin.js';

const memory = new Map();
let durableWarningLogged = false;

/** Stable bucket id. The database stores this hash, not the raw IP or email. */
export function rateBucket(key) {
  return createHash('sha256').update(`chefvision-rl-v1:${String(key)}`).digest('hex');
}

export function memoryConsume(bucket, windowMs, max, now = Date.now()) {
  const prev = memory.get(bucket);
  if (!prev || now - prev.windowStart >= windowMs) {
    memory.set(bucket, { windowStart: now, hitCount: 1 });
    return true;
  }
  prev.hitCount += 1;
  return prev.hitCount <= max;
}

export function resetMemoryRateLimits() {
  memory.clear();
}

/**
 * Durable limit when the service-role client and SQL function are available.
 * Falls back to this process's memory so local dev and a not-yet-migrated
 * database still throttle a single instance.
 */
export async function consumeRateLimit({ key, windowMs, max, admin } = {}) {
  const bucket = rateBucket(key);
  const client = admin === undefined ? getSupabaseAdmin() : admin;
  if (client && typeof client.rpc === 'function') {
    const { data, error } = await client.rpc('consume_rate_limit', {
      p_bucket: bucket,
      p_window_ms: windowMs,
      p_max: max,
    });
    if (!error && typeof data === 'boolean') return data;
    if (error && !durableWarningLogged) {
      durableWarningLogged = true;
      console.warn('[rate-limit] durable check unavailable');
    }
  }
  return memoryConsume(bucket, windowMs, max);
}

export async function allowRequest(limits, admin) {
  for (const limit of limits) {
    const ok = await consumeRateLimit({ ...limit, admin });
    if (!ok) return false;
  }
  return true;
}

/**
 * Guest menu translations stay anonymous (the QR menu has no login).
 * Limits are per IP and, when the menu sends its id, per restaurant.
 */
export async function allowGuestTranslation({ req, body, kind, perMinute, perRestaurantHour }) {
  const ip = getClientIp(req);
  const limits = [
    { key: `ai-translate-${kind}:ip:${ip}`, windowMs: 60_000, max: perMinute },
  ];
  const restaurantId = typeof body?.restaurantId === 'string' ? body.restaurantId.trim() : '';
  if (isValidUuid(restaurantId)) {
    limits.push({
      key: `ai-translate-${kind}:restaurant:${restaurantId}`,
      windowMs: 60 * 60 * 1000,
      max: perRestaurantHour,
    });
  }
  return allowRequest(limits, getSupabaseAdmin());
}
