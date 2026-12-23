'use client';
/* eslint-disable @next/next/no-img-element -- blob: URLs and local SVG plates cannot go through next/image optimization */

import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  LogOut,
  Printer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checksFor,
  isDecision,
  rosslebenDepth,
  statusLabels,
  summarize,
  type Area,
  type Decision,
  type Photo,
} from '@/lib/inspection';
import { observationWarnings } from '@/lib/analysis';
import { photoPlan } from '@/lib/matching';
import { getAreaPhotos } from './area-actions';
import { saveReview, signOut } from './actions';
import { AdminPanel } from './admin-panel';
import { DecisionPanel, type Draft } from './decision-panel';
import { Logo } from './logo';
import { Queue, statusMeta, statusOf, type QueueFilter } from './queue';
import { Report } from './report';
import { VisionPanel } from './vision-panel';

const STORAGE_KEY = 'kabelki.demo.v1';
const LOCAL_AREA_ID = 'local-photos';
const FILE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export type NumberedPhoto = Photo & { nr: number };

function loadStoredDecisions(): Record<string, Decision> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: Record<string, Decision> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (isDecision(value)) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function Stage({
  photo,
  badge,
  saving,
  onLoaded,
  onFailed,
}: {
  photo: NumberedPhoto;
  badge: string | null;
  saving: boolean;
  onLoaded: (src: string) => void;
  onFailed: (src: string) => void;
}) {
  const [zoom, setZoom] = useState(1);
  // Catch images that resolved before React attached the handlers (cache/SSR).
  const imgRef = useCallback(
    (el: HTMLImageElement | null) => {
      if (!el || !el.complete) return;
      if (el.naturalWidth > 0) onLoaded(photo.src);
      else onFailed(photo.src);
    },
    [photo.src, onLoaded, onFailed],
  );
  return (
    <>
      <div className="relative aspect-[4/3] w-full overflow-auto bg-stage lg:aspect-auto lg:min-h-0 lg:flex-1">
        <div
          className="grid h-full w-full place-items-center"
          style={{ minWidth: `${zoom * 100}%`, minHeight: `${zoom * 100}%` }}
        >
          <img
            ref={imgRef}
            src={photo.src}
            alt={`${photo.address} · ${photo.category}`}
            onLoad={() => onLoaded(photo.src)}
            onError={() => onFailed(photo.src)}
            className="max-h-full max-w-full object-contain"
            style={{ width: `${zoom * 100}%` }}
          />
        </div>
        {badge && (
          <span className="absolute left-3 top-3 rounded-md border border-white/20 bg-stage/80 px-2 py-0.5 text-[11px] text-white/80">
            {badge}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))}
          disabled={saving || zoom <= 1}
          aria-label="Pomniejsz"
          className="grid size-11 place-items-center rounded-md border border-hairline hover:bg-paper disabled:opacity-40"
        >
          <ZoomOut className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
          disabled={saving || zoom >= 3}
          aria-label="Powiększ"
          className="grid size-11 place-items-center rounded-md border border-hairline hover:bg-paper disabled:opacity-40"
        >
          <ZoomIn className="size-4" aria-hidden="true" />
        </button>
        <span className="whitespace-nowrap text-xs tabular-nums text-ink-soft">
          {Math.round(zoom * 100)}%
        </span>
      </div>
    </>
  );
}

