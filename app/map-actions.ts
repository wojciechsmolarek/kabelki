'use server';

import { buildProjectMap, type ProjectMap } from '@/lib/documentation-map';
import { loadRules } from '@/lib/rule-store';
import { createClient, supabaseConfigured } from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERR_GENERIC = { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };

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

  // The security-definer RPC enforces reviewer access; a missing function
  // means migration 0014 has not been applied.
  const { data, error } = await supabase.rpc('documentation_map', {
    target: projectId,
  });
  if (error) {
    if (error.code === 'PGRST202') {
      return { error: 'Mapa wymaga migracji 0014.' };
    }
    return ERR_GENERIC;
  }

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
