import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  BF_COUPONS,
  BF_FLYER_COPY,
  BF_FLYER_COUPON_ENV,
  BF_MENU_COPY,
  BF_MENU_COUPON_ENV,
  BF_PREMIUM_COPY,
  BF_PREMIUM_COUPON_ENV,
  BF_START_COPY,
  BF_START_COUPON_ENV,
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

async function openCheckout(plan, at, envExtra) {
  const stripe = fakeStripe();
  const previous = {};
  const keys = [
    ...Object.values(PRICE_ENV).map((entry) => entry[0]),
    BF_START_COUPON_ENV,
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
    delete process.env[BF_START_COUPON_ENV];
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
    });
    if (result.ok === false) {
      assert.strictEqual(stripe.sessions.length, 0);
      return result;
    }
    assert.strictEqual(result.ok, true);
    assert.strictEqual(stripe.sessions.length, 1);
    return stripe.sessions[0];
  } finally {
    for (const key of keys) {
      if (previous[key] == null) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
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

check('catalog list prices stay 49 zł, 89 zł and 349 zł', () => {
  assert.strictEqual(CHECKOUT_PRICE_SPEC.premium.amount, 8900);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.menu_service.amount, 34900);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.annual.amount, 79000);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.start.amount, 4900);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.start_annual.amount, 49000);
  assert.strictEqual(CHECKOUT_PRICE_SPEC.flyer_service.amount, 14900);
});

check('quoted checkout amounts before, during, and after the window', () => {
  for (const at of [BEFORE, AFTER]) {
    const start = quoteCheckout('start', at);
    const premium = quoteCheckout('premium', at);
    const menu = quoteCheckout('menu_service', at);
    assert.strictEqual(start.dueNowPln, 49);
    assert.strictEqual(start.thereafterPln, 49);
    assert.strictEqual(start.coupon, null);
    assert.strictEqual(premium.dueNowPln, 89);
    assert.strictEqual(premium.thereafterPln, 89);
    assert.strictEqual(premium.coupon, null);
    assert.strictEqual(menu.dueNowPln, 0);
    assert.strictEqual(menu.coupon, null);
    assert.strictEqual(menu.includedWithPlan, true);
    const flyer = quoteCheckout('flyer_service', at);
    assert.strictEqual(flyer.dueNowPln, 149);
    assert.strictEqual(flyer.coupon, null);
  }

  for (const at of [BLACK_FRIDAY_START, DURING, OLD_START, LAST_MINUTE, BLACK_FRIDAY_END]) {
    const start = quoteCheckout('start', at);
    const premium = quoteCheckout('premium', at);
    const menu = quoteCheckout('menu_service', at);
    const flyer = quoteCheckout('flyer_service', at);
    assert.strictEqual(start.listPln, 49);
    assert.strictEqual(start.dueNowPln, 24.5);
    assert.strictEqual(start.forever, true);
    assert.strictEqual(start.firstMonths, undefined);
    assert.strictEqual(start.thereafterPln, 24.5);
    assert.strictEqual(start.coupon.percent_off, 50);
    assert.strictEqual(start.coupon.amount_off, undefined);
    assert.strictEqual(start.coupon.duration, 'forever');
    assert.strictEqual(start.coupon.duration_in_months, undefined);
    assert.strictEqual(premium.listPln, 89);
    assert.strictEqual(premium.dueNowPln, 44.5);
    assert.strictEqual(premium.forever, true);
    assert.strictEqual(premium.firstMonths, undefined);
    assert.strictEqual(premium.thereafterPln, 44.5);
    assert.strictEqual(premium.coupon.percent_off, 50);
    assert.strictEqual(premium.coupon.amount_off, undefined);
    assert.strictEqual(premium.coupon.duration, 'forever');
    assert.strictEqual(premium.coupon.duration_in_months, undefined);
    assert.strictEqual(menu.listPln, 349);
    assert.strictEqual(menu.dueNowPln, 0);
    assert.strictEqual(menu.coupon, null);
    assert.strictEqual(menu.includedWithPlan, true);
    assert.strictEqual(flyer.listPln, 149);
    assert.strictEqual(flyer.dueNowPln, 74.5);
    assert.strictEqual(flyer.coupon.percent_off, 50);
    assert.strictEqual(flyer.coupon.duration, 'once');
    assert.strictEqual(quoteCheckout('annual', at).dueNowPln, 790);
    assert.strictEqual(quoteCheckout('annual', at).coupon, null);
    assert.strictEqual(quoteCheckout('start_annual', at).dueNowPln, 490);
    assert.strictEqual(quoteCheckout('start_annual', at).coupon, null);
  }

  assert.strictEqual(quoteCheckout('start', DURING, { couponConfigured: false }).dueNowPln, 49);
  assert.strictEqual(quoteCheckout('premium', DURING, { couponConfigured: false }).dueNowPln, 89);
  assert.strictEqual(quoteCheckout('menu_service', DURING, { couponConfigured: false }).dueNowPln, 0);
  assert.strictEqual(quoteCheckout('flyer_service', DURING, { couponConfigured: false }).dueNowPln, 149);
});

