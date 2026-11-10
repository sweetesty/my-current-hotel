/**
 * Module resolver hook so plain `node` can load the app's TypeScript data
 * modules directly.
 *
 * Node 24 strips TypeScript types on its own, but its ESM resolver still
 * requires a file extension — and the app's sources use `./photos`, not
 * `./photos.ts`, because that is what a bundler expects. This bridges the two
 * by retrying a failed relative resolution with `.ts`, then `/index.ts`.
 *
 * Also maps the `@/` path alias to `src/`, matching tsconfig paths.
 *
 * Used by the seed and verification scripts so they read the SAME sample data
 * the UI does. A second hand-maintained copy of the fixtures would drift from
 * the first within a week.
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/seed-db.ts
 */

import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("./ts-resolve-hooks.mjs", pathToFileURL("./scripts/"));
