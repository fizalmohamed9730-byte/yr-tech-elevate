#!/usr/bin/env node
/**
 * Verifies that internship status is derived from real required-task completion
 * instead of the (possibly stale) stored internships.status value.
 *
 * Run: node scripts/verify-internship-status.mjs
 * No database access. Imports the real helper and also checks the two dashboards
 * render from it.
 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : "");

const { deriveInternshipStatus, internshipStatusLabel, getTasksForSlug } = await import(
  pathToFileURL(join(root, "src/lib/tasks.ts")).href
);

const failures = [];
const passes = [];
const check = (name, ok, detail = "") =>
  ok ? passes.push(name) : failures.push(`${name}${detail ? ` - ${detail}` : ""}`);

function expectStatus(name, actual, expected) {
  check(name, actual === expected, `expected "${expected}", got "${actual}"`);
}

// Required task counts must match the DB helper / frontend task definitions.
check("Full Stack 1 Month has 5 required tasks", getTasksForSlug("full-stack", "1 Month").length === 5);
check("Full Stack 2 Months has 7 required tasks", getTasksForSlug("full-stack", "2 Months").length === 7);
check("Full Stack 3 Months has 10 required tasks", getTasksForSlug("full-stack", "3 Months").length === 10);
check("AI/ML 1 Month has 5 required tasks", getTasksForSlug("artificial-intelligence", "1 Month").length === 5);

// The reported production bug: stored status says completed, UI progress says 4/5.
expectStatus(
  "4/5 + stored completed is In Progress (active)",
  deriveInternshipStatus("completed", 4, 5, 0),
  "active",
);
expectStatus("0/5 + stored completed is In Progress", deriveInternshipStatus("completed", 0, 5, 0), "active");
expectStatus("2/5 + stored completed is In Progress", deriveInternshipStatus("completed", 2, 5, 0), "active");
expectStatus("3/5 + stored completed is In Progress", deriveInternshipStatus("completed", 3, 5, 0), "active");

// Full completion is allowed.
expectStatus("5/5 + stored completed stays Completed", deriveInternshipStatus("completed", 5, 5, 0), "completed");
expectStatus("5/5 + stored active becomes Completed", deriveInternshipStatus("active", 5, 5, 0), "completed");
expectStatus("3/3 + stored active becomes Completed", deriveInternshipStatus("active", 3, 3, 0), "completed");

// Pending review must never be reported as completed.
expectStatus(
  "5/5 but one task still pending review is not Completed",
  deriveInternshipStatus("completed", 5, 5, 1),
  "active",
);

// Admin workflow states are preserved.
expectStatus("cancelled status is preserved", deriveInternshipStatus("cancelled", 5, 5, 0), "cancelled");
expectStatus("un-approved pending application is preserved", deriveInternshipStatus("pending", 0, 5, 0), "pending");
expectStatus("unknown duration still does not fake completion", deriveInternshipStatus("completed", 4, 0, 0), "active");

// Labels used by the dashboards.
check('active renders as "In Progress"', internshipStatusLabel("active") === "In Progress");
check('completed renders as "Completed"', internshipStatusLabel("completed") === "Completed");
check('pending renders as "Pending"', internshipStatusLabel("pending") === "Pending");
check('cancelled renders as "Cancelled"', internshipStatusLabel("cancelled") === "Cancelled");

// The student dashboard must render the derived status, not internships.status.
const dashboard = read("src/routes/_authenticated/dashboard.tsx");
check("student dashboard imports deriveInternshipStatus", /deriveInternshipStatus/.test(dashboard));
check(
  "student dashboard badge uses derivedStatus",
  /internshipStatusLabel\(derivedStatus\)/.test(dashboard),
);
check(
  "student dashboard no longer renders internship.status in the badge",
  !/<Badge[^>]*>\s*\{internship\.status\}/.test(dashboard),
);

// The admin dashboard must derive status for the progress-bearing tables.
const admin = read("src/routes/_authenticated/admin.tsx");
check("admin dashboard imports deriveInternshipStatus", /deriveInternshipStatus/.test(admin));
check("admin builds displayStatusByInternship", /displayStatusByInternship/.test(admin));
check(
  "admin recent-interns status uses displayStatus",
  /<StatusBadge\s+status=\{displayStatus\}/.test(admin),
);
check(
  "admin no longer renders intern.status in the recent-interns badge",
  !/<StatusBadge status=\{intern\.status\}/.test(admin),
);
check(
  "admin progress counts only required task numbers",
  /approvedRequiredCountByInternship/.test(admin),
);

console.log(`\nInternship status guard`);
console.log(`  passed: ${passes.length}`);
console.log(`  failed: ${failures.length}`);
if (failures.length) {
  for (const f of failures) console.error(`  FAIL ${f}`);
  process.exit(1);
}
console.log("  OK internship completion status is derived from real task approvals\n");
