import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { getClientIp } from '../lib/feedbackUtils.js';
import { isAllowedAppHost, originAllowed, sanitizeAppUrl } from '../lib/aiGuard.js';
import { handleConfirmPremium, handleCreateCheckoutSession } from '../api/create-checkout-session.js';
import { createBillingPortalSession } from '../lib/stripe/createBillingPortalSession.js';

let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    console.log('ok', name);
  } catch (err) {
    failed += 1;
    console.error('FAIL', name, err?.message || err);
  }
}

function loadEnvFile() {
  try {
    const text = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      let value = trimmed.slice(idx + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    /* brak .env.local */
  }
}

await check('real client ip beats a spoofed X-Forwarded-For', () => {
  const ip = getClientIp({
    headers: {
      'x-real-ip': '203.0.113.10',
      'x-forwarded-for': '1.2.3.4, 203.0.113.10',
    },
  });
  assert.equal(ip, '203.0.113.10');
});

await check('Vercel forwarded header beats a client-supplied one', () => {
  const ip = getClientIp({
    headers: {
      'x-vercel-forwarded-for': '198.51.100.20',
      'x-forwarded-for': '8.8.8.8',
    },
  });
  assert.equal(ip, '198.51.100.20');
});

await check('checkout without a session is rejected', async () => {
  const result = await handleCreateCheckoutSession({
    body: { planType: 'premium', userId: '11111111-1111-4111-8111-111111111111' },
    headers: {},
  });
  assert.equal(result.status, 401);
});

await check('payment confirmation without a session is rejected', async () => {
  const result = await handleConfirmPremium({
    headers: {},
    query: { session_id: 'cs_test_x' },
  });
  assert.equal(result.status, 401);
});

await check('billing portal without a session is rejected', async () => {
  const result = await createBillingPortalSession({
    authorization: '',
    returnUrl: 'https://evil.example/steal',
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
});

await check('checkout return url must stay on the app', () => {
  assert.equal(
    sanitizeAppUrl('https://evil.example/phish', 'http://localhost:3000/'),
    'http://localhost:3000/',
  );
  assert.match(
    sanitizeAppUrl(
      'https://app.chefvision.pl/success?session_id={CHECKOUT_SESSION_ID}',
      'http://localhost:3000/',
    ),
    /app\.chefvision\.pl/,
  );
});

await check('browser calls from another site are rejected', () => {
  assert.equal(originAllowed({ headers: { origin: 'https://evil.example' } }), false);
  assert.equal(originAllowed({ headers: { origin: 'https://app.chefvision.pl' } }), true);
  assert.equal(originAllowed({ headers: {} }), true);
  assert.equal(isAllowedAppHost(new URL('http://localhost:3000')), true);
  assert.equal(isAllowedAppHost(new URL('http://evil.example')), false);
});

loadEnvFile();

await check('anonymous client cannot read restaurant secrets', async () => {
  const url = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error('brak klucza anonimowego — pominięto sprawdzenie na żywo');
  }
  const client = createClient(url, key, { auth: { persistSession: false } });

  const secrets = await client.from('profiles').select('email').limit(1);
  assert.equal(secrets.data, null);
  assert.ok(secrets.error, 'anonimowy odczyt e-maili powinien się nie udać');
  assert.notEqual(secrets.error.message, 'TypeError: fetch failed');
  assert.match(secrets.error.message, /permission|42501|denied|policy/i);

  const webhook = await client.from('profiles').select('discord_waiter_webhook_url').limit(1);
  assert.equal(webhook.data, null);
  assert.ok(webhook.error, 'anonimowy odczyt webhooka kelnera powinien się nie udać');
  assert.match(webhook.error.message, /permission|42501|denied|policy/i);

  const pin = await client.from('profiles').select('waiter_pin_hash').limit(1);
  assert.equal(pin.data, null);
  assert.ok(pin.error, 'anonimowy odczyt PIN-u kelnera powinien się nie udać');
  assert.match(pin.error.message, /permission|42501|denied|policy/i);

  const stripe = await client.from('profiles').select('stripe_customer_id').limit(1);
  assert.equal(stripe.data, null);
  assert.ok(stripe.error, 'anonimowy odczyt danych Stripe powinien się nie udać');
  assert.match(stripe.error.message, /permission|42501|denied|policy/i);

  const menu = await client.from('menu_profiles').select('id, restaurant_name, logo_url').limit(1);
  assert.equal(menu.error, null);
  assert.ok(Array.isArray(menu.data));
  if (menu.data[0]) {
    assert.equal(Object.hasOwn(menu.data[0], 'email'), false);
    assert.equal(Object.hasOwn(menu.data[0], 'discord_waiter_webhook_url'), false);
  }

  const hiddenOnView = await client.from('menu_profiles').select('email').limit(1);
  assert.ok(hiddenOnView.error, 'widok menu nie może mieć kolumny email');
});

if (failed) {
  console.error(`${failed} test(s) failed`);
  process.exit(1);
}
console.log('security guards ok');
