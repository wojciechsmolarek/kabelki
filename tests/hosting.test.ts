// Unit tests for lib/hosting.ts — fetch is fully mocked, no network.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { getHostedPhoto, putHostedPhoto } from '../lib/hosting';

const URL_ENV = 'PHOTO_API_URL';
const TOKEN_ENV = 'PHOTO_API_TOKEN';
const GOOD_URL = 'https://photos.example.com/index.php';
const GOOD_TOKEN = 't'.repeat(40);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const PNG_HASH = createHash('sha256').update(PNG).digest('hex');

const realFetch = globalThis.fetch;
let calls = 0;

function respond(
  status: number,
  body?: unknown,
  type?: string,
): Promise<Response> {
  calls++;
  return Promise.resolve(
    new Response((body ?? null) as BodyInit | null, {
      status,
      headers: type ? { 'content-type': type } : undefined,
    }),
  );
}
function mockFetch(fn: (url: string, init?: RequestInit) => Promise<Response>) {
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    fn(String(input), init);
}
function restore() {
  globalThis.fetch = realFetch;
  calls = 0;
  delete process.env[URL_ENV];
  delete process.env[TOKEN_ENV];
}
function setEnv(url = GOOD_URL, token = GOOD_TOKEN) {
  process.env[URL_ENV] = url;
  process.env[TOKEN_ENV] = token;
}

test('upload returns php:<sha256> and download serves identical bytes', async () => {
  setEnv();
  const store = new Map<string, { body: Buffer; type: string }>();
  let authSeen = false;
  mockFetch(async (url, init) => {
    const auth = new Headers(init?.headers).get('authorization');
    if (auth === `Bearer ${GOOD_TOKEN}`) authSeen = true;
    if (init?.method === 'POST') {
      const body = Buffer.from(
        await new Response(init.body as BodyInit).arrayBuffer(),
      );
      const type =
        new Headers(init.headers).get('content-type') ??
        'application/octet-stream';
      const hash = createHash('sha256').update(body).digest('hex');
      store.set(hash, { body, type });
      return respond(200, JSON.stringify({ sha256: hash }), 'application/json');
    }
    const hash = new URL(url).searchParams.get('sha256') ?? '';
    const obj = store.get(hash);
    if (!obj) return respond(404);
    return respond(200, obj.body, obj.type);
  });
  try {
    const path = await putHostedPhoto(new Blob([PNG], { type: 'image/png' }));
    assert.equal(path, `php:${PNG_HASH}`);
    const blob = await getHostedPhoto(PNG_HASH);
    assert.ok(blob);
    assert.equal(blob.type, 'image/png');
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), PNG);
    assert.ok(authSeen, 'Authorization header must be sent');
  } finally {
    restore();
  }
});

test('malformed hash and missing config are rejected without fetch', async () => {
  setEnv();
  mockFetch(() => respond(200));
  try {
    assert.equal(await getHostedPhoto('not-a-hash'), null);
    assert.equal(await getHostedPhoto(PNG_HASH.toUpperCase()), null);
    assert.equal(calls, 0);
  } finally {
    restore();
  }
  // No env at all -> endpoint() fails closed.
  mockFetch(() => respond(200));
  try {
    assert.equal(await getHostedPhoto(PNG_HASH), null);
    assert.equal(calls, 0);
  } finally {
    restore();
  }
});

test('digest mismatch on download yields null', async () => {
  setEnv();
  mockFetch(() => respond(200, Buffer.from('tampered'), 'image/png'));
  try {
    assert.equal(await getHostedPhoto(PNG_HASH), null);
  } finally {
    restore();
  }
});

test('non-200 status and wrong content-type yield null', async () => {
  setEnv();
  mockFetch(() => respond(200, PNG, 'text/html'));
  try {
    assert.equal(await getHostedPhoto(PNG_HASH), null);
  } finally {
    restore();
  }
  setEnv();
  mockFetch(() => respond(301, PNG, 'image/png'));
  try {
    assert.equal(await getHostedPhoto(PNG_HASH), null);
  } finally {
    restore();
  }
});

test('http:// and malformed endpoint config are rejected, never fetched', async () => {
  mockFetch(() => respond(200, PNG, 'image/png'));
  try {
    for (const bad of [
      'http://photos.example.com/index.php',
      'https://photos.example.com/index.php?x=1',
      'https://user:pw@photos.example.com/index.php',
      'https://photos.example.com/api.php',
      'not a url',
    ]) {
      setEnv(bad);
      assert.equal(await getHostedPhoto(PNG_HASH), null, bad);
    }
    setEnv(GOOD_URL, 'short');
    assert.equal(await getHostedPhoto(PNG_HASH), null);
    assert.equal(calls, 0);
  } finally {
    restore();
  }
});

test('upload rejects wrong type and mismatched server hash', async () => {
  setEnv();
  await assert.rejects(
    () => putHostedPhoto(new Blob([PNG], { type: 'text/plain' })),
    /JPEG\/PNG\/WEBP/,
  );
  mockFetch(() => respond(200, JSON.stringify({ sha256: '0'.repeat(64) })));
  try {
    await assert.rejects(
      () => putHostedPhoto(new Blob([PNG], { type: 'image/png' })),
      /sumą kontrolną/,
    );
  } finally {
    restore();
  }
});
