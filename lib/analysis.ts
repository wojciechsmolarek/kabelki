// Shared pure module for the versioned structured AI cache — used by the
// server actions, the loaders and the client panel. No server-only imports.
import { defaults, type Rules } from './rules';

export const ANALYSIS_VERSION = 1;

export type Observations = {
  category:
    | 'package'
    | 'marker'
    | 'depth'
    | 'compaction'
    | 'tape'
    | 'connection'
    | 'evidence'
    | 'unknown';
  measurement_cm: number | null;
  reference_point: 'top' | 'bottom' | 'uncertain';
  route: 'standard' | 'along' | 'across' | 'unknown';
  measuring_staff_visible: boolean | null;
  bundle_codes: string[];
  subduct: string | null;
  bedding_visible: boolean | null;
  sand_cover_visible: boolean | null;
  marker_visible: boolean | null;
  tape_visible: boolean | null;
  compaction_result: string | null;
  termination: 'house' | 'boundary' | 'unknown';
  damage: string | null;
};

const CATEGORIES = [
  'package',
  'marker',
  'depth',
  'compaction',
  'tape',
  'connection',
  'evidence',
  'unknown',
] as const;
const REFERENCE_POINTS = ['top', 'bottom', 'uncertain'] as const;
const ROUTES = ['standard', 'along', 'across', 'unknown'] as const;
const TERMINATIONS = ['house', 'boundary', 'unknown'] as const;

const FIELDS = [
  'category',
  'measurement_cm',
  'reference_point',
  'route',
  'measuring_staff_visible',
  'bundle_codes',
  'subduct',
  'bedding_visible',
  'sand_cover_visible',
  'marker_visible',
  'tape_visible',
  'compaction_result',
  'termination',
  'damage',
] as const;

function shortText(value: unknown): boolean {
  return (
    value === null ||
    (typeof value === 'string' &&
      value.trim().length > 0 &&
      value.length <= 160)
  );
}

function boolOrNull(value: unknown): boolean {
  return value === null || typeof value === 'boolean';
}

// Strict validation of model-produced observations: no coercion, no defaulting
// of missing fields, extra keys rejected — a partial parse must never pass as
// a complete one.
export function parseObservations(value: unknown): Observations | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec);
  if (
    keys.length !== FIELDS.length ||
    !FIELDS.every((f) => keys.includes(f))
  ) {
    return null;
  }
  if (!CATEGORIES.includes(rec.category as never)) return null;
  if (
    rec.measurement_cm !== null &&
    (typeof rec.measurement_cm !== 'number' ||
      !Number.isFinite(rec.measurement_cm) ||
      rec.measurement_cm <= 0)
  ) {
    return null;
  }
  if (!REFERENCE_POINTS.includes(rec.reference_point as never)) return null;
  if (!ROUTES.includes(rec.route as never)) return null;
  if (!boolOrNull(rec.measuring_staff_visible)) return null;
  if (
    !Array.isArray(rec.bundle_codes) ||
    rec.bundle_codes.length > 20 ||
    !rec.bundle_codes.every(
      (c) =>
        typeof c === 'string' && c.trim().length > 0 && c.length <= 32,
    )
  ) {
    return null;
  }
  if (!shortText(rec.subduct)) return null;
  if (!boolOrNull(rec.bedding_visible)) return null;
  if (!boolOrNull(rec.sand_cover_visible)) return null;
  if (!boolOrNull(rec.marker_visible)) return null;
  if (!boolOrNull(rec.tape_visible)) return null;
  if (!shortText(rec.compaction_result)) return null;
  if (!TERMINATIONS.includes(rec.termination as never)) return null;
  if (!shortText(rec.damage)) return null;
  return rec as unknown as Observations;
}

export type CacheRow = {
  analysis_version: number | null;
  source_modified_at: string | null;
  source_hash: string | null;
};

// Rows written before versioning (or without a hash) can never be treated as
// current — they stay visible but flagged, and only an explicit reanalysis
// replaces them.
export function cacheState(
  row: CacheRow,
  modified: string | null,
): 'legacy' | 'stale' | 'current' {
  if (row.analysis_version !== ANALYSIS_VERSION || !row.source_hash) {
    return 'legacy';
  }
  return row.source_modified_at === modified ? 'current' : 'stale';
}

// Automatic reuse never re-runs a legacy row: without a hash there is nothing
// trustworthy to compare, so it waits for an explicit forced reanalysis.
export function needsAnalysis(
  row: CacheRow | undefined,
  hash: string,
  force: boolean,
): boolean {
  return force || !row || (!!row.source_hash && row.source_hash !== hash);
}

const BUNDLE_CODE = /(?:^|\s)(OR\s*\/\s*(?:OR|WS|SW|RT)|MG\s*\/\s*RT)(?=\s|$)/i;

function bundleCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/\s*\/\s*/g, '/');
  return normalized === 'MG/RT' ? 'OR/RT' : normalized;
}

// Deterministic rule warnings over current (non-stale) observations. These
// never upgrade a verdict and never touch manual decisions.
export function observationWarnings(
  o: Observations,
  expectedColor?: string | null,
  bundle?: string | null,
  rules: Rules = defaults,
): string[] {
  const warnings: string[] = [];

  if (o.category === 'depth') {
    const verified =
      o.measuring_staff_visible === true &&
      o.reference_point === 'top' &&
      o.measurement_cm != null &&
      o.route !== 'unknown';
    if (!verified) {
      warnings.push('Niepotwierdzone przykrycie.');
    } else {
      const threshold =
        o.route === 'across'
          ? rules.crossingCm
          : o.route === 'along'
            ? rules.alongRoadCm
            : rules.lineCm;
      if (o.measurement_cm! < threshold) {
        warnings.push(
          `Przykrycie ${o.measurement_cm} cm poniżej minimum ${threshold} cm.`,
        );
      }
    }
  }

  if (rules.markerIntervention && o.category === 'marker' && o.marker_visible !== true) {
    warnings.push('Niepotwierdzony marker.');
  }

  if (o.subduct != null) {
    const expected = expectedColor?.trim().toLowerCase();
    if (!expected || o.subduct.trim().toLowerCase() !== expected) {
      warnings.push('Sprawdź kolor i serię mikrorurki.');
    }
  }

  if (o.category === 'package' || o.bundle_codes.length > 0) {
    const expected = bundleCode(bundle?.match(BUNDLE_CODE)?.[1] ?? '');
    const observed = o.bundle_codes.map(bundleCode);
    // Every observed code must be exactly the expected one — a mixed trench
    // is a discrepancy even when the right bundle is among them.
    if (
      !expected ||
      observed.length === 0 ||
      observed.some((code) => code !== expected)
    ) {
      warnings.push('Sprawdź oznaczenie pakietu.');
    }
  }

  if (o.damage != null) {
    warnings.push(`Szkoda: ${o.damage}`);
  }

  if (o.category === 'unknown') {
    warnings.push('Nieznana kategoria zdjęcia.');
  }

  return warnings;
}
