import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPublicMenuHtml,
  parseMenuPath,
  projectPublicMenu,
} from '../lib/publicMenuRender.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const USER = 'e1137650-eb5e-4323-9a90-83e2db4f048c';
const SOUP = '22222222-2222-4222-8222-222222222222';
const MAIN = '33333333-3333-4333-8333-333333333333';
const HIDDEN = '44444444-4444-4444-8444-444444444444';
const HUB_DISH = '55555555-5555-4555-8555-555555555555';
const SECTION = '66666666-6666-4666-8666-666666666666';
const CATEGORY = '77777777-7777-4777-8777-777777777777';

const SPA = `<!DOCTYPE html><html lang="pl"><head>
<title>ChefVision — Digital Dining Assistant</title>
<meta name="description" content="Cyfrowe menu i wizualizacja dań dla restauracji." />
<meta property="og:title" content="ChefVision — Digital Dining Assistant" />
<meta property="og:description" content="Cyfrowe menu i wizualizacja dań dla restauracji." />
<meta property="og:type" content="website" />
<meta property="og:url" content="https://app.chefvision.pl/" />
<script type="module" crossorigin src="/assets/index-test.js"></script>
</head><body><div id="root"></div></body></html>`;

function profile(plan, extra = {}) {
  return {
    id: USER,
    restaurant_name: 'Bistro <Test>',
    plan,
    subscription_status: plan === 'free' ? 'free_limited' : plan,
    trial_ends_at: extra.trial_ends_at ?? null,
    hotel_hub_enabled: extra.hotel_hub_enabled ?? true,
    restaurant_info_enabled: true,
    restaurant_info: {
      about: { enabled: true, description: 'Kuchnia sezonowa przy rynku' },
      access: { enabled: true, address: 'Rynek 1, Kraków' },
      contact: { enabled: true, phone: '+48111222333' },
    },
    menu_categories: ['Zupy', 'Dania główne'],
    cover_url: 'https://cdn.example/cover.jpg',
    ...extra.profile,
  };
}

function dishes() {
  return [
    {
      id: SOUP,
      name: 'Żurek',
      description: 'Zakwas na kiełbasie',
      category: 'Zupy',
      isOnline: true,
      menu_price: '18',
      menu_price_currency: 'PLN',
      allergens: [],
    },
    {
      id: MAIN,
      name: '</script><script>alert(1)</script>',
      description: 'Kotlet schabowy',
      category: 'Dania główne',
      isOnline: true,
      menu_price: '32,50',
      allergens: ['Gluten', 'Jaja'],
      dietary_tags: ['vegan', 'gluten_free'],
      ingredients: ['schab', 'kapusta'],
      spice_level: 'mild',
      technique: 'SECRET-TECHNIQUE',
      translations: { en: { description: 'Breaded cutlet' } },
    },
    {
      id: HIDDEN,
      name: 'HIDDEN-OFFLINE',
      description: 'Nie dla gościa',
      isOnline: false,
      visible_in_hotel_hub: false,
      menu_price: '99',
    },
    {
      id: HUB_DISH,
      name: 'Koktajl nocny',
      description: 'Drink hotelowy',
      isOnline: false,
      visible_in_hotel_hub: true,
      menu_price: '30 | 130',
      menu_price_currency: 'PLN',
    },
  ];
}

function hubRaw() {
  return {
    sections: [
      {
        id: SECTION,
        name: 'Room Service',
        description: 'Do pokoju',
        is_visible: true,
        section_type: 'menu',
        availability_mode: 'custom',
        availability_from: '07:00',
        availability_to: '22:00',
        sort_order: 1,
        info_fields: { wifiPassword: 'super-secret-wifi', address: 'Recepcja hotelu' },
      },
    ],
    categories: [{ id: CATEGORY, section_id: SECTION, name: 'Napoje', sort_order: 0 }],
    assignments: [{ section_id: SECTION, category_id: CATEGORY, dish_id: HUB_DISH }],
  };
}

function raw(plan, extra) {
  return { profile: profile(plan, extra), dishes: dishes(), ...hubRaw() };
}

function jsonLd(html) {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'brak JSON-LD');
  return JSON.parse(match[1]);
}

function menuItems(data) {
  const sections = data.hasMenu?.hasMenuSection || [];
  return sections.flatMap((section) => section.hasMenuItem || []);
}

