import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import OpenAI from 'openai';
import { handleTranslate } from '../api/translate.js';
import { handleSaveMenuCategories } from '../api/save-menu-categories.js';
import { structureMenuText, structureMenuImage, structureMenuPdfFile } from '../lib/menuImport/structure.js';
import { MENU_TRANSLATION_LOCALES_FULL as locales } from '../utils/tokens.js';

const req = { headers: { origin: 'https://app.chefvision.pl' }, ip: '203.0.113.42' };
const dish = { id: 'dish-1', userId: 'owner-1', name: 'Żurek', description: 'Na zakwasie', allergens: ['Gluten'], ingredients: ['Zakwas'] };
const localeMap = (text) => Object.fromEntries(locales.map((locale) => [locale, text]));
const dishTranslations = Object.fromEntries(locales.map((locale) => [locale, {
  description: 'Sourdough soup', allergens: ['Gluten'], ingredients: ['Sourdough starter'],
}]));
let savedEnv, savedFetch, modelOutput, openaiStatus, plan, requests, writes;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

beforeEach(() => {
  savedEnv = { ...process.env };
  savedFetch = globalThis.fetch;
  process.env.OPENAI_API_KEY = 'test-key-not-a-secret';
  delete process.env.OPENAI_MODEL;
  delete process.env.OPENAI_BASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SERVICE_KEY;
  process.env.SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_ANON_KEY = 'test-anon-not-a-secret';
  modelOutput = '{}';
  openaiStatus = 200;
  plan = 'premium';
  requests = [];
  writes = [];
  // Keep the real SDKs and application handlers; replace only external HTTP.
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const text = await request.text();
    const body = text ? JSON.parse(text) : null;
    if (url.hostname === 'api.openai.com') {
      assert.equal(request.method, 'POST');
      requests.push({ path: url.pathname, body });
      if (openaiStatus !== 200) return jsonResponse({ error: { message: 'Test API error' } }, openaiStatus);
      if (url.pathname === '/v1/chat/completions') {
        return jsonResponse({ id: 'chat-test', object: 'chat.completion', choices: [{
          index: 0, finish_reason: 'stop', message: { role: 'assistant', content: modelOutput },
        }] });
      }
      assert.equal(url.pathname, '/v1/responses');
      return jsonResponse({ id: 'resp-test', object: 'response', status: 'completed', output: [{
        type: 'message', id: 'msg-test', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: modelOutput, annotations: [] }],
      }] });
    }
    assert.equal(url.hostname, 'supabase.test', 'Unmocked network request');
    if (url.pathname === '/auth/v1/user') return jsonResponse({ id: 'owner-1' });
    if (request.method === 'PATCH') {
      writes.push({ path: url.pathname, body });
      return jsonResponse(url.pathname.endsWith('/dishes') ? { ...dish, ...body } : { id: 'owner-1', ...body });
    }
    if (url.pathname === '/rest/v1/dishes') return jsonResponse(dish);
    assert.equal(url.pathname, '/rest/v1/profiles');
    return jsonResponse({ plan, subscription_status: 'active' });
  };
});

afterEach(() => {
  globalThis.fetch = savedFetch;
  for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
  Object.assign(process.env, savedEnv);
});

function assertChatRequest(model, temperature) {
  assert.equal(requests.length, 1);
  const { path, body } = requests[0];
  assert.equal(path, '/v1/chat/completions');
  assert.equal(body.model, model);
  assert.equal(body.reasoning_effort, 'none');
  assert.equal(body.temperature, temperature);
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.equal(body.reasoning, undefined);
  assert.equal(body.messages.length, 2);
}

const translationCases = [
  {
    name: 'dish translation persists all paid-plan locales', temperature: 0.3,
    output: dishTranslations,
    run: () => handleTranslate({ req, authorization: 'Bearer test', body: { target: 'dish', dishId: dish.id } }),
    verify(result) {
      assert.deepEqual(result.body.translations, dishTranslations);
      assert.deepEqual(result.body.dish.translations, dishTranslations);
      assert.deepEqual(writes, [{ path: '/rest/v1/dishes', body: { translations: dishTranslations } }]);
    },
  },
  {
    name: 'public category translation validates every locale', temperature: 0.2,
    output: localeMap('Soups'),
    run: () => handleTranslate({ req, body: { target: 'category', text: 'Zupy' } }),
    verify(result) { assert.deepEqual(result.body.translations, localeMap('Soups')); },
  },
  {
    name: 'recommendation translation preserves headers and item maps', temperature: 0.2,
    output: { customHeaderText: localeMap('Recommended'), items: { soup: { title: localeMap('Soup'), subtitle: localeMap('Homemade') } } },
    run: () => handleTranslate({ req, body: {
      target: 'recommendation', type: 'polecane', customHeaderText: 'Polecamy',
      items: [{ id: 'soup', title: 'Zupa', subtitle: 'Domowa' }],
    } }),
    verify(result) { assert.deepEqual(result.body, this.output); },
  },
  {
    name: 'Hotel Hub note translation returns English', temperature: 0.2,
    output: { en: 'Open until 10 pm' },
    run: () => handleTranslate({ req, body: { target: 'service_note', text: 'Otwarte do 22' } }),
    verify(result) { assert.deepEqual(result.body, { text: 'Otwarte do 22', en: 'Open until 10 pm', source: 'openai' }); },
  },
  {
    name: 'category save persists validated translations', temperature: 0.2,
    output: { Zupy: localeMap('Soups') },
    run: () => handleSaveMenuCategories({ authorization: 'Bearer test', body: { categories: ['Zupy'] } }),
    verify(result) {
      assert.deepEqual(result.body.menuCategoryTranslations, this.output);
      assert.deepEqual(writes, [{ path: '/rest/v1/profiles', body: {
        menu_categories: ['Zupy'], menu_category_translations: this.output,
      } }]);
    },
  },
];

