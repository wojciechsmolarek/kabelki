'use server';

import { createHash } from 'node:crypto';
import { cacheState, needsAnalysis, parseObservations } from '@/lib/analysis';
import {
  analyzeImage,
  listVisionModels,
  RouterError,
  type Suggestion,
  type VisionModel,
} from '@/lib/openrouter';
import { photoPlan } from '@/lib/matching';
import { readPhoto } from '@/lib/photos';
import { loadRules } from '@/lib/rule-store';
import {
  createClient,
  loadProjectPlan,
  supabaseConfigured,
} from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERR_AUTH = { error: 'Brak autoryzacji. Zaloguj się ponownie.' };
const ERR_GENERIC = { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };

type VisionSetting = { modelId: string; freeOnly: boolean };

type Err = { error: string };

async function sha256(blob: Blob): Promise<string> {
  return createHash('sha256')
    .update(new Uint8Array(await blob.arrayBuffer()))
    .digest('hex');
}

// Single encoder for both upsert paths — every write carries the version,
// the parsed observations and the exact source identity the bytes were
// analyzed from.
function encodeRow(
  photoId: string,
  s: Suggestion,
  sourceModifiedAt: string | null,
  hash: string,
) {
  return {
    photo_id: photoId,
    model: s.model,
    body: s.text,
    verdict: s.verdict,
    analyzed_at: s.analyzedAt,
    analysis_version: s.version,
    observations: s.observations,
    source_modified_at: sourceModifiedAt,
    source_hash: hash,
  };
}

// Public model catalog — no secrets; fetched lazily when the panel opens.
export async function getModels(): Promise<VisionModel[] | Err> {
  try {
    return await listVisionModels();
  } catch (e) {
    if (e instanceof RouterError) return { error: e.message };
    return { error: 'Nie udało się pobrać listy modeli.' };
  }
}

// Org-level model settings for the admin panel — no photo context needed.
export async function getOrgVision(
  organizationId: string,
): Promise<{ setting: VisionSetting | null; configured: boolean } | Err> {
  if (!supabaseConfigured() || !UUID_RE.test(organizationId)) {
    return ERR_GENERIC;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;

  const { data: settingRow, error } = await supabase
    .from('vision_settings')
    .select('model_id, free_only')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) return ERR_GENERIC;
  return {
    setting: settingRow
      ? { modelId: settingRow.model_id, freeOnly: settingRow.free_only }
      : null,
    configured: Boolean(process.env.OPENROUTER_API_KEY),
  };
}

export async function getVision(
  organizationId: string,
  photoId: string,
): Promise<
  | { setting: VisionSetting | null; suggestion: Suggestion | null; configured: boolean }
  | Err
