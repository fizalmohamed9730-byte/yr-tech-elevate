import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { join, resolve } from "node:path";

import {
  PRODUCTION_PROJECT_REF,
  prepareStagingWorkdir,
  validateStagingRef,
} from "../supabase/staging/prepare-staging-workdir.mjs";

import {
  CERTIFICATE_CODE_MAX_LENGTH,
  CERTIFICATE_VERIFICATION_PATH,
  CERTIFICATE_VERIFICATION_QUERY_PARAM,
  CERTIFICATE_VERIFICATION_RESULT,
  OFFICIAL_SITE_URL,
  buildCertificateVerificationUrl,
  invalidCertificateOutcome,
  normalizeCertificateCode,
  readCertificateCodeFromSearchParams,
  sanitizeCertificateVerificationOutcome,
  unavailableCertificateOutcome,
} from "../src/lib/certificate-verification.ts";
import {
  handleCertificateVerificationRequest,
  verifyCertificateCode,
} from "../src/lib/certificate-verification.server.ts";
import { isPublicSitePath } from "../src/lib/theme.ts";

const VALID_CODE = "YRNT-CERT-AB12CD34";
const HIGH_ENTROPY_CODE = "YRNT-CERT-0123456789ABCDEF0123456789ABCDEF";

function verifiedPayload(overrides = {}) {
  return {
    result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED,
    certificate: {
      certificateId: VALID_CODE,
      internName: "Asha Verma",
      internshipId: "YRN-2026-00001",
      domain: "Full Stack Development",
      duration: "2 Months",
      issuedAt: "2026-12-20T10:00:00+00:00",
      ...overrides,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Identifier validation + URL building                                       */
/* -------------------------------------------------------------------------- */

test("normalizeCertificateCode trims and upper-cases valid identifiers", () => {
  assert.equal(normalizeCertificateCode("  yrnt-cert-ab12cd34  "), VALID_CODE);
  assert.equal(normalizeCertificateCode("YRNT-CERT-00000001"), "YRNT-CERT-00000001");
});

test("normalizeCertificateCode accepts new 122-bit IDs and historical legacy IDs alike", () => {
  assert.equal(
    normalizeCertificateCode(`  ${HIGH_ENTROPY_CODE.toLowerCase()}  `),
    HIGH_ENTROPY_CODE,
  );
  for (const legacy of [
    "YRNT-CERT-AB12CD34",
    "YRN-CERT-AB12CD34",
    "YRN-CERT-00000001",
    "  yrn-cert-ab12cd34  ",
  ]) {
    assert.equal(normalizeCertificateCode(legacy), legacy.trim().toUpperCase());
  }
});

test("normalizeCertificateCode rejects malformed, empty, short and over-long input", () => {
  assert.equal(normalizeCertificateCode(""), null);
  assert.equal(normalizeCertificateCode("   "), null);
  assert.equal(normalizeCertificateCode(null), null);
  assert.equal(normalizeCertificateCode(undefined), null);
  assert.equal(normalizeCertificateCode(12345), null);
  assert.equal(normalizeCertificateCode("YRN"), null);
  assert.equal(normalizeCertificateCode("YRNT/CERT/1234"), null);
  assert.equal(normalizeCertificateCode("YRNT CERT 1234"), null);
  assert.equal(normalizeCertificateCode("YRNT-CERT-1234;DROP TABLE internships"), null);
  assert.equal(normalizeCertificateCode("A".repeat(CERTIFICATE_CODE_MAX_LENGTH + 1)), null);
  assert.equal(normalizeCertificateCode("A".repeat(CERTIFICATE_CODE_MAX_LENGTH)), "A".repeat(64));
});

test("QR verification URL uses the official /verify page and unique certificate code", () => {
  assert.equal(OFFICIAL_SITE_URL, "https://yrnovatech.in");
  assert.equal(CERTIFICATE_VERIFICATION_PATH, "/verify");
  assert.equal(CERTIFICATE_VERIFICATION_QUERY_PARAM, "certificate");
  assert.equal(
    buildCertificateVerificationUrl(VALID_CODE),
    "https://yrnovatech.in/verify?certificate=YRNT-CERT-AB12CD34",
  );
});

test("QR verification URL honors a configured base, normalizes slashes and falls back safely", () => {
  assert.equal(
    buildCertificateVerificationUrl(VALID_CODE, "https://staging.example.com/"),
    "https://staging.example.com/verify?certificate=YRNT-CERT-AB12CD34",
  );
  assert.equal(
    buildCertificateVerificationUrl("abc def&x=1"),
    "https://yrnovatech.in/verify?certificate=abc%20def%26x%3D1",
  );
  assert.equal(
    buildCertificateVerificationUrl(VALID_CODE, "javascript:alert(1)"),
    "https://yrnovatech.in/verify?certificate=YRNT-CERT-AB12CD34",
  );
  assert.equal(
    buildCertificateVerificationUrl(VALID_CODE, "not a url"),
    "https://yrnovatech.in/verify?certificate=YRNT-CERT-AB12CD34",
  );
});

test("readCertificateCodeFromSearchParams accepts certificate and legacy code aliases", () => {
  assert.equal(
    readCertificateCodeFromSearchParams(new URLSearchParams("?certificate=ABC123")),
    "ABC123",
  );
  assert.equal(readCertificateCodeFromSearchParams(new URLSearchParams("?code=ABC123")), "ABC123");
  assert.equal(
    readCertificateCodeFromSearchParams(new URLSearchParams("?certificate=FIRST&code=SECOND")),
    "FIRST",
  );
  assert.equal(readCertificateCodeFromSearchParams(new URLSearchParams("")), "");
});

/* -------------------------------------------------------------------------- */
/* Outcome sanitization + DB/server failure contract                           */
/* -------------------------------------------------------------------------- */

test("sanitizeCertificateVerificationOutcome keeps only approved public fields", () => {
  const sanitized = sanitizeCertificateVerificationOutcome({
    ...verifiedPayload(),
    certificate_status: "issued",
    certificate_revoke_reason: "internal note",
    certificate: {
      ...verifiedPayload().certificate,
      studentId: "internal-uuid",
      certificate_revoked_at: "2026-12-21T00:00:00Z",
      revoke_reason: "internal note",
    },
  });
  assert.deepEqual(sanitized, verifiedPayload());
  assert.deepEqual(
    Object.keys(
      sanitized.result === CERTIFICATE_VERIFICATION_RESULT.VERIFIED ? sanitized.certificate : {},
    ).sort(),
    ["certificateId", "domain", "duration", "internName", "internshipId", "issuedAt"],
  );
});

test("sanitizeCertificateVerificationOutcome strips extra data from invalid outcomes", () => {
  assert.deepEqual(
    sanitizeCertificateVerificationOutcome({
      result: CERTIFICATE_VERIFICATION_RESULT.INVALID,
      reason: "certificate was revoked",
      certificate_revoke_reason: "policy violation",
    }),
    { result: CERTIFICATE_VERIFICATION_RESULT.INVALID },
  );
});

test("sanitizeCertificateVerificationOutcome fails closed for unexpected payloads", () => {
  for (const value of [
    null,
    undefined,
    "Certificate Verified",
    [],
    { result: "Certificate Revoked" },
    { result: "Verified (legacy)" },
    { result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED },
    { result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED, certificate: {} },
    {
      result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED,
      certificate: { certificateId: "", internshipId: "YRN-1" },
    },
    {
      result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED,
      certificate: { certificateId: "X", internshipId: "" },
    },
  ]) {
    assert.deepEqual(sanitizeCertificateVerificationOutcome(value), {
      result: CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE,
    });
  }
});

test("sanitizeCertificateVerificationOutcome tolerates missing optional public fields", () => {
  assert.deepEqual(
    sanitizeCertificateVerificationOutcome({
      result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED,
      certificate: {
        certificateId: VALID_CODE,
        internshipId: "YRN-1",
        internName: " Name ",
        domain: null,
        duration: "1 Month",
        issuedAt: "not-a-date",
        email: "hidden@example.com",
      },
    }),
    {
      result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED,
      certificate: {
        certificateId: VALID_CODE,
        internName: "Name",
        internshipId: "YRN-1",
        domain: "",
        duration: "1 Month",
        issuedAt: null,
      },
    },
  );
});

test("verifyCertificateCode verifies a genuine certificate and sends normalized code to the DB", async () => {
  const calls = [];
  const outcome = await verifyCertificateCode(`  ${VALID_CODE.toLowerCase()}  `, async (code) => {
    calls.push(code);
    return { data: verifiedPayload(), error: null };
  });
  assert.deepEqual(calls, [VALID_CODE]);
  assert.deepEqual(outcome, verifiedPayload());
});

test("verifyCertificateCode maps unknown, revoked and superseded DB answers to Invalid Certificate", async () => {
  for (const label of ["unknown", "internal-revoked", "superseded-by-reissue"]) {
    const outcome = await verifyCertificateCode(VALID_CODE, async () => ({
      data: invalidCertificateOutcome(),
      error: null,
    }));
    assert.deepEqual(
      outcome,
      { result: CERTIFICATE_VERIFICATION_RESULT.INVALID },
      `${label} must be Invalid Certificate`,
    );
  }
});

test("verifyCertificateCode rejects tampered or malformed identifiers without querying the DB", async () => {
  let called = false;
  const outcome = await verifyCertificateCode("YRNT-CERT-AB12CD34-TAMPERED;DROP", async () => {
    called = true;
    return { data: invalidCertificateOutcome(), error: null };
  });
  assert.equal(called, false);
  assert.deepEqual(outcome, { result: CERTIFICATE_VERIFICATION_RESULT.INVALID });
});

test("verifyCertificateCode degrades to Verification Temporarily Unavailable on DB/service failure", async () => {
  const throwing = await verifyCertificateCode(VALID_CODE, async () => {
    throw new Error("connection refused");
  });
  assert.deepEqual(throwing, { result: CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE });

  const errored = await verifyCertificateCode(VALID_CODE, async () => ({
    data: null,
    error: { code: "08006", message: "connection failure" },
  }));
  assert.deepEqual(errored, { result: CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE });

  const malformed = await verifyCertificateCode(VALID_CODE, async () => ({
    data: { result: "Certificate Revoked", reason: "sensitive internal reason" },
    error: null,
  }));
  assert.deepEqual(malformed, { result: CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE });
});

/* -------------------------------------------------------------------------- */
/* Public API route behavior                                                  */
/* -------------------------------------------------------------------------- */

test("public verification API works without auth headers and returns verified public fields only", async () => {
  const request = new Request(
    `https://yrnovatech.in/api/verify-certificate?certificate=${VALID_CODE}`,
  );
  const response = await handleCertificateVerificationRequest(request, async (code) => {
    assert.equal(code, VALID_CODE);
    return verifiedPayload();
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  const body = await response.json();
  assert.deepEqual(body, verifiedPayload());
  assert.doesNotMatch(JSON.stringify(body), /revok|revocation|reason|secret|certificate_status/i);
});

test("public verification API serializes only Invalid Certificate for invalid outcomes", async () => {
  const calls = [];
  const response = await handleCertificateVerificationRequest(
    new Request("https://yrnovatech.in/api/verify-certificate?certificate=YRNT-CERT-UNKNOWN1"),
    async (code) => {
      calls.push(code);
      return {
        result: CERTIFICATE_VERIFICATION_RESULT.INVALID,
        reason: "certificate was revoked: internal-only",
        certificate_revoke_reason: "internal-only",
      };
    },
  );
  assert.deepEqual(calls, ["YRNT-CERT-UNKNOWN1"]);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '{"result":"Invalid Certificate"}');
});

test("public verification API returns 503 Verification Temporarily Unavailable on failures", async () => {
  const response = await handleCertificateVerificationRequest(
    new Request("https://yrnovatech.in/api/verify-certificate?certificate=YRNT-CERT-AB12CD34"),
    async () => {
      throw new Error("database unavailable");
    },
  );
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("retry-after"), "5");
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(await response.text(), '{"result":"Verification Temporarily Unavailable"}');
});

test("public verification API never leaks revocation metadata even from poisoned verifier results", async () => {
  const poisonedVerified = await handleCertificateVerificationRequest(
    new Request("https://yrnovatech.in/api/verify-certificate?certificate=YRNT-CERT-AB12CD34"),
    async () => {
      const payload = verifiedPayload({
        revoke_reason: "internal sensitive note",
        revoked_at: "2026-12-21T00:00:00Z",
        certificate_status: "revoked",
        secret: "do-not-expose",
      });
      return {
        ...payload,
        certificate_status: "revoked",
        revocation_reason: "internal sensitive note",
        certificate_audit_log: [{ reason: "do-not-expose" }],
      };
    },
  );
  const body = await poisonedVerified.text();
  assert.doesNotMatch(body, /revok|revocation|sensitive|secret|certificate_status|audit/i);
  assert.deepEqual(JSON.parse(body), verifiedPayload());

  const poisonedInvalid = await handleCertificateVerificationRequest(
    new Request("https://yrnovatech.in/api/verify-certificate?certificate=YRNT-CERT-AB12CD34"),
    async () => ({ result: "Certificate Revoked", revoke_reason: "internal" }),
  );
  const invalidBody = await poisonedInvalid.text();
  assert.equal(poisonedInvalid.status, 503);
  assert.doesNotMatch(invalidBody, /revok|reason|internal/i);
  assert.deepEqual(JSON.parse(invalidBody), {
    result: CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE,
  });
});

test("public verification API accepts an empty/missing identifier as Invalid Certificate", async () => {
  let called = false;
  const response = await handleCertificateVerificationRequest(
    new Request("https://yrnovatech.in/api/verify-certificate"),
    async (code) => {
      called = true;
      return code ? unavailableCertificateOutcome() : invalidCertificateOutcome();
    },
  );
  assert.equal(called, true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: "Invalid Certificate" });
});

/* -------------------------------------------------------------------------- */
/* Static safety and integration contracts                                    */
/* -------------------------------------------------------------------------- */

function readSource(relativePath) {
  return readFileSync(resolve(process.cwd(), relativePath), "utf8");
}

test("public verification files never contain forbidden lifecycle wording", () => {
  const publicFiles = [
    "src/routes/verify.tsx",
    "src/routes/internship.tsx",
    "src/components/certificate/CertificateVerification.tsx",
    "src/routes/-verify-internship.serverfn.ts",
    "src/routes/api/verify-certificate.ts",
    "src/lib/certificate-verification.ts",
    "src/lib/certificate-verification.server.ts",
    "src/lib/theme.ts",
  ];
  for (const file of publicFiles) {
    const source = readSource(file);
    assert.doesNotMatch(source, /Certificate Revoked/i, `${file} leaks revoked label`);
    assert.doesNotMatch(source, /Revoked Certificate/i, `${file} leaks revoked label`);
    assert.doesNotMatch(source, /has been revoked/i, `${file} leaks revoked label`);
    assert.doesNotMatch(source, /revoke_reason/i, `${file} references revoke reason`);
    assert.doesNotMatch(source, /certificate_audit_log/i, `${file} references audit log`);
  }
});

test("the new public /verify route is included in public chrome paths", () => {
  assert.equal(isPublicSitePath("/verify"), true);
  assert.equal(isPublicSitePath("/verify?certificate=YRNT-CERT-AB12CD34"), true);
  assert.equal(isPublicSitePath("/dashboard"), false);
});

test("DB verification migration exposes only the safe public RPC contract", () => {
  const sql = readSource("supabase/migrations/20261226090500_public_certificate_verification.sql");
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.verify_certificate\(p_certificate_code text\)/,
  );
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /SET search_path = public/);
  assert.match(sql, /i\.certificate_code = v_code/);
  assert.match(sql, /i\.certificate_status = 'issued'/);
  assert.match(sql, /i\.status IN \('active', 'completed'\)/);
  assert.match(sql, /'Certificate Verified'/);
  assert.match(sql, /'Invalid Certificate'/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.verify_certificate\(text\) FROM PUBLIC/);
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.verify_certificate\(text\) TO anon, authenticated, service_role/,
  );
  assert.doesNotMatch(sql, /certificate_revoke_reason/i);
  assert.doesNotMatch(sql, /certificate_revoked_at/i);
  assert.doesNotMatch(sql, /certificate_revoked_by/i);
  assert.doesNotMatch(sql, /certificate_audit_log/i);
  assert.doesNotMatch(sql, /^\s*(INSERT|UPDATE|DELETE)\b/im);
  assert.doesNotMatch(sql, /'certificate_status'/);
  assert.doesNotMatch(sql, /'certificate_released_by'/);
});

