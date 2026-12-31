import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildTeamPreviewUrl,
  generateTeamPreviewToken,
  isTeamPreviewToken,
  parseTeamPreviewRoute,
} from '../utils/teamPreviewRoute.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'a'.repeat(64);

assert.equal(isTeamPreviewToken(TOKEN), true);
assert.equal(isTeamPreviewToken('short'), false);
assert.equal(isTeamPreviewToken('A'.repeat(64)), true);
assert.equal(generateTeamPreviewToken().length, 64);
assert.equal(isTeamPreviewToken(generateTeamPreviewToken()), true);

assert.deepEqual(parseTeamPreviewRoute(`/zespol/${TOKEN}`, ''), {
  isTeamPreview: true,
  token: TOKEN,
});
assert.deepEqual(parseTeamPreviewRoute('/', `#/zespol/${TOKEN}`), {
  isTeamPreview: true,
  token: TOKEN,
});
assert.equal(parseTeamPreviewRoute('/zespol/not-a-token', '').token, null);
assert.equal(parseTeamPreviewRoute('/menu/abc', '').isTeamPreview, false);
assert.equal(buildTeamPreviewUrl(TOKEN, 'https://app.chefvision.pl'), `https://app.chefvision.pl/zespol/${TOKEN}`);

const publicMenuData = fs.readFileSync(path.join(root, 'lib', 'publicMenuData.js'), 'utf8');
const dishFetch = publicMenuData.slice(
  publicMenuData.indexOf('async function fetchDishes'),
  publicMenuData.indexOf('async function fetchHub'),
);
assert.doesNotMatch(dishFetch, /select\('\*'\)/);
assert.doesNotMatch(publicMenuData, /training_notes|dish_training_notes|technique/);

const supabaseService = fs.readFileSync(path.join(root, 'services', 'supabaseService.ts'), 'utf8');
const publicFn = supabaseService.slice(
  supabaseService.indexOf('async getDishesForPublicMenu'),
  supabaseService.indexOf('async saveDish'),
);
assert.match(publicFn, /PUBLIC_DISH_COLUMNS/);
assert.doesNotMatch(publicFn, /select\('\*'\)/);
assert.doesNotMatch(publicFn, /training_notes|dish_training_notes/);
assert.match(supabaseService, /PUBLIC_DISH_COLUMNS = \[[\s\S]*?\]\.join/);
const publicCols = supabaseService.slice(
  supabaseService.indexOf('export const PUBLIC_DISH_COLUMNS'),
  supabaseService.indexOf('const PUBLIC_DISH_COLUMNS_MINIMAL'),
);
assert.doesNotMatch(publicCols, /technique|training|staff_translations/);

const publicMenuJs = fs.readFileSync(path.join(root, 'api', 'public-menu.js'), 'utf8');
assert.doesNotMatch(publicMenuJs, /training_notes|dish_training_notes|get_team_preview/);

const migration = fs.readFileSync(path.join(root, 'supabase', 'team_training.sql'), 'utf8');
assert.match(migration, /create table if not exists public\.dish_training_notes/);
assert.match(migration, /create table if not exists public\.team_preview_access/);
assert.match(migration, /revoke all on table public\.dish_training_notes from public, anon, authenticated/);
assert.match(migration, /revoke all on table public\.team_preview_access from public, anon, authenticated/);
assert.match(migration, /security definer/);
assert.match(migration, /grant execute on function public\.get_team_preview\(text\) to anon, authenticated/);
assert.doesNotMatch(migration, /grant select on table public\.dish_training_notes to anon/);
assert.match(migration, /a\.enabled = true/);
assert.match(migration, /to_jsonb\(p\)/);
assert.match(migration, /v_profile_row ->> 'restaurant_name'/);
assert.doesNotMatch(migration, /p\.name/);
assert.doesNotMatch(migration, /p\.restaurant_name/);
const previewFn = migration.slice(migration.indexOf('create or replace function public.get_team_preview'));
assert.match(previewFn, /where coalesce\(dish_row ->> 'userId', dish_row ->> 'user_id'\) = v_user_id::text/);
assert.doesNotMatch(
  previewFn,
  /where coalesce\(dish_row ->> 'userId'[\s\S]*isOnline[\s\S]*visible_in_hotel_hub/,
);

const previewPage = fs.readFileSync(path.join(root, 'components', 'TeamPreviewPage.tsx'), 'utf8');
assert.match(previewPage, /pickStaffNoteText/);
assert.match(previewPage, /PL/);
assert.match(previewPage, /UA/);
assert.match(previewPage, /EN/);
assert.match(previewPage, /writeTeamPreviewLocale/);

const translationsSql = fs.readFileSync(path.join(root, 'supabase', 'team_staff_note_translations.sql'), 'utf8');
assert.match(translationsSql, /add column if not exists translations jsonb/);
assert.match(translationsSql, /staff_translations/);
assert.match(translationsSql, /revoke all on table public\.dish_training_notes from public, anon/);
assert.doesNotMatch(translationsSql, /grant select on table public\.dish_training_notes to anon/);

const translateApi = fs.readFileSync(path.join(root, 'api', 'translate.js'), 'utf8');
assert.match(translateApi, /staff_notes/);
assert.match(translateApi, /handleTranslateStaffNotes/);

const staffNotesLib = fs.readFileSync(path.join(root, 'lib', 'translate', 'staffNotes.js'), 'utf8');
assert.match(staffNotesLib, /from\('dish_training_notes'\)\.upsert/);
assert.match(staffNotesLib, /from\('dishes'\)\s*\n\s*\.select\('id, userId, user_id, technique'\)/);
assert.doesNotMatch(staffNotesLib, /from\('dishes'\)[\s\S]{0,80}\.update\(/);

const i18n = fs.readFileSync(path.join(root, 'utils', 'teamPreviewI18n.ts'), 'utf8');
assert.match(i18n, /pickStaffNoteText/);
assert.match(i18n, /chefvision_team_preview_lang/);

const robots = fs.readFileSync(path.join(root, 'public', 'robots.txt'), 'utf8');
assert.match(robots, /Disallow: \/zespol/);

const apiFiles = fs.readdirSync(path.join(root, 'api')).filter((name) => name.endsWith('.js'));
assert.ok(apiFiles.length <= 12, `za dużo funkcji Vercel: ${apiFiles.length}`);

console.log('ok team preview guards');
