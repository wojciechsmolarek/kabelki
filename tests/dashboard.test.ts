import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addFlag, totals, type Flags } from '../lib/dashboard';

describe('addFlag', () => {
  it('liczy trzy rodzaje uwag i preferuje fix jako pierwsze zdjęcie', () => {
    const flags: Record<string, Flags> = {};
    addFlag(flags, 'a1', 'p1', 'clarify');
    addFlag(flags, 'a1', 'p2', 'missing');
    addFlag(flags, 'a1', 'p3', 'fix');
    assert.deepEqual(flags.a1, { fix: 1, missing: 1, clarify: 1, first: 'p3' });
    // fix already counted -> first stays
    addFlag(flags, 'a1', 'p4', 'fix');
    assert.equal(flags.a1.first, 'p3');
    // missing wins over clarify when no fix seen
    const g: Record<string, Flags> = {};
    addFlag(g, 'a2', 'p1', 'clarify');
    addFlag(g, 'a2', 'p2', 'missing');
    assert.equal(g.a2.first, 'p2');
    addFlag(g, 'a2', 'p3', 'clarify');
    assert.equal(g.a2.first, 'p2');
  });
  it('odrzuca nieznane statusy', () => {
    const flags: Record<string, Flags> = {};
    assert.throws(() => addFlag(flags, 'a', 'p', 'ok'));
    assert.throws(() => addFlag(flags, 'a', 'p', 'pending'));
    assert.throws(() => addFlag(flags, 'a', 'p', ''));
    assert.deepEqual(flags, {});
  });
});

describe('totals', () => {
  const areas = [{ id: 'a1' }, { id: 'a2' }];
  it('sumuje tylko wskazane rejony — obcy postęp ignorowany', () => {
    const t = totals(areas, {
      a1: { total: 4, reviewed: 3 },
      a2: { total: 2, reviewed: 0 },
      foreign: { total: 99, reviewed: 99 },
    });
    assert.deepEqual(t, { reviewed: 3, total: 6, remaining: 3 });
  });
  it('zwraca null dla brakujących, błędnych i nielogicznych wartości', () => {
    assert.equal(totals(areas, { a1: { total: 1, reviewed: 1 } }), null);
    assert.equal(
      totals(areas, { a1: { total: 1, reviewed: 2 }, a2: { total: 1, reviewed: 0 } }),
      null,
    );
    assert.equal(
      totals(areas, { a1: { total: -1, reviewed: 0 }, a2: { total: 1, reviewed: 0 } }),
      null,
    );
    assert.equal(
      totals(areas, { a1: { total: 1.5, reviewed: 0 }, a2: { total: 1, reviewed: 0 } }),
      null,
    );
    assert.deepEqual(
      totals(areas, { a1: { total: 0, reviewed: 0 }, a2: { total: 0, reviewed: 0 } }),
      { reviewed: 0, total: 0, remaining: 0 },
    );
  });
});
