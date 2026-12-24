'use client';

import { LoaderCircle, ScanEye, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ANALYSIS_VERSION, observationWarnings, type Observations } from '@/lib/analysis';
import { photoPlan } from '@/lib/matching';
import type { Suggestion, VisionModel } from '@/lib/openrouter';
import type { Area, Photo } from '@/lib/inspection';
import { aiVerdictMeta } from './queue';
import {
  analyzeAreaBatch,
  analyzePhoto,
  getModels,
  getVision,
} from './vision-actions';

type Err = { error: string };
const isErr = (v: unknown): v is Err =>
  typeof v === 'object' && v !== null && 'error' in v;

function DemoModelPicker({ models, value, onChange, freeOnly, onFreeOnly, query, onQuery }: {
  models: VisionModel[];
  value: string;
  onChange: (id: string) => void;
  freeOnly: boolean;
  onFreeOnly: (v: boolean) => void;
  query: string;
  onQuery: (q: string) => void;
}) {
  const q = query.trim().toLowerCase();
  const eligible = models.filter(
    (m) =>
      (!freeOnly || m.free) &&
      (!q || m.name.toLowerCase().includes(q) || m.id.toLowerCase() === q),
  );
  return (
    <fieldset className="mt-4 grid min-w-0 gap-2">
      <legend className="text-xs font-medium uppercase tracking-wide text-ink-soft">
        Model OpenRouter
      </legend>
      <label className="flex min-h-11 items-center gap-2 rounded-md border border-hairline bg-paper px-3 text-sm">
        <input
          type="checkbox"
          checked={freeOnly}
          onChange={(e) => onFreeOnly(e.target.checked)}
          className="size-4 accent-cobalt"
        />
        Tylko bezpłatne
      </label>
      <input
        type="search"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="Szukaj nazwy lub dokładnego ID…"
        aria-label="Szukaj modelu"
        className="h-11 w-full rounded-md border border-hairline bg-paper px-3 text-sm focus-visible:border-cobalt"
      />
      {eligible.length === 0 ? (
        <p className="text-sm text-ink-soft">
          Brak modeli spełniających kryteria.
        </p>
      ) : (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label="Wybierz model"
          className="h-11 w-full min-w-0 rounded-md border border-hairline bg-paper px-2 text-sm focus-visible:border-cobalt"
        >
          <option value="">— wybierz model —</option>
          {eligible.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.id}
              {m.free ? '' : ' · płatny'}
            </option>
          ))}
        </select>
      )}
    </fieldset>
  );
}

