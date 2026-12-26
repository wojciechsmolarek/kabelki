'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { searchAreas } from '@/lib/area-navigation';
import { addFlag, totals, type Flags, type Progress } from '@/lib/dashboard';
import { loadStoredDecisions } from '@/lib/demo-decisions';
import type { ProjectMap } from '@/lib/documentation-map';
import { statusLabels, type Area } from '@/lib/inspection';
import { signOut } from './actions';
import { AdminPanel } from './admin-panel';
import { getAreaProgress } from './area-actions';
import { Completeness } from './completeness';
import { getFlags } from './dashboard-actions';
import styles from './dashboard.module.css';
import { Help } from './help';
import { Logo } from './logo';
import { MapWorkspace } from './map-button';
import { getProjectMap } from './map-actions';

type Load<T> =
  | { kind: 'loading' }
  | { kind: 'error'; message?: string }
  | { kind: 'data'; value: T };

const GENERIC = 'Operacja nie powiodła się.';
const errMsg = (v: unknown) =>
  typeof v === 'object' && v !== null && 'error' in v
    ? String((v as { error: string }).error)
    : undefined;
const toError = (msg?: string) => ({
  kind: 'error' as const,
  message: msg && !msg.startsWith(GENERIC) ? msg : undefined,
});

const flagCount = (f?: Flags) => (f ? f.fix + f.missing + f.clarify : 0);

