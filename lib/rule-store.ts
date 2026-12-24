// Server-side read of the effective rules for one project: org-wide version
// merged with the project-scoped one, strictly validated. Missing migration
// degrades to defaults; any other read error fails loudly — silently wrong
// thresholds are worse than an explicit failure.

import type { createClient } from './supabase';
import {
  defaults,
  resolveRules,
  validateOverrides,
  type Overrides,
  type Rules,
} from './rules';

type Client = Awaited<ReturnType<typeof createClient>>;

export async function loadRules(
  supabase: Client,
  projectId: string,
  organizationId: string,
): Promise<Rules> {
  const { data, error } = await supabase
    .from('current_rule_versions')
    .select('project_id, overrides')
    .eq('organization_id', organizationId)
    .or(`project_id.is.null,project_id.eq.${projectId}`);
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return defaults;
    throw new Error(error.message);
  }
  let global: Overrides = {};
  let project: Overrides = {};
  for (const row of data ?? []) {
    const ov = validateOverrides(row.overrides);
    if (!ov) throw new Error('invalid stored rule overrides');
    if (row.project_id == null) global = ov;
    else if (row.project_id === projectId) project = ov;
  }
  return resolveRules(global, project);
}
