import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ANALYSIS_VERSION,
  cacheState,
  needsAnalysis,
  observationWarnings,
  parseObservations,
  type Observations,
} from '../lib/analysis';

const BASE: Observations = {
  category: 'depth',
  measurement_cm: 52,
  reference_point: 'top',
  route: 'standard',
  measuring_staff_visible: true,
  bundle_codes: [],
  subduct: null,
  bedding_visible: null,
  sand_cover_visible: null,
  marker_visible: null,
  tape_visible: null,
  compaction_result: null,
  termination: 'unknown',
  damage: null,
};

const HASH = 'a'.repeat(64);
const T1 = '2026-01-01T10:00:00+00:00';
const T2 = '2026-01-02T10:00:00+00:00';

const row = (over: Record<string, unknown> = {}) => ({
  analysis_version: ANALYSIS_VERSION,
  source_modified_at: T1,
  source_hash: HASH,
  ...over,
});

test('parseObservations: strict shape validation', () => {
  assert.deepEqual(parseObservations({ ...BASE }), BASE);
  // nulls everywhere valid
  assert.ok(
    parseObservations({
      ...BASE,
      measurement_cm: null,
      measuring_staff_visible: null,
      subduct: null,
    }),
  );
  assert.equal(parseObservations(null), null);
  assert.equal(parseObservations([]), null);
  assert.equal(parseObservations('x'), null);
  // missing field
  const missing = { ...BASE } as Record<string, unknown>;
  delete missing.damage;
  assert.equal(parseObservations(missing), null);
  // extra key
  assert.equal(parseObservations({ ...BASE, extra: 1 }), null);
  // enum violations
  assert.equal(parseObservations({ ...BASE, category: 'PIPE' }), null);
  assert.equal(parseObservations({ ...BASE, route: 'diagonal' }), null);
  assert.equal(parseObservations({ ...BASE, reference_point: 'middle' }), null);
  assert.equal(parseObservations({ ...BASE, termination: 'garage' }), null);
  // measurement: positive finite or null only, no coercion
  assert.equal(parseObservations({ ...BASE, measurement_cm: 0 }), null);
  assert.equal(parseObservations({ ...BASE, measurement_cm: -3 }), null);
  assert.equal(parseObservations({ ...BASE, measurement_cm: '52' }), null);
  assert.equal(parseObservations({ ...BASE, measurement_cm: NaN }), null);
  assert.equal(parseObservations({ ...BASE, measurement_cm: Infinity }), null);
  // booleans not coerced
  assert.equal(parseObservations({ ...BASE, marker_visible: 1 }), null);
  // strings: nonempty <=160 or null; whitespace-only is not content
  assert.equal(parseObservations({ ...BASE, subduct: '' }), null);
  assert.equal(parseObservations({ ...BASE, subduct: '   ' }), null);
  assert.equal(parseObservations({ ...BASE, bundle_codes: ['  '] }), null);
  assert.equal(parseObservations({ ...BASE, subduct: 'x'.repeat(161) }), null);
  assert.equal(parseObservations({ ...BASE, damage: 42 }), null);
  // bundle_codes constraints
  assert.equal(parseObservations({ ...BASE, bundle_codes: 'OR/OR' }), null);
  assert.equal(parseObservations({ ...BASE, bundle_codes: [''] }), null);
  assert.equal(parseObservations({ ...BASE, bundle_codes: ['x'.repeat(33)] }), null);
  assert.equal(
    parseObservations({ ...BASE, bundle_codes: Array(21).fill('OR/OR') }),
    null,
  );
  assert.ok(parseObservations({ ...BASE, bundle_codes: Array(20).fill('OR/OR') }));
});

test('cacheState: legacy, stale, current', () => {
  assert.equal(cacheState(row(), T1), 'current');
  assert.equal(cacheState(row(), T2), 'stale');
  assert.equal(cacheState(row(), null), 'stale');
  assert.equal(cacheState(row({ analysis_version: null }), T1), 'legacy');
  assert.equal(cacheState(row({ analysis_version: 999 }), T1), 'legacy');
  assert.equal(cacheState(row({ source_hash: null }), T1), 'legacy');
  assert.equal(cacheState(row({ source_modified_at: null }), null), 'current');
});

test('needsAnalysis: force, missing row, changed bytes, legacy skip', () => {
  const other = 'b'.repeat(64);
  // no row at all -> analyze
  assert.equal(needsAnalysis(undefined, HASH, false), true);
  // same bytes -> reuse
  assert.equal(needsAnalysis(row(), HASH, false), false);
  // different bytes -> analyze
  assert.equal(needsAnalysis(row(), other, false), true);
  // legacy row without hash -> skipped even though bytes cannot be compared
  assert.equal(needsAnalysis(row({ source_hash: null }), other, false), false);
  // force overrides everything
  assert.equal(needsAnalysis(row(), HASH, true), true);
  assert.equal(needsAnalysis(row({ source_hash: null }), HASH, true), true);
});

