import { createHash } from 'node:crypto';

// Optional PHP hosting backend for photo objects. Objects live on a shared
// PHP host keyed by content sha256; Supabase rows reference them via
// object_path 'php:<64 lowercase hex>'.

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SHA256_RE = /^[0-9a-f]{64}$/;
const TIMEOUT_MS = 30_000;

function endpoint(): { url: string; token: string } | null {
  const raw = process.env.PHOTO_API_URL;
  const token = process.env.PHOTO_API_TOKEN;
  if (!raw || !token || token.length < 32) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (!url.pathname.endsWith('/index.php')) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return { url: url.toString(), token };
}

export async function getHostedPhoto(hash: string): Promise<Blob | null> {
  if (!SHA256_RE.test(hash)) return null;
  const ep = endpoint();
  if (!ep) return null;
  try {
    const res = await fetch(`${ep.url}?sha256=${hash}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${ep.token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 200) return null;
    const type = res.headers.get('content-type')?.split(';')[0].trim() ?? '';
    if (!ALLOWED_TYPES.has(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_BYTES) return null;
    if (createHash('sha256').update(buf).digest('hex') !== hash) return null;
    return new Blob([buf], { type });
  } catch {
    return null;
  }
}

// Server-only helper for future sync/upload paths. Returns the object_path
// value ('php:<sha256>') to store in photos.object_path.
export async function putHostedPhoto(file: Blob): Promise<string> {
  if (file.size === 0 || file.size > MAX_BYTES || !ALLOWED_TYPES.has(file.type)) {
    throw new Error('Nieobsługiwany plik (dozwolone JPEG/PNG/WEBP, maks. 25 MiB).');
  }
  const ep = endpoint();
  if (!ep) throw new Error('Hosting zdjęć nie jest skonfigurowany.');
  const buf = Buffer.from(await file.arrayBuffer());
  const hash = createHash('sha256').update(buf).digest('hex');

  const res = await fetch(ep.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ep.token}`,
      'Content-Type': file.type,
    },
    body: buf,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error('Wysyłanie zdjęcia na hosting nie powiodło się.');
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error('Nieprawidłowa odpowiedź hostingu zdjęć.');
  }
  const got =
    typeof body === 'object' && body !== null && 'sha256' in body
      ? String((body as { sha256: unknown }).sha256)
      : '';
  if (got !== hash) throw new Error('Odpowiedź hostingu nie zgadza się z sumą kontrolną.');
  return `php:${hash}`;
}
