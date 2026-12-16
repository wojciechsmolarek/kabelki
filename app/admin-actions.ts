'use server';

import {
  deepupConfigured,
  DeepUpError,
  iterateWfs,
  listProjects,
} from '@/lib/deepup';
import { mapPhotoFeature, type MappedPhoto } from '@/lib/deepup-sync';
import { readPlan } from '@/lib/geopackage';
import { key as addressKey, streetOf } from '@/lib/matching';
import {
  downloadFile,
  listFiles,
  listProjects as listQfProjects,
  qfieldConfigured,
  QFieldError,
  type QFieldProject,
} from '@/lib/qfieldcloud';
import { createClient, supabaseConfigured } from '@/lib/supabase';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import proj4 from 'proj4';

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
  qfieldId: string | null;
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
    .select('deepup_id, qfield_project_id, projects(id, name)');
  const linked = new Map<
    string,
    { id: string; name: string; qfieldId: string | null }
  >();
  for (const l of links ?? []) {
    const proj = l.projects as unknown as
      | { id: string; name: string }
      | { id: string; name: string }[]
      | null;
    const p = Array.isArray(proj) ? proj[0] : proj;
    if (typeof l.deepup_id === 'string' && p) {
      linked.set(l.deepup_id, {
        id: p.id,
        name: p.name,
        qfieldId:
          typeof l.qfield_project_id === 'string' ? l.qfield_project_id : null,
      });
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
        qfieldId: l?.qfieldId ?? null,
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

// ---------------------------------------------------------------------------
// QFieldCloud — plan (Adressen layer) import
// ---------------------------------------------------------------------------

const UTM32 = '+proj=utm +zone=32 +datum=WGS84 +units=m +no_defs';

function lonLat(point: readonly [number, number] | null): string | null {
  if (!point) return null;
  const [lon, lat] = proj4(UTM32, 'EPSG:4326', [point[0], point[1]]);
  return Number.isFinite(lon) && Number.isFinite(lat)
    ? `SRID=4326;POINT(${lon} ${lat})`
    : null;
}

export async function listQfieldProjects(): Promise<
  { configured: boolean; projects: QFieldProject[] } | Err
> {
  const ctx = await userAndClient();
  if ('error' in ctx) return ctx;
  const { supabase } = ctx;
  if ((await adminOrgIds(supabase)).length === 0) return ERR_ADMIN;
  if (!qfieldConfigured()) return { configured: false, projects: [] };
  try {
    return { configured: true, projects: await listQfProjects() };
  } catch (e) {
    if (e instanceof QFieldError) return { error: e.message };
    return { error: 'Nie udało się pobrać projektów z QFieldCloud.' };
  }
}

export async function linkQfield(
  projectId: string,
  qfieldId: string,
): Promise<{ ok: true } | Err> {
  const ctx = await userAndClient();
  if ('error' in ctx) return ctx;
  const { supabase } = ctx;
  if (!UUID_RE.test(projectId) || !UUID_RE.test(qfieldId)) return ERR_GENERIC;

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
  if (!link) {
    return { error: 'Najpierw podłącz projekt DeepUp.' };
  }
  const { error } = await supabase
    .from('project_links')
    .update({ qfield_project_id: qfieldId })
    .eq('project_id', projectId);
  if (error) return { error: 'Nie udało się powiązać projektu QFieldCloud.' };
  return { ok: true };
}

export interface PlanSyncResult {
  ok: true;
  plan: number;
  matched: number;
}

// Downloads the linked project's GeoPackage, imports the Adressen layer into
// plan_addresses, then fills photos.expected_color by normalized address.
export async function syncPlan(projectId: string): Promise<PlanSyncResult | Err> {
  const ctx = await userAndClient();
  if ('error' in ctx) return ctx;
  const { supabase } = ctx;
  if (!UUID_RE.test(projectId)) return ERR_GENERIC;
  if (!qfieldConfigured()) {
    return { error: 'Integracja QFieldCloud nie jest skonfigurowana na serwerze.' };
  }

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
    .select('deepup_id, qfield_project_id')
    .eq('project_id', projectId)
    .maybeSingle();
  if (!link?.qfield_project_id) {
    return { error: 'Najpierw powiąż projekt z planem QFieldCloud.' };
  }
  const qfieldId = link.qfield_project_id;

  const { data: run } = await supabase
    .from('sync_runs')
    .insert({ project_id: projectId, source: 'qfieldcloud', status: 'running' })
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

  // The plan lives in the largest .gpkg of the project package; other files
  // (Denkmalbereiche etc.) never contain the Adressen layer.
  let plan: Awaited<ReturnType<typeof readPlan>> | null = null;
  try {
    const files = await listFiles(qfieldId);
    const candidates = files
      .filter((f) => f.name.toLowerCase().endsWith('.gpkg'))
      .sort((a, b) => b.size - a.size)
      .slice(0, 5);
    for (const f of candidates) {
      try {
        const buf = await downloadFile(qfieldId, f.name);
        const dir = await mkdtemp(join(tmpdir(), 'kabelki-plan-'));
        try {
          const file = join(dir, 'plan.gpkg');
          await writeFile(file, buf);
          const parsed = readPlan(file);
          if (parsed.length > 0) {
            plan = parsed;
            break;
          }
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      } catch {
        // This file is not the plan — try the next candidate.
      }
    }
  } catch (e) {
    await finish('error', {
      error: e instanceof QFieldError ? e.message : 'qfield_failed',
    });
    if (e instanceof QFieldError) return { error: e.message };
    return { error: 'Pobieranie planu z QFieldCloud nie powiodło się.' };
  }
  if (!plan) {
    await finish('error', { error: 'no_adressen_layer' });
    return { error: 'Nie znaleziono warstwy Adressen w pakiecie QField.' };
  }

  const { error: delErr } = await supabase
    .from('plan_addresses')
    .delete()
    .eq('project_id', projectId);
  if (delErr) {
    await finish('error', { error: 'plan_delete_failed' });
    return { error: 'Nie udało się odświeżyć planu.' };
  }
  const planRows = plan.map((p) => ({
    project_id: projectId,
    external_id: p.id,
    address: p.address,
    color_subduct: p.color,
    bundle: p.bundle,
    geom: lonLat(p.point),
  }));
  for (let i = 0; i < planRows.length; i += UPSERT_BATCH) {
    const { error } = await supabase
      .from('plan_addresses')
      .insert(planRows.slice(i, i + UPSERT_BATCH));
    if (error) {
      await finish('error', { error: 'plan_insert_failed', at: i });
      return { error: 'Nie udało się zapisać planu.' };
    }
  }

  // Match photos to plan rows by normalized street+number, fill expected_color.
  const { data: areaRows } = await supabase
    .from('areas')
    .select('id')
    .eq('project_id', projectId);
  const areaIds = (areaRows ?? []).map((a) => a.id as string);
  const planByKey = new Map<string, (typeof plan)[number]>();
  for (const p of plan) {
    for (const k of new Set([
      addressKey(p.address),
      addressKey(streetOf(p.address)),
    ])) {
      if (k && !planByKey.has(k)) planByKey.set(k, p);
    }
  }

  let matched = 0;
  const byColor = new Map<string | null, string[]>();
  const photoIds: string[] = [];
  for (let i = 0; i < areaIds.length; i += 100) {
    const chunk = areaIds.slice(i, i + 100);
    for (let from = 0; ; ) {
      const { data, error } = await supabase
        .from('photos')
        .select('id, address')
        .in('area_id', chunk)
        .range(from, from + 999);
      if (error) {
        await finish('error', { error: 'photos_read_failed' });
        return { error: 'Nie udało się odczytać zdjęć projektu.' };
      }
      if (!data || data.length === 0) break;
      for (const ph of data) {
        photoIds.push(ph.id as string);
        const planRow =
          planByKey.get(addressKey(streetOf(ph.address ?? ''))) ??
          planByKey.get(addressKey(ph.address ?? ''));
        if (planRow) {
          matched++;
          const k = planRow.color;
          const list = byColor.get(k) ?? [];
          list.push(ph.id as string);
          byColor.set(k, list);
        }
      }
      from += data.length;
    }
  }

  // Clear stale colors first, then write the matched ones in few bulk updates.
  for (let i = 0; i < photoIds.length; i += 400) {
    const { error } = await supabase
      .from('photos')
      .update({ expected_color: null })
      .in('id', photoIds.slice(i, i + 400));
    if (error) break;
  }
  for (const [color, ids] of byColor) {
    for (let i = 0; i < ids.length; i += 400) {
      const { error } = await supabase
        .from('photos')
        .update({ expected_color: color })
        .in('id', ids.slice(i, i + 400));
      if (error) {
        await finish('error', { error: 'photos_update_failed' });
        return { error: 'Plan zapisany, ale dopięcie kolorów do zdjęć nie powiodło się.' };
      }
    }
  }

  await finish('done', {
    plan: plan.length,
    matched,
    photos: photoIds.length,
  });
  return { ok: true, plan: plan.length, matched };
}
