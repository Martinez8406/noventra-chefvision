/**
 * Black Friday 2026 — okno 27.11.2026 00:00:00.000 do 30.11.2026 23:59:59.999
 * (cała minuta 23:59 włącznie) w Europe/Warsaw.
 *
 * Ceny Stripe zostają bez zmian. W oknie checkout dokłada kupon z env
 * (STRIPE_BF_PREMIUM_COUPON_ID / STRIPE_BF_MENU_COUPON_ID). Brak zmiennej
 * oznacza zwykłą cenę, także w trakcie promocji.
 */

import { CHECKOUT_PRICE_SPEC, PRICES_PLN } from './pricingCatalog.js';

export const BLACK_FRIDAY_TIME_ZONE = 'Europe/Warsaw';

export const BF_PREMIUM_COUPON_ENV = 'STRIPE_BF_PREMIUM_COUPON_ID';
export const BF_MENU_COUPON_ENV = 'STRIPE_BF_MENU_COUPON_ID';

/** Dokładny tekst cennika w oknie promocji. */
export const BF_PREMIUM_COPY = 'Premium: 49 zł/mies. przez 3 miesiące, potem 89 zł';
export const BF_MENU_COPY = 'Wdrożenie menu: 0 zł zamiast 349 zł (do 30.11)';

/** Parametry kuponów. amount_off jest w groszach (40 zł). */
export const BF_COUPONS = {
  premium: {
    id: 'bf2026_premium_40pln_3mo',
    amount_off: 40 * 100,
    currency: 'pln',
    duration: 'repeating',
    duration_in_months: 3,
    name: 'BF 2026 Premium 49 zł / 3 mies.',
    metadata: { campaign: 'black_friday_2026', planType: 'premium' },
  },
  menu_service: {
    id: 'bf2026_menu_100pct_once',
    percent_off: 100,
    duration: 'once',
    name: 'BF 2026 wdrożenie menu 0 zł',
    metadata: { campaign: 'black_friday_2026', planType: 'menu_service' },
  },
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

export const BLACK_FRIDAY_START = warsawWallTimeToUtc(2026, 11, 27, 0, 0, 0, 0);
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

function premiumIntroPln() {
  return (PRICES_PLN.premiumMonth * 100 - BF_COUPONS.premium.amount_off) / 100;
}

/**
 * Kwota, którą klient płaci w Checkout, gdy kupon jest skonfigurowany.
 * Poza oknem albo bez kuponu zwraca cenę z cennika.
 */
export function quoteCheckout(planType, at = new Date(), { couponConfigured = true } = {}) {
  const list = listPln(planType);
  if (list == null) return null;
  const inWindow = isBlackFridayWindow(at);
  const apply = inWindow && couponConfigured;

  if (planType === 'premium' && apply) {
    const intro = premiumIntroPln();
    return {
      planType,
      inWindow: true,
      currency: 'pln',
      listPln: list,
      dueNowPln: intro,
      firstMonths: BF_COUPONS.premium.duration_in_months,
      firstMonthsPln: intro,
      thereafterPln: list,
      coupon: BF_COUPONS.premium,
    };
  }

  if (planType === 'menu_service' && apply) {
    const due = (list * (100 - BF_COUPONS.menu_service.percent_off)) / 100;
    return {
      planType,
      inWindow: true,
      currency: 'pln',
      listPln: list,
      dueNowPln: due,
      coupon: BF_COUPONS.menu_service,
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
  const key =
    planType === 'premium' ? BF_PREMIUM_COUPON_ENV : planType === 'menu_service' ? BF_MENU_COUPON_ENV : null;
  if (!key) return null;
  const raw = env?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed || null;
}

/** Widok cennika. Poza oknem premiumLine i menuLine są null — UI zostaje jak dziś. */
export function blackFridayPricingView(at = new Date()) {
  if (!isBlackFridayWindow(at)) {
    return {
      active: false,
      premiumMonthlyPln: PRICES_PLN.premiumMonth,
      premiumYearPln: PRICES_PLN.premiumYear,
      startMonthlyPln: PRICES_PLN.startMonth,
      menuPln: PRICES_PLN.menuService,
      premiumLine: null,
      menuLine: null,
    };
  }
  return {
    active: true,
    premiumMonthlyPln: premiumIntroPln(),
    premiumYearPln: PRICES_PLN.premiumYear,
    startMonthlyPln: PRICES_PLN.startMonth,
    menuPln: 0,
    premiumLine: BF_PREMIUM_COPY,
    menuLine: BF_MENU_COPY,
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
