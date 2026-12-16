import { readFileSync } from "node:fs";
import { readPlan } from "../lib/geopackage";
import { compareAddresses, readExecution } from "../lib/matching";

const [planFile, executionFile, projectId, layer] = process.argv.slice(2);
try {
  if (!planFile || !executionFile || !projectId) {
    throw new Error("Użycie: npm run match -- plan.gpkg address_point.geojson ID_PROJEKTU [WARSTWA]");
  }
  const plan = readPlan(planFile, layer);
  const built = readExecution(JSON.parse(readFileSync(executionFile, "utf8")), projectId);
  const result = compareAddresses(plan, built);
  console.log(JSON.stringify({ projectId, ...result }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Nie udało się porównać adresów.");
  process.exitCode = 1;
}
