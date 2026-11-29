import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chargeOneAiToken, imageRequestConsumesToken } from '../lib/aiTokenCharge.js';
import { PUBLIC_MENU_PROFILE_COLUMNS, SENSITIVE_PROFILE_COLUMNS } from '../lib/publicMenuProfile.js';
import {
  memoryConsume,
  rateBucket,
  resetMemoryRateLimits,
} from '../lib/rateLimitStore.js';
import { safeAppUrl } from '../lib/safeAppUrl.js';
import { handleCreateBillingPortalSession } from '../api/create-billing-portal-session.js';
import { handleCreateCheckoutSession } from '../api/create-checkout-session.js';
import { canUseWaiterCall, isLifetimeProfile } from '../utils/tokens.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`OK  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}:`, err.message);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    console.log(`OK  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}:`, err.message);
  }
}

check('image generation including backdrop spends a token', () => {
  for (const type of ['dish', 'enhance', 'backdrop', 'other', undefined]) {
    assert.equal(imageRequestConsumesToken(type), true);
  }
});

check('public menu lifetime flag does not need a Stripe id', () => {
  const row = { plan: 'start', is_lifetime: true };
  assert.equal(isLifetimeProfile(row), true);
  assert.equal(canUseWaiterCall(row), true);
  assert.equal(isLifetimeProfile({ plan: 'premium', is_lifetime: false }), false);
});

check('rate limit bucket hides the raw address', () => {
  const bucket = rateBucket('promo-signup-email:venue:gosc@example.com');
  assert.equal(bucket.includes('example.com'), false);
  assert.equal(bucket.includes('@'), false);
  assert.equal(bucket.length, 64);
});

check('memory rate limit resets after the window', () => {
  resetMemoryRateLimits();
  assert.equal(memoryConsume('b', 1000, 1, 0), true);
  assert.equal(memoryConsume('b', 1000, 1, 500), false);
  assert.equal(memoryConsume('b', 1000, 1, 1000), true);
  resetMemoryRateLimits();
});

check('return urls stay on the app', () => {
  const ok = 'https://app.chefvision.pl/success?session_id={CHECKOUT_SESSION_ID}';
  assert.equal(safeAppUrl(ok, 'http://localhost:3000/'), ok);
  assert.equal(safeAppUrl('https://evil.example/phish', 'http://localhost:3000/'), 'http://localhost:3000/');
  assert.equal(safeAppUrl('javascript:alert(1)', 'http://localhost:3000/'), 'http://localhost:3000/');
});

check('sql locks plan, tokens and role and hides sensitive profile columns', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase/security_lockdown.sql'), 'utf8');
  const profiles = fs.readFileSync(path.join(root, 'supabase/profiles.sql'), 'utf8');
  assert.match(sql, /protect_profile_privileged_columns/);
  for (const column of ['plan', 'trial_tokens', 'subscription_tokens', 'extra_tokens', 'platform_role', 'stripe_customer_id']) {
    assert.match(sql, new RegExp(`'${column}'`));
  }
  assert.doesNotMatch(profiles, /using \(true\)/);
  assert.match(sql, /drop policy if exists "profiles_select_public_menu"/);

  const viewStart = sql.indexOf('create or replace view public.public_menu_profiles');
  const viewEnd = sql.indexOf('from public.profiles;', viewStart);
  const view = sql.slice(viewStart, viewEnd);
  assert.ok(viewStart > 0 && viewEnd > viewStart);
  for (const column of PUBLIC_MENU_PROFILE_COLUMNS) {
    assert.match(view, new RegExp(`\\b${column}\\b`));
  }
  for (const column of SENSITIVE_PROFILE_COLUMNS) {
    if (column === 'stripe_subscription_id' || column === 'stripe_subscription_status') {
      assert.doesNotMatch(view, new RegExp(`^\\s*${column}\\s*,?\\s*$`, 'm'));
      continue;
    }
    assert.equal(view.includes(column), false, column);
  }
  assert.match(sql, /storage_object_is_own/);
  assert.match(sql, /consume_rate_limit/);
  assert.match(sql, /own_folder_delete_media/);
});

function profileQuery(readRow, writeRow) {
  const chain = {
    select() { return chain; },
    eq() { return chain; },
    gte() { return chain; },
    single: async () => ({ data: readRow, error: null }),
    maybeSingle: async () => ({ data: writeRow, error: null }),
  };
  return {
    from() {
      return {
        select() { return chain; },
        update() { return chain; },
      };
    },
  };
}

await checkAsync('token charge rejects a write that did not decrease the balance', async () => {
  const row = {
    id: 'u1',
    plan: 'trial',
    subscription_status: 'trial',
    trial_tokens: 4,
    ai_credits: 4,
    trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    subscription_tokens: 0,
    extra_tokens: 0,
  };
  const blocked = await chargeOneAiToken(profileQuery(row, row), 'u1');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 503);

  const spent = await chargeOneAiToken(
    profileQuery(row, { ...row, trial_tokens: 3, ai_credits: 3 }),
    'u1',
  );
  assert.equal(spent.ok, true);
  assert.equal(spent.debit.column, 'trial_tokens');
  assert.equal(spent.profile.trial_tokens, 3);
});

await checkAsync('checkout and billing use the session user, not a passed id', async () => {
  const verifyToken = async (header) => (header ? { id: 'user-1' } : null);
  const missing = await handleCreateCheckoutSession(
    { headers: {}, body: { userId: 'user-1', planType: 'premium' } },
    { verifyToken },
  );
  assert.equal(missing.status, 401);

  const mismatch = await handleCreateCheckoutSession(
    { headers: { authorization: 'Bearer t' }, body: { userId: 'user-2', planType: 'premium' } },
    { verifyToken },
  );
  assert.equal(mismatch.status, 403);

  let chargedUser = null;
  const ok = await handleCreateCheckoutSession(
    {
      headers: { authorization: 'Bearer t' },
      body: {
        userId: 'user-1',
        planType: 'premium',
        successUrl: 'https://evil.example/steal',
        cancelUrl: 'https://app.chefvision.pl/#/cennik',
      },
    },
    {
      verifyToken,
      stripe: {},
      createCheckoutSession: async (args) => {
        chargedUser = args.userId;
        assert.equal(args.successUrl.includes('evil.example'), false);
        assert.match(args.cancelUrl, /chefvision\.pl/);
        return { ok: true, status: 200, url: 'https://checkout.stripe.test/session' };
      },
    },
  );
  assert.equal(ok.status, 200);
  assert.equal(chargedUser, 'user-1');

  const portal = await handleCreateBillingPortalSession(
    { headers: { authorization: 'Bearer t' }, body: { userId: 'someone-else' } },
    { verifyToken },
  );
  assert.equal(portal.status, 403);
});

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nsecurity lockdown tests passed');
