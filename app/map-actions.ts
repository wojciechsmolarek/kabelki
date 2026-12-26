'use server';

import { buildProjectMap, type ProjectMap } from '@/lib/documentation-map';
import { loadRules } from '@/lib/rule-store';
import { createClient, supabaseConfigured } from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERR_GENERIC = { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };

function mapError(code?: string) {
  if (code === 'PGRST202') return { error: 'Mapa wymaga migracji 0015.' };
  if (code === '57014') {
    return { error: 'Przekroczono czas wczytywania mapy.' };
  }
  return ERR_GENERIC;
}

export async function getProjectMap(
  projectId: string,
): Promise<ProjectMap | { error: string }> {
  if (!UUID_RE.test(projectId)) return ERR_GENERIC;
  if (!supabaseConfigured()) {
    return { error: 'Panel administracyjny wymaga konfiguracji Supabase.' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'Brak autoryzacji. Zaloguj się ponownie.' };

  const { data: project, error: pErr } = await supabase
    .from('projects')
    .select('organization_id')
    .eq('id', projectId)
    .maybeSingle();
  if (pErr || !project) return ERR_GENERIC;

  // Two separate statements keep each inside the PostgREST statement
  // budget; revisions prove both parts came from the same snapshot.
  // A missing function means migration 0015 has not been applied.
  const fetchPart = (part: 'inspection' | 'drawing') =>
    supabase.rpc('documentation_map_part', { target: projectId, part });
  const inspection = await fetchPart('inspection');
  if (inspection.error || !inspection.data?.inspection)
    return mapError(inspection.error?.code);
  const drawing = await fetchPart('drawing');
  if (
    drawing.error ||
    !drawing.data?.drawing ||
    !drawing.data?.locations
  )
    return mapError(drawing.error?.code);
  if (
    typeof inspection.data.revision !== 'string' ||
    inspection.data.revision !== drawing.data.revision
  )
    return {
      error:
        'Dane projektu zmieniły się podczas wczytywania mapy. Spróbuj ponownie.',
    };
  const data = {
    inspection: inspection.data.inspection,
    drawing: drawing.data.drawing,
    locations: drawing.data.locations,
  };

  let rules;
  try {
    rules = await loadRules(supabase, projectId, project.organization_id);
  } catch {
    return ERR_GENERIC;
  }

  try {
    return buildProjectMap(data, rules);
  } catch {
    return ERR_GENERIC;
  }
}
