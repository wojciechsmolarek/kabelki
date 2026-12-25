'use client';

import { ClipboardCheck, LoaderCircle, X } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import {
  states,
  topics,
  type Finding,
  type Topic,
} from '@/lib/completeness';
import { getDocumentation, type Documentation } from './completeness-actions';

const PAGE = 25;
const ORDER: (keyof typeof states)[] = [
  'empty',
  'review',
  'candidate',
  'unknown',
];

type Err = { error: string };
const isErr = (v: unknown): v is Err =>
  typeof v === 'object' && v !== null && 'error' in v;

const STATE_TONE: Record<keyof typeof states, string> = {
  empty: 'text-danger',
  review: 'text-amber-700',
  candidate: 'text-ink-soft',
  unknown: 'text-ink-soft',
};

function FindingRow({
  f,
  photos,
  topic,
}: {
  f: Finding;
  photos: string[];
  topic: Topic;
}) {
  const likely = f.photos.slice(0, f.matches);
  const rest = f.photos.slice(f.matches);
  const link = (i: number, evidence: boolean) => (
    <a
      key={i}
      href={`/photos/${photos[i]}`}
      target="_blank"
      rel="noreferrer"
      className={
        evidence
          ? 'font-medium text-cobalt underline underline-offset-2'
          : 'text-ink-soft underline underline-offset-2'
      }
    >
      {photos[i].slice(0, 8)}
      {evidence && <span className="text-ok"> (kandydat)</span>}
    </a>
  );
  return (
    <li className="grid gap-1 border-t border-hairline/60 py-2 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className={`font-medium ${STATE_TONE[f.state]}`}>
          {states[f.state]}
        </span>
        <span className="text-ink-soft">{topics[topic]}</span>
        <span className="text-[11px] text-ink-soft">fid {f.fid}</span>
      </div>
      {f.label && <p className="text-[12px]">{f.label}</p>}
      <p className="text-[11px] text-ink-soft">
        {topic === 'depth' || topic === 'compaction' || topic === 'tape'
          ? 'środek trasy'
          : 'położenie'}
        :{' '}
        {f.lat != null && f.lon != null
          ? `${f.lat.toFixed(6)}, ${f.lon.toFixed(6)}`
          : 'brak geometrii'}
        {f.from != null &&
          ` · odcinek ${f.from.toFixed(1)}–${f.to?.toFixed(1) ?? '?'} m`}
        {f.state !== 'unknown' && ` · dopasowania ${f.matches}/${f.required}`}
      </p>
      {f.photos.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[11px] text-ink-soft">
            Zdjęcia w pobliżu ({f.photos.length})
          </summary>
          <p className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[12px]">
            {likely.map((i) => link(i, true))}
            {rest.length > 0 && likely.length > 0 && <span aria-hidden="true">·</span>}
            {rest.map((i) => link(i, false))}
          </p>
        </details>
      )}
    </li>
  );
}

