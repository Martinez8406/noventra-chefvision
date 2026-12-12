import assert from 'node:assert/strict';
import {
  browserLanguageTagsFrom,
  mapLanguageTagToMenuLocale,
  menuLocalesOffered,
  pickMenuLocaleFromLanguages,
  resolveInitialMenuLocale,
} from '../utils/detectMenuLocale.ts';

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

const FULL = ['pl', 'en', 'he', 'ar', 'uk', 'de', 'es', 'it', 'ko', 'ja', 'fr', 'cs', 'nl', 'zh'];

check('paid switcher offers every menu language, free offers Polish and English', () => {
  assert.deepEqual(menuLocalesOffered(false), FULL);
  assert.deepEqual(menuLocalesOffered(true), ['pl', 'en']);
});

check('maps regional tags onto the single menu locale', () => {
  assert.equal(mapLanguageTagToMenuLocale('de-DE'), 'de');
  assert.equal(mapLanguageTagToMenuLocale('de_AT'), 'de');
  assert.equal(mapLanguageTagToMenuLocale('en-GB'), 'en');
  assert.equal(mapLanguageTagToMenuLocale('en-US'), 'en');
  assert.equal(mapLanguageTagToMenuLocale('en-us'), 'en');
  assert.equal(mapLanguageTagToMenuLocale('EN_us'), 'en');
  assert.equal(mapLanguageTagToMenuLocale('en-AU'), 'en');
  assert.equal(mapLanguageTagToMenuLocale('en'), 'en');
  assert.equal(mapLanguageTagToMenuLocale('en-GB-u-ca-gregory'), 'en');
  assert.equal(mapLanguageTagToMenuLocale('pl-PL'), 'pl');
  assert.equal(mapLanguageTagToMenuLocale('fr-CA'), 'fr');
  assert.equal(mapLanguageTagToMenuLocale('es-MX'), 'es');
  assert.equal(mapLanguageTagToMenuLocale('es-419'), 'es');
  assert.equal(mapLanguageTagToMenuLocale('it-IT'), 'it');
  assert.equal(mapLanguageTagToMenuLocale('nl-BE'), 'nl');
  assert.equal(mapLanguageTagToMenuLocale('cs-CZ'), 'cs');
  assert.equal(mapLanguageTagToMenuLocale('uk-UA'), 'uk');
  assert.equal(mapLanguageTagToMenuLocale('ar-SA'), 'ar');
  assert.equal(mapLanguageTagToMenuLocale('he-IL'), 'he');
  assert.equal(mapLanguageTagToMenuLocale('ja-JP'), 'ja');
  assert.equal(mapLanguageTagToMenuLocale('ko-KR'), 'ko');
});

check('maps every Chinese tag to the one Chinese menu language', () => {
  assert.equal(mapLanguageTagToMenuLocale('zh'), 'zh');
  assert.equal(mapLanguageTagToMenuLocale('zh-CN'), 'zh');
  assert.equal(mapLanguageTagToMenuLocale('zh-Hans'), 'zh');
  assert.equal(mapLanguageTagToMenuLocale('zh-Hans-CN'), 'zh');
  assert.equal(mapLanguageTagToMenuLocale('zh-Hant-TW'), 'zh');
  assert.equal(mapLanguageTagToMenuLocale('zh-HK'), 'zh');
});

check('maps the legacy Hebrew code and ignores unsupported tags', () => {
  assert.equal(mapLanguageTagToMenuLocale('iw'), 'he');
  assert.equal(mapLanguageTagToMenuLocale('iw-IL'), 'he');
  assert.equal(mapLanguageTagToMenuLocale('pt-BR'), null);
  assert.equal(mapLanguageTagToMenuLocale('sv-SE'), null);
  assert.equal(mapLanguageTagToMenuLocale('und'), null);
  assert.equal(mapLanguageTagToMenuLocale('english'), null);
  assert.equal(mapLanguageTagToMenuLocale(''), null);
  assert.equal(mapLanguageTagToMenuLocale('   '), null);
});

