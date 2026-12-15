/**
 * Czysty HTML i JSON-LD publicznego menu.
 * Te same reguły widoczności co gość: isOnline w restauracji,
 * Hotel Hub tylko przy trial/Premium i włączonym hubie.
 */

import { canUseHotelHub, canUseRestaurantInfo } from '../utils/tokens.js';

const SITE_ORIGIN = 'https://app.chefvision.pl';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PUBLIC_MENU_PATH_RE =
  /^\/menu\/([^/]+)(?:\/(?:dish\/([^/]+)|hub(?:\/([^/]+))?(?:\/dish\/([^/]+))?|info))?\/?$/;

const DEFAULT_CATEGORIES = [
  'Śniadania',
  'Przystawki',
  'Zupy',
  'Sałatki',
  'Dania główne',
  'Burgery / Sandwicze',
  'Menu dla dzieci',
  'Dania wegetariańskie / wegańskie',
  'Desery',
  'Dodatki (frytki, sosy, pieczywo)',
  'Napoje zimne',
  'Napoje gorące',
  'Alkohole',
  'Oferta sezonowa',
];

const DIET = {
  vegetarian: { label: 'Vegetarian', schema: 'https://schema.org/VegetarianDiet' },
  vegan: { label: 'Vegan', schema: 'https://schema.org/VeganDiet' },
  halal: { label: 'Halal', schema: 'https://schema.org/HalalDiet' },
  kosher: { label: 'Koszerne', schema: 'https://schema.org/KosherDiet' },
  gluten_free: { label: 'Bezglutenowe', schema: 'https://schema.org/GlutenFreeDiet' },
  lactose_free: { label: 'Bez laktozy', schema: 'https://schema.org/LowLactoseDiet' },
};

const SPICE = {
  mild: 'Łagodne',
  medium: 'Średnio pikantne',
  hot: 'Bardzo ostre',
};

const WEEKDAYS = [
  ['mon', 'Poniedziałek'],
  ['tue', 'Wtorek'],
  ['wed', 'Środa'],
  ['thu', 'Czwartek'],
  ['fri', 'Piątek'],
  ['sat', 'Sobota'],
  ['sun', 'Niedziela'],
];

const HOTEL_INFO_LABELS = {
  contact: 'Kontakt',
  address: 'Adres',
  receptionPhone: 'Telefon recepcji',
  email: 'E-mail',
  receptionHours: 'Godziny recepcji',
  checkIn: 'Check-in',
  checkOut: 'Check-out',
  breakfast: 'Śniadanie',
  spa: 'Spa',
  bar: 'Bar',
  taxiOrder: 'Taksówka',
  parking: 'Parking',
  airportTransfer: 'Transfer lotniskowy',
};

const CURRENCIES = new Set([
  'PLN', 'EUR', 'USD', 'GBP', 'CHF', 'CZK', 'SEK', 'NOK', 'DKK', 'HUF', 'UAH', 'ILS', 'AED', 'CAD', 'AUD',
]);

const MAX_DISHES = 400;

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

function text(value, max = 2000) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

function stringArray(value) {
  if (Array.isArray(value)) {
    return value.map((item) => text(typeof item === 'string' ? item : '', 200)).filter(Boolean);
  }
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return stringArray(parsed);
    } catch {
      /* zwykły tekst */
    }
    return raw.split(/[,;]/).map((part) => text(part, 200)).filter(Boolean);
  }
  return [];
}

function httpsUrl(value) {
  const url = text(value, 2000);
  if (!url.startsWith('https://')) return '';
  return url;
}

function currencyOf(value) {
  const code = text(value, 8).toUpperCase();
  return CURRENCIES.has(code) ? code : 'PLN';
}

function priceOffers(raw, currency) {
  const offers = [];
  for (const part of String(raw || '').split(/[|/]/)) {
    const normalized = part.trim().replace(/\s/g, '').replace(',', '.');
    const match = normalized.match(/\d+(?:\.\d+)?/);
    if (!match) continue;
    offers.push({
      '@type': 'Offer',
      price: match[0],
      priceCurrency: currency,
    });
    if (offers.length >= 4) break;
  }
  return offers;
}

