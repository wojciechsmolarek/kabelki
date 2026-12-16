import { getHostedPhoto } from './hosting';
import type { createClient } from './supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Reads a photo blob from the private `photos` bucket through RLS: the
// object_path lookup on public.photos is itself the permission check, and
// storage.objects policies only expose paths of accessible photos.
// Returns null for an invalid id, missing access or a disallowed type.
export async function readPhoto(
  client: Awaited<ReturnType<typeof createClient>>,
  id: string,
): Promise<Blob | null> {
  if (!UUID_RE.test(id)) return null;

  const { data: photo } = await client
    .from('photos')
    .select('object_path')
    .eq('id', id)
    .maybeSingle();
  if (!photo?.object_path || typeof photo.object_path !== 'string') return null;

  // Optional PHP backend: 'php:<sha256>' selects the external host; anything
  // malformed after the prefix fails inside getHostedPhoto (no fallback).
  if (photo.object_path.startsWith('php:')) {
    return getHostedPhoto(photo.object_path.slice(4));
  }

  const { data: file, error } = await client.storage
    .from('photos')
    .download(photo.object_path);
  if (error || !file) return null;

  if (!ALLOWED_TYPES.has(file.type)) return null;
  return file;
}