> {
  if (
    !supabaseConfigured() ||
    !UUID_RE.test(organizationId) ||
    !UUID_RE.test(photoId)
  ) {
    return ERR_GENERIC;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;

  const { data: settingRow, error: sErr } = await supabase
    .from('vision_settings')
    .select('model_id, free_only')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (sErr) return ERR_GENERIC;

  const { data: sugRow, error: gErr } = await supabase
    .from('photo_suggestions')
    .select(
      'model, body, verdict, analyzed_at, analysis_version, observations, source_modified_at, source_hash, photos!inner(source_modified_at)',
    )
    .eq('photo_id', photoId)
    .maybeSingle();
  if (gErr) {
    // 42703 = undefined column — the cache columns exist only after 0009;
    // without them no analysis may run or charge anything.
    if (gErr.code === '42703') {
      return {
        error: 'Analiza AI wymaga migracji 0009. Skontaktuj się z administratorem.',
      };
    }
    return ERR_GENERIC;
  }

  let suggestion: Suggestion | null = null;
  if (sugRow) {
    const photoJoin = sugRow.photos as unknown as
      | { source_modified_at: string | null }
      | { source_modified_at: string | null }[]
      | null;
    const joined = Array.isArray(photoJoin) ? photoJoin[0] : photoJoin;
    const cacheRow = {
      analysis_version: sugRow.analysis_version,
      source_modified_at: sugRow.source_modified_at,
      source_hash: sugRow.source_hash,
    };
    const observations = parseObservations(sugRow.observations);
    suggestion = {
      model: sugRow.model,
      text: sugRow.body,
      verdict: sugRow.verdict,
      observations,
      version: sugRow.analysis_version,
      analyzedAt: sugRow.analyzed_at,
      // Unparseable observations mean the stored result cannot be trusted as
      // current either — flag it like any other unverifiable cache entry.
      stale:
        !observations ||
        cacheState(cacheRow, joined?.source_modified_at ?? null) !== 'current',
    };
  }

  return {
    setting: settingRow
      ? { modelId: settingRow.model_id, freeOnly: settingRow.free_only }
      : null,
    suggestion,
    configured: Boolean(process.env.OPENROUTER_API_KEY),
  };
}

export async function setVision(
  organizationId: string,
  modelId: string,
  freeOnly: boolean,
): Promise<{ ok: true } | Err> {
  if (
    !supabaseConfigured() ||
    !UUID_RE.test(organizationId) ||
    typeof modelId !== 'string' ||
    modelId.length < 3 ||
    modelId.length > 180 ||
    typeof freeOnly !== 'boolean'
  ) {
    return ERR_GENERIC;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;

  // Org admin of exactly this organization?
  const { data: org } = await supabase
    .from('admin_organizations')
    .select('organization_id')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (!org) return { error: 'Brak uprawnień administratora tej organizacji.' };

  // Validate the exact model id and paid/free status against the live catalog.
  let models: VisionModel[];
  try {
    models = await listVisionModels();
  } catch (e) {
    return {
      error:
        e instanceof RouterError
          ? e.message
          : 'Nie udało się pobrać listy modeli.',
    };
  }
  const model = models.find((m) => m.id === modelId);
  if (!model) return { error: 'Nieznany model. Wybierz model z listy.' };
  if (freeOnly && !model.free) {
    return { error: 'Wybrany model jest płatny — odznacz „Tylko bezpłatne”.' };
  }

  const { error } = await supabase
    .from('vision_settings')
    .upsert(
      {
        organization_id: organizationId,
        model_id: model.id,
        // A free model is always stored as free_only — an unchecked box must
        // not silently enable future paid choices.
        free_only: freeOnly || model.free,
      },
      { onConflict: 'organization_id' },
    );
  if (error) return ERR_GENERIC;
  return { ok: true };
}

export async function analyzePhoto(
  photoId: string,
  expectedModel: string,
  expectedFreeOnly: boolean,
): Promise<Suggestion | Err> {
  if (!supabaseConfigured() || !UUID_RE.test(photoId)) return ERR_GENERIC;
  if (!process.env.OPENROUTER_API_KEY) {
    return { error: 'Analiza AI nie jest skonfigurowana.' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;

  // Photo -> area -> project -> organization, all behind RLS.
  const { data: photo, error: pErr } = await supabase
    .from('photos')
    .select(
      'area_id, category, address, source_modified_at, areas!inner(projects!inner(id, organization_id))',
    )
    .eq('id', photoId)
    .single();
  if (pErr || !photo) {
    return { error: 'Zdjęcie niedostępne lub nie istnieje.' };
  }
  const areaId = photo.area_id as string;
  const areas = photo.areas as unknown as
    | { projects: { id: string; organization_id: string } | null }
    | { projects: { id: string; organization_id: string } | null }[];
  const joined = Array.isArray(areas) ? areas[0] : areas;
  const organizationId = joined?.projects?.organization_id;
  const projectId = joined?.projects?.id;
  if (!organizationId || !projectId) return ERR_GENERIC;

  // Explicitly verify review rights for this exact area (never group role).
  const { data: reviewable } = await supabase
    .from('reviewable_areas')
    .select('id')
    .eq('id', areaId)
    .maybeSingle();
  if (!reviewable) {
    return { error: 'Brak uprawnień do analizy tego zdjęcia.' };
  }

  // Model is read from the persisted org settings, never from the client.
  const { data: setting, error: vErr } = await supabase
    .from('vision_settings')
    .select('model_id, free_only')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (vErr) return ERR_GENERIC;
  if (!setting) {
    return { error: 'Administrator nie wybrał jeszcze modelu AI.' };
  }
  if (
    setting.model_id !== expectedModel ||
    setting.free_only !== expectedFreeOnly
  ) {
    return {
      error: 'Ustawienia modelu zmieniły się — odśwież panel i spróbuj ponownie.',
    };
  }

  const blob = await readPhoto(supabase, photoId);
  if (!blob) return { error: 'Nie udało się odczytać zdjęcia.' };
  const hash = await sha256(blob);

  const plan = await loadProjectPlan(supabase, projectId);
  let rules;
  try {
    rules = await loadRules(supabase, projectId, organizationId);
  } catch {
    return { error: 'Nie udało się wczytać reguł projektu.' };
  }
  const match = photoPlan(plan, (photo.address as string) ?? '');
  const context = {
    category: (photo.category as string) ?? undefined,
    expectedColor: match?.color ?? undefined,
    bundle: match?.bundle ?? undefined,
    rules,
  };

  let suggestion: Suggestion;
  try {
    suggestion = await analyzeImage(
      blob,
      setting.model_id,
      setting.free_only,
      context,
    );
  } catch (e) {
    if (e instanceof RouterError) return { error: e.message };
    return { error: 'Analiza AI nie powiodła się. Spróbuj ponownie.' };
  }

  const { error: uErr } = await supabase
    .from('photo_suggestions')
    .upsert(
      encodeRow(
        photoId,
        suggestion,
        (photo.source_modified_at as string) ?? null,
        hash,
      ),
      { onConflict: 'photo_id' },
    );
  if (uErr) return { error: 'Nie udało się zapisać sugestii.' };
  return suggestion;
}

export interface BatchResult {
  processed: number;
  failed: number;
  existing: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One batch slice handed by the client: the ids come from the area's own
// photo list, so progress is finite and re-analysis cannot loop forever.
// Photos with an existing suggestion are skipped unless reanalyze is forced.
export async function analyzeAreaBatch(
  areaId: string,
  ids: string[],
  reanalyze: boolean,
  expectedModel: string,
  expectedFreeOnly: boolean,
): Promise<BatchResult | Err> {
  if (
    !supabaseConfigured() ||
    !UUID_RE.test(areaId) ||
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > 4 ||
    !ids.every((id) => typeof id === 'string' && UUID_RE.test(id)) ||
    typeof reanalyze !== 'boolean' ||
    typeof expectedModel !== 'string' ||
    typeof expectedFreeOnly !== 'boolean'
  ) {
    return ERR_GENERIC;
  }
  if (!process.env.OPENROUTER_API_KEY) {
    return { error: 'Analiza AI nie jest skonfigurowana.' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return ERR_AUTH;

  const { data: reviewable } = await supabase
    .from('reviewable_areas')
    .select('id')
    .eq('id', areaId)
    .maybeSingle();
  if (!reviewable) {
    return { error: 'Brak uprawnień do analizy tego rejonu.' };
  }

  const { data: area, error: aErr } = await supabase
    .from('areas')
    .select('projects!inner(id, organization_id)')
    .eq('id', areaId)
    .single();
  if (aErr || !area) return ERR_GENERIC;
  const projects = area.projects as unknown as
    | { id: string; organization_id: string }
    | { id: string; organization_id: string }[]
    | null;
  const project = Array.isArray(projects) ? projects[0] : projects;
  if (!project?.organization_id || !project.id) return ERR_GENERIC;

  const { data: setting, error: vErr } = await supabase
    .from('vision_settings')
    .select('model_id, free_only')
    .eq('organization_id', project.organization_id)
    .maybeSingle();
  if (vErr) return ERR_GENERIC;
  if (!setting) {
    return { error: 'Administrator nie wybrał jeszcze modelu AI.' };
  }
  // The client consented to exact model+price at slice start — refuse to run
  // a slice under different settings mid-run.
  if (
    setting.model_id !== expectedModel ||
    setting.free_only !== expectedFreeOnly
  ) {
    return {
      error: 'Ustawienia modelu zmieniły się — odśwież panel i spróbuj ponownie.',
    };
  }

  const { data: photoRows, error: phErr } = await supabase
    .from('photos')
    .select('id, category, address, source_modified_at')
    .eq('area_id', areaId)
    .in('id', ids);
  if (phErr) return ERR_GENERIC;
  const photos = photoRows ?? [];
  // Every requested id must resolve inside this area — otherwise the client
  // would see a false "done" for photos that were never attempted.
  if (photos.length !== ids.length) return ERR_GENERIC;

  // Suggestions for this batch only; a read failure aborts the batch rather
  // than risking duplicate paid analyses.
  const { data: sugRows, error: sgErr } = await supabase
    .from('photo_suggestions')
    .select('photo_id, analysis_version, source_modified_at, source_hash')
    .in('photo_id', photos.map((p) => p.id as string));
  if (sgErr) return ERR_GENERIC;
  const rowByPhoto = new Map(
    (sugRows ?? []).map((s) => [
      s.photo_id as string,
      {
        analysis_version: s.analysis_version,
        source_modified_at: s.source_modified_at,
        source_hash: s.source_hash,
      },
    ]),
  );

  // Cache reuse without a single extra download: legacy rows (no hash) and
  // rows whose non-null photo timestamp still matches are skipped outright.
  // A changed or missing timestamp only triggers one blob read — unchanged
  // bytes refresh the stored timestamp; changed bytes are analyzed once from
  // that same blob. Model or version changes alone never re-run anything.
  let existing = 0;
  // Bytes could not even be compared — these photos are neither "done" nor
  // free to re-analyze blindly, so they surface as failures.
  let comparisonFailures = 0;
  type Pending = {
    id: string;
    category: string | null;
    address: string | null;
    sourceModifiedAt: string | null;
    blob?: Blob;
    hash?: string;
  };
  const pending: Pending[] = [];
  for (const p of photos) {
    const id = p.id as string;
    const modified = (p.source_modified_at as string) ?? null;
    const row = rowByPhoto.get(id);
    if (reanalyze || !row) {
      pending.push({ id, category: p.category, address: p.address, sourceModifiedAt: modified });
      continue;
    }
    if (!row.source_hash) {
      existing++;
      continue;
    }
    if (modified != null && row.source_modified_at === modified) {
      existing++;
      continue;
    }
    // Timestamp changed or unknown — compare bytes once.
    const blob = await readPhoto(supabase, id);
    if (!blob) {
      comparisonFailures++;
      continue;
    }
    const hash = await sha256(blob);
    if (!needsAnalysis(row, hash, false)) {
      // Same bytes despite the timestamp change: refresh only the metadata,
      // conditional on the hash so a concurrent re-analysis is never clobbered.
      if (row.source_modified_at !== modified) {
        const { error: mErr } = await supabase
          .from('photo_suggestions')
          .update({ source_modified_at: modified })
          .eq('photo_id', id)
          .eq('source_hash', hash);
        if (mErr) {
          comparisonFailures++;
          continue;
        }
      }
      existing++;
    } else {
      pending.push({ id, category: p.category, address: p.address, sourceModifiedAt: modified, blob, hash });
    }
  }

  // Plan and rules are fetched once per non-empty batch, never per photo.
  const plan = pending.length
    ? await loadProjectPlan(supabase, project.id)
    : [];
  let rules;
  try {
    rules = pending.length
      ? await loadRules(supabase, project.id, project.organization_id)
      : undefined;
  } catch {
    return { error: 'Nie udało się wczytać reguł projektu.' };
  }

  const results = await Promise.all(
    pending.map(async (photo): Promise<'ok' | 'failed'> => {
      const id = photo.id;
      const match = photoPlan(plan, photo.address ?? '');
      const context = {
        category: photo.category ?? undefined,
        expectedColor: match?.color ?? undefined,
        bundle: match?.bundle ?? undefined,
        rules,
      };
      try {
        const blob = photo.blob ?? (await readPhoto(supabase, id));
        if (!blob) return 'failed';
        const hash = photo.hash ?? (await sha256(blob));
        let suggestion: Suggestion;
        try {
          suggestion = await analyzeImage(
            blob,
            setting.model_id,
            setting.free_only,
            context,
          );
        } catch (e) {
          if (e instanceof RouterError && e.sharedPool) {
            await sleep(8000);
            suggestion = await analyzeImage(
              blob,
              setting.model_id,
              setting.free_only,
              context,
            );
          } else {
            throw e;
          }
        }
        const { error: uErr } = await supabase
          .from('photo_suggestions')
          .upsert(encodeRow(id, suggestion, photo.sourceModifiedAt, hash), {
            onConflict: 'photo_id',
          });
        return uErr ? 'failed' : 'ok';
      } catch {
        return 'failed';
      }
    }),
  );
  const processed = results.filter((r) => r === 'ok').length;

  return {
    processed,
    failed: comparisonFailures + results.length - processed,
    existing,
  };
}
