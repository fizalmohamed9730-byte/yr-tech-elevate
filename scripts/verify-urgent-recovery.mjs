#!/usr/bin/env node
/**
 * Focused guard for the four urgent production problems.
 * Run: node scripts/verify-urgent-recovery.mjs
 * No database access. Static contract checks only.
 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : "");
const stripComments = (s) => s.replace(/--[^\n]*/g, "");

const workflow = read("supabase/migrations/20261204010000_urgent_submission_workflow_repair.sql");
const auth = read("supabase/migrations/20261204020000_registration_student_role_and_autoconfirm.sql");
const authPage = read("src/routes/auth.tsx");
const tasks = read("src/lib/tasks.ts");

const failures = [];
const passes = [];
const check = (name, ok, detail = "") =>
  ok ? passes.push(name) : failures.push(`${name}${detail ? ` — ${detail}` : ""}`);

// Problem 2/3/4: schema contract.
check("adds submissions.evidence_path", /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+evidence_path/i.test(workflow));
check("widens task_no to 1..10", /CHECK\s*\(\s*task_no\s+BETWEEN\s+1\s+AND\s+10\s*\)/i.test(workflow));
check("validates existing task_no rows", /VALIDATE\s+CONSTRAINT\s+submissions_task_no_check/i.test(workflow));
check("creates private submissions bucket", /INSERT\s+INTO\s+storage\.buckets[\s\S]*?'submissions'[\s\S]*?false/i.test(workflow));
check("adds evidence upload policy", /CREATE\s+POLICY\s+"Users upload to own submissions"/i.test(workflow));
check("adds evidence read policy (owner or admin)", /Users read own submissions, admins all[\s\S]*?has_role\(auth\.uid\(\),\s*'admin'\)/i.test(workflow));
check("reloads PostgREST schema", /NOTIFY\s+pgrst/i.test(workflow));

// No destructive statements in the urgent workflow migration.
for (const re of [
  /DROP\s+TABLE/i,
  /TRUNCATE/i,
  /DELETE\s+FROM/i,
  /UPDATE\s+public\.submissions/i,
  /DROP\s+COLUMN/i,
]) {
  check(`workflow migration non-destructive (${re})`, !re.test(stripComments(workflow)));
}

// Problem 1: registration/auth policy.
check("auto-confirms NEW auth users only", /CREATE\s+TRIGGER\s+tr_auto_confirm_emails[\s\S]*?BEFORE\s+INSERT\s+ON\s+auth\.users/i.test(auth));
check("does not mass-confirm existing users", !/UPDATE\s+auth\.users/i.test(stripComments(auth)));
check("new users get the student role", /v_role\s+public\.app_role\s*:=\s*'student'/i.test(auth));
check("admin cannot be assigned from metadata", !/raw_user_meta_data->>'role'/i.test(stripComments(auth)));
check("creates internship only with a domain", /IF\s+v_domain\s+IS\s+NOT\s+NULL\s+THEN/i.test(auth));
check("does not convert existing intern roles", !/UPDATE\s+public\.user_roles/i.test(stripComments(auth)));
check("does not reset passwords", !/encrypted_password|UPDATE\s+auth\.users/i.test(stripComments(auth)));
check("profile role default becomes student", /ALTER\s+COLUMN\s+role\s+SET\s+DEFAULT\s+'student'/i.test(auth));

// Login UX: unconfirmed users get a real recovery path.
check("auth page detects unconfirmed by code", /email_not_confirmed/.test(authPage));
check("auth page detects unconfirmed by message", /not confirmed/i.test(authPage));
check("auth page always offers resend", /Didn't get the confirmation email\? Resend/.test(authPage));
check("resend does not enumerate accounts", /If this email needs confirmation/i.test(authPage));

// Task contract: code and DB agree (1..10).
check("MAX_TASK_NO is 10", /MAX_TASK_NO\s*=\s*10/.test(tasks));
const taskNumbers = [...tasks.matchAll(/\btask\(\s*(\d+)\s*,/g)].map((m) => Number(m[1]));
const maxInCode = taskNumbers.length ? Math.max(...taskNumbers) : 0;
check("all task definitions are within 1..10", maxInCode > 0 && maxInCode <= 10, `max=${maxInCode}`);

console.log(`\nURGENT recovery guard`);
console.log(`  passed: ${passes.length}`);
console.log(`  failed: ${failures.length}`);
if (failures.length) {
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log("  ✓ all urgent-workflow invariants hold\n");
