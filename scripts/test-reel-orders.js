// Test zleceń rolek bez prawdziwej bazy: atrapa Supabase w pamięci.
// Uruchom: npm run test:reels
import assert from 'assert';
import { setSupabaseAdminForTests } from '../lib/stripe/supabaseAdmin.js';
import { addBusinessDays, buildReelOrderMessage, handleReelOrders, startOfMonthIso } from '../lib/reelOrders.js';

process.env.DISCORD_WEBHOOK_URL = ''; // bez prawdziwych powiadomień

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const DISH = '33333333-3333-4333-8333-333333333333';
const DISH_NO_PHOTO = '44444444-4444-4444-8444-444444444444';
const DISH_OTHER = '55555555-5555-4555-8555-555555555555';
const DISH_2 = '66666666-6666-4666-8666-666666666666';

function makeDb({ plan = 'premium' } = {}) {
  const tables = {
    profiles: [
      { id: CLIENT, plan, subscription_status: plan, restaurant_name: 'Bistro Test', email: 'k@example.com' },
    ],
    dishes: [
      { id: DISH, userId: CLIENT, name: 'Pierogi ruskie', imageUrl: 'https://x/p.jpg', description: 'Z cebulką', ingredients: ['ziemniaki', 'twaróg'], menu_price: '32', menu_price_currency: 'PLN' },
      { id: DISH_NO_PHOTO, userId: CLIENT, name: 'Zupa', imageUrl: '', ingredients: [] },
      { id: DISH_OTHER, userId: OTHER, name: 'Cudze', imageUrl: 'https://x/c.jpg', ingredients: [] },
      { id: DISH_2, userId: CLIENT, name: 'Schabowy', imageUrl: 'https://x/s.jpg', ingredients: [] },
    ],
    reel_orders: [],
  };
  let nextId = 1;

  function query(table) {
    const filters = [];
    let op = 'select';
    let payload = null;
    let countMode = false;
    let limitN = null;
    const api = {
      select(_cols, opts) {
        if (op !== 'insert') op = 'select';
        if (opts?.count) countMode = true;
        return api;
      },
      insert(row) { op = 'insert'; payload = row; return api; },
      eq(k, v) { filters.push((r) => r[k] === v); return api; },
      neq(k, v) { filters.push((r) => r[k] !== v); return api; },
      gte(k, v) { filters.push((r) => r[k] >= v); return api; },
      order() { return api; },
      limit(n) { limitN = n; return api; },
      maybeSingle() { return run().then((r) => ({ data: r.data?.[0] ?? null, error: r.error })); },
      single() { return run().then((r) => ({ data: r.data?.[0] ?? null, error: r.error })); },
      then(resolve, reject) { return run().then(resolve, reject); },
    };
    async function run() {
      const rows = tables[table];
      if (op === 'insert') {
        const open = rows.find(
          (r) => r.client_user_id === payload.client_user_id && r.dish_id === payload.dish_id &&
            (r.status === 'requested' || r.status === 'in_progress'),
        );
        if (open) return { data: null, error: { code: '23505', message: 'duplicate' } };
        const row = {
          id: `order-${nextId++}`,
          status: 'requested',
          video_path: null,
          caption: null,
          completed_at: null,
          created_at: new Date().toISOString(),
          ...payload,
        };
        rows.push(row);
        return { data: [row], error: null };
      }
      let out = rows.filter((r) => filters.every((f) => f(r)));
      if (countMode) return { data: null, count: out.length, error: null };
      if (limitN != null) out = out.slice(0, limitN);
      return { data: out, error: null };
    }
    return api;
  }

  return {
    tables,
    from: query,
    auth: {
      async getUser(token) {
        if (token === 'client-token') return { data: { user: { id: CLIENT, email: 'k@example.com' } }, error: null };
        return { data: { user: null }, error: { message: 'bad token' } };
      },
    },
  };
}

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`OK  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}:`, err.message);
  }
}

const AUTH = 'Bearer client-token';
const post = (dishId) => handleReelOrders({ method: 'POST', authorization: AUTH, body: { dishId } });

await check('bez tokenu → 401', async () => {
  setSupabaseAdminForTests(makeDb());
  const r = await handleReelOrders({ method: 'GET', authorization: '' });
  assert.strictEqual(r.status, 401);
  const r2 = await handleReelOrders({ method: 'GET', authorization: 'Bearer zly' });
  assert.strictEqual(r2.status, 401);
});

await check('Premium zamawia rolkę → zapis ze zdjęciem stanu dania', async () => {
  const db = makeDb();
  setSupabaseAdminForTests(db);
  const r = await post(DISH);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.remaining, 3);
  const row = db.tables.reel_orders[0];
  assert.strictEqual(row.dish_name, 'Pierogi ruskie');
  assert.strictEqual(row.dish_image_url, 'https://x/p.jpg');
  assert.deepStrictEqual(row.dish_ingredients, ['ziemniaki', 'twaróg']);
  assert.strictEqual(row.dish_price, '32 PLN');
  assert.strictEqual(row.client_user_id, CLIENT);
});

await check('plan Start / trial → 403, GET mówi canOrder=false', async () => {
  for (const plan of ['start', 'trial', 'free']) {
    setSupabaseAdminForTests(makeDb({ plan }));
    const r = await post(DISH);
    assert.strictEqual(r.status, 403, plan);
    const g = await handleReelOrders({ method: 'GET', authorization: AUTH });
    assert.strictEqual(g.body.canOrder, false, plan);
  }
});

