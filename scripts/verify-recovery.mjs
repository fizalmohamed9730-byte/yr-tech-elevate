#!/usr/bin/env node
/**
 * YR NOVATECH recovery guard.
 *
 * Runs with no dependencies:  node scripts/verify-recovery.mjs
 *
 * It does not touch the database. It statically checks that the schema repair
 * scripts and the reports exist and stay safe, and that columns the deployed
 * app selects are present in the migration history. This is the regression
 * guard for the 2026-12 production schema-drift incident.
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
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

function listMigrations() {
  const dir = join(root, "supabase", "migrations");
  return existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith(".sql"))
    : [];
}

const migrations = listMigrations();
const allMigrationSql = migrations.map((f) => read(join("supabase", "migrations", f))).join("\n");
const catchup = read("supabase/scripts/PRODUCTION_CATCHUP_20261204.sql");
const verify = read("supabase/scripts/VERIFY_PRODUCTION_SCHEMA.sql");
const dedupe = read("supabase/migrations/20260917000001_fix_full_stack_task_duplication.sql");

// 1. Required recovery artefacts exist.
for (const f of [
  "PRODUCTION_RECOVERY_AUDIT.md",
  "ROOT_CAUSE_ANALYSIS.md",
  "DATABASE_AND_DATA_FLOW_REPORT.md",
  "STUDENT_TASK_WORKFLOW_REPORT.md",
  "SECURITY_AND_RLS_AUDIT.md",
  "PRODUCTION_DEPLOYMENT_CHECKLIST.md",
  "supabase/scripts/PRODUCTION_CATCHUP_20261204.sql",
  "supabase/scripts/VERIFY_PRODUCTION_SCHEMA.sql",
  "supabase/migrations/20261204000000_align_project_and_submission_columns.sql",
]) {
  check(`artefact exists: ${f}`, existsSync(join(root, f)));
}

// 2. The columns that broke production must be created by some migration.
for (const [table, column] of [
  ["submissions", "evidence_path"],
  ["submissions", "linkedin_url"],
  ["profiles", "country"],
  ["profiles", "discovery_source"],
  ["profiles", "discovery_other"],
  ["internships", "certificate_status"],
  ["internships", "certificate_revoked_at"],
  ["internships", "certificate_revoke_reason"],
  ["feedback", "status"],
  ["projects", "github_url"],
  ["projects", "demo_url"],
  ["projects", "image_url"],
]) {
  const re = new RegExp(
    `ALTER\\s+TABLE\\s+(?:public\\.)?${table}[\\s\\S]{0,4000}?ADD\\s+COLUMN\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${column}\\b`,
    "i",
  );
  check(`migration adds ${table}.${column}`, re.test(allMigrationSql));
}

// 3. The catch-up script must replay the missing range and the new alignment migration.
for (const marker of [
  "20260916000000_add_registration_analytics_fields.sql",
  "20260919000000_certificate_revoke_reissue.sql",
  "20261009000000_remove_certificate_payment_system.sql",
  "20261110000000_task_submission_evidence.sql",
  "20261203000000_fix_submissions_task_no_constraint.sql",
  "20261203000100_fix_auth_confirmation_and_profiles.sql",
  "20261204000000_align_project_and_submission_columns.sql",
]) {
  check(`catch-up includes ${marker}`, catchup.includes(marker));
}

// 4. Catch-up must remain non-destructive.
const destructive = [
  /DELETE\s+FROM\s+public\.(submissions|profiles|internships|user_roles)/i,
  /TRUNCATE\s+/i,
  /DROP\s+TABLE\s+(?!IF\s+EXISTS)/i,
  /ALTER\s+TABLE[^;]*DROP\s+COLUMN/i,
  /MIN\s*\(\s*id\s*\)/i,
];
for (const re of destructive) {
  check(`catch-up is non-destructive (${re})`, !re.test(catchup.replace(/--[^\n]*/g, "")));
}

// 5. The repaired dedupe migration must not delete rows.
check(
  "dedupe migration does not delete submissions",
  !/DELETE\s+FROM\s+public\.submissions/i.test(dedupe.replace(/--[^\n]*/g, "")),
);
check("dedupe migration warns instead of deleting", /RAISE\s+WARNING/i.test(dedupe));

// 6. Verification script must cover the critical objects.
for (const marker of [
  "evidence_path",
  "certificate_audit_log",
  "revoke_certificate",
  "reissue_certificate",
  "storage.buckets",
  "users_without_profile",
]) {
  check(`verify script covers ${marker}`, verify.includes(marker));
}

// 7. Reports must state the unresolved/manual-access requirement.
const audit = read("PRODUCTION_RECOVERY_AUDIT.md");
check(
  "audit report documents manual Supabase/Vercel access",
  /manual Supabase\/Vercel access/i.test(audit),
);

// Report.
console.log(`\nYR NOVATECH recovery guard`);
console.log(`  passed: ${passes.length}`);
console.log(`  failed: ${failures.length}\n`);
if (failures.length) {
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("  ✓ all recovery invariants hold\n");