check('pricing copy is shown only inside the window', () => {
  assert.strictEqual(BF_START_COPY, 'Start: 24,50 zł/mies. na zawsze');
  assert.strictEqual(BF_PREMIUM_COPY, 'Premium: 44,50 zł/mies. na zawsze');
  assert.strictEqual(BF_MENU_COPY, 'Przeniesienie karty gratis przy Start lub Premium (do odwołania)');
  assert.strictEqual(BF_FLYER_COPY, 'Ulotka QR: 74,50 zł zamiast 149 zł (do 30.11)');
  assert.strictEqual(formatZlAmount(24.5), '24,50');
  assert.strictEqual(formatZlAmount(44.5), '44,50');
  assert.strictEqual(formatZlAmount(174.5), '174,50');
  assert.strictEqual(formatZlAmount(74.5), '74,50');
  assert.strictEqual(formatZlAmount(49), '49');
  assert.strictEqual(formatZlAmount(89), '89');
  assert.ok(BF_START_COPY.includes(formatZlAmount(24.5)));
  assert.ok(BF_PREMIUM_COPY.includes(formatZlAmount(44.5)));
  assert.ok(BF_COUPONS.start.name.length <= 40);
  assert.ok(BF_COUPONS.premium.name.length <= 40);
  assert.ok(BF_COUPONS.menu_service.name.length <= 40);
  assert.ok(BF_COUPONS.flyer_service.name.length <= 40);

  for (const at of [BEFORE, AFTER]) {
    const view = blackFridayPricingView(at);
    assert.strictEqual(view.active, false);
    assert.strictEqual(view.premiumMonthlyPln, 89);
    assert.strictEqual(view.startMonthlyPln, 49);
    assert.strictEqual(view.menuPln, 0);
    assert.strictEqual(view.menuLine, 'Przeniesienie karty gratis przy Start lub Premium (do odwołania)');
    assert.strictEqual(view.flyerPln, 149);
    assert.strictEqual(view.premiumYearPln, 790);
    assert.strictEqual(view.premiumLine, null);
    assert.strictEqual(view.startLine, null);
    assert.strictEqual(view.menuLine, 'Przeniesienie karty gratis przy Start lub Premium (do odwołania)');
    assert.strictEqual(view.flyerLine, null);
  }

  const view = blackFridayPricingView(DURING);
  assert.strictEqual(view.active, true);
  assert.strictEqual(view.premiumMonthlyPln, 44.5);
  assert.strictEqual(view.startMonthlyPln, 24.5);
  assert.strictEqual(view.menuPln, 0);
  assert.strictEqual(view.flyerPln, 74.5);
  assert.strictEqual(view.premiumYearPln, 790);
  assert.strictEqual(view.premiumLine, BF_PREMIUM_COPY);
  assert.strictEqual(view.startLine, BF_START_COPY);
  assert.strictEqual(view.menuLine, BF_MENU_COPY);
  assert.strictEqual(view.flyerLine, BF_FLYER_COPY);
});

