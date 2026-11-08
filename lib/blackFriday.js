/**
 * Black Friday 2026 — okno 6.11.2026 00:00:00.000 do 30.11.2026 23:59:59.999
 * (cała minuta 23:59 włącznie) w Europe/Warsaw. Decyzja z 4.11.2026.
 *
 * Ceny Stripe zostają bez zmian. W oknie checkout dokłada kupon z env
 * (Start i Premium miesięcznie: −50% na zawsze, przez cały czas subskrypcji).
 * Brak zmiennej oznacza zwykłą cenę, także w trakcie promocji.
 * Poprzednie kupony (40 zł, 100% oraz −50% repeating na 3 miesiące)
 * zostają w Stripe i nie są już używane przy nowych checkoutach.
 * Decyzja z 8.11.2026: nowe zakupy w oknie dostają duration forever.
 */

import { CHECKOUT_PRICE_SPEC, MENU_GRATIS_COPY, PRICES_PLN } from './pricingCatalog.js';

export const BLACK_FRIDAY_TIME_ZONE = 'Europe/Warsaw';

export const BF_START_COUPON_ENV = 'STRIPE_BF_START_COUPON_ID';
export const BF_PREMIUM_COUPON_ENV = 'STRIPE_BF_PREMIUM_COUPON_ID';
export const BF_MENU_COUPON_ENV = 'STRIPE_BF_MENU_COUPON_ID';
export const BF_FLYER_COUPON_ENV = 'STRIPE_BF_FLYER_COUPON_ID';

/** Dokładny tekst cennika w oknie promocji. */
export const BF_START_COPY = 'Start: 24,50 zł/mies. na zawsze';
export const BF_PREMIUM_COPY = 'Premium: 44,50 zł/mies. na zawsze';
export const BF_MENU_COPY = MENU_GRATIS_COPY;
export const BF_FLYER_COPY = 'Ulotka QR: 74,50 zł zamiast 149 zł (do 30.11)';

/** −50%. Start i Premium na zawsze, menu i ulotka jednorazowo. */
export const BF_COUPONS = {
  start: {
    id: 'bf2026_start_50pct_forever',
    percent_off: 50,
    duration: 'forever',
    name: 'BF 2026 Start −50% na zawsze',
    metadata: { campaign: 'black_friday_2026', planType: 'start' },
  },
  premium: {
    id: 'bf2026_premium_50pct_forever',
    percent_off: 50,
    duration: 'forever',
    name: 'BF 2026 Premium −50% na zawsze',
    metadata: { campaign: 'black_friday_2026', planType: 'premium' },
  },
  menu_service: {
    id: 'bf2026_menu_50pct_once',
    percent_off: 50,
    duration: 'once',
    name: 'BF 2026 wdrożenie menu −50%',
    metadata: { campaign: 'black_friday_2026', planType: 'menu_service' },
  },
  flyer_service: {
    id: 'bf2026_flyer_50pct_once',
    percent_off: 50,
    duration: 'once',
    name: 'BF 2026 ulotka QR −50%',
    metadata: { campaign: 'black_friday_2026', planType: 'flyer_service' },
  },
};

const COUPON_ENV_BY_PLAN = {
  start: BF_START_COUPON_ENV,
  premium: BF_PREMIUM_COUPON_ENV,
  flyer_service: BF_FLYER_COUPON_ENV,
};

