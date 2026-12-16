'use server';

import {
  deepupConfigured,
  DeepUpError,
  iterateWfs,
  listProjects,
} from '@/lib/deepup';
import { mapPhotoFeature, type MappedPhoto } from '@/lib/deepup-sync';
import { createClient, supabaseConfigured } from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Err = { error: string };
const ERR_GENERIC: Err = { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };
const ERR_AUTH: Err = { error: 'Brak autoryzacji. Zaloguj się ponownie.' };
const ERR_ADMIN: Err = { error: 'Brak uprawnień administratora organizacji.' };
const ERR_NO_DEEPUP: Err = {
  error: 'Integracja DeepUp nie jest skonfigurowana na serwerze.',
};

const MAX_SYNC = 60000;
const UPSERT_BATCH = 500;

type Client = Awaited<ReturnType<typeof createClient>>;

async function userAndClient(): Promise<
  { supabase: Client; userId: string } | Err
> {
  if (!supabaseConfigured()) return ERR_GENERIC;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;
  return { supabase, userId: user.id };
}

async function adminOrgIds(supabase: Client): Promise<string[]> {
  const { data, error } = await supabase.rpc('my_admin_orgs');
  if (error || !Array.isArray(data)) return [];
  return data.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v));
}

export interface DiscoveredProject {
  deepupId: string;
  name: string;
  dataHash: string | null;
  linkedProjectId: string | null;
  linkedName: string | null;
}

export interface Discovery {
  orgs: { id: string; name: string }[];
  configured: boolean;
  projects: DiscoveredProject[];
}

// Manual project discovery — the admin presses the button, we list what the
// DeepUp API client can see and mark which are already linked.
export async function discoverProjects(): Promise<Discovery | Err> {
  const ctx = await userAndClient();
  if ('error' in ctx) return ctx;
  const { supabase } = ctx;

  const orgIds = await adminOrgIds(supabase);
  if (orgIds.length === 0) return ERR_ADMIN;

  const { data: orgRows } = await supabase
    .from('organizations')
    .select('id, name')
    .in('id', orgIds);
  const orgs = orgIds.map((id) => ({
    id,
    name: orgRows?.find((o) => o.id === id)?.name ?? id.slice(0, 8),
  }));

  if (!deepupConfigured()) {
    return { orgs, configured: false, projects: [] };
  }

  let remote: Awaited<ReturnType<typeof listProjects>>;
  try {
    remote = await listProjects();
  } catch (e) {
    if (e instanceof DeepUpError) return { error: e.message };
    return { error: 'Nie udało się pobrać listy projektów z DeepUp.' };
  }

  const { data: links } = await supabase
    .from('project_links')
    .select('deepup_id, projects(id, name)');
  const linked = new Map<string, { id: string; name: string }>();
  for (const l of links ?? []) {
    const proj = l.projects as unknown as
      | { id: string; name: string }
      | { id: string; name: string }[]
      | null;
    const p = Array.isArray(proj) ? proj[0] : proj;
    if (typeof l.deepup_id === 'string' && p) {
      linked.set(l.deepup_id, p);
    }
  }

  return {
    orgs,
    configured: true,
    projects: remote.map((p) => {
      const l = linked.get(p.deepupId);
      return {
        deepupId: p.deepupId,
        name: p.name,
        dataHash: p.dataHash,
        linkedProjectId: l?.id ?? null,
        linkedName: l?.name ?? null,
      };
    }),
  };
}

// Creates the local project + project_links row for a discovered DeepUp
// project. The name comes from a fresh server-side listing, never the client.
export async function linkProject(
  orgId: string,
  deepupId: string,
): Promise<{ ok: true; projectId: string } | Err> {
  const ctx = await userAndClient();
  if ('error' in ctx) return ctx;
  const { supabase } = ctx;
  if (!UUID_RE.test(orgId) || !UUID_RE.test(deepupId)) return ERR_GENERIC;
  if (!(await adminOrgIds(supabase)).includes(orgId)) return ERR_ADMIN;
  if (!deepupConfigured()) return ERR_NO_DEEPUP;

  let remote;
  try {
    remote = await listProjects();
  } catch (e) {
    if (e instanceof DeepUpError) return { error: e.message };
    return ERR_GENERIC;
  }
  const found = remote.find((p) => p.deepupId === deepupId);
  if (!found) {
    return { error: 'Projekt nie jest już widoczny w DeepUp. Odśwież listę.' };
  }

  const { data: dup } = await supabase
    .from('project_links')
    .select('project_id')
    .eq('deepup_id', deepupId)
    .maybeSingle();
  if (dup) return { error: 'Ten projekt DeepUp jest już podłączony.' };

  // Pre-generated id avoids INSERT ... RETURNING; select policies evaluate
  // parent foreign keys, but not requesting the row back keeps this path
  // independent of RETURNING semantics entirely.
  const projectId = crypto.randomUUID();
  const { error: pErr } = await supabase
    .from('projects')
    .insert({ id: projectId, organization_id: orgId, name: found.name });
  if (pErr) {
    return { error: 'Nie udało się utworzyć projektu.' };
  }

  const { error: lErr } = await supabase.from('project_links').insert({
    project_id: projectId,
    deepup_id: deepupId,
  });
  if (lErr) return { error: 'Projekt utworzony, ale linka nie zapisano.' };

  return { ok: true, projectId };
}

