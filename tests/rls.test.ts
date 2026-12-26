// In-memory smoke test for supabase/migrations/0001_foundation.sql and
// 0002_vision.sql.
// PGlite cannot load PostGIS, so the migration is patched: the geometry
// column becomes text and the GiST index is skipped. Everything else —
// tables, helpers, RLS policies, the trigger, grants and the storage
// policy — runs verbatim against a real PostgreSQL (WASM).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const db = new PGlite();

const U = {
  admin: '11111111-1111-1111-1111-111111111111',
  ctrl: '22222222-2222-2222-2222-222222222222',
  ctrl2: '66666666-6666-6666-6666-666666666666',
  grp: '33333333-3333-3333-3333-333333333333',
  other: '44444444-4444-4444-4444-444444444444',
  nobody: '55555555-5555-5555-5555-555555555555',
};
const ORG1 = 'aaaaaaa1-0000-0000-0000-000000000001';
const ORG2 = 'aaaaaaa2-0000-0000-0000-000000000002';
const G1 = 'bbbbbbb1-0000-0000-0000-000000000001';
const P1 = 'ccccccc1-0000-0000-0000-000000000001';
const P2 = 'ccccccc2-0000-0000-0000-000000000002';
const P3 = 'ccccccc3-0000-0000-0000-000000000003';
const A1 = 'ddddddd1-0000-0000-0000-000000000001';
const A2 = 'ddddddd2-0000-0000-0000-000000000002';
const A3 = 'ddddddd3-0000-0000-0000-000000000003';
const A4 = 'ddddddd4-0000-0000-0000-000000000004';
const PH1 = 'eeeeeee1-0000-0000-0000-000000000001';
const PH2 = 'eeeeeee2-0000-0000-0000-000000000002';
const PH3 = 'eeeeeee3-0000-0000-0000-000000000003';
const PH4 = 'eeeeeee4-0000-0000-0000-000000000004';
const PH5 = 'eeeeeee5-0000-0000-0000-000000000005';

type Row = Record<string, unknown>;
const q = async (sql: string) => (await db.query<Row>(sql)).rows;
const ids = (rows: Row[]) =>
  rows.map((r) => String(r.id ?? r.photo_id ?? r.name)).sort();

