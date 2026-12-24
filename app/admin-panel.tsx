'use client';

import {
  CloudDownload,
  LoaderCircle,
  RefreshCcw,
  ScanEye,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VisionModel } from '@/lib/openrouter';
import { layers, type Layer } from '@/lib/deepup-layers';
import { RuleEditor } from './rule-editor';
import {
  discoverProjects,
  linkProject,
  linkQfield,
  listQfieldProjects,
  syncLayer,
  syncPhotos,
  syncPlan,
  type Discovery,
} from './admin-actions';
import { getModels, getOrgVision, setVision } from './vision-actions';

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
    <fieldset disabled={disabled} className="mt-3 grid min-w-0 gap-2">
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

function ModelSection({ organizationId }: { organizationId: string }) {
  const [models, setModels] = useState<VisionModel[] | null>(null);
  const [setting, setSetting] = useState<{
    modelId: string;
    freeOnly: boolean;
  } | null>(null);
  const [freeOnly, setFreeOnly] = useState(true);
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([getOrgVision(organizationId), getModels()])
      .then(([v, m]) => {
        if (!alive) return;
        if (isErr(v)) setErr(v.error);
        else if (v.setting) {
          setSetting(v.setting);
          setFreeOnly(v.setting.freeOnly);
          setChoice(v.setting.modelId);
        }
        if (isErr(m)) setErr((e) => e ?? m.error);
        else setModels(m);
      })
      .catch(() => {
        if (alive) setErr('Nie udało się wczytać ustawień modelu.');
      });
    return () => {
      alive = false;
    };
  }, [organizationId]);

  const q = query.trim().toLowerCase();
  const chosen = models?.find((m) => m.id === choice) ?? null;
  const chosenEligible =
    chosen != null &&
    (!freeOnly || chosen.free) &&
    (!q || chosen.name.toLowerCase().includes(q) || chosen.id.toLowerCase() === q);
  const dirty =
    setting == null || choice !== setting.modelId || freeOnly !== setting.freeOnly;

  const save = useCallback(async () => {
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
    setSaving(true);
    setErr(null);
    setSaved(false);
    try {
      const r = await setVision(organizationId, chosen.id, protect);
      if (isErr(r)) setErr(r.error);
      else {
        setSetting({ modelId: chosen.id, freeOnly: protect });
        setFreeOnly(protect);
        setSaved(true);
      }
    } catch {
      setErr('Nie udało się zapisać modelu. Spróbuj ponownie.');
    } finally {
      setSaving(false);
    }
  }, [chosen, chosenEligible, freeOnly, organizationId]);

  return (
    <section className="mt-5 border-t border-hairline pt-4">
      <h3 className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-ink-soft">
        <ScanEye className="size-4" aria-hidden="true" />
        Model AI organizacji
      </h3>
      {err && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {err}
        </p>
      )}
      {saved && !dirty && (
        <p className="mt-2 text-sm text-ok">Model zapisany dla organizacji.</p>
      )}
      {!models && !err && (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-soft">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Wczytywanie katalogu…
        </p>
      )}
      {models && (
        <>
          <ModelPicker
            models={models}
            value={choice}
            onChange={setChoice}
            freeOnly={freeOnly}
            onFreeOnly={setFreeOnly}
            query={query}
            onQuery={setQuery}
            disabled={saving}
          />
          <button
            type="button"
            onClick={save}
            disabled={saving || !chosenEligible || !dirty}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-md border border-cobalt text-sm font-medium text-cobalt transition-colors hover:bg-cobalt-wash disabled:opacity-50"
          >
            {saving && (
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            )}
            Zapisz model dla organizacji
          </button>
        </>
      )}
    </section>
  );
}

