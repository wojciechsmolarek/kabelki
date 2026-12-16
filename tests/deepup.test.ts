import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import {
  DeepUpError,
  accessToken,
  deepupConfigured,
  fetchPhoto,
  iterateWfs,
  listProjects,
  resetTokenCache,
} from '../lib/deepup';
import {
  areaOf,
  mapPhotoFeature,
  parseStructuredAddress,
} from '../lib/deepup-sync';

const envBackup = { ...process.env };

beforeEach(() => {
  process.env.DEEPUP_CLIENT_ID = 'cid';
  process.env.DEEPUP_CLIENT_SECRET = 'secret';
  process.env.DEEPUP_TOKEN_URL = 'https://auth.example/token';
  delete process.env.DEEPUP_API_URL;
  resetTokenCache();
});

afterEach(() => {
  process.env = { ...envBackup };
  resetTokenCache();
});

function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

const tokenResponse = () =>
  new Response(
    JSON.stringify({ access_token: 'tok1', expires_in: 300 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

describe('deepupConfigured', () => {
  it('wymaga id, sekretu i URL tokenu', () => {
    assert.equal(deepupConfigured(), true);
    delete process.env.DEEPUP_TOKEN_URL;
    assert.equal(deepupConfigured(), false);
    delete process.env.DEEPUP_CLIENT_SECRET;
    assert.equal(deepupConfigured(), false);
  });
});

describe('accessToken', () => {
  it('cacheuje token i dzieli współbieżne żądania', async () => {
    const f = fakeFetch(() => tokenResponse());
    try {
      const [a, b] = await Promise.all([accessToken(), accessToken()]);
      assert.equal(a, 'tok1');
      assert.equal(b, 'tok1');
      assert.equal(f.calls.length, 1);
      await accessToken();
      assert.equal(f.calls.length, 1); // still cached
    } finally {
      f.restore();
    }
  });

  it('odnawia po wygaśnięciu i mapuje błędy', async () => {
    resetTokenCache();
    const f = fakeFetch(() => new Response('denied', { status: 401 }));
    await assert.rejects(accessToken(), (e) => {
      assert.ok(e instanceof DeepUpError);
      return true;
    });
    f.restore();
  });
});

describe('listProjects', () => {
  it('mapuje project_boundary na projekty', async () => {
    const body = {
      type: 'FeatureCollection',
      features: [
        {
          id: 'project_boundary.x',
          properties: {
            project_id: 'ad04071d-6b2c-4d49-ae20-ee2bb04a72e2',
            project_name: 'Allinq | Roßleben | 06571',
            utm_zone: 32,
            data_hash: 'abc',
          },
        },
        { id: 'project_boundary.y', properties: { project_id: 'x' } },
      ],
    };
    const f = fakeFetch((url) =>
      url.includes('/token')
        ? tokenResponse()
        : new Response(JSON.stringify(body), { status: 200 }),
    );
    try {
      const projects = await listProjects();
      assert.equal(projects.length, 2);
      assert.equal(projects[0].name, 'Allinq | Roßleben | 06571');
      assert.equal(projects[1].name, 'x'); // fallback to id
      const wfsCall = f.calls.find((c) => c.url.includes('layer/v1'));
      assert.ok(wfsCall?.url.includes('projectIds') === false);
      assert.ok(wfsCall!.init!.headers && String((wfsCall!.init!.headers as Record<string, string>).Authorization).includes('tok1'));
    } finally {
      f.restore();
    }
  });
});

describe('iterateWfs', () => {
  it('stronicuje po numberReturned', async () => {
    const pages = [
      { numberReturned: 2, numberMatched: 3, features: [{ id: 'a', properties: {} }, { id: 'b', properties: {} }] },
      { numberReturned: 1, numberMatched: 3, features: [{ id: 'c', properties: {} }] },
    ];
    let i = 0;
    const f = fakeFetch((url) =>
      url.includes('/token')
        ? tokenResponse()
        : new Response(JSON.stringify(pages[i++]), { status: 200 }),
    );
    try {
      const seen: string[] = [];
      for await (const page of iterateWfs('photo_v1', { projectId: 'p1', pageSize: 2 })) {
        seen.push(...page.map((f) => f.id));
      }
      assert.deepEqual(seen, ['a', 'b', 'c']);
      const wfs = f.calls.filter((c) => c.url.includes('layer/v1'));
      assert.equal(wfs.length, 2);
      assert.ok(wfs[0].url.includes('projectIds=p1'));
      assert.ok(wfs[1].url.includes('startIndex=2'));
    } finally {
      f.restore();
    }
  });
});

describe('fetchPhoto', () => {
  it('zwraca blob dla image/*, null dla 404 i błędnego typu', async () => {
    const good = '11111111-2222-3333-4444-555555555555';
    const missing = '22222222-2222-3333-4444-555555555555';
    const notImage = '33333333-2222-3333-4444-555555555555';
    const f = fakeFetch((url) => {
      if (url.includes('/token')) return tokenResponse();
      if (url.includes(`/photo/v1/${good}`)) {
        return new Response(new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' }), {
          status: 200,
          headers: { 'content-type': 'image/jpeg', 'content-length': '2' },
        });
      }
      if (url.includes(`/photo/v1/${missing}`)) return new Response('x', { status: 404 });
      return new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
    });
    try {
      const blob = await fetchPhoto(good);
      assert.equal(blob?.type, 'image/jpeg');
      assert.equal(await fetchPhoto(missing), null);
      assert.equal(await fetchPhoto(notImage), null);
      assert.equal(await fetchPhoto('!!bad fid!!'), null);
    } finally {
      f.restore();
    }
  });
});

describe('mapPhotoFeature / areaOf', () => {
  const feature = (sa: unknown, address = 'Reitbahn 3 06571 Wiehe') => ({
    id: 'photo_v1.1',
    geometry: { type: 'Point', coordinates: [11.37, 51.34] },
    properties: {
      fid: 'ac4184a5-e8ab-4561-9313-0d14b6d42afe',
      date: '2026-08-28T06:19:55.000Z',
      address,
      device: '28075',
      category: 'Hauszuführung',
      last_modified: '2026-11-19T09:59:36.000Z',
      project_id: 'p',
      structured_address: sa,
    },
  });

  it('grupuje po ulicy i mieście ze structured_address', () => {
    const f = feature(
      '{"city": "Wiehe", "street": "Reitbahn", "postal_code": "06571", "street_number": "3", "address_addition": ""}',
    );
    const area = areaOf(f);
    assert.equal(area.name, 'Reitbahn, Wiehe');
    assert.equal(area.key, 'reitbahn|wiehe');
    const m = mapPhotoFeature(f)!;
    assert.equal(m.objectPath, 'deepup:ac4184a5-e8ab-4561-9313-0d14b6d42afe');
    assert.equal(m.geomWkt, 'SRID=4326;POINT(11.37 51.34)');
    assert.equal(m.device, '28075');
    assert.equal(m.category, 'Hauszuführung');
  });

  it('fallback na płaski adres i „Bez adresu”', () => {
    assert.equal(parseStructuredAddress('not json'), null);
    const flat = areaOf(feature(''));
    assert.equal(flat.name, 'Reitbahn, Wiehe');
    const none = areaOf(feature('', ''));
    assert.equal(none.name, 'Bez adresu');
  });

  it('odrzuca brak fid i błędną geometrię', () => {
    const noFid = { id: 'x', geometry: null, properties: {} };
    assert.equal(mapPhotoFeature(noFid), null);
    const bad = feature('');
    bad.geometry = { type: 'Point', coordinates: [999, 51.34] };
    assert.equal(mapPhotoFeature(bad)!.geomWkt, null);
  });
});