test("both certificate PDF generators embed the official verification URL in their QR payload", () => {
  for (const file of ["src/lib/pdf.ts", "src/lib/pdf.server.ts"]) {
    const source = readSource(file);
    assert.match(
      source,
      /buildCertificateVerificationUrl\(data\.certificateCode, getCanonicalSiteUrl\(\)\)/,
    );
    assert.match(source, /QRCode\.toDataURL\(/);
    assert.doesNotMatch(source, /Certificate: \$\{data\.certificateCode\} \| Intern:/);
  }
});

test("issuance migration generates 122-bit identifiers and preserves legacy IDs", () => {
  const sql = readSource(
    "supabase/migrations/20261226090400_certificate_issuance_gate_and_security_hardening.sql",
  );
  const fullUuidPattern =
    /'YRNT-CERT-' \|\| upper\(replace\(gen_random_uuid\(\)::text, '-', ''\)\)/g;
  assert.equal((sql.match(fullUuidPattern) ?? []).length, 2, "issue + reissue use full UUIDs");
  assert.doesNotMatch(
    sql,
    /substring\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)/i,
    "must never generate truncated 8-hex IDs",
  );
  assert.match(sql, /LOOP[\s\S]*EXCEPTION WHEN unique_violation THEN/);
  assert.match(
    sql,
    /CREATE TRIGGER protect_certificate_fields\s+BEFORE INSERT OR UPDATE ON public\.internships/,
  );
  assert.match(sql, /Duplicate non-null certificate_code values exist/);
  assert.match(sql, /internships_certificate_code_unique/);
});

