import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BF_COUPONS,
  BF_FLYER_COPY,
  BF_FLYER_COUPON_ENV,
  BF_MENU_COPY,
  BF_MENU_COUPON_ENV,
  BF_PREMIUM_COPY,
  BF_PREMIUM_COUPON_ENV,
  BLACK_FRIDAY_END,
  BLACK_FRIDAY_START,
  applyCouponGrosze,
  blackFridayPricingView,
  couponMatchesSpec,
  formatZlAmount,
  isBlackFridayWindow,
  quoteCheckout,
  warsawWallTimeToUtc,
} from '../lib/blackFriday.js';
import { CHECKOUT_PRICE_SPEC } from '../lib/pricingCatalog.js';
import { createCheckoutSession } from '../lib/stripe/createCheckoutSession.js';

const BEFORE = warsawWallTimeToUtc(2026, 11, 5, 23, 59, 59, 999);
const DURING = warsawWallTimeToUtc(2026, 11, 18, 12, 0, 0, 0);
const OLD_START = warsawWallTimeToUtc(2026, 11, 27, 0, 0, 0, 0);
const LAST_MINUTE = warsawWallTimeToUtc(2026, 11, 30, 23, 59, 30, 0);
const AFTER = warsawWallTimeToUtc(2026, 12, 1, 0, 0, 0, 0);

const PRICE_ENV = {
  premium: ['STRIPE_PRICE_ID', 'price_premium_89', 8900, 'month'],
  start: ['STRIPE_START_PRICE_ID', 'price_start_49', 4900, 'month'],
  start_annual: ['STRIPE_START_ANNUAL_PRICE_ID', 'price_start_year_490', 49000, 'year'],
  annual: ['STRIPE_ANNUAL_PRICE_ID', 'price_annual_790', 79000, 'year'],
  tokens: ['STRIPE_TOKEN_PACK_PRICE_ID', 'price_tokens_30', 3000, null],
  menu_service: ['STRIPE_MENU_SERVICE_PRICE_ID', 'price_menu_349', 34900, null],
  flyer_service: ['STRIPE_FLYER_SERVICE_PRICE_ID', 'price_flyer_149', 14900, null],
};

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

function fakeStripe() {
  const sessions = [];
  const api = {
    sessions,
    prices: {
      async retrieve(id) {
        const row = Object.values(PRICE_ENV).find((entry) => entry[1] === id);
        if (!row) throw new Error(`unknown price ${id}`);
        return {
          id,
          active: true,
          unit_amount: row[2],
          currency: 'pln',
          recurring: row[3] ? { interval: row[3] } : null,
          product: 'prod_existing',
        };
      },
    },
    coupons: {
      async retrieve(id) {
        if (id === 'bf2026_premium_40pln_3mo') {
          return {
            id,
            valid: true,
            amount_off: 4000,
            currency: 'pln',
            percent_off: null,
            duration: 'repeating',
            duration_in_months: 3,
          };
        }
        if (id === 'bf2026_menu_100pct_once') {
          return {
            id,
            valid: true,
            percent_off: 100,
            amount_off: null,
            duration: 'once',
            duration_in_months: null,
          };
        }
        const spec = Object.values(BF_COUPONS).find((item) => item.id === id);
        if (!spec) {
          const err = new Error(`No such coupon: ${id}`);
          err.code = 'resource_missing';
          err.statusCode = 404;
          throw err;
        }
        return {
          id,
          valid: true,
          percent_off: spec.percent_off,
          amount_off: null,
          duration: spec.duration,
          duration_in_months: spec.duration_in_months ?? null,
        };
      },
    },
    checkout: {
      sessions: {
        async create(params) {
          sessions.push(params);
          return { id: 'cs_test_bf', url: 'https://checkout.stripe.test/c' };
        },
      },
    },
  };
  return api;
}