check('pricing UI renders the Black Friday lines from the shared view', () => {
  const page = fs.readFileSync(new URL('../components/PricingPage.tsx', import.meta.url), 'utf8');
  const modal = fs.readFileSync(new URL('../components/PremiumUpsellModal.tsx', import.meta.url), 'utf8');
  const startBar = fs.readFileSync(new URL('../components/StartPlanPromoBar.tsx', import.meta.url), 'utf8');
  assert.match(page, /blackFridayPricingView/);
  assert.match(page, /blackFriday\.startLine/);
  assert.match(page, /blackFriday\.premiumLine/);
  assert.match(page, /blackFriday\.startMonthlyPln/);
  assert.match(page, /blackFriday\.premiumMonthlyPln/);
  assert.match(page, /blackFriday\.menuPln/);
  assert.match(page, /blackFriday\.flyerLine/);
  assert.match(page, /blackFriday\.flyerPln/);
  assert.match(startBar, /blackFridayPricingView/);
  assert.match(startBar, /blackFriday\.startLine/);
  assert.match(startBar, /blackFriday\.startMonthlyPln/);
  assert.match(page, /formatZlAmount/);
  assert.match(page, /line-through/);
  assert.match(page, /purchasable=\{false\}/);
  assert.match(page, /Bezpłatne przeniesienie do 30 pozycji/);
  assert.match(page, /Zachowujesz promocyjną cenę przy każdym odnowieniu/);
  assert.match(page, /Czy promocyjna cena zostanie ze mną na zawsze/);
  assert.match(modal, /blackFridayPricingView/);
  assert.match(modal, /blackFriday\.premiumLine/);
  assert.match(modal, /blackFriday\.premiumMonthlyPln/);
});

check('coupon matcher accepts only the 50% discount', () => {
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 50,
    amount_off: null,
    duration: 'forever',
    duration_in_months: null,
  }, BF_COUPONS.start), true);
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 50,
    amount_off: null,
    duration: 'repeating',
    duration_in_months: 3,
  }, BF_COUPONS.start), false);
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 50,
    amount_off: null,
    duration: 'forever',
    duration_in_months: null,
  }, BF_COUPONS.premium), true);
  assert.strictEqual(couponMatchesSpec({
    valid: true,
    percent_off: 50,
    amount_off: null,
    duration: 'repeating',
    duration_in_months: 3,
  }, BF_COUPONS.premium), false);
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
  [BF_START_COUPON_ENV]: BF_COUPONS.start.id,
  [BF_PREMIUM_COUPON_ENV]: BF_COUPONS.premium.id,
  [BF_MENU_COUPON_ENV]: BF_COUPONS.menu_service.id,
  [BF_FLYER_COUPON_ENV]: BF_COUPONS.flyer_service.id,
};

