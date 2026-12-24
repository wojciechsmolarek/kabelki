import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_PREFS,
  RECENT_MAX,
  isLinkableId,
  parsePrefs,
  rememberPhoto,
  resolveArea,
  resolvePhotoId,
  reviewedCount,
  searchAreas,
  toggleFavorite,
  updateRecent,
} from '../lib/area-navigation';

const areas = [
  { id: 'a2', name: 'NVt 17 · Gartenweg', project: 'Roßleben-Wiehe' },
  { id: 'a1', name: 'NVt 24 · Reitbahn', project: 'Roßleben-Wiehe' },
  { id: 'a3', name: 'NVt 2 · Łąkowa', project: 'Erfurt Süd' },
];

describe('resolveArea', () => {
  it('zwraca żądany rejon po id (nie pierwszy na liście)', () => {
    assert.equal(resolveArea(areas, 'a1')?.id, 'a1');
  });
  it('fallback na pierwszy przy nieznanym, tablicy, null i pustym', () => {
    assert.equal(resolveArea(areas, 'nope')?.id, 'a2');
    assert.equal(resolveArea(areas, ['a1', 'a2'])?.id, 'a2');
    assert.equal(resolveArea(areas, null)?.id, 'a2');
    assert.equal(resolveArea(areas)?.id, 'a2');
    assert.equal(resolveArea([], 'x'), undefined);
  });
});

describe('searchAreas', () => {
  it('filtruje wielowyrazowo po nazwie i projekcie', () => {
    assert.deepEqual(
      searchAreas(areas, 'reitbahn wiehe').map((a) => a.id),
      ['a1'],
    );
    assert.deepEqual(
      searchAreas(areas, 'nvt').map((a) => a.id),
      ['a3', 'a2', 'a1'], // numeric: NVt 2, 17, 24
    );
  });
  it('folduje wielkie litery, ß i znaki diakrytyczne', () => {
    assert.deepEqual(
      searchAreas(areas, 'ROSSLEBEN').map((a) => a.id),
      ['a2', 'a1'],
    );
    assert.deepEqual(
      searchAreas(areas, 'lakowa').map((a) => a.id),
      ['a3'],
    );
  });
  it('nie mutuje wejścia i zwraca wszystko dla pustego zapytania', () => {
    const before = areas.map((a) => a.id);
    assert.equal(searchAreas(areas, '').length, 3);
    assert.equal(searchAreas(areas, '   ').length, 3);
    assert.deepEqual(areas.map((a) => a.id), before);
    assert.deepEqual(searchAreas(areas, 'xyz').length, 0);
  });
});

const ids = new Set(['a1', 'a2', 'a3']);

describe('navigation prefs', () => {
  it('recent: dedupe, newest first, cap 5', () => {
    let p = EMPTY_PREFS;
    for (const id of ['a1', 'a2', 'a3', 'a1', 'a2', 'a3', 'a1']) {
      p = updateRecent(p, id);
    }
    assert.deepEqual(p.recent, ['a1', 'a3', 'a2']);
    let q = EMPTY_PREFS;
    for (let i = 0; i < 10; i++) q = updateRecent(q, `id-${i}`);
    assert.equal(q.recent.length, RECENT_MAX);
    assert.deepEqual(q.recent, ['id-9', 'id-8', 'id-7', 'id-6', 'id-5']);
  });

  it('parsePrefs: invalid storage shape and unknown ids dropped', () => {
    assert.deepEqual(parsePrefs(null, ids), EMPTY_PREFS);
    assert.deepEqual(parsePrefs('str', ids), EMPTY_PREFS);
    assert.deepEqual(parsePrefs([1], ids), EMPTY_PREFS);
    const parsed = parsePrefs(
      {
        favorites: ['a1', 'bogus', 'a1', 3],
        recent: ['a2', 'a2', 'nope'],
        lastPhoto: { a1: 'p-1', bogus: 'p-2', a2: 'blob:http://x' },
      },
      ids,
    );
    assert.deepEqual(parsed.favorites, ['a1']);
    assert.deepEqual(parsed.recent, ['a2']);
    assert.deepEqual(parsed.lastPhoto, { a1: 'p-1' });
  });

  it('favorites toggle and photo memory are pure', () => {
    let p = toggleFavorite(EMPTY_PREFS, 'a1');
    assert.deepEqual(p.favorites, ['a1']);
    p = toggleFavorite(p, 'a1');
    assert.deepEqual(p.favorites, []);
    p = rememberPhoto(p, 'a1', 'ph-9');
    assert.equal(p.lastPhoto.a1, 'ph-9');
    assert.deepEqual(EMPTY_PREFS.lastPhoto, {});
  });
});

describe('deep-link sanitization', () => {
  it('accepts slug/UUID ids, rejects blob/file/foreign', () => {
    assert.ok(isLinkableId('demo-gw-02'));
    assert.ok(isLinkableId('eeeeeee1-0000-0000-0000-000000000001'));
    assert.ok(!isLinkableId('blob:http://x/y'));
    assert.ok(!isLinkableId('file:///etc/passwd'));
    assert.ok(!isLinkableId('a b'));
    assert.ok(!isLinkableId(''));
    assert.ok(!isLinkableId('x'.repeat(201)));
    assert.ok(!isLinkableId(3));
  });
});

describe('resolvePhotoId', () => {
  const photos = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
  it('explicit URL > saved > first; stale explicit falls back to saved', () => {
    assert.equal(resolvePhotoId(photos, 'p3', 'p1'), 'p3');
    assert.equal(resolvePhotoId(photos, null, 'p2'), 'p2');
    assert.equal(resolvePhotoId(photos, null, undefined), 'p1');
    // Stale/foreign explicit id doesn't shadow the saved one.
    assert.equal(resolvePhotoId(photos, 'nonexistent', 'p2'), 'p2');
    assert.equal(resolvePhotoId(photos, null, 'other-area-photo'), 'p1');
    assert.equal(resolvePhotoId([], 'p1', 'p1'), null);
  });
});

describe('reviewedCount', () => {
  const photos = [
    { id: 'p1', review: { status: 'ok' } },
    { id: 'p2', review: { status: 'pending' } },
    { id: 'p3', review: null },
    { id: 'p4' },
  ];
  it('human decision overrides stored review; AI verdicts never count', () => {
    assert.equal(reviewedCount(photos, {}), 1);
    // Human 'missing' replaces a stored 'ok' — still reviewed.
    assert.equal(
      reviewedCount(photos, { p3: { status: 'missing' }, p2: { status: 'fix' } }),
      3,
    );
    // An AI-shaped entry under a different key is ignored entirely.
    const aiOnly = [
      { id: 'p5', review: null, aiVerdict: 'ok' } as never,
      ...photos,
    ];
    assert.equal(reviewedCount(aiOnly, {}), 1);
  });
});
