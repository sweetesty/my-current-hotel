#!/usr/bin/env node
/**
 * sync-dark-tokens.mjs
 *
 * globals.css carries the dark palette twice: once under `.dark` (an explicit
 * choice, applied server-side from the mch-theme cookie) and once under
 * `@media (prefers-color-scheme: dark)` for visitors who have never touched
 * the toggle. Plain CSS has no way to share one declaration block between a
 * class and a media query, so the duplication is structural.
 *
 * This keeps the copy honest. Run it after editing the `.dark` tokens; it
 * rewrites the generated block to match. `--check` verifies without writing,
 * so CI can fail on drift instead of shipping two different dark themes.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "app", "globals.css");
const src = readFileSync(file, "utf8");

const darkStart = src.indexOf(".dark {");
if (darkStart === -1) {
  console.error("Could not find the `.dark {` block in globals.css");
  process.exit(1);
}
const darkEnd = src.indexOf("\n}", darkStart) + 2;
const tokens = src.slice(darkStart + ".dark {".length, darkEnd - 2);

const MARKER = "html:not(.light):not(.dark) {";
const genStart = src.indexOf(MARKER);
if (genStart === -1) {
  console.error("Could not find the generated media block");
  process.exit(1);
}
const genEnd = src.indexOf("\n  }", genStart) + 4;
const current = src.slice(genStart + MARKER.length, genEnd - 4);

if (current === tokens) {
  console.log("\x1b[32mIn sync.\x1b[0m");
  process.exit(0);
}

if (process.argv.includes("--check")) {
  console.error(
    "\x1b[31mDark tokens have drifted.\x1b[0m The `.dark` block and the " +
      "prefers-color-scheme block in globals.css differ.\n" +
      "Run: node scripts/sync-dark-tokens.mjs",
  );
  process.exit(1);
}

writeFileSync(file, src.slice(0, genStart + MARKER.length) + tokens + src.slice(genEnd - 4));
console.log("\x1b[32mSynced\x1b[0m the prefers-color-scheme block from `.dark`.");
