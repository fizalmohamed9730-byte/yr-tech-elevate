#!/usr/bin/env node
/**
 * YR NOVATECH password-recovery guard.
 *
 * Runs with no dependencies:  node scripts/verify-password-reset.mjs
 *
 * Static invariants for the recovery flow:
 *  - recovery always redirects to the canonical production URL
 *  - a single implementation handles recovery tokens (no duplicate setSession)
 *  - no PKCE migration, no token logging, no password persistence
 *  - expired / already-used links are surfaced to the user
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const passes = [];

function check(name, condition, detail = "") {
  if (condition) passes.push(name);
  else failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
}

function read(rel) {
  const p = join(root, rel);
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

const srcFiles = walk(join(root, "src"));
const srcText = srcFiles
  .map((f) => `\n/* ${relative(root, f)} */\n${readFileSync(f, "utf8")}`)
  .join("\n");

const siteUrl = read("src/lib/site-url.ts");
const passwordReset = read("src/lib/password-reset.ts");
const resetRoute = read("src/routes/reset-password.tsx");
const authRoute = read("src/routes/auth.tsx");
const client = read("src/integrations/supabase/client.ts");

// 1. Canonical production URL.
check(
  "site-url pins the production domain",
  /https:\/\/yrnovatech\.in/.test(siteUrl),
);
check(
  "site-url exposes getResetPasswordUrl -> /reset-password",
  /getResetPasswordUrl[\s\S]{0,200}\/reset-password/.test(siteUrl),
);

// 2. Dedicated route exists and is registered.
check("reset-password route file exists", resetRoute.length > 0);
check(
  'reset-password registers createFileRoute("/reset-password")',
  /createFileRoute\("\/reset-password"\)/.test(resetRoute),
);
check(
  "route tree includes /reset-password",
  /'\/reset-password'/.test(read("src/routeTree.gen.ts")),
);

// 3. Every reset request uses the canonical redirect target.
const resetCalls = (srcText.match(/resetPasswordForEmail\s*\(/g) ?? []).length;
check("exactly one resetPasswordForEmail call site", resetCalls === 1, `found ${resetCalls}`);
check(
  "reset call uses getResetPasswordUrl()",
  /resetPasswordForEmail\([^)]*\{[\s\S]{0,160}redirectTo:\s*getResetPasswordUrl\(\)/.test(
    passwordReset,
  ),
);
check(
  "auth page no longer builds a reset redirect from window.location.origin",
  !/resetPasswordForEmail/.test(authRoute) && /requestPasswordReset\(/.test(authRoute),
);

// 4. Single owner of recovery tokens: no manual setSession / hash parsing.
check(
  "auth page does not manually call setSession",
  !/setSession\s*\(/.test(authRoute),
);
check(
  "auth page does not read access_token/refresh_token",
  !/access_token|refresh_token/.test(authRoute),
);
check(
  "recovery route delegates verification to detectSessionInUrl",
  !/detectSessionInUrl\s*:/.test(resetRoute) && !/setSession\s*\(/.test(resetRoute),
);

// 5. Implicit flow preserved (no PKCE migration), detection not disabled.
check("client does not disable detectSessionInUrl", !/detectSessionInUrl\s*:\s*false/.test(client));
check("client does not switch to PKCE", !/flowType\s*:\s*["']pkce["']/.test(client));

// 6. Error handling for expired / used / denied links.
for (const marker of ["otp_expired", "access_denied", "missing_session", "invalid_token"]) {
  check(`recovery errors classify ${marker}`, passwordReset.includes(marker));
}
check(
  "recovery route renders the error text and a resend form",
  /recoveryErrorMessage\(/.test(resetRoute) && /handleResend/.test(resetRoute),
);

// 7. Password update path.
check("recovery route updates via supabase.auth.updateUser", /updateUser\(\{\s*password/.test(resetRoute));
check("recovery route signs out after success", /auth\.signOut\(/.test(resetRoute));
check('recovery route returns to /auth', /navigate\(\{\s*to:\s*"\/auth"/.test(resetRoute));
check(
  "recovery route never redirects to the dashboard",
  !/["']\/dashboard["']/.test(resetRoute),
);
check(
  "recovery route validates minimum password length",
  /PASSWORD_MIN_LENGTH\s*=\s*8/.test(resetRoute),
);

// 8. Refresh persistence without storing secrets.
check(
  "recovery route re-checks the persisted session on mount",
  /getSession\(\)/.test(resetRoute),
);
check(
  "no password written to localStorage",
  !/localStorage[\s\S]{0,80}password/i.test(srcText),
);

// 9. No token logging anywhere in src.
check(
  "no console logging of recovery tokens",
  !/console\.[a-z]+\([^)]*(access_token|refresh_token)/.test(srcText),
);

// 10. Service-role client never imported into public recovery code.
check(
  "recovery code does not import the service-role client",
  !/client\.server/.test(passwordReset) && !/client\.server/.test(siteUrl) &&
    !/client\.server/.test(resetRoute),
);

// 11. Generic messaging (no account enumeration).
check(
  "reset request copy is generic",
  /If an account exists for that email/.test(passwordReset),
);
check(
  "no user-existence branch in the reset request",
  !/user_not_found|not found/i.test(passwordReset),
);

// 12. Stray origin-based reset links must not come back.
check(
  "no reset redirect built from window.location.origin",
  !/window\.location\.origin[\s\S]{0,40}reset/i.test(srcText),
);

console.log("\nYR NOVATECH password-recovery guard");
console.log(`  passed: ${passes.length}`);
console.log(`  failed: ${failures.length}\n`);
if (failures.length) {
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("  ✓ all password-recovery invariants hold\n");