await check('cudze danie, brak zdjęcia, zły id', async () => {
  setSupabaseAdminForTests(makeDb());
  assert.strictEqual((await post(DISH_OTHER)).status, 404);
  assert.strictEqual((await post(DISH_NO_PHOTO)).status, 400);
  assert.strictEqual((await post('nie-uuid')).status, 400);
});

await check('drugie otwarte zlecenie tego samego dania → 409', async () => {
  setSupabaseAdminForTests(makeDb());
  assert.strictEqual((await post(DISH)).status, 200);
  assert.strictEqual((await post(DISH)).status, 409);
});

await check('limit 4 w miesiącu; anulowane i zeszłomiesięczne się nie liczą', async () => {
  const db = makeDb();
  setSupabaseAdminForTests(db);
  const old = new Date(Date.parse(startOfMonthIso()) - 86400000).toISOString();
  db.tables.reel_orders.push(
    { id: 'old', client_user_id: CLIENT, dish_id: DISH, status: 'done', created_at: old, dish_name: 'x' },
    { id: 'c', client_user_id: CLIENT, dish_id: DISH, status: 'cancelled', created_at: new Date().toISOString(), dish_name: 'x' },
  );
  // 3 gotowe w tym miesiącu + 1 nowe = 4
  for (let i = 0; i < 3; i++) {
    db.tables.reel_orders.push({ id: `d${i}`, client_user_id: CLIENT, dish_id: DISH_2, status: 'done', created_at: new Date().toISOString(), dish_name: 'x' });
  }
  const r = await post(DISH);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.remaining, 0);
  const r2 = await post(DISH_2);
  assert.strictEqual(r2.status, 429);
  const g = await handleReelOrders({ method: 'GET', authorization: AUTH });
  assert.strictEqual(g.body.used, 4);
  assert.strictEqual(g.body.remaining, 0);
  assert.strictEqual(g.body.orders.length, 6);
});

await check('uwagi i klimat trafiają do zlecenia, termin = 2 dni robocze', async () => {
  const db = makeDb();
  setSupabaseAdminForTests(db);
  const r = await handleReelOrders({
    method: 'POST',
    authorization: AUTH,
    body: { dishId: DISH, note: '  Nowość <b>w karcie</b>,\n do końca grudnia  ', mood: 'energiczna' },
  });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const row = db.tables.reel_orders[0];
  assert.strictEqual(row.client_note, 'Nowość w karcie, do końca grudnia');
  assert.strictEqual(row.mood, 'energiczna');
  assert.ok(row.due_at && Date.parse(row.due_at) > Date.now() + 47 * 3600 * 1000);
  assert.strictEqual(r.body.order.note, 'Nowość w karcie, do końca grudnia');
  assert.strictEqual(r.body.order.mood, 'energiczna');
});

await check('uwagi przycięte do 200 znaków, zły klimat → 400, brak klimatu → null', async () => {
  const db = makeDb();
  setSupabaseAdminForTests(db);
  const bad = await handleReelOrders({ method: 'POST', authorization: AUTH, body: { dishId: DISH, mood: 'disco' } });
  assert.strictEqual(bad.status, 400);
  const ok = await handleReelOrders({ method: 'POST', authorization: AUTH, body: { dishId: DISH, note: 'x'.repeat(500) } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(db.tables.reel_orders[0].client_note.length, 200);
  assert.strictEqual(db.tables.reel_orders[0].mood, null);
});

await check('dni robocze pomijają weekend (czas polski)', async () => {
  const iso = (s) => addBusinessDays(new Date(s), 2).toISOString();
  // pon 12:00 → śr 12:00
  assert.strictEqual(iso('2026-12-07T11:00:00Z'), '2026-12-09T11:00:00.000Z');
  // pt 20:00 → wt 20:00
  assert.strictEqual(iso('2026-12-11T19:00:00Z'), '2026-12-15T19:00:00.000Z');
  // sob 10:00 → wt 10:00
  assert.strictEqual(iso('2026-12-12T09:00:00Z'), '2026-12-15T09:00:00.000Z');
  // czw 23:30 czasu PL (22:30 UTC) → pon 23:30 PL
  assert.strictEqual(iso('2026-12-10T22:30:00Z'), '2026-12-14T22:30:00.000Z');
});

await check('wiadomość na Discord', async () => {
  const msg = buildReelOrderMessage({
    restaurantName: 'Bistro', email: 'k@example.com', dishName: 'Pierogi', used: 2, limit: 4,
    note: 'nowość', mood: 'spokojna', dueAt: '2026-12-15T19:00:00Z',
  });
  assert.match(msg, /ROLKA/);
  assert.match(msg, /Danie: Pierogi/);
  assert.match(msg, /2\/4/);
  assert.match(msg, /Klimat: spokojna/);
  assert.match(msg, /Co podkreślić: nowość/);
  assert.match(msg, /Termin: .*15\.12.*20:00/);
});

setSupabaseAdminForTests(null);
if (failed) {
  console.error(`\n${failed} test(ów) nie przeszło`);
  process.exit(1);
}
console.log('\nWszystkie testy rolek przeszły.');
