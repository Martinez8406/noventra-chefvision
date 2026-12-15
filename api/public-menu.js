import '../lib/loadEnv.js';
import { applyMenuResponse, renderPublicMenuRequest } from '../lib/publicMenuPage.js';
import { createAnonSupabase, loadActiveMenuIds } from '../lib/publicMenuData.js';

const SITE = 'https://app.chefvision.pl';

function requestOp(req) {
  const fromQuery = typeof req.query?.op === 'string' ? req.query.op : '';
  if (fromQuery) return fromQuery;
  try {
    return new URL(req.url || '/', 'http://localhost').searchParams.get('op') || '';
  } catch {
    return '';
  }
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function buildSitemapXml() {
  const client = createAnonSupabase();
  const ids = client ? await loadActiveMenuIds(client) : [];
  const urls = ids
    .slice(0, 500)
    .map((id) => `  <url><loc>${xmlEscape(`${SITE}/menu/${id}`)}</loc></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function sendText(res, status, body, contentType, cacheControl) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  if (typeof res.status === 'function') {
    res.status(status);
    if (typeof res.send === 'function') return res.send(body);
    res.end(body);
    return;
  }
  res.statusCode = status;
  res.end(body);
}

/** GET /menu/:id oraz /sitemap.xml — jedna funkcja, bo plan Hobby mieści 12 funkcji. */
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendText(res, 405, 'Method not allowed', 'text/plain; charset=utf-8', 'no-store');
  }

  if (requestOp(req) === 'sitemap') {
    const xml = req.method === 'HEAD' ? '' : await buildSitemapXml();
    return sendText(
      res,
      200,
      xml,
      'application/xml; charset=utf-8',
      'public, max-age=0, s-maxage=300, stale-while-revalidate=600',
    );
  }

  const result = await renderPublicMenuRequest(req);
  if (req.method === 'HEAD') result.html = '';
  return applyMenuResponse(res, result);
}