async function asUser<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`reset role; select set_config('kabelki.uid','${uid}',false); set role authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role; reset kabelki.uid;");
  }
}

async function denied(fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return false;
  } catch {
    return true;
  }
}

before(async () => {
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid
      language sql stable as $$ select nullif(current_setting('kabelki.uid', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
    create table storage.objects (bucket_id text not null, name text not null);
    alter table storage.objects enable row level security;
    create role authenticated;
    create role anon;
  `);

  const sql = readFileSync(
    join(import.meta.dirname, '..', 'supabase', 'migrations', '0001_foundation.sql'),
    'utf8',
  )
    .replace(
      'create extension if not exists postgis with schema extensions;',
      'create schema if not exists extensions;',
    )
    .replace(/extensions\.geometry\(MultiPolygon,\s*4326\)/, 'text')
    .replace(/create index areas_boundary_gix.*\n/, '');
  await db.exec(sql);

  const sql2 = readFileSync(
    join(import.meta.dirname, '..', 'supabase', 'migrations', '0002_vision.sql'),
    'utf8',
  );
  await db.exec(sql2);

  const sql3 = readFileSync(
    join(import.meta.dirname, '..', 'supabase', 'migrations', '0003_deepup.sql'),
    'utf8',
  )
    .replace(/extensions\.geometry\(Point,\s*4326\)/, 'text')
    .replace(/create index photos_geom_gix.*\n/, '');
  await db.exec(sql3);

  const sql4 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0004_returning_policies.sql',
    ),
    'utf8',
  );
  await db.exec(sql4);

  const sql5 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0005_photo_update_policy.sql',
    ),
    'utf8',
  );
  await db.exec(sql5);

  const sql6 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0006_reviewer_profiles.sql',
    ),
    'utf8',
  );
  await db.exec(sql6);

  const sql7 = readFileSync(
    join(import.meta.dirname, '..', 'supabase', 'migrations', '0007_plan.sql'),
    'utf8',
  ).replace(/extensions\.geometry\(Point,\s*4326\)/, 'text');
  await db.exec(sql7);

  const sql8 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0008_suggestion_verdict.sql',
    ),
    'utf8',
  );
  await db.exec(sql8);

  const sql9 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0009_analysis.sql',
    ),
    'utf8',
  );
  await db.exec(sql9);

  const sql10 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0010_deepup_layers.sql',
    ),
    'utf8',
  )
    .replace(/extensions\.geometry\(Geometry,\s*4326\)/, 'text')
    .replace(/create index deepup_features_gix.*\n/, '');
  await db.exec(sql10);

  const sql11 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0011_rules.sql',
    ),
    'utf8',
  );
  await db.exec(sql11);

  // PGlite has no PostGIS: keep the role guard and grants verbatim, stub
  // only the geospatial return expression.
  const sql12 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0012_documentation.sql',
    ),
    'utf8',
  ).replace(/return \([\s\S]*?\);\nend;/, "return '{}'::jsonb;\nend;");
  await db.exec(sql12);

  const sql13 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0013_area_progress.sql',
    ),
    'utf8',
  );
  await db.exec(sql13);

  // 0014 reuses the 0012 snapshot; stub the same geospatial return so the
  // role guard and grants run verbatim without PostGIS.
  const sql14 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0014_documentation_map.sql',
    ),
    'utf8',
  ).replace(/return \([\s\S]*?\);\nend;/, 'return inspection;\nend;');
  await db.exec(sql14);

  // 0015: keep the visibility guard and grants verbatim, stub only the
  // PostGIS geometry return.
  const sql15 = readFileSync(
    join(
      import.meta.dirname,
      '..',
      'supabase',
      'migrations',
      '0015_dashboard_reads.sql',
    ),
    'utf8',
  ).replace(
    /return \(\s*with lines as [\s\S]*?\);\nend;/,
    "return jsonb_build_object('revision',revision::text);\nend;",
  );
  await db.exec(sql15);

  // Smoke check of the manual first-admin bootstrap script; rolled back so
  // the fixtures below start from a clean state.
  const bootstrap = readFileSync(
    join(import.meta.dirname, '..', 'supabase', 'bootstrap-admin.sql'),
    'utf8',
  );
  const bootstrapFor = (id: string) =>
    db.exec(bootstrap.replace('WSTAW_UID_Z_AUTH', id));
  await assert.rejects(bootstrapFor(U.nobody), /Nie znaleziono konta/);
  await db.exec('begin');
  try {
    await db.exec(
      `insert into auth.users(id) values ('${U.admin}'),('${U.ctrl}')`,
    );
    await bootstrapFor(U.admin);
    await bootstrapFor(U.admin);
    assert.deepEqual(
      await q(
        'select o.name, m.user_id, m.role from public.organizations o join public.memberships m on m.organization_id=o.id',
      ),
      [{ name: 'Instatel', user_id: U.admin, role: 'admin' }],
    );
    await assert.rejects(bootstrapFor(U.ctrl), /Organizacja już istnieje/);
  } finally {
    await db.exec('rollback');
  }

  await db.exec(`
    insert into auth.users (id) values ('${U.admin}'),('${U.ctrl}'),('${U.ctrl2}'),('${U.grp}'),('${U.other}'),('${U.nobody}');
    insert into public.organizations (id, name) values ('${ORG1}','Org 1'),('${ORG2}','Org 2');
    insert into public.groups (id, organization_id, name) values ('${G1}','${ORG1}','Grupa 1');
    insert into public.projects (id, organization_id, name) values
      ('${P1}','${ORG1}','Projekt 1'),('${P2}','${ORG1}','Projekt 2'),('${P3}','${ORG2}','Projekt 3');
    insert into public.areas (id, project_id, name) values
      ('${A1}','${P1}','Rejon 1'),('${A2}','${P1}','Rejon 2'),('${A3}','${P2}','Rejon 3'),('${A4}','${P3}','Rejon 4');
    insert into public.memberships (user_id, organization_id, role, group_id) values
      ('${U.admin}','${ORG1}','admin',null),
      ('${U.ctrl}','${ORG1}','controller',null),
      ('${U.ctrl2}','${ORG1}','controller',null),
      ('${U.grp}','${ORG1}','group','${G1}'),
      ('${U.other}','${ORG2}','admin',null);
    insert into public.controller_projects (user_id, project_id) values
      ('${U.ctrl}','${P1}'),('${U.ctrl2}','${P1}');
    insert into public.group_assignments (group_id, area_id) values ('${G1}','${A1}');
    insert into public.photos (id, area_id, object_path) values
      ('${PH1}','${A1}','ph1.jpg'),('${PH2}','${A2}','ph2.jpg'),('${PH3}','${A3}','ph3.jpg'),('${PH4}','${A4}','ph4.jpg'),('${PH5}','${A1}','ph5.jpg');
    insert into storage.objects (bucket_id, name) values
      ('photos','ph1.jpg'),('photos','ph2.jpg'),('photos','ph3.jpg'),('photos','ph4.jpg');
    grant usage on schema storage to authenticated;
    grant select on storage.objects to authenticated;
  `);
});