export interface SyncResult {
  ok: true;
  areas: number;
  photos: number;
}

// Pulls every photo_v1 feature of the linked project, groups them into
// street-level areas and upserts metadata rows. Binaries stay in DeepUp;
// object_path 'deepup:<fid>' resolves them on demand through readPhoto.
export async function syncPhotos(projectId: string): Promise<SyncResult | Err> {
  const ctx = await userAndClient();
  if ('error' in ctx) return ctx;
  const { supabase } = ctx;
  if (!UUID_RE.test(projectId)) return ERR_GENERIC;
  if (!deepupConfigured()) return ERR_NO_DEEPUP;

  const { data: project } = await supabase
    .from('projects')
    .select('id, organization_id')
    .eq('id', projectId)
    .maybeSingle();
  if (!project) return { error: 'Projekt nie istnieje lub jest niedostępny.' };
  if (!(await adminOrgIds(supabase)).includes(project.organization_id)) {
    return ERR_ADMIN;
  }

  const { data: link } = await supabase
    .from('project_links')
    .select('deepup_id')
    .eq('project_id', projectId)
    .maybeSingle();
  if (!link?.deepup_id) {
    return { error: 'Projekt nie jest połączony z DeepUp.' };
  }

  const { data: run } = await supabase
    .from('sync_runs')
    .insert({ project_id: projectId, source: 'deepup', status: 'running' })
    .select('id')
    .single();
  const runId = run?.id as string | undefined;
  const finish = async (status: string, stats: Record<string, unknown>) => {
    if (runId) {
      await supabase
        .from('sync_runs')
        .update({ status, stats, finished_at: new Date().toISOString() })
        .eq('id', runId);
    }
  };

  const mapped: MappedPhoto[] = [];
  try {
    for await (const features of iterateWfs('photo_v1', {
      projectId: link.deepup_id,
      pageSize: 2000,
    })) {
      for (const f of features) {
        const row = mapPhotoFeature(f);
        if (row) mapped.push(row);
        if (mapped.length >= MAX_SYNC) break;
      }
      if (mapped.length >= MAX_SYNC) break;
    }
  } catch (e) {
    await finish('error', {
      error: e instanceof DeepUpError ? e.message : 'sync_failed',
    });
    if (e instanceof DeepUpError) return { error: e.message };
    return { error: 'Synchronizacja DeepUp nie powiodła się.' };
  }

  // Group to areas; names are unique per project by areas_project_name_uidx.
  const areasByName = new Map<string, string>(); // name -> areaKey
  for (const m of mapped) areasByName.set(m.areaName, m.areaKey);
  const areaRows = [...areasByName.keys()].map((name) => ({
    project_id: projectId,
    name,
  }));

  if (areaRows.length > 0) {
    const { error: aErr } = await supabase
      .from('areas')
      .upsert(areaRows, { onConflict: 'project_id,name' });
    if (aErr) {
      await finish('error', { error: 'areas_upsert_failed' });
      return { error: 'Nie udało się zapisać rejonów.' };
    }
  }

  const { data: areaIds, error: aiErr } = await supabase
    .from('areas')
    .select('id, name')
    .eq('project_id', projectId);
  if (aiErr || !areaIds) {
    await finish('error', { error: 'areas_read_failed' });
    return { error: 'Nie udało się odczytać rejonów po zapisie.' };
  }
  const idByName = new Map(areaIds.map((a) => [a.name, a.id as string]));
  const nameByKey = new Map([...areasByName].map(([n, k]) => [k, n]));

  const photoRows = mapped
    .map((m) => {
      const areaId = idByName.get(nameByKey.get(m.areaKey) ?? '');
      if (!areaId) return null;
      return {
        area_id: areaId,
        address: m.address,
        category: m.category,
        captured_at: m.capturedAt,
        object_path: m.objectPath,
        source: m.source,
        external_id: m.externalId,
        device: m.device,
        source_modified_at: m.sourceModifiedAt,
        geom: m.geomWkt,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  for (let i = 0; i < photoRows.length; i += UPSERT_BATCH) {
    const { error } = await supabase
      .from('photos')
      .upsert(photoRows.slice(i, i + UPSERT_BATCH), {
        onConflict: 'object_path',
      });
    if (error) {
      await finish('error', { error: 'photos_upsert_failed', at: i });
      return { error: 'Nie udało się zapisać metadanych zdjęć.' };
    }
  }

  await finish('done', { areas: areaRows.length, photos: photoRows.length });
  return { ok: true, areas: areaRows.length, photos: photoRows.length };
}
