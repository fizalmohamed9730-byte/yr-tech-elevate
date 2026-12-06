import {
  assertAdminUser,
  isAdminRoleRows,
  loadTrustedOfferRecipient,
  loadTrustedCertificateRecipient,
} from "../src/lib/email-admin-auth.ts";

let failed = 0;
let passed = 0;
function ok(name, cond) {
  if (cond) {
    passed++;
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name);
  }
}
async function throws(name, fn, pattern) {
  try {
    await fn();
    failed++;
    console.log("FAIL", name, "(did not throw)");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const good = pattern ? pattern.test(msg) : true;
    if (good) {
      passed++;
      console.log("PASS", name);
    } else {
      failed++;
      console.log("FAIL", name, "(wrong error: " + msg + ")");
    }
  }
}

function fakeDb({
  roleRows,
  roleError,
  internship,
  profile,
  domain,
  internshipError,
  profileError,
  domainError,
}) {
  return {
    from(table) {
      if (table === "user_roles") {
        return {
          select() {
            return {
              eq() {
                return Promise.resolve({
                  data: roleError ? null : roleRows,
                  error: roleError ?? null,
                });
              },
            };
          },
        };
      }
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          if (table === "internships") {
            if (internshipError) return { data: null, error: internshipError };
            return { data: internship ?? null, error: null };
          }
          if (table === "profiles") {
            if (profileError) return { data: null, error: profileError };
            return { data: profile ?? null, error: null };
          }
          if (table === "domains") {
            if (domainError) return { data: null, error: domainError };
            return { data: domain ?? null, error: null };
          }
          return { data: null, error: { message: "unexpected table " + table } };
        },
      };
    },
  };
}

// Simulates the handler guard order: authorize -> load trusted recipient -> send/update.
async function guardedSend(
  { roleRows, roleError, internship, profile, domain },
  sendSpy,
  updateSpy,
) {
  const userClient = fakeDb({ roleRows, roleError });
  const adminDb = fakeDb({ internship, profile, domain });
  await assertAdminUser(userClient, "user-1"); // authz first
  const trusted = await loadTrustedOfferRecipient(adminDb, "i1"); // trusted DB read
  await sendSpy(trusted); // would be provider
  await updateSpy(trusted.internshipId); // would be tracking update
  return trusted;
}