after(async () => {
  await db.close();
});

test('read scope per role', async () => {
  await asUser(U.admin, async () => {
    assert.deepEqual(ids(await q('select id from public.areas')), [A1, A2, A3].sort());
    assert.deepEqual(ids(await q('select id from public.projects')), [P1, P2].sort());
  });
  await asUser(U.ctrl, async () => {
    assert.deepEqual(ids(await q('select id from public.areas')), [A1, A2].sort());
    assert.deepEqual(ids(await q('select id from public.projects')), [P1]);
  });
  await asUser(U.grp, async () => {
    assert.deepEqual(ids(await q('select id from public.areas')), [A1]);
    assert.deepEqual(ids(await q('select id from public.projects')), [P1]);
  });
  await asUser(U.other, async () => {
    assert.deepEqual(ids(await q('select id from public.areas')), [A4]);
  });
  await asUser(U.nobody, async () => {
    assert.equal((await q('select id from public.areas')).length, 0);
    assert.equal((await q('select id from public.photos')).length, 0);
    assert.equal((await q('select photo_id from public.reviews')).length, 0);
  });
});

test('admin insert ... returning works (pending-row policies)', async () => {
  await asUser(U.admin, async () => {
    const p = await q(
      `insert into public.projects (organization_id, name) values ('${ORG1}','__tmp__') returning id`,
    );
    assert.equal(p.length, 1);
    const a = await q(
      `insert into public.areas (project_id, name) values ('${p[0].id}','__tmp__') returning id`,
    );
    assert.equal(a.length, 1);
    const ph = await q(
      `insert into public.photos (area_id, object_path) values ('${a[0].id}','__tmp__.jpg') returning id`,
    );
    assert.equal(ph.length, 1);
    // Upsert also exercises the update policy's WITH CHECK on proposed rows.
    const up = await q(
      `insert into public.photos (area_id, object_path) values ('${A1}','__up__.jpg')
       on conflict (object_path) do update set category='x' returning id`,
    );
    assert.equal(up.length, 1);
    const up2 = await q(
      `insert into public.photos (area_id, object_path) values ('${A1}','__up__.jpg')
       on conflict (object_path) do update set category='y' returning id`,
    );
    assert.equal(up2.length, 1);
  });
  await db.exec(
    `delete from public.photos where object_path in ('__tmp__.jpg','__up__.jpg');
     delete from public.areas where name='__tmp__';
     delete from public.projects where name='__tmp__';`,
  );
  await asUser(U.ctrl, async () => {
    assert.ok(
      await denied(() =>
        q(
          `insert into public.projects (organization_id, name) values ('${ORG1}','__tmp2__')`,
        ),
      ),
    );
  });
});

test('memberships are never exposed', async () => {
  await asUser(U.admin, async () => {
    let hidden = false;
    try {
      hidden = (await q('select * from public.memberships')).length === 0;
    } catch (e) {
      hidden = /permission denied/.test(String(e));
    }
    assert.ok(hidden);
  });
});

test('reviewable_areas view matches review rights', async () => {
  await asUser(U.admin, async () => {
    assert.deepEqual(ids(await q('select id from public.reviewable_areas')), [A1, A2, A3].sort());
  });
  await asUser(U.ctrl, async () => {
    assert.deepEqual(ids(await q('select id from public.reviewable_areas')), [A1, A2].sort());
  });
  await asUser(U.grp, async () => {
    assert.equal((await q('select id from public.reviewable_areas')).length, 0);
    assert.equal((await q(`select public.can_review_area('${A1}') v`))[0].v, false);
  });
});

