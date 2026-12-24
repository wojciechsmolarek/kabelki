import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observationWarnings, type Observations } from '../lib/analysis';
import { defaults, resolveRules, validateOverrides } from '../lib/rules';

test('validateOverrides: strict shape', () => {
  assert.deepEqual(validateOverrides({ lineCm: 50 }), { lineCm: 50 });
  assert.deepEqual(validateOverrides({}), {});
  assert.equal(validateOverrides(null), null);
  assert.equal(validateOverrides([]), null);
  assert.equal(validateOverrides('x'), null);
  // unknown keys, wrong types, non-integers, out of range
  assert.equal(validateOverrides({ unknown: 1 }), null);
  assert.equal(validateOverrides({ lineCm: '50' }), null);
  assert.equal(validateOverrides({ lineCm: 50.5 }), null);
  assert.equal(validateOverrides({ lineCm: 0 }), null);
  assert.equal(validateOverrides({ lineCm: 1001 }), null);
  assert.equal(validateOverrides({ markerEnds: 1 }), null);
  assert.equal(validateOverrides({ markerEnds: 'true' }), null);
  // tape bounds only as a pair, min <= max
  assert.equal(validateOverrides({ tapeMin: 2 }), null);
  assert.equal(validateOverrides({ tapeMax: 3 }), null);
  assert.equal(validateOverrides({ tapeMin: 4, tapeMax: 2 }), null);
  assert.deepEqual(validateOverrides({ tapeMin: 2, tapeMax: 4 }), {
    tapeMin: 2,
    tapeMax: 4,
  });
});

test('resolveRules: inherited overrides and reset to defaults', () => {
  assert.deepEqual(resolveRules(), defaults);
  // org override applies, project override wins, everything else defaults
  const r = resolveRules({ lineCm: 50, markerEnds: false }, { lineCm: 70 });
  assert.equal(r.lineCm, 70);
  assert.equal(r.markerEnds, false);
  assert.equal(r.crossingCm, defaults.crossingCm);
  // empty project override inherits the org value, not the default
  assert.equal(resolveRules({ lineCm: 50 }, {}).lineCm, 50);
});

const BASE: Observations = {
  category: 'depth',
  measurement_cm: 55,
  reference_point: 'top',
  route: 'standard',
  measuring_staff_visible: true,
  bundle_codes: [],
  subduct: null,
  bedding_visible: null,
  sand_cover_visible: null,
  marker_visible: false,
  tape_visible: null,
  compaction_result: null,
  termination: 'unknown',
  damage: null,
};

test('observationWarnings honours custom thresholds and marker flag', () => {
  const strict = resolveRules({ lineCm: 70 });
  // 55 cm passes the default 40 but fails a strict 70.
  assert.equal(observationWarnings(BASE, null, null).length, 0);
  assert.ok(
    observationWarnings(BASE, null, null, strict).some((w) =>
      w.includes('70'),
    ),
  );
  // markerIntervention off silences the marker rule entirely.
  const marker = { ...BASE, category: 'marker' as const, marker_visible: false };
  assert.ok(
    observationWarnings(marker, null, null).includes('Niepotwierdzony marker.'),
  );
  const noMarkers = resolveRules({ markerIntervention: false });
  assert.equal(observationWarnings(marker, null, null, noMarkers).length, 0);
});
