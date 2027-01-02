// SPDX-License-Identifier: Apache-2.0
// Checks Bakehead's sums, and that its first screen draws.
// Added by Claude when the project was prepared for release.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
// Inside the project, so that the built copy can find React.
const dir = mkdtempSync(join(root, "node_modules", ".bakehead-"));
after(() => rmSync(dir, { recursive: true, force: true }));

// The sums are private to bakehead.jsx, so export them from a built copy.
const names = "DEFAULTS, localBoilF, doneTargetF, effectiveMinutes, ddtWaterTemp, fmtClock, fmtMins";
const outfile = join(dir, "bakehead.mjs");
await build({
  stdin: {
    contents: readFileSync(join(root, "bakehead.jsx"), "utf8") + `\nexport { ${names} };\n`,
    loader: "jsx",
    resolveDir: root,
  },
  bundle: true, format: "esm", platform: "node", jsx: "automatic",
  packages: "external", outfile,
});
const b = await import(pathToFileURL(outfile).href);

test("water boils at about 202 F at 5,280 ft", () => {
  assert.equal(b.DEFAULTS.altitudeFt, 5280);
  assert.equal(Math.round(b.localBoilF(5280)), 202);
  assert.equal(b.localBoilF(0), 212);
});

test("the pull temperature stays under the local boiling point", () => {
  assert.equal(b.doneTargetF(5280, 207), 200);
  assert.equal(b.doneTargetF(0, 207), 207);
});

test("only ferment stages follow temperature, doubling per interval", () => {
  const bulk = { kind: "ferment", minutes: 240 };
  assert.equal(b.effectiveMinutes(bulk, 75, 75, 17, 1), 240);
  assert.equal(b.effectiveMinutes(bulk, 75, 58, 17, 1), 480);
  assert.equal(b.effectiveMinutes(bulk, 75, 92, 17, 1), 120);
  assert.equal(b.effectiveMinutes({ kind: "fixed", minutes: 60 }, 75, 58, 17, 1), 60);
});

test("water temperature, with and without a starter", () => {
  const d = { target: 76, room: 70, flour: 70, preferment: 70, friction: 3 };
  assert.equal(b.ddtWaterTemp({ ...d, usePreferment: false }), 85);
  assert.equal(b.ddtWaterTemp({ ...d, usePreferment: true }), 91);
});

test("times read correctly", () => {
  assert.equal(b.fmtClock(3_723_000), "1:02:03");
  assert.equal(b.fmtClock(-5), "00:00");
  assert.equal(b.fmtMins(75), "1h 15m");
});

test("the first screen draws", async () => {
  const { renderToString } = await import("react-dom/server");
  const { createElement } = await import("react");
  const html = renderToString(createElement(b.default));
  assert.match(html, /BAKEHEAD/);
  assert.match(html, /Start bake/);
});
