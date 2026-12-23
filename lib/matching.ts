import proj4 from "proj4";

import type { PlanEntry } from "./inspection";

type Point = readonly [number, number];
type Address = { id: string; address: string; point: Point | null };
export type PlannedAddress = Address & { color: string | null; bundle: string | null };
export type BuiltAddress = Address & { ductId: string | null };

// Compare both layers in metres in zone 32N, not in WFS latitude/longitude degrees.
const utm32 = "+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs";
const etrs32 = "+proj=utm +zone=32 +ellps=GRS80 +units=m +no_defs";

export function projectPoint(x: number, y: number, srid: number): Point | null {
  if (![x, y].every(Number.isFinite)) return null;
  if (srid === 32632) return [x, y];
  if (srid !== 4326 && srid !== 25832) throw new Error(`Nieobsługiwany EPSG:${srid}`);
  if (srid === 4326 && (Math.abs(x) > 180 || Math.abs(y) > 90)) return null;
  const [east, north] = proj4(srid === 4326 ? "EPSG:4326" : etrs32, utm32, [x, y]);
  return Number.isFinite(east) && Number.isFinite(north) ? [east, north] : null;
}

export function key(address: string) {
  return address.normalize("NFKC").toLowerCase().trim()
    .replaceAll("ß", "ss")
    .replace(/str\.(?=\s|\d|$)/g, "strasse")
    .replace(/(\d)\s+([a-z])$/u, "$1$2")
    .replace(/\s+/g, " ");
}

// "Reitbahn 1, 06571 Wiehe" or "Reitbahn 1 06571 Wiehe" → "Reitbahn 1".
// Plan addresses carry no postcode; strip it before comparing keys.
export function streetOf(address: string) {
  const a = address.trim();
  const m = /^(.*?)\s*,?\s*(?:\d{5}|\d{2}-\d{3})\s+\S.*$/.exec(a);
  if (m) return m[1].trim();
  return a.split(",")[0].trim();
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

export function readExecution(data: unknown, projectId: string): BuiltAddress[] {
  if (!object(data) || data.type !== "FeatureCollection" || !Array.isArray(data.features)) {
    throw new Error("Oczekiwano kolekcji GeoJSON z warstwy address_point.");
  }
  const total = data.numberMatched ?? data.totalFeatures;
  if (total != null && total !== "unknown" && Number(total) !== data.features.length) {
    throw new Error("Niepełny eksport address_point. Pobierz wszystkie strony WFS.");
  }
  const ids = new Set<string>();
  return data.features.map((feature, i) => {
    if (!object(feature) || !object(feature.properties)) throw new Error(`Niepoprawny obiekt ${i + 1}`);
    const p = feature.properties;
    if (!projectId || p.project_id !== projectId) throw new Error("Niezgodny projekt DeepUp.");
    const id = text(p.fid);
    if (!id || ids.has(id)) throw new Error(`Brak lub powtórzenie fid w pozycji ${i + 1}.`);
    ids.add(id);
    const street = text(p.address_street);
    const number = text(p.address_house_number);
    const g = feature.geometry;
    const xy = object(g) && g.type === "Point" ? g.coordinates : null;
    return {
      id,
      address: street && number ? `${street} ${number}${text(p.address_addition)}` : "",
      point: Array.isArray(xy) ? projectPoint(xy[0], xy[1], 4326) : null,
      ductId: text(p.parent_duct_fid) || null,
    };
  });
}

export function compareAddresses(plan: PlannedAddress[], built: BuiltAddress[], radius = 25) {
  if (!Number.isFinite(radius) || radius <= 0) throw new Error("Nieprawidłowy promień dopasowania.");
  const byName = new Map<string, BuiltAddress[]>();
  for (const row of built) {
    const name = key(row.address);
    if (!name) continue;
    const group = byName.get(name) ?? [];
    group.push(row);
    byName.set(name, group);
  }

  // An ambiguous pair stays unresolved on both sides, even if one neighbour is closer.
  const claims = new Map<string, number>();
  const candidates = plan.map(({ address, point }) => {
    const name = key(address);
    if (!name || !point) return null;
    const sameName = byName.get(name) ?? [];
    const nearby = sameName.filter((item) => item.point &&
      Math.hypot(item.point[0] - point[0], item.point[1] - point[1]) <= radius);
    for (const item of nearby) claims.set(item.id, (claims.get(item.id) ?? 0) + 1);
    return { nearby, sameName };
  });
  const linked = new Set<string>();
  const rows = plan.map((item, index) => {
    const group = candidates[index];
    const base = { planId: item.id, address: item.address, color: item.color, bundle: item.bundle };
    if (!group) return { ...base, status: "incomplete" } as const;
    const { nearby, sameName } = group;
    if (!sameName.length) return { ...base, status: "unmatched" } as const;
    if (sameName.some((row) => !row.point)) return { ...base, status: "incomplete" } as const;
    if (!nearby.length) return { ...base, status: "outside" } as const;
    if (nearby.length !== 1 || claims.get(nearby[0].id) !== 1) {
      return { ...base, status: "ambiguous", candidates: nearby.map((row) => row.id) } as const;
    }
    const [match] = nearby;
    linked.add(match.id);
    return { ...base, status: "matched", executionId: match.id, ductId: match.ductId } as const;
  });
  return {
    radius,
    planned: plan.length,
    executed: built.length,
    matched: linked.size,
    rows,
    unlinkedExecutionIds: built.filter((item) => !linked.has(item.id)).map((item) => item.id),
  };
}

// QField plan lookup for one photo address: unique street match or nothing.
// Ambiguous or missing matches must not lend their colors to the AI context.
export function photoPlan(plan: PlanEntry[], address: string) {
  const target = key(streetOf(address));
  if (!target) return;
  const matches = plan.filter(p => key(streetOf(p.address)) === target);
  return matches.length === 1 ? matches[0] : undefined;
}
