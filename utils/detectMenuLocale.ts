import type { PublicMenuLocale } from '../types';
import { MENU_TRANSLATION_LOCALES_FREE, MENU_TRANSLATION_LOCALES_FULL } from './tokens.js';

/** Języki przełącznika publicznego menu. `pl` to oryginał, reszta to tłumaczenia. */
const PUBLIC_MENU_LOCALES = [
  'pl',
  'en',
  'he',
  'ar',
  'uk',
  'de',
  'es',
  'it',
  'ko',
  'ja',
  'fr',
  'cs',
  'nl',
  'zh',
] as const satisfies readonly PublicMenuLocale[];

const LOCALE_SET = new Set<string>(PUBLIC_MENU_LOCALES);

/**
 * Przestarzały kod hebrajskiego (`iw`) z starszych przeglądarek.
 * Znacznik `en-US` NIE jest tu aliasem hebrajskiego: w menu jest jeden angielski (`en`).
 * Osobno: zapisany w localStorage klucz `en-us` to stary slot, migrowany w resolveInitialMenuLocale.
 */
const PRIMARY_ALIASES: Record<string, PublicMenuLocale> = {
  iw: 'he',
};

export function isPublicMenuLocale(value: string): value is PublicMenuLocale {
  return LOCALE_SET.has(value);
}

function uniqueLocales(values: readonly string[]): PublicMenuLocale[] {
  const out: PublicMenuLocale[] = [];
  for (const value of values) {
    if (!isPublicMenuLocale(value) || out.includes(value)) continue;
    out.push(value);
  }
  return out;
}

/**
 * Języki dostępne w przełączniku dla tej karty.
 * Plan darmowy (znak wodny): polski oraz MENU_TRANSLATION_LOCALES_FREE (en).
 * Pozostałe plany: pełna lista menu.
 */
export function menuLocalesOffered(freePlan: boolean): readonly PublicMenuLocale[] {
  const translated = freePlan ? MENU_TRANSLATION_LOCALES_FREE : MENU_TRANSLATION_LOCALES_FULL;
  return uniqueLocales(['pl', ...translated]);
}

/**
 * Mapuje znacznik BCP 47 (navigator.languages) na język menu.
 * `de-DE` → `de`. `en-GB`, `en-US` i pozostałe `en-*` → `en`.
 * Każdy `zh-*` → `zh` (w menu jest jeden chiński).
 * Zwraca null, gdy język nie jest obsługiwany.
 */
export function mapLanguageTagToMenuLocale(tag: string): PublicMenuLocale | null {
  if (typeof tag !== 'string') return null;
  const normalized = tag.trim().toLowerCase().replace(/_/g, '-');
  if (!normalized) return null;

  const base = normalized.split('-u-')[0].split('-t-')[0].split('-x-')[0];
  const primary = base.split('-').find((part) => part.length > 0) ?? '';
  if (!/^[a-z]{2,3}$/.test(primary)) return null;

  const alias = PRIMARY_ALIASES[primary];
  if (alias) return alias;
  if (LOCALE_SET.has(primary)) return primary as PublicMenuLocale;
  return null;
}

/** Pierwszy obsługiwany i dozwolony język. Gdy żaden nie pasuje — polski. */
export function pickMenuLocaleFromLanguages(
  languageTags: readonly string[] | null | undefined,
  allowed: readonly PublicMenuLocale[],
): PublicMenuLocale {
  const allowedSet = new Set<PublicMenuLocale>(allowed);
  for (const tag of languageTags ?? []) {
    const mapped = mapLanguageTagToMenuLocale(tag);
    if (mapped && allowedSet.has(mapped)) return mapped;
  }
  return 'pl';
}

/**
 * navigator.languages, a gdy lista jest pusta — navigator.language.
 * Czysta funkcja: obiekt przeglądarki podaje wołający.
 */
export function browserLanguageTagsFrom(
  nav: { languages?: readonly string[] | null; language?: string | null } | null | undefined,
): string[] {
  if (!nav) return [];
  const list = Array.isArray(nav.languages) ? nav.languages : [];
  const tags = list.filter((tag) => typeof tag === 'string' && tag.trim().length > 0);
  if (tags.length > 0) return tags;
  if (typeof nav.language === 'string' && nav.language.trim()) return [nav.language];
  return [];
}

export interface ResolvedMenuLocale {
  locale: PublicMenuLocale;
  /**
   * Zapis do localStorage tylko przy migracji starego `en-us`
   * albo gdy plan darmowy obcina niedozwolony zapisany język.
   * Auto-wykrycie nie jest zapisywane.
   */
  persist: PublicMenuLocale | null;
}

/**
 * Zapisany wybór gościa (w tym migracja `en-us` i ograniczenie planu darmowego)
 * ma pierwszeństwo. Bez ważnego zapisu — język telefonu/przeglądarki.
 */
export function resolveInitialMenuLocale(input: {
  stored: string | null | undefined;
  languageTags?: readonly string[] | null;
  freePlan: boolean;
}): ResolvedMenuLocale {
  const freePlan = Boolean(input.freePlan);
  const allowed = menuLocalesOffered(freePlan);
  const stored = typeof input.stored === 'string' ? input.stored : null;

  if (stored === 'en-us') {
    const nextLocale: PublicMenuLocale = freePlan ? 'en' : 'he';
    return { locale: nextLocale, persist: nextLocale };
  }

  if (stored && isPublicMenuLocale(stored)) {
    if (allowed.includes(stored)) return { locale: stored, persist: null };
    return { locale: 'pl', persist: 'pl' };
  }

  return {
    locale: pickMenuLocaleFromLanguages(input.languageTags, allowed),
    persist: null,
  };
}