export function Completeness({
  projectId,
  name,
}: {
  projectId: string;
  name: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [topic, setTopic] = useState<Topic>('depth');
  const [doc, setDoc] = useState<Documentation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState<keyof typeof states | ''>('');
  const [shown, setShown] = useState(PAGE);

  const run = useCallback(
    async (t: Topic) => {
      setLoading(true);
      setError(null);
      setDoc(null);
      setShown(PAGE);
      try {
        const r = await getDocumentation(projectId, t);
        if (isErr(r)) setError(r.error);
        else setDoc(r);
      } catch {
        setError('Nie udało się ocenić kompletności.');
      } finally {
        setLoading(false);
      }
    },
    [projectId],
  );

  const open = () => {
    dialog.current?.showModal();
    if (!loading) void run(topic);
  };
  const switchTopic = (t: Topic) => {
    setTopic(t);
    setStateFilter('');
    void run(t);
  };

  const counts = ORDER.map(
    (s) => [s, doc?.findings.filter((f) => f.state === s).length ?? 0] as const,
  );
  const list = (doc?.findings ?? [])
    .filter((f) => !stateFilter || f.state === stateFilter)
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  const visible = list.slice(0, shown);

  return (
    <>
      <button
        type="button"
        onClick={open}
        title="Porównaj wymagane zdjęcia z dokumentacją całego projektu"
        className="flex h-11 items-center gap-1.5 rounded-md border border-cobalt px-3 text-sm font-medium text-cobalt hover:bg-cobalt-wash"
      >
        <ClipboardCheck className="size-4" aria-hidden="true" />
        Kompletność
      </button>
      <dialog
        ref={dialog}
        aria-label={`Kompletność dokumentacji — ${name}`}
        className="m-auto w-full max-w-2xl rounded-lg bg-surface p-5 text-ink backdrop:bg-ink/40"
        onClose={() => setStateFilter('')}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Kompletność dokumentacji</h2>
            <p className="text-[12px] text-ink-soft">{name}</p>
          </div>
          <button
            type="button"
            aria-label="Zamknij"
            onClick={() => dialog.current?.close()}
            className="rounded-md p-1 text-ink-soft hover:bg-paper"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-[12px] text-ink-soft" htmlFor="cmp-topic">
            Temat
          </label>
          <select
            id="cmp-topic"
            value={topic}
            disabled={loading}
            onChange={(e) => switchTopic(e.target.value as Topic)}
            className="h-9 rounded-md border border-hairline bg-paper px-2 text-sm"
          >
            {Object.entries(topics).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          {doc && (
            <p className="text-[11px] text-ink-soft">
              synchronizacja {new Date(doc.syncedAt).toLocaleString('pl-PL')} ·
              zdjęcia {doc.photos.length} · przeanalizowane {doc.analyzed} · bez
              GPS {doc.missingGps} · przykrycie co {doc.rules.depthEvery} m,
              zagęszczanie co {doc.rules.compactionEvery} m, taśma{' '}
              {doc.rules.tapeMin}–{doc.rules.tapeMax}/100 m
            </p>
          )}
        </div>

        {loading && (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft" role="status">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            Oceniam kompletność…
          </p>
        )}
        {error && (
          <div className="mt-4">
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
            <button
              type="button"
              onClick={() => void run(topic)}
              className="mt-2 h-9 rounded-md border border-cobalt px-3 text-sm font-medium text-cobalt hover:bg-cobalt-wash"
            >
              Spróbuj ponownie
            </button>
          </div>
        )}

        {doc && !loading && (
          <>
            <div className="mt-3 flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => {
                  setStateFilter('');
                  setShown(PAGE);
                }}
                className={`rounded-md border px-2 py-1 text-[11px] ${
                  stateFilter === ''
                    ? 'border-cobalt bg-cobalt-wash text-cobalt'
                    : 'border-hairline text-ink-soft hover:bg-paper'
                }`}
              >
                wszystkie {doc.findings.length}
              </button>
              {counts.map(([s, n]) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStateFilter(s);
                    setShown(PAGE);
                  }}
                  className={`rounded-md border px-2 py-1 text-[11px] ${
                    stateFilter === s
                      ? 'border-cobalt bg-cobalt-wash text-cobalt'
                      : 'border-hairline text-ink-soft hover:bg-paper'
                  }`}
                >
                  {states[s]} {n}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-4 text-ink-soft">
              Korytarz 5 m służy tylko do wyszukiwania, nie potwierdza
              przypisania. Kilometraż od początku pojedynczej trasy DeepUp.
              Krótsze końcówki bez oceny. Brak zdjęcia w pobliżu nie dowodzi
              braku prac. Kandydatów wskazuje kategoria DeepUp lub aktualna
              obserwacja AI, nie potwierdzenie treści. Status aktywności
              klienta jest nieznany. Wynik nie jest decyzją odbiorową.
            </p>
            <ul className="mt-2 max-h-[50vh] overflow-y-auto">
              {visible.map((f, i) => (
                <FindingRow
                  key={`${f.fid}-${f.topic}-${i}`}
                  f={f}
                  photos={doc.photos}
                  topic={topic}
                />
              ))}
              {visible.length === 0 && (
                <li className="py-3 text-sm text-ink-soft">
                  Brak punktów w tym filtrze.
                </li>
              )}
            </ul>
            {list.length > shown && (
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="mt-2 h-9 w-full rounded-md border border-hairline text-sm text-ink-soft hover:bg-paper"
              >
                Pokaż więcej ({list.length - shown})
              </button>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