test('area_progress: per-area review counters follow caller visibility', async () => {
  // A1 has two photos (PH1, PH5), A2 one (PH2) — decision on PH1 is made
  // inside a transaction that rolls back so no other test sees it.
  await asUser(U.admin, async () => {
    await db.exec('begin');
    try {
      await q(
        `insert into public.reviews (photo_id, reviewer_id, decision, note)
         values ('${PH1}','${U.admin}','ok','x')`,
      );
      const rows = await q(
        `select area_id, total, reviewed from public.area_progress order by area_id`,
      );
      const byId = Object.fromEntries(
        rows.map((r) => [String(r.area_id), r]),
      );
      assert.equal(byId[A1]?.total, 2);
      assert.equal(byId[A1]?.reviewed, 1);
      assert.equal(byId[A2]?.total, 1);
      assert.equal(byId[A2]?.reviewed, 0);
    } finally {
      await db.exec('rollback');
    }
  });

  // security_invoker: a group member only sees the assigned area's row.
  await asUser(U.grp, async () => {
    const rows = await q('select area_id from public.area_progress');
    assert.deepEqual(
      rows.map((r) => String(r.area_id)).sort(),
      [A1],
    );
  });
  await asUser(U.ctrl, async () => {
    const rows = await q('select area_id from public.area_progress');
    assert.deepEqual(
      rows.map((r) => String(r.area_id)).sort(),
      [A1, A2].sort(),
    );
  });
});

test('review writes: insert as self, replace by another controller, trigger rules', async () => {
  await asUser(U.ctrl, async () => {
    await q(
      `insert into public.reviews (photo_id, reviewer_id, decision, note) values ('${PH1}','${U.ctrl}','ok','ok notatka')`,
    );
    assert.ok(
      await denied(() =>
        q(`insert into public.reviews (photo_id, reviewer_id, decision) values ('${PH2}','${U.admin}','fix')`),
      ),
      'insert with foreign reviewer_id must fail',
    );
    assert.ok(
      await denied(() =>
        q(`insert into public.reviews (photo_id, decision, note) values ('${PH2}','fix','${'x'.repeat(2001)}')`),
      ),
      'note over 2000 chars must fail',
    );
    assert.ok(
      await denied(() => q(`update public.reviews set photo_id='${PH2}' where photo_id='${PH1}'`)),
      'photo_id must be immutable',
    );
  });

  // A second controller assigned to the same project may replace the decision;
  // the WITH CHECK makes the row end up owned by that controller.
  await asUser(U.ctrl2, async () => {
    await q(`update public.reviews set decision='fix', reviewer_id='${U.ctrl2}' where photo_id='${PH1}'`);
    const rows = await q(`select reviewer_id, decision from public.reviews where photo_id='${PH1}'`);
    assert.equal(rows[0].reviewer_id, U.ctrl2);
    assert.equal(rows[0].decision, 'fix');
    const fresh = await q(
      `select updated_at > now() - interval '1 minute' as fresh from public.reviews where photo_id='${PH1}'`,
    );
    assert.equal(fresh[0].fresh, true);
  });

  await asUser(U.grp, async () => {
    // Fresh photo in the group's own assigned area — denial must come from
    // the write check, not from a duplicate primary key.
    assert.ok(
      await denied(() =>
        q(`insert into public.reviews (photo_id, decision, note) values ('${PH5}','missing','x')`),
      ),
      'group members must not review',
    );
    // …but they can still read the decision made on a photo they can see.
    const visible = await q(`select decision from public.reviews where photo_id='${PH1}'`);
    assert.equal(visible.length, 1);
    assert.equal(visible[0].decision, 'fix');
    // RLS silently filters rows for UPDATE: no error, just zero matches.
    await q(`update public.reviews set decision='ok' where photo_id='${PH1}'`);
  });
  const after = await q(`select decision, reviewer_id from public.reviews where photo_id='${PH1}'`);
  assert.equal(after[0].decision, 'fix', 'group member must not change the decision');
  assert.equal(after[0].reviewer_id, U.ctrl2);
});

