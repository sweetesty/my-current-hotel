// Compact ESLint report: one line per problem, grouped by rule.
import { ESLint } from "eslint";

const eslint = new ESLint();
const results = await eslint.lintFiles(["src"]);

const byRule = new Map();
let errors = 0;
let warnings = 0;

for (const file of results) {
  const name = file.filePath.replace(/.*my current hotel[\\/]/, "").replace(/\\/g, "/");
  for (const m of file.messages) {
    if (m.severity === 2) errors += 1;
    else warnings += 1;
    const rule = m.ruleId ?? "(parse)";
    if (!byRule.has(rule)) byRule.set(rule, []);
    byRule.get(rule).push(`${m.severity === 2 ? "ERR " : "warn"} ${name}:${m.line}`);
  }
}

for (const [rule, lines] of [...byRule].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`\n${rule}  (${lines.length})`);
  for (const line of lines) console.log(`  ${line}`);
}

console.log(`\n${errors} errors, ${warnings} warnings`);
