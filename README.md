# ChefVision

ChefVision is a web app for restaurants and hotels. Staff build a digital menu — dish photos, categories, prices, and descriptions — and guests open it on a phone, including from a QR code. The same account can generate dish photography with AI, translate the menu, collect guest feedback, and bill subscriptions through Stripe.

The dashboard is in Polish and English. The production URL configured in the app is [https://app.chefvision.pl/](https://app.chefvision.pl/).

## Features

**Guest menu**

- Public menu at `/menu/{id}` (path and hash routes), with categories, prices and currency, dietary tags, and a language switcher.
- QR code for that menu.
- Dish detail, pairing and upsell recommendations, and an info panel (contact, map, hours).
- Hotel Hub: hotel sections with hours and service notes, plus an info block (reception, check-in, and similar fields) that can sit next to the restaurant menu.
- Google review link when a Place ID is saved.
- Guest feedback sent by email (Resend).
- Waiter call, extra order, and bill request. Alerts go to a Discord webhook stored on the restaurant profile. This is a Premium feature.
- Premium Guest Club: promo codes, staff PIN verification at `/verify`, and welcome-bonus email confirm and unsubscribe.

**Kitchen and studio**

- Menu editor: dishes, categories, live-menu visibility, and image crop.
- Upload a photo as-is, or enhance it with Google Gemini (style, lighting, plate, camera angle, optional backdrop and tableware). The API key stays on the server. Each generation spends tokens.
- Backdrop studio and seasonal themes.
- Import a menu from a PDF or a photo (OpenAI, server-side).
- Menu-open stats and dish view counts.

**Accounts and billing**

- Supabase Auth. `supabase/profiles.sql` creates a `profiles` row on signup.
- Plans in the billing code: trial, free, Start, Premium, and a one-time Founder Lifetime offer.
- Stripe Checkout, the Customer Portal, and a signed webhook that updates the profile (plan, tokens, menu-setup orders, and QR flyer orders).
- AI tokens: a trial balance, a subscription balance, and extra token packs.
- Menu translation via OpenAI. Free accounts get English. Other plans also get Hebrew, Arabic, Ukrainian, German, Spanish, Italian, Korean, Japanese, French, Czech, Dutch, and Simplified Chinese. Dish names stay in the original language.
- Staff tools: demo menus a venue can claim by email, client accounts, menu-implementation orders, and QR flyer orders.
- A Discord notice on new signup when `DISCORD_WEBHOOK_URL` is set.

## Tech stack

- Frontend: React 19, TypeScript, Vite, Tailwind (loaded from the CDN), i18next, `qrcode.react`
- API: Node.js handlers in `api/`, run locally by Express (`server/index.js`) and on Vercel as serverless functions (`vercel.json`)
- Data: Supabase (Postgres, Auth, Storage)
- Payments: Stripe (subscriptions, one-off prices, coupons, webhooks)
- AI: Google Gemini (`@google/genai`) for images; OpenAI for translation and menu import
- Email: Resend
- Notifications: Discord webhooks

## Architecture

The browser is a single-page app. Restaurant tools sit behind login. Guest routes (`/menu`, `/verify`, `/promo`, `/success`) do not require a dashboard session. Staff can open a read-only team preview at `/zespol/{token}` when the owner turns that secret link on. That view includes every dish for the venue, plus preparation notes and training notes. Training notes stay in `dish_training_notes` and are not part of the public menu read.

The client talks to Supabase with the anon key for auth and for data the owner is allowed to read. Anything that needs a service-role key, a Stripe secret, or an AI key goes through `/api/*`. Vite proxies that prefix to the local API. On Vercel the same paths are serverless functions, and `vercel.json` rewrites `/api/stripe/webhook` to the webhook handler.

Stripe does not trust the browser to set a plan. Checkout creates a session. The webhook checks the signature and writes the plan, tokens, and one-off orders in Postgres. `supabase/security_hardening.sql` keeps a public menu read from exposing email, Stripe ids, the waiter webhook, or the promo PIN.

SQL files in `supabase/` are applied by hand in the Supabase SQL editor. There is no migration runner in this repo.

## Run locally

**Prerequisites:** Node.js

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy the example env file and fill in your own values. Do not commit that file.

   ```bash
   cp .env.example .env.local
   ```

3. In the Supabase SQL editor, run `supabase/profiles.sql` so a `profiles` row is created on signup. Other scripts in `supabase/` match features you turn on (Stripe columns, the public menu policy, demo venues, `team_training.sql` for staff notes and the team preview link, `team_staff_note_translations.sql` for Ukrainian and English staff notes, and so on). `supabase/reset_user_by_email.sql` is an account-reset helper: replace `user@example.com` before you run it.

4. Start the app.

   `npm run dev` frees the dev ports with a Windows PowerShell script, then starts Vite and the API together.

   On other systems, start the two processes yourself:

   ```bash
   npm run dev:vite
   npm run server
   ```

   Vite listens on `VITE_DEV_PORT` (default 3000) and proxies `/api` to the API (`STRIPE_API_PORT`, default 3002). `npm run dev:full` runs `vercel dev`. `npm run build` writes the static app to `dist`.

### Environment variables

Names only, taken from `.env.example`. Set them in `.env.local` locally and in the host's environment settings when you deploy. Leave a value empty when you are not using that feature.

**Supabase**

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — server only (Stripe webhook, promo codes, demo venues)

**Google Gemini** (dish images)

- `GEMINI_API_KEY`

**OpenAI** (menu translation and PDF/photo import)

- `OPENAI_API_KEY`
- `OPENAI_MODEL` — optional server-only override; defaults to `gpt-6-luna` when unset or blank. Shared by all translations, category saves, menu imports and the connection diagnostic. Overrides must support reasoning effort `none`, JSON output, images and PDF inputs.

OpenAI requests explicitly use reasoning effort `none`. Existing Chat Completions routes retain their JSON mode and temperatures; scanned PDFs and the diagnostic retain the Responses API. Keep using the existing `OPENAI_API_KEY`.

For deployment, leave `OPENAI_MODEL` unset to use Luna, or set it to `gpt-6-luna` in Vercel Environment Variables, then redeploy. An existing override takes precedence over the default. Before production rollout, verify model access in that OpenAI project and compare representative culinary translations, multilingual results, prices/allergens and text/photo/scanned-PDF imports. Monitor latency, errors and total token costs. No database migration is needed.

Run the offline OpenAI integration checks with `npm run test:openai` and the existing import checks with `npm run test:menu-import`. They mock external requests and do not require a key or verify live model quality. To check a deployed project's actual API access manually, run `node --env-file=.env.local services/testOpenAI.js`; this sends one live billable request using the configured key/model.

**Stripe**

- `STRIPE_SECRET_KEY`
- `STRIPE_PRICE_ID` — Premium monthly
- `STRIPE_START_PRICE_ID` — Start monthly
- `STRIPE_START_ANNUAL_PRICE_ID`
- `STRIPE_ANNUAL_PRICE_ID` — Premium annual
- `STRIPE_TOKEN_PACK_PRICE_ID`
- `STRIPE_MENU_SERVICE_PRICE_ID`
- `STRIPE_FLYER_SERVICE_PRICE_ID`
- `STRIPE_BF_START_COUPON_ID`
- `STRIPE_BF_PREMIUM_COUPON_ID`
- `STRIPE_BF_MENU_COUPON_ID`
- `STRIPE_BF_FLYER_COUPON_ID`
- `STRIPE_WEBHOOK_SECRET`

**Resend** (guest feedback email)

- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`

**Optional**

- `BASE_URL` — Stripe success and cancel redirects
- `VITE_DEV_PORT`
- `STRIPE_API_PORT`
- `TEST_PROMO_USER_ID` — only for `npm run test:promo` and the promo seed script

The server also reads `DISCORD_WEBHOOK_URL` for signup notifications. That name is not in `.env.example`. Waiter alerts use the webhook URL saved on the restaurant, not this variable.

## Author

Built by Marcin Koniuszko with AI-assisted development.