test("rollback re-creates issuance with full-UUID identifiers too", () => {
  const rollback = readSource("supabase/rollback/20261226_certificate_payments_rollback.sql");
  const fullUuidPattern =
    /'YRNT-CERT-' \|\| upper\(replace\(gen_random_uuid\(\)::text, '-', ''\)\)/g;
  assert.equal((rollback.match(fullUuidPattern) ?? []).length, 2);
  assert.doesNotMatch(rollback, /substring\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)/i);
});

test("QR verification rollback drops only the safe RPC", () => {
  const rollback = readSource(
    "supabase/rollback/20261226090500_public_certificate_verification_rollback.sql",
  );
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.verify_certificate\(text\);/);
  assert.doesNotMatch(rollback, /DROP TABLE|DELETE FROM|UPDATE\s+public\./i);
});

/* -------------------------------------------------------------------------- */
/* Staging isolation + read-only rollout preflight                            */
/* -------------------------------------------------------------------------- */

const STAGING_FIXTURE_REF = "stgtest0000000000000";

test("staging helper rejects production, malformed refs and in-repo destinations", async () => {
  assert.equal(PRODUCTION_PROJECT_REF, "uhjowcyhbmvradwycpig");
  assert.throws(() => validateStagingRef(PRODUCTION_PROJECT_REF), /production/i);
  for (const bad of [
    "",
    "short",
    "ABCDEFGHIJKLMNOPQRST",
    "abcdefghijklmnopqrs!",
    " abcdefghijklmnopqrs ",
  ]) {
    assert.throws(() => validateStagingRef(bad), /20 lowercase|required|whitespace/i);
  }
  assert.equal(validateStagingRef(STAGING_FIXTURE_REF), STAGING_FIXTURE_REF);

  await assert.rejects(
    prepareStagingWorkdir({
      projectRef: STAGING_FIXTURE_REF,
      workdir: resolve("supabase", "must-not-create-staging-workspace"),
    }),
    /outside the repository/i,
  );
  const repoConfig = readFileSync(resolve("supabase/config.toml"), "utf8");
  assert.equal(/project_id\s*=\s*"([^"]+)"/.exec(repoConfig)?.[1], PRODUCTION_PROJECT_REF);
});

