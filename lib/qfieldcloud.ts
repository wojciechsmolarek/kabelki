// Minimal QFieldCloud REST client — token auth, project/file discovery and
// package download. Credentials come from server env only.

export class QFieldError extends Error {}

export interface QFieldProject {
  id: string;
  name: string;
  owner: string;
}

export interface QFieldFile {
  name: string;
  size: number;
}

const base = 'https://app.qfield.cloud';

let cachedToken: string | null = null;

async function token(): Promise<string> {
  if (cachedToken) return cachedToken;
  const username = process.env.QFIELDCLOUD_USERNAME?.trim();
  const password = process.env.QFIELDCLOUD_PASSWORD?.trim();
  if (!username || !password) {
    throw new QFieldError('Brak danych dostępowych QFieldCloud na serwerze.');
  }
  const r = await fetch(`${base}/api/v1/auth/login/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new QFieldError('Logowanie do QFieldCloud nie powiodło się.');
  const body: unknown = await r.json();
  const t =
    typeof body === 'object' && body !== null && 'token' in body
      ? String(body.token)
      : '';
  if (!t) throw new QFieldError('QFieldCloud nie zwrócił tokenu.');
  cachedToken = t;
  return t;
}

async function request(path: string, retry = true): Promise<Response> {
  const r = await fetch(`${base}/api/v1/${path}`, {
    headers: { Authorization: `token ${await token()}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  });
  if (r.status === 401 || r.status === 403) {
    if (retry) {
      cachedToken = null;
      return request(path, false);
    }
    throw new QFieldError('QFieldCloud odrzucił dostęp — sprawdź uprawnienia.');
  }
  if (!r.ok) throw new QFieldError(`QFieldCloud zwrócił błąd ${r.status}.`);
  return r;
}

export function qfieldConfigured(): boolean {
  return Boolean(
    process.env.QFIELDCLOUD_USERNAME?.trim() &&
      process.env.QFIELDCLOUD_PASSWORD?.trim(),
  );
}

function rowsOf(body: unknown, key: string): Record<string, unknown>[] {
  const rows = Array.isArray(body)
    ? body
    : typeof body === 'object' &&
        body !== null &&
        Array.isArray((body as Record<string, unknown>)[key])
      ? ((body as Record<string, unknown>)[key] as unknown[])
      : [];
  return rows.filter(
    (r): r is Record<string, unknown> => typeof r === 'object' && r !== null,
  );
}

export async function listProjects(): Promise<QFieldProject[]> {
  const r = await request('projects/');
  return rowsOf(await r.json(), 'results')
    .map((o) => ({
      id: String(o.id ?? ''),
      name: String(o.name ?? ''),
      owner: String(o.owner ?? ''),
    }))
    .filter((p) => p.id && p.name);
}

export async function listFiles(projectId: string): Promise<QFieldFile[]> {
  const r = await request(`files/${projectId}/`);
  return rowsOf(await r.json(), 'files')
    .map((o) => ({ name: String(o.name ?? ''), size: Number(o.size ?? 0) }))
    .filter((f) => f.name);
}

export async function downloadFile(
  projectId: string,
  name: string,
): Promise<Buffer> {
  const r = await request(
    `files/${projectId}/${encodeURIComponent(name)}`,
  );
  return Buffer.from(await r.arrayBuffer());
}
