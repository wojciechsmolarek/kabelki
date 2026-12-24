'use client';

import { LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import {
  defaults,
  resolveRules,
  validateOverrides,
  type Overrides,
  type Rules,
} from '@/lib/rules';
import { getRuleConfig, saveRuleOverrides, type RuleConfig } from './rule-actions';

type Err = { error: string };
const isErr = (v: unknown): v is Err =>
  typeof v === 'object' && v !== null && 'error' in v;

type NumKey = keyof Pick<
  Rules,
  'lineCm' | 'alongRoadCm' | 'crossingCm' | 'depthEvery' | 'compactionEvery'
>;
type BoolKey = keyof Pick<
  Rules,
  'markerIntervention' | 'markerEnds' | 'activeHouse' | 'inactiveContext' | 'geolocation'
>;

const NUM_FIELDS: { key: NumKey; label: string; unit: string }[] = [
  { key: 'lineCm', label: 'Przykrycie standardowe', unit: 'cm' },
  { key: 'alongRoadCm', label: 'Przykrycie wzdłuż drogi', unit: 'cm' },
  { key: 'crossingCm', label: 'Przykrycie w poprzek drogi', unit: 'cm' },
  { key: 'depthEvery', label: 'Zdjęcie przykrycia co', unit: 'm' },
  { key: 'compactionEvery', label: 'Dokumentacja zagęszczania co', unit: 'm' },
];
const BOOL_FIELDS: { key: BoolKey; label: string; on: string; off: string }[] = [
  { key: 'markerIntervention', label: 'Marker przy każdej ingerencji', on: 'wymagane', off: 'wyłączone' },
  { key: 'markerEnds', label: 'Marker na początku i końcu pakietu', on: 'wymagane', off: 'wyłączone' },
  { key: 'activeHouse', label: 'Rurka aktywnego klienta pod domem', on: 'wymagane', off: 'wyłączone' },
  { key: 'inactiveContext', label: 'Zbliżenie i widok przy nieaktywnym', on: 'zalecane', off: 'pomijane' },
  { key: 'geolocation', label: 'Geolokalizacja zdjęć', on: 'wymagane', off: 'wyłączone' },
];

const short = (o: Overrides) =>
  Object.entries(o)
    .map(([k, v]) =>
      `${k}: ${typeof v === 'boolean' ? (v ? 'tak' : 'nie') : v}`,
    )
    .join(', ') || '—';

function RuleBody({ config, reload }: { config: RuleConfig; reload: () => void }) {
  const router = useRouter();
  const [scope, setScope] = useState<'org' | 'project'>('project');
  const current = scope === 'org' ? config.global : config.project;
  // Values a field shows as "odziedziczone": org scope inherits the built-in
  // defaults, project scope inherits the resolved organization rules.
  const inherited: Rules = scope === 'org'
    ? defaults
    : resolveRules(config.global?.overrides ?? {});
  const [over, setOver] = useState<Overrides>(current?.overrides ?? {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // After a save+reload the stored overrides are the new current values —
  // adopt them without touching the chosen scope.
  const [prevConfig, setPrevConfig] = useState(config);
  if (prevConfig !== config) {
    setPrevConfig(config);
    setOver(current?.overrides ?? {});
  }

  const switchScope = (s: 'org' | 'project') => {
    setScope(s);
    setOver((s === 'org' ? config.global : config.project)?.overrides ?? {});
    setError(null);
    setNote(null);
  };

  const eff = (key: keyof Rules): unknown => over[key] ?? inherited[key];
  const isOverridden = (key: keyof Rules | 'tape') =>
    key === 'tape' ? 'tapeMin' in over || 'tapeMax' in over : key in over;
  const toggle = (key: keyof Rules | 'tape', on: boolean) =>
    setOver((o) => {
      const next: Record<string, unknown> = { ...o };
      // tapeMin/tapeMax are only ever overridden as a pair.
      const keys: (keyof Rules)[] = key === 'tape' ? ['tapeMin', 'tapeMax'] : [key];
      for (const k of keys) {
        if (on) next[k] = inherited[k];
        else delete next[k];
      }
      return next as Overrides;
    });
  const setNum = (key: NumKey | 'tapeMin' | 'tapeMax', raw: string) =>
    setOver((o) => ({ ...o, [key]: raw === '' ? undefined : Number(raw) }));
  const setBool = (key: BoolKey, v: boolean) =>
    setOver((o) => ({ ...o, [key]: v }));

  const cleaned = useMemo(() => {
    const c: Overrides = {};
    for (const [k, v] of Object.entries(over)) {
      if (v !== undefined) (c as Record<string, unknown>)[k] = v;
    }
    return c;
  }, [over]);
  const canon = (o: Overrides) =>
    JSON.stringify(
      Object.entries(o)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  const unchanged = canon(cleaned) === canon(current?.overrides ?? {});
  // Blank/partial input must block the save outright — cleaning would
  // silently turn a half-empty pair into an inherit, hiding the mistake.
  const invalid = !validateOverrides(over);

  const save = useCallback(async () => {
    setSaving(true);
    setError(null);
    setNote(null);
    try {
      const r = await saveRuleOverrides(
        config.organizationId,
        scope === 'project' ? config.projectId : null,
        cleaned,
        current?.version ?? 0,
      );
      if (isErr(r)) setError(r.error);
      else {
        setNote(`Zapisano wersję ${r.version}.`);
        reload();
        // Workbench/report thresholds resolve from freshly loaded areas.
        router.refresh();
      }
    } catch {
      setError('Nie udało się zapisać reguł.');
    } finally {
      setSaving(false);
    }
  }, [cleaned, config, scope, current, reload, router]);

  const field = (
    label: string,
    key: keyof Rules | 'tape',
    input: React.ReactNode,
    inheritedText: string,
  ) => (
    <div key={key} className="grid gap-1 border-t border-hairline/60 py-2">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>{label}</span>
        <label className="flex items-center gap-1.5 text-[11px] text-ink-soft">
          <input
            type="checkbox"
            checked={isOverridden(key)}
            onChange={(e) => toggle(key, e.target.checked)}
            className="size-3.5 accent-cobalt"
          />
          własna
        </label>
      </div>
      {isOverridden(key) ? (
        input
      ) : (
        <p className="text-[12px] text-ink-soft">
          odziedziczone: {inheritedText}
        </p>
      )}
    </div>
  );

  return (
    <div className="mt-3">
      <div className="flex gap-1 text-[11px]">
        {(['project', 'org'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => switchScope(s)}
            className={`rounded-md border px-2 py-1 ${
              scope === s
                ? 'border-cobalt bg-cobalt-wash text-cobalt'
                : 'border-hairline text-ink-soft hover:bg-paper'
            }`}
          >
            {s === 'project' ? 'Projekt' : 'Organizacja'}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-ink-soft">
        {scope === 'project'
          ? 'Wartości projektu nadpisują reguły organizacji.'
          : 'Reguły organizacji obowiązują wszystkie projekty bez własnych.'}
        {current && ` Bieżąca wersja: ${current.version}.`}
      </p>

      {NUM_FIELDS.map((f) =>
        field(
          `${f.label} (${f.unit})`,
          f.key,
          <input
            type="number"
            min={1}
            max={1000}
            step={1}
            aria-label={`${f.label} (${f.unit})`}
            value={over[f.key] === undefined ? '' : String(over[f.key])}
            onChange={(e) => setNum(f.key, e.target.value)}
            className="h-10 w-24 rounded-md border border-hairline bg-paper px-2 text-sm"
          />,
          String(eff(f.key)),
        ),
      )}
      {field(
        'Taśma ostrzegawcza na 100 m (min–max)',
        'tape',
        <span className="flex items-center gap-1 text-sm">
          <input
            type="number" min={1} max={1000} step={1}
            aria-label="Taśma ostrzegawcza — minimum"
            value={over.tapeMin === undefined ? '' : String(over.tapeMin)}
            onChange={(e) => setNum('tapeMin', e.target.value)}
            className="h-10 w-20 rounded-md border border-hairline bg-paper px-2 text-sm"
          />
          –
          <input
            type="number" min={1} max={1000} step={1}
            aria-label="Taśma ostrzegawcza — maksimum"
            value={over.tapeMax === undefined ? '' : String(over.tapeMax)}
            onChange={(e) => setNum('tapeMax', e.target.value)}
            className="h-10 w-20 rounded-md border border-hairline bg-paper px-2 text-sm"
          />
        </span>,
        `${eff('tapeMin')}–${eff('tapeMax')}`,
      )}
      {BOOL_FIELDS.map((f) =>
        field(
          f.label,
          f.key,
          <select
            aria-label={f.label}
            value={over[f.key] === undefined ? '' : String(over[f.key])}
            onChange={(e) => setBool(f.key, e.target.value === 'true')}
            className="h-10 w-40 rounded-md border border-hairline bg-paper px-2 text-sm"
          >
            <option value="true">{f.on}</option>
            <option value="false">{f.off}</option>
          </select>,
          eff(f.key) ? f.on : f.off,
        ),
      )}

      {invalid && (
        <p role="alert" className="mt-2 text-sm text-danger">
          Sprawdź wartości: liczby całkowite 1–1000, zakres taśmy jako para
          min–max, min nie większe od max.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="mt-2 text-sm text-ok">
          {note}
        </p>
      )}
      <button
        type="button"
        onClick={save}
        disabled={saving || invalid || unchanged}
        className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-cobalt text-sm font-medium text-cobalt transition-colors hover:bg-cobalt-wash disabled:opacity-50"
      >
        {saving && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
        Zapisz reguły
      </button>

      {config.history.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[11px] text-ink-soft">
            Historia wersji ({config.history.length})
          </summary>
          <ul className="mt-1 grid gap-1 text-[11px] leading-4 text-ink-soft">
            {config.history.map((h, i) => (
              <li key={i}>
                v{h.version} · {h.scope === 'org' ? 'organizacja' : 'projekt'} ·{' '}
                {new Date(h.createdAt).toLocaleString('pl-PL')} · {short(h.overrides)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function RuleEditor({ projectId }: { projectId: string }) {
  const [config, setConfig] = useState<RuleConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await getRuleConfig(projectId);
      if (isErr(r)) setError(r.error);
      else setConfig(r);
    } catch {
      setError('Nie udało się wczytać reguł.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  return (
    <details
      className="mt-2"
      onToggle={(e) => {
        if ((e.target as HTMLDetailsElement).open && !config && !loading) {
          void load();
        }
      }}
    >
      <summary className="cursor-pointer text-[12px] text-ink-soft">
        Wytyczne i reguły
      </summary>
      {loading && (
        <p className="mt-2 flex items-center gap-2 text-sm text-ink-soft">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Wczytywanie…
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      {config && <RuleBody config={config} reload={load} />}
    </details>
  );
}