const restaurantHtml = buildPublicMenuHtml(SPA, raw('premium'), parseMenuPath(USER), 'https://app.chefvision.pl');
const restaurantLd = jsonLd(restaurantHtml);

assert.equal(restaurantLd['@type'], 'Restaurant');
assert.equal(restaurantLd.name, 'Bistro <Test>');
assert.equal(restaurantLd.url, `https://app.chefvision.pl/menu/${USER}`);
assert.equal(restaurantLd.hasMenu['@type'], 'Menu');
assert.equal(restaurantLd.hasMenu.hasMenuSection[0].name, 'Zupy');
assert.equal(restaurantLd.hasMenu.hasMenuSection[0]['@type'], 'MenuSection');
const items = menuItems(restaurantLd);
const soup = items.find((item) => item.name === 'Żurek');
const main = items.find((item) => item.description === 'Kotlet schabowy');
assert.ok(soup);
assert.equal(soup.offers.price, '18');
assert.equal(soup.offers.priceCurrency, 'PLN');
assert.equal(soup['@type'], 'MenuItem');
assert.ok(main);
assert.equal(main.offers.price, '32.50');
assert.equal(main.offers.priceCurrency, 'PLN');
assert.ok([].concat(main.suitableForDiet).includes('https://schema.org/VeganDiet'));
assert.ok([].concat(main.suitableForDiet).includes('https://schema.org/GlutenFreeDiet'));
assert.equal(main.additionalProperty.name, 'allergens');
assert.match(main.additionalProperty.value, /Gluten/);
assert.equal(items.some((item) => item.name === 'HIDDEN-OFFLINE'), false);
assert.equal(items.some((item) => item.name === 'Koktajl nocny'), false);