test('storage.objects rows visible only for accessible photos', async () => {
  await asUser(U.ctrl, async () => {
    assert.deepEqual(
      ids(await q(`select name from storage.objects where bucket_id='photos'`)),
      ['ph1.jpg', 'ph2.jpg'],
    );
  });
  await asUser(U.grp, async () => {
    assert.deepEqual(
      ids(await q(`select name from storage.objects where bucket_id='photos'`)),
      ['ph1.jpg'],
    );
  });
});

test('constraints and hardening', async () => {
  assert.ok(
    await denied(() =>
      q(`insert into public.memberships (user_id, organization_id, role, group_id)
         values ('${U.nobody}','${ORG1}','group',null)`),
    ),
    'group membership without group_id must fail',
  );
  await asUser(U.nobody, async () => {
    // authenticated may execute the helpers (policies need them); membership
    // absence simply yields false.
    assert.equal((await q(`select private.can_access_area('${A1}') v`))[0].v, false);
    assert.equal((await q(`select public.can_review_area('${A1}') v`))[0].v, false);
  });
  await db.exec('set role anon;');
  try {
    assert.ok(
      await denied(() => q(`select public.can_review_area('${A1}')`)),
      'anon must not execute the public wrapper',
    );
    assert.ok(
      await denied(() => q(`select private.can_access_area('${A1}')`)),
      'anon must not execute private helpers',
    );
  } finally {
    await db.exec('reset role;');
  }
});

test('vision: org settings and photo suggestions', async () => {
  // Admin saves and updates settings for their own organization.
  await asUser(U.admin, async () => {
    await q(
      `insert into public.vision_settings (organization_id, model_id, free_only)
       values ('${ORG1}','test/model-a',true)`,
    );
    await q(
      `update public.vision_settings
       set model_id='test/model-b', free_only=false
       where organization_id='${ORG1}'`,
    );
    const r = await q(
      `select model_id, free_only from public.vision_settings where organization_id='${ORG1}'`,
    );
    assert.equal(r[0].model_id, 'test/model-b');
    assert.equal(r[0].free_only, false);
  });

  // Admin cannot create settings for another organization.
  await asUser(U.admin, async () => {
    assert.ok(
      await denied(() =>
        q(
          `insert into public.vision_settings (organization_id, model_id)
           values ('${ORG2}','test/model-x')`,
        ),
      ),
      'cross-org settings insert must fail',
    );
  });

  // Cross-org admin sees no ORG1 settings and cannot change them (update is a
  // silent no-op because the row is not visible via USING).
  await asUser(U.other, async () => {
    assert.equal(
      (await q('select organization_id from public.vision_settings')).length,
      0,
    );
    await q(
      `update public.vision_settings set model_id='test/hacked' where organization_id='${ORG1}'`,
    );
  });

  // Controller (non-admin member of ORG1): can read settings, cannot write.
  await asUser(U.ctrl, async () => {
    const r = await q(
      `select model_id from public.vision_settings where organization_id='${ORG1}'`,
    );
    assert.equal(r[0].model_id, 'test/model-b');
    assert.ok(
      await denied(() =>
        q(
          `insert into public.vision_settings (organization_id, model_id)
           values ('${ORG1}','test/model-c')`,
        ),
      ),
      'non-admin settings insert must fail',
    );
    await q(
      `update public.vision_settings set model_id='test/hacked' where organization_id='${ORG1}'`,
    );
  });
  await asUser(U.admin, async () => {
    const r = await q(
      `select model_id from public.vision_settings where organization_id='${ORG1}'`,
    );
    assert.equal(r[0].model_id, 'test/model-b', 'settings must be unchanged');
  });

  // Suggestions: assigned controller can write and read; group can do neither.
  await asUser(U.ctrl, async () => {
    await q(
      `insert into public.photo_suggestions (photo_id, model, body)
       values ('${PH1}','test/model-b','sugestia testowa')`,
    );
    const r = await q(
      `select body from public.photo_suggestions where photo_id='${PH1}'`,
    );
    assert.equal(r[0].body, 'sugestia testowa');
  });
  await asUser(U.grp, async () => {
    assert.equal(
      (await q('select photo_id from public.photo_suggestions')).length,
      0,
      'group must not read suggestions',
    );
    assert.ok(
      await denied(() =>
        q(
          `insert into public.photo_suggestions (photo_id, model, body)
           values ('${PH1}','test/model-b','x')`,
        ),
      ),
      'group must not write suggestions',
    );
  });

  // admin_organizations view flags only orgs the caller administers.
  await asUser(U.admin, async () => {
    assert.deepEqual(
      ids(await q('select organization_id as id from public.admin_organizations')),
      [ORG1],
    );
  });
  await asUser(U.ctrl, async () => {
    assert.equal(
      (await q('select organization_id from public.admin_organizations'))
        .length,
      0,
    );
  });
});

