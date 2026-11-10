// @ts-check
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Copies MapLibre's Web Worker bundle into public/.
 *
 * MapLibre normally asks the bundler to resolve its worker URL. Turbopack does
 * not, which fails at runtime with "Worker failed to load" and leaves the map
 * stuck on its loading state. We serve the worker from a fixed public path
 * instead and point MapLibre at it with `setWorkerUrl()`.
 *
 * Runs on postinstall and before dev/build so the copy can never drift from the
 * installed version — a stale worker against a newer maplibre-gl is a subtle
 * and very annoying class of bug.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const targetDir = join(root, "public", "maplibre");

/**
 * Deliberately `.js`, not `.mjs`. Next serves unknown extensions from public/
 * with a non-JavaScript content type, and a Worker refuses to execute that —
 * which surfaces as the same opaque "Worker failed to load" error. The bundle
 * is self-contained (no import/export), so a classic .js extension is correct.
 */
const target = join(targetDir, "maplibre-gl-worker.js");

if (!existsSync(source)) {
  // Not an error: the package may simply not be installed yet.
  console.warn("[sync:maplibre] maplibre-gl not installed — skipping worker copy.");
  process.exit(0);
}

mkdirSync(targetDir, { recursive: true });

const sourceStat = statSync(source);
const isCurrent =
  existsSync(target) && statSync(target).mtimeMs >= sourceStat.mtimeMs;

if (isCurrent) {
  console.log("[sync:maplibre] worker already current.");
  process.exit(0);
}

copyFileSync(source, target);
console.log(
  `[sync:maplibre] copied worker → public/maplibre/maplibre-gl-worker.js (${Math.round(
    sourceStat.size / 1024,
  )} KB)`,
);
