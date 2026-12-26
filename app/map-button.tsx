'use client';

import { LoaderCircle, Map as MapIcon, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useRef, useState } from 'react';
import type { ProjectMap } from '@/lib/documentation-map';
import { getProjectMap } from './map-actions';
import styles from './map.module.css';

export const MapWorkspace = dynamic(() => import('./map-workspace'), {
  ssr: false,
  loading: () => (
    <p className={styles.loading}>
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      Wczytywanie mapy…
    </p>
  ),
});

type Err = { error: string };
const isErr = (v: unknown): v is Err =>
  typeof v === 'object' && v !== null && 'error' in v;

export function MapButton({
  projectId,
  name,
  demo,
}: {
  projectId?: string;
  name: string;
  demo: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const seq = useRef(0);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ProjectMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const s = ++seq.current;
    setLoading(true);
    setError(null);
    setData(null);
    try {
      const r = demo
        ? (await import('@/lib/demo-map')).demoMap
        : await getProjectMap(projectId ?? '');
      if (s !== seq.current) return;
      if (isErr(r)) {
        setError(r.error);
      } else {
        setData(r);
      }
    } catch {
      if (s === seq.current) setError('Nie udało się wczytać mapy.');
    } finally {
      if (s === seq.current) setLoading(false);
    }
  }, [demo, projectId]);

  const openDialog = () => {
    setOpen(true);
    dialog.current?.showModal();
    void load();
  };

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        title="Znajdź miejsca na trasie, w których warto sprawdzić zdjęcia"
        className="flex h-11 items-center gap-1.5 rounded-md border border-cobalt px-3 text-sm font-medium text-cobalt hover:bg-cobalt-wash"
      >
        <MapIcon className="size-4" aria-hidden="true" />
        Mapa dokumentacji
      </button>
      <dialog
        ref={dialog}
        aria-label={`Mapa dokumentacji — ${name}`}
        className={styles.dialog}
        onClose={() => {
          seq.current += 1; // never apply a stale response after closing
          setOpen(false);
          setData(null);
          setError(null);
          setLoading(false);
        }}
      >
        <div className={styles.head}>
          <div>
            <h2 className={styles.title}>
              Mapa dokumentacji
              {demo && <span className={styles.demoBadge}>Demo</span>}
            </h2>
            <p className={styles.sub}>
              {name}
              {data &&
                ` · synchronizacja ${new Date(data.syncedAt).toLocaleString('pl-PL')}`}
            </p>
          </div>
          <button
            type="button"
            aria-label="Zamknij"
            onClick={() => dialog.current?.close()}
            className={styles.close}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        {loading && (
          <p className={styles.loading} role="status">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            Wczytywanie danych mapy…
          </p>
        )}
        {error && (
          <div className={styles.error} role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => void load()} className={styles.retry}>
              Spróbuj ponownie
            </button>
          </div>
        )}
        {open && data && <MapWorkspace data={data} />}
      </dialog>
    </>
  );
}