test('suggestion history: archiving, metadata-only skip, group exclusion', async () => {
  const hash = 'a'.repeat(64);
  // Legacy insert (no version, no hash) by the assigned controller.
  await asUser(U.ctrl, async () => {
    await q(
      `insert into public.photo_suggestions (photo_id, model, body)
       values ('${PH5}','test/model-b','legacy-body')`,
    );
  });

  // Structured v1 update archives the old row verbatim.
  await asUser(U.ctrl, async () => {
    await q(
      `update public.photo_suggestions
       set body='v1-body', analyzed_at=now(), analysis_version=1,
           observations='{"category":"unknown"}'::jsonb,
           source_hash='${hash}', source_modified_at=now()
       where photo_id='${PH5}'`,
    );
    const hist = await q(
      `select snapshot from public.photo_suggestion_history where photo_id='${PH5}'`,
    );
    assert.equal(hist.length, 1, 'update must archive exactly one snapshot');
    assert.equal((hist[0].snapshot as Row).body, 'legacy-body');
  });

  // Metadata-only change (source timestamp refresh) must not archive again.
  await asUser(U.ctrl, async () => {
    await q(
      `update public.photo_suggestions
       set source_modified_at=now() + interval '1 hour'
       where photo_id='${PH5}'`,
    );
    const hist = await q(
      `select id from public.photo_suggestion_history where photo_id='${PH5}'`,
    );
    assert.equal(hist.length, 1, 'metadata-only update must not archive');
  });

  // Body change archives once more — snapshot keeps the pre-update body.
  await asUser(U.ctrl, async () => {
    await q(
      `update public.photo_suggestions set body='v2-body' where photo_id='${PH5}'`,
    );
    const hist = await q(
      `select snapshot from public.photo_suggestion_history where photo_id='${PH5}' order by id`,
    );
    assert.equal(hist.length, 2);
    assert.equal((hist[1].snapshot as Row).body, 'v1-body');
  });

  // Reviewer of the area can read the history; group role sees nothing.
  await asUser(U.ctrl2, async () => {
    const hist = await q(
      `select id from public.photo_suggestion_history where photo_id='${PH5}'`,
    );
    assert.equal(hist.length, 2);
  });
  await asUser(U.grp, async () => {
    assert.equal(
      (await q('select id from public.photo_suggestion_history')).length,
      0,
      'group role must not read suggestion history',
    );
  });

  // Nobody outside the org sees anything either.
  await asUser(U.nobody, async () => {
    assert.equal(
      (await q('select id from public.photo_suggestion_history')).length,
      0,
    );
  });
});