const depthObs = (cm: number, route: Observations['route']): Observations => ({
  ...BASE,
  measurement_cm: cm,
  route,
});

test('observationWarnings: depth thresholds 40/60/80', () => {
  assert.ok(observationWarnings(depthObs(39.9, 'standard')).some((w) => w.includes('40')));
  assert.equal(observationWarnings(depthObs(40, 'standard')).length, 0);
  assert.ok(observationWarnings(depthObs(59, 'along')).some((w) => w.includes('60')));
  assert.equal(observationWarnings(depthObs(60, 'along')).length, 0);
  assert.ok(observationWarnings(depthObs(79, 'across')).some((w) => w.includes('80')));
  assert.equal(observationWarnings(depthObs(80, 'across')).length, 0);
});

test('observationWarnings: unverified depth is never a measurement', () => {
  const uncertainRef = observationWarnings({ ...depthObs(90, 'standard'), reference_point: 'uncertain' });
  assert.ok(uncertainRef.includes('Niepotwierdzone przykrycie.'));
  const noStaff = observationWarnings({ ...depthObs(90, 'standard'), measuring_staff_visible: false });
  assert.ok(noStaff.includes('Niepotwierdzone przykrycie.'));
  const unknownRoute = observationWarnings({ ...depthObs(90, 'unknown'), route: 'unknown' });
  assert.ok(unknownRoute.includes('Niepotwierdzone przykrycie.'));
  const bottom = observationWarnings({ ...depthObs(90, 'standard'), reference_point: 'bottom' });
  assert.ok(bottom.includes('Niepotwierdzone przykrycie.'));
});

test('observationWarnings: marker, subduct, bundle, damage, unknown', () => {
  // marker category without positive confirmation
  const marker = { ...BASE, category: 'marker' as const };
  assert.ok(observationWarnings({ ...marker, marker_visible: null }).includes('Niepotwierdzony marker.'));
  assert.ok(observationWarnings({ ...marker, marker_visible: false }).includes('Niepotwierdzony marker.'));
  assert.equal(observationWarnings({ ...marker, marker_visible: true }).length, 0);

  // subduct: missing plan or mismatched series flags; exact match (case/trim) passes
  assert.ok(observationWarnings({ ...BASE, subduct: 'Red2' }, null).includes('Sprawdź kolor i serię mikrorurki.'));
  assert.ok(observationWarnings({ ...BASE, subduct: 'Red2' }, 'Red1').includes('Sprawdź kolor i serię mikrorurki.'));
  assert.equal(observationWarnings({ ...BASE, subduct: ' red2 ' }, 'Red2').length, 0);

  // bundle: mismatch, missing plan, unparseable plan, no observed code
  const pkg = { ...BASE, category: 'package' as const, bundle_codes: ['OR/WS'] };
  assert.ok(observationWarnings(pkg, null, 'OR/RT').includes('Sprawdź oznaczenie pakietu.'));
  assert.ok(observationWarnings(pkg, null, null).includes('Sprawdź oznaczenie pakietu.'));
  assert.ok(observationWarnings(pkg, null, 'bez kodu').includes('Sprawdź oznaczenie pakietu.'));
  assert.ok(observationWarnings({ ...pkg, bundle_codes: [] }, null, 'OR/WS').includes('Sprawdź oznaczenie pakietu.'));
  assert.equal(observationWarnings(pkg, null, 'SNRV OR/WS passegger').length, 0);
  assert.equal(observationWarnings(pkg, null, 'OR/WS').length, 0);
  // substring must not match — standalone code only
  assert.ok(observationWarnings(pkg, null, 'XOR/WS').includes('Sprawdź oznaczenie pakietu.'));
  // mixed trench: the expected code is present but another one too -> warn
  const mixed = { ...pkg, bundle_codes: ['OR/RT', 'OR/WS'] };
  assert.ok(observationWarnings(mixed, null, 'OR/WS').includes('Sprawdź oznaczenie pakietu.'));
  assert.equal(observationWarnings({ ...pkg, bundle_codes: ['OR/WS', 'or/ws'] }, null, 'OR/WS').length, 0);
  const red = { ...pkg, bundle_codes: ['OR/ RT'] };
  assert.deepEqual(observationWarnings(red, null, 'SNRV MG/RT'), []);
  assert.deepEqual(observationWarnings({ ...pkg, bundle_codes: ['mg/rt'] }, null, 'OR/RT'), []);
  assert.ok(observationWarnings(pkg, null, 'MG/WS').length > 0);
  assert.ok(observationWarnings(mixed, null, 'MG/RT').length > 0);

  // damage and unknown category
  assert.ok(observationWarnings({ ...BASE, category: 'evidence', damage: 'pęknięty płot' }).some((w) => w.startsWith('Szkoda:')));
  assert.ok(observationWarnings({ ...BASE, category: 'unknown' }).includes('Nieznana kategoria zdjęcia.'));

  // non-depth/non-package categories without findings produce nothing
  assert.equal(observationWarnings({ ...BASE, category: 'tape' }).length, 0);
});
