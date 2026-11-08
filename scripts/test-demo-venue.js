import assert from 'node:assert/strict';
import { CLAIM_NEXT, handleDemoVenues } from '../lib/demoVenue.js';
import { staffMayTranslateDemoDish } from '../lib/translate/demoAccess.js';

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

const STAFF_ID = 'staff-1';
const VENUE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function mockAdmin({
  role = 'admin',
  profile = null,
  venues = [],
  columnMissing = false,
} = {}) {
  const calls = { createUser: 0, updateUser: 0, deleteUser: 0, upserts: [], updates: [] };
  const missing = { message: 'column demo_venue does not exist' };
  const admin = {
    auth: {
      admin: {
        createUser: async () => {
          calls.createUser += 1;
          return { data: { user: { id: VENUE_ID } }, error: null };
        },
        deleteUser: async () => {
          calls.deleteUser += 1;
          return { data: {}, error: null };
        },
        updateUserById: async (_id, patch) => {
          calls.updateUser += 1;
          calls.lastEmail = patch.email;
          if (patch.email === 'taken@hotel.pl') {
            return {
              data: { user: null },
              error: { message: 'A user with this email address has already been registered' },
            };
          }
          return { data: { user: { id: VENUE_ID } }, error: null };
        },
      },
    },
    from() {
      const ctx = { filters: {}, op: 'select', patch: null };
      const chain = {
        select() {
          return chain;
        },
        eq(col, val) {
          ctx.filters[col] = val;
          if (ctx.op === 'update') {
            calls.updates.push({ id: val, patch: ctx.patch });
            return Promise.resolve({ error: columnMissing ? missing : null });
          }
          return chain;
        },
        ilike(_col, val) {
          ctx.ilike = String(val).toLowerCase();
          return chain;
        },
        upsert(row) {
          calls.upserts.push(row);
          if (columnMissing) return Promise.resolve({ error: missing });
          return Promise.resolve({ error: null });
        },
        update(patch) {
          ctx.op = 'update';
          ctx.patch = patch;
          return chain;
        },
        maybeSingle: async () => {
          if (columnMissing && ctx.filters.id === VENUE_ID) return { data: null, error: missing };
          if (ctx.ilike === 'taken@hotel.pl') return { data: { id: 'other-user' }, error: null };
          if (ctx.ilike) return { data: null, error: null };
          if (ctx.filters.id === STAFF_ID) return { data: { platform_role: role }, error: null };
          if (ctx.filters.id === VENUE_ID) return { data: profile, error: null };
          return { data: null, error: null };
        },
        then(resolve, reject) {
          try {
            if (columnMissing) resolve({ data: null, error: missing });
            else resolve({ data: venues, error: null });
          } catch (err) {
            reject(err);
          }
        },
      };
      return chain;
    },
  };
  return { admin, calls };
}

const depsFor = (admin) => ({
  verifyToken: async (header) => (header ? { id: STAFF_ID } : null),
  getAdmin: () => admin,
  rateLimitOk: () => true,
});

check('only staff translate dishes on a demo venue', () => {
  assert.equal(staffMayTranslateDemoDish({ callerRole: 'admin', ownerIsDemoVenue: true }), true);
  assert.equal(staffMayTranslateDemoDish({ callerRole: 'staff', ownerIsDemoVenue: true }), true);
  assert.equal(staffMayTranslateDemoDish({ callerRole: 'user', ownerIsDemoVenue: true }), false);
  assert.equal(staffMayTranslateDemoDish({ callerRole: 'admin', ownerIsDemoVenue: false }), false);
});