test('deepup layers: staged snapshots invisible until published, admin-only', async () => {
  const snap1 = 'a'.repeat(64);
  const snap2 = 'b'.repeat(64);
  const fids = (rows: Row[]) => rows.map((r) => String(r.fid)).sort();
  const feat = (snapshot: string, fid: string) =>
    `insert into public.deepup_features (project_id, layer, snapshot, fid, geom, attrs)
     values ('${P1}','marker','${snapshot}','${fid}','SRID=4326;POINT(11 51)','{}')`;

  // Admin stages a snapshot — not yet published, current view must be empty.
  await asUser(U.admin, async () => {
    await q(feat(snap1, 'm1'));
    await q(feat(snap1, 'm2'));
    assert.equal(
      (await q('select fid from public.current_deepup_features')).length,
      0,
      'staged rows must not be current before publication',
    );
    // Publish pointer.
    await q(
      `insert into public.deepup_layers (project_id, layer, snapshot, feature_count, missing_geom)
       values ('${P1}','marker','${snap1}',2,0)`,
    );
    const cur = await q('select fid from public.current_deepup_features');
    assert.deepEqual(fids(cur), ['m1', 'm2']);
  });

  // Idempotent re-staging of the same rows must not fail the import.
  await asUser(U.admin, async () => {
    await q(
      `insert into public.deepup_features (project_id, layer, snapshot, fid, geom, attrs)
       values ('${P1}','marker','${snap1}','m1','SRID=4326;POINT(11 51)','{}')
       on conflict (project_id,layer,snapshot,fid) do nothing`,
    );
    assert.equal(
      (await q(`select fid from public.deepup_features where snapshot='${snap1}'`)).length,
      2,
    );
  });

  // A partially staged second snapshot must not mask the published one until
  // the pointer actually switches.
  await asUser(U.admin, async () => {
    await q(feat(snap2, 'm3'));
    const cur = await q('select fid from public.current_deepup_features');
    assert.deepEqual(fids(cur), ['m1', 'm2'], 'partial snapshot must not leak');
    await q(
      `update public.deepup_layers set snapshot='${snap2}', feature_count=1
       where project_id='${P1}' and layer='marker'`,
    );
    assert.deepEqual(fids(await q('select fid from public.current_deepup_features')), ['m3']);
  });

  // Controller (non-admin), group and foreign admin: no read, no write.
  for (const user of [U.ctrl, U.grp, U.other]) {
    await asUser(user, async () => {
      assert.equal(
        (await q('select fid from public.deepup_features')).length,
        0,
      );
      assert.equal(
        (await q('select fid from public.current_deepup_features')).length,
        0,
      );
      assert.equal(
        (await q('select layer from public.deepup_layers')).length,
        0,
      );
      assert.ok(
        await denied(() => q(feat('c'.repeat(64), 'x'))),
        'non-admin insert must fail',
      );
    });
  }
});

test('rule versions: sequential, admin-only, strictly validated', async () => {
  // Org admin writes org-wide v1 and project-scoped v1; defaults fill the rest.
  await asUser(U.admin, async () => {
    await q(
      `insert into public.rule_versions (organization_id, project_id, version, overrides)
       values ('${ORG1}', null, 1, '{"lineCm":55}')`,
    );
    await q(
      `insert into public.rule_versions (organization_id, project_id, version, overrides)
       values ('${ORG1}', '${P1}', 1, '{"tapeMin":1,"tapeMax":4,"markerEnds":false}')`,
    );
    // Version must be max+1 — skipping ahead fails the trigger.
    await assert.rejects(
      q(
        `insert into public.rule_versions (organization_id, project_id, version, overrides)
         values ('${ORG1}', '${P1}', 3, '{}')`,
      ),
      /Oczekiwano wersji/,
    );
    // Duplicate version is impossible even racing past the trigger.
    await assert.rejects(
      q(
        `insert into public.rule_versions (organization_id, project_id, version, overrides)
         values ('${ORG1}', '${P1}', 1, '{}')`,
      ),
    );
    // Strict validation: unknown key, non-integer, unpaired tape bound.
    await assert.rejects(
      q(
        `insert into public.rule_versions (organization_id, project_id, version, overrides)
         values ('${ORG1}', null, 2, '{"bogus":1}')`,
      ),
    );
    await assert.rejects(
      q(
        `insert into public.rule_versions (organization_id, project_id, version, overrides)
         values ('${ORG1}', null, 2, '{"lineCm":40.5}')`,
      ),
    );
    await assert.rejects(
      q(
        `insert into public.rule_versions (organization_id, project_id, version, overrides)
         values ('${ORG1}', null, 2, '{"tapeMin":2}')`,
      ),
    );
    // Next sequential version inserts fine.
    await q(
      `insert into public.rule_versions (organization_id, project_id, version, overrides)
       values ('${ORG1}', '${P1}', 2, '{"lineCm":70}')`,
    );
  });

  // Current view exposes only the newest version per scope.
  await asUser(U.admin, async () => {
    const cur = await q(
      `select project_id, version, overrides from public.current_rule_versions
       where organization_id='${ORG1}' order by version`,
    );
    assert.equal(cur.length, 2);
    assert.equal(
      (cur.find((r) => r.project_id === P1) as Row).version,
      2,
    );
    // created_by was filled from auth.uid(), not supplied by the client.
    const who = await q(
      `select created_by from public.rule_versions where organization_id='${ORG1}' limit 1`,
    );
    assert.equal(who[0].created_by, U.admin);
  });

  // Controller (member, not admin): reads both scopes, cannot write.
  await asUser(U.ctrl, async () => {
    assert.equal(
      (await q(`select id from public.rule_versions where organization_id='${ORG1}'`)).length,
      3,
    );
    assert.equal(
      (await q(`select id from public.current_rule_versions where organization_id='${ORG1}'`)).length,
      2,
    );
    assert.ok(
      await denied(() =>
        q(
          `insert into public.rule_versions (organization_id, project_id, version, overrides)
           values ('${ORG1}', null, 2, '{}')`,
        ),
      ),
      'non-admin insert must fail',
    );
  });

  // Foreign org admin cannot write or read ORG1 rules, nor attach a version
  // to a project they do not own.
  await asUser(U.other, async () => {
    assert.equal(
      (await q(`select id from public.rule_versions where organization_id='${ORG1}'`)).length,
      0,
    );
    assert.ok(
      await denied(() =>
        q(
          `insert into public.rule_versions (organization_id, project_id, version, overrides)
           values ('${ORG1}', null, 2, '{}')`,
        ),
      ),
    );
    await q(
      `insert into public.rule_versions (organization_id, project_id, version, overrides)
       values ('${ORG2}', '${P3}', 1, '{"lineCm":60}')`,
    );
    assert.ok(
      await denied(() =>
        q(
          `insert into public.rule_versions (organization_id, project_id, version, overrides)
           values ('${ORG2}', '${P1}', 1, '{}')`,
        ),
      ),
      'project from another org must not accept rules',
    );
  });
});