function priceLabel(raw, currency) {
  const value = text(raw, 48);
  if (!value) return '';
  if (currency === 'PLN') return `${value} zł`;
  if (currency === 'EUR') return `€${value}`;
  if (currency === 'USD') return `$${value}`;
  if (currency === 'GBP') return `£${value}`;
  return `${value} ${currency}`;
}

function englishDescription(translations, polish) {
  if (!translations || typeof translations !== 'object') return '';
  const entry = translations.en;
  const desc = entry && typeof entry.description === 'string' ? text(entry.description) : '';
  if (!desc || desc === polish) return '';
  return desc;
}

export function mapPublicDish(row) {
  if (!row || typeof row !== 'object' || !row.id) return null;
  const description = text(row.description);
  const currency = currencyOf(row.menu_price_currency ?? row.menuPriceCurrency);
  const priceRaw = text(row.menu_price ?? row.menuPrice, 48);
  const diets = stringArray(row.dietary_tags ?? row.dietaryTags)
    .map((tag) => DIET[tag])
    .filter(Boolean);
  const spiceKey = text(row.spice_level ?? row.spiceLevel, 20);
  return {
    id: String(row.id).toLowerCase(),
    name: text(row.name, 200),
    description,
    descriptionEn: englishDescription(row.translations, description),
    isOnline: row.isOnline === true,
    visibleInHotelHub: row.visible_in_hotel_hub === true || row.visibleInHotelHub === true,
    category: text(row.category, 120) || 'Inne',
    allergens: stringArray(row.allergens).slice(0, 20),
    diets,
    ingredients: stringArray(row.ingredients).slice(0, 40),
    spice: SPICE[spiceKey] || '',
    priceRaw,
    currency,
    priceLabel: priceLabel(priceRaw, currency),
    offers: priceOffers(priceRaw, currency),
    image: httpsUrl(row.imageUrl ?? row.image_url),
  };
}

function enabledBlock(block) {
  return !block || typeof block !== 'object' || block.enabled !== false;
}

