'use server';

import { inspectDocumentation, topics, type Finding, type Topic } from '@/lib/completeness';
import { loadRules } from '@/lib/rule-store';
import type { Rules } from '@/lib/rules';
import { createClient, supabaseConfigured } from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Err = { error: string };
export type Documentation = {
  syncedAt: string;
  missingGps: number;
  analyzed: number;
  photos: string[];
  rules: Rules;
  findings: Finding[];
};

const KNOWN = [
  'Zsynchronizuj geometrię projektu',
  'Sprawdź synchronizację zdjęć',
  'Niespójna lokalizacja zdjęć',
  'Sprawdź długość trasy',
];

export async function getDocumentation(
  projectId: string,
  topic: Topic,
): Promise<Documentation | Err> {
  if (!UUID_RE.test(projectId) || !Object.hasOwn(topics, topic)) {
    return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
  }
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
  if (pErr || !project) {
    return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
  }

  // The security-definer RPC enforces can_review_area; a missing function
  // means migration 0012 has not been applied.
  const { data, error } = await supabase.rpc('documentation_input', {
    target: projectId,
  });
  if (error) {
    if (error.code === 'PGRST202') {
      return {
        error:
          'Ocena kompletności wymaga migracji 0012. Skontaktuj się z administratorem.',
      };
    }
    return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
  }

  let rules: Rules;
  try {
    rules = await loadRules(supabase, projectId, project.organization_id);
  } catch {
    return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
  }

  try {
    const r = inspectDocumentation(data, rules);
    return {
      ...r,
      rules,
      findings: r.findings.filter((f) => f.topic === topic),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (KNOWN.some((k) => msg.startsWith(k))) return { error: msg };
    return { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
  }
}
