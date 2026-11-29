import OpenAI from 'openai';
import { chargeOneAiToken, refundOneAiToken } from '../aiTokenCharge.js';
import { verifyOwnerToken } from '../promoAuth.js';
import { consumeRateLimit } from '../rateLimitStore.js';
import { getSupabaseAdmin } from '../stripe/supabaseAdmin.js';
import { extractPdfText, menuTextIsUsable } from './extractPdfText.js';
import { fetchPdfFromUrl } from './fetchPdf.js';
import { normalizeMenuDraft } from './normalize.js';
import { structureMenuImage, structureMenuPdfFile, structureMenuText } from './structure.js';

const MAX_UPLOAD_BYTES = 3_000_000;
const IMPORT_WINDOW_MS = 60 * 60 * 1000;
const IMPORT_MAX = 12;

export class MenuImportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function decodeData(input, { label }) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new MenuImportError(`Brak pliku: ${label}.`);
  }
  if (input.length > 4_200_000) {
    throw new MenuImportError('Plik jest za duży. Maks. 3 MB przy wgrywaniu z telefonu lub komputera.');
  }
  let mime = '';
  let b64 = input.trim();
  const match = b64.match(/^data:([^;,]+);base64,([\s\S]+)$/i);
  if (match) {
    mime = match[1].toLowerCase();
    b64 = match[2];
  }
  b64 = b64.replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) {
    throw new MenuImportError('Niepoprawny plik.');
  }
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length < 16) throw new MenuImportError('Plik jest pusty.');
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new MenuImportError('Plik jest za duży. Maks. 3 MB przy wgrywaniu z telefonu lub komputera.');
  }
  return { buffer, mime, base64: b64 };
}

function assertPdf(decoded) {
  if (decoded.mime && decoded.mime !== 'application/pdf') {
    throw new MenuImportError('Wybierz plik PDF.');
  }
  if (decoded.buffer.subarray(0, 5).toString('utf8') !== '%PDF-') {
    throw new MenuImportError('To nie jest plik PDF.');
  }
}

function assertImage(decoded) {
  const mime = decoded.mime;
  const allowed = mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png' || mime === 'image/webp';
  if (!allowed) throw new MenuImportError('Zdjęcie musi być w formacie JPG, PNG albo WEBP.');
  const head = decoded.buffer.subarray(0, 12);
  const jpeg = head[0] === 0xff && head[1] === 0xd8;
  const png = head[0] === 0x89 && head.toString('utf8', 1, 4) === 'PNG';
  const webp = head.toString('utf8', 0, 4) === 'RIFF' && head.toString('utf8', 8, 12) === 'WEBP';
  if (!jpeg && !png && !webp) throw new MenuImportError('Nie rozpoznano zdjęcia JPG, PNG albo WEBP.');
  const normalized = mime === 'image/jpg' ? 'image/jpeg' : mime;
  return `data:${normalized};base64,${decoded.base64}`;
}

async function readSource(body, deps) {
  const pdfUrl = typeof body?.pdfUrl === 'string' ? body.pdfUrl.trim() : '';
  const pdfRaw = typeof body?.pdfBase64 === 'string' ? body.pdfBase64 : '';
  const imageRaw = typeof body?.imageBase64 === 'string' ? body.imageBase64 : '';
  const sources = [pdfUrl, pdfRaw, imageRaw].filter(Boolean);
  if (sources.length !== 1) {
    throw new MenuImportError('Podaj jeden plik: PDF, zdjęcie albo adres URL do PDF.');
  }

  if (imageRaw) {
    const decoded = decodeData(imageRaw, { label: 'zdjęcie' });
    return { kind: 'image', imageDataUrl: assertImage(decoded) };
  }

  let pdfBuffer;
  if (pdfUrl) {
    pdfBuffer = await (deps.fetchPdf || fetchPdfFromUrl)(pdfUrl);
  } else {
    const decoded = decodeData(pdfRaw, { label: 'PDF' });
    assertPdf(decoded);
    pdfBuffer = decoded.buffer;
  }

  const text = await (deps.extractPdfText || extractPdfText)(pdfBuffer);
  if (menuTextIsUsable(text)) return { kind: 'text', text };
  return { kind: 'pdf', pdfBase64: Buffer.from(pdfBuffer).toString('base64') };
}

export async function handleImportMenu({ authorization, body = {}, deps = {} } = {}) {
  const verify = deps.verifyToken || verifyOwnerToken;
  const user = await verify(authorization);
  if (!user) return { status: 401, body: { error: 'Zaloguj się, aby zaimportować menu.' } };

  const allowed = deps.rateLimitOk
    ? await deps.rateLimitOk(`menu-import:${user.id}`, IMPORT_WINDOW_MS, IMPORT_MAX)
    : await consumeRateLimit({
        key: `menu-import:${user.id}`,
        windowMs: IMPORT_WINDOW_MS,
        max: IMPORT_MAX,
        admin: getSupabaseAdmin(),
      });
  if (!allowed) {
    return { status: 429, body: { error: 'Zbyt wiele importów. Spróbuj ponownie za godzinę.' } };
  }

  const apiKey = deps.apiKey ?? process.env.OPENAI_API_KEY?.trim();
  if (!apiKey && !deps.openai) {
    return {
      status: 503,
      body: { error: 'Brak OPENAI_API_KEY na serwerze. Import menu używa tego samego klucza co tłumaczenia.' },
    };
  }

  let charge = null;
  try {
    const source = await readSource(body, deps);
    charge = deps.chargeToken
      ? await deps.chargeToken(user.id)
      : await chargeOneAiToken(getSupabaseAdmin(), user.id);
    if (!charge?.ok) {
      return {
        status: charge?.status || 402,
        body: { error: charge?.error || 'Brak tokenów na import menu.' },
      };
    }
    const openai = deps.openai || new OpenAI({ apiKey });
    let parsed;
    let sourceKind = source.kind;
    if (source.kind === 'text') {
      parsed = await (deps.structureText || structureMenuText)(source.text, openai);
      sourceKind = 'pdf-text';
    } else if (source.kind === 'image') {
      parsed = await (deps.structureImage || structureMenuImage)(source.imageDataUrl, openai);
      sourceKind = 'image';
    } else {
      parsed = await (deps.structurePdf || structureMenuPdfFile)(source.pdfBase64, openai);
      sourceKind = 'pdf-vision';
    }
    const draft = (deps.normalize || normalizeMenuDraft)(parsed);
    return {
      status: 200,
      body: {
        dishes: draft.dishes,
        warnings: draft.warnings,
        source: sourceKind,
      },
    };
  } catch (err) {
    if (charge?.ok && charge.debit) {
      await (deps.refundToken || refundOneAiToken)(charge.admin || getSupabaseAdmin(), user.id, charge.debit);
    }
    const message = err instanceof Error ? err.message : 'Nie udało się odczytać menu.';
    const status =
      err instanceof MenuImportError
        ? err.status
        : /pdf|adres|https|niedozwolony|za duży|pusty|jpg|png|webp|zdję/i.test(message)
          ? 400
          : 502;
    if (status >= 500) console.error('[import-menu]', err);
    return { status, body: { error: message } };
  }
}
