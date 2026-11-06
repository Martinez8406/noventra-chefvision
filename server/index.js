import '../lib/loadEnv.js';
import { config } from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { handleGenerateImage } from '../api/generate-image.js';
import { handleTranslate } from '../api/translate.js';
import { handleSaveMenuCategories } from '../api/save-menu-categories.js';
import { handleTrackMenuOpen } from '../api/track-menu-open.js';
import { handleGetMenuOpenStats } from '../api/get-menu-open-stats.js';
import { handleFeedback } from '../api/feedback.js';
import { handleRequestService } from '../api/request-service.js';
import { handleNotifyNewUser } from '../lib/notifyNewUser.js';
import { handleCreateClientAccount } from '../lib/createClientAccount.js';
import { handleImportMenu } from '../lib/menuImport/handleImportMenu.js';
import { handleDemoVenues } from '../lib/demoVenue.js';
import {
  handlePromoCodes,
  handlePromoPin,
  handlePromoApi,
  handleVerifySession,
  handleVerifyCode,
  handleRedeemPromo,
} from '../lib/promoHttp.js';
import { handleStripeWebhook, readStripeWebhookBody } from '../lib/stripe/webhook.js';
import { handleCreateCheckoutSession, handleGetLifetimeOffer } from '../api/create-checkout-session.js';
import { createBillingPortalSession } from '../lib/stripe/createBillingPortalSession.js';
import { getStripeClient } from '../lib/stripe/createCheckoutSession.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.join(__dirname, '..', '.env.local') });

const hasResend =
  !!process.env.RESEND_API_KEY?.trim() && !!process.env.RESEND_FROM_EMAIL?.trim();
if (!hasResend) {
  console.warn(
    '[SERVER] Brak RESEND_API_KEY lub RESEND_FROM_EMAIL — opinie gości (/api/feedback) nie wyślą e-maila.'
  );
} else {
  console.log('[SERVER] Resend skonfigurowany (feedback e-mail).');
}

const app = express();

// CORS tylko gdy klient woła API bezpośrednio (np. inny port) — domyślnie używaj proxy Vite (/api).
const DEV_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d{1,3}\.\d{1,3})(:\d+)?$/;

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && DEV_ORIGIN_RE.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Verify-Session');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

// Stripe webhook MUST receive the raw body for signature verification (register before express.json).
app.post(
  '/api/stripe/webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const rawBody = await readStripeWebhookBody(req);
    const result = await handleStripeWebhook({
      rawBody,
      signature: req.headers['stripe-signature'],
    });
    return res.status(result.status).json(result.body);
  }
);

app.use(express.json({ limit: '15mb' }));

const stripe = getStripeClient();

if (!stripe || !process.env.STRIPE_PRICE_ID) {
  console.warn(
    'Brak STRIPE_SECRET_KEY lub STRIPE_PRICE_ID w .env.local – checkout Premium nie będzie działać.'
  );
}
if (!process.env.STRIPE_START_PRICE_ID) {
  console.warn('[SERVER] Brak STRIPE_START_PRICE_ID — plan Start niedostępny w checkout.');
}
if (!process.env.STRIPE_START_ANNUAL_PRICE_ID) {
  console.warn('[SERVER] Brak STRIPE_START_ANNUAL_PRICE_ID — Start roczny niedostępny w checkout.');
}
if (!process.env.STRIPE_ANNUAL_PRICE_ID) {
  console.warn('[SERVER] Brak STRIPE_ANNUAL_PRICE_ID — Premium roczny niedostępny w checkout.');
}
if (!process.env.STRIPE_TOKEN_PACK_PRICE_ID) {
  console.warn('[SERVER] Brak STRIPE_TOKEN_PACK_PRICE_ID — paczka tokenów niedostępna w checkout.');
}
if (!process.env.STRIPE_MENU_SERVICE_PRICE_ID) {
  console.warn('[SERVER] Brak STRIPE_MENU_SERVICE_PRICE_ID — zlecenie menu niedostępne w checkout.');
}
if (!process.env.STRIPE_FLYER_SERVICE_PRICE_ID) {
  console.warn('[SERVER] Brak STRIPE_FLYER_SERVICE_PRICE_ID — ulotka QR niedostępna w checkout.');
}
if (!process.env.STRIPE_LIFETIME_PRICE_ID_599 || !process.env.STRIPE_LIFETIME_PRICE_ID_799) {
  console.warn(
    '[SERVER] Brak STRIPE_LIFETIME_PRICE_ID_599 / STRIPE_LIFETIME_PRICE_ID_799 — oferta Founder Lifetime niedostępna w checkout.',
  );
}

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

