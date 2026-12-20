// Test automatycznych postów bez bazy i bez OpenAI (atrapy w pamięci).
// Uruchom: npm run test:posts
import assert from 'assert';
import { setSupabaseAdminForTests } from '../lib/stripe/supabaseAdmin.js';
import {
  buildPostFacts,
  buildPostMessages,
  handleDishPosts,
  parsePostResponse,
  setDishPostsAiForTests,
  startOfMonthIso,
} from '../lib/dishPosts.js';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const DISH = '33333333-3333-4333-8333-333333333333';
const DISH_OTHER = '55555555-5555-4555-8555-555555555555';

function makeDb({ plan = 'premium' } = {}) {
  const tables = {
    profiles: [{ id: CLIENT, plan, subscription_status: plan, restaurant_name: 'Bistro Test' }],
    dishes: [
      {
        id: DISH, userId: CLIENT, name: 'Pierogi ruskie', imageUrl: 'https://x/p.jpg',
        description: 'Z cebulką', ingredients: ['ziemniaki', 'twaróg'], menu_price: '32', menu_price_currency: 'PLN',
      },
      { id: DISH_OTHER, userId: OTHER, name: 'Cudze', imageUrl: 'https://x/c.jpg', ingredients: [] },
    ],
    dish_posts: [],
  };
  function query(table) {
    const filters = [];
    let op = 'select';
    let payload = null;
    let countMode = false;
    const api = {
      select(_c, opts) { if (opts?.count) countMode = true; return api; },
      insert(row) { op = 'insert'; payload = row; return api; },
      eq(k, v) { filters.push((r) => r[k] === v); return api; },
      gte(k, v) { filters.push((r) => r[k] >= v); return api; },
      maybeSingle() { return run().then((r) => ({ data: r.data?.[0] ?? null, error: r.error })); },
      then(res, rej) { return run().then(res, rej); },
    };
    async function run() {
      if (op === 'insert') {
        tables[table].push({ created_at: new Date().toISOString(), ...payload });
        return { data: null, error: null };
      }
      const out = tables[table].filter((r) => filters.every((f) => f(r)));
      if (countMode) return { data: null, count: out.length, error: null };
      return { data: out, error: null };
    }
    return api;
  }
  return {
    tables,
    from: query,
    auth: {
      async getUser(token) {
        return token === 'client-token'
          ? { data: { user: { id: CLIENT } }, error: null }
          : { data: { user: null }, error: { message: 'bad' } };
      },
    },
  };
}

const GOOD = JSON.stringify({
  caption: 'Pierogi ruskie z cebulką czekają na Ciebie. Wpadnij do Bistro Test!',
  hashtags: ['pierogi', '#Bistro Test', '#pierogi', '#obiad!'],
});
let lastMessages = null;
setDishPostsAiForTests(async (messages) => { lastMessages = messages; return GOOD; });

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`OK  ${name}`); } catch (err) { failed += 1; console.error(`FAIL ${name}:`, err.message); }
}
const AUTH = 'Bearer client-token';
const post = (body) => handleDishPosts({ method: 'POST', authorization: AUTH, body });

await check('bez tokenu → 401', async () => {
  setSupabaseAdminForTests(makeDb());
  assert.strictEqual((await handleDishPosts({ method: 'GET', authorization: '' })).status, 401);
});