export function Dashboard({
  areas,
  demo,
  projectId,
}: {
  areas: Area[];
  demo: boolean;
  projectId?: string;
}) {
  const project = areas.find((a) => a.projectId === projectId) ?? areas[0];
  const scoped = useMemo(
    () => areas.filter((a) => a.projectId === project.projectId),
    [areas, project],
  );
  const projectIds = useMemo(
    () => [...new Set(areas.map((a) => a.projectId ?? ''))],
    [areas],
  );
  const showTools = project.canReview && (!!project.projectId || demo);

  const [progress, setProgress] = useState<Load<Progress>>({ kind: 'loading' });
  const [flags, setFlags] = useState<Load<Record<string, Flags>>>({ kind: 'loading' });
  const [map, setMap] = useState<Load<ProjectMap>>({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [onlyFlags, setOnlyFlags] = useState(false);

  // ---------- independent loaders with stale-response guards ----------
  const progressSeq = useRef(0);
  const loadProgress = useCallback(() => {
    const s = ++progressSeq.current;
    void (async () => {
      setProgress({ kind: 'loading' });
      try {
        if (demo) {
          const stored = loadStoredDecisions();
          const p: Progress = {};
          for (const a of scoped) {
            p[a.id] = {
              total: a.photos.length,
              reviewed: a.photos.filter(
                (ph) => (stored[ph.id] ?? ph.review) != null,
              ).length,
            };
          }
          if (s === progressSeq.current) setProgress({ kind: 'data', value: p });
        } else {
          const v = await getAreaProgress();
          if (s !== progressSeq.current) return;
          setProgress(
            'error' in v ? toError(errMsg(v)) : { kind: 'data', value: v },
          );
        }
      } catch {
        if (s === progressSeq.current) setProgress({ kind: 'error' });
      }
    })();
  }, [demo, scoped]);

  const flagsSeq = useRef(0);
  const loadFlags = useCallback(() => {
    const s = ++flagsSeq.current;
    void (async () => {
      setFlags({ kind: 'loading' });
      try {
        if (demo) {
          const stored = loadStoredDecisions();
          const f: Record<string, Flags> = {};
          for (const a of scoped) {
            for (const ph of a.photos) {
              const review = stored[ph.id] ?? ph.review;
              if (review && review.status !== 'ok') {
                addFlag(f, a.id, ph.id, review.status);
              }
            }
          }
          if (s === flagsSeq.current) setFlags({ kind: 'data', value: f });
        } else if (project.projectId) {
          const v = await getFlags(project.projectId);
          if (s !== flagsSeq.current) return;
          setFlags(
            'error' in v ? toError(errMsg(v)) : { kind: 'data', value: v.flags },
          );
        } else {
          if (s === flagsSeq.current) setFlags({ kind: 'error' });
        }
      } catch {
        if (s === flagsSeq.current) setFlags({ kind: 'error' });
      }
    })();
  }, [demo, scoped, project.projectId]);

  const mapSeq = useRef(0);
  const loadMap = useCallback(() => {
    const s = ++mapSeq.current;
    if (!showTools) return;
    void (async () => {
      setMap({ kind: 'loading' });
      try {
        const v = demo
          ? (await import('@/lib/demo-map')).demoMap
          : await getProjectMap(project.projectId ?? '');
        if (s !== mapSeq.current) return;
        setMap(
          'error' in v ? toError(errMsg(v)) : { kind: 'data', value: v },
        );
      } catch {
        if (s === mapSeq.current) setMap({ kind: 'error' });
      }
    })();
  }, [demo, showTools, project.projectId]);

  useEffect(() => {
    const p = progressSeq;
    const f = flagsSeq;
    const m = mapSeq;
    loadProgress();
    loadFlags();
    loadMap();
    // Invalidate any in-flight results from the previous project.
    return () => {
      p.current++;
      f.current++;
      m.current++;
    };
  }, [loadProgress, loadFlags, loadMap]);

  // ---------- derived ----------
  const flagMap = useMemo(
    () => (flags.kind === 'data' ? flags.value : {}),
    [flags],
  );
  const rows = useMemo(() => {
    let r = searchAreas(scoped, query);
    if (onlyFlags && flags.kind === 'data') {
      r = r.filter((a) => flagCount(flagMap[a.id]) > 0);
    }
    return [...r].sort(
      (a, b) =>
        (flagMap[b.id]?.fix ?? 0) - (flagMap[a.id]?.fix ?? 0) ||
        flagCount(flagMap[b.id]) - flagCount(flagMap[a.id]),
    );
  }, [scoped, query, onlyFlags, flags.kind, flagMap]);
  const t = progress.kind === 'data' ? totals(scoped, progress.value) : null;
  const mapData = map.kind === 'data' ? map.value : null;

  return (
    <div className={styles.wrap}>
      <header className={styles.head}>
        <div className={styles.headInner}>
          <Logo />
          {projectIds.length > 1 && (
            <select
              aria-label="Projekt"
              value={project.projectId ?? ''}
              onChange={(e) => {
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload avoids stale Router cache
                window.location.href = `/?projekt=${e.target.value}`;
              }}
              className={styles.projectSelect}
            >
              {projectIds.map((id) => (
                <option key={id || 'none'} value={id}>
                  {areas.find((a) => (a.projectId ?? '') === id)?.project ?? id}
                </option>
              ))}
            </select>
          )}
          <div className={styles.headRight}>
            {demo && <span className={styles.demoBadge}>Dane demonstracyjne</span>}
            <Help rules={project.rules} project={project.project} />
            {!demo && project.isAdmin && (
              <AdminPanel organizationId={project.organizationId} />
            )}
            {!demo && (
              <form action={signOut}>
                <button type="submit" className={styles.logout}>
                  Wyloguj się
                </button>
              </form>
            )}
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <h1 className={styles.title}>{project.project}</h1>

        <div className={styles.strip}>
          {progress.kind === 'loading' && (
            <span className={styles.state} role="status">
              Wczytywanie postępu…
            </span>
          )}
          {progress.kind === 'error' && (
            <span className={`${styles.state} ${styles.error}`} role="alert">
              {progress.message ?? 'Nie udało się wczytać postępu.'}{' '}
              <button type="button" onClick={loadProgress} className={styles.retry}>
                Spróbuj ponownie
              </button>
            </span>
          )}
          {progress.kind === 'data' && t === null && (
            <span className={`${styles.state} ${styles.error}`}>
              Niekompletne dane postępu — lista rejonów działa normalnie.
            </span>
          )}
          {t && t.total === 0 && (
            <span className={styles.state}>Brak zdjęć w projekcie.</span>
          )}
          {t && t.total > 0 && (
            <>
              <progress
                aria-label="Zdjęcia z decyzją kontrolera"
                value={t.reviewed}
                max={t.total}
              />
              <span className={styles.nums}>
                {t.reviewed} / {t.total}
              </span>
              <span className={styles.rest}>
                zdjęć z decyzją kontrolera · pozostało {t.remaining}
              </span>
            </>
          )}
        </div>

        <div className={styles.cols}>
          <section className={styles.card} aria-label="Rejony">
            <h2 className={styles.cardTitle}>Rejony ({scoped.length})</h2>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ulica, miejscowość lub projekt"
              aria-label="Szukaj rejonu"
              className={styles.search}
            />
            <label className={styles.onlyFlags}>
              <input
                type="checkbox"
                checked={onlyFlags}
                disabled={flags.kind !== 'data'}
                onChange={(e) => setOnlyFlags(e.target.checked)}
              />
              Tylko z uwagami{' '}
              {flags.kind === 'data'
                ? `(${scoped.filter((a) => flagMap[a.id]).length})`
                : flags.kind === 'loading'
                  ? '· wczytywanie…'
                  : ''}
            </label>
            {flags.kind === 'error' && (
              <p className={`${styles.state} ${styles.error}`} role="alert">
                {flags.message ?? 'Nie udało się wczytać uwag.'}{' '}
                <button type="button" onClick={loadFlags} className={styles.retry}>
                  Spróbuj ponownie
                </button>
              </p>
            )}
            <ul className={styles.list}>
              {rows.map((a) => {
                const f = flagMap[a.id];
                const p = progress.kind === 'data' ? progress.value[a.id] : undefined;
                return (
                  <li key={a.id}>
                    <a href={`/?rejon=${a.id}`} className={styles.row}>
                      <span className={styles.rowTop}>
                        <span className={styles.rowName}>{a.name}</span>
                        <span className={styles.rowCount}>
                          {p ? `${p.reviewed}/${p.total}` : '—'}
                        </span>
                      </span>
                      {f && flagCount(f) > 0 && (
                        <span className={styles.flags}>
                          {f.fix > 0 && (
                            <span className={`${styles.flag} ${styles.fix}`}>
                              {f.fix} × {statusLabels.fix}
                            </span>
                          )}
                          {f.missing > 0 && (
                            <span className={`${styles.flag} ${styles.missing}`}>
                              {f.missing} × {statusLabels.missing}
                            </span>
                          )}
                          {f.clarify > 0 && (
                            <span className={`${styles.flag} ${styles.clarify}`}>
                              {f.clarify} × {statusLabels.clarify}
                            </span>
                          )}
                        </span>
                      )}
                    </a>
                    {f && flagCount(f) > 0 && (
                      <a
                        href={`/?rejon=${a.id}&zdjecie=${f.first}`}
                        aria-label={`Pierwsza uwaga: ${a.name}`}
                        className={styles.flagLink}
                      >
                        Pierwsza uwaga →
                      </a>
                    )}
                  </li>
                );
              })}
              {rows.length === 0 && (
                <li className={styles.state}>
                  {query
                    ? `Brak wyników dla „${query}”.`
                    : 'Brak rejonów z uwagami.'}
                </li>
              )}
            </ul>
          </section>

          <section className={styles.card} aria-label="Mapa dokumentacji">
            <h2 className={styles.cardTitle}>Mapa dokumentacji</h2>
            {!showTools && (
              <p className={styles.state}>Brak dostępu do mapy projektu.</p>
            )}
            {showTools && map.kind === 'loading' && (
              <p className={styles.state} role="status">
                Wczytywanie mapy…
              </p>
            )}
            {showTools && map.kind === 'error' && (
              <p className={`${styles.state} ${styles.error}`} role="alert">
                {map.message ?? 'Nie udało się wczytać mapy.'}{' '}
                <button type="button" onClick={loadMap} className={styles.retry}>
                  Spróbuj ponownie
                </button>
              </p>
            )}
            {showTools && mapData && (
              <div className={styles.mapCard}>
                <div className={styles.mapBox}>
                  <MapWorkspace data={mapData} />
                </div>
                <p className={styles.summary}>
                  {mapData.issues.length} wskazań na mapie
                  {mapData.unlocated > 0 &&
                    ` · ${mapData.unlocated} bez lokalizacji`}{' '}
                  · synchronizacja{' '}
                  {new Date(mapData.syncedAt).toLocaleString('pl-PL')}.
                  Wskazania nie potwierdzają wad wykonania.
                </p>
              </div>
            )}
            {!demo && project.canReview && project.projectId && (
              <Completeness
                projectId={project.projectId}
                name={project.project}
              />
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