function duePlnFromSession(params) {
  const priceId = params.line_items[0].price;
  const row = Object.values(PRICE_ENV).find((entry) => entry[1] === priceId);
  assert.ok(row, 'session uses a known list price');
  const couponId = params.discounts?.[0]?.coupon || null;
  assert.ok(!params.discounts || params.discounts.length === 1);
  if (!couponId) return { listGrosze: row[2], duePln: row[2] / 100, coupon: null };
  const coupon = Object.values(BF_COUPONS).find((item) => item.id === couponId);
  assert.ok(coupon, `session coupon ${couponId} is one of the Black Friday coupons`);
  return {
    listGrosze: row[2],
    duePln: applyCouponGrosze(row[2], coupon) / 100,
    coupon,
  };
}

async function openCheckoutRaw(plan, at, envExtra, extraArgs = {}) {
  const stripe = fakeStripe();
  const previous = {};
  const keys = [
    ...Object.values(PRICE_ENV).map((entry) => entry[0]),
    BF_PREMIUM_COUPON_ENV,
    BF_MENU_COUPON_ENV,
    BF_FLYER_COUPON_ENV,
  ];
  for (const key of keys) previous[key] = process.env[key];
  for (const [envKey, priceId] of Object.values(PRICE_ENV)) process.env[envKey] = priceId;
  if (envExtra) {
    for (const [key, value] of Object.entries(envExtra)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  } else {
    delete process.env[BF_PREMIUM_COUPON_ENV];
    delete process.env[BF_MENU_COUPON_ENV];
    delete process.env[BF_FLYER_COUPON_ENV];
  }
  try {
    const result = await createCheckoutSession({
      stripe,
      userId: 'user_test',
      planType: plan,
      now: at,
      ...extraArgs,
    });
    return { stripe, result };
  } finally {
    for (const key of keys) {
      if (previous[key] == null) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

async function openCheckout(plan, at, envExtra, extraArgs) {
  const { stripe, result } = await openCheckoutRaw(plan, at, envExtra, extraArgs);
  assert.strictEqual(result.ok, true, result.error);
  assert.strictEqual(stripe.sessions.length, 1);
  return stripe.sessions[0];
}

check('Warsaw window bounds are 6.11 00:00 through 30.11 23:59:59.999', () => {
  assert.strictEqual(BLACK_FRIDAY_START.toISOString(), '2026-11-05T23:00:00.000Z');
  assert.strictEqual(BLACK_FRIDAY_END.toISOString(), '2026-11-30T22:59:59.999Z');
  assert.strictEqual(isBlackFridayWindow(new Date(BLACK_FRIDAY_START.getTime() - 1)), false);
  assert.strictEqual(isBlackFridayWindow(BEFORE), false);
  assert.strictEqual(isBlackFridayWindow(BLACK_FRIDAY_START), true);
  assert.strictEqual(isBlackFridayWindow(DURING), true);
  assert.strictEqual(isBlackFridayWindow(OLD_START), true);
  assert.strictEqual(isBlackFridayWindow(LAST_MINUTE), true);
  assert.strictEqual(isBlackFridayWindow(BLACK_FRIDAY_END), true);
  assert.strictEqual(isBlackFridayWindow(new Date(BLACK_FRIDAY_END.getTime() + 1)), false);
  assert.strictEqual(isBlackFridayWindow(AFTER), false);
  const summer = warsawWallTimeToUtc(2026, 7, 1, 0, 0, 0, 0);
  assert.strictEqual(summer.toISOString(), '2026-06-30T22:00:00.000Z');
});

check('catalog list prices stay 89 zł and 349 zł', () => {
  assert.strictEqual(CHECKOUT_PRICE_SPEC.premium.amount, 8900);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.menu_service.amount, 34900);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.annual.amount, 79000);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.start.amount, 4900);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.flyer_service.amount, 14900);
});

