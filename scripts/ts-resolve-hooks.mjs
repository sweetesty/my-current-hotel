/**
 * The resolve hook itself. See ts-resolve.mjs for why this exists.
 */

import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve as resolvePath } from "node:path";

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Modules Next.js provides that do not exist outside it.
 *
 * `server-only` is a build-time marker: importing it from a client component
 * is meant to fail the build. It has no runtime behaviour, so a plain node
 * process can satisfy it with an empty module — without this, any server
 * module that correctly marks itself server-only is untestable from a script.
 */
const NEXT_PROVIDED = new Set(["server-only", "client-only"]);

/**
 * Next ships these as extensionless subpaths that its own bundler resolves.
 * Plain node needs the real filename, so a route handler importing
 * `next/server` is unloadable from a script without this.
 */
const NEXT_SUBPATH = new Map([
  ["next/server", "next/server.js"],
  ["next/headers", "next/headers.js"],
  ["next/navigation", "next/navigation.js"],
  ["next/cache", "next/cache.js"],
]);

export async function resolve(specifier, context, nextResolve) {
  if (NEXT_PROVIDED.has(specifier)) {
    return { url: "data:text/javascript,export{}", shortCircuit: true };
  }

  if (NEXT_SUBPATH.has(specifier)) {
    return nextResolve(NEXT_SUBPATH.get(specifier), context);
  }

  // `@/lib/...` → `<root>/src/lib/...`, matching the tsconfig path alias.
  if (specifier.startsWith("@/")) {
    const base = join(ROOT, "src", specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
  }

  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    // Only retry extensionless RELATIVE specifiers. A bare package name that
    // failed to resolve is a genuinely missing dependency, and appending .ts
    // to it would turn a clear error into a confusing one.
    if (!specifier.startsWith(".") || /\.[cm]?[jt]sx?$/.test(specifier)) throw error;

    const parent = context.parentURL ? dirname(fileURLToPath(context.parentURL)) : ROOT;
    const base = resolvePath(parent, specifier);

    for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    throw error;
  }
}
