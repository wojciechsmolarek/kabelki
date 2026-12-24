import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { cacheState, parseObservations } from '@/lib/analysis';
import { resolveRules, validateOverrides, type Overrides } from '@/lib/rules';
import type { Area, Decision, Photo, PlanEntry } from '@/lib/inspection';
import { key as addressKey, streetOf } from '@/lib/matching';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export function supabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(SUPABASE_URL!, SUPABASE_KEY!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot write cookies; session refresh is a no-op there.
        }
      },
    },
  });
}

const PAGE = 1000;

type Builder<T> = PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}> & {
  range: (from: number, to: number) => Builder<T>;
};

// PostgREST may cap a page below PAGE; always advance by the rows actually
// returned and stop only on an empty page.
async function paginate<T>(build: () => Builder<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; ) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw Object.assign(new Error(error.message), error);
    if (!data || data.length === 0) return rows;
    rows.push(...data);
    from += data.length;
  }
}

// Large tables: learn the count up front, then fetch every page in parallel
// instead of ~16 sequential round-trips.
async function paginateFast<T>(
  build: () => Builder<T>,
  count: () => PromiseLike<{
    count: number | null;
    error: { message: string } | null;
  }>,
): Promise<T[]> {
  const { count: total } = await count();
  if (total == null || total <= PAGE) return paginate(build);
  const results = await Promise.all(
    Array.from({ length: Math.ceil(total / PAGE) }, (_, i) =>
      build().range(i * PAGE, i * PAGE + PAGE - 1),
    ),
  );
  const rows: T[] = [];
  for (const r of results) {
    if (r.error) throw new Error(r.error.message);
    rows.push(...(r.data ?? []));
  }
  return rows;
}

const PHOTO_COLS =
  'id, area_id, address, category, captured_at, expected_color, observed_color, depth_cm, crossing, source, source_modified_at';

interface SuggestionRow {
  photo_id: string;
  verdict: 'ok' | 'warn' | 'unclear' | null;
  analysis_version: number | null;
  observations: unknown;
  source_modified_at: string | null;
  source_hash: string | null;
}

interface ProfileRow {
  user_id: string;
  email: string;
}

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

function decoratePhotos(
  photoRows: PhotoRow[],
  reviewRows: ReviewRow[],
  suggestionRows: SuggestionRow[],
  emailByUser: Map<string, string>,
): Photo[] {
  const suggestionByPhoto = new Map(
    suggestionRows.map((r) => [r.photo_id, r] as const),
  );
  const reviewByPhoto = new Map<string, Decision>(
    reviewRows.map((r) => [
      r.photo_id,
      {
        status: r.decision,
        note: r.note ?? '',
        reviewer: emailByUser.get(r.reviewer_id),
        reviewedAt: r.updated_at,
      },
    ]),
  );
  return photoRows.map((p) => {
    const sug = suggestionByPhoto.get(p.id);
    const observations = sug
      ? (parseObservations(sug.observations) ?? undefined)
      : undefined;
    // Stale, legacy and unparseable rows stay visible but are flagged — an
    // outdated verdict must never present as a clean green read.
    const outdated = sug
      ? !observations ||
        cacheState(sug, p.source_modified_at ?? null) !== 'current'
      : false;
    return {
      id: p.id,
      address: p.address ?? '',
      category: p.category ?? '',
      capturedAt: p.captured_at ?? '',
      src: `/photos/${p.id}`,
      source: p.source ?? undefined,
      expectedColor: p.expected_color ?? undefined,
      observedColor: p.observed_color ?? undefined,
      depthCm: p.depth_cm ?? undefined,
      crossing: p.crossing ?? undefined,
      review: reviewByPhoto.get(p.id),
      // Legacy rows predate the verdict column — surface them as unclear
      // rather than letting them vanish into "no analysis".
      aiVerdict: sug ? (sug.verdict ?? 'unclear') : undefined,
      aiObservations: observations,
      aiOutdated: outdated || undefined,
    };
  });
}

// Photos (with reviews + AI verdicts) for a single area — loaded lazily when
// the user opens that area, instead of pulling ~16k rows up front.
export async function loadAreaPhotos(
  supabase: SupabaseClient,
  areaId: string,
): Promise<Photo[]> {
  const [photoRows, reviewRows, suggestionRows, profileRes] = await Promise.all([
    paginateFast<PhotoRow>(
      () =>
        supabase
          .from('photos')
          .select(PHOTO_COLS)
          .eq('area_id', areaId)
          .order('id') as unknown as Builder<PhotoRow>,
      () =>
        supabase
          .from('photos')
          .select('id', { count: 'exact', head: true })
          .eq('area_id', areaId) as unknown as PromiseLike<{
          count: number | null;
          error: { message: string } | null;
        }>,
    ),
    paginate<ReviewRow>(
      () =>
        supabase
          .from('reviews')
          .select('photo_id, reviewer_id, decision, note, updated_at, photos!inner(area_id)')
          .eq('photos.area_id', areaId)
          .order('photo_id') as unknown as Builder<ReviewRow>,
    ),
    paginate<SuggestionRow>(
      () =>
        supabase
          .from('photo_suggestions')
          // '*' rather than explicit cache columns: on a database still at
          // 0008 the explicit list would error the whole query and lock
          // reviewers out; missing keys simply parse as absent here.
          .select('*, photos!inner(area_id)')
          .eq('photos.area_id', areaId)
          .order('photo_id') as unknown as Builder<SuggestionRow>,
    ),
    supabase.rpc('org_member_profiles') as unknown as Promise<{
      data: ProfileRow[] | null;
    }>,
  ]);
  const emailByUser = new Map(
    (profileRes.data ?? []).map((r) => [r.user_id, r.email] as const),
  );
  return decoratePhotos(photoRows, reviewRows, suggestionRows, emailByUser);
}

