import assert from "node:assert/strict";
import { mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readPlan } from "../lib/geopackage";
import { compareAddresses, photoPlan, projectPoint, readExecution, type PlannedAddress } from "../lib/matching";

const input = {
  type: "FeatureCollection",
  numberMatched: 1,
  features: [{
    type: "Feature",
    properties: {
      project_id: "p1", fid: "a1", address_street: "Bergstraße",
      address_house_number: "1", address_addition: "A", parent_duct_fid: "d1",
    },
    geometry: { type: "Point", coordinates: [9, 50] },
  }],
};

test("read-only import joins QField UTM point with WFS longitude/latitude and preserves suffix", () => {
  const dir = mkdtempSync(join(tmpdir(), "kabelki-gpkg-"));
  const path = join(dir, "test.gpkg");
  const db = new DatabaseSync(path);
  try {
    db.exec(`create table gpkg_geometry_columns(table_name, column_name, geometry_type_name, srs_id);
      insert into gpkg_geometry_columns values ('Muster_20261201 - Adressen','geom','POINT',32632);
      create table "Muster_20261201 - Adressen"(fid, Adresse, ColorSubdu, SNRV, geom);`);
    const blob = Buffer.alloc(61);
    blob.write("GP");
    blob[3] = 3; // little-endian header, XY envelope, big-endian WKB
    blob.writeInt32LE(32632, 4);
    blob.writeUInt32BE(1, 41);
    blob.writeDoubleBE(500000, 45);
    blob.writeDoubleBE(5538630.703, 53);
    db.prepare(`insert into "Muster_20261201 - Adressen" values (1, 'Bergstr. 1 A', 'Red2', 'MG/RT', ?)`).run(blob);
    const plan = readPlan(path);
    const result = compareAddresses(plan, readExecution(input, "p1"), 0.1);
    assert.equal(result.matched, 1);
    assert.equal(result.rows[0].color, "Red2");
    assert.ok(result.rows[0].status === 'matched');
    assert.equal(result.rows[0].ductId, "d1");
    assert.deepEqual(result.unlinkedExecutionIds, []);
  } finally {
    db.close();
    unlinkSync(path);
    rmdirSync(dir);
  }
});

test("25 m is inclusive; conflicting same-number houses never resolve by iteration order", () => {
  const base: PlannedAddress = { id: "1", address: "Reitbahn 4", color: null, bundle: null, point: [0, 0] };
  const built = { id: "b", address: "Reitbahn 4", point: [15, 20] as const, ductId: null };
  assert.equal(compareAddresses([base], [built]).matched, 1);
  const conflict = compareAddresses([base, { ...base, id: "2" }], [built]);
  assert.deepEqual(conflict.rows.map((r) => r.status), ["ambiguous", "ambiguous"]);
  assert.deepEqual(conflict.unlinkedExecutionIds, ["b"]);
  assert.equal(compareAddresses([base], [built, { ...built, id: "c" }]).matched, 0);
  assert.equal(compareAddresses([base], [{ ...built, point: [15, 21] }]).rows[0].status, "outside");
  assert.equal(compareAddresses([base], [{ ...built, point: null }]).rows[0].status, "incomplete");
  assert.equal(compareAddresses([base], [{ ...built, address: "Reitbahn 4A" }]).matched, 0);
});

test("wrong project, unknown CRS, duplicate feature and incomplete WFS page fail explicitly", () => {
  assert.throws(() => readExecution(input, "p2"), /projekt/);
  assert.throws(() => projectPoint(1, 2, 3857), /3857/);
  assert.throws(() => readExecution({ ...input, numberMatched: 2 }, "p1"), /Niepełny/);
  assert.throws(() => readExecution({
    ...input, numberMatched: 2, features: [...input.features, ...input.features],
  }, "p1"), /fid/);
});

test("photoPlan resolves a unique postcoded plan row, never ambiguous colors", () => {
  const plan = [
    { address: "Reitbahn 4, 06571 Wiehe", color: "Red2", bundle: "OR/RT" },
    { address: "Gartenweg 3", color: "Green1", bundle: null },
  ];
  assert.equal(photoPlan(plan, "Reitbahn 4"), plan[0]);
  assert.equal(photoPlan(plan, "Reitbahn 4, 06571 Wiehe"), plan[0]);
  assert.equal(photoPlan(plan, "reitbahn 4 "), plan[0]);
  assert.equal(photoPlan(plan, "Bergstraße 1"), undefined);
  assert.equal(photoPlan(plan, ""), undefined);
  const duplicate = [...plan, { ...plan[0], color: "Blue1" }];
  assert.equal(photoPlan(duplicate, "Reitbahn 4"), undefined);
  assert.equal(photoPlan([], "Reitbahn 4"), undefined);
});