await checkAsync('before 6.11 checkout charges 49 zł, 89 zł and 149 zł even if coupon ids exist', async () => {
  for (const [plan, expected, list] of [
    ['start', 49, 4900],
    ['premium', 89, 8900],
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

await checkAsync('during the window checkout is 24,50 zł and 44,50 zł forever and 74,50 zł flyer, with no menu session', async () => {
  const start = await openCheckout('start', DURING, couponEnv);
  const startDue = duePlnFromSession(start);
  assert.strictEqual(start.mode, 'subscription');
  assert.strictEqual(start.line_items[0].price, 'price_start_49');
  assert.strictEqual(startDue.listGrosze, 4900);
  assert.strictEqual(startDue.duePln, 24.5);
  assert.strictEqual(startDue.coupon.duration, 'forever');
  assert.strictEqual(startDue.coupon.duration_in_months, undefined);
  assert.strictEqual(startDue.coupon.percent_off, 50);
  assert.deepStrictEqual(start.discounts, [{ coupon: BF_COUPONS.start.id }]);
  assert.strictEqual(start.metadata.promotion, 'black_friday_2026');
  assert.strictEqual(start.subscription_data.metadata.promotion, undefined);
  assert.strictEqual(start.subscription_data.metadata.planType, 'start');
  assert.strictEqual(start.subscription_data.trial_period_days, undefined);
  assert.strictEqual(start.subscription_data.trial_end, undefined);
  assert.strictEqual(applyCouponGrosze(4900, startDue.coupon), 2450);

  const premium = await openCheckout('premium', DURING, couponEnv);
  const premiumDue = duePlnFromSession(premium);
  assert.strictEqual(premium.mode, 'subscription');
  assert.strictEqual(premium.line_items[0].price, 'price_premium_89');
  assert.strictEqual(premiumDue.listGrosze, 8900);
  assert.strictEqual(premiumDue.duePln, 44.5);
  assert.strictEqual(premiumDue.coupon.duration, 'forever');
  assert.strictEqual(premiumDue.coupon.duration_in_months, undefined);
  assert.strictEqual(premiumDue.coupon.percent_off, 50);
  assert.deepStrictEqual(premium.discounts, [{ coupon: BF_COUPONS.premium.id }]);
  assert.strictEqual(premium.metadata.promotion, 'black_friday_2026');
  assert.strictEqual(premium.subscription_data.metadata.promotion, undefined);
  assert.strictEqual(premium.subscription_data.metadata.planType, 'premium');
  assert.strictEqual(premium.subscription_data.trial_period_days, undefined);
  assert.strictEqual(premium.subscription_data.trial_end, undefined);
  assert.strictEqual(applyCouponGrosze(8900, premiumDue.coupon), 4450);

  const menu = await openCheckout('menu_service', BLACK_FRIDAY_END, couponEnv);
  assert.strictEqual(menu.ok, false);
  assert.strictEqual(menu.status, 409);
  assert.strictEqual(menu.error, 'Przeniesienie karty gratis przy Start lub Premium (do odwołania)');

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
  assert.strictEqual(lastMinute.ok, false);
  assert.strictEqual(lastMinute.status, 409);
  const oldStart = await openCheckout('flyer_service', OLD_START, couponEnv);
  assert.strictEqual(duePlnFromSession(oldStart).duePln, 74.5);
});

await checkAsync('after 30.11 checkout is back to 49 zł, 89 zł and 149 zł', async () => {
  for (const [plan, expected, list] of [
    ['start', 49, 4900],
    ['premium', 89, 8900],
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

await checkAsync('yearly plans and tokens stay full price with no coupon', async () => {
  for (const at of [BEFORE, DURING, AFTER]) {
    for (const [plan, expected] of [
      ['annual', 790],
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

await checkAsync('missing coupon env keeps full price during the window', async () => {
  const start = await openCheckout('start', DURING, {
    [BF_START_COUPON_ENV]: '   ',
    [BF_PREMIUM_COUPON_ENV]: BF_COUPONS.premium.id,
    [BF_MENU_COUPON_ENV]: BF_COUPONS.menu_service.id,
    [BF_FLYER_COUPON_ENV]: BF_COUPONS.flyer_service.id,
  });
  assert.strictEqual(duePlnFromSession(start).duePln, 49);
  assert.strictEqual(start.discounts, undefined);
  assert.strictEqual(start.metadata.promotion, undefined);
  const premium = await openCheckout('premium', DURING, {
    [BF_START_COUPON_ENV]: BF_COUPONS.start.id,
    [BF_PREMIUM_COUPON_ENV]: '   ',
    [BF_MENU_COUPON_ENV]: '',
    [BF_FLYER_COUPON_ENV]: '',
  });
  assert.strictEqual(duePlnFromSession(premium).duePln, 89);
  assert.strictEqual(premium.discounts, undefined);
  const menu = await openCheckout('menu_service', DURING, null);
  assert.strictEqual(menu.ok, false);
  assert.strictEqual(menu.status, 409);
  const flyer = await openCheckout('flyer_service', DURING, {
    [BF_PREMIUM_COUPON_ENV]: BF_COUPONS.premium.id,
    [BF_MENU_COUPON_ENV]: BF_COUPONS.menu_service.id,
    [BF_FLYER_COUPON_ENV]: '',
  });
  assert.strictEqual(duePlnFromSession(flyer).duePln, 149);
  assert.strictEqual(flyer.discounts, undefined);
});

function withWallClock(at, fn) {
  const RealDate = Date;
  class WallDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(at.getTime());
      else super(...args);
    }

    static now() {
      return at.getTime();
    }
  }
  globalThis.Date = WallDate;
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

let renderPricingHtml;

async function renderPricingPage(at) {
  if (!renderPricingHtml) {
    const require = createRequire(import.meta.url);
    const esbuild = require('esbuild');
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const outfile = path.join(os.tmpdir(), `chefvision-pricing-render-${process.pid}.cjs`);
    await esbuild.build({
      absWorkingDir: root,
      stdin: {
        contents: `
          import { createElement } from 'react';
          import { renderToStaticMarkup } from 'react-dom/server';
          import { PricingPage } from './components/PricingPage.tsx';
          export function renderPricingHtml() {
            return renderToStaticMarkup(createElement(PricingPage, {
              onBack() {},
              onBuy: async () => {},
            }));
          }
        `,
        resolveDir: root,
        loader: 'ts',
        sourcefile: 'render-pricing.tsx',
      },
      bundle: true,
      format: 'cjs',
      platform: 'node',
      outfile,
      jsx: 'automatic',
    });
    const mod = require(outfile);
    renderPricingHtml = mod.renderPricingHtml;
  }
  return withWallClock(at, () => renderPricingHtml());
}

await checkAsync('pricing cards render Black Friday prices inside the window', async () => {
  const during = await renderPricingPage(DURING);
  assert.match(during, /line-through[^>]*>\s*49 zł/);
  assert.match(during, /line-through[^>]*>\s*89 zł/);
  assert.match(during, /24,50 zł/);
  assert.match(during, /44,50 zł/);
  assert.doesNotMatch(during, /174,50 zł/);
  assert.match(during, /74,50 zł/);
  assert.match(during, /Start: 24,50 zł\/mies\. na zawsze/);
  assert.match(during, /Premium: 44,50 zł\/mies\. na zawsze/);
  assert.match(during, /Bezpłatne przeniesienie do 30 pozycji z istniejącej karty menu przy wyborze planu Start lub Premium \(do odwołania\)/);
  assert.match(during, /Zachowujesz promocyjną cenę przy każdym odnowieniu, dopóki utrzymujesz aktywną subskrypcję/);
  assert.match(during, /Czy promocyjna cena zostanie ze mną na zawsze/);
  assert.doesNotMatch(during, /przez 3 miesiące/);
  assert.doesNotMatch(during, /potem 49 zł/);
  assert.doesNotMatch(during, /potem 89 zł/);
  assert.doesNotMatch(during, /Zlecam wdrożenie/);
  assert.match(during, /Ulotka QR: 74,50 zł zamiast 149 zł/);
  assert.doesNotMatch(during, /płatności jednorazowe — nie zmieniają planu subskrypcji/);
  assert.match(during, /line-through[^>]*>\s*349 zł/);
  assert.match(during, /line-through[^>]*>\s*149 zł/);

  const outside = await renderPricingPage(AFTER);
  assert.match(outside, />49 zł</);
  assert.match(outside, />89 zł</);
  assert.match(outside, /Bezpłatne przeniesienie do 30 pozycji z istniejącej karty menu przy wyborze planu Start lub Premium \(do odwołania\)/);
  assert.doesNotMatch(outside, /Zachowujesz promocyjną cenę przy każdym odnowieniu/);
  assert.doesNotMatch(outside, /24,50 zł/);
  assert.doesNotMatch(outside, /44,50 zł/);
  assert.doesNotMatch(outside, /174,50 zł/);
  assert.doesNotMatch(outside, /74,50 zł/);
  assert.doesNotMatch(outside, /24,50 zł\/mies\. na zawsze/);
  assert.doesNotMatch(outside, /Zlecam wdrożenie/);
  assert.match(outside, /Ulotka QR \(149 zł\) to płatność jednorazowa — nie zmienia planu subskrypcji/);
  assert.match(outside, /line-through[^>]*>\s*349 zł/);
  assert.doesNotMatch(outside, /line-through[^>]*>\s*89 zł/);
});

if (failed) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nBlack Friday checkout amounts: 49/89/149 outside, 24.50 and 44.50 forever, 74.50 flyer during, menu included with the plan.');
