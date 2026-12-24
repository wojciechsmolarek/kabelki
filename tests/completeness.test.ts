import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ANALYSIS_VERSION } from '../lib/analysis';
import { inspectDocumentation, type DocumentationInput } from '../lib/completeness';
import { defaults, type Rules } from '../lib/rules';

const obs = (over: Record<string, unknown> = {}) => ({
  category: 'unknown',
  measurement_cm: null,
  reference_point: 'uncertain',
  route: 'unknown',
  measuring_staff_visible: null,
  bundle_codes: [],
  subduct: null,
  bedding_visible: null,
  sand_cover_visible: null,
  marker_visible: null,
  tape_visible: null,
  compaction_result: null,
  termination: 'unknown',
  damage: null,
  ...over,
});

const photo = (
  id: string,
  over: Partial<DocumentationInput['photos'][number]> = {},
) => ({
  id,
  category: null,
  gps: true,
  observations: obs(),
  version: ANALYSIS_VERSION,
  current: true,
  ...over,
});

const site = (
  layer: DocumentationInput['objects'][number]['layer'],
  fid: string,
  over: Partial<DocumentationInput['objects'][number]> = {},
) => ({
  layer,
  fid,
  label: null,
  lat: 51,
  lon: 11,
  metres: layer === 'trass' ? 100 : null,
  near: [],
  ...over,
});

function input(
  objects: DocumentationInput['objects'],
  photos: DocumentationInput['photos'],
  layerCounts: Record<string, number> = {},
): DocumentationInput {
  const counts = new Map<string, number>();
  for (const o of objects) counts.set(o.layer, (counts.get(o.layer) ?? 0) + 1);
  return {
    sync: { status: 'done', count: photos.length, at: '2026-01-01T00:00:00Z' },
    layers: {
      trass: counts.get('trass') ?? 0,
      // Each duct yields one start and one end object sharing its fid.
      duct: counts.get('start') ?? 0,
      marker: counts.get('marker') ?? 0,
      duct_connector: counts.get('duct_connector') ?? 0,
      address_point: counts.get('address_point') ?? 0,
      ...layerCounts,
    },
    photos,
    objects,
  };
}

const trass = (near: [string, number][], metres = 100) =>
  site('trass', 't1', { metres, near });

const depthFindings = (r: ReturnType<typeof inspectDocumentation>) =>
  r.findings.filter((f) => f.topic === 'depth');

describe('inspectDocumentation', () => {
  it('oznacza wewnętrzną lukę mimo zdjęć na obu końcach', () => {
    const photos = [
      photo('a', { observations: obs({ category: 'depth' }) }),
      photo('b', { observations: obs({ category: 'depth' }) }),
    ];
    const r = inspectDocumentation(
      input([trass([['a', 0.1], ['b', 0.9]])], photos),
      defaults,
    );
    const gap = depthFindings(r).find((f) => f.from === 10 && f.to === 90);
    assert.ok(gap, 'brak wykrytej luki 10–90');
    assert.equal(gap.state, 'empty');
  });

  it('zdjęcie na granicy okien liczone jest raz', () => {
    const photos = [photo('a', { observations: obs({ category: 'depth' }) })];
    const r = inspectDocumentation(
      input([trass([['a', 0.5]])], photos),
      defaults,
    );
    const occurrences = depthFindings(r).filter((f) =>
      f.photos.includes(0),
    ).length;
    assert.equal(occurrences, 1);
  });

  it('puste okno to empty, a przy zdjęciach bez GPS unknown', () => {
    const empty = inspectDocumentation(input([trass([])], []), defaults);
    assert.equal(depthFindings(empty)[0].state, 'empty');
    const noGps = inspectDocumentation(
      input([trass([])], [photo('a', { gps: false })]),
      defaults,
    );
    for (const f of depthFindings(noGps)) assert.equal(f.state, 'unknown');
  });

  it('krótsza końcówka trasy dostaje status unknown', () => {
    const r = inspectDocumentation(input([trass([], 120)], []), defaults);
    const tail = depthFindings(r).find((f) => f.from === 100 && f.to === 120);
    assert.equal(tail?.state, 'unknown');
  });

  it('odrzuca niepełną synchronizację i rozbieżne liczby warstw', () => {
    const base = input([trass([])], []);
    assert.throws(
      () =>
        inspectDocumentation(
          { ...base, sync: { status: 'running', count: 0, at: 'x' } },
          defaults,
        ),
      /synchronizację zdjęć/,
    );
    assert.throws(
      () =>
        inspectDocumentation(
          { ...base, layers: { ...base.layers!, trass: 2 } },
          defaults,
        ),
      /geometrię/,
    );
    assert.throws(
      () =>
        inspectDocumentation(
          { ...base, sync: { status: 'done', count: 5, at: 'x' } },
          defaults,
        ),
      /synchronizację zdjęć/,
    );
  });

  it('respektuje wyłączniki markerów z reguł', () => {
    const objects = [
      trass([]),
      site('marker', 'm1'),
      site('duct_connector', 'c1'),
      site('start', 's1'),
      site('end', 'e1'),
    ];
    const off: Rules = { ...defaults, markerIntervention: false, markerEnds: false };
    const r = inspectDocumentation(input(objects, []), off);
    assert.equal(r.findings.filter((f) => f.topic !== 'depth' && f.topic !== 'compaction' && f.topic !== 'tape').length, 0);
    const on = inspectDocumentation(input(objects, []), defaults);
    const topics = new Set(on.findings.map((f) => f.topic));
    for (const t of ['marker', 'duct_connector', 'start', 'end']) {
      assert.ok(topics.has(t as never), `brak tematu ${t}`);
    }
  });

  it('ignoruje nieaktualne obserwacje', () => {
    const photos = [
      photo('a', {
        observations: obs({ marker_visible: true }),
        current: false,
      }),
    ];
    const r = inspectDocumentation(
      input([trass([]), site('marker', 'm1', { near: [['a', 0]] })], photos),
      defaults,
    );
    const f = r.findings.find((x) => x.topic === 'marker');
    assert.equal(f?.state, 'review');
    assert.equal(f?.matches, 0);
  });

  it('taśma: dwa kandydaty z jednym na granicy 100 m to candidate', () => {
    const photos = [
      photo('a', { observations: obs({ tape_visible: true }) }),
      photo('b', { observations: obs({ tape_visible: true }) }),
    ];
    const r = inspectDocumentation(
      input([trass([['a', 0.5], ['b', 1.0]])], photos),
      defaults,
    );
    const tape = r.findings.filter((f) => f.topic === 'tape');
    // Single 0–100 m window: the boundary photo at 100 m belongs to it and
    // is never reused by a second window.
    assert.equal(tape.length, 1);
    assert.equal(tape[0].state, 'candidate');
    assert.equal(tape[0].matches, 2);
  });

  it('pobliskie zdjęcia bez pasującej treści nigdy nie potwierdzają', () => {
    const photos = [photo('a'), photo('b')];
    const r = inspectDocumentation(
      input([trass([]), site('marker', 'm1', { near: [['a', 0], ['b', 0]] })], photos),
      defaults,
    );
    const f = r.findings.find((x) => x.topic === 'marker');
    // Nearby photos without matching content go to review — presence alone
    // can never reach the "candidate" bucket, let alone confirm compliance.
    assert.equal(f?.state, 'review');
    assert.equal(f?.matches, 0);
    assert.deepEqual(f?.photos, [0, 1]);
  });
});