for (const configuredModel of [undefined, '  gpt-6-luna-test-snapshot  ']) {
  const expectedModel = configuredModel?.trim() || 'gpt-6-luna';
  for (const scenario of translationCases) {
    test(`${scenario.name} (${configuredModel ? 'configured model' : 'default Luna'})`, async () => {
      if (configuredModel) process.env.OPENAI_MODEL = configuredModel;
      modelOutput = JSON.stringify(scenario.output);
      const result = await scenario.run();
      assert.equal(result.status, 200);
      scenario.verify(result);
      assertChatRequest(expectedModel, scenario.temperature);
    });
  }

  for (const mode of ['text', 'image', 'pdf']) {
    test(`menu ${mode} import sends compatible SDK options (${configuredModel ? 'configured model' : 'default Luna'})`, async () => {
      if (configuredModel) process.env.OPENAI_MODEL = configuredModel;
      const expected = { dishes: [{ name: 'Żurek', price: '18', allergens: ['gluten'], category: 'Zupy' }] };
      modelOutput = JSON.stringify(expected);
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const image = 'data:image/png;base64,dGVzdA==';
      const result = mode === 'text' ? await structureMenuText('Żurek 18 zł', client)
        : mode === 'image' ? await structureMenuImage(image, client)
          : await structureMenuPdfFile('dGVzdA==', client);
      assert.deepEqual(result, expected);
      if (mode === 'pdf') {
        assert.equal(requests.length, 1);
        assert.equal(requests[0].path, '/v1/responses');
        assert.equal(requests[0].body.model, expectedModel);
        assert.deepEqual(requests[0].body.reasoning, { effort: 'none' });
        assert.equal(requests[0].body.reasoning_effort, undefined);
        assert.deepEqual(requests[0].body.input[0].content[0], {
          type: 'input_file', filename: 'menu.pdf', file_data: 'data:application/pdf;base64,dGVzdA==',
        });
      } else {
        assertChatRequest(expectedModel, 0.1);
        const content = requests[0].body.messages[1].content;
        if (mode === 'image') assert.deepEqual(content[1], { type: 'image_url', image_url: { url: image } });
        else assert.match(content, /Żurek 18 zł/);
      }
    });
  }
}

test('blank model override falls back to Luna at request time', async () => {
  process.env.OPENAI_MODEL = '   ';
  modelOutput = JSON.stringify({ en: 'Soups' });
  const result = await handleTranslate({ req, body: { target: 'category', text: 'Zupy', locales: ['en'] } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.translations, { en: 'Soups' });
  assertChatRequest('gpt-6-luna', 0.2);
});

test('free-plan dish translation still saves English only', async () => {
  plan = 'free';
  modelOutput = JSON.stringify(dishTranslations);
  const result = await translationCases[0].run();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.translations, { en: dishTranslations.en });
  assert.deepEqual(writes[0].body, { translations: { en: dishTranslations.en } });
});

test('malformed translation JSON returns the existing error without a write', async () => {
  modelOutput = 'not JSON';
  const result = await translationCases[0].run();
  assert.equal(result.status, 502);
  assert.match(result.body.error, /JSON/);
  assert.deepEqual(writes, []);
});

test('empty service-note output returns the existing upstream error', async () => {
  modelOutput = '';
  const result = await translationCases[3].run();
  assert.equal(result.status, 502);
  assert.match(result.body.error, /Pusta/);
});

test('invalid category map retains the existing fallback', async () => {
  modelOutput = '{}';
  const result = await translationCases[1].run();
  assert.equal(result.status, 200);
  assert.equal(result.body.source, 'fallback');
});

test('API failure retains the Hotel Hub fallback', async (t) => {
  openaiStatus = 400;
  t.mock.method(console, 'error', () => {});
  const result = await translationCases[3].run();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { text: 'Otwarte do 22', en: 'Otwarte do 22', source: 'fallback' });
});

test('unauthorized dish translation never calls OpenAI', async () => {
  const result = await handleTranslate({ req, body: { target: 'dish', dishId: dish.id } });
  assert.equal(result.status, 401);
  assert.deepEqual(requests, []);
  assert.deepEqual(writes, []);
});

test('scanned PDF parsing rejects malformed and empty results', async () => {
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  modelOutput = 'not JSON';
  await assert.rejects(() => structureMenuPdfFile('dGVzdA==', client), SyntaxError);
  modelOutput = '{"dishes":[]}';
  await assert.rejects(() => structureMenuPdfFile('dGVzdA==', client), /nie odczytał/);
});

test('connection diagnostic uses Luna via Responses', async (t) => {
  modelOutput = 'działa';
  const output = t.mock.method(console, 'log', () => {});
  await import('../services/testOpenAI.js');
  // The diagnostic starts an async main; drain its mocked HTTP work.
  for (let i = 0; i < 20 && output.mock.callCount() === 0; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(output.mock.callCount(), 1);
  assert.deepEqual(output.mock.calls[0].arguments, ['działa']);
  assert.equal(requests[0].body.model, 'gpt-6-luna');
  assert.deepEqual(requests[0].body.reasoning, { effort: 'none' });
});
