'use client';

import { LoaderCircle, ScanEye, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Suggestion, VisionModel } from '@/lib/openrouter';
import type { Area, Photo } from '@/lib/inspection';
import {
  analyzePhoto,
  getModels,
  getVision,
  setVision,
} from './vision-actions';

type Err = { error: string };
const isErr = (v: unknown): v is Err =>
  typeof v === 'object' && v !== null && 'error' in v;

function ModelPicker({
  models,
  value,
  onChange,
  freeOnly,
  onFreeOnly,
  query,
  onQuery,
  disabled,
}: {
  models: VisionModel[];
  value: string;
  onChange: (id: string) => void;
  freeOnly: boolean;
  onFreeOnly: (v: boolean) => void;
  query: string;
  onQuery: (q: string) => void;
  disabled: boolean;
}) {
  const q = query.trim().toLowerCase();
  const eligible = models.filter(
    (m) =>
      (!freeOnly || m.free) &&
      (!q || m.name.toLowerCase().includes(q) || m.id.toLowerCase() === q),
  );
  return (
    <fieldset disabled={disabled} className="mt-4 grid min-w-0 gap-2">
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
        <ModelPicker
          models={models}
          value={value}
          onChange={setValue}
          freeOnly={freeOnly}
          onFreeOnly={setFreeOnly}
          query={query}
          onQuery={setQuery}
          disabled={false}
        />
      )}
    </div>
  );
}

function RealBody({
  area,
  photo,
}: {
  area: Area;
  photo: Photo;
}) {
  const organizationId = area.organizationId ?? '';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<VisionModel[] | null>(null);
  const [setting, setSetting] = useState<{
    modelId: string;
    freeOnly: boolean;
  } | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [configured, setConfigured] = useState(false);

  const [freeOnly, setFreeOnly] = useState(true);
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([getVision(organizationId, photo.id), getModels()])
      .then(([v, m]) => {
        if (!alive) return;
        if (isErr(v)) setError(v.error);
        else {
          setSetting(v.setting);
          setSuggestion(v.suggestion);
          setConfigured(v.configured);
          if (v.setting) {
            setFreeOnly(v.setting.freeOnly);
            setChoice(v.setting.modelId);
          }
        }
        if (isErr(m)) {
          setError((e) => e ?? m.error);
        } else setModels(m);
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

  const q = query.trim().toLowerCase();
  const chosen = models?.find((m) => m.id === choice) ?? null;
  // A hidden (filtered-out) selection must not count as a valid choice.
  const chosenEligible =
    chosen != null &&
    (!freeOnly || chosen.free) &&
    (!q || chosen.name.toLowerCase().includes(q) || chosen.id.toLowerCase() === q);
  // Unsaved changes to model or free-only flag block analysis.
  const unsaved =
    setting != null &&
    (choice !== setting.modelId || freeOnly !== setting.freeOnly);

  const saveSettings = useCallback(async () => {
    if (!chosen || !chosenEligible) return;
    if (
      !chosen.free &&
      !window.confirm(
        `Wybrany model „${chosen.id}” jest płatny — analiza każdego zdjęcia obciąży konto OpenRouter organizacji. Zapisać wybór?`,
      )
    ) {
      return;
    }
    const protect = freeOnly || chosen.free;
    setSavingSettings(true);
    setError(null);
    try {
      const r = await setVision(organizationId, chosen.id, protect);
      if (isErr(r)) setError(r.error);
      else {
        setSetting({ modelId: chosen.id, freeOnly: protect });
        setFreeOnly(protect);
      }
    } catch {
      setError('Nie udało się zapisać modelu. Spróbuj ponownie.');
    } finally {
      setSavingSettings(false);
    }
  }, [chosen, chosenEligible, freeOnly, organizationId]);

  const analyze = useCallback(async () => {
    if (!setting || unsaved) return;
    const model = models?.find((m) => m.id === setting.modelId);
    const paid = model ? !model.free : true;
    const msg =
      `Zdjęcie zostanie wysłane jako pomniejszona kopia do OpenRouter i wybranego modelu zewnętrznego „${setting.modelId}” (serwery mogą być poza UE). ` +
      (paid
        ? 'Analiza może generować koszty na koncie organizacji. '
        : 'Darmowy model może wykorzystać zdjęcie do treningu. ') +
      'Dotychczasowa sugestia zostanie nadpisana. Kontynuować?';
    if (!window.confirm(msg)) return;
    setAnalyzing(true);
    setError(null);
    try {
      const r = await analyzePhoto(photo.id, setting.modelId, setting.freeOnly);
      if (isErr(r)) setError(r.error);
      else setSuggestion(r);
    } catch {
      setError('Analiza AI nie powiodła się. Spróbuj ponownie.');
    } finally {
      setAnalyzing(false);
    }
  }, [setting, unsaved, models, photo.id]);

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

      {setting && (
        <p className="mt-3 text-sm text-ink-soft">
          Wybrany model organizacji:{' '}
          <span className="font-medium text-ink">{setting.modelId}</span>
          {setting.freeOnly && ' · tylko bezpłatne'}
        </p>
      )}
      {!setting && !area.isAdmin && (
        <p className="mt-3 text-sm text-ink-soft">
          Administrator organizacji nie wybrał jeszcze modelu AI.
        </p>
      )}

      {area.isAdmin && models && (
        <>
          <ModelPicker
            models={models}
            value={choice}
            onChange={setChoice}
            freeOnly={freeOnly}
            onFreeOnly={setFreeOnly}
            query={query}
            onQuery={setQuery}
            disabled={savingSettings || analyzing}
          />
          <button
            type="button"
            onClick={saveSettings}
            disabled={savingSettings || analyzing || !chosenEligible}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-md border border-cobalt text-sm font-medium text-cobalt transition-colors hover:bg-cobalt-wash disabled:opacity-50"
          >
            {savingSettings && (
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            )}
            Zapisz model dla organizacji
          </button>
        </>
      )}
      {area.isAdmin && !models && !error && (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-soft">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Wczytywanie katalogu…
        </p>
      )}

      {suggestion && (
        <div className="mt-4 rounded-md border border-hairline bg-paper px-3 py-2">
          <p className="text-xs font-medium uppercase tracking-wide text-ink-soft">
            Sugestia AI · {suggestion.model}
          </p>
          <p className="mt-1 text-sm leading-6 [overflow-wrap:anywhere]">
            {suggestion.text}
          </p>
          <p className="mt-1 text-[11px] text-ink-soft">
            Sugestia nie zmienia ręcznej decyzji inspektora.
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={analyze}
        disabled={
          analyzing || savingSettings || !configured || !setting || unsaved
        }
        className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-cobalt text-sm font-medium text-white transition-colors hover:bg-cobalt-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        {analyzing ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <ScanEye className="size-4" aria-hidden="true" />
        )}
        Sprawdź zdjęcie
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
      {unsaved && (
        <p className="mt-2 text-center text-[11px] text-warn">
          Masz niezapisane zmiany modelu — najpierw zapisz model organizacji.
        </p>
      )}
    </div>
  );
}

export function VisionPanel({
  area,
  photo,
  demo,
}: {
  area: Area;
  photo: Photo;
  demo: boolean;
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
          {open && (demo ? <DemoBody /> : <RealBody area={area} photo={photo} />)}
        </div>
      </dialog>
    </>
  );
}
