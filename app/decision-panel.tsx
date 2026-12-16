'use client';

import { CircleAlert, CircleCheck, Info, LoaderCircle, Lock } from 'lucide-react';
import {
  statusLabels,
  type Check,
  type Decision,
  type Photo,
  type PlanEntry,
  type Status,
} from '@/lib/inspection';
import { statusMeta } from './queue';

const COLORS: Record<string, string> = {
  red: 'var(--color-duct-red)',
  green: 'var(--color-duct-green)',
  blue: 'var(--color-duct-blue)',
  yellow: 'var(--color-duct-yellow)',
  white: 'var(--color-duct-white)',
  grey: 'var(--color-duct-grey)',
  brown: 'var(--color-duct-brown)',
  violet: 'var(--color-duct-violet)',
  turquoise: 'var(--color-duct-turquoise)',
  black: 'var(--color-duct-black)',
  orange: 'var(--color-duct-orange)',
  pink: 'var(--color-duct-pink)',
};

function ColorChip({ code, label }: { code?: string; label: string }) {
  if (!code) {
    return (
      <div className="flex items-center justify-between border-b border-hairline py-1.5 text-sm">
        <span className="text-ink-soft">{label}</span>
        <span className="text-xs text-ink-soft">brak danych</span>
      </div>
    );
  }
  const base = code.trim().toLowerCase().replace(/[12]$/, '');
  const swatch = COLORS[base];
  return (
    <div className="flex items-center justify-between border-b border-hairline py-1.5 text-sm">
      <span className="text-ink-soft">{label}</span>
      <span className="flex items-center gap-2 font-medium">
        <span
          aria-hidden="true"
          className="inline-block size-4 rounded-full border border-ink/20"
          style={{ background: swatch ?? 'transparent' }}
        />
        {code}
      </span>
    </div>
  );
}

function CheckRow({ check }: { check: Check }) {
  const Icon =
    check.level === 'warning'
      ? CircleAlert
      : check.level === 'info'
        ? CircleCheck
        : Info;
  const tone =
    check.level === 'warning'
      ? 'text-warn'
      : check.level === 'info'
        ? 'text-ok'
        : 'text-ink-soft';
  return (
    <li className="flex items-start gap-2 py-1 text-[13px] leading-5">
      <Icon className={`mt-0.5 size-4 shrink-0 ${tone}`} aria-hidden="true" />
      <span>
        <span className="font-medium">{check.label}.</span>{' '}
        <span className="text-ink-soft">{check.detail}</span>
      </span>
    </li>
  );
}

const decisionOrder: Exclude<Status, 'pending'>[] = ['ok', 'missing', 'fix', 'clarify'];

export type Draft = { status?: Decision['status']; note: string };

