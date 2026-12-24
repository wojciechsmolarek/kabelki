'use server';

import { createClient, supabaseConfigured } from '@/lib/supabase';
import {
  resolveRules,
  validateOverrides,
  type Overrides,
  type Rules,
} from '@/lib/rules';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Err = { error: string };
const ERR_GENERIC: Err = { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
const ERR_AUTH: Err = { error: 'Brak autoryzacji. Zaloguj się ponownie.' };
const ERR_ADMIN: Err = { error: 'Brak uprawnień administratora organizacji.' };

type ScopeRow = { version: number; overrides: Overrides };

export interface RuleConfig {
  organizationId: string;
  projectId: string;
  global: ScopeRow | null;
  project: ScopeRow | null;
  effective: Rules;
  history: {
    version: number;
    scope: 'org' | 'project';
    createdAt: string;
    overrides: Overrides;
  }[];
}

type Client = Awaited<ReturnType<typeof createClient>>;

async function adminOrgIds(supabase: Client): Promise<string[]> {
  const { data, error } = await supabase.rpc('my_admin_orgs');
  if (error || !Array.isArray(data)) return [];
  return data.filter(
    (v): v is string => typeof v === 'string' && UUID_RE.test(v),
  );
}

async function projectOrg(
  supabase: Client,
  projectId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('projects')
    .select('organization_id')
    .eq('id', projectId)
    .maybeSingle();
  return (data?.organization_id as string) ?? null;
}

// Current config + recent history for the rule editor of one project.
export async function getRuleConfig(
  projectId: string,
): Promise<RuleConfig | Err> {
  if (!supabaseConfigured() || !UUID_RE.test(projectId)) return ERR_GENERIC;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;

  const organizationId = await projectOrg(supabase, projectId);
  if (!organizationId) return ERR_GENERIC;
  if (!(await adminOrgIds(supabase)).includes(organizationId)) return ERR_ADMIN;

  // Two independent scoped queries — a busy org scope must never crowd out
  // the project scope's current version from the combined history.
  const cols = 'project_id, version, overrides, created_at';
  const [gRes, pRes] = await Promise.all([
    supabase
      .from('rule_versions')
      .select(cols)
      .eq('organization_id', organizationId)
      .is('project_id', null)
      .order('version', { ascending: false })
      .limit(15),
    supabase
      .from('rule_versions')
      .select(cols)
      .eq('organization_id', organizationId)
      .eq('project_id', projectId)
      .order('version', { ascending: false })
      .limit(15),
  ]);
  if (gRes.error || pRes.error) return ERR_GENERIC;

  const rows = [...(gRes.data ?? []), ...(pRes.data ?? [])]
    .filter((r) => validateOverrides(r.overrides))
    .sort((a, b) =>
      String(b.created_at).localeCompare(String(a.created_at)),
    );
  // Highest version per scope comes straight from each ordered query —
  // not from a timestamp sort of the merged history.
  const gTop = gRes.data?.[0];
  const pTop = pRes.data?.[0];
  return {
    organizationId,
    projectId,
    global:
      gTop && validateOverrides(gTop.overrides)
        ? { version: gTop.version, overrides: gTop.overrides }
        : null,
    project:
      pTop && validateOverrides(pTop.overrides)
        ? { version: pTop.version, overrides: pTop.overrides }
        : null,
    effective: resolveRules(
      (gTop && validateOverrides(gTop.overrides)
        ? gTop.overrides
        : {}) as Overrides,
      (pTop && validateOverrides(pTop.overrides)
        ? pTop.overrides
        : {}) as Overrides,
    ),
    history: rows.map((r) => ({
      version: r.version as number,
      scope: r.project_id == null ? 'org' : 'project',
      createdAt: r.created_at as string,
      overrides: r.overrides as Overrides,
    })),
  };
}

// Stores one new immutable version; the next version is computed server-side
// and must match what the caller saw (optimistic concurrency, backed by the
// sequential trigger + unique index in the DB).
export async function saveRuleOverrides(
  organizationId: string,
  projectId: string | null,
  overrides: Overrides,
  expectedVersion: number,
): Promise<{ ok: true; version: number } | Err> {
  if (
    !supabaseConfigured() ||
    !UUID_RE.test(organizationId) ||
    (projectId !== null && !UUID_RE.test(projectId)) ||
    !Number.isInteger(expectedVersion) ||
    expectedVersion < 0 ||
    validateOverrides(overrides) == null
  ) {
    return ERR_GENERIC;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;
  if (!(await adminOrgIds(supabase)).includes(organizationId)) {
    return ERR_ADMIN;
  }
  if (projectId !== null) {
    const org = await projectOrg(supabase, projectId);
    if (org !== organizationId) return ERR_GENERIC;
  }

  const scope = supabase
    .from('current_rule_versions')
    .select('version')
    .eq('organization_id', organizationId);
  const { data: current, error } =
    projectId === null
      ? await scope.is('project_id', null).maybeSingle()
      : await scope.eq('project_id', projectId).maybeSingle();
  if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
    return ERR_GENERIC;
  }
  if (error) {
    return { error: 'Reguły wymagają migracji 0011 w Supabase.' };
  }
  const currentVersion = (current?.version as number) ?? 0;
  if (currentVersion !== expectedVersion) {
    return { error: 'Reguły zmieniły się w międzyczasie — odśwież panel.' };
  }
  if (Object.keys(overrides).length === 0 && currentVersion === 0) {
    return { error: 'Brak zmian do zapisania.' };
  }

  const { error: iErr } = await supabase.from('rule_versions').insert({
    organization_id: organizationId,
    project_id: projectId,
    version: currentVersion + 1,
    overrides,
  });
  if (iErr) {
    if (iErr.code === '23505' || iErr.code === 'P0001') {
      return { error: 'Reguły zmieniły się w międzyczasie — odśwież panel.' };
    }
    return ERR_GENERIC;
  }
  return { ok: true, version: currentVersion + 1 };
}
