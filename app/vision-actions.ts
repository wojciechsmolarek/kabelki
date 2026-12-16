'use server';

import {
  analyzeImage,
  listVisionModels,
  RouterError,
  type Suggestion,
  type VisionModel,
} from '@/lib/openrouter';
import { readPhoto } from '@/lib/photos';
import { createClient, supabaseConfigured } from '@/lib/supabase';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERR_AUTH = { error: 'Brak autoryzacji. Zaloguj się ponownie.' };
const ERR_GENERIC = { error: 'Operacja nie powiodła się. Spróbuj ponownie.' };

type VisionSetting = { modelId: string; freeOnly: boolean };

type Err = { error: string };

// Public model catalog — no secrets; fetched lazily when the panel opens.
export async function getModels(): Promise<VisionModel[] | Err> {
  try {
    return await listVisionModels();
  } catch (e) {
    if (e instanceof RouterError) return { error: e.message };
    return { error: 'Nie udało się pobrać listy modeli.' };
  }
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
    .select('model, body, verdict')
    .eq('photo_id', photoId)
    .maybeSingle();
  if (gErr) return ERR_GENERIC;

  return {
    setting: settingRow
      ? { modelId: settingRow.model_id, freeOnly: settingRow.free_only }
      : null,
    suggestion: sugRow
      ? { model: sugRow.model, text: sugRow.body, verdict: sugRow.verdict }
      : null,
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
    .select('area_id, areas!inner(projects!inner(organization_id))')
    .eq('id', photoId)
    .single();
  if (pErr || !photo) {
    return { error: 'Zdjęcie niedostępne lub nie istnieje.' };
  }
  const areaId = photo.area_id as string;
  const areas = photo.areas as unknown as
    | { projects: { organization_id: string } | null }
    | { projects: { organization_id: string } | null }[];
  const joined = Array.isArray(areas) ? areas[0] : areas;
  const organizationId = joined?.projects?.organization_id;
  if (!organizationId) return ERR_GENERIC;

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

  let suggestion: Suggestion;
  try {
    suggestion = await analyzeImage(blob, setting.model_id, setting.free_only);
  } catch (e) {
    if (e instanceof RouterError) return { error: e.message };
    return { error: 'Analiza AI nie powiodła się. Spróbuj ponownie.' };
  }

  const { error: uErr } = await supabase
    .from('photo_suggestions')
    .upsert(
      {
        photo_id: photoId,
        model: suggestion.model,
        body: suggestion.text,
        verdict: suggestion.verdict,
        analyzed_at: new Date().toISOString(),
      },
      { onConflict: 'photo_id' },
    );
  if (uErr) return { error: 'Nie udało się zapisać sugestii.' };
  return suggestion;
}

export interface BatchResult {
  processed: number;
  failed: number;
  remaining: number;
  total: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Batch pass over an area: analyzes up to `limit` photos that have no
// suggestion yet and stores each verdict. Resumable — the caller loops
// until remaining reaches 0; transient shared-pool 429s get one retry.
export async function analyzeAreaBatch(
  areaId: string,
  limit = 3,
): Promise<BatchResult | Err> {
  if (!supabaseConfigured() || !UUID_RE.test(areaId)) return ERR_GENERIC;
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
    .select('projects!inner(organization_id)')
    .eq('id', areaId)
    .single();
  if (aErr || !area) return ERR_GENERIC;
  const projects = area.projects as unknown as
    | { organization_id: string }
    | { organization_id: string }[]
    | null;
  const orgId = (Array.isArray(projects) ? projects[0] : projects)
    ?.organization_id;
  if (!orgId) return ERR_GENERIC;

  const { data: setting, error: vErr } = await supabase
    .from('vision_settings')
    .select('model_id, free_only')
    .eq('organization_id', orgId)
    .maybeSingle();
  if (vErr) return ERR_GENERIC;
  if (!setting) {
    return { error: 'Administrator nie wybrał jeszcze modelu AI.' };
  }

  const { data: photoRows, error: phErr } = await supabase
    .from('photos')
    .select('id')
    .eq('area_id', areaId)
    .order('id')
    .limit(2000);
  if (phErr) return ERR_GENERIC;
  const photoIds = (photoRows ?? []).map((p) => p.id as string);
  const total = photoIds.length;

  const done = new Set<string>();
  for (let i = 0; i < photoIds.length; i += 200) {
    const { data: sugRows } = await supabase
      .from('photo_suggestions')
      .select('photo_id')
      .in('photo_id', photoIds.slice(i, i + 200));
    for (const s of sugRows ?? []) done.add(s.photo_id as string);
  }
  const pending = photoIds.filter((id) => !done.has(id));
  const batch = pending.slice(0, Math.max(1, Math.min(10, limit)));

  let processed = 0;
  let failed = 0;
  for (const id of batch) {
    try {
      const blob = await readPhoto(supabase, id);
      if (!blob) {
        failed++;
        continue;
      }
      let suggestion: Suggestion;
      try {
        suggestion = await analyzeImage(
          blob,
          setting.model_id,
          setting.free_only,
        );
      } catch (e) {
        if (e instanceof RouterError && e.sharedPool) {
          await sleep(8000);
          suggestion = await analyzeImage(
            blob,
            setting.model_id,
            setting.free_only,
          );
        } else {
          throw e;
        }
      }
      const { error: uErr } = await supabase
        .from('photo_suggestions')
        .upsert(
          {
            photo_id: id,
            model: suggestion.model,
            body: suggestion.text,
            verdict: suggestion.verdict,
            analyzed_at: new Date().toISOString(),
          },
          { onConflict: 'photo_id' },
        );
      if (uErr) failed++;
      else processed++;
    } catch {
      failed++;
    }
  }

  return {
    processed,
    failed,
    remaining: pending.length - processed,
    total,
  };
}
