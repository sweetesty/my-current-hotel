#!/usr/bin/env node
/**
 * Finds buttons that cannot do anything.
 *
 * Four separate times now a control has turned out to be decorative — host
 * accept/decline, the calendar's Block and Open, "Sign out on that device",
 * and the moderation queue's Approve and publish. Each was found by somebody
 * clicking it and nothing happening, which is the most expensive way to find
 * it and the one that costs trust.
 *
 * A <Button> is considered live if it has an onClick, a type="submit" (inside
 * a form with an onSubmit), an asChild wrapping a link, a formAction, or a
 * disabled attribute that explains itself. Anything else is reported.
 *
 * Text-level and therefore approximate: it cannot tell that an onClick only
 * shows a toast — that is what reading the diff is for. It catches the case
 * where there is no handler at all, which is the one that has actually
 * happened, repeatedly.
 *
 *   node scripts/audit-dead-buttons.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (name.endsWith(".tsx")) out.push(path);
  }
  return out;
}

/**
 * The opening tag's attributes, found by scanning rather than by regex.
 *
 * `/<Button\b([^>]*?)>/` looks right and is wrong: it stops at the first `>`,
 * which in this codebase is usually the one inside `leadingIcon={<X />}`. The
 * attribute list came back truncated, `asChild` was never seen, and the first
 * run of this script reported 38 dead buttons of which almost all were links
 * that work perfectly. A checking tool that cries wolf is worse than none —
 * it trains you to skim its output.
 *
 * Counting brace depth handles the nesting correctly.
 */
function attributesOf(source, startIndex) {
  let depth = 0;

  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) {
      return { attrs: source.slice(startIndex, i), end: i + 1 };
    }
  }

  return null;
}

const LIVE_SIGNALS = [
  "onClick",
  "asChild",
  "type=\"submit\"",
  "formAction",
  "onSubmit",
  "href",
];

let total = 0;
const dead = [];

for (const file of walk(join(root, "src"))) {
  const source = readFileSync(file, "utf8");

  for (const match of source.matchAll(/<Button\b/g)) {
    const parsed = attributesOf(source, match.index + "<Button".length);
    if (!parsed) continue;

    total++;
    const { attrs, end } = parsed;

    if (LIVE_SIGNALS.some((signal) => attrs.includes(signal))) continue;

    /**
     * A parent that forwards its own handler down.
     *
     * <Dialog.Trigger asChild><Button>…</Button></Dialog.Trigger> gives the
     * Button no attributes of its own and works perfectly — Radix clones it
     * and attaches the handler. Looking back a short way for an asChild
     * parent removes a whole class of false alarm.
     */
    const preceding = source
      .slice(Math.max(0, match.index - 400), match.index)
      // A JSX comment between the trigger and the button is common and must
      // not hide the relationship.
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    if (/asChild\s*>\s*$/.test(preceding)) continue;

    /**
     * A disabled button with nothing to do is usually deliberate — "Not yet
     * available", a submit guard. Reported separately rather than ignored,
     * because "disabled forever" is its own kind of dead.
     */
    const isDisabled = /\bdisabled\b/.test(attrs);

    const line = source.slice(0, match.index).split("\n").length;

    // The label, for a report somebody can act on without opening the file.
    const after = source.slice(end, end + 120);
    const label = after.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

    dead.push({
      file: relative(root, file),
      line,
      label,
      disabled: isDisabled,
    });
  }
}

const live = dead.filter((d) => !d.disabled);
const inert = dead.filter((d) => d.disabled);

if (live.length > 0) {
  console.log("\x1b[31mNO HANDLER\x1b[0m — these do nothing when clicked:\n");
  for (const d of live) {
    console.log(`  ${d.file}:${d.line}  "${d.label}"`);
  }
}

if (inert.length > 0) {
  console.log("\n\x1b[33mDISABLED\x1b[0m — deliberate, but worth a look:\n");
  for (const d of inert) {
    console.log(`  ${d.file}:${d.line}  "${d.label}"`);
  }
}

console.log(
  live.length === 0
    ? `\n\x1b[32mOK\x1b[0m ${total} buttons checked, every one has a handler`
    : `\n${live.length} dead of ${total} buttons checked`,
);

process.exit(live.length === 0 ? 0 : 1);