export function Workbench({ areas, demo }: { areas: Area[]; demo: boolean }) {
  const [localPhotos, setLocalPhotos] = useState<Photo[]>([]);
  const [areaId, setAreaId] = useState(areas[0]?.id ?? '');
  const [view, setView] = useState<'work' | 'report'>('work');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [demoDecisions, setDemoDecisions] = useState<Record<string, Decision>>({});
  const [localDecisions, setLocalDecisions] = useState<Record<string, Decision>>({});
  const [remoteDecisions, setRemoteDecisions] = useState<Record<string, Decision>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [extraPhotos, setExtraPhotos] = useState<Record<string, Photo[]>>({});
  const [areaLoading, setAreaLoading] = useState(false);
  const [areaLoadError, setAreaLoadError] = useState<string | null>(null);
  const objectUrls = useRef<string[]>([]);

  const allAreas = useMemo<Area[]>(() => {
    const base: Area[] =
      localPhotos.length === 0
        ? areas
        : [
            ...areas,
            {
              id: LOCAL_AREA_ID,
              project: 'Pliki lokalne',
              name: 'Własne zdjęcia',
              canReview: true,
              photos: localPhotos,
            },
          ];
    // Lazily fetched photos replace the empty placeholder of each area.
    return base.map((a) =>
      extraPhotos[a.id] ? { ...a, photos: extraPhotos[a.id] } : a,
    );
  }, [areas, localPhotos, extraPhotos]);

  const area = allAreas.find((a) => a.id === areaId) ?? allAreas[0];

  const applyAreaPhotos = useCallback(
    (id: string, r: Photo[] | { error: string }) => {
      if ('error' in r) setAreaLoadError(r.error);
      else setExtraPhotos((s) => ({ ...s, [id]: r }));
    },
    [],
  );

  const router = useRouter();

  // AI results changed server-side suggestions embedded in the photos. The
  // first area comes from server props — refreshing there re-fetches them;
  // other areas live only in the client-side cache, so re-fetch directly.
  const refreshResults = useCallback(() => {
    if (!area) return;
    if (area.id === areas[0]?.id) {
      router.refresh();
      return;
    }
    void getAreaPhotos(area.id)
      .then((r) => {
        applyAreaPhotos(area.id, r);
      })
      .catch(() => setAreaLoadError('Nie udało się odświeżyć wyników AI.'));
  }, [area, areas, router, applyAreaPhotos]);

  const changeArea = useCallback(
    async (id: string) => {
      setAreaId(id);
      setSelectedId(null);
      setQuery('');
      setFilter('all');
      setAreaLoadError(null);
      const target = allAreas.find((a) => a.id === id);
      if (
        demo ||
        !target ||
        target.id === LOCAL_AREA_ID ||
        target.photos.length > 0
      ) {
        return;
      }
      setAreaLoading(true);
      try {
        const r = await getAreaPhotos(id);
        applyAreaPhotos(id, r);
      } catch {
        setAreaLoadError('Nie udało się wczytać zdjęć rejonu. Spróbuj ponownie.');
      } finally {
        setAreaLoading(false);
      }
    },
    [allAreas, demo, applyAreaPhotos],
  );

  // Demo decisions: hydrate once after mount — reading localStorage during
  // render would diverge from the SSR output. Persistence happens only in
  // handleSave so an early effect pass can never clobber stored data.
  useEffect(() => {
    if (!demo) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional SSR-safe hydration from localStorage
    setDemoDecisions(loadStoredDecisions());
  }, [demo]);

  // Release object URLs of local photos.
  useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const decisionsFor = useCallback(
    (a: Area): Record<string, Decision> =>
      a.id === LOCAL_AREA_ID
        ? localDecisions
        : demo
          ? demoDecisions
          : remoteDecisions,
    [demo, demoDecisions, localDecisions, remoteDecisions],
  );

  const mergedPhotos = useMemo<NumberedPhoto[]>(() => {
    if (!area) return [];
    const overrides = decisionsFor(area);
    return area.photos.map((p, i) => {
      // Deterministic rule warnings run only on current, non-stale
      // observations. They can downgrade a clean AI verdict to warn, never
      // upgrade anything, and never touch the manual review.
      let aiVerdict = p.aiVerdict;
      let aiWarnings: string[] | undefined;
      if (p.aiObservations && !p.aiOutdated) {
        const match = photoPlan(area.plan ?? [], p.address);
        aiWarnings = observationWarnings(
          p.aiObservations,
          match?.color,
          match?.bundle,
        );
        if (aiVerdict === 'ok' && aiWarnings.length > 0) aiVerdict = 'warn';
      }
      return {
        ...p,
        nr: i + 1,
        review: overrides[p.id] ?? p.review,
        aiVerdict,
        aiWarnings,
      };
    });
  }, [area, decisionsFor]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mergedPhotos.filter((p) => {
      const match =
        filter === 'all' ||
        (filter === 'ai_warn'
          ? p.aiVerdict === 'warn' || p.aiVerdict === 'unclear' || p.aiOutdated === true
          : filter === 'ai_ok'
            ? p.aiVerdict === 'ok' && !p.aiOutdated
            : filter === 'ai_none'
              ? p.aiVerdict == null && !p.aiOutdated
              : statusOf(p) === filter);
      return (
        match &&
        (!q ||
          p.address.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q))
      );
    });
  }, [mergedPhotos, query, filter]);

  const current = filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null;
  const draft: Draft = (current && (drafts[current.id] ?? current.review)) ?? { note: '' };
  const imageFailed = current != null && failedSrc === current.src;
  const imageLoaded = current != null && loadedSrc === current.src;

  const summary = useMemo(() => summarize(mergedPhotos), [mergedPhotos]);

  const selectPhoto = useCallback(
    (id: string) => {
      if (saving) return;
      setSelectedId(id);
      setSaveError(null);
    },
    [saving],
  );

  const go = useCallback(
    (dir: 1 | -1) => {
      if (saving || !current || filtered.length === 0) return;
      const i = filtered.findIndex((p) => p.id === current.id);
      const next = filtered[(i + dir + filtered.length) % filtered.length];
      if (next) selectPhoto(next.id);
    },
    [saving, current, filtered, selectPhoto],
  );

  const onFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0 || saving) return;
      const valid: File[] = [];
      const rejected: string[] = [];
      for (const f of Array.from(files)) {
        if (FILE_TYPES.has(f.type)) valid.push(f);
        else rejected.push(f.name);
      }
      if (valid.length === 0) {
        setFileError('Żaden z wybranych plików nie jest zdjęciem JPEG, PNG ani WEBP.');
        return;
      }
      if (
        localPhotos.length > 0 &&
        (Object.keys(localDecisions).length > 0 ||
          localPhotos.some((p) => drafts[p.id])) &&
        !window.confirm(
          'Zastąpić kolekcję lokalną? Decyzje zachowane tylko w tej karcie zostaną utracone.',
        )
      ) {
        return;
      }
      objectUrls.current.forEach((u) => URL.revokeObjectURL(u));
      const urls: string[] = [];
      const photos: Photo[] = valid.map((file) => {
        const url = URL.createObjectURL(file);
        urls.push(url);
        return {
          id: url,
          address: file.name,
          category: 'Plik lokalny',
          capturedAt: '',
          src: url,
        };
      });
      objectUrls.current = urls;
      setDrafts((prev) => {
        const keep = { ...prev };
        for (const p of localPhotos) delete keep[p.id];
        return keep;
      });
      setLocalDecisions({});
      setLocalPhotos(photos);
      setAreaId(LOCAL_AREA_ID);
      setSelectedId(photos[0]?.id ?? null);
      setQuery('');
      setFilter('all');
      setView('work');
      setFileError(
        rejected.length
          ? `Pominięto ${rejected.length} plik(ów) — dozwolone JPEG, PNG, WEBP.`
          : null,
      );
    },
    [saving, localPhotos, localDecisions, drafts],
  );

  async function handleSave(decision: Decision) {
    if (saving || !current || !area) return;
    setSaving(true);
    setSaveError(null);
    const target = current;
    try {
      if (area.id === LOCAL_AREA_ID) {
        setLocalDecisions((m) => ({ ...m, [target.id]: decision }));
      } else if (demo) {
        const next = { ...demoDecisions, [target.id]: decision };
        setDemoDecisions(next);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Storage unavailable — decision kept in memory for this session.
        }
      } else {
        const ok = await saveReview(target.id, decision);
        if (!ok) {
          setSaveError('Nie zapisano decyzji. Sprawdź uprawnienia i spróbuj ponownie.');
          return;
        }
        setRemoteDecisions((m) => ({ ...m, [target.id]: decision }));
      }
      setDrafts((m) => {
        const rest = { ...m };
        delete rest[target.id];
        return rest;
      });
      // Next pending inside the active filter, starting after current, wrapping.
      const decisions = { ...decisionsFor(area), [target.id]: decision };
      const idx = filtered.findIndex((p) => p.id === target.id);
      const order =
        idx >= 0 ? [...filtered.slice(idx + 1), ...filtered.slice(0, idx + 1)] : filtered;
      const next = order.find((p) => !(decisions[p.id] ?? p.review)) ?? null;
      if (next) setSelectedId(next.id);
    } catch {
      setSaveError('Nie zapisano decyzji. Spróbuj ponownie.');
    } finally {
      setSaving(false);
    }
  }

  if (!area) {
    return (
      <main className="grid min-h-dvh place-items-center bg-paper px-6 font-sans text-ink">
        <div className="text-center">
          <p className="text-sm text-ink-soft">Brak rejonów do wyświetlenia.</p>
          {!demo && (
            <div className="mt-4 flex items-center justify-center gap-2">
              <AdminPanel />
              <form action={signOut}>
              <button
                type="submit"
                aria-label="Wyloguj się"
                className="h-11 rounded-md border border-hairline bg-surface px-4 text-sm text-ink-soft hover:bg-paper"
              >
                Wyloguj się
              </button>
              </form>
            </div>
          )}
        </div>
      </main>
    );
  }

  if (view === 'report') {
    const reportArea: Area = { ...area, photos: mergedPhotos };
    return (
      <Report
        area={reportArea}
        demo={demo && area.id !== LOCAL_AREA_ID}
        local={area.id === LOCAL_AREA_ID}
        onBack={() => setView('work')}
      />
    );
  }

  const isLocal = area.id === LOCAL_AREA_ID;
  const isSynthetic = demo || isLocal;
  const checks = current
    ? checksFor(current, isSynthetic ? rosslebenDepth : undefined)
    : [];
  const planEntry = current
    ? (photoPlan(area.plan ?? [], current.address) ?? null)
    : null;
  const currentIndex = current ? filtered.findIndex((p) => p.id === current.id) : -1;
  const status = current ? statusOf(current) : 'pending';
  const meta = statusMeta[status];

  return (
    <div className="flex min-h-dvh flex-col bg-paper font-sans text-ink lg:h-dvh lg:overflow-hidden">
      <header className="no-print shrink-0 border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
          <span className="order-1">
            <Logo />
          </span>
          <label className="order-3 flex w-full items-center gap-2 text-xs text-ink-soft sm:order-2 sm:ml-auto sm:w-auto">
            <span className="hidden sm:inline">Rejon</span>
            <select
              value={area.id}
              aria-label="Rejon"
              disabled={saving}
              onChange={(e) => void changeArea(e.target.value)}
              className="h-11 w-full rounded-md border border-hairline bg-paper px-2 text-sm text-ink focus-visible:border-cobalt sm:w-auto sm:max-w-[360px]"
            >
              {allAreas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.project}
                </option>
              ))}
            </select>
          </label>
          {demo || isLocal ? (
            <span className="order-2 ml-auto rounded-md border border-warn/40 bg-warn/10 px-2 py-1 text-[11px] font-medium text-warn sm:order-3 sm:ml-0">
              {isLocal ? 'Pliki lokalne' : 'Dane demonstracyjne'}
            </span>
          ) : (
            <div className="order-2 ml-auto flex items-center gap-2 sm:order-3 sm:ml-0">
              {area.isAdmin && <AdminPanel organizationId={area.organizationId} />}
              <form action={signOut}>
              <button
                type="submit"
                aria-label="Wyloguj się"
                className="flex h-11 items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-sm text-ink-soft hover:bg-paper hover:text-ink"
              >
                <LogOut className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Wyloguj</span>
              </button>
              </form>
            </div>
          )}
        </div>
      </header>

      <div className="no-print shrink-0 border-b border-hairline bg-surface" inert={saving}>
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <h1 className="font-display text-base font-semibold tracking-tight">
            Kontrola zdjęć
          </h1>
          <div className="flex items-center gap-2 text-xs text-ink-soft">
            <span className="whitespace-nowrap">
              {summary.reviewed}/{summary.total}
            </span>
            <span className="h-1.5 w-28 rounded-full bg-hairline">
              <span
                className="block h-full rounded-full bg-cobalt"
                style={{
                  width: summary.total
                    ? `${(summary.reviewed / summary.total) * 100}%`
                    : 0,
                }}
              />
            </span>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {demo && (
              <label className="flex h-11 cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-sm hover:bg-paper focus-within:border-cobalt focus-within:ring-2 focus-within:ring-cobalt/30">
                <ImagePlus className="size-4" aria-hidden="true" />
                Otwórz zdjęcia
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    onFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
            {current && area.canReview && !isLocal && (
              <VisionPanel
                key={`${area.id}:${current.id}`}
                area={area}
                photo={current}
                demo={demo}
                onResults={refreshResults}
              />
            )}
            <button
              type="button"
              onClick={() => setView('report')}
              className="flex h-11 items-center gap-1.5 rounded-md bg-cobalt px-3 text-sm font-medium text-white hover:bg-cobalt-ink"
            >
              <Printer className="size-4" aria-hidden="true" />
              Raport
            </button>
          </div>
          {fileError && (
            <p role="alert" className="w-full text-xs text-danger">
              {fileError}
            </p>
          )}
        </div>
      </div>

      {/* Mobile photo chooser + filters */}
      <div className="no-print flex items-center gap-2 border-b border-hairline bg-surface px-4 py-2 lg:hidden" inert={saving}>
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="Poprzednie zdjęcie"
          className="grid size-11 shrink-0 place-items-center rounded-md border border-hairline bg-surface"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <select
          value={current?.id ?? ''}
          onChange={(e) => selectPhoto(e.target.value)}
          aria-label="Wybierz zdjęcie"
          className="h-11 min-w-0 flex-1 rounded-md border border-hairline bg-paper px-2 text-sm"
        >
          {filtered.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nr}. {p.address} · {p.category}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => go(1)}
          aria-label="Następne zdjęcie"
          className="grid size-11 shrink-0 place-items-center rounded-md border border-hairline bg-surface"
        >
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="no-print flex gap-2 border-b border-hairline bg-surface px-4 py-2 lg:hidden" inert={saving}>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Szukaj…"
          aria-label="Szukaj w kolejce"
          className="h-11 min-w-0 flex-1 rounded-md border border-hairline bg-paper px-3 text-sm focus-visible:border-cobalt"
        />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as QueueFilter)}
          aria-label="Filtruj po statusie"
          className="h-11 rounded-md border border-hairline bg-paper px-2 text-sm"
        >
          <option value="all">Wszystkie</option>
          <option value="pending">Do sprawdzenia</option>
          <option value="ok">Zgodne</option>
          <option value="missing">Do uzupełnienia</option>
          <option value="fix">Do poprawy</option>
          <option value="clarify">Do wyjaśnienia</option>
        </select>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="hidden min-h-0 lg:block lg:h-full lg:w-[22%] lg:shrink-0" inert={saving}>
          <Queue
            photos={filtered}
            selectedId={current?.id ?? null}
            onSelect={selectPhoto}
            query={query}
            onQuery={setQuery}
            filter={filter}
            onFilter={setFilter}
            synthetic={isSynthetic}
            emptyText={
              areaLoading
                ? 'Wczytywanie zdjęć rejonu…'
                : (areaLoadError ?? undefined)
            }
          />
        </div>

        <section
          aria-label="Podgląd zdjęcia"
          className="flex min-h-0 flex-col border-b border-hairline lg:h-full lg:w-[50%] lg:border-b-0 lg:border-r"
        >
          {current ? (
            <Stage
              key={current.id}
              photo={current}
              badge={
                isLocal ? 'Tylko na tym urządzeniu' : null
              }
              saving={saving}
              onLoaded={setLoadedSrc}
              onFailed={setFailedSrc}
            />
          ) : (
            <div className="grid aspect-[4/3] w-full place-items-center bg-stage text-sm text-white/60 lg:aspect-auto lg:flex-1">
              Brak zdjęcia do wyświetlenia
            </div>
          )}
          <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-hairline bg-surface px-3 py-2">
            <div className="hidden items-center gap-2 lg:flex" inert={saving}>
              <button
                type="button"
                onClick={() => go(-1)}
                aria-label="Poprzednie zdjęcie"
                className="grid size-11 place-items-center rounded-md border border-hairline hover:bg-paper"
              >
                <ChevronLeft className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                aria-label="Następne zdjęcie"
                className="grid size-11 place-items-center rounded-md border border-hairline hover:bg-paper"
              >
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            </div>
            <span className="whitespace-nowrap text-xs tabular-nums text-ink-soft">
              {currentIndex >= 0 ? currentIndex + 1 : 0} / {filtered.length}
            </span>
            <div className="w-full min-w-0 lg:ml-auto lg:w-auto lg:max-w-[55%] lg:text-right">
              {current && (
                <div className="text-xs leading-4">
                  <span className="flex items-center gap-1.5 font-medium text-ink lg:justify-end">
                    <meta.Icon
                      className={`inline size-3.5 ${meta.className}`}
                      aria-hidden="true"
                    />
                    <span className="break-words">{current.address}</span>
                    <span className="text-ink-soft">· nr {current.nr}</span>
                  </span>
                  <span className="block text-ink-soft">
                    {statusLabels[status]} · {current.category}
                    {current.capturedAt &&
                      ` · ${new Date(current.capturedAt).toLocaleString('pl-PL', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: 'Europe/Berlin',
                      })}`}
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="min-h-0 lg:h-full lg:w-[28%] lg:shrink-0">
          {current ? (
            <DecisionPanel
              photo={current}
              checks={checks}
              plan={planEntry}
              canReview={area.canReview}
              saving={saving}
              error={saveError}
              imageFailed={imageFailed}
              imageLoaded={imageLoaded}
              draft={draft}
              hint={
                isLocal
                  ? 'Zdjęcia i decyzje tylko w tej karcie. Przed odświeżeniem zapisz raport.'
                  : null
              }
              onDraft={(d) => setDrafts((m) => ({ ...m, [current.id]: d }))}
              onSave={handleSave}
            />
          ) : (
            <section className="grid h-full place-items-center bg-surface p-6 text-center text-sm text-ink-soft">
              {mergedPhotos.length === 0
                ? 'Brak zdjęć w tym rejonie.'
                : 'Brak zdjęć dla wybranych filtrów — zmień wyszukiwanie lub filtr.'}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