export function DecisionPanel({
  photo,
  checks,
  plan,
  canReview,
  saving,
  error,
  imageFailed,
  imageLoaded,
  hint,
  draft,
  onDraft,
  onSave,
}: {
  photo: Photo;
  checks: Check[];
  plan?: PlanEntry | null;
  canReview: boolean;
  saving: boolean;
  error: string | null;
  imageFailed: boolean;
  imageLoaded: boolean;
  hint: string | null;
  draft: Draft;
  onDraft: (d: Draft) => void;
  onSave: (d: Decision) => void;
}) {
  const status = draft.status ?? photo.review?.status;
  const note = draft.note;
  const changed =
    draft.status !== undefined ||
    (draft.note !== '' && draft.note !== photo.review?.note);
  const okBlocked = imageFailed || !imageLoaded;
  const okBlockedReason = imageFailed
    ? 'zdjęcie niedostępne'
    : 'wczytywanie zdjęcia…';

  if (!canReview) {
    return (
      <section aria-label="Decyzja" className="flex min-h-0 flex-col bg-surface lg:h-full">
        <header className="flex items-center gap-2 border-b border-hairline px-4 py-3 text-sm font-medium text-ink-soft">
          <Lock className="size-4" aria-hidden="true" />
          Tylko podgląd
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <Comparison photo={photo} checks={checks} plan={plan} />
          {photo.review ? (
            <p className="mt-4 rounded-md border border-hairline bg-paper px-3 py-2 text-sm">
              <span className={`font-medium ${statusMeta[photo.review.status].className}`}>
                {statusLabels[photo.review.status]}
              </span>
              {photo.review.note && (
                <span className="mt-1 block text-ink-soft">{photo.review.note}</span>
              )}
            </p>
          ) : (
            <p className="mt-4 text-sm text-ink-soft">Brak decyzji.</p>
          )}
          <p className="mt-3 text-xs text-ink-soft">
            Twoja rola nie pozwala zapisywać decyzji dla tego rejonu.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Decyzja" className="flex min-h-0 flex-col bg-surface lg:h-full">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <Comparison photo={photo} checks={checks} plan={plan} />

        <fieldset className="mt-5" disabled={saving}>
          <legend className="text-xs font-medium uppercase tracking-wide text-ink-soft">
            Decyzja
          </legend>
          <div className="mt-2 grid gap-1.5">
            {decisionOrder.map((value) => {
              const meta = statusMeta[value];
              const blocked = saving || (value === 'ok' && okBlocked);
              return (
                <label
                  key={value}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 text-sm transition-colors ${
                    status === value
                      ? 'border-cobalt bg-cobalt-wash font-medium'
                      : 'border-hairline bg-surface hover:bg-paper'
                  } ${blocked ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <input
                    type="radio"
                    name="decision"
                    value={value}
                    checked={status === value}
                    disabled={blocked}
                    onChange={() => onDraft({ status: value, note })}
                    className="size-4 accent-cobalt"
                  />
                  <meta.Icon
                    className={`size-4 ${meta.className}`}
                    aria-hidden="true"
                  />
                  {statusLabels[value]}
                  {value === 'ok' && okBlocked && (
                    <span className="ml-auto text-[11px] text-ink-soft">
                      {okBlockedReason}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-4">
          <label
            htmlFor="note"
            className="text-xs font-medium uppercase tracking-wide text-ink-soft"
          >
            Uwaga
          </label>
          <textarea
            id="note"
            value={note}
            maxLength={2000}
            rows={3}
            disabled={saving}
            onChange={(e) => onDraft({ status: draft.status, note: e.target.value })}
            placeholder="Opcjonalna notatka do decyzji…"
            className="mt-1.5 w-full resize-y rounded-md border border-hairline bg-surface px-3 py-2 text-sm focus-visible:border-cobalt disabled:opacity-50"
          />
          <p className="mt-1 text-right text-[11px] text-ink-soft">
            {note.length}/2000
          </p>
        </div>
        {hint && <p className="mt-1 text-xs leading-5 text-ink-soft">{hint}</p>}
      </div>

      <div className="shrink-0 border-t border-hairline p-4">
        {error && (
          <p
            role="alert"
            className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={saving || !status || (status === 'ok' && okBlocked)}
          onClick={() => status && onSave({ status, note })}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-cobalt text-sm font-medium text-white transition-colors hover:bg-cobalt-ink disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving && (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          )}
          Zapisz i dalej
        </button>
        {!status && !photo.review && (
          <p className="mt-2 text-center text-[11px] text-ink-soft">
            Wybierz decyzję — zdjęcie bez decyzji pozostaje „Do sprawdzenia”.
          </p>
        )}
        {changed && photo.review && (
          <p className="mt-2 text-center text-[11px] text-ink-soft">
            Edytujesz istniejącą decyzję „{statusLabels[photo.review.status]}”.
          </p>
        )}
      </div>
    </section>
  );
}

function Comparison({
  photo,
  checks,
  plan,
}: {
  photo: Photo;
  checks: Check[];
  plan?: PlanEntry | null;
}) {
  const hasColors = photo.expectedColor != null || photo.observedColor != null;
  const hasDepth = photo.depthCm != null;
  return (
    <div>
      <h3 className="text-xs font-medium uppercase tracking-wide text-ink-soft">
        Porównanie z planem
      </h3>
      {plan && (
        <p className="mt-2 text-xs text-ink-soft">
          Plan: {plan.address}
          {plan.bundle ? ` · pakiet ${plan.bundle}` : ''}
          {plan.color ? ` · ${plan.color}` : ''}
        </p>
      )}
      {hasColors && (
        <div className="mt-2">
          <ColorChip label="Plan" code={photo.expectedColor} />
          <ColorChip label="Wykonanie" code={photo.observedColor} />
        </div>
      )}
      {hasDepth && (
        <div className="flex items-center justify-between border-b border-hairline py-1.5 text-sm">
          <span className="text-ink-soft">Głębokość</span>
          <span className="font-medium">
            {photo.depthCm} cm{photo.crossing != null && (
              <span className="ml-1 text-xs text-ink-soft">
                ({photo.crossing ? 'skrzyżowanie' : 'linia'})
              </span>
            )}
          </span>
        </div>
      )}
      {!hasColors && !hasDepth && (
        <p className="mt-2 text-sm text-ink-soft">Brak danych planowych.</p>
      )}
      {checks.length > 0 && (
        <ul className="mt-2 border-t border-hairline pt-1">
          {checks.map((c) => (
            <CheckRow key={c.label} check={c} />
          ))}
        </ul>
      )}
    </div>
  );
}