check('quoted checkout amounts before, during, and after the window', () => {
  for (const at of [BEFORE, AFTER]) {
    const premium = quoteCheckout('premium', at);
    const menu = quoteCheckout('menu_service', at);
    assert.strictEqual(premium.dueNowPln, 89);
    assert.strictEqual(premium.thereafterPln, 89);
    assert.strictEqual(premium.coupon, null);
    assert.strictEqual(menu.dueNowPln, 349);
    assert.strictEqual(menu.coupon, null);
    const flyer = quoteCheckout('flyer_service', at);
    assert.strictEqual(flyer.dueNowPln, 149);
    assert.strictEqual(flyer.coupon, null);
  }

  for (const at of [BLACK_FRIDAY_START, DURING, OLD_START, LAST_MINUTE, BLACK_FRIDAY_END]) {
    const premium = quoteCheckout('premium', at);
    const menu = quoteCheckout('menu_service', at);
    const flyer = quoteCheckout('flyer_service', at);
    assert.strictEqual(premium.listPln, 89);
    assert.strictEqual(premium.dueNowPln, 44.5);
    assert.strictEqual(premium.firstMonths, 3);
    assert.strictEqual(premium.firstMonthsPln, 44.5);
    assert.strictEqual(premium.thereafterPln, 89);
    assert.strictEqual(premium.coupon.percent_off, 50);
    assert.strictEqual(premium.coupon.amount_off, undefined);
    assert.strictEqual(premium.coupon.duration, 'repeating');
    assert.strictEqual(premium.coupon.duration_in_months, 3);
    assert.strictEqual(menu.listPln, 349);
    assert.strictEqual(menu.dueNowPln, 174.5);
    assert.strictEqual(menu.coupon.percent_off, 50);
    assert.strictEqual(menu.coupon.duration, 'once');
    assert.strictEqual(flyer.listPln, 149);
    assert.strictEqual(flyer.dueNowPln, 74.5);
    assert.strictEqual(flyer.coupon.percent_off, 50);
    assert.strictEqual(flyer.coupon.duration, 'once');
    assert.strictEqual(quoteCheckout('annual', at).dueNowPln, 790);
    assert.strictEqual(quoteCheckout('annual', at).coupon, null);
    assert.strictEqual(quoteCheckout('start', at).dueNowPln, 49);
    assert.strictEqual(quoteCheckout('start', at).coupon, null);
    assert.strictEqual(quoteCheckout('start_annual', at).dueNowPln, 490);
    assert.strictEqual(quoteCheckout('start_annual', at).coupon, null);
  }

  assert.strictEqual(quoteCheckout('premium', DURING, { couponConfigured: false }).dueNowPln, 89);
  assert.strictEqual(quoteCheckout('menu_service', DURING, { couponConfigured: false }).dueNowPln, 349);
  assert.strictEqual(quoteCheckout('flyer_service', DURING, { couponConfigured: false }).dueNowPln, 149);
});

check('pricing copy is shown only inside the window', () => {
  assert.strictEqual(BF_PREMIUM_COPY, 'Premium: 44,50 zł/mies. przez 3 miesiące, potem 89 zł');
  assert.strictEqual(BF_MENU_COPY, 'Wdrożenie menu: 174,50 zł zamiast 349 zł (do 30.11)');
  assert.strictEqual(BF_FLYER_COPY, 'Ulotka QR: 74,50 zł zamiast 149 zł (do 30.11)');
  assert.strictEqual(formatZlAmount(44.5), '44,50');
  assert.strictEqual(formatZlAmount(174.5), '174,50');
  assert.strictEqual(formatZlAmount(74.5), '74,50');
  assert.strictEqual(formatZlAmount(89), '89');
  assert.ok(BF_PREMIUM_COPY.includes(formatZlAmount(44.5)));
  assert.ok(BF_COUPONS.premium.name.length <= 40);
  assert.ok(BF_COUPONS.menu_service.name.length <= 40);
  assert.ok(BF_COUPONS.flyer_service.name.length <= 40);

  for (const at of [BEFORE, AFTER]) {
    const view = blackFridayPricingView(at);
    assert.strictEqual(view.active, false);
    assert.strictEqual(view.premiumMonthlyPln, 89);
    assert.strictEqual(view.menuPln, 349);
    assert.strictEqual(view.flyerPln, 149);
    assert.strictEqual(view.premiumYearPln, 790);
    assert.strictEqual(view.premiumLine, null);
    assert.strictEqual(view.menuLine, null);
    assert.strictEqual(view.flyerLine, null);
  }

  const view = blackFridayPricingView(DURING);
  assert.strictEqual(view.active, true);
  assert.strictEqual(view.premiumMonthlyPln, 44.5);
  assert.strictEqual(view.menuPln, 174.5);
  assert.strictEqual(view.flyerPln, 74.5);
  assert.strictEqual(view.premiumYearPln, 790);
  assert.strictEqual(view.startMonthlyPln, 49);
  assert.strictEqual(view.premiumLine, BF_PREMIUM_COPY);
  assert.strictEqual(view.menuLine, BF_MENU_COPY);
  assert.strictEqual(view.flyerLine, BF_FLYER_COPY);
});

