// Versioned inspection rules — org-wide defaults overridable per project.
// Every threshold is explicit; overrides are strict (no coercion, no unknown
// keys, paired tape bounds only as a unit).

import { rosslebenDepth } from './inspection';

export const defaults = {
  ...rosslebenDepth,
  depthEvery: 50,
  compactionEvery: 100,
  tapeMin: 2,
  tapeMax: 3,
  markerIntervention: true,
  markerEnds: true,
  activeHouse: true,
  inactiveContext: true,
  geolocation: true,
};
export type Rules = typeof defaults;
export type Overrides = Partial<Rules>;

export function resolveRules(
  global: Overrides = {},
  project: Overrides = {},
): Rules {
  return { ...defaults, ...global, ...project };
}

const NUMBER_KEYS = [
  'lineCm',
  'alongRoadCm',
  'crossingCm',
  'depthEvery',
  'compactionEvery',
  'tapeMin',
  'tapeMax',
] as const;
const BOOL_KEYS = [
  'markerIntervention',
  'markerEnds',
  'activeHouse',
  'inactiveContext',
  'geolocation',
] as const;

// Strict validation shared with the DB-side check: unknown keys, wrong types,
// non-integers, out-of-range numbers and half of a tape pair are all rejected.
export function validateOverrides(value: unknown): Overrides | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, unknown>;
  const hasTapeMin = 'tapeMin' in rec;
  const hasTapeMax = 'tapeMax' in rec;
  if (hasTapeMin !== hasTapeMax) return null;
  for (const [key, v] of Object.entries(rec)) {
    if ((NUMBER_KEYS as readonly string[]).includes(key)) {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 1000) {
        return null;
      }
    } else if ((BOOL_KEYS as readonly string[]).includes(key)) {
      if (typeof v !== 'boolean') return null;
    } else {
      return null;
    }
  }
  if (
    hasTapeMin &&
    (rec.tapeMin as number) > (rec.tapeMax as number)
  ) {
    return null;
  }
  return rec as Overrides;
}