check('picks the first allowed language and otherwise Polish', () => {
  assert.equal(pickMenuLocaleFromLanguages(['pt-BR', 'de-DE', 'en-GB'], FULL), 'de');
  assert.equal(pickMenuLocaleFromLanguages(['fr-FR', 'de-DE'], FULL), 'fr');
  assert.equal(pickMenuLocaleFromLanguages(['', '  ', 'it-IT'], FULL), 'it');
  assert.equal(pickMenuLocaleFromLanguages(['de-DE', 'en-GB'], ['pl', 'en']), 'en');
  assert.equal(pickMenuLocaleFromLanguages(['de-DE', 'fr-FR'], ['pl', 'en']), 'pl');
  assert.equal(pickMenuLocaleFromLanguages(['pl-PL', 'de-DE'], ['pl', 'en']), 'pl');
  assert.equal(pickMenuLocaleFromLanguages([], FULL), 'pl');
  assert.equal(pickMenuLocaleFromLanguages(null, FULL), 'pl');
});

check('reads navigator.languages and falls back to navigator.language', () => {
  assert.deepEqual(
    browserLanguageTagsFrom({ languages: ['de-DE', 'en-US'], language: 'pl' }),
    ['de-DE', 'en-US'],
  );
  assert.deepEqual(browserLanguageTagsFrom({ languages: [], language: 'de-DE' }), ['de-DE']);
  assert.deepEqual(browserLanguageTagsFrom({ languages: null, language: 'fr-FR' }), ['fr-FR']);
  assert.deepEqual(browserLanguageTagsFrom({ languages: [''], language: 'ja' }), ['ja']);
  assert.deepEqual(browserLanguageTagsFrom({ language: '   ' }), []);
  assert.deepEqual(browserLanguageTagsFrom(null), []);
  assert.deepEqual(browserLanguageTagsFrom({}), []);
});

check('keeps a valid saved choice and does not rewrite it', () => {
  const paid = resolveInitialMenuLocale({
    stored: 'de',
    languageTags: ['en-GB', 'pl'],
    freePlan: false,
  });
  assert.deepEqual(paid, { locale: 'de', persist: null });

  const english = resolveInitialMenuLocale({
    stored: 'en',
    languageTags: ['de-DE'],
    freePlan: true,
  });
  assert.deepEqual(english, { locale: 'en', persist: null });
});

check('migrates a saved en-us slot and ignores the phone language', () => {
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: 'en-us', languageTags: ['de-DE'], freePlan: false }),
    { locale: 'he', persist: 'he' },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: 'en-us', languageTags: ['pl-PL'], freePlan: true }),
    { locale: 'en', persist: 'en' },
  );
});

check('free plan clamps a saved disallowed language to Polish and stores that', () => {
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: 'de', languageTags: ['en-GB'], freePlan: true }),
    { locale: 'pl', persist: 'pl' },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: 'he', languageTags: ['en-US'], freePlan: true }),
    { locale: 'pl', persist: 'pl' },
  );
});

check('auto-detects when nothing valid is saved and does not persist', () => {
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: null, languageTags: ['de-DE', 'en-GB'], freePlan: false }),
    { locale: 'de', persist: null },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: '', languageTags: ['it-IT'], freePlan: false }),
    { locale: 'it', persist: null },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: 'EN', languageTags: ['en-GB'], freePlan: false }),
    { locale: 'en', persist: null },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: 'nope', languageTags: ['zh-TW', 'pl'], freePlan: false }),
    { locale: 'zh', persist: null },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: null, languageTags: ['de-DE', 'en-US'], freePlan: true }),
    { locale: 'en', persist: null },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: null, languageTags: ['de-DE'], freePlan: true }),
    { locale: 'pl', persist: null },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: null, languageTags: ['pl-PL'], freePlan: false }),
    { locale: 'pl', persist: null },
  );
  assert.deepEqual(
    resolveInitialMenuLocale({ stored: undefined, languageTags: [], freePlan: false }),
    { locale: 'pl', persist: null },
  );
});

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nmenu locale detection tests passed');
