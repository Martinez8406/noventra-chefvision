import '../lib/loadEnv.js';
import { handleDemoVenues } from '../lib/demoVenue.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const result = await handleDemoVenues({
      method: req.method,
      authorization: req.headers.authorization || req.headers.Authorization,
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
