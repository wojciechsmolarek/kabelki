import type { MapIssue, Position, ProjectMap } from './documentation-map';

// Fully synthetic street network around made-up coordinates — never real
// DeepUp data. Demo photo ids/areas match lib/demo.ts so deep links work.
const C = { lat: 51.2975, lon: 11.4355 };
const L = (dLat: number, dLon: number): Position => [C.lat + dLat, C.lon + dLon];

const trass: Position[][] = [
  [L(0, 0), L(0, 0.0014), L(0, 0.0030)],                    // Reitbahn N→S direction
  [L(0.0009, 0), L(0.0009, 0.0014), L(0.0009, 0.0030)],
  [L(0.0018, 0), L(0.0018, 0.0014), L(0.0018, 0.0030)],
  [L(0.0027, 0), L(0.0027, 0.0014), L(0.0027, 0.0030)],
  [L(-0.0006, 0.0003), L(0.0009, 0.0003), L(0.0027, 0.0003)], // cross
  [L(-0.0006, 0.0014), L(0.0009, 0.0014), L(0.0027, 0.0014)],
  [L(-0.0006, 0.0024), L(0.0009, 0.0024), L(0.0027, 0.0024)],
  [L(-0.0004, -0.0004), L(0.0010, 0.0010), L(0.0030, 0.0024)], // diagonal
  [L(0.0034, 0.0005), L(0.0034, 0.0028)],
  [L(0.0027, 0.0030), L(0.0034, 0.0034)],
  [L(-0.0006, 0.0003), L(-0.0010, 0.0007)],
  [L(0.0034, 0.0028), L(0.0038, 0.0033)],
];

const trench: Position[][] = [
  [L(0.0001, 0.0001), L(0.0001, 0.0013), L(0.0001, 0.0029)],
  [L(0.0010, 0.0001), L(0.0010, 0.0013), L(0.0010, 0.0029)],
  [L(-0.0005, 0.0004), L(0.0009, 0.0004), L(0.0026, 0.0004)],
  [L(-0.0005, 0.0015), L(0.0009, 0.0015), L(0.0026, 0.0015)],
  [L(-0.0003, -0.0003), L(0.0010, 0.0011), L(0.0029, 0.0024)],
  [L(0.0019, 0.0001), L(0.0019, 0.0013), L(0.0019, 0.0029)],
];

const duct: Position[][] = [
  [L(0.0002, 0.0002), L(0.0002, 0.0012), L(0.0002, 0.0028)],
  [L(0.0011, 0.0002), L(0.0011, 0.0012), L(0.0011, 0.0028)],
  [L(-0.0004, 0.0005), L(0.0009, 0.0005), L(0.0025, 0.0005)],
  [L(-0.0004, 0.0016), L(0.0009, 0.0016), L(0.0025, 0.0016)],
  [L(0.0020, 0.0002), L(0.0020, 0.0012), L(0.0020, 0.0028)],
  [L(0.0028, 0.0002), L(0.0028, 0.0012), L(0.0028, 0.0028)],
];

// Photos sit within ~5 m of their issue (≈0.00004° lat at this latitude).
const ph = (id: string, areaId: string, dLat: number, dLon: number, category: string | null) => ({
  id, areaId, position: L(dLat, dLon), category,
});

const issues: MapIssue[] = [
  {
    topic: 'depth', state: 'review', fid: 'trass.142', from: 0, to: 50,
    label: null, position: L(0.0009, 0.0006),
    segment: [L(0.0009, 0.0002), L(0.0009, 0.0010)],
    photos: [
      ph('demo-rb-02', 'demo-area-reitbahn', 0.00091, 0.00055, 'Trasse'),
      ph('demo-rb-06', 'demo-area-reitbahn', 0.00089, 0.0007, 'Trasse'),
    ],
  },
  {
    topic: 'depth', state: 'review', fid: 'trass.142', from: 95.4, to: 148.0,
    label: null, position: L(0.0009, 0.0021),
    segment: [L(0.0009, 0.0017), L(0.0009, 0.0026)],
    photos: [ph('demo-rb-03', 'demo-area-reitbahn', 0.0009, 0.00214, 'Trasse')],
  },
  {
    topic: 'depth', state: 'empty', fid: 'trass.207', from: 50, to: 100,
    label: null, position: L(0.0027, 0.0011),
    segment: [L(0.0027, 0.0007), L(0.0027, 0.0015)],
    photos: [],
  },
  {
    topic: 'depth', state: 'empty', fid: 'trass.318', from: 50, to: 100,
    label: null, position: L(0.0015, 0.0016),
    segment: [L(0.0010, 0.0011), L(0.0020, 0.0020)],
    photos: [],
  },
  {
    topic: 'compaction', state: 'empty', fid: 'trass.207', from: 100, to: 200,
    label: null, position: L(0.0027, 0.0019),
    segment: [L(0.0027, 0.0016), L(0.0027, 0.0024)],
    photos: [],
  },
  {
    topic: 'tape', state: 'empty', fid: 'trass.142', from: 0, to: 100,
    label: null, position: L(0.0009, 0.0013),
    segment: [L(0.0009, 0.0010), L(0.0009, 0.0017)],
    photos: [],
  },
  {
    topic: 'marker', state: 'empty', fid: 'marker.88', from: null, to: null,
    label: null, position: L(0.0018, 0.0014), photos: [],
  },
  {
    topic: 'marker', state: 'empty', fid: 'marker.91', from: null, to: null,
    label: null, position: L(0.0018, 0.0027), photos: [],
  },
  {
    topic: 'marker', state: 'empty', fid: 'marker.104', from: null, to: null,
    label: null, position: L(-0.0006, 0.0024), photos: [],
  },
  {
    topic: 'address_point', state: 'empty', fid: 'addr.301', from: null, to: null,
    label: 'Reitbahn 11', position: L(0.0006, 0.0012), photos: [],
  },
  {
    topic: 'duct_connector', state: 'empty', fid: 'conn.12', from: null, to: null,
    label: null, position: L(0.0018, 0.0003), photos: [],
  },
  {
    topic: 'start', state: 'empty', fid: 'duct.55', from: null, to: null,
    label: null, position: L(0.0028, 0.0002), photos: [],
  },
];

export const demoMap: ProjectMap = {
  syncedAt: '2026-01-15T08:30:00Z',
  issues,
  lines: { trass, trench_segmented: trench, duct },
  unlocated: 2,
  depthEvery: 50,
};