function DemoBody() {
  const [models, setModels] = useState<VisionModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [freeOnly, setFreeOnly] = useState(true);
  const [query, setQuery] = useState('');
  const [value, setValue] = useState('');

  useEffect(() => {
    let alive = true;
    getModels().then((r) => {
      if (!alive) return;
      if (isErr(r)) setError(r.error);
      else setModels(r);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div>
      <p className="text-sm leading-6 text-ink-soft">
        Podgląd administratora. Wybór próbny, bez wysyłania zdjęć.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      {!models && !error && (
        <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Wczytywanie katalogu…
        </p>
      )}
      {models && (
        <DemoModelPicker
          models={models}
          value={value}
          onChange={setValue}
          freeOnly={freeOnly}
          onFreeOnly={setFreeOnly}
          query={query}
          onQuery={setQuery}
        />
      )}
    </div>
  );
}

const CATEGORY_LABELS: Record<Observations['category'], string> = {
  package: 'Pakiet',
  marker: 'Marker',
  depth: 'Przykrycie',
  compaction: 'Zagęszczenie',
  tape: 'Taśma ostrzegawcza',
  connection: 'Przyłącze',
  evidence: 'Dowód',
  unknown: 'Nieustalona',
};
const ROUTE_LABELS: Record<Observations['route'], string> = {
  standard: 'standardowy',
  along: 'wzdłuż drogi',
  across: 'w poprzek drogi',
  unknown: 'nieustalony',
};
const REFERENCE_LABELS: Record<Observations['reference_point'], string> = {
  top: 'wierzch pakietu',
  bottom: 'dno wykopu',
  uncertain: 'niepewny',
};
const TERMINATION_LABELS: Record<Observations['termination'], string> = {
  house: 'pod domem',
  boundary: 'granica działki',
  unknown: 'nieustalone',
};
const triState = (v: boolean | null) =>
  v === null ? 'niepewne' : v ? 'tak' : 'nie';

function ObservationDetails({ o }: { o: Observations }) {
  const rows: [string, string][] = [
    ['Kategoria', CATEGORY_LABELS[o.category]],
    ...(o.measurement_cm != null
      ? [['Pomiar', `${o.measurement_cm} cm`] as [string, string]]
      : []),
    ...(o.category === 'depth'
      ? [
          ['Punkt odniesienia', REFERENCE_LABELS[o.reference_point]] as [string, string],
          ['Odcinek', ROUTE_LABELS[o.route]] as [string, string],
          ['Łata pomiarowa', triState(o.measuring_staff_visible)] as [string, string],
        ]
      : []),
    ...(o.bundle_codes.length > 0
      ? [['Kody pakietów', o.bundle_codes.join(', ')] as [string, string]]
      : []),
    ...(o.subduct != null ? [['Mikrorurka', o.subduct] as [string, string]] : []),
    ...(o.bedding_visible != null
      ? [['Podsypka', triState(o.bedding_visible)] as [string, string]]
      : []),
    ...(o.sand_cover_visible != null
      ? [['Nasyp piasku', triState(o.sand_cover_visible)] as [string, string]]
      : []),
    ...(o.marker_visible != null
      ? [['Marker', triState(o.marker_visible)] as [string, string]]
      : []),
    ...(o.tape_visible != null
      ? [['Taśma', triState(o.tape_visible)] as [string, string]]
      : []),
    ...(o.compaction_result != null
      ? [['Wynik zagęszczenia', o.compaction_result] as [string, string]]
      : []),
    ...(o.category === 'connection'
      ? [['Zakończenie', TERMINATION_LABELS[o.termination]] as [string, string]]
      : []),
    ...(o.damage != null ? [['Szkoda', o.damage] as [string, string]] : []),
  ];
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px] leading-5">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-soft">{k}</dt>
          <dd className="[overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SuggestionBlock({
  suggestion,
  planMatch,
  rules,
}: {
  suggestion: Suggestion;
  planMatch: { color: string | null; bundle: string | null } | undefined;
  rules?: Area['rules'];
}) {
  const legacy = suggestion.version !== ANALYSIS_VERSION;
  // Rule warnings only mean something for the current bytes — a stale result
  // is flagged as a whole instead.
  const warnings =
    suggestion.observations && !suggestion.stale
      ? observationWarnings(
          suggestion.observations,
          planMatch?.color,
          planMatch?.bundle,
          rules,
        )
      : [];
  const verdict = suggestion.verdict;
  // A clean green read requires current bytes AND no rule warnings.
  const displayVerdict =
    verdict === 'ok' && warnings.length > 0 ? 'warn' : verdict;
  return (
    <div className="mt-2 rounded-md border border-hairline bg-paper px-3 py-2">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">
        Sugestia AI · {suggestion.model}
      </p>
      {legacy ? (
        <p className="mt-1 rounded-md border border-warn/40 bg-warn/10 px-2 py-1 text-[11px] text-warn">
          Wynik ze starszej wersji analizy — nieaktualny do czasu ponownej
          analizy.
        </p>
      ) : suggestion.stale ? (
        <p className="mt-1 rounded-md border border-warn/40 bg-warn/10 px-2 py-1 text-[11px] text-warn">
          Nie można potwierdzić aktualności wyniku. Sprawdź zdjęcie.
        </p>
      ) : (
        displayVerdict && (
          <span
            className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${aiVerdictMeta[displayVerdict].chip} ${aiVerdictMeta[displayVerdict].className}`}
          >
            {aiVerdictMeta[displayVerdict].label}
          </span>
        )
      )}
      <p className="mt-1 text-sm leading-6 [overflow-wrap:anywhere]">
        {suggestion.text}
      </p>
      {warnings.length > 0 && (
        <ul className="mt-1 grid gap-0.5 text-[12px] leading-5 text-warn">
          {warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}
      {suggestion.observations && (
        <ObservationDetails o={suggestion.observations} />
      )}
      <p className="mt-1 text-[11px] text-ink-soft">
        Wersja {suggestion.version ?? 'przedwersyjna'} ·{' '}
        {new Date(suggestion.analyzedAt).toLocaleString('pl-PL')}
      </p>
      <p className="mt-1 text-[11px] text-ink-soft">
        Sugestia nie zmienia ręcznej decyzji inspektora.
      </p>
    </div>
  );
}

function RealBody({
  area,
  photo,
  onResults,
}: {
  area: Area;
  photo: Photo;
  onResults: () => void;
}) {
  const organizationId = area.organizationId ?? '';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [setting, setSetting] = useState<{
    modelId: string;
    freeOnly: boolean;
  } | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [configured, setConfigured] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batch, setBatch] = useState<{
    done: number;
    failed: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    getVision(organizationId, photo.id)
      .then((v) => {
        if (!alive) return;
        if (isErr(v)) setError(v.error);
        else {
          setSetting(v.setting);
          setSuggestion(v.suggestion);
          setConfigured(v.configured);
        }
      })
      .catch(() => {
        if (alive) setError('Nie udało się wczytać panelu AI.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [organizationId, photo.id]);

  const analyze = useCallback(async () => {
    if (!setting) return;
    setAnalyzing(true);
    setError(null);
    try {
      const r = await analyzePhoto(photo.id, setting.modelId, setting.freeOnly);
      if (isErr(r)) setError(r.error);
      else {
        setSuggestion(r);
        onResults();
      }
    } catch {
      setError('Analiza AI nie powiodła się. Spróbuj ponownie.');
    } finally {
      setAnalyzing(false);
    }
  }, [setting, photo.id, onResults]);

  const analyzeArea = useCallback(
    async (reanalyze: boolean) => {
      if (!setting || batchRunning) return;
      setBatchRunning(true);
      setError(null);
      let done = 0;
      let failed = 0;
      const total = area.photos.length;
      setBatch({ done, failed, total });
      try {
        // Finite pass over the area's own photos — never re-queues the first
        // ids forever, even when every analysis in a slice fails.
        for (let i = 0; i < area.photos.length; i += 4) {
          const ids = area.photos.slice(i, i + 4).map((p) => p.id);
          let r: Awaited<ReturnType<typeof analyzeAreaBatch>>;
          try {
            r = await analyzeAreaBatch(area.id, ids, reanalyze, setting.modelId, setting.freeOnly);
          } catch {
            setError('Analiza rejonu przerwana. Spróbuj ponownie.');
            break;
          }
          if (isErr(r)) {
            setError(r.error);
            break;
          }
          done += r.processed + r.existing;
          failed += r.failed;
          setBatch({ done, failed, total });
          // Everything in this slice was attempted and failed — no point
          // hammering the remaining ones.
          if (r.processed === 0 && r.existing === 0 && r.failed > 0) break;
        }
      } finally {
        setBatchRunning(false);
        onResults();
        // The batch may have (re)analyzed the photo this panel is showing —
        // re-read its persisted state instead of keeping a stale copy.
        try {
          const v = await getVision(organizationId, photo.id);
          if (!isErr(v)) {
            setSuggestion(v.suggestion);
            setSetting(v.setting);
            setConfigured(v.configured);
          }
        } catch {
          // Refresh failure leaves the previous state visible.
        }
      }
    },
    [setting, batchRunning, area.id, area.photos, onResults, organizationId, photo.id],
  );

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-ink-soft">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        Wczytywanie…
      </p>
    );
  }

  return (
    <div>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}

      {setting ? (
        <p className="mt-3 text-sm text-ink-soft">
          Model organizacji:{' '}
          <span className="font-medium text-ink">{setting.modelId}</span>
          {setting.freeOnly && ' · tylko bezpłatne'}
        </p>
      ) : (
        <p className="mt-3 text-sm text-ink-soft">
          Administrator organizacji nie wybrał jeszcze modelu AI.
          {area.isAdmin && ' Ustawisz go w panelu „Projekty” → Model AI.'}
        </p>
      )}
      {area.isAdmin && setting && (
        <p className="mt-1 text-[11px] text-ink-soft">
          Zmiana modelu: panel „Projekty” → Model AI organizacji.
        </p>
      )}

      <div className="mt-4">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">
          Analiza całego rejonu
        </p>
        {batch && (
          <p className="mt-2 text-sm text-ink-soft" role="status">
            Przeanalizowano {batch.done} / {batch.total}
            {batch.failed > 0 && ` · błędów: ${batch.failed}`}
          </p>
        )}
        <button
          type="button"
          onClick={() => analyzeArea(false)}
          disabled={batchRunning || analyzing || !configured || !setting}
          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-cobalt text-sm font-medium text-white transition-colors hover:bg-cobalt-ink disabled:cursor-not-allowed disabled:opacity-50"
        >
          {batchRunning ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <ScanEye className="size-4" aria-hidden="true" />
          )}
          {batchRunning
            ? 'Analizuję rejon…'
            : `Analizuj rejon (${area.photos.length})`}
        </button>
        {!batchRunning && (suggestion || (batch && batch.done > 0)) && (
          <button
            type="button"
            onClick={() => analyzeArea(true)}
            disabled={analyzing}
            className="mt-2 w-full text-center text-[11px] text-ink-soft underline underline-offset-2 hover:text-ink"
          >
            Przeanalizuj wszystkie ponownie
          </button>
        )}
        <p className="mt-2 text-center text-[11px] leading-4 text-ink-soft">
          AI oznaczy każde zdjęcie werdyktem — pozycje wymagające uwagi
          znajdziesz filtrem „AI: do uwagi” w kolejce. Nie zamykaj okna podczas
          analizy.
        </p>
      </div>

      <div className="mt-5 border-t border-hairline pt-4">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">
          Bieżące zdjęcie
        </p>

        {suggestion && (
          <SuggestionBlock
            suggestion={suggestion}
            planMatch={photoPlan(area.plan ?? [], photo.address)}
            rules={area.rules}
          />
        )}

        <button
          type="button"
          onClick={analyze}
          disabled={analyzing || batchRunning || !configured || !setting}
          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-md border border-cobalt text-sm font-medium text-cobalt transition-colors hover:bg-cobalt-wash disabled:cursor-not-allowed disabled:opacity-50"
        >
          {analyzing ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <ScanEye className="size-4" aria-hidden="true" />
          )}
          {suggestion ? 'Przeanalizuj zdjęcie ponownie' : 'Sprawdź zdjęcie'}
        </button>
        {!configured && (
          <p className="mt-2 text-center text-[11px] text-ink-soft">
            Analiza AI nie jest skonfigurowana na serwerze.
          </p>
        )}
        {configured && !setting && (
          <p className="mt-2 text-center text-[11px] text-ink-soft">
            Najpierw administrator musi zapisać model organizacji.
          </p>
        )}
      </div>
    </div>
  );
}

export function VisionPanel({
  area,
  photo,
  demo,
  onResults,
}: {
  area: Area;
  photo: Photo;
  demo: boolean;
  onResults: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => {
    dialogRef.current?.close();
    setOpen(false);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          dialogRef.current?.showModal();
          setOpen(true);
        }}
        className="flex h-11 items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-sm hover:bg-paper"
      >
        <ScanEye className="size-4" aria-hidden="true" />
        {demo ? 'Model AI' : 'Analiza AI'}
      </button>
      <dialog
        ref={dialogRef}
        aria-label={demo ? 'Model AI' : 'Analiza AI'}
        onClose={() => setOpen(false)}
        className="m-auto w-[min(92vw,480px)] max-h-[85dvh] overflow-y-auto rounded-md border border-hairline bg-surface p-4 text-ink backdrop:bg-ink/40"
      >
        <div className="flex items-center justify-between gap-2 border-b border-hairline pb-3">
          <h2 className="font-display text-base font-semibold">
            {demo ? 'Model AI' : 'Analiza AI'}
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label="Zamknij panel"
            className="grid size-10 place-items-center rounded-md border border-hairline hover:bg-paper"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="pt-3">
          {open && (demo ? (
            <DemoBody />
          ) : (
            <RealBody area={area} photo={photo} onResults={onResults} />
          ))}
        </div>
      </dialog>
    </>
  );
}
