// Pure mapping from DeepUp WFS photo features to DB rows — testable without
// network. Areas are grouped by street + city from structured_address.

import type { WfsFeature } from './deepup';

export interface MappedPhoto {
  areaKey: string;
  areaName: string;
  address: string;
  category: string;
  capturedAt: string | null;
  objectPath: string;
  source: 'deepup';
  externalId: string;
  device: string | null;
  sourceModifiedAt: string | null;
  geomWkt: string | null;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

interface StructuredAddress {
  street: string | null;
  city: string | null;
}

export function parseStructuredAddress(raw: unknown): StructuredAddress | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!record(parsed)) return null;
    return { street: str(parsed.street), city: str(parsed.city) };
  } catch {
    return null;
  }
}

const NO_ADDRESS = { key: 'bez-adresu', name: 'Bez adresu' };

export function areaOf(feature: WfsFeature): { key: string; name: string } {
  const p = feature.properties;
  const sa = parseStructuredAddress(p.structured_address);
  const street = sa?.street;
  const city = sa?.city;
  if (street && city) {
    return { key: `${street}|${city}`.toLowerCase(), name: `${street}, ${city}` };
  }
  // Fallback: strip the trailing "<house nr> <postal> <city>" from the flat
  // address. German postal codes are five digits; the token before the code
  // must contain a digit so plain streets without a number fall through.
  const flat = str(p.address);
  if (flat) {
    const m = /^(.*?)\s+\S*\d\S*\s+(?:\d{5}|\d{2}-\d{3})\s+(.+)$/.exec(flat);
    if (m) {
      const [, s, c] = m;
      return { key: `${s}|${c}`.toLowerCase(), name: `${s}, ${c}` };
    }
    return { key: flat.toLowerCase(), name: flat };
  }
  return NO_ADDRESS;
}

function geomWkt(geometry: unknown): string | null {
  if (!record(geometry) || geometry.type !== 'Point' || !Array.isArray(geometry.coordinates)) {
    return null;
  }
  const [lon, lat] = geometry.coordinates;
  if (
    typeof lon !== 'number' ||
    typeof lat !== 'number' ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    Math.abs(lon) > 180 ||
    Math.abs(lat) > 90
  ) {
    return null;
  }
  return `SRID=4326;POINT(${lon} ${lat})`;
}

export function mapPhotoFeature(feature: WfsFeature): MappedPhoto | null {
  const p = feature.properties;
  const fid = str(p.fid);
  if (!fid) return null;
  const area = areaOf(feature);
  return {
    areaKey: area.key,
    areaName: area.name,
    address: str(p.address) ?? '',
    category: str(p.category) ?? '',
    capturedAt: str(p.date),
    objectPath: `deepup:${fid}`,
    source: 'deepup',
    externalId: fid,
    device: str(p.device),
    sourceModifiedAt: str(p.last_modified),
    geomWkt: geomWkt(feature.geometry),
  };
}
