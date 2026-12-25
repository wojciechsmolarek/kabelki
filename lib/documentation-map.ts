import { inspectDocumentation, type DocumentationInput, type Finding } from './completeness';
import type { Rules } from './rules';

export type Position = [lat: number, lon: number];
type GeometryLayer = 'trass' | 'trench_segmented' | 'duct';
type Path = [lon: number, lat: number][];
export type MapInput = {
  inspection: DocumentationInput;
  drawing: Partial<Record<GeometryLayer, Record<string, Path>>>;
  locations: Record<string, [string, number | null, number | null]>;
};
export type MapIssue = Pick<Finding, 'topic' | 'fid' | 'from' | 'to' | 'label'> & {
  state: 'empty' | 'review';
  position: Position;
  segment?: Position[];
  photos: { id: string; areaId: string; position: Position; category: string | null }[];
};
export type ProjectMap = {
  syncedAt: string;
  issues: MapIssue[];
  lines: Record<GeometryLayer, Position[][]>;
  unlocated: number;
  depthEvery: number;
};

function valid(lat: number | null, lon: number | null) {
  return lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon)
    && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

// Only for rendering. Chainage comes from the unsimplified inspection;
// scale cumulative lengths of the display polyline to that same total.
export function routeSection(path: Position[], length: number, from: number, to: number) {
  if (!(length > 0 && from >= 0 && from < to && to <= length) || path.length < 2) return null;
  const distances = [0];
  for (let i = 1; i < path.length; i++) {
    const [y, x] = path[i];
    const [y0, x0] = path[i - 1];
    const east = (x - x0) * Math.cos((y + y0) * Math.PI / 360);
    distances.push(distances[i - 1] + Math.hypot(y - y0, east));
  }
  const total = distances[distances.length - 1];
  if (!(total > 0) || !Number.isFinite(total)) return null;
  const at = (m: number): Position => {
    const d = m / length * total;
    const i = distances.findIndex(s => s >= d);
    if (i <= 0) return path[0];
    const f = (d - distances[i - 1]) / (distances[i] - distances[i - 1]);
    const [lat, lon] = path[i - 1];
    return [lat + (path[i][0] - lat) * f, lon + (path[i][1] - lon) * f];
  };
  const interior = path.filter((_, i) =>
    distances[i] > from / length * total && distances[i] < to / length * total);
  return { position: at((from + to) / 2), segment: [at(from), ...interior, at(to)] };
}

export function buildProjectMap(input: MapInput, rules: Rules): ProjectMap {
  const { inspection, locations, drawing } = input;
  const result = inspectDocumentation(inspection, rules);
  const lines: ProjectMap['lines'] = { trass: [], trench_segmented: [], duct: [] };
  const routes = new Map<string, Position[]>();
  const lengths = new Map(inspection.objects.filter(o => o.layer === 'trass').map(o => [o.fid, o.metres]));
  for (const layer of Object.keys(lines) as GeometryLayer[]) {
    for (const [fid, path] of Object.entries(drawing[layer] ?? {})) {
      if (!Array.isArray(path) || path.length < 2 || !path.every(([x,y]) => valid(y,x))) continue;
      const line = path.map<Position>(([x,y]) => [y,x]);
      lines[layer].push(line);
      if (layer === 'trass') routes.set(fid, line);
    }
  }
  const issues: MapIssue[] = [];
  let unlocated = 0;
  for (const { topic, state, fid, from, to, label, lat, lon, photos } of result.findings) {
    // The initial triage list: no nearby photos, or a gap in measurement
    // candidates. Unclassified nearby photos alone are not a missing marker.
    if (state !== 'empty' && !(state === 'review' && topic === 'depth')) continue;
    const geometry = from !== null && to !== null
      ? routeSection(routes.get(fid) ?? [], lengths.get(fid) ?? 0, from, to)
      : lat != null && lon != null && valid(lat, lon) ? { position: [lat, lon] as Position } : null;
    if (!geometry) {
      unlocated++;
      continue;
    }
    issues.push({
      topic, state, fid, from, to, label, ...geometry,
      photos: photos.flatMap(i => {
        const { id, category } = inspection.photos[i];
        const [areaId, y, x] = locations[id] ?? [];
        if (!areaId || y == null || x == null || !valid(y, x)) return [];
        return [{ id, areaId, position: [y, x] as Position, category }];
      }),
    });
  }
  issues.sort((a,b) => a.topic.localeCompare(b.topic) || a.fid.localeCompare(b.fid) || (a.from ?? 0) - (b.from ?? 0));
  return { issues, lines, unlocated, syncedAt: result.syncedAt, depthEvery: rules.depthEvery };
}
