/**
 * Tworzy (albo odtwarza) kupony Black Friday 2026 −50%. Idempotentne po stałym id.
 * Nie zmienia istniejących cen ani produktów i nie usuwa starszych kuponów
 * (bf2026_premium_40pln_3mo, bf2026_menu_100pct_once,
 * bf2026_start_50pct_3mo, bf2026_premium_50pct_3mo).
 *
 * Domyślnie wymaga klucza live (sk_live_ / rk_live_). Klucz testowy odrzuca,
 * chyba że podasz --allow-test.
 *
 *   STRIPE_SECRET_KEY=sk_live_... node scripts/create-black-friday-coupons.js
 *
 * Wypisuje STRIPE_BF_START_COUPON_ID, STRIPE_BF_PREMIUM_COUPON_ID,
 * STRIPE_BF_MENU_COUPON_ID i STRIPE_BF_FLYER_COUPON_ID.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';
import { BF_COUPONS, couponMatchesSpec } from '../lib/blackFriday.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env.local');
const allowTest = process.argv.includes('--allow-test');

function fromEnvFile(key) {
  if (!fs.existsSync(envPath)) return '';
  const env = fs.readFileSync(envPath, 'utf8');
  const match = env.match(new RegExp(`^${key}=(.*)$`, 'm'));
  if (!match) return '';
  return match[1].trim().replace(/^["']|["']$/g, '');
}

function stripeMode(secret) {
  if (secret.startsWith('sk_live_') || secret.startsWith('rk_live_')) return 'live';
  if (secret.startsWith('sk_test_') || secret.startsWith('rk_test_')) return 'test';
  return 'unknown';
}

const secret = (process.env.STRIPE_SECRET_KEY || fromEnvFile('STRIPE_SECRET_KEY') || '').trim();
if (!secret) {
  console.error('MISSING_STRIPE_SECRET_KEY');
  process.exit(1);
}

const mode = stripeMode(secret);
if (mode !== 'live' && !(mode === 'test' && allowTest)) {
  console.error(`REFUSING_${mode.toUpperCase()}_KEY`);
  console.error('Kupony produkcyjne powstają tylko kluczem live. Test: --allow-test.');
  process.exit(2);
}

const stripe = new Stripe(secret, { apiVersion: '2024-11-20.acacia' });

function createParams(spec) {
  return {
    id: spec.id,
    name: spec.name,
    duration: spec.duration,
    metadata: spec.metadata,
    ...(spec.amount_off != null ? { amount_off: spec.amount_off, currency: spec.currency } : {}),
    ...(spec.percent_off != null ? { percent_off: spec.percent_off } : {}),
    ...(spec.duration_in_months != null ? { duration_in_months: spec.duration_in_months } : {}),
  };
}

async function ensureCoupon(spec) {
  try {
    const existing = await stripe.coupons.retrieve(spec.id);
    if (!couponMatchesSpec(existing, spec)) {
      console.error(`COUPON_MISMATCH ${spec.id}`);
      console.error('Istniejący kupon ma inne parametry. Nie nadpisuję go i nie tworzę drugiego.');
      process.exit(1);
    }
    console.log(`REUSED ${spec.id}`);
    return { id: existing.id, action: 'REUSED' };
  } catch (err) {
    const missing = err?.code === 'resource_missing' || err?.statusCode === 404;
    if (!missing) throw err;
  }

  const created = await stripe.coupons.create(createParams(spec));
  if (!couponMatchesSpec(created, spec)) {
    console.error(`CREATED_BUT_UNEXPECTED ${created.id}`);
    process.exit(1);
  }
  console.log(`CREATED ${created.id}`);
  return { id: created.id, action: 'CREATED' };
}

const start = await ensureCoupon(BF_COUPONS.start);
const premium = await ensureCoupon(BF_COUPONS.premium);
const menu = await ensureCoupon(BF_COUPONS.menu_service);
const flyer = await ensureCoupon(BF_COUPONS.flyer_service);

console.log(`stripe_mode=${mode}`);
console.log(`STRIPE_BF_START_COUPON_ID=${start.id}`);
console.log(`STRIPE_BF_PREMIUM_COUPON_ID=${premium.id}`);
console.log(`STRIPE_BF_MENU_COUPON_ID=${menu.id}`);
console.log(`STRIPE_BF_FLYER_COUPON_ID=${flyer.id}`);
console.log(
  `RESULT ${JSON.stringify({
    mode,
    startCouponId: start.id,
    premiumCouponId: premium.id,
    menuCouponId: menu.id,
    flyerCouponId: flyer.id,
    startAction: start.action,
    premiumAction: premium.action,
    menuAction: menu.action,
    flyerAction: flyer.action,
  })}`,
);
