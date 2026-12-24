// DeepUp API client — server only. Credentials come from env and are cached
// in process memory; the bearer token is valid for ~300 s, so we renew it
// with a safety margin. Never expose the token or secrets to the client.

export class DeepUpError extends Error {}

const DEFAULT_API = 'https://api.deepup.io';
const MAX_PHOTO_BYTES = 40 * 1024 * 1024;

function apiBase(): string {
  return (process.env.DEEPUP_API_URL ?? DEFAULT_API).replace(/\/+$/, '');
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function deepupConfigured(): boolean {
  return Boolean(
    process.env.DEEPUP_CLIENT_ID?.trim() &&
      process.env.DEEPUP_CLIENT_SECRET?.trim() &&
      (process.env.DEEPUP_TOKEN_URL ?? '').includes('://'),
  );
}

// ---------------------------------------------------------------------------
// OAuth client_credentials with in-memory cache
// ---------------------------------------------------------------------------

let cached: { token: string; expiresAt: number } | null = null;
let pending: Promise<string> | null = null;

async function requestToken(): Promise<string> {
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: process.env.DEEPUP_CLIENT_ID!.trim(),
    client_secret: process.env.DEEPUP_CLIENT_SECRET!.trim(),
  });
  let res: Response;
  try {
    res = await fetch(process.env.DEEPUP_TOKEN_URL!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new DeepUpError('Brak odpowiedzi serwera uwierzytelniania DeepUp.');
  }
  if (!res.ok) {
    throw new DeepUpError('Dane dostępowe DeepUp zostały odrzucone — sprawdź konfigurację.');
  }
  const json: unknown = await res.json();
  if (!record(json) || typeof json.access_token !== 'string' || !json.access_token) {
    throw new DeepUpError('DeepUp nie zwrócił tokenu.');
  }
  const ttl = typeof json.expires_in === 'number' ? json.expires_in : 240;
  cached = { token: json.access_token, expiresAt: Date.now() + Math.max(30, ttl - 60) * 1000 };
  return cached.token;
}

export function resetTokenCache() {
  cached = null;
  pending = null;
}

export async function accessToken(): Promise<string> {
  if (!deepupConfigured()) {
    throw new DeepUpError('Integracja DeepUp nie jest skonfigurowana na serwerze.');
  }
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  // Serialize concurrent refresh so a burst of requests shares one token call.
  pending ??= requestToken().finally(() => {
    pending = null;
  });
  return pending;
}

// ---------------------------------------------------------------------------
// WFS (GeoServer, GeoJSON output)
// ---------------------------------------------------------------------------

export interface WfsFeature {
  id: string;
  geometry: unknown;
  properties: Record<string, unknown>;
}

export interface WfsPage {
  features: WfsFeature[];
  numberMatched: number | null;
  numberReturned: number;
}

function asFeature(value: unknown): WfsFeature | null {
  if (!record(value) || !record(value.properties)) return null;
  return {
    id: typeof value.id === 'string' ? value.id : '',
    geometry: value.geometry ?? null,
    properties: value.properties,
  };
}

export async function fetchWfsPage(
  typeName: string,
  options: { projectId?: string; count?: number; startIndex?: number } = {},
): Promise<WfsPage> {
  const params = new URLSearchParams({
    request: 'GetFeature',
    typeNames: `deepup:${typeName}`,
    outputformat: 'JSON',
    count: String(options.count ?? 2000),
  });
  if (options.startIndex) params.set('startIndex', String(options.startIndex));
  if (options.projectId) params.set('projectIds', options.projectId);
  // project_boundary discovery has no fid column; every other layer does,
  // and unsorted pages are known to repeat rows across page boundaries.
  if (typeName !== 'project_boundary') params.set('sortBy', 'fid');

  const token = await accessToken();
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/layer/v1?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new DeepUpError('Brak odpowiedzi API DeepUp. Spróbuj ponownie.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new DeepUpError('DeepUp odrzucił żądanie — sprawdź uprawnienia klienta API.');
  }
  if (!res.ok) throw new DeepUpError('DeepUp nie obsłużył zapytania WFS.');
  const json: unknown = await res.json();
  if (!record(json) || !Array.isArray(json.features)) {
    throw new DeepUpError('DeepUp zwrócił nieoczekiwaną odpowiedź WFS.');
  }
  // numberReturned is contractually the feature count on every paged layer;
  // accept a wrong or missing count before parsing and a truncated page
  // would pass through iterateWfs silently.
  if (
    typeName !== 'project_boundary' &&
    (!Number.isInteger(json.numberReturned) ||
      json.numberReturned !== json.features.length)
  ) {
    throw new DeepUpError('Nieprawidłowe numberReturned.');
  }
  const features = json.features.flatMap((f) => {
    const parsed = asFeature(f);
    return parsed ? [parsed] : [];
  });
  return {
    features,
    numberMatched:
      typeof json.numberMatched === 'number' ? json.numberMatched : null,
    numberReturned:
      typeof json.numberReturned === 'number'
        ? json.numberReturned
        : features.length,
  };
}

