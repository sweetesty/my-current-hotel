#!/usr/bin/env node
/**
 * scan-secrets.mjs — refuse to let a credential reach the repository.
 *
 *   npm run scan:secrets
 *
 * Deliberately narrow. A scanner that cries wolf gets switched off within a
 * week, so this matches only patterns that are unambiguously a live
 * credential: provider-prefixed keys, private key blocks, and JWTs that decode
 * to a Supabase service role.
 *
 * It checks TRACKED files plus anything staged. .env.local is gitignored and
 * is therefore not scanned — the point is catching a secret on its way INTO
 * version control, not auditing files that are already excluded.
 */

import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const RULES = [
  {
    name: "Supabase service-role key",
    // A JWT whose payload names the service role. The anon key is public by
    // design and must NOT trip this, so the role is matched, not the shape.
    test: (text) => {
      const matches = text.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g) ?? [];
      return matches.some((jwt) => {
        try {
          const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
          return payload.role === "service_role";
        } catch {
          return false;
        }
      });
    },
  },
  { name: "Supabase access token", pattern: /\bsbp_[a-f0-9]{40}\b/ },
  { name: "Paystack secret key", pattern: /\bsk_(?:live|test)_[A-Za-z0-9]{20,}\b/ },
  { name: "AWS access key id", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Private key block", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "Slack token", pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { name: "Stripe secret key", pattern: /\bsk_live_[0-9a-zA-Z]{24,}\b/ },
  { name: "Generic bearer secret assignment", pattern: /(?:SECRET|PASSWORD|TOKEN)\s*[:=]\s*["'][A-Za-z0-9+/_-]{32,}["']/ },
];

/** Files that legitimately contain credential-SHAPED text. */
const ALLOW = [
  "scripts/scan-secrets.mjs", // the patterns themselves
  ".env.example", // placeholders only
  "docs/SECURITY.md",
  "docs/SECURITY-AUDIT.md",
  "docs/PAYMENTS.md",
];

function tracked() {
  try {
    const out = execSync("git ls-files", { encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
    return out.split("\n").filter(Boolean);
  } catch {
    // Not a git repository yet — scanning nothing is better than scanning
    // node_modules, which would take minutes and find other people's test
    // fixtures.
    console.log("\x1b[33mNot a git repository; nothing tracked to scan.\x1b[0m");
    return [];
  }
}

const findings = [];

for (const file of tracked()) {
  if (ALLOW.some((a) => file.endsWith(a))) continue;
  if (!existsSync(file)) continue;
  if (/\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|mp4|pdf|zip)$/i.test(file)) continue;

  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }

  for (const rule of RULES) {
    const hit = rule.pattern ? rule.pattern.test(text) : rule.test(text);
    if (hit) findings.push({ file, rule: rule.name });
  }
}

if (findings.length === 0) {
  console.log("\x1b[32mNo credentials found in tracked files.\x1b[0m");
  process.exit(0);
}

console.error(`\n\x1b[31m${findings.length} potential credential(s) in version control:\x1b[0m\n`);
for (const f of findings) console.error(`  ${f.rule.padEnd(34)} ${f.file}`);
console.error(
  "\nIf any of these are real: rotate the credential FIRST, then remove it.\n" +
    "Deleting it in a later commit does not help — the old commit still has it.\n",
);
process.exit(1);
