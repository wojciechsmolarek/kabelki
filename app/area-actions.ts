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

// Review counters per area for the picker. security_invoker applies the
// caller's area/photo/review visibility, so no extra scoping is needed.
export async function getAreaProgress(): Promise<
  Record<string, { total: number; reviewed: number }> | { error: string }
> {
  if (!supabaseConfigured()) {
    return { error: 'Panel administracyjny wymaga konfiguracji Supabase.' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'Brak autoryzacji. Zaloguj się ponownie.' };

  const out: Record<string, { total: number; reviewed: number }> = {};
  let from = 0;
  for (;;) {
    const { data, error, count } = await supabase
      .from('area_progress')
      .select('area_id,total,reviewed', { count: 'exact' })
      .order('area_id')
      .range(from, from + 999);
    if (error) {
      if (error.code === '57014') {
        return { error: 'Przekroczono czas wczytywania postępu.' };
      }
      return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
    }
    const rows = data ?? [];
    if (!rows.length) break;
    for (const r of rows) {
      if (
        typeof r.area_id !== 'string' ||
        !Number.isInteger(r.total) ||
        !Number.isInteger(r.reviewed)
      ) {
        return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
      }
      out[r.area_id] = { total: r.total, reviewed: r.reviewed };
    }
    from += rows.length;
    if (count !== null && from >= count) break;
  }
  return out;
}
