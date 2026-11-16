/**
 * Jednorazowo zmniejsza zdjęcia już podpięte pod menu publiczne.
 * Nowe pliki dostają sufiks `.cv.jpg` (logo z przezroczystością: `.cv.png`).
 * Stare pliki zostają w Storage, żeby dało się cofnąć adres.
 *
 *   node scripts/recompress-menu-images.mjs           # tylko raport
 *   node scripts/recompress-menu-images.mjs --apply   # zapis do Storage i bazy
 */
import '../lib/loadEnv.js';
import sharp from 'sharp';
import { getSupabaseAdmin } from '../lib/stripe/supabaseAdmin.js';

const apply = process.argv.includes('--apply');
const DISH_EDGE = 800;
const COVER_EDGE = 1600;
const LOGO_EDGE = 512;
const JPEG_QUALITY = 72;
const MIN_SAVINGS_RATIO = 0.9;

const admin = getSupabaseAdmin();
if (!admin) {
  console.error('Brak SUPABASE_SERVICE_ROLE_KEY / SUPABASE_URL w .env.local');
  process.exit(1);
}

const supabaseUrl = (
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  ''
).replace(/\/$/, '');

function storageRef(url) {
  if (!url || typeof url !== 'string') return null;
  const clean = url.split('?')[0].split('#')[0];
  const marker = '/storage/v1/object/public/';
  const index = clean.indexOf(marker);
  if (index < 0) return null;
  const rest = decodeURIComponent(clean.slice(index + marker.length));
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  return { bucket: rest.slice(0, slash), path: rest.slice(slash + 1) };
}

function publicObjectUrl(bucket, objectPath) {
  const encoded = objectPath.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${encoded}`;
}

function edgeFor(bucket) {
  if (bucket === 'restaurant-covers') return COVER_EDGE;
  if (bucket === 'restaurant-logos') return LOGO_EDGE;
  return DISH_EDGE;
}

function compressedPath(objectPath, ext) {
  if (objectPath.includes('.cv.')) return null;
  const slash = objectPath.lastIndexOf('/');
  const dot = objectPath.lastIndexOf('.');
  const stem = dot > slash ? objectPath.slice(0, dot) : objectPath;
  return `${stem}.cv.${ext}`;
}

async function fetchAll(table, columns) {
  const rows = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin.from(table).select(columns).range(from, from + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

const dishes = await fetchAll('dishes', 'id, imageUrl');
const profiles = await fetchAll('profiles', 'id, logo_url, cover_url');

/** @type {Map<string, { bucket: string, path: string, targets: { table: string, id: string, column: string }[] }>} */
const jobs = new Map();

function addTarget(url, target) {
  const ref = storageRef(url);
  if (!ref || ref.path.includes('.cv.')) return;
  const key = `${ref.bucket}/${ref.path}`;
  const job = jobs.get(key) || { bucket: ref.bucket, path: ref.path, targets: [] };
  job.targets.push(target);
  jobs.set(key, job);
}

for (const dish of dishes) {
  addTarget(dish.imageUrl, { table: 'dishes', id: dish.id, column: 'imageUrl' });
}
for (const profile of profiles) {
  addTarget(profile.logo_url, { table: 'profiles', id: profile.id, column: 'logo_url' });
  addTarget(profile.cover_url, { table: 'profiles', id: profile.id, column: 'cover_url' });
}

let beforeBytes = 0;
let afterBytes = 0;
let rewritten = 0;
let skipped = 0;
let failed = 0;

console.log(`${apply ? 'Zapis' : 'Podgląd'}: ${jobs.size} plików podpiętych pod menu.`);

for (const job of jobs.values()) {
  try {
    const downloaded = await admin.storage.from(job.bucket).download(job.path);
    if (downloaded.error || !downloaded.data) {
      failed += 1;
      console.warn(`Pominięto (pobieranie): ${job.bucket}/${job.path}`);
      continue;
    }
    const input = Buffer.from(await downloaded.data.arrayBuffer());
    const meta = await sharp(input, { failOn: 'none' }).metadata();
    if (!meta.format || meta.format === 'svg') {
      skipped += 1;
      continue;
    }
    const keepPng = job.bucket === 'restaurant-logos' && meta.hasAlpha;
    const ext = keepPng ? 'png' : 'jpg';
    const nextPath = compressedPath(job.path, ext);
    if (!nextPath) {
      skipped += 1;
      continue;
    }
    const edge = edgeFor(job.bucket);
    let pipeline = sharp(input, { failOn: 'none' }).rotate().resize({
      width: edge,
      height: edge,
      fit: 'inside',
      withoutEnlargement: true,
    });
    pipeline = keepPng ? pipeline.png({ compressionLevel: 9 }) : pipeline.jpeg({ quality: JPEG_QUALITY, mozjpeg: true });
    const output = await pipeline.toBuffer();
    if (output.length >= input.length * MIN_SAVINGS_RATIO) {
      skipped += 1;
      continue;
    }
    beforeBytes += input.length;
    afterBytes += output.length;
    rewritten += 1;
    const label = `${job.bucket}/${job.path}`;
    console.log(`${Math.round(input.length / 1024)} KB → ${Math.round(output.length / 1024)} KB  ${label}`);
    if (!apply) continue;

    const uploaded = await admin.storage.from(job.bucket).upload(nextPath, output, {
      contentType: keepPng ? 'image/png' : 'image/jpeg',
      cacheControl: '31536000',
      upsert: true,
    });
    if (uploaded.error) {
      failed += 1;
      beforeBytes -= input.length;
      afterBytes -= output.length;
      rewritten -= 1;
      console.warn(`Błąd zapisu ${label}: ${uploaded.error.message}`);
      continue;
    }
    const nextUrl = publicObjectUrl(job.bucket, nextPath);
    for (const target of job.targets) {
      const patch = { [target.column]: nextUrl };
      const updated = await admin.from(target.table).update(patch).eq('id', target.id);
      if (updated.error) {
        failed += 1;
        console.warn(`Błąd bazy ${target.table} ${target.id}: ${updated.error.message}`);
      }
    }
  } catch (error) {
    failed += 1;
    console.warn(`Błąd ${job.bucket}/${job.path}: ${error instanceof Error ? error.message : error}`);
  }
}

const savedMb = ((beforeBytes - afterBytes) / (1024 * 1024)).toFixed(1);
console.log('');
console.log(
  `${apply ? 'Zapisano' : 'Do zapisu'}: ${rewritten} plików, ${Math.round(beforeBytes / 1024)} KB → ${Math.round(afterBytes / 1024)} KB (mniej o ${savedMb} MB).`,
);
console.log(`Bez zmian: ${skipped}. Błędy: ${failed}.`);
if (!apply) console.log('To był podgląd. Zapisz zmiany: node scripts/recompress-menu-images.mjs --apply');
