import { ANALYSIS_VERSION, parseObservations } from './analysis';
import type { Rules } from './rules';

type Layer = 'trass' | 'start' | 'end' | 'duct_connector' | 'marker' | 'address_point';
type Site = {
  layer: Layer;
  fid: string;
  label: string | null;
  lat: number | null;
  lon: number | null;
  metres: number | null;
  near: [string, number][];
};
export type DocumentationInput = {
  sync: { status: string; count: number; at: string } | null;
  layers: Record<string, number> | null;
  photos: {
    id: string;
    category: string | null;
    gps: boolean;
    observations: unknown;
    version: number | null;
    current: boolean | null;
  }[];
  objects: Site[];
};

export const topics = {
  depth: 'Przykrycie', compaction: 'Zagęszczanie', tape: 'Taśma',
  marker: 'Marker', duct_connector: 'Połączenie', start: 'Początek rury',
  end: 'Koniec rury', address_point: 'Przyłącze', gps: 'Geolokalizacja',
};
export type Topic = keyof typeof topics;
export const states = {
  empty: 'Bez zdjęć w pobliżu', review: 'Do weryfikacji',
  candidate: 'Możliwe dowody', unknown: 'Niepełne dane',
};
export type Finding = {
  topic: Topic;
  state: keyof typeof states;
  fid: string;
  label: string | null;
  lat: number | null;
  lon: number | null;
  from: number | null;
  to: number | null;
  required: number;
  matches: number;
  // Indices into the result's shared photo list, likely evidence first.
  photos: number[];
};

// The corridor only locates candidates. Even a unique match is not an
// object link. Never promote a candidate to a compliance decision.
export function inspectDocumentation(input: DocumentationInput, rules: Rules) {
  const { sync, layers, photos, objects } = input;
  const counts = new Map<Layer, number>();
  for (const o of objects) counts.set(o.layer, (counts.get(o.layer) ?? 0) + 1);
  const requiredLayers: Layer[] = ['trass', 'start', 'end', 'marker', 'duct_connector', 'address_point'];
  if (!layers || !layers.trass || requiredLayers.some(k =>
    (counts.get(k) ?? 0) !== layers[k === 'start' || k === 'end' ? 'duct' : k])) {
    throw new Error('Zsynchronizuj geometrię projektu. Brak kompletnego zestawu warstw.');
  }
  const index = new Map(photos.map((p, i) => [p.id, i]));
  if (sync?.status !== 'done' || sync.count !== photos.length || index.size !== photos.length) {
    throw new Error('Sprawdź synchronizację zdjęć. Liczba zdjęć nie zgadza się z ostatnim importem lub import nie został zakończony.');
  }
  const observations = photos.map(p => p.current && p.version === ANALYSIS_VERSION
    ? parseObservations(p.observations) : null);
  const missingGps = photos.filter(p => !p.gps).length;
  const findings: Finding[] = [];
  if (rules.geolocation) photos.forEach((p, i) => {
    if (!p.gps) findings.push({ topic: 'gps', state: 'unknown', fid: p.id, label: null,
      lat: null, lon: null, from: null, to: null, required: 1, matches: 0, photos: [i] });
  });
  function likely(i: number, topic: Topic) {
    const o = observations[i];
    switch (topic) {
      case 'depth': return photos[i].category === 'Breite - Tiefe' || o?.category === 'depth';
      case 'compaction': return o?.category === 'compaction' || !!o?.compaction_result;
      case 'tape': return o?.tape_visible === true;
      case 'address_point': return photos[i].category === 'Hauszuführung' || o?.category === 'connection';
      default: return o?.marker_visible === true;
    }
  }
  for (const site of objects) {
    const { layer, fid, label, lat, lon, metres } = site;
    if ((layer === 'start' || layer === 'end') && !rules.markerEnds) continue;
    if (layer === 'duct_connector' && !rules.markerIntervention) continue;
    if (layer === 'address_point' && !rules.activeHouse && !rules.inactiveContext) continue;
    if (layer === 'marker' && !rules.markerIntervention && !rules.markerEnds) continue;
    const nearby = site.near.map(([id, fraction]) => {
      const i = index.get(id);
      if (i == null || !photos[i].gps || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) {
        throw new Error('Niespójna lokalizacja zdjęć.');
      }
      return { i, m: fraction * (metres ?? 0) };
    }).sort((a,b) => a.m - b.m || a.i - b.i);
    function add(topic: Topic, from: number | null, to: number | null,
      points: typeof nearby, required: number, uncertain = false) {
      const ids = [...new Set(points.map(p => p.i))];
      const evidence = ids.filter(i => likely(i, topic));
      const state = uncertain || lat == null || lon == null ? 'unknown'
        : !ids.length ? (missingGps ? 'unknown' : 'empty')
        : evidence.length < required || topic === 'address_point' ||
          (topic === 'tape' && evidence.length > rules.tapeMax) ? 'review' : 'candidate';
      findings.push({ topic, state, fid, label, lat, lon, from, to, required,
        matches: evidence.length, photos: [...evidence, ...ids.filter(i => !likely(i, topic))] });
    }
    if (layer !== 'trass') {
      add(layer, null, null, nearby, 1);
      continue;
    }
    // No joining adjacent IDs or prorating a short tail without a project rule.
    // A cluster either side of a window boundary can mask a long gap, so
    // check distances between successive candidates as well as full windows.
    for (const topic of ['depth', 'compaction', 'tape'] as const) {
      const step = topic === 'depth' ? rules.depthEvery : topic === 'compaction' ? rules.compactionEvery : 100;
      const required = topic === 'tape' ? rules.tapeMin : 1;
      if (!metres || metres < step) {
        add(topic, 0, metres, nearby, required, true);
        continue;
      }
      if (!Number.isFinite(metres) || metres / step > 10000) throw new Error('Sprawdź długość trasy i interwały.');
      let cursor = 0;
      const uncovered = new Set<number>();
      for (let start = 0; start < metres; start += step) {
        const stop = Math.min(start + step, metres);
        const first = cursor;
        while (cursor < nearby.length && nearby[cursor].m <= stop) cursor++;
        const window = nearby.slice(first, cursor);
        if (stop - start === step && !window.some(p => likely(p.i, topic))) uncovered.add(start);
        add(topic, start, stop, window, required, stop - start < step);
      }
      if (topic === 'tape') continue;
      let previous = 0;
      for (const m of [...nearby.filter(p => likely(p.i, topic)).map(p => p.m), metres]) {
        // Don't list a gap twice when an empty full window already flags it.
        const alreadyFlagged = [...uncovered].some(start => start >= previous && start + step <= m);
        if (m - previous > step && !alreadyFlagged) {
          add(topic, previous, m, nearby.filter(p => p.m > previous && p.m < m), 1);
        }
        previous = m;
      }
    }
  }
  return { syncedAt: sync.at, missingGps, analyzed: observations.filter(Boolean).length,
    photos: photos.map(p => p.id), findings };
}
