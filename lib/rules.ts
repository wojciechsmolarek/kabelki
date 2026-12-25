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

// Rule-driven manual checklist — only enabled requirements are shown.
export function routeNotes(rules: Rules): string[] {
  const notes = [
    `Przykrycie od wierzchu najwyższego pakietu do poziomu nawierzchni: standardowo minimum ${rules.lineCm} cm, wzdłuż drogi ${rules.alongRoadCm} cm, w poprzek ${rules.crossingCm} cm.`,
    `Zdjęcie pomiaru przykrycia co ${rules.depthEvery} m.`,
    `Zagęszczenie: co ${rules.compactionEvery} m.`,
    'Oba wymogi niezależnie od nawierzchni.',
    `Taśma ostrzegawcza: ${rules.tapeMin}–${rules.tapeMax} zdjęcia na 100 m.`,
  ];
  if (rules.markerIntervention || rules.markerEnds) {
    notes.push(
      `Sprawdź markery${rules.markerIntervention ? ' przy każdej ingerencji' : ''}${rules.markerIntervention && rules.markerEnds ? ' oraz' : ''}${rules.markerEnds ? ' na początku i końcu pakietu' : ''}.`,
    );
  }
  if (rules.activeHouse) {
    notes.push('Aktywny klient: rurka dokumentowana pod domem.');
  }
  if (rules.inactiveContext) {
    notes.push('Nieaktywny klient: zalecane zbliżenie wpinki i widok lokalizacyjny.');
  }
  if (rules.geolocation) {
    notes.push('Wymagana geolokalizacja zdjęć.');
  }
  notes.push(
    'Ocena pojedynczych zdjęć nie potwierdza ciągłości dokumentacji trasy ani aktywności klienta.',
  );
  return notes;
}