check('pricing UI renders the Black Friday lines from the shared view', () => {
  const page = fs.readFileSync(new URL('../components/PricingPage.tsx', import.meta.url), 'utf8');
  const modal = fs.readFileSync(new URL('../components/PremiumUpsellModal.tsx', import.meta.url), 'utf8');
  const settings = fs.readFileSync(new URL('../components/SubscriptionSettings.tsx', import.meta.url), 'utf8');
  const promoBar = fs.readFileSync(new URL('../components/StartPlanPromoBar.tsx', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(page, /blackFridayPricingView/);
  assert.match(page, /blackFriday\.premiumLine/);
  assert.match(page, /blackFriday\.menuLine/);
  assert.match(page, /blackFriday\.premiumMonthlyPln/);
  assert.match(page, /blackFriday\.menuPln/);
  assert.match(page, /blackFriday\.flyerLine/);
  assert.match(page, /blackFriday\.flyerPln/);
  assert.match(page, /formatZlAmount/);
  assert.match(page, /line-through/);
  assert.doesNotMatch(page, /flyerLine\}\.`\}/);
  assert.match(page, /blackFriday\.flyerLine\}\. To płatności jednorazowe/);
  assert.match(page, /Plan roczny zostaje \$\{PRICES_PLN\.premiumYear\} zł/);
  assert.match(modal, /blackFridayPricingView/);
  assert.match(modal, /blackFriday\.premiumLine/);
  assert.match(modal, /blackFriday\.premiumMonthlyPln/);
  assert.match(modal, /line-through/);
  assert.match(settings, /blackFriday\.premiumLine/);
  assert.match(settings, /PRICES_PLN\.premiumYear/);
  assert.match(promoBar, /blackFriday\.premiumLine/);
  assert.match(promoBar, /Plan Start — 49 zł\/mies\./);
  assert.match(app, /isPricingPage && \(session \|\| !isSyncing\)/);
});

check('coupon matcher accepts only the 50% discount', () => {
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 50,
    amount_off: null,
    duration: 'repeating',
    duration_in_months: 3,
  }, BF_COUPONS.premium), true);
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    amount_off: 4000,
    currency: 'pln',
    percent_off: null,
    duration: 'repeating',
    duration_in_months: 3,
  }, BF_COUPONS.premium), false);
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 50,
    amount_off: null,
    duration: 'once',
    duration_in_months: null,
  }, BF_COUPONS.menu_service), true);
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 100,
    amount_off: null,
    duration: 'once',
    duration_in_months: null,
  }, BF_COUPONS.menu_service), false);
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 50,
    amount_off: null,
    duration: 'once',
    duration_in_months: null,
  }, BF_COUPONS.flyer_service), true);
});

const couponEnv = {
  [BF_PREMIUM_COUPON_ENV]: BF_COUPONS.premium.id,
  [BF_MENU_COUPON_ENV]: BF_COUPONS.menu_service.id,
  [BF_FLYER_COUPON_ENV]: BF_COUPONS.flyer_service.id,
};

await checkAsync('before 6.11 checkout charges 89 zł, 349 zł and 149 zł even if coupon ids exist', async () => {
  for (const [plan, expected, list] of [
    ['premium', 89, 8900],
    ['menu_service', 349, 34900],
    ['flyer_service', 149, 14900],
  ]) {
    const params = await openCheckout(plan, BEFORE, couponEnv);
    const due = duePlnFromSession(params);
    assert.strictEqual(due.duePln, expected);
    assert.strictEqual(due.listGrosze, list);
    assert.strictEqual(due.coupon, null);
    assert.strictEqual(params.discounts, undefined);
    assert.strictEqual(params.metadata.promotion, undefined);
    assert.strictEqual(params.line_items[0].price, PRICE_ENV[plan][1]);
  }
});

await checkAsync('during the window checkout is 44,50 zł for 3 months, 174,50 zł menu and 74,50 zł flyer', async () => {
  const premium = await openCheckout('premium', DURING, couponEnv);
  const premiumDue = duePlnFromSession(premium);
  assert.strictEqual(premium.mode, 'subscription');
  assert.strictEqual(premium.line_items[0].price, 'price_premium_89');
  assert.strictEqual(premiumDue.listGrosze, 8900);
  assert.strictEqual(premiumDue.duePln, 44.5);
  assert.strictEqual(premiumDue.coupon.duration, 'repeating');
  assert.strictEqual(premiumDue.coupon.duration_in_months, 3);
  assert.strictEqual(premiumDue.coupon.percent_off, 50);
  assert.deepStrictEqual(premium.discounts, [{ coupon: BF_COUPONS.premium.id }]);
  assert.strictEqual(premium.discounts.length, 1);
  assert.strictEqual(premium.allow_promotion_codes, undefined);
  assert.strictEqual(premium.metadata.promotion, 'black_friday_2026');
  assert.strictEqual(premium.subscription_data.metadata.promotion, undefined);
  assert.strictEqual(premium.subscription_data.metadata.planType, 'premium');
  assert.strictEqual(applyCouponGrosze(8900, premiumDue.coupon), 4450);

  const menu = await openCheckout('menu_service', BLACK_FRIDAY_END, couponEnv);
  const menuDue = duePlnFromSession(menu);
  assert.strictEqual(menu.mode, 'payment');
  assert.strictEqual(menu.line_items[0].price, 'price_menu_349');
  assert.strictEqual(menuDue.listGrosze, 34900);
  assert.strictEqual(menuDue.duePln, 174.5);
  assert.strictEqual(menuDue.coupon.percent_off, 50);
  assert.strictEqual(menuDue.coupon.duration, 'once');
  assert.deepStrictEqual(menu.discounts, [{ coupon: BF_COUPONS.menu_service.id }]);
  assert.strictEqual(applyCouponGrosze(34900, menuDue.coupon), 17450);

  const flyer = await openCheckout('flyer_service', DURING, couponEnv);
  const flyerDue = duePlnFromSession(flyer);
  assert.strictEqual(flyer.mode, 'payment');
  assert.strictEqual(flyer.line_items[0].price, 'price_flyer_149');
  assert.strictEqual(flyerDue.listGrosze, 14900);
  assert.strictEqual(flyerDue.duePln, 74.5);
  assert.strictEqual(flyerDue.coupon.percent_off, 50);
  assert.strictEqual(flyerDue.coupon.duration, 'once');
  assert.deepStrictEqual(flyer.discounts, [{ coupon: BF_COUPONS.flyer_service.id }]);
  assert.strictEqual(applyCouponGrosze(14900, flyerDue.coupon), 7450);

  const atStart = await openCheckout('premium', BLACK_FRIDAY_START, couponEnv);
  assert.strictEqual(duePlnFromSession(atStart).duePln, 44.5);
  const lastMinute = await openCheckout('menu_service', LAST_MINUTE, couponEnv);
  assert.strictEqual(duePlnFromSession(lastMinute).duePln, 174.5);
  const oldStart = await openCheckout('flyer_service', OLD_START, couponEnv);
  assert.strictEqual(duePlnFromSession(oldStart).duePln, 74.5);
});

await checkAsync('after 30.11 checkout is back to 89 zł, 349 zł and 149 zł', async () => {
  for (const [plan, expected, list] of [
    ['premium', 89, 8900],
    ['menu_service', 349, 34900],
    ['flyer_service', 149, 14900],
  ]) {
    const params = await openCheckout(plan, AFTER, couponEnv);
    const due = duePlnFromSession(params);
    assert.strictEqual(due.duePln, expected);
    assert.strictEqual(due.listGrosze, list);
    assert.strictEqual(params.discounts, undefined);
    assert.strictEqual(params.metadata.promotion, undefined);
  }
});

await checkAsync('yearly, Start and tokens stay full price with no coupon', async () => {
  for (const at of [BEFORE, DURING, AFTER]) {
    for (const [plan, expected] of [
      ['annual', 790],
      ['start', 49],
      ['start_annual', 490],
      ['tokens', 30],
    ]) {
      const params = await openCheckout(plan, at, couponEnv);
      const due = duePlnFromSession(params);
      assert.strictEqual(due.duePln, expected, `${plan} @ ${at.toISOString()}`);
      assert.strictEqual(params.discounts, undefined);
      assert.strictEqual(params.line_items[0].price, PRICE_ENV[plan][1]);
    }
  }
});

await checkAsync('missing coupon env refuses Premium, menu and flyer during the window', async () => {
  for (const [plan, envExtra] of [
    ['premium', {
      [BF_PREMIUM_COUPON_ENV]: '   ',
      [BF_MENU_COUPON_ENV]: '',
      [BF_FLYER_COUPON_ENV]: '',
    }],
    ['menu_service', null],
    ['flyer_service', {
      [BF_PREMIUM_COUPON_ENV]: BF_COUPONS.premium.id,
      [BF_MENU_COUPON_ENV]: BF_COUPONS.menu_service.id,
      [BF_FLYER_COUPON_ENV]: '',
    }],
  ]) {
    const { stripe, result } = await openCheckoutRaw(plan, DURING, envExtra);
    assert.strictEqual(result.ok, false, plan);
    assert.strictEqual(result.status, 503, plan);
    assert.strictEqual(stripe.sessions.length, 0, plan);
  }
});

await checkAsync('outside the window a missing coupon still charges the list price', async () => {
  for (const at of [BEFORE, AFTER]) {
    const premium = await openCheckout('premium', at, null);
    assert.strictEqual(duePlnFromSession(premium).duePln, 89);
    assert.strictEqual(premium.discounts, undefined);
  }
});

await checkAsync('superseded 49 zł and free-menu coupons are refused inside the window', async () => {
  const oldPremium = await openCheckoutRaw('premium', DURING, {
    [BF_PREMIUM_COUPON_ENV]: 'bf2026_premium_40pln_3mo',
  });
  assert.strictEqual(oldPremium.result.ok, false);
  assert.strictEqual(oldPremium.result.status, 503);
  assert.strictEqual(oldPremium.stripe.sessions.length, 0);
  assert.match(oldPremium.result.error, /nie zgadza się z ofertą −50%/);

  const oldMenu = await openCheckoutRaw('menu_service', DURING, {
    [BF_MENU_COUPON_ENV]: 'bf2026_menu_100pct_once',
  });
  assert.strictEqual(oldMenu.result.ok, false);
  assert.strictEqual(oldMenu.stripe.sessions.length, 0);

  const missingCoupon = await openCheckoutRaw('flyer_service', DURING, {
    [BF_FLYER_COUPON_ENV]: 'bf2026_flyer_does_not_exist',
  });
  assert.strictEqual(missingCoupon.result.ok, false);
  assert.strictEqual(missingCoupon.stripe.sessions.length, 0);
});

await checkAsync('before the window an old coupon id is ignored', async () => {
  const params = await openCheckout('premium', BEFORE, {
    [BF_PREMIUM_COUPON_ENV]: 'bf2026_premium_40pln_3mo',
  });
  assert.strictEqual(duePlnFromSession(params).duePln, 89);
  assert.strictEqual(params.discounts, undefined);
});

await checkAsync('client amount and client coupon cannot change the charge', async () => {
  const params = await openCheckout('premium', DURING, couponEnv, {
    amount: 100,
    unit_amount: 100,
    discounts: [{ coupon: 'bf2026_menu_100pct_once' }],
  });
  assert.strictEqual(duePlnFromSession(params).duePln, 44.5);
  assert.deepStrictEqual(params.discounts, [{ coupon: BF_COUPONS.premium.id }]);
  assert.strictEqual(params.line_items[0].price, 'price_premium_89');
  const annual = await openCheckout('annual', DURING, couponEnv, {
    amount: 100,
    discounts: [{ coupon: BF_COUPONS.premium.id }],
  });
  assert.strictEqual(duePlnFromSession(annual).duePln, 790);
  assert.strictEqual(annual.discounts, undefined);
});

if (failed) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nBlack Friday checkout amounts: 89/349/149 outside, 44.50 for 3 months, 174.50 and 74.50 during, full price after.');
