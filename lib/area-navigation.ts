import type { Area } from './inspection';

type Entry = Pick<Area, 'id' | 'name' | 'project'>;

export function resolveArea<T extends Entry>(
  areas: T[],
  requested?: string | string[] | null,
): T | undefined {
  return areas.find((a) => a.id === requested) ?? areas[0];
}

function fold(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('ß', 'ss')
    .replaceAll('ł', 'l');
}

export function searchAreas<T extends Entry>(areas: T[], query: string): T[] {
  const words = fold(query).trim().split(/\s+/);
  return areas
    .filter((a) => {
      const text = fold(a.name + ' ' + a.project);
      return words.every((w) => text.includes(w));
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'pl', {
          numeric: true,
          sensitivity: 'base',
        }) || a.project.localeCompare(b.project, 'pl'),
    );
}

// ---------- per-account navigation preferences (localStorage) ----------

export type NavigationPrefs = {
  favorites: string[];
  recent: string[];
  lastPhoto: Record<string, string>;
};

export const EMPTY_PREFS: NavigationPrefs = {
  favorites: [],
  recent: [],
  lastPhoto: {},
};

export const NAV_STORAGE_KEY = 'kabelki.navigation.v1';
export const RECENT_MAX = 5;

// A linkable id is a plain slug/UUID — never a blob:, file: or other URL.
export function isLinkableId(id: unknown): id is string {
  return typeof id === 'string' && /^[\w-]{1,200}$/.test(id);
}

// Stored data is untrusted: drop non-strings, unknown area ids, duplicates
// and anything not linkable.
export function parsePrefs(
  value: unknown,
  validIds: ReadonlySet<string>,
): NavigationPrefs {
  const out: NavigationPrefs = { favorites: [], recent: [], lastPhoto: {} };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return out;
  }
  const v = value as Record<string, unknown>;
  for (const key of ['favorites', 'recent'] as const) {
    const list = v[key];
    if (Array.isArray(list)) {
      out[key] = [...new Set(list.filter((x): x is string => validIds.has(x as string)))];
    }
  }
  out.recent = out.recent.slice(0, RECENT_MAX);
  const last = v.lastPhoto;
  if (typeof last === 'object' && last !== null && !Array.isArray(last)) {
    for (const [areaId, photoId] of Object.entries(last)) {
      if (validIds.has(areaId) && isLinkableId(photoId)) {
        out.lastPhoto[areaId] = photoId;
      }
    }
  }
  return out;
}

export function updateRecent(prefs: NavigationPrefs, areaId: string): NavigationPrefs {
  return {
    ...prefs,
    recent: [areaId, ...prefs.recent.filter((id) => id !== areaId)].slice(0, RECENT_MAX),
  };
}

export function toggleFavorite(prefs: NavigationPrefs, areaId: string): NavigationPrefs {
  return {
    ...prefs,
    favorites: prefs.favorites.includes(areaId)
      ? prefs.favorites.filter((id) => id !== areaId)
      : [...prefs.favorites, areaId],
  };
}

export function rememberPhoto(
  prefs: NavigationPrefs,
  areaId: string,
  photoId: string,
): NavigationPrefs {
  return { ...prefs, lastPhoto: { ...prefs.lastPhoto, [areaId]: photoId } };
}

// Live review counters for already-loaded areas: a human decision wins over
// the stored review; AI verdicts never count.
export function reviewedCount(
  photos: { id: string; review?: { status: string } | null }[],
  decisions: Record<string, { status: string }>,
): number {
  return photos.reduce((n, p) => {
    const status = decisions[p.id]?.status ?? p.review?.status;
    return n + (status != null && status !== 'pending' ? 1 : 0);
  }, 0);
}

// Selection target: explicit URL id wins, then the remembered one, then the
// first loaded photo. Unknown ids never survive.
export function resolvePhotoId(
  photos: readonly { id: string }[],
  explicit: string | null | undefined,
  saved: string | undefined,
): string | null {
  return (
    [explicit, saved].find(
      (id) => !!id && photos.some((p) => p.id === id),
    ) ??
    photos[0]?.id ??
    null
  );
}