function readWallClock(instant, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map = {};
  for (const part of dtf.formatToParts(instant)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/** Ściana zegara w Europe/Warsaw → Instant UTC. */
export function warsawWallTimeToUtc(year, month, day, hour, minute, second, ms = 0) {
  const desired = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  let utc = desired;
  for (let i = 0; i < 4; i += 1) {
    const wall = readWallClock(new Date(utc), BLACK_FRIDAY_TIME_ZONE);
    const wallAsUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second, ms);
    const diff = wallAsUtc - desired;
    if (diff === 0) return new Date(utc);
    utc -= diff;
  }
  return new Date(utc);
}

export const BLACK_FRIDAY_START = warsawWallTimeToUtc(2026, 11, 6, 0, 0, 0, 0);
export const BLACK_FRIDAY_END = warsawWallTimeToUtc(2026, 11, 30, 23, 59, 59, 999);

export function isBlackFridayWindow(at = new Date()) {
  const t = at instanceof Date ? at.getTime() : new Date(at).getTime();
  if (Number.isNaN(t)) return false;
  return t >= BLACK_FRIDAY_START.getTime() && t <= BLACK_FRIDAY_END.getTime();
}

function listPln(planType) {
  const spec = CHECKOUT_PRICE_SPEC[planType];
  if (!spec) return null;
  return spec.amount / 100;
}

function duePln(listPln, coupon) {
  return applyCouponGrosze(Math.round(listPln * 100), coupon) / 100;
}

/** 89 → "89", 44.5 → "44,50". */
export function formatZlAmount(amount) {
  const grosze = Math.round(amount * 100);
  const hasFraction = grosze % 100 !== 0;
  return new Intl.NumberFormat('pl-PL', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Kwota, którą klient płaci w Checkout, gdy kupon jest skonfigurowany.
 * Poza oknem albo bez kuponu zwraca cenę z cennika.
 */
export function quoteCheckout(planType, at = new Date(), { couponConfigured = true } = {}) {
  const list = listPln(planType);
  if (list == null) return null;
  const inWindow = isBlackFridayWindow(at);
  if (planType === 'menu_service') {
    return {
      planType,
      inWindow,
      currency: 'pln',
      listPln: list,
      dueNowPln: 0,
      coupon: null,
      includedWithPlan: true,
    };
  }
  const apply = inWindow && couponConfigured;

  const couponSpec = BF_COUPONS[planType];
  if (couponSpec && apply) {
    const due = duePln(list, couponSpec);
    const schedule =
      couponSpec.duration === 'repeating'
        ? {
            firstMonths: couponSpec.duration_in_months,
            firstMonthsPln: due,
            thereafterPln: list,
          }
        : couponSpec.duration === 'forever'
          ? { thereafterPln: due, forever: true }
          : {};
    return {
      planType,
      inWindow: true,
      currency: 'pln',
      listPln: list,
      dueNowPln: due,
      ...schedule,
      coupon: couponSpec,
    };
  }

  return {
    planType,
    inWindow,
    currency: 'pln',
    listPln: list,
    dueNowPln: list,
    thereafterPln: list,
    coupon: null,
  };
}

export function blackFridayCouponId(planType, at = new Date(), env = process.env) {
  if (!isBlackFridayWindow(at)) return null;
  const key = COUPON_ENV_BY_PLAN[planType] || null;
  if (!key) return null;
  const raw = env?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed || null;
}

/** Widok cennika. Poza oknem linie promocji są null — UI zostaje jak dziś. */
export function blackFridayPricingView(at = new Date()) {
  if (!isBlackFridayWindow(at)) {
    return {
      active: false,
      premiumMonthlyPln: PRICES_PLN.premiumMonth,
      premiumYearPln: PRICES_PLN.premiumYear,
      startMonthlyPln: PRICES_PLN.startMonth,
      menuPln: 0,
      flyerPln: PRICES_PLN.flyerService,
      premiumLine: null,
      startLine: null,
      menuLine: MENU_GRATIS_COPY,
      flyerLine: null,
    };
  }
  return {
    active: true,
    premiumMonthlyPln: duePln(PRICES_PLN.premiumMonth, BF_COUPONS.premium),
    premiumYearPln: PRICES_PLN.premiumYear,
    startMonthlyPln: duePln(PRICES_PLN.startMonth, BF_COUPONS.start),
    menuPln: 0,
    flyerPln: duePln(PRICES_PLN.flyerService, BF_COUPONS.flyer_service),
    premiumLine: BF_PREMIUM_COPY,
    startLine: BF_START_COPY,
    menuLine: MENU_GRATIS_COPY,
    flyerLine: BF_FLYER_COPY,
  };
}

export function couponMatchesSpec(coupon, spec) {
  if (!coupon || coupon.valid === false) return false;
  if (spec.amount_off != null) {
    if (coupon.amount_off !== spec.amount_off) return false;
    if (String(coupon.currency || '').toLowerCase() !== spec.currency) return false;
    if (coupon.percent_off != null) return false;
  }
  if (spec.percent_off != null) {
    if (Number(coupon.percent_off) !== spec.percent_off) return false;
    if (coupon.amount_off != null) return false;
  }
  if (coupon.duration !== spec.duration) return false;
  if (spec.duration === 'repeating' && coupon.duration_in_months !== spec.duration_in_months) return false;
  if (spec.duration !== 'repeating' && coupon.duration_in_months != null) return false;
  return true;
}

/** Grosze po kuponie — ta sama matematyka, której Stripe użyje na fakturze. */
export function applyCouponGrosze(listGrosze, coupon) {
  if (!coupon) return listGrosze;
  if (coupon.percent_off != null) {
    return Math.round(listGrosze * (1 - coupon.percent_off / 100));
  }
  return listGrosze - coupon.amount_off;
}
