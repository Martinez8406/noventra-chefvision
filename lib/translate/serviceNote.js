import { chargeAiBudget, guardPublicAi, lookupAiCache, storeAiCache } from '../aiGuard.js';
import { getOpenAIChatOptions } from '../openaiConfig.js';

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  if (trimmed.length > maxLen) return trimmed.slice(0, maxLen);
  return trimmed;
}

/**
 * Publiczny endpoint: tłumaczy notatkę serwisową Hotel Hub (PL) -> EN dla gości.
 */
export async function handleTranslateServiceNote({ req, body = {} }) {
  const blocked = await guardPublicAi(req, 'service-note');
  if (blocked) return blocked;

  const text = cleanText(body?.text, 320);
  if (!text) {
    return { status: 400, body: { error: 'Wymagane pole text (max 320 znaków).' } };
  }

  const cachePayload = { text };
  const cached = await lookupAiCache('service-note', cachePayload);
  if (cached) return { status: 200, body: cached };
  const budget = await chargeAiBudget(req, 'service-note', { ipDailyMax: 800, globalDailyMax: 8000 });
  if (budget) return budget;

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return { status: 200, body: { text, en: text, source: 'fallback' } };
  }

  const OpenAI = (await import('openai')).default;
  const openai = new OpenAI({ apiKey });

  const prompt = `Przetłumacz notatkę serwisową dla gości hotelu z języka polskiego na naturalny brytyjski angielski.
Zasady:
- ton uprzejmy, jak w menu hotelowym
- bez cudzysłowów, bez dodatkowych wyjaśnień
- jeśli tekst jest już po angielsku, zwróć go bez zmian
- zwróć WYŁĄCZNIE JSON: {"en":"..."}

Tekst: ${text}`;

  try {
    const completion = await openai.chat.completions.create({
      ...getOpenAIChatOptions(),
      messages: [
        {
          role: 'system',
          content: 'Zwracasz wyłącznie poprawny JSON: {"en":"..."} bez markdown.',
        },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
    });

    const raw = completion.choices[0]?.message?.content;
    if (!raw) return { status: 502, body: { error: 'Pusta odpowiedź modelu.' } };

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { status: 502, body: { error: 'Nieprawidłowy JSON z modelu.' } };
    }

    const en = typeof parsed?.en === 'string' ? parsed.en.trim() : '';
    if (!en) {
      return { status: 200, body: { text, en: text, source: 'fallback' } };
    }

    const responseBody = { text, en, source: 'openai' };
    await storeAiCache('service-note', cachePayload, responseBody);
    return { status: 200, body: responseBody };
  } catch (err) {
    console.error('[translate-service-note]', err);
    return { status: 200, body: { text, en: text, source: 'fallback' } };
  }
}
