import { createBillingPortalSession } from '../lib/stripe/createBillingPortalSession.js';
import { safeAppUrl } from '../lib/safeAppUrl.js';
import { verifyAuthUser } from '../lib/verifyAuthUser.js';

function appBaseUrl() {
  return process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : process.env.BASE_URL || 'http://localhost:3000';
}

export async function handleCreateBillingPortalSession(req, deps = {}) {
  const authorization = req.headers?.authorization || req.headers?.Authorization;
  const verify = deps.verifyToken || verifyAuthUser;
  const user = await verify(authorization);
  if (!user?.id) {
    return { status: 401, body: { error: 'Musisz być zalogowany, aby otworzyć płatności.' } };
  }

  const { userId, returnUrl } = req.body || {};
  if (userId && userId !== user.id) {
    return { status: 403, body: { error: 'Identyfikator konta nie zgadza się z sesją.' } };
  }

  const openPortal = deps.createBillingPortalSession || createBillingPortalSession;
  const result = await openPortal({
    userId: user.id,
    returnUrl: safeAppUrl(returnUrl, appBaseUrl()),
  });
  if (!result.ok) {
    return { status: result.status, body: { error: result.error } };
  }
  return { status: 200, body: { url: result.url } };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { status, body } = await handleCreateBillingPortalSession(req);
  if (!body.url) {
    return res.status(status).json(body);
  }
  return res.status(status).json(body);
}
