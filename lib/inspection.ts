export const statusLabels = {
  pending: "Do sprawdzenia",
  ok: "Zgodne",
  missing: "Do uzupełnienia",
  fix: "Do poprawy",
  clarify: "Do wyjaśnienia",
} as const;

export type Status = keyof typeof statusLabels;
export type Decision = {
  status: Exclude<Status, "pending">;
  note: string;
  reviewer?: string;
  reviewedAt?: string;
};

export type AiVerdict = 'ok' | 'warn' | 'unclear';

import type { Observations } from './analysis';
import type { Rules } from './rules';

export type Photo = {
  id: string;
  address: string;
  category: string;
  capturedAt: string;
  src: string;
  source?: string;
  expectedColor?: string;
  observedColor?: string;
  depthCm?: number;
  crossing?: boolean;
  alongRoad?: boolean;
  review?: Decision;
  aiVerdict?: AiVerdict;
  aiObservations?: Observations;
  aiOutdated?: boolean;
  aiWarnings?: string[];
};

export type PlanEntry = {
  address: string;
  color: string | null;
  bundle: string | null;
};

export type Area = {
  id: string;
  project: string;
  name: string;
  photos: Photo[];
  canReview: boolean;
  organizationId?: string;
  projectId?: string;
  isAdmin?: boolean;
  plan?: PlanEntry[];
  rules?: Rules;
};

// Pilot rules apply to Roßleben only. A missing rule must not silently pass a check.
export type DepthRules = {
  lineCm: number;
  alongRoadCm: number;
  crossingCm: number;
};

export const rosslebenDepth: DepthRules = {
  lineCm: 40,
  alongRoadCm: 60,
  crossingCm: 80,
};

export function isDecision(value: unknown): value is Decision {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    typeof value.status === "string" &&
    value.status !== "pending" &&
    Object.hasOwn(statusLabels, value.status) &&
    "note" in value &&
    typeof value.note === "string" &&
    value.note.length <= 2000
  );
}

export type Check = {
  label: string;
  detail: string;
  level: "info" | "warning" | "unknown";
};

// Preserve the suffix: e.g. Red1 and Red2 are different microducts.
function subduct(value?: string) {
  const code = value?.trim().toLowerCase();
  return code && /^(red|green|blue|yellow|white|grey|brown|violet|turquoise|black|orange|pink)[12]$/.test(code)
    ? code
    : undefined;
}

export function checksFor(photo: Photo, rules?: DepthRules): Check[] {
  const checks: Check[] = [];
  if (photo.expectedColor != null || photo.observedColor != null) {
    const expected = subduct(photo.expectedColor);
    const observed = subduct(photo.observedColor);
    const label = "Kolor mikrorurki";
    if (!expected || !observed) {
      checks.push({ label, level: "unknown", detail: "Brak jednoznacznego kodu. Porównaj z planem." });
    } else if (expected !== observed) {
      checks.push({ label, level: "warning", detail: "Kod wykonania różni się od planu." });
    } else {
      checks.push({ label, level: "info", detail: "Kody są zgodne. Sprawdź kolor na zdjęciu." });
    }
  }
  if (photo.depthCm != null) {
    const label = "Głębokość wykopu";
    // A non-crossing trench is not automatically the standard line: without
    // alongRoad evidence there is no applicable threshold at all.
    const threshold = photo.crossing == null ? undefined
      : photo.crossing ? rules?.crossingCm
      : photo.alongRoad === true ? rules?.alongRoadCm
      : photo.alongRoad === false ? rules?.lineCm
      : undefined;
    if (!Number.isFinite(photo.depthCm) || photo.depthCm <= 0) {
      checks.push({ label, level: "unknown", detail: "Brak wiarygodnego pomiaru." });
    } else if (threshold == null || !Number.isFinite(threshold) || threshold <= 0) {
      checks.push({ label, level: "unknown", detail: "Sprawdź typ odcinka i próg projektu." });
    } else {
      const below = photo.depthCm < threshold;
      checks.push({
        label,
        level: below ? "warning" : "info",
        detail: `${photo.depthCm} cm ${below ? "poniżej progu" : "przy progu"} ${threshold} cm. Pomiar nie potwierdza przykrycia.`,
      });
    }
  }
  return checks;
}

export function summarize(photos: readonly Photo[]) {
  const counts: Record<Status, number> = { pending: 0, ok: 0, missing: 0, fix: 0, clarify: 0 };
  for (const photo of photos) counts[photo.review?.status ?? "pending"]++;
  return {
    counts,
    total: photos.length,
    reviewed: photos.length - counts.pending,
    complete: photos.length > 0 && counts.pending === 0,
  };
}
