import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import sharp from 'sharp';
import { analyzeImage, listVisionModels } from '../lib/openrouter';

const originalKey = process.env.OPENROUTER_API_KEY;
const originalFetch = globalThis.fetch;
const free = {
  id: 'example/vision:free', name: 'Vision',
  architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
  pricing: { prompt: '0', completion: '0' },
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = originalKey;
});

test('catalog excludes text-only and routing aliases; per-image fees are not free', async () => {
  globalThis.fetch = async () => Response.json({ data: [
    { ...free, id: 'example/paid', pricing: { ...free.pricing, image: '0.01' } },
    { ...free, id: 'openrouter/auto' },
    { ...free, architecture: { ...free.architecture, input_modalities: ['text'] } },
    free,
  ] });
  assert.deepEqual((await listVisionModels()).map((m) => [m.id, m.free]),
    [[free.id, true], ['example/paid', false]]);
});

test('changed pricing blocks transmission before reading a photo', async () => {
  process.env.OPENROUTER_API_KEY = 'test';
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ data: [{ ...free, pricing: { ...free.pricing, request: '0.001' } }] });
  };
  await assert.rejects(analyzeImage(new Blob(), free.id, true), /bezpłatny/);
  assert.equal(calls, 1);
});

test('a single resized image without EXIF is sent, with no paid fallback or implicit retry', async () => {
  process.env.OPENROUTER_API_KEY = 'test';
  const input = await sharp({ create: { width: 1800, height: 900, channels: 3, background: 'red' } })
    .withMetadata().jpeg().toBuffer();
  const file = new Blob([new Uint8Array(input)], { type: 'image/jpeg' });
  const sent: string[] = [];
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/models?')) return Response.json({ data: [free] });
    sent.push(String(options?.body));
    return Response.json({ model: free.id, choices: [{ finish_reason: 'stop', message: { content: ' Łata ' } }] });
  };
  assert.deepEqual(await analyzeImage(file, free.id, true), {
    model: free.id,
    text: 'Łata',
    verdict: null,
  });
  assert.equal(sent.length, 1);
  const body = JSON.parse(sent[0]);
  assert.equal(body.model, free.id);
  assert.equal(body.provider.allow_fallbacks, false);
  assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0, request: 0, image: 0 });
  const data = body.messages[0].content[1].image_url.url.split(',')[1];
  const output = await sharp(Buffer.from(data, 'base64')).metadata();
  assert.equal(output.width, 1280);
  assert.equal(output.height, 640);
  assert.equal(output.exif, undefined);
});

test('verdict line is parsed into a triage flag and stripped from the body', async () => {
  process.env.OPENROUTER_API_KEY = 'test';
  const input = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'blue' } })
    .jpeg().toBuffer();
  const file = new Blob([new Uint8Array(input)], { type: 'image/jpeg' });
  globalThis.fetch = async (url) => {
    if (String(url).includes('/models?')) return Response.json({ data: [free] });
    return Response.json({
      model: free.id,
      choices: [{ finish_reason: 'stop', message: { content: 'Opis łaty.\nWERDYKT: UWAGA' } }],
    });
  };
  assert.deepEqual(await analyzeImage(file, free.id, true), {
    model: free.id,
    text: 'Opis łaty.',
    verdict: 'warn',
  });
});

test('rate limit does not leak upstream response details', async () => {
  globalThis.fetch = async () => new Response('sensitive upstream message', { status: 429 });
  await assert.rejects(listVisionModels(), { message: 'Osiągnięto limit OpenRouter. Spróbuj później.' });
});
