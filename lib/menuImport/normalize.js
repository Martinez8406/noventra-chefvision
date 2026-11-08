/** Canonical allergens stored on dishes (see constants.tsx ALLERGENS_LIST). */
export const CANONICAL_ALLERGENS = [
  'Gluten',
  'Laktoza',
  'Orzechy',
  'Skorupiaki',
  'Jaja',
  'Ryby',
  'Soja',
  'Gorczyca',
];

const CURRENCIES = new Set([
  'PLN',
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'CZK',
  'SEK',
  'NOK',
  'DKK',
  'HUF',
  'UAH',
  'ILS',
  'AED',
  'CAD',
  'AUD',
]);

const ALLERGEN_RULES = [
  { id: 'Gluten', test: /gluten|pszenic|wheat|zboz/ },
  { id: 'Laktoza', test: /laktoz|mleko|mlecz|milk|dairy|lactose/ },
  { id: 'Orzechy', test: /orzech|orzeszk|nuts|peanut|migdal|nerkowc/ },
  { id: 'Skorupiaki', test: /skorupiak|krewet|shellfish|crustace/ },
  { id: 'Jaja', test: /jaj[aek]|egg/ },
  { id: 'Ryby', test: /ryb|fish/ },
  { id: 'Soja', test: /soj|soy/ },
  { id: 'Gorczyca', test: /gorczyc|mustard/ },
];

export function foldText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

export function normalizeMenuPrice(raw) {
  if (raw == null) return '';
  let text = String(raw).trim().toLowerCase();
  if (!text) return '';
  text = text.replace(/\s/g, '');
  text = text.replace(/(zł|pln|eur|usd|gbp|chf|€|\$)/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text)) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(text)) {
    text = text.replace(/,/g, '');
  } else {
    text = text.replace(/(\d),(\d{1,2})$/, '$1.$2');
  }
  text = text.replace(/[^\d.]/g, '');
  if (!text || text === '.') return '';
  const amount = Number(text);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000) return '';
  const rounded = Math.round(amount * 100) / 100;
  return String(rounded);
}

export function normalizeCurrency(raw) {
  const code = String(raw || '')
    .trim()
    .toUpperCase();
  if (CURRENCIES.has(code)) return code;
  return 'PLN';
}

export function mapAllergens(raw) {
  const source = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;/|]/)
      : [];
  const mapped = [];
  const unmapped = [];
  for (const item of source) {
    const label = String(item || '').trim();
    if (!label) continue;
    const folded = foldText(label);
    const hit = ALLERGEN_RULES.find((rule) => rule.test.test(folded));
    if (hit) {
      if (!mapped.includes(hit.id)) mapped.push(hit.id);
    } else if (!unmapped.includes(label)) {
      unmapped.push(label.slice(0, 40));
    }
  }
  return { allergens: mapped, unmapped };
}

function pickString(row, keys) {
  for (const key of keys) {
    const value = row?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

export function extractDishArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== 'object') return [];
  for (const key of ['dishes', 'items', 'positions', 'pozycje', 'dania', 'menu']) {
    const value = parsed[key];
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object' && Array.isArray(value.dishes)) return value.dishes;
  }
  return [];
}

function cleanLine(value, max) {
  return String(value || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Turn a model JSON payload into dishes that match the app menu fields.
 * Original wording is kept (Polish menus stay Polish). Translations stay empty
 * so the existing translate pipeline can fill them after save.
 */
export function normalizeMenuDraft(parsed) {
  const rows = extractDishArray(parsed).slice(0, 120);
  const dishes = [];
  const warnings = [];

  rows.forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    const name = cleanLine(pickString(row, ['name', 'nazwa', 'title', 'dish']), 140);
    if (!name) return;

    let description = cleanLine(
      pickString(row, ['description', 'opis', 'desc', 'details']),
      800,
    );
    const price = normalizeMenuPrice(pickString(row, ['price', 'cena', 'amount']));
    const currency = normalizeCurrency(pickString(row, ['currency', 'waluta']));
    const category = cleanLine(pickString(row, ['category', 'kategoria', 'section', 'sekcja']), 80);
    const { allergens, unmapped } = mapAllergens(row.allergens ?? row.alergeny ?? row.allergen);

    if (unmapped.length > 0) {
      const note = `Alergeny: ${unmapped.join(', ')}`;
      if (!foldText(description).includes(foldText(unmapped[0]))) {
        description = cleanLine(description ? `${description} ${note}` : note, 800);
      }
      warnings.push(`Pozycja „${name}”: alergeny spoza listy aplikacji (${unmapped.join(', ')}) dopisano do opisu.`);
    }

    dishes.push({
      name,
      description,
      price,
      currency,
      category,
      allergens,
      sourceIndex: index,
    });
  });

  if (dishes.length === 0) {
    warnings.push('Nie znaleziono pozycji menu. Sprawdź, czy plik to karta dań.');
  }

  return { dishes, warnings };
}
