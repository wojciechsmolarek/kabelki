'use client';
/* eslint-disable @next/next/no-img-element -- blob: URLs and local SVG plates cannot go through next/image optimization */

import {
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Link2,
  LogOut,
  Printer,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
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
import {
  EMPTY_PREFS,
  NAV_STORAGE_KEY,
  isLinkableId,
  parsePrefs,
  rememberPhoto,
  resolveArea,
  resolvePhotoId,
  reviewedCount,
  toggleFavorite,
  updateRecent,
  type NavigationPrefs,
} from '@/lib/area-navigation';
import { photoPlan } from '@/lib/matching';
import { getAreaPhotos, getAreaProgress } from './area-actions';
import { saveReview, signOut } from './actions';
import { AdminPanel } from './admin-panel';
import { AreaPicker } from './area-picker';
import { DecisionPanel, type Draft } from './decision-panel';
import { Logo } from './logo';
import { Queue, statusMeta, statusOf, type QueueFilter } from './queue';
import { Completeness } from './completeness';
import { Help } from './help';
import { MapButton } from './map-button';
import wb from './workbench.module.css';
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
  copyLink,
}: {
  photo: NumberedPhoto;
  badge: string | null;
  saving: boolean;
  onLoaded: (src: string) => void;
  onFailed: (src: string) => void;
  copyLink?: { onCopy: () => void; state: 'idle' | 'ok' | 'fail' };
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
        {copyLink && (
          <button
            type="button"
            onClick={copyLink.onCopy}
            aria-live="polite"
            className="grid size-11 place-items-center rounded-md border border-hairline hover:bg-paper"
            title="Kopiuj link do zdjęcia"
            aria-label={
              copyLink.state === 'ok'
                ? 'Link skopiowany'
                : copyLink.state === 'fail'
                  ? 'Nie udało się skopiować linku'
                  : 'Kopiuj link do zdjęcia'
            }
          >
            {copyLink.state === 'ok' ? (
              <Check className="size-4 text-ok" aria-hidden="true" />
            ) : copyLink.state === 'fail' ? (
              <X className="size-4 text-danger" aria-hidden="true" />
            ) : (
              <Link2 className="size-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </>
  );
}

export function Workbench({
  areas,
  demo,
  initialAreaId,
  initialPhotoId,
  userId,
}: {
  areas: Area[];
  demo: boolean;
  initialAreaId?: string;
  initialPhotoId?: string;
  userId?: string;
}) {
  const [localPhotos, setLocalPhotos] = useState<Photo[]>([]);
  const [areaId, setAreaId] = useState(initialAreaId ?? areas[0]?.id ?? '');
  const [view, setView] = useState<'work' | 'report'>('work');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    initialPhotoId ?? null,
  );
  const [pendingPhoto, setPendingPhoto] = useState<string | 'saved' | null>(
    initialPhotoId ? null : 'saved',
  );
  const [prefs, setPrefs] = useState<NavigationPrefs>(EMPTY_PREFS);
  const [hydrated, setHydrated] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'fail'>('idle');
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
  const [areaLoadingId, setAreaLoadingId] = useState<string | null>(null);
  const [areaErrors, setAreaErrors] = useState<Record<string, string>>({});
  const areaSeq = useRef(0);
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
      if ('error' in r) {
        setAreaErrors((s) => ({ ...s, [id]: r.error }));
      } else {
        setAreaErrors((s) => {
          const next = { ...s };
          delete next[id];
          return next;
        });
        setExtraPhotos((s) => ({ ...s, [id]: r }));
      }
    },
    [],
  );

  // Deep-link sync: real and demo areas share their id in the ?rejon param;
  // local file sets never leak a name into the address bar.
  const syncAreaUrl = useCallback(
    (id: string | null, mode: 'push' | 'replace' | 'none') => {
      if (mode === 'none') return;
      const url = new URL(window.location.href);
      // An area switch invalidates the photo param — the photo effect below
      // re-adds the fresh one once selection settles.
      url.searchParams.delete('zdjecie');
      if (id) url.searchParams.set('rejon', id);
      else url.searchParams.delete('rejon');
      if (url.href === window.location.href) return;
      if (mode === 'push') history.pushState(null, '', url);
      else history.replaceState(null, '', url);
    },
    [],
  );

  // One selection path for picker, popstate and local files. urlMode 'none'
  // is used by popstate — the address bar is already right and history must
  // not be rewritten under the user's navigation.
  const selectArea = useCallback(
    async (
      id: string,
      urlMode: 'push' | 'replace' | 'none' = 'push',
      photoId?: string | null,
    ) => {
      const target = allAreas.find((a) => a.id === id);
      if (!target) return;
      const same = target.id === areaId;
      const seq = ++areaSeq.current;
      if (!same) {
        setAreaId(id);
        setSelectedId(null);
        setQuery('');
        setFilter('all');
        setView('work');
        setSaveError(null);
      }
      // Explicit URL photo wins, then the remembered one, then the first.
      setPendingPhoto(photoId === undefined ? 'saved' : photoId);
      syncAreaUrl(target.id === LOCAL_AREA_ID ? null : id, urlMode);
      // The server-provided initial area and every cached key (including an
      // empty result) count as loaded — unless they carry an error, in which
      // case the retry path must reload them.
      const loaded =
        !areaErrors[id] &&
        (id === initialAreaId || Object.hasOwn(extraPhotos, id));
      if (demo || target.id === LOCAL_AREA_ID || loaded) {
        setAreaLoadingId(null);
        return;
      }
      setAreaErrors((s) => {
        const next = { ...s };
        delete next[id];
        return next;
      });
      setAreaLoadingId(id);
      try {
        const r = await getAreaPhotos(id);
        if (seq !== areaSeq.current) return;
        applyAreaPhotos(id, r);
      } catch {
        if (seq === areaSeq.current) {
          setAreaErrors((s) => ({
            ...s,
            [id]: 'Nie udało się wczytać zdjęć rejonu. Spróbuj ponownie.',
          }));
        }
      } finally {
        if (seq === areaSeq.current) setAreaLoadingId(null);
      }
    },
    [allAreas, areaId, demo, initialAreaId, extraPhotos, areaErrors, syncAreaUrl, applyAreaPhotos],
  );

  // Canonicalize once on mount: a missing or unknown ?rejon resolves to the
  // first area, and the address bar should reflect what is actually shown.
  const canonicalized = useRef(false);
  useEffect(() => {
    if (canonicalized.current) return;
    canonicalized.current = true;
    if (area && area.id !== LOCAL_AREA_ID) syncAreaUrl(area.id, 'replace');
  }, [area, syncAreaUrl]);

  // Back/forward restores the area from the param without touching history.
  useEffect(() => {
    const onPop = () => {
      const params = new URL(window.location.href).searchParams;
      const target = resolveArea(allAreas, params.get('rejon'));
      if (target) {
        void selectArea(target.id, 'none', params.get('zdjecie') ?? undefined);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [allAreas, selectArea]);

  // AI results changed server-side suggestions embedded in the photos. Every
  // real area — including the initially loaded one — is refetched directly:
  // a router.refresh round trip could serve the cached extraPhotos snapshot.
  const refreshResults = useCallback(() => {
    if (!area || area.id === LOCAL_AREA_ID) return;
    void getAreaPhotos(area.id)
      .then((r) => {
        applyAreaPhotos(area.id, r);
      })
      .catch(() =>
        setAreaErrors((s) => ({
          ...s,
          [area.id]: 'Nie udało się odświeżyć wyników AI.',
        })),
      );
  }, [area, applyAreaPhotos]);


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
      // One plan match per photo: feeds AI rule warnings and — for synced
      // DeepUp photos — the fresh expected color, so they follow the
      // current QField export instead of a stored, possibly stale or
      // ambiguous expected_color. Non-DeepUp photos keep their own.
      const match = photoPlan(area.plan ?? [], p.address);
      let aiVerdict = p.aiVerdict;
      let aiWarnings: string[] | undefined;
      if (p.aiObservations && !p.aiOutdated) {
        aiWarnings = observationWarnings(
          p.aiObservations,
          match?.color,
          match?.bundle,
          area.rules,
        );
        if (aiVerdict === 'ok' && aiWarnings.length > 0) aiVerdict = 'warn';
      }
      return {
        ...p,
        nr: i + 1,
        review: overrides[p.id] ?? p.review,
        aiVerdict,
        aiWarnings,
        expectedColor: p.source === 'deepup'
          ? match?.color ?? undefined
          : p.expectedColor,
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

  /* eslint-disable react-hooks/set-state-in-effect */
  // ---------- per-account navigation persistence ----------
  // Effects in this section exist precisely to sync external stores
  // (localStorage/history) and resolve async area/photo navigation targets.
  const storageKey = `${NAV_STORAGE_KEY}:${demo ? 'demo' : (userId ?? 'anon')}`;

  // Hydrate after mount only — reading localStorage during render would
  // diverge from SSR output. Stored ids are filtered to visible areas.
  useEffect(() => {
    const validIds = new Set(areas.map((a) => a.id));
    let parsed = EMPTY_PREFS;
    try {
      parsed = parsePrefs(
        JSON.parse(localStorage.getItem(storageKey) ?? 'null'),
        validIds,
      );
    } catch {
      parsed = EMPTY_PREFS;
    }
    setPrefs(parsed);
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Single write path — every pref update lands in storage once hydrated.
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      // Storage full/denied — preferences are best-effort only.
    }
  }, [hydrated, prefs, storageKey]);

  // Recent list: current area first, newest on top (never local file sets).
  useEffect(() => {
    if (!hydrated || !area || area.id === LOCAL_AREA_ID) return;
    setPrefs((p) =>
      p.recent[0] === area.id ? p : updateRecent(p, area.id),
    );
  }, [hydrated, area]);

  // Resolve a pending photo request once the destination's photos exist and
  // no load error stands in the way.
  useEffect(() => {
    if (
      !hydrated ||
      !pendingPhoto ||
      !area ||
      areaLoadingId === area.id ||
      areaErrors[area.id]
    ) {
      return;
    }
    setSelectedId(
      resolvePhotoId(
        area.photos,
        pendingPhoto === 'saved' ? null : pendingPhoto,
        prefs.lastPhoto[area.id],
      ),
    );
    setPendingPhoto(null);
  }, [hydrated, pendingPhoto, area, areaLoadingId, areaErrors, prefs]);

  // Remember the viewed photo per real/demo area.
  useEffect(() => {
    if (
      !hydrated ||
      !area ||
      area.id === LOCAL_AREA_ID ||
      !current ||
      !isLinkableId(current.id) ||
      pendingPhoto != null
    ) {
      return;
    }
    setPrefs((p) =>
      p.lastPhoto[area.id] === current.id
        ? p
        : rememberPhoto(p, area.id, current.id),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, area, current?.id, pendingPhoto]);

  // Keep ?zdjecie= in sync via replaceState — never on local file sets, and
  // only while the rendered area still matches the address bar's ?rejon.
  useEffect(() => {
    if (!hydrated || pendingPhoto != null || !area) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('rejon') !== area.id) return;
    if (current && area.id !== LOCAL_AREA_ID && isLinkableId(current.id)) {
      url.searchParams.set('zdjecie', current.id);
    } else {
      url.searchParams.delete('zdjecie');
    }
    if (url.href !== window.location.href) {
      history.replaceState(null, '', url);
    }
  }, [hydrated, pendingPhoto, area, current]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const onToggleFavorite = useCallback((id: string) => {
    setPrefs((p) => toggleFavorite(p, id));
  }, []);

  // Live progress for areas whose photos are already loaded — a human save
  // is reflected immediately and AI verdicts are never counted.
  const localProgress = useMemo(() => {
    const out: Record<string, { total: number; reviewed: number }> = {};
    for (const a of allAreas) {
      const loaded =
        demo ||
        a.id === LOCAL_AREA_ID ||
        a.id === initialAreaId ||
        Object.hasOwn(extraPhotos, a.id);
      if (loaded) {
        out[a.id] = {
          total: a.photos.length,
          reviewed: reviewedCount(a.photos, decisionsFor(a)),
        };
      }
    }
    return out;
  }, [allAreas, demo, initialAreaId, extraPhotos, decisionsFor]);

  const copyPhotoLink = useCallback(async () => {
    if (!area || !current) return;
    // Origin+path only — never copies unrelated params, tokens or hash.
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('rejon', area.id);
    url.searchParams.set('zdjecie', current.id);
    try {
      await navigator.clipboard.writeText(url.href);
      setCopyState('ok');
    } catch {
      setCopyState('fail');
    }
    window.setTimeout(() => setCopyState('idle'), 2500);
  }, [area, current]);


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
      areaSeq.current += 1;
      setAreaLoadingId(null);
      setAreaId(LOCAL_AREA_ID);
      syncAreaUrl(null, 'push');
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
    [saving, localPhotos, localDecisions, drafts, syncAreaUrl],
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
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Help />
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
          <div className="order-3 flex w-full items-center gap-2 sm:order-2 sm:ml-auto sm:w-auto">
            <AreaPicker
              areas={allAreas}
              current={area}
              disabled={saving}
              onSelect={(id) => void selectArea(id)}
              favorites={prefs.favorites}
              recent={prefs.recent}
              progress={localProgress}
              onToggleFavorite={onToggleFavorite}
              fetchStats={demo ? undefined : getAreaProgress}
            />
            <Help rules={area.rules} project={area.project} />
          </div>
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
            <div className={wb.tools} role="group" aria-label="Wybrany rejon">
              <span className={wb.scope}>Rejon</span>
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
                disabled={areaLoadingId === area.id || !!areaErrors[area.id]}
                title="Zobacz decyzje i wydrukuj raport dla wybranego rejonu"
                className="flex h-11 items-center gap-1.5 rounded-md bg-cobalt px-3 text-sm font-medium text-white hover:bg-cobalt-ink disabled:opacity-50"
              >
                <Printer className="size-4" aria-hidden="true" />
                Raport
              </button>
            </div>
            {area.canReview && !isLocal && (area.projectId || demo) && (
              <div
                className={wb.tools}
                key={area.projectId ?? 'demo'}
                role="group"
                aria-label="Cały projekt"
              >
                <span className={wb.scope}>Cały projekt</span>
                <MapButton
                  projectId={area.projectId}
                  name={area.project}
                  demo={demo}
                />
                {area.projectId && (
                  <Completeness
                    projectId={area.projectId}
                    name={area.project}
                  />
                )}
              </div>
            )}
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
              areaLoadingId === area.id
                ? 'Wczytywanie zdjęć rejonu…'
                : (areaErrors[area.id] ?? undefined)
            }
          />
        </div>

        <section
          aria-label="Podgląd zdjęcia"
          className="flex min-h-0 flex-col border-b border-hairline lg:h-full lg:w-[50%] lg:border-b-0 lg:border-r"
        >
          {current && areaErrors[area.id] && (
            <p
              role="alert"
              className="flex items-center justify-between gap-2 border-b border-danger/30 bg-danger/10 px-3 py-1.5 text-xs text-danger"
            >
              {areaErrors[area.id]}
              <button
                type="button"
                onClick={() => void selectArea(area.id, 'none')}
                className="font-medium underline underline-offset-2"
              >
                Spróbuj ponownie
              </button>
            </p>
          )}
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
              copyLink={
                !isLocal && isLinkableId(current.id)
                  ? { onCopy: () => void copyPhotoLink(), state: copyState }
                  : undefined
              }
            />
          ) : areaErrors[area.id] ? (
            <div className="grid aspect-[4/3] w-full place-items-center gap-2 bg-stage text-sm text-white/60 lg:aspect-auto lg:flex-1">
              <p>{areaErrors[area.id]}</p>
              <button
                type="button"
                onClick={() => void selectArea(area.id, 'none')}
                className="h-9 rounded-md border border-white/30 px-3 text-white hover:bg-white/10"
              >
                Spróbuj ponownie
              </button>
            </div>
          ) : areaLoadingId === area.id ? (
            <div className="grid aspect-[4/3] w-full place-items-center bg-stage text-sm text-white/60 lg:aspect-auto lg:flex-1">
              Wczytywanie zdjęć rejonu…
            </div>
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
              {areaLoadingId === area.id || areaErrors[area.id]
                ? null
                : mergedPhotos.length === 0
                ? 'Brak zdjęć w tym rejonie.'
                : 'Brak zdjęć dla wybranych filtrów — zmień wyszukiwanie lub filtr.'}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