function Body({ organizationId }: { organizationId?: string }) {
  const router = useRouter();
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [orgId, setOrgId] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [qfields, setQfields] = useState<{ id: string; name: string }[] | null>(
    null,
  );
  const [qfieldPick, setQfieldPick] = useState<Record<string, string>>({});
  const [loadingQf, setLoadingQf] = useState(false);
  const [planSyncing, setPlanSyncing] = useState<string | null>(null);
  const [geoSyncing, setGeoSyncing] = useState<string | null>(null);
  const [geoProgress, setGeoProgress] = useState<{
    projectId: string;
    done: number;
    total: number;
  } | null>(null);

  const discover = useCallback(async () => {
    setDiscovering(true);
    setError(null);
    setResult(null);
    try {
      const r = await discoverProjects();
      if (isErr(r)) setError(r.error);
      else {
        setDiscovery(r);
        if (r.orgs.length === 1) setOrgId(r.orgs[0].id);
        else if (r.orgs.length > 0 && !r.orgs.some((o) => o.id === orgId)) {
          setOrgId('');
        }
      }
    } catch {
      setError('Nie udało się pobrać projektów z API.');
    } finally {
      setDiscovering(false);
    }
  }, [orgId]);

  const link = useCallback(
    async (deepupId: string) => {
      if (!orgId) return;
      setLinking(deepupId);
      setError(null);
      setResult(null);
      try {
        const r = await linkProject(orgId, deepupId);
        if (isErr(r)) setError(r.error);
        else {
          setResult('Projekt podłączony. Możesz zsynchronizować zdjęcia.');
          await discover();
        }
      } catch {
        setError('Nie udało się podłączyć projektu.');
      } finally {
        setLinking(null);
      }
    },
    [orgId, discover],
  );

  const sync = useCallback(
    async (projectId: string) => {
      setSyncing(projectId);
      setError(null);
      setResult(null);
      try {
        const r = await syncPhotos(projectId);
        if (isErr(r)) setError(r.error);
        else {
          setResult(
            `Zsynchronizowano: ${r.areas} rejonów, ${r.photos} zdjęć. Odświeżam widok…`,
          );
          router.refresh();
        }
      } catch {
        setError('Synchronizacja nie powiodła się.');
      } finally {
        setSyncing(null);
      }
    },
    [router],
  );

  // Geometry layers run strictly sequentially — one server action per layer
  // keeps every request inside serverless time limits.
  const syncGeometry = useCallback(
    async (projectId: string) => {
      setGeoSyncing(projectId);
      setError(null);
      setResult(null);
      const layerKeys = Object.keys(layers) as Layer[];
      setGeoProgress({ projectId, done: 0, total: layerKeys.length });
      try {
        for (let i = 0; i < layerKeys.length; i++) {
          const layer = layerKeys[i];
          const r = await syncLayer(projectId, layer);
          if (isErr(r)) {
            setError(`Warstwa „${layers[layer]}”: ${r.error}`);
            return;
          }
          setGeoProgress({ projectId, done: i + 1, total: layerKeys.length });
        }
        await discover();
        setResult('Geometria zsynchronizowana.');
      } catch {
        setError('Synchronizacja geometrii nie powiodła się.');
      } finally {
        setGeoSyncing(null);
        setGeoProgress(null);
      }
    },
    [discover],
  );

  const loadQfields = useCallback(async () => {
    setLoadingQf(true);
    setError(null);
    try {
      const r = await listQfieldProjects();
      if (isErr(r)) setError(r.error);
      else if (!r.configured) {
        setError('Brak danych dostępowych QFieldCloud na serwerze.');
      } else setQfields(r.projects);
    } catch {
      setError('Nie udało się pobrać projektów z QFieldCloud.');
    } finally {
      setLoadingQf(false);
    }
  }, []);

  const bindQfield = useCallback(
    async (projectId: string) => {
      const qid = qfieldPick[projectId];
      if (!qid) return;
      setPlanSyncing(projectId);
      setError(null);
      try {
        const r = await linkQfield(projectId, qid);
        if (isErr(r)) setError(r.error);
        else {
          setResult('Plan QFieldCloud powiązany.');
          await discover();
        }
      } catch {
        setError('Nie udało się powiązać projektu QFieldCloud.');
      } finally {
        setPlanSyncing(null);
      }
    },
    [qfieldPick, discover],
  );

  const runPlanSync = useCallback(
    async (projectId: string) => {
      setPlanSyncing(projectId);
      setError(null);
      try {
        const r = await syncPlan(projectId);
        if (isErr(r)) setError(r.error);
        else {
          setResult(
            `Plan: ${r.plan} adresów, dopasowano ${r.matched} zdjęć. Odświeżam widok…`,
          );
          router.refresh();
        }
      } catch {
        setError('Synchronizacja planu nie powiodła się.');
      } finally {
        setPlanSyncing(null);
      }
    },
    [router],
  );

  return (
    <div>
      <p className="text-sm leading-6 text-ink-soft">
        Pobierz listę projektów widocznych dla klienta API DeepUp, podłącz je do
        organizacji i zsynchronizuj metadane zdjęć.
      </p>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}
      {result && (
        <p className="mt-3 rounded-md border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok">
          {result}
        </p>
      )}

      <button
        type="button"
        onClick={discover}
        disabled={discovering || syncing !== null || linking !== null || geoSyncing !== null}
        className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-cobalt text-sm font-medium text-white transition-colors hover:bg-cobalt-ink disabled:opacity-50"
      >
        {discovering ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <CloudDownload className="size-4" aria-hidden="true" />
        )}
        Pobierz projekty z API
      </button>

      {discovery && !discovery.configured && (
        <p className="mt-3 text-sm text-warn">
          Integracja DeepUp nie jest skonfigurowana na serwerze — ustaw zmienne
          DEEPUP_* w środowisku.
        </p>
      )}

      {discovery && discovery.orgs.length > 1 && (
        <label className="mt-4 grid gap-1.5 text-xs font-medium text-ink-soft">
          Organizacja docelowa
          <select
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
            className="h-11 w-full rounded-md border border-hairline bg-paper px-2 text-sm"
          >
            <option value="">— wybierz organizację —</option>
            {discovery.orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {discovery && discovery.configured && (
        <ul className="mt-4 grid gap-2">
          {discovery.projects.length === 0 && (
            <li className="text-sm text-ink-soft">
              Klient API nie widzi żadnych projektów.
            </li>
          )}
          {discovery.projects.map((p) => (
            <li
              key={p.deepupId}
              className="rounded-md border border-hairline bg-paper px-3 py-2.5"
            >
              <p className="text-sm font-medium text-ink">{p.name}</p>
              <p className="mt-0.5 text-[11px] text-ink-soft">
                {p.deepupId.slice(0, 8)}…
                {p.linkedName && ` · podłączony jako „${p.linkedName}”`}
              </p>
              {p.linkedProjectId ? (
                <>
                  <RuleEditor projectId={p.linkedProjectId} />
                  <button
                    type="button"
                    onClick={() => sync(p.linkedProjectId!)}
                    disabled={syncing !== null || linking !== null || planSyncing !== null || geoSyncing !== null}
                    className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-cobalt text-sm font-medium text-cobalt transition-colors hover:bg-cobalt-wash disabled:opacity-50"
                  >
                    {syncing === p.linkedProjectId ? (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCcw className="size-4" aria-hidden="true" />
                    )}
                    {syncing === p.linkedProjectId
                      ? 'Synchronizacja…'
                      : 'Synchronizuj zdjęcia'}
                  </button>

                  <button
                    type="button"
                    onClick={() => syncGeometry(p.linkedProjectId!)}
                    disabled={syncing !== null || linking !== null || planSyncing !== null || geoSyncing !== null}
                    className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-hairline text-sm font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
                  >
                    {geoSyncing === p.linkedProjectId && (
                      <LoaderCircle
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    {geoSyncing === p.linkedProjectId
                      ? 'Synchronizacja geometrii…'
                      : 'Synchronizuj geometrię'}
                  </button>
                  {geoProgress?.projectId === p.linkedProjectId && (
                    <p
                      role="status"
                      className="mt-1 text-center text-[11px] text-ink-soft"
                    >
                      Warstwy {geoProgress.done} / {geoProgress.total}
                    </p>
                  )}
                  {(p.layerStats?.length ?? 0) > 0 && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[11px] text-ink-soft">
                        Warstwy DeepUp · {p.layerStats!.length}/11
                      </summary>
                      <ul className="mt-1 grid gap-0.5 text-[11px] leading-4 text-ink-soft">
                        {p.layerStats!.map((s) => (
                          <li key={s.layer}>
                            {layers[s.layer as Layer] ?? s.layer}: {s.count}
                            {s.missing > 0 && ` · bez geometrii: ${s.missing}`}
                            {` · ${new Date(s.syncedAt).toLocaleString('pl-PL')}`}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {p.qfieldId ? (
                    <button
                      type="button"
                      onClick={() => runPlanSync(p.linkedProjectId!)}
                      disabled={syncing !== null || linking !== null || planSyncing !== null || geoSyncing !== null}
                      className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-hairline text-sm font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
                    >
                      {planSyncing === p.linkedProjectId && (
                        <LoaderCircle
                          className="size-4 animate-spin"
                          aria-hidden="true"
                        />
                      )}
                      {planSyncing === p.linkedProjectId
                        ? 'Synchronizacja planu…'
                        : 'Synchronizuj plan'}
                    </button>
                  ) : qfields ? (
                    <div className="mt-2 grid gap-1.5">
                      <select
                        value={qfieldPick[p.linkedProjectId] ?? ''}
                        onChange={(e) =>
                          setQfieldPick((s) => ({
                            ...s,
                            [p.linkedProjectId!]: e.target.value,
                          }))
                        }
                        className="h-10 w-full rounded-md border border-hairline bg-paper px-2 text-sm"
                      >
                        <option value="">— wybierz plan QFieldCloud —</option>
                        {qfields.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => bindQfield(p.linkedProjectId!)}
                        disabled={!qfieldPick[p.linkedProjectId] || planSyncing !== null || geoSyncing !== null}
                        className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-hairline text-sm font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
                      >
                        {planSyncing === p.linkedProjectId && (
                          <LoaderCircle
                            className="size-4 animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        Powiąż plan
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={loadQfields}
                      disabled={loadingQf}
                      className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-hairline text-sm font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
                    >
                      {loadingQf && (
                        <LoaderCircle
                          className="size-4 animate-spin"
                          aria-hidden="true"
                        />
                      )}
                      Pobierz projekty QFieldCloud
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => link(p.deepupId)}
                  disabled={
                    !orgId || syncing !== null || linking !== null
                  }
                  className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-md border border-hairline text-sm font-medium text-ink transition-colors hover:bg-surface disabled:opacity-50"
                >
                  {linking === p.deepupId && (
                    <LoaderCircle
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Podłącz projekt
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {organizationId && <ModelSection organizationId={organizationId} />}
    </div>
  );
}

export function AdminPanel({ organizationId }: { organizationId?: string }) {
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
        <CloudDownload className="size-4" aria-hidden="true" />
        Projekty
      </button>
      <dialog
        ref={dialogRef}
        aria-label="Projekty i synchronizacja"
        onClose={() => setOpen(false)}
        className="m-auto w-[min(92vw,480px)] max-h-[85dvh] overflow-y-auto rounded-md border border-hairline bg-surface p-4 text-ink backdrop:bg-ink/40"
      >
        <div className="flex items-center justify-between gap-2 border-b border-hairline pb-3">
          <h2 className="font-display text-base font-semibold">
            Projekty i synchronizacja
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
          {open && <Body organizationId={organizationId} />}
        </div>
      </dialog>
    </>
  );
}