// Pages through a whole layer, failing closed on every inconsistency:
// unstable or missing numberMatched, short/empty pages before the declared
// count, overruns, foreign project rows and duplicate or missing fids. A
// silently truncated or duplicated import is worse than no import at all.
export async function* iterateWfs(
  typeName: string,
  options: { projectId?: string; pageSize?: number } = {},
): AsyncGenerator<WfsFeature[]> {
  const pageSize = options.pageSize ?? 2000;
  let startIndex = 0;
  let matched: number | null = null;
  const seen = new Set<string>();
  for (;;) {
    const page = await fetchWfsPage(typeName, {
      projectId: options.projectId,
      count: pageSize,
      startIndex,
    });
    if (
      page.numberMatched == null ||
      !Number.isInteger(page.numberMatched) ||
      page.numberMatched < 0
    ) {
      throw new DeepUpError('DeepUp zwrócił nieprawidłową liczbę obiektów warstwy.');
    }
    if (matched == null) matched = page.numberMatched;
    else if (page.numberMatched !== matched) {
      throw new DeepUpError('Liczba obiektów DeepUp zmieniła się w trakcie pobierania. Spróbuj ponownie.');
    }
    if (page.numberReturned !== page.features.length) {
      throw new DeepUpError('DeepUp zwrócił niezgodną liczbę obiektów na stronie.');
    }
    if (startIndex + page.features.length > matched) {
      throw new DeepUpError('DeepUp zwrócił więcej obiektów niż deklarowano.');
    }
    if (page.features.length === 0) {
      if (startIndex < matched) {
        throw new DeepUpError('Pobieranie DeepUp zakończyło się przedwcześnie.');
      }
      return;
    }
    for (const f of page.features) {
      if (options.projectId && f.properties.project_id !== options.projectId) {
        throw new DeepUpError('DeepUp zwrócił obiekt obcego projektu.');
      }
      const fid = f.properties.fid;
      if (typeof fid !== 'string' || !fid) {
        throw new DeepUpError('Obiekt DeepUp nie ma identyfikatora fid.');
      }
      if (seen.has(fid)) {
        throw new DeepUpError('DeepUp zwrócił zduplikowane obiekty — import przerwany.');
      }
      seen.add(fid);
    }
    yield page.features;
    startIndex += page.features.length;
    if (startIndex >= matched) return;
    // Short page before the declared count: keep paging until exactly
    // numberMatched rows — never stop early on the page size alone.
  }
}

// ---------------------------------------------------------------------------
// Project discovery — project_boundary carries id, name, utm zone and hash.
// ---------------------------------------------------------------------------

export interface DeepUpProject {
  deepupId: string;
  name: string;
  utmZone: number | null;
  dataHash: string | null;
}

export async function listProjects(): Promise<DeepUpProject[]> {
  const page = await fetchWfsPage('project_boundary', { count: 500 });
  const out: DeepUpProject[] = [];
  for (const f of page.features) {
    const p = f.properties;
    if (typeof p.project_id !== 'string' || !p.project_id) continue;
    out.push({
      deepupId: p.project_id,
      name:
        typeof p.project_name === 'string' && p.project_name
          ? p.project_name
          : p.project_id,
      utmZone: typeof p.utm_zone === 'number' ? p.utm_zone : null,
      dataHash: typeof p.data_hash === 'string' ? p.data_hash : null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Photo binaries
// ---------------------------------------------------------------------------

const FID_RE = /^[0-9a-f-]{16,64}$/i;

export async function fetchPhoto(fid: string): Promise<Blob | null> {
  if (!FID_RE.test(fid)) return null;
  const token = await accessToken();
  let res: Response;
  try {
    res = await fetch(`${apiBase()}/photo/v1/${encodeURIComponent(fid)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new DeepUpError('Brak odpowiedzi DeepUp przy pobieraniu zdjęcia.');
  }
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) {
    throw new DeepUpError('DeepUp odrzucił pobieranie zdjęcia.');
  }
  if (!res.ok) throw new DeepUpError('DeepUp nie zwrócił zdjęcia.');
  const type = res.headers.get('content-type')?.split(';')[0].trim() ?? '';
  if (!type.startsWith('image/')) return null;
  const size = Number(res.headers.get('content-length') ?? 0);
  if (size > MAX_PHOTO_BYTES) return null;
  const blob = await res.blob();
  return blob.size > MAX_PHOTO_BYTES ? null : blob;
}
