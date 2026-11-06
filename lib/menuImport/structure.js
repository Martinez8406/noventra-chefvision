import { extractDishArray } from './normalize.js';

export const MENU_EXTRACT_INSTRUCTIONS = `Wyodrębnij pozycje z karty menu restauracji lub hotelu.
Zwróć JSON: {"dishes":[{"name":"","description":"","price":"","currency":"PLN","category":"","allergens":[]}]}
Zasady:
- Zostaw język karty. Polskich nazw i opisów nie tłumacz na angielski.
- name: nazwa dania dokładnie jak w karcie
- description: opis jeśli jest, inaczej pusty string
- price: sama liczba, przecinek dziesiętny jako kropka, bez waluty. Puste jeśli brak ceny
- currency: kod ISO jeśli widać, inaczej PLN
- category: nagłówek sekcji (np. Zupy, Dania główne). Puste jeśli brak
- allergens: lista alergenów tylko jeśli są podane przy daniu. Pusta tablica jeśli brak
- nie wymyślaj dań, których nie ma w karcie
- pomiń nazwę lokalu, adres, godziny i uwagi ogólne
- maksymalnie 120 pozycji`;

const SYSTEM =
  'Zwracasz wyłącznie poprawny JSON bez markdown. Nie tłumaczysz nazw ani opisów — zostawiasz język karty.';

export function stripJsonFence(raw) {
  let text = String(raw || '').trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return text;
}

export function parseModelJson(raw) {
  const parsed = JSON.parse(stripJsonFence(raw));
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Model nie zwrócił listy dań.');
  }
  return parsed;
}

function outputText(response) {
  if (typeof response?.output_text === 'string' && response.output_text.trim()) {
    return response.output_text;
  }
  const chunks = [];
  for (const item of response?.output || []) {
    for (const part of item?.content || []) {
      if (typeof part?.text === 'string') chunks.push(part.text);
    }
  }
  return chunks.join('\n');
}

async function completeJson(openai, userContent) {
  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: userContent },
    ],
  });
  const raw = completion.choices?.[0]?.message?.content;
  if (!raw) throw new Error('Pusta odpowiedź modelu.');
  return parseModelJson(raw);
}

export async function structureMenuText(text, openai) {
  const clipped = String(text || '').slice(0, 60000);
  return completeJson(
    openai,
    `${MENU_EXTRACT_INSTRUCTIONS}\n\nKarta menu:\n${clipped}`,
  );
}

export async function structureMenuImage(dataUrl, openai) {
  return completeJson(openai, [
    { type: 'text', text: MENU_EXTRACT_INSTRUCTIONS },
    { type: 'image_url', image_url: { url: dataUrl } },
  ]);
}

export async function structureMenuPdfFile(base64, openai) {
  if (!openai.responses?.create) {
    throw new Error(
      'Ten PDF nie ma warstwy tekstu. Wgraj zdjęcie karty albo PDF, z którego da się skopiować tekst.',
    );
  }
  const response = await openai.responses.create({
    model: 'gpt-4o-mini',
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_file',
            filename: 'menu.pdf',
            file_data: `data:application/pdf;base64,${base64}`,
          },
          { type: 'input_text', text: MENU_EXTRACT_INSTRUCTIONS },
        ],
      },
    ],
  });
  const raw = outputText(response);
  if (!raw) throw new Error('Pusta odpowiedź modelu dla PDF.');
  const parsed = parseModelJson(raw);
  if (extractDishArray(parsed).length === 0) {
    throw new Error('Model nie odczytał pozycji z tego PDF.');
  }
  return parsed;
}
