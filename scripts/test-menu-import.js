import assert from 'node:assert/strict';
import { extractPdfText, menuTextIsUsable } from '../lib/menuImport/extractPdfText.js';
import { fetchPdfFromUrl } from '../lib/menuImport/fetchPdf.js';
import { handleImportMenu } from '../lib/menuImport/handleImportMenu.js';
import { normalizeMenuDraft, normalizeMenuPrice } from '../lib/menuImport/normalize.js';
import { MENU_EXTRACT_INSTRUCTIONS } from '../lib/menuImport/structure.js';

let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`OK  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}:`, err.message);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    console.log(`OK  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}:`, err.message);
  }
}

const TINY_PDF = `%PDF-1.1
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length 88 >> stream
BT /F1 18 Tf 40 200 Td (Zurek 18 zl) Tj ET
endstream
endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
trailer << /Root 1 0 R >>
%%EOF`;

const LONG_MENU = 'Zupy\nŻurek na zakwasie 18 zł gluten\nPomidorowa 16 zł\nDania główne\nKotlet schabowy z ziemniakami 42 zł jajka';

function openaiFor(payload, calls) {
  return {
    chat: {
      completions: {
        create: async () => {
          calls.chat += 1;
          return { choices: [{ message: { content: JSON.stringify(payload) } }] };
        },
      },
    },
    responses: {
      create: async () => {
        calls.vision += 1;
        return { output_text: JSON.stringify(payload) };
      },
    },
  };
}

check('keeps Polish dishes and maps allergens and prices', () => {
  const draft = normalizeMenuDraft({
    dishes: [
      {
        name: 'Żurek',
        description: 'Na zakwasie',
        price: '18,00 zł',
        category: 'Zupy',
        allergens: ['gluten', 'jajka'],
      },
      {
        name: 'Sernik',
        price: '22',
        allergens: 'orzechy, sezam',
      },
    ],
  });
  assert.equal(draft.dishes.length, 2);
  assert.equal(draft.dishes[0].name, 'Żurek');
  assert.equal(draft.dishes[0].description, 'Na zakwasie');
  assert.equal(draft.dishes[0].price, '18');
  assert.equal(draft.dishes[0].currency, 'PLN');
  assert.equal(draft.dishes[0].category, 'Zupy');
  assert.deepEqual(draft.dishes[0].allergens, ['Gluten', 'Jaja']);
  assert.equal(draft.dishes[1].price, '22');
  assert.ok(draft.dishes[1].allergens.includes('Orzechy'));
  assert.match(draft.dishes[1].description, /sezam/i);
  assert.equal(normalizeMenuPrice('1 234'), '1234');
});

check('import keeps only the Polish card and drops other languages', () => {
  assert.match(MENU_EXTRACT_INSTRUCTIONS, /wyłącznie polską wersję/i);
  assert.match(MENU_EXTRACT_INSTRUCTIONS, /Obcą wersję odrzuć/);
  assert.match(MENU_EXTRACT_INSTRUCTIONS, /Nie tłumacz go na polski/);
});

check('ignores a short PDF text layer', () => {
  assert.equal(menuTextIsUsable('Zurek 18 zl'), false);
  assert.equal(menuTextIsUsable(LONG_MENU), true);
});

await checkAsync('extracts text from a simple PDF', async () => {
  const text = await extractPdfText(Buffer.from(TINY_PDF));
  assert.match(text, /Zurek 18 zl/);
});

