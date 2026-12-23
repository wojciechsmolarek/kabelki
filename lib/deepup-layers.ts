// Pure mapping of DeepUp WFS geometry layers into storable rows — no network.
// Geometry is re-encoded as EWKT (SRID=4326); altitude in XYZ coordinates is
// ignored. Missing geometry is preserved and counted upstream, malformed
// geometry rejects the whole import.

import { DeepUpError, type WfsFeature } from './deepup';

export const layers = {
  trass: 'Trasy',
  trass_segmented: 'Odcinki tras',
  trench_segmented: 'Odcinki wykopów',
  trass_depth: 'Głębokość',
  trass_surface: 'Nawierzchnie',
  trass_laying: 'Technologie',
  marker: 'Markery',
  duct: 'Rury i pakiety',
  duct_connector: 'Połączenia',
  address_point: 'Punkty adresowe',
  network_node: 'Węzły sieci',
} as const;
export type Layer = keyof typeof layers;

const POINT_LAYERS: ReadonlySet<Layer> = new Set([
  'marker',
  'duct_connector',
  'address_point',
  'network_node',
]);

const ALLOWED_ATTRS = new Set([
  'length',
  'width',
  'depth',
  'usage_type',
  'laying_type',
  'surface_type',
  'scan_date',
  'scan_id',
  'duct_fids',
  'qa_state',
  'type',
  'micro_duct_count',
  'material_primary_color',
  'material_secondary_color',
  'parent_network_node_fid',
  'parent_duct_fid',
  'address_street',
  'address_house_number',
  'address_addition',
  'address_city',
  'address_zip',
  'data_hash',
]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function lonLat(position: unknown): [number, number] | null {
  if (!Array.isArray(position)) return null;
  const [lon, lat] = position;
  if (
    typeof lon !== 'number' ||
    typeof lat !== 'number' ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    lon < -180 ||
    lon > 180 ||
    lat < -90 ||
    lat > 90
  ) {
    return null;
  }
  return [lon, lat];
}

export function mapLayerFeature(
  layer: Layer,
  f: WfsFeature,
): { fid: string; geom: string | null; attrs: Record<string, unknown> } {
  const fid = f.properties.fid;
  if (typeof fid !== 'string' || !fid) {
    throw new DeepUpError('Obiekt warstwy DeepUp nie ma identyfikatora fid.');
  }

  let geom: string | null = null;
  if (f.geometry != null) {
    if (!record(f.geometry) || !Array.isArray(f.geometry.coordinates)) {
      throw new DeepUpError(`Warstwa ${layer}: nieprawidłowa geometria obiektu.`);
    }
    if (POINT_LAYERS.has(layer)) {
      if (f.geometry.type !== 'Point') {
        throw new DeepUpError(`Warstwa ${layer}: oczekiwano geometrii punktowej.`);
      }
      const ll = lonLat(f.geometry.coordinates);
      if (!ll) {
        throw new DeepUpError(`Warstwa ${layer}: współrzędne poza zakresem.`);
      }
      geom = `SRID=4326;POINT(${ll[0]} ${ll[1]})`;
    } else {
      if (
        f.geometry.type !== 'LineString' ||
        f.geometry.coordinates.length < 2
      ) {
        throw new DeepUpError(`Warstwa ${layer}: oczekiwano linii z co najmniej 2 punktami.`);
      }
      const parts: string[] = [];
      for (const position of f.geometry.coordinates) {
        const ll = lonLat(position);
        if (!ll) {
          throw new DeepUpError(`Warstwa ${layer}: współrzędne poza zakresem.`);
        }
        parts.push(`${ll[0]} ${ll[1]}`);
      }
      geom = `SRID=4326;LINESTRING(${parts.join(',')})`;
    }
  }

  const attrs: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(f.properties)) {
    if (ALLOWED_ATTRS.has(key)) attrs[key] = value;
  }

  return { fid, geom, attrs };
}
