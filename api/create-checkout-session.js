import { createCheckoutSession, getStripeClient } from '../lib/stripe/createCheckoutSession.js';
import { checkoutReturnUrl, requireCheckoutUser } from '../lib/stripe/requireCheckoutUser.js';
import {
  createFreeImplementationOrder,
  isFreeImplementationPlan,
} from '../lib/implementationOffer.js';

function appBaseUrl() {
  return process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : process.env.BASE_URL || 'http://localhost:3000';
}

export async function handleCreateCheckoutSession(req) {
  const { userId, successUrl, cancelUrl, planType } = req.body || {};
  const authorization = req.headers?.authorization || req.headers?.Authorization;

  if (isFreeImplementationPlan(planType)) {
    return createFreeImplementationOrder({ authorization, planType });
  }

  const auth = await requireCheckoutUser(authorization);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };
  if (userId && userId !== auth.user.id) {
    return { status: 403, body: { error: 'Sesja płatności nie pasuje do zalogowanego konta.' } };
  }

  const baseUrl = appBaseUrl();
  const result = await createCheckoutSession({
    stripe: getStripeClient(),
    userId: auth.user.id,
    successUrl: checkoutReturnUrl(successUrl, `${baseUrl}/success?session_id={CHECKOUT_SESSION_ID}`),
    cancelUrl: checkoutReturnUrl(cancelUrl, `${baseUrl}/#/cennik`),
    planType,
  });
  if (!result.ok) {
    return { status: result.status, body: { error: result.error } };
  }
  return { status: 200, body: { url: result.url } };
}

export async function handleConfirmPremium(req) {
  const authorization = req.headers?.authorization || req.headers?.Authorization;
  const auth = await requireCheckoutUser(authorization);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };

  const stripe = getStripeClient();
  if (!stripe) {
    return { status: 503, body: { error: 'Stripe nie jest skonfigurowany.' } };
  }

  const sessionId = req.query?.session_id;
  if (!sessionId || typeof sessionId !== 'string') {
    return { status: 400, body: { error: 'Brak session_id.' } };
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid') {
      return { status: 400, body: { error: 'Płatność nie została zakończona.' } };
    }
    const paidFor = session.client_reference_id || session.metadata?.userId || null;
    if (!paidFor || paidFor !== auth.user.id) {
      return { status: 403, body: { error: 'Ta płatność należy do innego konta.' } };
    }
    const planType = session.metadata?.planType || null;
    return { status: 200, body: { ok: true, planType } };
  } catch (e) {
    console.error('Stripe confirm-premium:', e);
    return { status: 500, body: { error: e.message || 'Błąd weryfikacji sesji.' } };
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    if (req.method === 'GET') {
      const sessionId = req.query?.session_id;
      if (!sessionId) {
        return res.status(410).json({ error: 'Oferta niedostępna' });
      }
      const { status, body } = await handleConfirmPremium(req);
      return res.status(status).json(body);
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const { status, body } = await handleCreateCheckoutSession(req);
    return res.status(status).json(body);
  } catch (e) {
    console.error('Stripe create-checkout-session:', e);
    return res.status(500).json({ error: e.message || 'Błąd tworzenia sesji.' });
  }
}
