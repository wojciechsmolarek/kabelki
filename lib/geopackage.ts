import { DatabaseSync } from "node:sqlite";
import { projectPoint, type PlannedAddress } from "./matching";

// GeoPackage header and WKB have independent byte order flags. The optional
// bounding envelope precedes WKB and can contain XY, XYZ, XYM or XYZM ranges.
function point(blob: unknown, layerSrid: number) {
  if (blob == null) return null;
  if (!(blob instanceof Uint8Array) || blob.length < 8 || blob[0] !== 0x47 || blob[1] !== 0x50) {
    throw new Error("Nieprawidłowa geometria GeoPackage.");
  }
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const flags = blob[3];
  if (flags & 16) return null;
  if (view.getInt32(4, Boolean(flags & 1)) !== layerSrid) throw new Error("Niezgodny CRS w warstwie.");
  const offset = 8 + [0, 32, 48, 48, 64][(flags >> 1) & 7];
  if (!Number.isFinite(offset) || blob.length < offset + 21 || blob[offset] > 1) {
    throw new Error("Uszkodzony nagłówek WKB.");
  }
  const le = blob[offset] === 1;
  if (![1, 1001, 2001, 3001].includes(view.getUint32(offset + 1, le))) {
    throw new Error("Oczekiwano geometrii punktowej.");
  }
  return projectPoint(view.getFloat64(offset + 5, le), view.getFloat64(offset + 13, le), layerSrid);
}

function quoted(identifier: string) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function readPlan(path: string, layer?: string): PlannedAddress[] {
  const db = new DatabaseSync(path, { readOnly: true, enableDoubleQuotedStringLiterals: false });
  try {
    db.exec("pragma trusted_schema=off; pragma query_only=on");
    const layers = db.prepare(`
      select table_name, column_name, srs_id from gpkg_geometry_columns
      where upper(geometry_type_name) = 'POINT'
    `).all().filter(({ table_name: name }) =>
      layer ? name === layer : /(?:^|[-_ ])Adressen$/i.test(String(name)));
    if (layers.length !== 1) throw new Error("Wskaż dokładnie jedną warstwę punktową Adressen.");
    const { table_name, column_name, srs_id } = layers[0];
    const srid = Number(srs_id);
    if (![25832, 32632, 4326].includes(srid)) throw new Error(`Nieobsługiwany EPSG:${srid}`);
    const sql = `select fid, Adresse, ColorSubdu, SNRV, ${quoted(String(column_name))} as geometry
      from ${quoted(String(table_name))} order by fid`;
    return db.prepare(sql).all().map((row) => ({
      id: String(row.fid),
      address: String(row.Adresse ?? "").trim(),
      color: row.ColorSubdu == null ? null : String(row.ColorSubdu),
      bundle: row.SNRV == null ? null : String(row.SNRV),
      point: point(row.geometry, srid),
    }));
  } finally {
    db.close();
  }
}