// Full QField plan for one project, under RLS. Ordering by id keeps
// pagination deterministic; fetched per batch in vision actions, never cached.
export async function loadProjectPlan(
  supabase: SupabaseClient,
  projectId: string,
): Promise<PlanEntry[]> {
  const rows = await paginate<{
    address: string;
    color_subduct: string | null;
    bundle: string | null;
  }>(
    () =>
      supabase
        .from('plan_addresses')
        .select('address, color_subduct, bundle')
        .eq('project_id', projectId)
        .order('id') as unknown as Builder<{
        address: string;
        color_subduct: string | null;
        bundle: string | null;
      }>,
  );
  return rows.map((r) => ({
    address: r.address,
    color: r.color_subduct,
    bundle: r.bundle,
  }));
}

interface AreaRow {
  id: string;
  name: string;
  projects: { id: string; name: string; organization_id: string } | null;
}

interface PhotoRow {
  id: string;
  area_id: string;
  address: string | null;
  category: string | null;
  captured_at: string | null;
  expected_color: string | null;
  observed_color: string | null;
  depth_cm: number | null;
  crossing: boolean | null;
  source: string | null;
  source_modified_at: string | null;
}

interface ReviewRow {
  photo_id: string;
  reviewer_id: string;
  decision: Decision['status'];
  note: string | null;
  updated_at: string;
}

export async function loadAreas(): Promise<Area[]> {
  const supabase = await createClient();

  const [areaRows, reviewableRows, adminRows] = await Promise.all([
    paginate<AreaRow>(() =>
      supabase
        .from('areas')
        .select('id, name, projects(id, name, organization_id)')
        .order('id') as unknown as Builder<AreaRow>,
    ),
    paginate<{ id: string }>(() =>
      supabase
        .from('reviewable_areas')
        .select('id')
        .order('id') as unknown as Builder<{ id: string }>,
    ),
    paginate<{ organization_id: string }>(() =>
      supabase
        .from('admin_organizations')
        .select('organization_id')
        .order('organization_id') as unknown as Builder<{ organization_id: string }>,
    ),
  ]);

  const reviewable = new Set(reviewableRows.map((r) => r.id));
  const adminOf = new Set(adminRows.map((r) => r.organization_id));

  const projectIds = [
    ...new Set(
      areaRows
        .map((a) => a.projects?.id)
        .filter((id): id is string => typeof id === 'string'),
    ),
  ];
  const planRows = projectIds.length
    ? await paginate<{
        project_id: string;
        address: string;
        color_subduct: string | null;
        bundle: string | null;
      }>(
        () =>
          supabase
            .from('plan_addresses')
            .select('project_id, address, color_subduct, bundle')
            .in('project_id', projectIds)
            .order('address') as unknown as Builder<{
            project_id: string;
            address: string;
            color_subduct: string | null;
            bundle: string | null;
          }>,
      )
    : [];
  // Effective rules per project: org-wide version + project version, one
  // batch read for all organizations involved. A read failure degrades to
  // defaults rather than locking reviewers out of their photos.
  const orgIds = [
    ...new Set(
      areaRows
        .map((a) => a.projects?.organization_id)
        .filter((id): id is string => typeof id === 'string'),
    ),
  ];
  const globalOv = new Map<string, Overrides>();
  const projectOv = new Map<string, Overrides>();
  const missingRulesTable = (e: unknown) =>
    typeof e === 'object' &&
    e !== null &&
    'code' in e &&
    ((e as { code?: string }).code === '42P01' ||
      (e as { code?: string }).code === 'PGRST205');
  let ruleRows: {
    organization_id: string;
    project_id: string | null;
    overrides: unknown;
  }[] = [];
  try {
    ruleRows = orgIds.length
      ? await paginate<{
          organization_id: string;
          project_id: string | null;
          overrides: unknown;
        }>(
          () =>
            supabase
              .from('current_rule_versions')
              .select('organization_id, project_id, overrides')
              .in('organization_id', orgIds)
              .order('id') as unknown as Builder<{
              organization_id: string;
              project_id: string | null;
              overrides: unknown;
            }>,
        )
      : [];
    for (const r of ruleRows) {
      const ov = validateOverrides(r.overrides);
      if (!ov) throw new Error('invalid stored rule overrides');
      if (r.project_id == null) globalOv.set(r.organization_id, ov);
      else projectOv.set(r.project_id, ov);
    }
  } catch (e) {
    // Only a missing/refreshing schema degrades to defaults — every other
    // failure must surface instead of silently applying wrong thresholds.
    if (!missingRulesTable(e)) throw e;
  }

  const planByProject = new Map<string, PlanEntry[]>();
  for (const r of planRows) {
    const list = planByProject.get(r.project_id) ?? [];
    list.push({ address: r.address, color: r.color_subduct, bundle: r.bundle });
    planByProject.set(r.project_id, list);
  }

  return areaRows.map((a) => {
    const street = addressKey(a.name.split(',')[0] ?? '');
    const plan = (planByProject.get(a.projects?.id ?? '') ?? []).filter((p) =>
      street ? addressKey(streetOf(p.address)).startsWith(street) : false,
    );
    return {
      id: a.id,
      project: a.projects?.name ?? '',
      name: a.name,
      canReview: reviewable.has(a.id),
      organizationId: a.projects?.organization_id,
      projectId: a.projects?.id,
      isAdmin:
        a.projects?.organization_id != null &&
        adminOf.has(a.projects.organization_id),
      plan,
      rules: resolveRules(
        globalOv.get(a.projects?.organization_id ?? '') ?? {},
        projectOv.get(a.projects?.id ?? '') ?? {},
      ),
      photos: [],
    };
  });
}
