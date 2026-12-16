'use server';

import type { Photo } from '@/lib/inspection';
import {
  createClient,
  loadAreaPhotos,
  supabaseConfigured,
} from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Photos for one area, loaded lazily on area switch. Access stays behind the
// caller's session — RLS decides visibility.
export async function getAreaPhotos(
  areaId: string,
): Promise<Photo[] | { error: string }> {
  if (!supabaseConfigured() || !UUID_RE.test(areaId)) {
    return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'Brak autoryzacji. Zaloguj się ponownie.' };
  try {
    return await loadAreaPhotos(supabase, areaId);
  } catch {
    return { error: 'Nie udało się wczytać zdjęć rejonu. Spróbuj ponownie.' };
  }
}
