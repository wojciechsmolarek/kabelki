'use server';

import { addFlag, type Flags } from '@/lib/dashboard';
import { createClient, supabaseConfigured } from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERR_GENERIC = { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };

export async function getFlags(
  projectId: string,
): Promise<{ flags: Record<string, Flags> } | { error: string }> {
  if (!UUID_RE.test(projectId)) return ERR_GENERIC;
  if (!supabaseConfigured()) {
    return { error: 'Panel administracyjny wymaga konfiguracji Supabase.' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'Brak autoryzacji. Zaloguj się ponownie.' };

  try {
    const flags: Record<string, Flags> = {};
    let from = 0;
    for (;;) {
      const { data, error } = await supabase
        .from('reviews')
        .select('photo_id,decision,photos!inner(area_id,areas!inner(project_id))')
        .eq('photos.areas.project_id', projectId)
        .neq('decision', 'ok')
        .order('photo_id')
        .range(from, from + 999);
      if (error || !data) throw new Error();
      if (!data.length) break;
      for (const raw of data) {
        const r = raw as unknown as {
          photo_id: string;
          decision: string;
          photos: { area_id: string; areas: { project_id: string } };
        };
        if (
          r.photos.areas.project_id !== projectId ||
          !UUID_RE.test(r.photo_id) ||
          !UUID_RE.test(r.photos.area_id)
        )
          throw new Error();
        addFlag(flags, r.photos.area_id, r.photo_id, r.decision);
      }
      from += data.length;
    }
    return { flags };
  } catch {
    return ERR_GENERIC;
  }
}