test("staging helper prepares an isolated workspace with only the six scoped migrations", async () => {
  const tempRoot = await mkdtemp(join(os.tmpdir(), "yr-staging-helper-test-"));
  const workdir = join(tempRoot, "staging-workspace");
  try {
    const result = await prepareStagingWorkdir({
      projectRef: STAGING_FIXTURE_REF,
      workdir,
    });
    assert.equal(result.projectRef, STAGING_FIXTURE_REF);
    assert.equal(result.migrations.length, 6);
    assert.deepEqual(
      result.migrations,
      readSource("supabase/staging/migration-order.txt")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    );
    const config = await readFile(join(workdir, "supabase", "config.toml"), "utf8");
    assert.match(config, /^# GENERATED STAGING WORKSPACE/);
    assert.match(config, new RegExp(`project_id = "${STAGING_FIXTURE_REF}"`));
    assert.doesNotMatch(config, new RegExp(PRODUCTION_PROJECT_REF));

    const copied = readdirSync(join(workdir, "supabase", "migrations")).sort();
    assert.deepEqual(copied, [...result.migrations].sort());

    // Re-running for the same ref refreshes the generated workspace safely.
    await prepareStagingWorkdir({ projectRef: STAGING_FIXTURE_REF, workdir });
    // A different project ref must never overwrite the workspace.
    await assert.rejects(
      prepareStagingWorkdir({ projectRef: "stgtest1111111111111", workdir }),
      /different/i,
    );

    // Refuses to hijack a config.toml it did not generate.
    const foreign = join(tempRoot, "foreign-workspace");
    await mkdir(join(foreign, "supabase"), { recursive: true });
    await writeFile(
      join(foreign, "supabase", "config.toml"),
      `project_id = "${STAGING_FIXTURE_REF}"\n`,
    );
    await assert.rejects(
      prepareStagingWorkdir({ projectRef: STAGING_FIXTURE_REF, workdir: foreign }),
      /Refusing to overwrite/i,
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }

  const repoConfig = readFileSync(resolve("supabase/config.toml"), "utf8");
  assert.equal(/project_id\s*=\s*"([^"]+)"/.exec(repoConfig)?.[1], PRODUCTION_PROJECT_REF);
});

test("staging env example is placeholder-only and sandbox-scoped", () => {
  const envExample = readSource("supabase/staging/env.example");
  const activeLines = envExample
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const active = activeLines.join("\n");
  assert.match(active, /^CASHFREE_ENV=sandbox$/m);
  assert.match(active, /^VITE_SITE_URL=https:\/\/<STAGING_PREVIEW_DOMAIN>$/m);
  assert.doesNotMatch(active, /^VITE_[A-Z0-9_]*SERVICE_ROLE/m);
  assert.doesNotMatch(active, new RegExp(PRODUCTION_PROJECT_REF));
  assert.doesNotMatch(envExample, /eyJ[a-zA-Z0-9_-]{10,}/);
  assert.doesNotMatch(active, /uhjowcyhbmvradwycpig\.supabase\.co/);
  for (const line of activeLines) {
    if (
      /^(VITE_SUPABASE_PUBLISHABLE_KEY|SUPABASE_PUBLISHABLE_KEY|SUPABASE_SERVICE_ROLE_KEY|CASHFREE_APP_ID|CASHFREE_SECRET_KEY)=/.test(
        line,
      )
    ) {
      assert.match(line, /^[A-Z0-9_]+=<[A-Z0-9_]+>$/, `non-placeholder env example line: ${line}`);
    }
    if (/^(VITE_SUPABASE_URL|SUPABASE_URL)=/.test(line)) {
      assert.match(line, /^[A-Z0-9_]+=https:\/\/<STAGING_PROJECT_REF>\.supabase\.co$/);
    }
  }
});

test("rollout preflight SQL is strictly read-only and covers all six migrations and gates", () => {
  const sql = readSource("supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql");
  const stripped = sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/\$(q)\$[\s\S]*?\$q\$/g, "''")
    .replace(/'(?:''|[^'])*'/g, "''");
  assert.doesNotMatch(
    stripped,
    /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|CALL|DO|COPY|VACUUM|ANALYZE|REFRESH|NOTIFY|LISTEN|SET|RESET|EXECUTE)\b/i,
  );
  const statements = stripped
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  assert.equal(statements.length, 10);
  assert.ok(statements.every((s) => /^WITH\b/i.test(s)));
  for (const version of [
    "20261226090000",
    "20261226090100",
    "20261226090200",
    "20261226090300",
    "20261226090400",
    "20261226090500",
  ]) {
    assert.match(sql, new RegExp(`'${version}'`));
  }
  assert.match(sql, /PRE_APPLY_GATE=/);
  assert.match(sql, /POST_APPLY_GATE=/);
  assert.match(sql, /public\.verify_certificate\(text\)/);
  assert.match(sql, /YRN-CERT-/);
  assert.match(sql, /YRNT-CERT-/);
});