await checkAsync('staff creates a demo venue without a client email', async () => {
  const { admin, calls } = mockAdmin();
  const result = await handleDemoVenues({
    method: 'POST',
    authorization: 'Bearer staff',
    body: { venueName: 'Hotel Marina' },
    deps: depsFor(admin),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.venue.name, 'Hotel Marina');
  assert.equal(result.body.venue.email, null);
  assert.equal(result.body.venue.claimed, false);
  assert.equal(result.body.venue.menuPath, `/menu/${VENUE_ID}`);
  assert.equal(calls.createUser, 1);
  assert.equal(calls.upserts[0].demo_venue, true);
  assert.equal(calls.upserts[0].subscription_status, 'trial');
  assert.equal(calls.upserts[0].demo_claimed_at, null);
});

await checkAsync('lists demo venues for staff', async () => {
  const { admin } = mockAdmin({
    venues: [
      {
        id: VENUE_ID,
        restaurant_name: 'Hotel Marina',
        email: 'demo+abc@chefvision.invalid',
        demo_claimed_at: null,
      },
    ],
  });
  const result = await handleDemoVenues({
    method: 'GET',
    authorization: 'Bearer staff',
    deps: depsFor(admin),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.venues[0].name, 'Hotel Marina');
  assert.equal(result.body.venues[0].email, null);
});

await checkAsync('claim attaches the owner email and points at the existing price page', async () => {
  const { admin, calls } = mockAdmin({
    profile: {
      id: VENUE_ID,
      demo_venue: true,
      demo_claimed_at: null,
      stripe_subscription_id: null,
      email: 'demo+abc@chefvision.invalid',
    },
  });
  const result = await handleDemoVenues({
    method: 'POST',
    authorization: '',
    query: { op: 'claim' },
    body: { userId: VENUE_ID, email: 'wlasciciel@hotel.pl' },
    req: { ip: '203.0.113.8' },
    deps: depsFor(admin),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.email, 'wlasciciel@hotel.pl');
  assert.equal(result.body.next, CLAIM_NEXT);
  assert.equal(result.body.next, 'cennik');
  assert.equal(result.body.url, undefined);
  assert.equal(result.body.coupon, undefined);
  assert.equal(calls.lastEmail, 'wlasciciel@hotel.pl');
  assert.equal(calls.updates[0].patch.email, 'wlasciciel@hotel.pl');
  assert.ok(calls.updates[0].patch.demo_claimed_at);
});

await checkAsync('claim refuses an email that already has an account', async () => {
  const { admin } = mockAdmin({
    profile: {
      id: VENUE_ID,
      demo_venue: true,
      demo_claimed_at: null,
      stripe_subscription_id: null,
      email: 'demo+abc@chefvision.invalid',
    },
  });
  const result = await handleDemoVenues({
    method: 'POST',
    query: { op: 'claim' },
    body: { userId: VENUE_ID, email: 'taken@hotel.pl' },
    req: { ip: '203.0.113.9' },
    deps: depsFor(admin),
  });
  assert.equal(result.status, 409);
});

await checkAsync('claim refuses a venue that already pays', async () => {
  const { admin } = mockAdmin({
    profile: {
      id: VENUE_ID,
      demo_venue: true,
      demo_claimed_at: '2026-11-01T00:00:00.000Z',
      stripe_subscription_id: 'sub_123',
      email: 'wlasciciel@hotel.pl',
    },
  });
  const result = await handleDemoVenues({
    method: 'POST',
    query: { op: 'claim' },
    body: { userId: VENUE_ID, email: 'wlasciciel@hotel.pl' },
    req: { ip: '203.0.113.10' },
    deps: depsFor(admin),
  });
  assert.equal(result.status, 409);
});

await checkAsync('staff can reset a claim that has not been paid', async () => {
  const { admin, calls } = mockAdmin({
    profile: {
      id: VENUE_ID,
      demo_venue: true,
      restaurant_name: 'Hotel Marina',
      demo_claimed_at: '2026-11-01T00:00:00.000Z',
      stripe_subscription_id: null,
    },
  });
  const result = await handleDemoVenues({
    method: 'POST',
    authorization: 'Bearer staff',
    query: { op: 'reset' },
    body: { userId: VENUE_ID },
    deps: depsFor(admin),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.venue.claimed, false);
  assert.equal(calls.updates[0].patch.demo_claimed_at, null);
});

await checkAsync('a regular user cannot create a demo venue', async () => {
  const { admin } = mockAdmin({ role: 'user' });
  const result = await handleDemoVenues({
    method: 'POST',
    authorization: 'Bearer user',
    body: { venueName: 'Hotel Marina' },
    deps: depsFor(admin),
  });
  assert.equal(result.status, 403);
});

await checkAsync('missing SQL columns return the migration hint', async () => {
  const { admin, calls } = mockAdmin({ columnMissing: true });
  const result = await handleDemoVenues({
    method: 'POST',
    authorization: 'Bearer staff',
    body: { venueName: 'Hotel Marina' },
    deps: depsFor(admin),
  });
  assert.equal(result.status, 503);
  assert.match(result.body.error, /demo_venues\.sql/);
  assert.equal(calls.deleteUser, 1);
});

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\ndemo venue tests passed');
