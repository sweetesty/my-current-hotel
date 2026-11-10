#!/usr/bin/env node
/**
 * audit-responsive.mjs — find layouts that will overflow a phone.
 *
 *   node scripts/audit-responsive.mjs
 *
 * Static analysis of the source, not a screenshot diff. It looks for the
 * handful of patterns that actually cause horizontal scroll on a 360px-wide
 * device, which is the width that matters in the markets this platform
 * targets — an Android phone at 360 or 390 CSS pixels, not an iPhone Pro Max.
 *
 * What it checks:
 *   1. A wide `min-w-[...]` with no scrollable ancestor — the usual cause.
 *   2. Tables without an overflow container.
 *   3. Fixed pixel widths above the viewport.
 *   4. Grids that never collapse to one column.
 *   5. Touch targets below 44px where a size is stated explicitly.
 *
 * A finding is a STRONG HINT, not proof — the checker cannot see computed
 * layout. Each one names the file and line so it can be judged.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The narrowest viewport worth designing for. */
const MIN_VIEWPORT = 360;

const files = [];
(function collect(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collect(full);
    else if (/\.tsx$/.test(entry)) files.push(full);
  }
})(join(root, "src"));

const findings = [];
const add = (file, line, rule, detail) =>
  findings.push({ file: relative(root, file).split(sep).join("/"), line, rule, detail });

for (const file of files) {
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");

  lines.forEach((line, i) => {
    const lineNo = i + 1;

    /* ---- 1. wide min-w with no scroll container nearby ---------------- */
    for (const m of line.matchAll(/min-w-\[(\d+)px\]/g)) {
      const width = Number(m[1]);
      if (width <= MIN_VIEWPORT) continue;

      // Look back a few lines for an overflow wrapper. The table pattern in
      // this codebase puts it on the immediately preceding div.
      const context = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
      if (/overflow-x-auto|overflow-auto|overflow-x-scroll/.test(context)) continue;

      add(file, lineNo, "unscrollable min-width", `min-w-[${width}px] with no overflow-x ancestor within 4 lines`);
    }

    /* ---- 2. tables without an overflow wrapper ------------------------ */
    if (/<table\b/.test(line)) {
      /**
       * Only a table pinned WIDER than the viewport can overflow. A plain
       * `w-full` table reflows to its container, so flagging those is noise —
       * and a checker that cries wolf is one that gets switched off.
       */
      const forcedWide = /min-w-\[(\d+)px\]/.exec(line);
      if (forcedWide && Number(forcedWide[1]) > MIN_VIEWPORT) {
        const context = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
        if (!/overflow-x-auto|overflow-auto|overflow-x-scroll/.test(context)) {
          add(file, lineNo, "table not scrollable", `min-w-[${forcedWide[1]}px] with no overflow-x container`);
        }
      }
    }

    /* ---- 3. fixed widths wider than the viewport ---------------------- */
    for (const m of line.matchAll(/(?<![a-z:-])w-\[(\d+)px\]/g)) {
      const width = Number(m[1]);
      /**
       * The colon in the lookbehind matters. `sm:w-[420px]` only applies from
       * 640px up, so it is not a mobile hazard at all — without excluding the
       * prefix, every responsive utility in the codebase gets reported.
       *
       * max-w-[...] is a ceiling rather than a floor, and is always fine.
       */
      if (width > MIN_VIEWPORT && !/max-w-\[/.test(line)) {
        add(file, lineNo, "fixed width over viewport", `w-[${width}px] does not shrink below ${MIN_VIEWPORT}px`);
      }
    }

    /* ---- 4. multi-column grids that never collapse -------------------- */
    /**
     * Three or more columns, not two.
     *
     * Two columns of short content at 360px is normal and readable — a
     * check-in/check-out pair, a stat card row. Flagging it buries the cases
     * that genuinely break.
     *
     * Two further exemptions, both deliberate designs rather than oversights:
     *   - a grid inside a fixed aspect ratio is a photo collage, and it is
     *     meant to stay a collage at every width
     *   - seven columns is a week. Collapsing a calendar stops it being one.
     */
    const gridCols = line.match(/(?<![a-z:])grid-cols-([3-9]|1[0-2])\b/);
    const isCollage = /aspect-\[/.test(line);
    const isCalendar = gridCols?.[1] === "7";

    if (
      gridCols &&
      !isCollage &&
      !isCalendar &&
      !/\b(sm|md|lg|xl|@[a-z0-9]+):grid-cols-/.test(line)
    ) {
      add(file, lineNo, "grid never collapses", `grid-cols-${gridCols[1]} with no responsive prefix`);
    }

    /* ---- 5. explicit touch targets below 44px ------------------------- */
    for (const m of line.matchAll(/(?<![a-z-])(?:size|h)-(\d+)(?![\d.])/g)) {
      const px = Number(m[1]) * 4; // Tailwind spacing unit = 4px
      if (px >= 44) continue;
      // Only flag things that are plausibly interactive.
      if (!/<button|<Link|role="button"|onClick|<a\b/.test(line)) continue;
      // Icons inside a larger button are not the target themselves.
      if (/aria-hidden/.test(line)) continue;
      add(file, lineNo, "small touch target", `${px}px — below the 44px minimum`);
    }
  });
}

/* ------------------------------------------------------------- report --- */

const byRule = new Map();
for (const f of findings) {
  if (!byRule.has(f.rule)) byRule.set(f.rule, []);
  byRule.get(f.rule).push(f);
}

console.log(`\nScanned ${files.length} components at a ${MIN_VIEWPORT}px viewport.\n`);

if (findings.length === 0) {
  console.log("\x1b[32mNo responsive hazards found.\x1b[0m\n");
  process.exit(0);
}

for (const [rule, items] of [...byRule].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`\x1b[33m${rule}\x1b[0m (${items.length})`);
  for (const f of items.slice(0, 12)) {
    console.log(`  ${f.file}:${f.line}`);
    console.log(`      ${f.detail}`);
  }
  if (items.length > 12) console.log(`  … and ${items.length - 12} more`);
  console.log();
}

console.log(`${findings.length} hazard(s) to review.\n`);