assert.match(restaurantHtml, /<div id="root"><main class="cv-bot-menu">/);
assert.match(restaurantHtml, /src="\/assets\/index-test\.js"/);
assert.match(restaurantHtml, /<title>Bistro &lt;Test&gt; — menu<\/title>/);
assert.match(restaurantHtml, /Żurek/);
assert.match(restaurantHtml, /Kotlet schabowy/);
assert.match(restaurantHtml, /Breaded cutlet/);
assert.match(restaurantHtml, /32,50 zł/);
assert.match(restaurantHtml, /Alergeny: Gluten, Jaja/);
assert.doesNotMatch(restaurantHtml, /HIDDEN-OFFLINE/);
assert.doesNotMatch(restaurantHtml, /Koktajl nocny/);
assert.doesNotMatch(restaurantHtml, /SECRET-TECHNIQUE/);
assert.doesNotMatch(restaurantHtml, /super-secret-wifi/);
assert.doesNotMatch(restaurantHtml, /<\/script><script>alert\(1\)/);
assert.match(restaurantHtml, /&lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

const hubHtml = buildPublicMenuHtml(
  SPA,
  raw('premium'),
  parseMenuPath(`${USER}/hub/${SECTION}`),
  'https://app.chefvision.pl',
);
const hubLd = jsonLd(hubHtml);
assert.equal(hubLd.hasMenu.hasMenuSection[0].name, 'Napoje');
const cocktail = menuItems(hubLd).find((item) => item.name === 'Koktajl nocny');
assert.ok(cocktail);
assert.equal(cocktail.offers[0].price, '30');
assert.equal(cocktail.offers[0].priceCurrency, 'PLN');
assert.equal(cocktail.offers[1].price, '130');
assert.match(hubHtml, /Koktajl nocny/);
assert.match(hubHtml, /Room Service/);
assert.match(hubHtml, /30 \| 130 zł/);
assert.doesNotMatch(hubHtml, /super-secret-wifi/);
assert.doesNotMatch(hubHtml, /HIDDEN-OFFLINE/);
assert.doesNotMatch(hubHtml, /Żurek/);

const startHub = projectPublicMenu(raw('start'), parseMenuPath(`${USER}/hub`));
assert.equal(startHub.kind, 'restaurant');
assert.equal(startHub.sections.some((section) => section.items.some((dish) => dish.name === 'Koktajl nocny')), false);
assert.equal(startHub.sections.some((section) => section.items.some((dish) => dish.name === 'Żurek')), true);

const expired = projectPublicMenu(
  raw('trial', { trial_ends_at: new Date(Date.now() - 86400000).toISOString() }),
  parseMenuPath(`${USER}/hub`),
);
assert.equal(expired.kind, 'restaurant');
assert.equal(expired.sections.some((section) => section.items.some((dish) => dish.name === 'Koktajl nocny')), false);

const activeTrial = projectPublicMenu(
  raw('trial', { trial_ends_at: new Date(Date.now() + 86400000).toISOString() }),
  parseMenuPath(`${USER}/hub`),
);
assert.equal(activeTrial.kind, 'hub');
assert.equal(activeTrial.sections.some((section) => section.items.some((dish) => dish.name === 'Koktajl nocny')), true);

const freeMenu = projectPublicMenu(raw('free', { hotel_hub_enabled: false }), parseMenuPath(USER));
assert.equal(freeMenu.kind, 'restaurant');
assert.equal(freeMenu.sections.some((section) => section.items.some((dish) => dish.name === 'Żurek')), true);

assert.equal(parseMenuPath('not-a-uuid'), null);
assert.equal(parseMenuPath(`${USER}/../admin`), null);
assert.equal(projectPublicMenu({ profile: null, dishes: [] }, parseMenuPath(USER)), null);

const apiFiles = fs.readdirSync(path.join(root, 'api')).filter((name) => name.endsWith('.js'));
assert.ok(apiFiles.length <= 12, `za dużo funkcji Vercel: ${apiFiles.length}`);

const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const sources = vercel.rewrites.map((rule) => rule.source);
const menuAt = sources.findIndex((source) => source.startsWith('/menu/'));
const catchAt = sources.findIndex((source) => source.includes('?!api'));
assert.ok(menuAt >= 0 && catchAt > menuAt);
const csp = vercel.headers[0].headers.find((header) => header.key === 'Content-Security-Policy');
assert.match(csp.value, /script-src[^;]*'unsafe-inline'/);
assert.ok(vercel.headers[0].headers.some((header) => header.key === 'X-Frame-Options' && header.value === 'DENY'));

const robots = fs.readFileSync(path.join(root, 'public', 'robots.txt'), 'utf8');
for (const bot of ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Googlebot', 'Bingbot']) {
  assert.match(robots, new RegExp(`User-agent: ${bot}`));
}
assert.match(robots, /Allow: \/menu\//);
assert.match(robots, /Disallow: \/api\//);
assert.match(robots, /Disallow: \/verify/);
assert.match(robots, /Disallow: \/promo/);
assert.match(robots, /Sitemap: https:\/\/app\.chefvision\.pl\/sitemap\.xml/);
const llms = fs.readFileSync(path.join(root, 'public', 'llms.txt'), 'utf8');
assert.match(llms, /\/menu\//);

const linkedHtml = buildPublicMenuHtml(
  SPA,
  {
    profile: profile('premium', {
      profile: {
        restaurant_info: {
          about: { enabled: true, description: 'Kuchnia sezonowa przy rynku' },
          access: {
            enabled: true,
            address: 'Rynek 1, Kraków',
            mapsUrl: 'https://maps.google.com/maps?q=Rynek',
          },
          contact: {
            enabled: true,
            phone: '+48111222333',
            email: 'sala@bistro.pl',
            websiteUrl: 'https://bistro.example/menu',
            reservationUrl: 'https://rezerwacje.example/stolik',
            instagram: '@Bistro.Test',
          },
        },
      },
    }),
    dishes: dishes(),
  },
  parseMenuPath(USER),
  'https://app.chefvision.pl',
);
const linkedLd = jsonLd(linkedHtml);
assert.equal(linkedLd.url, `https://app.chefvision.pl/menu/${USER}`);
assert.equal(linkedLd.hasMap, 'https://maps.google.com/maps?q=Rynek');
assert.equal(linkedLd.email, 'sala@bistro.pl');
assert.deepEqual(linkedLd.sameAs, [
  'https://bistro.example/menu',
  'https://maps.google.com/maps?q=Rynek',
  'https://instagram.com/Bistro.Test',
]);
assert.equal(linkedLd.acceptsReservations, true);
assert.equal(linkedLd.potentialAction['@type'], 'ReserveAction');
assert.equal(linkedLd.potentialAction.target, 'https://rezerwacje.example/stolik');
assert.match(linkedHtml, /href="https:\/\/bistro\.example\/menu"/);
assert.match(linkedHtml, /href="https:\/\/maps\.google\.com\/maps\?q=Rynek"/);
assert.match(linkedHtml, /href="https:\/\/rezerwacje\.example\/stolik"/);
assert.match(linkedHtml, /href="https:\/\/instagram\.com\/Bistro\.Test"/);
assert.match(linkedHtml, /mailto:sala@bistro\.pl/);

const unsafeHtml = buildPublicMenuHtml(
  SPA,
  {
    profile: profile('premium', {
      profile: {
        restaurant_info: {
          access: { enabled: true, mapsUrl: 'http://maps.google.com/?q=1' },
          contact: {
            enabled: true,
            email: 'not-an-email',
            websiteUrl: 'javascript:alert(1)',
            reservationUrl: 'http://rezerwacje.example/stolik',
            instagram: 'https://evil.example/profile',
          },
        },
      },
    }),
    dishes: dishes(),
  },
  parseMenuPath(USER),
  'https://app.chefvision.pl',
);
const unsafeLd = jsonLd(unsafeHtml);
assert.equal(unsafeLd.hasMap, undefined);
assert.equal(unsafeLd.sameAs, undefined);
assert.equal(unsafeLd.acceptsReservations, undefined);
assert.equal(unsafeLd.email, undefined);
assert.equal(unsafeLd.url, `https://app.chefvision.pl/menu/${USER}`);
assert.doesNotMatch(unsafeHtml, /javascript:/);
assert.doesNotMatch(unsafeHtml, /http:\/\/maps\.google\.com/);
assert.doesNotMatch(unsafeHtml, /evil\.example/);
assert.doesNotMatch(unsafeHtml, /not-an-email/);

const fromProfileUrl = buildPublicMenuHtml(
  SPA,
  {
    profile: profile('premium', {
      profile: {
        restaurant_info: {
          contact: { enabled: true, instagram: 'https://www.instagram.com/hotel.wroclaw/' },
        },
      },
    }),
    dishes: dishes(),
  },
  parseMenuPath(USER),
  'https://app.chefvision.pl',
);
assert.deepEqual(jsonLd(fromProfileUrl).sameAs, ['https://instagram.com/hotel.wroclaw']);

const hiddenInfo = buildPublicMenuHtml(
  SPA,
  {
    profile: profile('premium', {
      profile: {
        restaurant_info_enabled: true,
        restaurant_info: {
          access: { enabled: false, address: 'Ukryta 1', mapsUrl: 'https://maps.google.com/?q=hidden' },
          contact: {
            enabled: false,
            phone: '+48999',
            email: 'secret@bistro.pl',
            websiteUrl: 'https://secret.example',
            reservationUrl: 'https://secret.example/book',
            instagram: '@secret',
          },
        },
      },
    }),
    dishes: dishes(),
  },
  parseMenuPath(USER),
  'https://app.chefvision.pl',
);
assert.doesNotMatch(hiddenInfo, /Ukryta/);
assert.doesNotMatch(hiddenInfo, /secret@bistro\.pl/);
assert.doesNotMatch(hiddenInfo, /secret\.example/);
assert.doesNotMatch(hiddenInfo, /instagram\.com\/secret/);
assert.equal(jsonLd(hiddenInfo).hasMap, undefined);
assert.equal(jsonLd(hiddenInfo).sameAs, undefined);

const panelOff = buildPublicMenuHtml(
  SPA,
  {
    profile: profile('premium', {
      profile: {
        restaurant_info_enabled: false,
        restaurant_info: {
          access: { enabled: true, address: 'Rynek 9', mapsUrl: 'https://maps.google.com/?q=rynek' },
          contact: { enabled: true, websiteUrl: 'https://bistro.example', email: 'sala@bistro.pl' },
        },
      },
    }),
    dishes: dishes(),
  },
  parseMenuPath(USER),
  'https://app.chefvision.pl',
);
assert.doesNotMatch(panelOff, /Rynek 9/);
assert.doesNotMatch(panelOff, /bistro\.example/);
assert.doesNotMatch(panelOff, /sala@bistro\.pl/);

console.log('public menu html: ok');