app.post('/api/create-checkout-session', async (req, res) => {
  try {
    const { status, body } = await handleCreateCheckoutSession(req);
    return res.status(status).json(body);
  } catch (e) {
    console.error('Stripe create-checkout-session:', e);
    return res.status(500).json({ error: e.message || 'Błąd tworzenia sesji.' });
  }
});

app.get('/api/lifetime-offer', async (_req, res) => {
  try {
    const { status, body } = await handleGetLifetimeOffer();
    return res.status(status).json(body);
  } catch (e) {
    console.error('lifetime-offer:', e);
    return res.status(500).json({ error: e.message || 'Nie udało się pobrać oferty Lifetime.' });
  }
});

app.post('/api/create-billing-portal-session', async (req, res) => {
  const { userId, returnUrl } = req.body || {};
  const result = await createBillingPortalSession({
    userId,
    returnUrl: returnUrl || BASE_URL,
  });
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  return res.json({ url: result.url });
});

app.get('/api/confirm-premium', async (req, res) => {
  if (!stripe) {
    return res.status(503).json({ error: 'Stripe nie jest skonfigurowany.' });
  }
  const sessionId = req.query.session_id;
  if (!sessionId) {
    return res.status(400).json({ error: 'Brak session_id.' });
  }
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid') {
      return res.status(400).json({ error: 'Płatność nie została zakończona.' });
    }
    const userId = session.client_reference_id || session.metadata?.userId || null;
    const planType = session.metadata?.planType || null;
    return res.json({ ok: true, userId, planType });
  } catch (e) {
    console.error('Stripe confirm-premium:', e);
    return res.status(500).json({ error: e.message || 'Błąd weryfikacji sesji.' });
  }
});

app.post('/api/generate-image', async (req, res) => {
  req.setTimeout(600_000);
  res.setTimeout(600_000);
  try {
    const result = await handleGenerateImage({
      authorization: req.headers.authorization,
      body: req.body || {},
    });
    try {
      const payload = JSON.stringify(result.body);
      console.log(
        `[api/generate-image] → ${result.status}, ~${Math.round(payload.length / 1024)} KB`
      );
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(result.status).send(payload);
    } catch (jsonErr) {
      console.error('[api/generate-image] JSON response failed:', jsonErr?.message);
      return res.status(500).json({ error: 'Obraz jest zbyt duży do wysłania. Spróbuj mniejszego zdjęcia wejściowego.' });
    }
  } catch (err) {
    console.error('[api/generate-image] unhandled:', err);
    return res.status(500).json({ error: err?.message || 'Błąd serwera podczas generowania.' });
  }
});

app.post('/api/translate', async (req, res) => {
  const target = typeof req?.body?.target === 'string' ? req.body.target.trim() : '';
  const dishId =
    typeof req?.body?.dishId === 'string' ? req.body.dishId.trim() : '';
  const hasAuth = typeof req.headers.authorization === 'string' && req.headers.authorization.trim().length > 0;
  if (target === 'dish') {
    console.log(`[translate/dish] request dishId=${dishId || '(missing)'} auth=${hasAuth ? 'yes' : 'no'}`);
  }
  const result = await handleTranslate({
    req,
    authorization: req.headers.authorization,
    body: req.body || {},
  });
  if (target === 'dish') {
    if (result.status !== 200) {
      console.warn('[translate/dish] response', result.status, result.body?.error || result.body);
    } else {
      console.log('[translate/dish] ok');
    }
  }
  return res.status(result.status).json(result.body);
});

