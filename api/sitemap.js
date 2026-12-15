import '../lib/loadEnv.js';
import { createAnonSupabase, loadActiveMenuIds } from '../lib/publicMenuData.js';

const SITE = 'https://app.chefvision.pl';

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

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    if (typeof res.status === 'function') return res.status(405).send('Method not allowed');
    res.statusCode = 405;
    res.end('Method not allowed');
    return;
  }
  const xml = await buildSitemapXml();
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
  if (req.method === 'HEAD') {
    if (typeof res.status === 'function') return res.status(200).end();
    res.statusCode = 200;
    res.end();
    return;
  }
  if (typeof res.status === 'function') return res.status(200).send(xml);
  res.statusCode = 200;
  res.end(xml);
}