function httpsLink(value) {
  const raw = text(value, 500);
  if (!raw || !/^https:\/\//i.test(raw) || /[\s<>"']/.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    if (!url.hostname.includes('.')) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function instagramLink(value) {
  const raw = text(value, 200);
  if (!raw) return '';
  const fromUrl = raw.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?(?:[?#].*)?$/i);
  let handle = '';
  if (fromUrl) handle = fromUrl[1];
  else if (/^https?:\/\//i.test(raw)) return '';
  else handle = raw.replace(/^@/, '');
  if (!/^[A-Za-z0-9._]{1,30}$/.test(handle)) return '';
  return `https://instagram.com/${handle}`;
}

function publicEmail(value) {
  const email = text(value, 120);
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) return '';
  return email;
}

function publicRestaurantInfo(raw) {
  const empty = {
    about: '',
    address: '',
    phone: '',
    email: '',
    parking: '',
    hours: [],
    events: [],
    mapsUrl: '',
    reservationUrl: '',
    instagramUrl: '',
    websiteUrl: '',
  };
  if (!raw || typeof raw !== 'object') return empty;
  const about = raw.about && typeof raw.about === 'object' ? raw.about : {};
  const access = raw.access && typeof raw.access === 'object' ? raw.access : {};
  const contact = raw.contact && typeof raw.contact === 'object' ? raw.contact : {};
  const hours = raw.hours && typeof raw.hours === 'object' ? raw.hours : {};
  const events = raw.events && typeof raw.events === 'object' ? raw.events : {};
  const weekly = hours.weekly && typeof hours.weekly === 'object' ? hours.weekly : {};
  const hourLines = enabledBlock(hours)
    ? WEEKDAYS.map(([key, label]) => {
        const day = weekly[key];
        if (!day || typeof day !== 'object') return '';
        if (day.closed === true) return `${label}: nieczynne`;
        const from = text(day.from, 8);
        const to = text(day.to, 8);
        if (!from && !to) return '';
        return `${label}: ${from || '—'}–${to || '—'}`;
      }).filter(Boolean)
    : [];
  const eventItems = enabledBlock(events) && Array.isArray(events.items)
    ? events.items.slice(0, 12).map((item) => ({
        title: text(item?.title, 200),
        date: text(item?.date, 40),
        description: text(item?.description, 500),
      })).filter((item) => item.title)
    : [];
  const contactOn = enabledBlock(contact);
  const accessOn = enabledBlock(access);
  return {
    about: enabledBlock(about) ? text(about.description, 600) : '',
    address: accessOn ? text(access.address, 240) : '',
    phone: contactOn ? text(contact.phone, 40) : '',
    email: contactOn ? publicEmail(contact.email) : '',
    parking: accessOn ? text(access.parking, 240) : '',
    hours: hourLines,
    events: eventItems,
    mapsUrl: accessOn ? httpsLink(access.mapsUrl) : '',
    reservationUrl: contactOn ? httpsLink(contact.reservationUrl) : '',
    instagramUrl: contactOn ? instagramLink(contact.instagram) : '',
    websiteUrl: contactOn ? httpsLink(contact.websiteUrl) : '',
  };
}

function hotelInfoLines(fields) {
  if (!fields || typeof fields !== 'object') return [];
  const lines = [];
  for (const [key, label] of Object.entries(HOTEL_INFO_LABELS)) {
    const value = text(fields[key], 300);
    if (value) lines.push(`${label}: ${value}`);
  }
  const attractions = Array.isArray(fields.attractions) ? fields.attractions : [];
  for (const attraction of attractions.slice(0, 12)) {
    const name = text(attraction?.name, 200);
    if (name) lines.push(`Atrakcja: ${name}`);
  }
  return lines;
}

function isInfoSection(section) {
  const type = text(section.section_type ?? section.sectionType, 20);
  const name = text(section.name, 200);
  return type === 'info' || name === 'Informacje o hotelu';
}

function sectionVisible(section) {
  return section.is_visible !== false && section.isVisible !== false;
}

function categoryOrder(profile) {
  const custom = Array.isArray(profile?.menu_categories)
    ? profile.menu_categories.map((item) => text(item, 120)).filter(Boolean)
    : [];
  return custom.length > 0 ? custom : DEFAULT_CATEGORIES;
}

function groupRestaurantDishes(dishes, order) {
  const groups = new Map();
  for (const dish of dishes) {
    if (!groups.has(dish.category)) groups.set(dish.category, []);
    groups.get(dish.category).push(dish);
  }
  const index = new Map(order.map((name, i) => [name.toLowerCase(), i]));
  return [...groups.entries()]
    .sort((a, b) => {
      const ia = index.get(a[0].toLowerCase());
      const ib = index.get(b[0].toLowerCase());
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return a[0].localeCompare(b[0], 'pl');
    })
    .map(([name, items]) => ({ name, description: '', notes: [], items }));
}

function availabilityLabel(section) {
  const mode = text(section.availability_mode ?? section.availabilityMode, 20);
  if (mode === '24h' || !mode) return mode === '24h' ? 'Dostępne 24h' : '';
  const from = text(section.availability_from ?? section.availabilityFrom, 8);
  const to = text(section.availability_to ?? section.availabilityTo, 8);
  if (!from && !to) return '';
  return `Dostępne od ${from || '—'} do ${to || '—'}`;
}

function hubSections(raw, dishes) {
  const byId = new Map(dishes.map((dish) => [dish.id, dish]));
  const sections = (raw.sections || [])
    .filter(sectionVisible)
    .slice()
    .sort((a, b) => Number(a.sort_order ?? a.sortOrder ?? 0) - Number(b.sort_order ?? b.sortOrder ?? 0));
  const categories = (raw.categories || []).slice().sort(
    (a, b) => Number(a.sort_order ?? a.sortOrder ?? 0) - Number(b.sort_order ?? b.sortOrder ?? 0),
  );
  const assignments = raw.assignments || [];
  return sections.map((section) => {
    const id = String(section.id).toLowerCase();
    const notes = [];
    const availability = availabilityLabel(section);
    if (availability) notes.push(availability);
    const serviceNotes = text(section.service_notes ?? section.serviceNotes, 500);
    if (serviceNotes) notes.push(serviceNotes);
    if (isInfoSection(section)) {
      notes.push(...hotelInfoLines(section.info_fields ?? section.infoFields));
      return {
        id,
        name: text(section.name, 200) || 'Informacje',
        description: text(section.description, 500),
        notes,
        items: [],
      };
    }
    const cats = categories.filter((cat) => String(cat.section_id ?? cat.sectionId).toLowerCase() === id);
    const items = [];
    const seen = new Set();
    const buckets = cats.length > 0 ? cats : [{ id: '', name: text(section.name, 200) || 'Menu' }];
    const grouped = [];
    for (const cat of buckets) {
      const catId = cat.id ? String(cat.id).toLowerCase() : '';
      const catItems = [];
      for (const assignment of assignments) {
        if (String(assignment.section_id ?? assignment.sectionId).toLowerCase() !== id) continue;
        const assignmentCat = String(assignment.category_id ?? assignment.categoryId ?? '').toLowerCase();
        if (catId && assignmentCat !== catId) continue;
        const dish = byId.get(String(assignment.dish_id ?? assignment.dishId).toLowerCase());
        if (!dish || seen.has(dish.id) || !dish.name) continue;
        seen.add(dish.id);
        catItems.push(dish);
        items.push(dish);
      }
      if (catItems.length > 0) {
        grouped.push({
          name: text(cat.name, 200) || 'Menu',
          description: '',
          notes: [],
          items: catItems,
        });
      }
    }
    return {
      id,
      name: text(section.name, 200) || 'Sekcja',
      description: text(section.description, 500),
      notes,
      items,
      grouped,
    };
  });
}

function clipMeta(value, max) {
  const clean = text(value, max + 20);
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trim()}…`;
}

function restaurantName(profile) {
  return text(profile.restaurant_name ?? profile.name, 160) || 'Restauracja';
}

export function parseMenuPath(menuPath) {
  const cleaned = String(menuPath || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!cleaned || cleaned.length > 300 || cleaned.includes('..') || cleaned.includes('\\')) return null;
  let decoded = cleaned;
  try {
    decoded = decodeURIComponent(cleaned);
  } catch {
    decoded = cleaned;
  }
  const match = `/menu/${decoded}`.match(PUBLIC_MENU_PATH_RE);
  if (!match) return null;
  const userId = text(match[1], 80);
  if (!isUuid(userId)) return null;
  const dishId = text(match[2] || match[4] || '', 80).toLowerCase();
  const hubSectionId = text(match[3] || '', 80).toLowerCase();
  const source = `/menu/${decoded}`;
  const isHub = source.includes('/hub');
  const isInfo = /\/info(?:\/|$)/.test(source);
  let mode = 'restaurant';
  if (isHub) mode = hubSectionId ? 'hub-section' : 'hub';
  else if (isInfo) mode = 'info';
  else if (dishId) mode = 'dish';
  return {
    userId: userId.toLowerCase(),
    dishId: isUuid(dishId) ? dishId : '',
    hubSectionId: isUuid(hubSectionId) ? hubSectionId : '',
    mode,
  };
}

export function menuPathFromRequest(req) {
  const raw = req?.url || '/';
  let url;
  try {
    url = new URL(raw, 'http://localhost');
  } catch {
    return '';
  }
  const queryValue = url.searchParams.get('menuPath')
    || (req.query
      ? (Array.isArray(req.query.menuPath) ? req.query.menuPath.join('/') : req.query.menuPath)
      : '');
  if (queryValue) return String(queryValue);
  if (url.pathname.startsWith('/menu/')) {
    return decodeURIComponent(url.pathname.replace(/^\/menu\//, '').replace(/\/$/, ''));
  }
  return '';
}

export function resolvePublicOrigin(req) {
  const hostHeader = req?.headers?.['x-forwarded-host'] || req?.headers?.host || '';
  const host = String(Array.isArray(hostHeader) ? hostHeader[0] : hostHeader).split(',')[0].trim();
  const protoHeader = req?.headers?.['x-forwarded-proto'] || 'https';
  const proto = String(Array.isArray(protoHeader) ? protoHeader[0] : protoHeader).split(',')[0].trim() || 'https';
  if (!host || /^(localhost|127\.0\.0\.1)(:|$)/.test(host)) return SITE_ORIGIN;
  return `${proto}://${host}`;
}

/**
 * @returns {null | {title, description, canonicalPath, image, name, address, phone, sections, pageUrl}}
 */
export function projectPublicMenu(raw, route) {
  const profile = raw?.profile;
  if (!profile?.id || !route?.userId) return null;
  const name = restaurantName(profile);
  const infoAllowed = canUseRestaurantInfo(profile) && profile.restaurant_info_enabled === true;
  const info = infoAllowed ? publicRestaurantInfo(profile.restaurant_info) : publicRestaurantInfo(null);
  const hubAllowed = canUseHotelHub(profile) && profile.hotel_hub_enabled === true;
  const dishes = (raw.dishes || []).map(mapPublicDish).filter((dish) => dish && dish.name).slice(0, MAX_DISHES);
  const online = dishes.filter((dish) => dish.isOnline);
  const image = httpsUrl(profile.cover_url) || httpsUrl(profile.logo_url);

  let kind = 'restaurant';
  if (route.mode === 'info' && infoAllowed) kind = 'info';
  else if ((route.mode === 'hub' || route.mode === 'hub-section') && hubAllowed) kind = 'hub';

  let sections = [];
  let hubSectionId = '';
  let hubHeading = '';
  const flattenHub = (section) => ({
    name: section.name,
    description: section.description,
    notes: section.notes,
    items: section.items,
  });
  if (kind === 'hub') {
    const built = hubSections(raw, dishes);
    if (route.mode === 'hub-section' && route.hubSectionId) {
      const found = built.find((section) => section.id === route.hubSectionId);
      if (found) {
        hubHeading = found.name;
        hubSectionId = found.id;
        sections = found.grouped && found.grouped.length > 0
          ? found.grouped.map((group, index) => ({
              ...group,
              notes: index === 0 ? found.notes : [],
              description: index === 0 ? (found.description || group.description) : '',
            }))
          : [flattenHub(found)];
      } else {
        sections = built.map(flattenHub);
      }
    } else {
      sections = built.map(flattenHub);
    }
  } else if (kind === 'info') {
    sections = [];
  } else {
    sections = groupRestaurantDishes(online, categoryOrder(profile));
  }

  const visibleIds = new Set(sections.flatMap((section) => (section.items || []).map((dish) => dish.id)));
  const focused = route.dishId && visibleIds.has(route.dishId)
    ? dishes.find((dish) => dish.id === route.dishId) || null
    : null;
  const base = `/menu/${route.userId}`;
  let canonicalPath = base;
  if (kind === 'info') canonicalPath = `${base}/info`;
  else if (kind === 'hub') canonicalPath = hubSectionId ? `${base}/hub/${hubSectionId}` : `${base}/hub`;
  else if (route.mode === 'dish' && focused) canonicalPath = `${base}/dish/${focused.id}`;

  const dishCount = sections.reduce((sum, section) => sum + section.items.length, 0);
  const about = info.about;
  const description = clipMeta(
    about || (dishCount > 0
      ? `Menu ${name}: ${dishCount} pozycji w karcie dań.`
      : `Menu ${name}. Cyfrowa karta dań ChefVision.`),
    160,
  );
  let title = `${name} — menu`;
  if (kind === 'hub') {
    title = hubHeading ? `${hubHeading} — ${name}` : `${name} — Hotel Hub`;
  } else if (kind === 'info') title = `${name} — informacje`;
  else if (focused) title = `${focused.name} — ${name}`;
  title = clipMeta(title, 70);

  return {
    kind,
    name,
    title,
    description,
    canonicalPath,
    image,
    address: info.address,
    phone: info.phone,
    email: info.email,
    parking: info.parking,
    mapsUrl: info.mapsUrl,
    reservationUrl: info.reservationUrl,
    instagramUrl: info.instagramUrl,
    websiteUrl: info.websiteUrl,
    about,
    hours: kind === 'info' ? info.hours : [],
    events: kind === 'info' ? info.events : [],
    sections,
    focusedId: focused?.id || '',
  };
}

function dishArticle(dish) {
  const parts = [`<article><h3>${escapeHtml(dish.name)}</h3>`];
  if (dish.description) parts.push(`<p>${escapeHtml(dish.description)}</p>`);
  if (dish.descriptionEn) parts.push(`<p lang="en">${escapeHtml(dish.descriptionEn)}</p>`);
  if (dish.priceLabel) parts.push(`<p>Cena: ${escapeHtml(dish.priceLabel)}</p>`);
  parts.push(
    `<p>Alergeny: ${escapeHtml(dish.allergens.length > 0 ? dish.allergens.join(', ') : 'Brak głównych alergenów')}</p>`,
  );
  if (dish.diets.length > 0) {
    parts.push(`<p>Dieta: ${escapeHtml(dish.diets.map((diet) => diet.label).join(', '))}</p>`);
  }
  if (dish.spice) parts.push(`<p>Ostrość: ${escapeHtml(dish.spice)}</p>`);
  if (dish.ingredients.length > 0) {
    parts.push(`<p>Składniki: ${escapeHtml(dish.ingredients.join(', '))}</p>`);
  }
  parts.push('</article>');
  return parts.join('');
}

function renderBody(view) {
  const chunks = ['<main class="cv-bot-menu">', `<h1>${escapeHtml(view.name)}</h1>`];
  if (view.about) chunks.push(`<p>${escapeHtml(view.about)}</p>`);
  if (view.address) chunks.push(`<p>Adres: ${escapeHtml(view.address)}</p>`);
  if (view.phone) chunks.push(`<p>Telefon: ${escapeHtml(view.phone)}</p>`);
  if (view.email) chunks.push(`<p>E-mail: <a href="mailto:${escapeHtml(view.email)}">${escapeHtml(view.email)}</a></p>`);
  if (view.websiteUrl) chunks.push(`<p>Strona www: <a href="${escapeHtml(view.websiteUrl)}">${escapeHtml(view.websiteUrl)}</a></p>`);
  if (view.mapsUrl) chunks.push(`<p>Mapa: <a href="${escapeHtml(view.mapsUrl)}">${escapeHtml(view.mapsUrl)}</a></p>`);
  if (view.reservationUrl) chunks.push(`<p>Rezerwacja: <a href="${escapeHtml(view.reservationUrl)}">${escapeHtml(view.reservationUrl)}</a></p>`);
  if (view.instagramUrl) chunks.push(`<p>Instagram: <a href="${escapeHtml(view.instagramUrl)}">${escapeHtml(view.instagramUrl)}</a></p>`);
  if (view.parking && view.kind === 'info') chunks.push(`<p>Parking: ${escapeHtml(view.parking)}</p>`);
  if (view.hours.length > 0) {
    chunks.push('<section><h2>Godziny</h2>');
    for (const line of view.hours) chunks.push(`<p>${escapeHtml(line)}</p>`);
    chunks.push('</section>');
  }
  if (view.events.length > 0) {
    chunks.push('<section><h2>Wydarzenia</h2>');
    for (const event of view.events) {
      chunks.push(`<article><h3>${escapeHtml(event.title)}</h3>`);
      if (event.date) chunks.push(`<p>${escapeHtml(event.date)}</p>`);
      if (event.description) chunks.push(`<p>${escapeHtml(event.description)}</p>`);
      chunks.push('</article>');
    }
    chunks.push('</section>');
  }
  for (const section of view.sections) {
    chunks.push('<section>');
    chunks.push(`<h2>${escapeHtml(section.name)}</h2>`);
    if (section.description) chunks.push(`<p>${escapeHtml(section.description)}</p>`);
    for (const note of section.notes || []) chunks.push(`<p>${escapeHtml(note)}</p>`);
    for (const dish of section.items || []) chunks.push(dishArticle(dish));
    chunks.push('</section>');
  }
  chunks.push('</main>');
  return chunks.join('');
}

export function buildMenuJsonLd(view, origin) {
  const pageUrl = `${origin}${view.canonicalPath}`;
  const restaurant = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': `${pageUrl}#restaurant`,
    name: view.name,
    url: `${origin}/menu/${view.canonicalPath.split('/')[2]}`,
    inLanguage: 'pl',
  };
  if (view.description) restaurant.description = view.description;
  if (view.image) restaurant.image = view.image;
  if (view.address) {
    restaurant.address = { '@type': 'PostalAddress', streetAddress: view.address };
  }
  if (view.phone) restaurant.telephone = view.phone;
  if (view.email) restaurant.email = view.email;
  if (view.mapsUrl) restaurant.hasMap = view.mapsUrl;
  const sameAs = [view.websiteUrl, view.mapsUrl, view.instagramUrl].filter(Boolean);
  if (sameAs.length > 0) restaurant.sameAs = sameAs;
  if (view.reservationUrl) {
    restaurant.acceptsReservations = true;
    restaurant.potentialAction = {
      '@type': 'ReserveAction',
      target: view.reservationUrl,
    };
  }
  const menuSections = [];
  for (const section of view.sections) {
    const items = (section.items || []).filter((dish) => dish.name);
    if (items.length === 0) continue;
    menuSections.push({
      '@type': 'MenuSection',
      name: section.name,
      ...(section.description ? { description: section.description } : {}),
      hasMenuItem: items.map((dish) => {
        const item = {
          '@type': 'MenuItem',
          name: dish.name,
          url: `${origin}/menu/${view.canonicalPath.split('/')[2]}/dish/${dish.id}`,
        };
        if (dish.description) item.description = dish.description;
        if (dish.image) item.image = dish.image;
        if (dish.offers.length === 1) item.offers = dish.offers[0];
        else if (dish.offers.length > 1) item.offers = dish.offers;
        if (dish.diets.length === 1) item.suitableForDiet = dish.diets[0].schema;
        else if (dish.diets.length > 1) item.suitableForDiet = dish.diets.map((diet) => diet.schema);
        if (dish.allergens.length > 0) {
          item.additionalProperty = {
            '@type': 'PropertyValue',
            name: 'allergens',
            value: dish.allergens.join(', '),
          };
        }
        return item;
      }),
    });
  }
  if (menuSections.length > 0) {
    restaurant.hasMenu = {
      '@type': 'Menu',
      '@id': `${pageUrl}#menu`,
      name: view.kind === 'hub' ? `${view.name} — Hotel Hub` : `${view.name} — menu`,
      inLanguage: 'pl',
      hasMenuSection: menuSections,
    };
  }
  return restaurant;
}

function jsonLdScript(data) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">${json}</script>`;
}