await checkAsync('structures a text PDF with the chat model and skips vision', async () => {
  const calls = { chat: 0, vision: 0 };
  const result = await handleImportMenu({
    authorization: 'Bearer test',
    body: { pdfBase64: Buffer.from(TINY_PDF).toString('base64') },
    deps: {
      verifyToken: async () => ({ id: 'owner-1' }),
      rateLimitOk: () => true,
      chargeToken: async () => ({ ok: true }),
      apiKey: 'test-key',
      extractPdfText: async () => LONG_MENU,
      openai: openaiFor(
        {
          dishes: [{ name: 'Żurek', description: 'Na zakwasie', price: '18', category: 'Zupy', allergens: ['gluten'] }],
        },
        calls,
      ),
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'pdf-text');
  assert.equal(result.body.dishes[0].name, 'Żurek');
  assert.deepEqual(result.body.dishes[0].allergens, ['Gluten']);
  assert.equal(calls.chat, 1);
  assert.equal(calls.vision, 0);
});

await checkAsync('sends a photo to the vision chat model', async () => {
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const calls = { chat: 0, vision: 0 };
  const result = await handleImportMenu({
    authorization: 'Bearer test',
    body: { imageBase64: png },
    deps: {
      verifyToken: async () => ({ id: 'owner-1' }),
      rateLimitOk: () => true,
      chargeToken: async () => ({ ok: true }),
      apiKey: 'test-key',
      openai: openaiFor({ dishes: [{ name: 'Kotlet', price: '42 zł', category: 'Dania główne' }] }, calls),
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'image');
  assert.equal(result.body.dishes[0].price, '42');
  assert.equal(calls.chat, 1);
  assert.equal(calls.vision, 0);
});

await checkAsync('falls back to the PDF file model when text is missing', async () => {
  const calls = { chat: 0, vision: 0 };
  const result = await handleImportMenu({
    authorization: 'Bearer test',
    body: { pdfBase64: Buffer.from(TINY_PDF).toString('base64') },
    deps: {
      verifyToken: async () => ({ id: 'owner-1' }),
      rateLimitOk: () => true,
      chargeToken: async () => ({ ok: true }),
      apiKey: 'test-key',
      extractPdfText: async () => '',
      openai: openaiFor({ dishes: [{ name: 'Rosół', price: '16' }] }, calls),
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'pdf-vision');
  assert.equal(calls.vision, 1);
  assert.equal(calls.chat, 0);
});

await checkAsync('rejects a PDF URL that resolves to a private address', async () => {
  let fetched = false;
  await assert.rejects(
    () =>
      fetchPdfFromUrl('https://menu.example/karta.pdf', {
        lookup: async () => [{ address: '127.0.0.1', family: 4 }],
        fetch: async () => {
          fetched = true;
          throw new Error('should not fetch');
        },
      }),
    /niedozwolony/,
  );
  assert.equal(fetched, false);
  await assert.rejects(() => fetchPdfFromUrl('http://menu.example/karta.pdf'), /https/);
});

await checkAsync('downloads a public PDF url', async () => {
  const result = await handleImportMenu({
    authorization: 'Bearer test',
    body: { pdfUrl: 'https://cdn.example/menu.pdf' },
    deps: {
      verifyToken: async () => ({ id: 'owner-1' }),
      rateLimitOk: () => true,
      chargeToken: async () => ({ ok: true }),
      apiKey: 'test-key',
      fetchPdf: async (url) => {
        assert.equal(url, 'https://cdn.example/menu.pdf');
        return Buffer.from(TINY_PDF);
      },
      extractPdfText: async () => LONG_MENU,
      openai: openaiFor({ dishes: [{ name: 'Żurek', price: '18' }] }, { chat: 0, vision: 0 }),
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.dishes[0].name, 'Żurek');
});

await checkAsync('requires a signed-in user', async () => {
  const result = await handleImportMenu({
    authorization: '',
    body: { pdfUrl: 'https://cdn.example/menu.pdf' },
    deps: { verifyToken: async () => null, rateLimitOk: () => true, apiKey: 'test-key' },
  });
  assert.equal(result.status, 401);
});

await checkAsync('rejects a non-https PDF address as a client error', async () => {
  const result = await handleImportMenu({
    authorization: 'Bearer test',
    body: { pdfUrl: 'http://menu.example/karta.pdf' },
    deps: {
      verifyToken: async () => ({ id: 'owner-1' }),
      rateLimitOk: () => true,
      chargeToken: async () => ({ ok: true }),
      apiKey: 'test-key',
    },
  });
  assert.equal(result.status, 400);
  assert.match(result.body.error, /https/);
});

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('\nmenu import tests passed');
