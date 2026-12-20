import '../lib/loadEnv.js';
import { handleCreateClientAccount } from '../lib/createClientAccount.js';
import { handleNotifyNewUser } from '../lib/notifyNewUser.js';
import { handleDemoVenues } from '../lib/demoVenue.js';
import { handleImportMenu } from '../lib/menuImport/handleImportMenu.js';
import { handleReelOrders } from '../lib/reelOrders.js';
import { handleDishPosts } from '../lib/dishPosts.js';

function queryValue(req, key) {
  const value = req.query?.[key];
  return typeof value === 'string' ? value : '';
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const op = queryValue(req, 'op');
  const route = queryValue(req, 'route');
  const url = String(req.url || '');
  const authorization = req.headers.authorization || req.headers.Authorization;

  if (route === 'import-menu' || url.includes('/api/import-menu')) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try {
      const result = await handleImportMenu({ authorization, body: req.body || {} });
      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error('[import-menu] unhandled', err);
      return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
    }
  }

  if (route === 'dish-posts' || url.includes('/api/dish-posts')) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    try {
      const result = await handleDishPosts({
        method: req.method,
        authorization,
        body: req.body || {},
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error('[dish-posts] unhandled', err);
      return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
    }
  }

  if (route === 'reel-orders' || url.includes('/api/reel-orders')) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    try {
      const result = await handleReelOrders({
        method: req.method,
        authorization,
        body: req.body || {},
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error('[reel-orders] unhandled', err);
      return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
    }
  }

  if (route === 'demo-venues' || url.includes('/api/demo-venues')) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    try {
      const result = await handleDemoVenues({
        method: req.method,
        authorization,
        body: req.body || {},
        query: req.query || {},
        req,
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error('[demo-venues] unhandled', err);
      return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
    }
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (op === 'notify-new-user' || url.includes('notify-new-user')) {
    const result = await handleNotifyNewUser({ authorization });
    return res.status(result.status).json(result.body);
  }

  try {
    const result = await handleCreateClientAccount({
      authorization,
      body: req.body || {},
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[create-client-account] unhandled', err);
    return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
  }
}
