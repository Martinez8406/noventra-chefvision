/**
 * Składa stronę menu: ten sam index.html co gość, plus treść dla robotów w #root.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildPublicMenuHtml,
  menuPathFromRequest,
  parseMenuPath,
  resolvePublicOrigin,
} from './publicMenuRender.js';
import { createAnonSupabase, loadPublicMenuSource, safeError } from './publicMenuData.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
let cachedShell = '';

export function readSpaShellHtml() {
  if (cachedShell) return cachedShell;
  const candidates = [
    path.join(moduleDir, 'spa-shell.html'),
    path.join(process.cwd(), 'lib', 'spa-shell.html'),
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(moduleDir, '..', 'dist', 'index.html'),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const html = fs.readFileSync(file, 'utf8');
      if (html.includes('id="root"') && html.includes('<script')) {
        cachedShell = html;
        return html;
      }
    } catch {
      /* kolejna ścieżka */
    }
  }
  return '';
}

async function fetchSpaShell(origin) {
  if (!origin) return '';
  try {
    const response = await fetch(new URL('/index.html', origin), { redirect: 'follow' });
    if (!response.ok) return '';
    const html = await response.text();
    if (!html.includes('id="root"') || !html.includes('<script')) return '';
    cachedShell = html;
    return html;
  } catch {
    return '';
  }
}

export async function getSpaShellHtml(origin) {
  return readSpaShellHtml() || fetchSpaShell(origin);
}

export async function renderPublicMenuRequest(req) {
  const origin = resolvePublicOrigin(req);
  const spaHtml = await getSpaShellHtml(origin);
  if (!spaHtml) {
    return {
      status: 503,
      html: '<!DOCTYPE html><html lang="pl"><head><title>ChefVision</title></head><body><p>Menu chwilowo niedostępne.</p></body></html>',
      indexable: false,
      cache: 'no-store',
    };
  }

  const route = parseMenuPath(menuPathFromRequest(req));
  if (!route) {
    return { status: 200, html: spaHtml, indexable: false, cache: 'public' };
  }

  const client = createAnonSupabase();
  if (!client) {
    return { status: 200, html: spaHtml, indexable: null, cache: 'no-store' };
  }

  const source = await loadPublicMenuSource(client, route.userId);
  if (!source.ok) {
    console.error('[public-menu]', source.error || 'odczyt menu nieudany');
    return { status: 200, html: spaHtml, indexable: null, cache: 'no-store' };
  }
  if (!source.profile) {
    return { status: 200, html: spaHtml, indexable: false, cache: 'public' };
  }
  if ((route.mode === 'hub' || route.mode === 'hub-section') && source.hubDegraded) {
    return { status: 200, html: spaHtml, indexable: null, cache: 'no-store' };
  }

  try {
    const html = buildPublicMenuHtml(spaHtml, source, route, origin);
    if (!html) return { status: 200, html: spaHtml, indexable: false, cache: 'public' };
    return { status: 200, html, indexable: true, cache: 'public' };
  } catch (error) {
    console.error('[public-menu]', safeError(error));
    return { status: 200, html: spaHtml, indexable: null, cache: 'no-store' };
  }
}

export function cacheControlFor(cache) {
  if (cache === 'no-store') return 'no-store';
  return 'public, max-age=0, s-maxage=300, stale-while-revalidate=600';
}

export function applyMenuResponse(res, result) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', cacheControlFor(result.cache));
  if (result.indexable === true) res.setHeader('X-Robots-Tag', 'index, follow');
  if (result.indexable === false) res.setHeader('X-Robots-Tag', 'noindex');
  if (typeof res.status === 'function') {
    res.status(result.status);
    if (typeof res.send === 'function') return res.send(result.html);
    res.end(result.html);
    return;
  }
  res.statusCode = result.status;
  res.end(result.html);
}