function replaceTitle(html, title) {
  const tag = `<title>${escapeHtml(title)}</title>`;
  if (/<title>[\s\S]*?<\/title>/i.test(html)) {
    return html.replace(/<title>[\s\S]*?<\/title>/i, tag);
  }
  return html.replace(/<head>/i, `<head>${tag}`);
}

function replaceMeta(html, attr, key, content) {
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;
  const re = new RegExp(
    `<meta\\s+${attr}=(["'])${key}\\1\\s+content=(["'])[\\s\\S]*?\\2\\s*/?>`,
    'i',
  );
  if (re.test(html)) return html.replace(re, tag);
  return html.replace(/<\/head>/i, `${tag}\n</head>`);
}

const BOT_STYLE = '<style>.cv-bot-menu{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;clip-path:inset(50%)!important;white-space:nowrap!important;border:0!important}</style>';

export function injectSpaHtml(spaHtml, view, origin) {
  const pageUrl = `${origin}${view.canonicalPath}`;
  const jsonLd = buildMenuJsonLd(view, origin);
  const body = renderBody(view);
  let html = spaHtml;
  html = replaceTitle(html, view.title);
  html = replaceMeta(html, 'name', 'description', view.description);
  html = replaceMeta(html, 'property', 'og:title', view.title);
  html = replaceMeta(html, 'property', 'og:description', view.description);
  html = replaceMeta(html, 'property', 'og:url', pageUrl);
  html = replaceMeta(html, 'property', 'og:type', 'website');
  if (view.image) html = replaceMeta(html, 'property', 'og:image', view.image);
  const headExtra = `${BOT_STYLE}\n<link rel="canonical" href="${escapeHtml(pageUrl)}" />\n${jsonLdScript(jsonLd)}\n`;
  html = html.replace(/<\/head>/i, `${headExtra}</head>`);
  if (/<div id="root">\s*<\/div>/.test(html)) {
    html = html.replace(/<div id="root">\s*<\/div>/, `<div id="root">${body}</div>`);
  } else {
    html = html.replace(/<body([^>]*)>/i, `<body$1>${body}`);
  }
  return html;
}

export function buildPublicMenuHtml(spaHtml, raw, route, origin = SITE_ORIGIN) {
  const view = projectPublicMenu(raw, route);
  if (!view || !spaHtml) return null;
  return injectSpaHtml(spaHtml, view, origin);
}
