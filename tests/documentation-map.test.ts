import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildProjectMap,
  routeSection,
  type MapInput,
} from '../lib/documentation-map';
import { ANALYSIS_VERSION } from '../lib/analysis';
import { defaults } from '../lib/rules';

const close = (a: number, b: number, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

describe('routeSection', () => {
  const path: [number, number][] = [
    [0, 0],
    [0, 1],
    [1, 1],
  ];
  it('wykrój środka prostopadłej trasy', () => {
    const s = routeSection(path, 200, 50, 150);
    assert.ok(s);
    // Midpoint at 100 m of a 200 m L-shape sits on the corner.
    close(s.position[0], 0, 0.01);
    close(s.position[1], 1, 0.01);
    assert.deepEqual(s.segment, [
      [0, 0.5],
      [0, 1],
      [0.5, 1],
    ]);
  });
  it('interpoluje pozycje i filtruje wierzchołki wewnętrzne', () => {
    const s = routeSection(path, 200, 0, 200);
    assert.ok(s);
    assert.deepEqual(s.segment[0], [0, 0]);
    assert.deepEqual(s.segment[s.segment.length - 1], [1, 1]);
    assert.ok(s.segment.some((p) => p[0] === 0 && p[1] === 1));
  });
  it('odrzuca duplikaty wierzchołków i błędną długość', () => {
    const dup: [number, number][] = [
      [0, 0.5],
      [0, 1],
      [0.5, 1],
    ];
    assert.equal(routeSection(dup, 0, 0, 10), null);
    assert.equal(routeSection(dup, -1, 0, 10), null);
    assert.equal(routeSection(dup, 100, 90, 10), null);
    assert.equal(routeSection(dup, 100, 50, 150), null); // to > length
    assert.equal(routeSection([[0, 0]], 100, 0, 50), null);
    // A degenerate zero-distance path must not NaN.
    assert.equal(
      routeSection(
        [
          [0, 0],
          [0, 0],
        ],
        100,
        0,
        50,
      ),
      null,
    );
  });
});

const photo = (id: string, category: string | null = null, obs: unknown = null) => ({
  id,
  category,
  gps: true,
  observations: obs ?? {
    category: 'unknown', measurement_cm: null, reference_point: 'uncertain',
    route: 'unknown', measuring_staff_visible: null, bundle_codes: [],
    subduct: null, bedding_visible: null, sand_cover_visible: null,
    marker_visible: null, tape_visible: null, compaction_result: null,
    termination: 'unknown', damage: null,
  },
  version: ANALYSIS_VERSION,
  current: true,
});

const baseInput = (): MapInput => ({
  inspection: {
    sync: { status: 'done', count: 2, at: '2026-01-01T00:00:00Z' },
    layers: { trass: 1, duct: 0, marker: 1, duct_connector: 0, address_point: 0 },
    photos: [photo('pa', 'Breite - Tiefe'), photo('pb', 'Hauszuführung')],
    objects: [
      {
        layer: 'trass', fid: 't1', label: null, lat: 51, lon: 11,
        metres: 100, near: [['pa', 0.2], ['pb', 0.7]],
      },
      { layer: 'marker', fid: 'm1', label: null, lat: 51.001, lon: 11.001, metres: null, near: [] },
    ],
  },
  drawing: {
    trass: { t1: [[11.0, 51.0], [11.002, 51.0]] },
  },
  locations: {
    pa: ['A1', 51.0, 11.0004],
    pb: ['A1', 51.0, 11.0014],
  },
});

describe('buildProjectMap', () => {
  it('buduje wskazania, zamienia lon/lat i linkuje zdjęcia', () => {
    const map = buildProjectMap(baseInput(), defaults);
    // 100 m route, depthEvery 50 → two depth windows; the 20 m photo leaves
    // the second window empty -> flagged.
    const depth = map.issues.filter((i) => i.topic === 'depth');
    assert.ok(depth.length >= 1);
    // trass path converted [lon,lat] -> [lat,lon] for display
    assert.deepEqual(map.lines.trass[0][0], [51.0, 11.0]);
    const withPhoto = map.issues.find((i) => i.photos.length > 0);
    assert.ok(withPhoto);
    assert.equal(withPhoto.photos[0].id, 'pb');
    assert.equal(withPhoto.photos[0].areaId, 'A1');
    assert.deepEqual(withPhoto.photos[0].position, [51.0, 11.0014]);
  });

  it('punktowe empty markery są włączone, inne stany odfiltrowane', () => {
    const map = buildProjectMap(baseInput(), defaults);
    const marker = map.issues.find((i) => i.fid === 'm1');
    assert.ok(marker);
    assert.equal(marker.topic, 'marker');
    assert.equal(marker.state, 'empty');
    // No candidate/unknown/gps findings leak onto the map.
    for (const i of map.issues) {
      assert.ok(i.state === 'empty' || (i.state === 'review' && i.topic === 'depth'));
    }
  });

  it('trasa 100 m bez zdjęć daje dwa różne punkty wskazań', () => {
    const input = baseInput();
    input.inspection.objects[0].near = [];
    const map = buildProjectMap(input, defaults);
    const depth = map.issues.filter((i) => i.topic === 'depth');
    assert.equal(depth.length, 2);
    assert.notDeepEqual(depth[0].position, depth[1].position);
    const lons = depth.map((d) => d.position[1]).sort((a, b) => a - b);
    close(lons[0], 11.0005, 1e-4);
    close(lons[1], 11.0015, 1e-4);
  });

  it('brak rysunku trasy nie generuje sztucznego środka — liczy unlocated', () => {
    const input = baseInput();
    // Review depth finding has a valid anchor but no drawable trass path —
    // no silent midpoint fallback, it is counted as unlocated instead.
    input.drawing = {};
    const map = buildProjectMap(input, defaults);
    assert.ok(map.unlocated > 0);
    assert.equal(
      map.issues.filter((i) => i.topic === 'depth').length,
      0,
    );
  });
});
