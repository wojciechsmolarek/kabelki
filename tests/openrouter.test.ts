import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import sharp from 'sharp';
import { ANALYSIS_VERSION } from '../lib/analysis';
import { analyzeImage, listVisionModels } from '../lib/openrouter';

const originalKey = process.env.OPENROUTER_API_KEY;
const originalFetch = globalThis.fetch;
const free = {
  id: 'example/vision:free', name: 'Vision',
  architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
  pricing: { prompt: '0', completion: '0' },
};

const OBS = {
  category: 'depth',
  measurement_cm: 52,
  reference_point: 'top',
  route: 'standard',
  measuring_staff_visible: true,
  bundle_codes: ['OR/RT'],
  subduct: null,
  bedding_visible: true,
  sand_cover_visible: null,
  marker_visible: null,
  tape_visible: null,
  compaction_result: null,
  termination: 'unknown',
  damage: null,
};

const replyJson = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    description: 'Łata przy pakiecie, odczyt 52 cm.',
    verdict: 'ok',
    observations: OBS,
    ...overrides,
  });

async function jpegBlob(width = 40, height = 30) {
  const input = await sharp({ create: { width, height, channels: 3, background: 'blue' } })
    .jpeg().toBuffer();
  return new Blob([new Uint8Array(input)], { type: 'image/jpeg' });
}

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
    return Response.json({ model: free.id, choices: [{ finish_reason: 'stop', message: { content: replyJson() } }] });
  };
  const result = await analyzeImage(file, free.id, true);
  assert.equal(result.model, free.id);
  assert.equal(result.text, 'Łata przy pakiecie, odczyt 52 cm.');
  assert.equal(result.verdict, 'ok');
  assert.equal(result.version, ANALYSIS_VERSION);
  assert.match(result.analyzedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(result.observations?.measurement_cm, 52);
  assert.equal(result.observations?.category, 'depth');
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

test('rate limit does not leak upstream response details', async () => {
  globalThis.fetch = async () => new Response('sensitive upstream message', { status: 429 });
  await assert.rejects(listVisionModels(), { message: 'Osiągnięto limit OpenRouter. Spróbuj później.' });
});

test('QField context reaches the prompt and carries no address', async () => {
  process.env.OPENROUTER_API_KEY = 'test';
  const file = await jpegBlob();
  const sent: string[] = [];
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/models?')) return Response.json({ data: [free] });
    sent.push(String(options?.body));
    return Response.json({
      model: free.id,
      choices: [{ finish_reason: 'stop', message: { content: replyJson() } }],
    });
  };
  await analyzeImage(file, free.id, true, {
    category: 'Trasse', bundle: 'OR/RT', expectedColor: 'Red2',
  });
  const text = JSON.parse(sent[0]).messages[0].content[0].text;
  assert.match(text, /"SNRV":"OR\/RT"/);
  assert.match(text, /"ColorSubdu":"Red2"/);
  assert.match(text, /"category":"Trasse"/);
  // The record address itself must never be sent — the QField context
  // carries only category, SNRV and ColorSubdu.
  assert.doesNotMatch(text, /"address"/);
  const ctxJson = text.slice(text.indexOf('Dane QField'));
  assert.doesNotMatch(ctxJson, /adres/i);
});

test('truncated completions are rejected before any write', async () => {
  process.env.OPENROUTER_API_KEY = 'test';
  const file = await jpegBlob();
  globalThis.fetch = async (url) => {
    if (String(url).includes('/models?')) return Response.json({ data: [free] });
    return Response.json({
      model: free.id,
      choices: [{ finish_reason: 'length', message: { content: replyJson() } }],
    });
  };
  await assert.rejects(analyzeImage(file, free.id, true), /kompletnej/);
});

test('malformed structured output rejects with a safe message', async () => {
  process.env.OPENROUTER_API_KEY = 'test';
  const file = await jpegBlob();
  const respond = (content: string) => {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/models?')) return Response.json({ data: [free] });
      return Response.json({
        model: free.id,
        choices: [{ finish_reason: 'stop', message: { content } }],
      });
    };
  };
  const expectReject = async (content: string, label: string) => {
    respond(content);
    await assert.rejects(
      analyzeImage(file, free.id, true),
      /Niepełne dane AI/,
      label,
    );
  };
  // Not JSON at all.
  await expectReject('Opis.\nWERDYKT: OK', 'plain text');
  // Bad verdict enum.
  await expectReject(replyJson({ verdict: 'NIEWIEM' }), 'bad verdict');
  // Negative depth.
  await expectReject(
    replyJson({ observations: { ...OBS, measurement_cm: -5 } }),
    'negative depth',
  );
  // Unknown route value.
  await expectReject(
    replyJson({ observations: { ...OBS, route: 'diagonal' } }),
    'unknown route',
  );
  // String instead of boolean.
  await expectReject(
    replyJson({ observations: { ...OBS, measuring_staff_visible: 'true' } }),
    'string boolean',
  );
  // Missing observations fields.
  await expectReject(
    replyJson({ observations: { category: 'depth' } }),
    'missing fields',
  );
  // Extra keys rejected.
  await expectReject(
    replyJson({ observations: { ...OBS, confidence: 0.9 } }),
    'extra key',
  );
  // Empty description.
  await expectReject(replyJson({ description: '  ' }), 'empty description');
  // Truncated JSON.
  await expectReject(replyJson().slice(0, 40), 'truncated json');
});
