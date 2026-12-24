import assert from "node:assert/strict";
import test from "node:test";
import { checksFor, isDecision, rosslebenDepth, summarize, type Photo } from "../lib/inspection";

const photo: Photo = {
  id: "photo-1",
  address: "Reitbahn 11",
  capturedAt: "2026-10-08T13:05:00Z",
  category: "Hauszuführung",
  src: "/demo/connection.svg",
};

test("comparison ignores letter case but not the second subduct series", () => {
  const color = (observedColor: string) =>
    checksFor({ ...photo, expectedColor: "Green2", observedColor })[0].level;
  assert.equal(color(" GReen2 "), "info");
  assert.equal(color("Green1"), "warning");
  assert.equal(color("GREEN - GREEN"), "unknown");
  assert.equal(color(""), "unknown");
});

test("depth warning depends on the project and crossing type; it never proves cover", () => {
  const check = (depthCm: number, crossing?: boolean, alongRoad?: boolean) =>
    checksFor({ ...photo, depthCm, crossing, alongRoad }, rosslebenDepth)[0];
  assert.equal(check(39.9, false, false).level, "warning");
  assert.equal(check(40, false, false).level, "info");
  assert.equal(check(59, false, true).level, "warning");
  assert.equal(check(60, false, true).level, "info");
  assert.equal(check(79, true).level, "warning");
  assert.equal(check(80, true).level, "info");
  assert.match(check(100, true).detail, /nie potwierdza/);
  // Non-crossing without along-road evidence has no applicable threshold.
  assert.equal(check(40, false).level, "unknown");
  assert.equal(check(90, false).level, "unknown");
  assert.equal(check(40).level, "unknown");
  assert.equal(check(0, false, false).level, "unknown");
  assert.equal(checksFor({ ...photo, depthCm: 35, crossing: false, alongRoad: false })[0].level, "unknown");
});

test("every photo at one address needs its own decision, even with matching data", () => {
  const photos: Photo[] = [
    { ...photo, review: { status: "ok", note: "" } },
    { ...photo, id: "photo-2", expectedColor: "Green2", observedColor: "Green2" },
  ];
  assert.equal(summarize([]).complete, false);
  assert.equal(summarize(photos).reviewed, 1);
  assert.equal(summarize(photos).complete, false);
  photos[1].review = { status: "fix", note: "Powtórzyć zdjęcie." };
  assert.equal(summarize(photos).complete, true);
  assert.equal(summarize(photos).counts.fix, 1);
});

test("reject invalid decisions before saving or restoring them", () => {
  for (const status of ["pending", "constructor", "unknown", 0, null]) {
    assert.equal(isDecision({ status, note: "" }), false);
  }
  assert.equal(isDecision({ status: "ok", note: "a".repeat(2001) }), false);
  assert.equal(isDecision({ status: "missing", note: "Brak zdjęcia domu" }), true);
});
