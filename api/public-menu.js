import '../lib/loadEnv.js';
import { applyMenuResponse, renderPublicMenuRequest } from '../lib/publicMenuPage.js';

/** GET /menu/:id — SPA gościa z dopisaną treścią menu (tytuł, JSON-LD, HTML w #root). */
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    if (typeof res.status === 'function') return res.status(405).send('Method not allowed');
    res.statusCode = 405;
    res.end('Method not allowed');
    return;
  }

  const result = await renderPublicMenuRequest(req);
  if (req.method === 'HEAD') {
    result.html = '';
  }
  return applyMenuResponse(res, result);
}
