'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import {
  statusLabels,
  summarize,
  type Area,
  type Photo,
} from '@/lib/inspection';
import { defaults } from '@/lib/rules';
import { key as addressKey, streetOf } from '@/lib/matching';
import { aiOutdatedMeta, aiVerdictMeta, statusMeta, statusOf } from './queue';

function nrOf(area: Area, photo: Photo): number {
  const i = area.photos.indexOf(photo);
  return i >= 0 ? i + 1 : 0;
}

function formatStamp(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('pl-PL', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Europe/Berlin',
      });
}

function Row({ area, photo }: { area: Area; photo: Photo }) {
  const status = statusOf(photo);
  const meta = statusMeta[status];
  return (
    <tr className="border-b border-hairline align-top">
      <td className="py-2 pr-3 text-sm tabular-nums text-ink-soft">
        {nrOf(area, photo)}
      </td>
      <td className="py-2 pr-3 text-sm font-medium [overflow-wrap:anywhere]">
        {photo.address}
      </td>
      <td className="py-2 pr-3 text-sm text-ink-soft [overflow-wrap:anywhere]">
        {photo.category}
      </td>
      <td className="py-2 pr-3 text-sm">
        <span className={`flex items-center gap-1.5 font-medium ${meta.className}`}>
          <meta.Icon className="size-3.5 shrink-0" aria-hidden="true" />
          {statusLabels[status]}
        </span>
      </td>
      <td className={`py-2 pr-3 text-sm font-medium ${photo.aiVerdict ? (photo.aiOutdated ? aiOutdatedMeta.className : aiVerdictMeta[photo.aiVerdict].className) : 'text-ink-soft'}`}>
        {photo.aiVerdict ? (photo.aiOutdated ? aiOutdatedMeta.label : aiVerdictMeta[photo.aiVerdict].label) : '—'}
      </td>
      <td className="py-2 pr-3 text-sm text-ink-soft [overflow-wrap:anywhere]">
        {photo.review?.reviewer || photo.review?.reviewedAt
          ? [photo.review.reviewer, formatStamp(photo.review.reviewedAt)]
              .filter(Boolean)
              .join(' · ')
          : '—'}
      </td>
      <td className="py-2 text-sm text-ink-soft [overflow-wrap:anywhere]">
        {photo.review?.note || '—'}
      </td>
    </tr>
  );
}