test('documentation_input: reviewer guard, others denied', async () => {
  const call = `select public.documentation_input('${P1}') as doc`;
  await asUser(U.admin, async () => {
    assert.deepEqual(await q(call), [{ doc: {} }]);
  });
  await asUser(U.ctrl, async () => {
    assert.deepEqual(await q(call), [{ doc: {} }]);
  });
  await asUser(U.grp, async () => {
    await assert.rejects(q(call), /insufficient_privilege|42501/);
  });
  await asUser(U.other, async () => {
    await assert.rejects(q(call), /insufficient_privilege|42501/);
  });
});

test('documentation_map: reviewer guard, others denied', async () => {
  const call = `select public.documentation_map('${P1}') as doc`;
  await asUser(U.admin, async () => {
    assert.deepEqual(await q(call), [{ doc: {} }]);
  });
  await asUser(U.ctrl, async () => {
    assert.deepEqual(await q(call), [{ doc: {} }]);
  });
  await asUser(U.grp, async () => {
    await assert.rejects(q(call), /insufficient_privilege|42501/);
  });
  await asUser(U.other, async () => {
    await assert.rejects(q(call), /insufficient_privilege|42501/);
  });
});

test('documentation_map_part: both parts share revision, guards enforced', async () => {
  const call = (part: string, target = P1) =>
    `select public.documentation_map_part('${target}','${part}') as doc`;
  await asUser(U.admin, async () => {
    const insp = await q(call('inspection'));
    const draw = await q(call('drawing'));
    assert.equal(
      (insp[0].doc as { revision: string }).revision,
      (draw[0].doc as { revision: string }).revision,
    );
  });
  await asUser(U.ctrl, async () => {
    assert.ok(
      ((await q(call('inspection')))[0].doc as { revision: string })
        .revision != null,
    );
  });
  await asUser(U.admin, async () => {
    await assert.rejects(q(call('bogus')), /invalid_parameter_value|22023/);
  });
  await asUser(U.grp, async () => {
    await assert.rejects(q(call('inspection')), /insufficient_privilege|42501/);
    await assert.rejects(q(call('drawing')), /insufficient_privilege|42501/);
  });
  await asUser(U.other, async () => {
    await assert.rejects(q(call('inspection')), /insufficient_privilege|42501/);
    await assert.rejects(q(call('drawing')), /insufficient_privilege|42501/);
  });
  // Controller is a member of P1's org but not of P3's.
  await asUser(U.ctrl, async () => {
    await assert.rejects(
      q(call('inspection', P3)),
      /insufficient_privilege|42501/,
    );
    await assert.rejects(
      q(call('drawing', P3)),
      /insufficient_privilege|42501/,
    );
  });
  // A user with no memberships sees no progress rows at all.
  await asUser(U.nobody, async () => {
    assert.deepEqual(
      await q('select area_id,total,reviewed from public.area_progress'),
      [],
    );
  });
});