await check('Premium dostaje tekst + hashtagi, wpis liczy się do limitu', async () => {
  const db = makeDb();
  setSupabaseAdminForTests(db);
  const r = await post({ dishId: DISH, style: 'luz' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.caption, /Pierogi ruskie/);
  assert.deepStrictEqual(r.body.hashtags, ['#pierogi', '#BistroTest', '#obiad']);
  assert.strictEqual(r.body.text, `${r.body.caption}\n\n#pierogi #BistroTest #obiad`);
  assert.strictEqual(r.body.restaurantName, 'Bistro Test');
  assert.strictEqual(r.body.remaining, 29);
  assert.strictEqual(db.tables.dish_posts.length, 1);
  assert.strictEqual(db.tables.dish_posts[0].style, 'luz');
});

await check('Start/trial → 403, GET canCreate=false', async () => {
  for (const plan of ['start', 'trial', 'free']) {
    setSupabaseAdminForTests(makeDb({ plan }));
    assert.strictEqual((await post({ dishId: DISH, style: 'luz' })).status, 403, plan);
    const g = await handleDishPosts({ method: 'GET', authorization: AUTH });
    assert.strictEqual(g.body.canCreate, false, plan);
  }
});

await check('walidacja: styl, promocja bez opisu, cudze danie', async () => {
  setSupabaseAdminForTests(makeDb());
  assert.strictEqual((await post({ dishId: DISH, style: 'disco' })).status, 400);
  assert.strictEqual((await post({ dishId: DISH, style: 'promocja' })).status, 400);
  assert.strictEqual((await post({ dishId: DISH_OTHER, style: 'luz' })).status, 404);
  assert.strictEqual((await post({ dishId: 'x', style: 'luz' })).status, 400);
});

await check('cena trafia do AI tylko gdy showPrice; oferta tylko w stylu promocja', async () => {
  setSupabaseAdminForTests(makeDb());
  await post({ dishId: DISH, style: 'elegancki', promo: '-20%' });
  let facts = JSON.parse(lastMessages[1].content.split('DANE:\n')[1]);
  assert.strictEqual(facts.cena, null);
  assert.strictEqual(facts.oferta, null);
  await post({ dishId: DISH, style: 'promocja', promo: '-20% w poniedziałki', showPrice: true });
  facts = JSON.parse(lastMessages[1].content.split('DANE:\n')[1]);
  assert.strictEqual(facts.cena, '32 PLN');
  assert.strictEqual(facts.oferta, '-20% w poniedziałki');
  assert.match(lastMessages[0].content, /WYŁĄCZNIE faktów/);
});

await check('limit 30; zeszły miesiąc się nie liczy', async () => {
  const db = makeDb();
  setSupabaseAdminForTests(db);
  const old = new Date(Date.parse(startOfMonthIso()) - 86400000).toISOString();
  db.tables.dish_posts.push({ user_id: CLIENT, created_at: old });
  for (let i = 0; i < 29; i++) db.tables.dish_posts.push({ user_id: CLIENT, created_at: new Date().toISOString() });
  assert.strictEqual((await post({ dishId: DISH, style: 'luz' })).status, 200);
  const r = await post({ dishId: DISH, style: 'luz' });
  assert.strictEqual(r.status, 429);
  assert.strictEqual(r.body.remaining, 0);
});

await check('zła odpowiedź AI → 502 i nic nie zużywa limitu (z jedną ponowną próbą)', async () => {
  const db = makeDb();
  setSupabaseAdminForTests(db);
  let calls = 0;
  setDishPostsAiForTests(async () => { calls += 1; return 'to nie json'; });
  const r = await post({ dishId: DISH, style: 'luz' });
  assert.strictEqual(r.status, 502);
  assert.strictEqual(calls, 2);
  assert.strictEqual(db.tables.dish_posts.length, 0);
  setDishPostsAiForTests(async (m) => { lastMessages = m; return GOOD; });
});

await check('parsePostResponse: płot ```json, za krótki tekst', async () => {
  assert.ok(parsePostResponse('```json\n' + GOOD + '\n```'));
  assert.strictEqual(parsePostResponse(JSON.stringify({ caption: 'krótko', hashtags: [] })), null);
});

await check('buildPostFacts nie przepuszcza ceny bez zgody', async () => {
  const f = buildPostFacts({ dish: { name: 'X', menu_price: '10' }, restaurantName: 'R', showPrice: false, promo: null });
  assert.strictEqual(f.cena, null);
  const msgs = buildPostMessages({ facts: f, style: 'danie_dnia' });
  assert.match(msgs[1].content, /dziś/);
});

setSupabaseAdminForTests(null);
setDishPostsAiForTests(null);
if (failed) { console.error(`\n${failed} test(ów) nie przeszło`); process.exit(1); }
console.log('\nWszystkie testy postów przeszły.');
