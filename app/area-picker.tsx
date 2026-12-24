'use client';

import {
  Check,
  ChevronsUpDown,
  MapPin,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { searchAreas } from '@/lib/area-navigation';
import type { Area } from '@/lib/inspection';
import styles from './area-picker.module.css';

type Entry = Pick<Area, 'id' | 'name' | 'project'>;
export type AreaProgress = { total: number; reviewed: number };
type Mode = 'all' | 'recent' | 'fav' | 'todo';

const MODES: { key: Mode; label: string }[] = [
  { key: 'all', label: 'Wszystkie' },
  { key: 'recent', label: 'Ostatnie' },
  { key: 'fav', label: 'Ulubione' },
  { key: 'todo', label: 'Do sprawdzenia' },
];

export function AreaPicker({
  areas,
  current,
  disabled,
  onSelect,
  favorites,
  recent,
  progress,
  onToggleFavorite,
  fetchStats,
}: {
  areas: Entry[];
  current: Entry;
  disabled?: boolean;
  onSelect: (id: string) => void;
  favorites: string[];
  recent: string[];
  // Locally computed counters for areas whose photos are already loaded.
  progress: Record<string, AreaProgress>;
  onToggleFavorite: (id: string) => void;
  // Server-side counters fetched once per open (absent in demo mode).
  fetchStats?: () => Promise<Record<string, AreaProgress> | { error: string }>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [mode, setMode] = useState<Mode>('all');
  const [serverStats, setServerStats] = useState<Record<string, AreaProgress>>({});
  const [statsState, setStatsState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');

  const loadStats = useCallback(async () => {
    if (!fetchStats) return;
    setServerStats({});
    setStatsState('loading');
    try {
      const r = await fetchStats();
      if (typeof r === 'object' && r !== null && 'error' in r) setStatsState('error');
      else {
        setServerStats(r);
        setStatsState('done');
      }
    } catch {
      setStatsState('error');
    }
  }, [fetchStats]);

  const open = () => {
    setQuery('');
    setMode('all');
    // Land on the current area's index in the full (unsorted-by-query) list.
    setActive(
      Math.max(
        0,
        searchAreas(areas, '').findIndex((a) => a.id === current.id),
      ),
    );
    setIsOpen(true);
    dialog.current?.showModal();
    requestAnimationFrame(() => {
      listRef.current
        ?.querySelector(`[data-current="true"]`)
        ?.scrollIntoView({ block: 'nearest' });
    });
    if (statsState !== 'loading') void loadStats();
  };

  const close = useCallback(() => {
    setIsOpen(false);
    dialog.current?.close();
  }, []);

  // Fresh server counters win for real areas; ids only known locally (the
  // local-file pseudo area, demo) keep their computed values.
  const stats = useMemo(
    () => ({ ...progress, ...serverStats }),
    [serverStats, progress],
  );

  const base = useMemo<Entry[]>(() => {
    const byId = new Map(areas.map((a) => [a.id, a]));
    switch (mode) {
      case 'recent':
        return recent.map((id) => byId.get(id)).filter((a): a is Entry => !!a);
      case 'fav':
        return favorites.map((id) => byId.get(id)).filter((a): a is Entry => !!a);
      case 'todo':
        return areas.filter((a) => {
          const s = stats[a.id];
          return s != null && s.total > s.reviewed;
        });
      default:
        return areas;
    }
  }, [mode, areas, recent, favorites, stats]);

  const results = useMemo(() => {
    const found = searchAreas(base, query);
    if (mode !== 'recent' && mode !== 'fav') return found;
    // Stored order is the meaning of the list — keep it after filtering.
    const order = new Map(base.map((a, i) => [a.id, i]));
    return found.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  }, [base, query, mode]);

  const pick = useCallback(
    (id: string) => {
      close();
      if (id !== current.id) onSelect(id);
    },
    [close, current.id, onSelect],
  );

  const move = useCallback(
    (delta: number) => {
      setActive((i) => {
        if (results.length === 0) return 0;
        return Math.min(results.length - 1, Math.max(0, i + delta));
      });
    },
    [results.length],
  );

  // Keyboard/programmatic changes scroll the active row into view; pointer
  // hover uses mousemove so this scroll never feeds back into selection.
  useEffect(() => {
    if (!isOpen) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, active, query, mode]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Enter' && e.altKey) {
      e.preventDefault();
      const target = results[clampedActive];
      if (target && target.id !== 'local-photos') onToggleFavorite(target.id);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[clampedActive];
      if (target) pick(target.id);
    }
  };

  const clampedActive = Math.min(active, Math.max(0, results.length - 1));
  const activeId = results[clampedActive]?.id;

  return (
    <>
      <button
        type="button"
        onClick={open}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-label={`Zmień rejon: ${current.name}, ${current.project}`}
        className={styles.trigger}
      >
        <MapPin className={`${styles.pin} size-4`} aria-hidden="true" />
        <span className={styles.names}>
          <span className={styles.areaName}>{current.name}</span>
          <span className={styles.projectName}>{current.project}</span>
        </span>
        <ChevronsUpDown className={`${styles.chevron} size-4`} aria-hidden="true" />
      </button>

      <dialog
        ref={dialog}
        aria-label="Wybierz rejon"
        className={styles.dialog}
        onClose={() => {
          setIsOpen(false);
          setQuery('');
        }}
      >
        <div className={styles.head}>
          <h2 className={styles.title}>Wybierz rejon</h2>
          <button
            type="button"
            aria-label="Zamknij"
            onClick={close}
            className={styles.close}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className={styles.searchRow}>
          <Search className="size-4 shrink-0 text-ink-soft" aria-hidden="true" />
          <input
            autoFocus
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="area-picker-list"
            aria-activedescendant={activeId ? `area-opt-${activeId}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            placeholder="Ulica, miejscowość lub projekt"
            aria-label="Szukaj rejonu"
            className={styles.search}
          />
          {query !== '' && (
            <button
              type="button"
              aria-label="Wyczyść wyszukiwanie"
              onClick={() => {
                setQuery('');
                setActive(0);
                inputRef.current?.focus();
              }}
              className={styles.clear}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className={styles.filters} role="group" aria-label="Filtruj rejony">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={mode === m.key}
              onClick={() => {
                setMode(m.key);
                setActive(0);
              }}
              className={styles.chip}
            >
              {m.label}
            </button>
          ))}
        </div>

        <p role="status" className={styles.count}>
          {results.length} z {base.length} rejonów
          {statsState === 'loading' && ' · wczytywanie postępu…'}
        </p>
        {statsState === 'error' && (
          <p role="alert" className={styles.statsError}>
            Nie udało się wczytać postępu.{' '}
            <button type="button" onClick={() => void loadStats()} className={styles.statsRetry}>
              Spróbuj ponownie
            </button>
          </p>
        )}

        <ul
          id="area-picker-list"
          role="listbox"
          aria-label="Rejony"
          ref={listRef}
          className={styles.list}
        >
          {results.length === 0 ? (
            <li className={styles.empty}>
              {query.trim()
                ? `Brak wyników dla „${query.trim()}”.`
                : mode === 'todo'
                  ? areas.every((a) => stats[a.id] != null)
                    ? 'Brak rejonów z oczekującymi zdjęciami.'
                    : 'Nie wszystkie liczniki są dostępne.'
                  : mode === 'recent'
                    ? 'Brak ostatnio otwieranych rejonów.'
                    : mode === 'fav'
                      ? 'Brak ulubionych rejonów — dodaj gwiazdkę przy rejonie.'
                      : 'Brak rejonów.'}
            </li>
          ) : (
            results.map((a, i) => {
              const s = stats[a.id];
              const fav = favorites.includes(a.id);
              const done = s != null && s.total > 0 && s.reviewed >= s.total;
              return (
                <li key={a.id} role="none" className={styles.row}>
                  <div
                    id={`area-opt-${a.id}`}
                    role="option"
                    aria-selected={a.id === current.id}
                    data-index={i}
                    data-active={i === clampedActive}
                    data-current={a.id === current.id}
                    onClick={() => pick(a.id)}
                    onMouseMove={() => setActive(i)}
                    className={styles.option}
                  >
                    <Check className={`${styles.check} size-4`} aria-hidden="true" />
                    <span className={styles.optionMain}>
                      <span className={styles.optionName}>{a.name}</span>
                      <span className={styles.optionProject}>{a.project}</span>
                      {s && (
                        <span
                          className={styles.bar}
                          role="img"
                          aria-label={`postęp ${s.reviewed} z ${s.total}`}
                        >
                          <span
                            className={styles.barFill}
                            style={{
                              width: `${Math.min(100, (s.reviewed / Math.max(1, s.total)) * 100)}%`,
                            }}
                          />
                        </span>
                      )}
                    </span>
                    {s && (
                      <span className={styles.optionStats}>
                        {done && (
                          <Check className="size-3.5 text-ok" aria-hidden="true" />
                        )}
                        {s.reviewed}/{s.total}
                      </span>
                    )}
                  </div>
                  {a.id !== 'local-photos' && (
                    <button
                      type="button"
                      tabIndex={i === clampedActive ? 0 : -1}
                      aria-pressed={fav}
                      aria-label={
                        fav
                          ? `Usuń ${a.name} z ulubionych`
                          : `Dodaj ${a.name} do ulubionych`
                      }
                      onClick={() => onToggleFavorite(a.id)}
                      className={styles.star}
                    >
                      <Star
                        className="size-4"
                        aria-hidden="true"
                        fill={fav ? 'currentColor' : 'none'}
                      />
                    </button>
                  )}
                </li>
              );
            })
          )}
        </ul>
        <p className={styles.hint}>
          <kbd>Alt</kbd>+<kbd>Enter</kbd> — ulubiony rejon,{' '}
          <kbd>Enter</kbd> — wybierz, <kbd>Esc</kbd> — zamknij
        </p>
      </dialog>
    </>
  );
}
