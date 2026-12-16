'use client';

import { CloudDownload, LoaderCircle, RefreshCcw, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import {
  discoverProjects,
  linkProject,
  linkQfield,
  listQfieldProjects,
  syncPhotos,
  syncPlan,
  type Discovery,
} from './admin-actions';

type Err = { error: string };
const isErr = (v: unknown): v is Err =>
  typeof v === 'object' && v !== null && 'error' in v;

function Body() {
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
        disabled={discovering || syncing !== null || linking !== null}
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
                  <button
                    type="button"
                    onClick={() => sync(p.linkedProjectId!)}
                    disabled={syncing !== null || linking !== null || planSyncing !== null}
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

                  {p.qfieldId ? (
                    <button
                      type="button"
                      onClick={() => runPlanSync(p.linkedProjectId!)}
                      disabled={syncing !== null || linking !== null || planSyncing !== null}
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
                        disabled={!qfieldPick[p.linkedProjectId] || planSyncing !== null}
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
    </div>
  );
}

export function AdminPanel() {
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
        <div className="pt-3">{open && <Body />}</div>
      </dialog>
    </>
  );
}