app.post('/api/save-menu-categories', async (req, res) => {
  const result = await handleSaveMenuCategories({
    authorization: req.headers.authorization,
    body: req.body || {},
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/track-menu-open', async (req, res) => {
  const result = await handleTrackMenuOpen({
    body: req.body || {},
  });
  return res.status(result.status).json(result.body);
});

app.get('/api/get-menu-open-stats', async (req, res) => {
  const result = await handleGetMenuOpenStats({
    authorization: req.headers.authorization,
    query: req.query || {},
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/feedback', async (req, res) => {
  const result = await handleFeedback({
    req,
    body: req.body || {},
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/request-service', async (req, res) => {
  const result = await handleRequestService({
    req,
    body: req.body || {},
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/notify-new-user', async (req, res) => {
  const result = await handleNotifyNewUser({
    authorization: req.headers.authorization,
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/create-client-account', async (req, res) => {
  try {
    const result = await handleCreateClientAccount({
      authorization: req.headers.authorization,
      body: req.body || {},
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[create-client-account] unhandled', err);
    return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
  }
});

app.post('/api/import-menu', async (req, res) => {
  try {
    const result = await handleImportMenu({
      authorization: req.headers.authorization,
      body: req.body || {},
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[import-menu] unhandled', err);
    return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
  }
});

app.get('/api/demo-venues', async (req, res) => {
  try {
    const result = await handleDemoVenues({
      method: 'GET',
      authorization: req.headers.authorization,
      body: {},
      query: req.query || {},
      req,
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[demo-venues] unhandled', err);
    return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
  }
});

app.post('/api/demo-venues', async (req, res) => {
  try {
    const result = await handleDemoVenues({
      method: 'POST',
      authorization: req.headers.authorization,
      body: req.body || {},
      query: req.query || {},
      req,
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[demo-venues] unhandled', err);
    return res.status(500).json({ error: err?.message || 'Błąd serwera.' });
  }
});

app.get('/api/promo-codes', async (req, res) => {
  const result = await handlePromoApi({
    req,
    authorization: req.headers.authorization,
    query: req.query || {},
    body: {},
    method: 'GET',
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/promo-codes', async (req, res) => {
  const result = await handlePromoApi({
    req,
    authorization: req.headers.authorization,
    query: req.query || {},
    body: req.body || {},
    method: 'POST',
  });
  return res.status(result.status).json(result.body);
});

app.patch('/api/promo-codes', async (req, res) => {
  const result = await handlePromoCodes({
    req,
    authorization: req.headers.authorization,
    query: req.query || {},
    body: req.body || {},
    method: 'PATCH',
  });
  return res.status(result.status).json(result.body);
});

app.get('/api/promo-pin', async (req, res) => {
  const result = await handlePromoPin({
    req,
    authorization: req.headers.authorization,
    query: req.query || {},
    body: {},
    method: 'GET',
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/promo-pin', async (req, res) => {
  const result = await handlePromoPin({
    req,
    authorization: req.headers.authorization,
    query: req.query || {},
    body: req.body || {},
    method: 'POST',
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/verify-session', async (req, res) => {
  const result = await handleVerifySession({
    req,
    body: req.body || {},
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/verify-code', async (req, res) => {
  const result = await handleVerifyCode({
    req,
    body: req.body || {},
  });
  return res.status(result.status).json(result.body);
});

app.post('/api/redeem-promo', async (req, res) => {
  const result = await handleRedeemPromo({
    req,
    body: req.body || {},
  });
  return res.status(result.status).json(result.body);
});

// Domyślnie 3002 — 3001 często zajęty przez inną stronę (np. chefvision.pl) równolegle w dev.
process.on('unhandledRejection', (reason) => {
  console.error('[SERVER] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[SERVER] uncaughtException:', err);
});

const PORT = Number(process.env.STRIPE_API_PORT) || 3002;
const hasServiceRole = !!(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY);
const httpServer = app.listen(PORT, () => {
  console.log(`[SERVER] API: http://localhost:${PORT} (CORS dla dev włączony)`);
  if (!hasServiceRole) {
    console.warn(
      '[SERVER] Brak SUPABASE_SERVICE_ROLE_KEY w .env.local — generowanie AI wymaga poprawnego JWT użytkownika przy UPDATE profilu.'
    );
  }
});

httpServer.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(
      `[SERVER] Port ${PORT} jest zajęty — zamknij stary terminal (Ctrl+C) lub zabij proces:\n` +
        `  netstat -ano | findstr :${PORT}\n` +
        `  taskkill /PID <PID> /F`
    );
  } else {
    console.error('[SERVER] Błąd uruchomienia:', err);
  }
  process.exit(1);
});