function ItemList({ area, photos }: { area: Area; photos: Photo[] }) {
  return (
    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
      {photos.map((p) => (
        <li key={p.id}>
          <span className="text-ink-soft">{nrOf(area, p)}.</span>{' '}
          <span className="font-medium">{p.address}</span>{' '}
          <span className="text-ink-soft">· {p.category}</span>
          {p.review?.note && (
            <span className="text-ink-soft [overflow-wrap:anywhere]">
              {' '}— {p.review.note}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// Rule-driven manual checklist — only enabled requirements are shown.
function routeNotes(area: Area): string[] {
  const rules = area.rules ?? defaults;
  const notes = [
    `Przykrycie od wierzchu najwyższego pakietu do poziomu nawierzchni: standardowo minimum ${rules.lineCm} cm, wzdłuż drogi ${rules.alongRoadCm} cm, w poprzek ${rules.crossingCm} cm.`,
    `Zdjęcie co ${rules.depthEvery} m.`,
    `Zagęszczenie: co ${rules.compactionEvery} m.`,
    'Oba wymogi niezależnie od nawierzchni.',
    `Taśma ostrzegawcza: ${rules.tapeMin}–${rules.tapeMax} zdjęcia na 100 m.`,
  ];
  if (rules.markerIntervention || rules.markerEnds) {
    notes.push(
      `Sprawdź markery${rules.markerIntervention ? ' przy każdej ingerencji' : ''}${rules.markerIntervention && rules.markerEnds ? ' oraz' : ''}${rules.markerEnds ? ' na początku i końcu pakietu' : ''}.`,
    );
  }
  if (rules.activeHouse) {
    notes.push('Aktywny klient: rurka dokumentowana pod domem.');
  }
  if (rules.inactiveContext) {
    notes.push('Nieaktywny klient: zalecane zbliżenie wpinki i widok lokalizacyjny.');
  }
  if (rules.geolocation) {
    notes.push('Wymagana geolokalizacja zdjęć.');
  }
  notes.push(
    'Brak kilometrażu i statusu klientów w imporcie — ocena zdjęć nie potwierdza kompletności trasy ani przyłączy.',
  );
  return notes;
}

export function Report({
  area,
  demo,
  local,
  onBack,
}: {
  area: Area;
  demo: boolean;
  local: boolean;
  onBack: () => void;
}) {
  const summary = summarize(area.photos);
  const missing = area.photos.filter((p) => statusOf(p) === 'missing');
  const fixes = area.photos.filter((p) => statusOf(p) === 'fix');
  const clarifies = area.photos.filter((p) => statusOf(p) === 'clarify');
  const verified = area.photos.filter((p) => statusOf(p) === 'ok');
  const controllers = [
    ...new Set(
      area.photos.map((p) => p.review?.reviewer).filter(Boolean) as string[],
    ),
  ];
  const photoKeys = new Set(
    area.photos.map((p) => addressKey(streetOf(p.address))).filter(Boolean),
  );
  const generated = new Date().toLocaleString('pl-PL', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Berlin',
  });
  const modeLabel = demo
    ? 'Dane demonstracyjne (lokalne)'
    : local
      ? 'Pliki lokalne — zdjęcia nie zostały wysłane'
      : 'Podgląd roboczy';

  return (
    <div className="min-h-dvh bg-paper font-sans text-ink">
      <div className="no-print sticky top-0 z-10 border-b border-hairline bg-surface">
        <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-3 px-4">
          <button
            type="button"
            onClick={onBack}
            className="flex h-10 items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-sm hover:bg-paper"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Wróć
          </button>
          <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">
            Raport · {area.name}
          </span>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex h-10 items-center gap-1.5 rounded-md bg-cobalt px-3 text-sm font-medium text-white hover:bg-cobalt-ink"
          >
            <Printer className="size-4" aria-hidden="true" />
            Drukuj / PDF
          </button>
        </div>
      </div>

      <article className="mx-auto max-w-[900px] bg-surface px-4 py-8 sm:px-10">
        <header className="border-b-2 border-ink pb-4">
          <p className="text-[11px] font-medium uppercase tracking-widest text-ink-soft [overflow-wrap:anywhere]">
            {area.project}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            Kontrola zdjęć — {area.name}
          </h1>
          <p className="mt-2 text-xs text-ink-soft">
            Wygenerowano: {generated} · {modeLabel} ·{' '}
            {summary.complete
              ? 'Kontrola kompletna'
              : 'Wersja robocza — kontrola niekompletna'}
          </p>
        </header>

        <section className="mt-6">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wide">
            Podsumowanie
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-px rounded-md border border-hairline bg-hairline sm:grid-cols-5">
            {(
              [
                ['Do sprawdzenia', summary.counts.pending],
                ['Zgodne', summary.counts.ok],
                ['Do uzupełnienia', summary.counts.missing],
                ['Do poprawy', summary.counts.fix],
                ['Do wyjaśnienia', summary.counts.clarify],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="bg-surface px-3 py-2.5">
                <dt className="text-[11px] text-ink-soft">{label}</dt>
                <dd className="font-display text-xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-ink-soft">
            Skontrolowano {summary.reviewed} z {summary.total} zdjęć.
            {controllers.length > 0 &&
              ` Kontrolerzy: ${controllers.join(', ')}.`}
          </p>
        </section>

        {missing.length > 0 && (
          <section className="mt-6">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-danger">
              A · Do uzupełnienia ({missing.length})
            </h2>
            <ItemList area={area} photos={missing} />
          </section>
        )}

        {fixes.length > 0 && (
          <section className="mt-6">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-warn">
              B · Do poprawy ({fixes.length})
            </h2>
            <ItemList area={area} photos={fixes} />
          </section>
        )}

        {clarifies.length > 0 && (
          <section className="mt-6">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-info">
              Do wyjaśnienia ({clarifies.length})
            </h2>
            <ItemList area={area} photos={clarifies} />
          </section>
        )}

        {area.plan && area.plan.length > 0 && (
          <section className="mt-6">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide">
              Plan rejonu ({area.plan.length})
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {area.plan.map((p, i) => {
                const matched = photoKeys.has(
                  addressKey(streetOf(p.address)),
                );
                return (
                  <li key={i}>
                    <span className="font-medium">{p.address}</span>
                    <span className="text-ink-soft">
                      {p.color ? ` · ${p.color}` : ''}
                      {p.bundle ? ` · pakiet ${p.bundle}` : ''}
                      {' — '}
                      {matched ? 'dopasowane ze zdjęciem' : 'brak zdjęcia'}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {verified.length > 0 && (
          <section className="mt-6">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-ok">
              Zweryfikowane — zgodne ({verified.length})
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {verified.map((p) => (
                <li key={p.id}>
                  <span className="text-ink-soft">{nrOf(area, p)}.</span>{' '}
                  <span className="font-medium">{p.address}</span>{' '}
                  <span className="text-ink-soft">· {p.category}</span>
                  {(p.review?.reviewer || p.review?.reviewedAt) && (
                    <span className="text-ink-soft">
                      {' '}— sprawdził{' '}
                      {[p.review?.reviewer, formatStamp(p.review?.reviewedAt)]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-6">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wide">
            Kontrola trasy · do weryfikacji ręcznej
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-soft">
            {routeNotes(area).join(' ')}
          </p>
        </section>

        <section className="mt-6">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wide">
            Rejestr zdjęć
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left">
              <thead>
                <tr className="border-b-2 border-ink text-[11px] uppercase tracking-wide text-ink-soft">
                  <th className="py-2 pr-3 font-medium">Nr</th>
                  <th className="py-2 pr-3 font-medium">Adres</th>
                  <th className="py-2 pr-3 font-medium">Kategoria</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">AI</th>
                  <th className="py-2 pr-3 font-medium">Sprawdził</th>
                  <th className="py-2 font-medium">Uwaga</th>
                </tr>
              </thead>
              <tbody>
                {area.photos.map((p) => (
                  <Row key={p.id} area={area} photo={p} />
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="mt-8 border-t border-hairline pt-3 text-[11px] leading-5 text-ink-soft">
          <p className="mb-3 text-sm text-ink">
            Sporządził(a): ____________________________________ &nbsp; Data:
            ______________
          </p>
          Dokument roboczy generowany lokalnie w aplikacji Kabelki · Instatel.
          Nie stanowi protokołu odbioru ani dowodu wykonania.
          {demo && ' Zawiera wyłącznie dane demonstracyjne.'}
          {local &&
            ' Zawiera zdjęcia wybrane lokalnie — nie zostały wysłane.'}
        </footer>
      </article>
    </div>
  );
}
