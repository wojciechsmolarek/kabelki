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
import { mapLayerFeature } from '../lib/deepup-layers';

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
  const feat = (fid: string, projectId = 'p1') => ({
    id: `layer.${fid}`,
    geometry: null,
    properties: { fid, project_id: projectId },
  });
  const respond = (pages: unknown[]) => {
    let i = 0;
    return fakeFetch((url) =>
      url.includes('/token')
        ? tokenResponse()
        : new Response(JSON.stringify(pages[i++]), { status: 200 }),
    );
  };
  const collect = async (
    pages: unknown[],
    options: { projectId?: string; pageSize?: number } = { projectId: 'p1', pageSize: 2 },
  ) => {
    const f = respond(pages);
    try {
      const seen: string[] = [];
      for await (const page of iterateWfs('photo_v1', options)) {
        seen.push(...page.map((x) => x.properties.fid as string));
      }
      return { seen, calls: f.calls };
    } finally {
      f.restore();
    }
  };

  it('stronicuje po numberReturned z sortBy=fid', async () => {
    const { seen, calls } = await collect([
      { numberReturned: 2, numberMatched: 3, features: [feat('a'), feat('b')] },
      { numberReturned: 1, numberMatched: 3, features: [feat('c')] },
    ]);
    assert.deepEqual(seen, ['a', 'b', 'c']);
    const wfs = calls.filter((c) => c.url.includes('layer/v1'));
    assert.equal(wfs.length, 2);
    assert.ok(wfs[0].url.includes('projectIds=p1'));
    assert.ok(wfs[0].url.includes('sortBy=fid'));
    assert.ok(wfs[1].url.includes('startIndex=2'));
  });

  it('krótkie strony nie przerywają przed numberMatched', async () => {
    const { seen, calls } = await collect([
      { numberReturned: 1, numberMatched: 3, features: [feat('a')] },
      { numberReturned: 1, numberMatched: 3, features: [feat('b')] },
      { numberReturned: 1, numberMatched: 3, features: [feat('c')] },
    ]);
    assert.deepEqual(seen, ['a', 'b', 'c']);
    assert.equal(calls.filter((c) => c.url.includes('layer/v1')).length, 3);
  });

  it('odrzuca duplikat fid między stronami', async () => {
    await assert.rejects(
      collect([
        { numberReturned: 2, numberMatched: 3, features: [feat('a'), feat('b')] },
        { numberReturned: 1, numberMatched: 3, features: [feat('a')] },
      ]),
      /zduplikowane/,
    );
  });

  it('odrzuca obiekt obcego projektu', async () => {
    await assert.rejects(
      collect([
        { numberReturned: 1, numberMatched: 2, features: [feat('a', 'inne')] },
      ]),
      /obcego projektu/,
    );
  });

  it('odrzuca zmieniony numberMatched', async () => {
    await assert.rejects(
      collect([
        { numberReturned: 2, numberMatched: 3, features: [feat('a'), feat('b')] },
        { numberReturned: 1, numberMatched: 4, features: [feat('c')] },
      ]),
      /zmieniła się/,
    );
  });

  it('odrzuca przedwcześnie pustą stronę', async () => {
    await assert.rejects(
      collect([
        { numberReturned: 1, numberMatched: 3, features: [feat('a')] },
        { numberReturned: 0, numberMatched: 3, features: [] },
      ]),
      /przedwcześnie/,
    );
  });

  it('odrzuca brak lub niecałkowity numberMatched i overrun', async () => {
    await assert.rejects(
      collect([{ numberReturned: 1, features: [feat('a')] }]),
      /nieprawidłową liczbę/,
    );
    await assert.rejects(
      collect([
        { numberReturned: 2, numberMatched: 1, features: [feat('a'), feat('b')] },
      ]),
      /więcej obiektów/,
    );
  });

  it('odrzuca brakujący, tekstowy lub rozbieżny numberReturned', async () => {
    await assert.rejects(
      collect([{ numberMatched: 1, features: [feat('a')] }]),
      /numberReturned/,
    );
    await assert.rejects(
      collect([
        { numberReturned: '1', numberMatched: 1, features: [feat('a')] },
      ]),
      /numberReturned/,
    );
    await assert.rejects(
      collect([
        { numberReturned: 5, numberMatched: 1, features: [feat('a')] },
      ]),
      /numberReturned/,
    );
  });

  it('project_boundary discovery nie używa sortBy', async () => {
    const body = {
      type: 'FeatureCollection',
      features: [
        { id: 'project_boundary.x', properties: { project_id: 'x', project_name: 'X' } },
      ],
    };
    const f = fakeFetch((url) =>
      url.includes('/token')
        ? tokenResponse()
        : new Response(JSON.stringify(body), { status: 200 }),
    );
    try {
      await listProjects();
      const wfs = f.calls.find((c) => c.url.includes('layer/v1'));
      assert.ok(!wfs!.url.includes('sortBy'));
    } finally {
      f.restore();
    }
  });
});

describe('mapLayerFeature', () => {
  const base = {
    id: 'layer.1',
    geometry: null,
    properties: { fid: 'f1', project_id: 'p1' },
  };

  it('mapuje punkt z atrybutami z listy dozwolonej', () => {
    const f = {
      ...base,
      geometry: { type: 'Point', coordinates: [11.37, 51.34, 5] },
      properties: {
        fid: 'f1',
        project_id: 'p1',
        type: 'mufa',
        data_hash: 'abc',
        secret_notes: 'nope',
        comments: 'nope',
      },
    };
    const m = mapLayerFeature('marker', f);
    assert.equal(m.fid, 'f1');
    assert.equal(m.geom, 'SRID=4326;POINT(11.37 51.34)');
    assert.deepEqual(m.attrs, { type: 'mufa', data_hash: 'abc' });
  });

  it('mapuje linię XYZ ignorując wysokość', () => {
    const f = {
      ...base,
      geometry: {
        type: 'LineString',
        coordinates: [
          [11.37, 51.34, 150],
          [11.38, 51.35, 151],
        ],
      },
    };
    const m = mapLayerFeature('trass', f);
    assert.equal(m.geom, 'SRID=4326;LINESTRING(11.37 51.34,11.38 51.35)');
  });

  it('zachowuje null geometrii', () => {
    const m = mapLayerFeature('network_node', base);
    assert.equal(m.geom, null);
  });

  it('odrzuca zły typ i współrzędne poza zakresem', () => {
    assert.throws(
      () =>
        mapLayerFeature('marker', {
          ...base,
          geometry: { type: 'LineString', coordinates: [[11, 51], [12, 52]] },
        }),
      /punktowej/,
    );
    assert.throws(
      () =>
        mapLayerFeature('trass', {
          ...base,
          geometry: { type: 'LineString', coordinates: [[11, 51]] },
        }),
      /2 punktami/,
    );
    assert.throws(
      () =>
        mapLayerFeature('marker', {
          ...base,
          geometry: { type: 'Point', coordinates: [200, 51] },
        }),
      /zakresem/,
    );
    assert.throws(
      () =>
        mapLayerFeature('trass', {
          ...base,
          geometry: { type: 'LineString', coordinates: [[11, 91], [12, 52]] },
        }),
      /zakresem/,
    );
    assert.throws(
      () => mapLayerFeature('marker', { ...base, properties: {} }),
      /fid/,
    );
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