async function run() {
  ok("isAdminRoleRows true for admin", isAdminRoleRows([{ role: "admin" }]) === true);
  ok("isAdminRoleRows false for student", isAdminRoleRows([{ role: "student" }]) === false);
  ok("isAdminRoleRows false for intern", isAdminRoleRows([{ role: "intern" }]) === false);
  ok(
    "isAdminRoleRows false for empty/null",
    isAdminRoleRows([]) === false && isAdminRoleRows(null) === false,
  );

  await throws(
    "unauthenticated/no admin role rejected",
    () => assertAdminUser(fakeDb({ roleRows: [] }), "u1"),
    /forbidden|admin/i,
  );
  await throws(
    "authenticated student rejected",
    () => assertAdminUser(fakeDb({ roleRows: [{ role: "student" }] }), "u2"),
    /forbidden|admin/i,
  );
  await throws(
    "authenticated intern rejected",
    () => assertAdminUser(fakeDb({ roleRows: [{ role: "intern" }] }), "u3"),
    /forbidden|admin/i,
  );
  await throws(
    "role lookup error rejected (fail closed)",
    () => assertAdminUser(fakeDb({ roleError: { message: "db down" } }), "u4"),
    /forbidden|unable/i,
  );

  let adminOk = false;
  try {
    await assertAdminUser(fakeDb({ roleRows: [{ role: "admin" }] }), "admin1");
    adminOk = true;
  } catch {}
  ok("authenticated admin allowed", adminOk === true);

  await throws(
    "invalid internship id rejected (offer)",
    () => loadTrustedOfferRecipient(fakeDb({ internship: null }), "missing-id"),
    /not found|invalid/i,
  );
  await throws(
    "invalid internship id rejected (certificate)",
    () => loadTrustedCertificateRecipient(fakeDb({ internship: null }), "missing-id"),
    /not found|invalid/i,
  );

  await throws(
    "missing recipient email rejected (offer)",
    () =>
      loadTrustedOfferRecipient(
        fakeDb({
          internship: {
            id: "i1",
            student_id: "s1",
            internship_code: "INT-1",
            offer_letter_code: "OFF-1",
            started_at: "2026-01-01",
            duration: "1 Month",
            domain_id: "d1",
          },
          profile: { id: "s1", full_name: "A", email: "" },
          domain: { id: "d1", name: "Web" },
        }),
        "i1",
      ),
    /incomplete|recipient/i,
  );

  await throws(
    "missing certificate code rejected (certificate)",
    () =>
      loadTrustedCertificateRecipient(
        fakeDb({
          internship: {
            id: "i1",
            student_id: "s1",
            internship_code: "INT-1",
            certificate_code: "",
            certificate_issued_at: "2026-01-01",
            duration: "1 Month",
            domain_id: "d1",
          },
          profile: { id: "s1", full_name: "A", email: "a@example.com" },
          domain: { id: "d1", name: "Web" },
        }),
        "i1",
      ),
    /incomplete|certificate/i,
  );

  const offer = await loadTrustedOfferRecipient(
    fakeDb({
      internship: {
        id: "i1",
        student_id: "s1",
        internship_code: "INT-1",
        offer_letter_code: "OFF-1",
        started_at: "2026-01-01",
        duration: "1 Month",
        domain_id: "d1",
      },
      profile: { id: "s1", full_name: "Alice", email: "REAL@EXAMPLE.COM" },
      domain: { id: "d1", name: "Web" },
    }),
    "i1",
  );
  ok(
    "offer recipient comes from trusted DB (normalized email)",
    offer.email === "real@example.com",
  );
  ok(
    "offer uses DB identity/code only",
    offer.fullName === "Alice" && offer.internshipCode === "INT-1" && offer.offerCode === "OFF-1",
  );
  ok(
    "offer payload has no client-controlled recipient fields",
    Object.keys(offer).sort().join(",") ===
      [
        "domain",
        "duration",
        "email",
        "fullName",
        "internshipCode",
        "internshipId",
        "offerCode",
        "startedAt",
      ]
        .sort()
        .join(","),
  );

  const cert = await loadTrustedCertificateRecipient(
    fakeDb({
      internship: {
        id: "i2",
        student_id: "s2",
        internship_code: "INT-2",
        certificate_code: "CERT-2",
        certificate_issued_at: "2026-02-01",
        duration: "3 Months",
        domain_id: "d2",
      },
      profile: { id: "s2", full_name: "Bob", email: "bob@example.com" },
      domain: { id: "d2", name: "AI" },
    }),
    "i2",
  );
  ok(
    "certificate recipient comes from trusted DB",
    cert.email === "bob@example.com" && cert.certificateCode === "CERT-2",
  );

  // Guard-order proof: unauthorized => no provider send, no tracking update.
  for (const roleRows of [[], [{ role: "student" }], [{ role: "intern" }]]) {
    let sent = 0;
    let updated = 0;
    let threw = false;
    try {
      await guardedSend(
        {
          roleRows,
          internship: {
            id: "i1",
            student_id: "s1",
            internship_code: "INT-1",
            offer_letter_code: "OFF-1",
            started_at: null,
            duration: "1 Month",
            domain_id: "d1",
          },
          profile: { id: "s1", full_name: "Alice", email: "a@b.com" },
          domain: { id: "d1", name: "Web" },
        },
        async () => {
          sent++;
        },
        async () => {
          updated++;
        },
      );
    } catch {
      threw = true;
    }
    ok(`unauthorized role ${JSON.stringify(roleRows)} blocks send`, threw && sent === 0);
    ok(
      `unauthorized role ${JSON.stringify(roleRows)} blocks tracking update`,
      threw && updated === 0,
    );
  }

  // Authorized admin path reaches send/update with trusted DB recipient only.
  {
    let sentPayload = null;
    let updatedId = null;
    await guardedSend(
      {
        roleRows: [{ role: "admin" }],
        internship: {
          id: "i1",
          student_id: "s1",
          internship_code: "INT-1",
          offer_letter_code: "OFF-1",
          started_at: null,
          duration: "1 Month",
          domain_id: "d1",
        },
        profile: { id: "s1", full_name: "Alice", email: "real@example.com" },
        domain: { id: "d1", name: "Web" },
      },
      async (p) => {
        sentPayload = p;
      },
      async (id) => {
        updatedId = id;
      },
    );
    ok(
      "admin path invokes send with trusted DB recipient",
      sentPayload?.email === "real@example.com" && sentPayload?.offerCode === "OFF-1",
    );
    ok("admin path updates tracking for trusted internship id", updatedId === "i1");
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
