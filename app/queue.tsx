'use client';
/* eslint-disable @next/next/no-img-element -- blob: URLs and local SVG plates cannot go through next/image optimization */

import { Circle, CircleAlert, CircleCheck, CircleHelp, FileImage, Search, Wrench } from 'lucide-react';
import { statusLabels, type Photo, type Status } from '@/lib/inspection';

export const statusMeta: Record<
  Status,
  { className: string; Icon: typeof Circle }
> = {
  pending: { className: 'text-ink-soft', Icon: Circle },
  ok: { className: 'text-ok', Icon: CircleCheck },
  missing: { className: 'text-danger', Icon: CircleAlert },
  fix: { className: 'text-warn', Icon: Wrench },
  clarify: { className: 'text-info', Icon: CircleHelp },
};

export function statusOf(photo: Photo): Status {
  return photo.review?.status ?? 'pending';
}

const filters: { value: Status | 'all'; label: string }[] = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'pending', label: 'Do sprawdzenia' },
  { value: 'ok', label: 'Zgodne' },
  { value: 'missing', label: 'Do uzupełnienia' },
  { value: 'fix', label: 'Do poprawy' },
  { value: 'clarify', label: 'Do wyjaśnienia' },
];

type QueuePhoto = Photo & { nr?: number };

export function Queue({
  photos,
  selectedId,
  onSelect,
  query,
  onQuery,
  filter,
  onFilter,
  synthetic,
}: {
  photos: QueuePhoto[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  query: string;
  onQuery: (q: string) => void;
  filter: Status | 'all';
  onFilter: (f: Status | 'all') => void;
  synthetic: boolean;
}) {
  return (
    <section
      aria-label="Kolejka zdjęć"
      className="flex min-h-0 flex-col border-b border-hairline bg-surface lg:h-full lg:border-b-0 lg:border-r"
    >
      <div className="grid gap-2 border-b border-hairline p-3">
        <label className="relative block">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Szukaj adresu lub kategorii…"
            aria-label="Szukaj w kolejce"
            className="h-11 w-full rounded-md border border-hairline bg-paper pl-9 pr-3 text-sm focus-visible:border-cobalt"
          />
        </label>
        <select
          value={filter}
          onChange={(e) => onFilter(e.target.value as Status | 'all')}
          aria-label="Filtruj po statusie"
          className="h-11 w-full rounded-md border border-hairline bg-paper px-3 text-sm focus-visible:border-cobalt"
        >
          {filters.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {photos.length === 0 && (
          <li className="p-4 text-sm text-ink-soft">
            Brak zdjęć dla wybranych filtrów.
          </li>
        )}
        {photos.map((photo) => {
          const status = statusOf(photo);
          const meta = statusMeta[status];
          const selected = photo.id === selectedId;
          return (
            <li key={photo.id}>
              <button
                type="button"
                onClick={() => onSelect(photo.id)}
                aria-current={selected}
                aria-label={`${photo.nr ? `nr ${photo.nr} · ` : ''}${photo.address}, ${photo.category}, ${statusLabels[status]}`}
                className={`flex min-h-14 w-full items-center gap-3 border-b border-hairline px-3 py-2 text-left transition-colors focus-visible:bg-cobalt-wash ${
                  selected ? 'bg-cobalt-wash' : 'hover:bg-paper'
                }`}
              >
                {synthetic ? (
                  <img
                    src={photo.src}
                    alt=""
                    className="size-11 shrink-0 rounded-md border border-hairline bg-stage object-cover"
                  />
                ) : (
                  <span className="grid size-11 shrink-0 place-items-center rounded-md border border-hairline bg-paper text-ink-soft">
                    <FileImage className="size-5" aria-hidden="true" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {photo.nr != null && (
                      <span className="mr-1 text-ink-soft">{photo.nr}.</span>
                    )}
                    {photo.address}
                  </span>
                  <span className="block truncate text-xs text-ink-soft">
                    {photo.category}
                  </span>
                </span>
                <span
                  className={`flex shrink-0 items-center gap-1 text-[11px] font-medium ${meta.className}`}
                >
                  <meta.Icon className="size-3.5" aria-hidden="true" />
                  <span className="hidden xl:inline">{statusLabels[status]}</span>
                  <span className="sr-only">{statusLabels[status]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
