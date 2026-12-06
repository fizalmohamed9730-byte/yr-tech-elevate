/* eslint-disable @typescript-eslint/no-explicit-any -- server-side Supabase admin lookups use dynamic table access; keep narrow and explicit. */
export type DbClient = {
  from: (table: string) => any;
};

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isAdminRoleRows(rows: Array<{ role?: string | null }> | null | undefined): boolean {
  return (rows ?? []).some((row) => row.role === "admin");
}

export async function assertAdminUser(db: DbClient, userId: string): Promise<void> {
  const { data, error } = await db.from("user_roles").select("role").eq("user_id", userId);
  if (error) {
    throw new Error("Forbidden: Unable to verify admin access");
  }
  if (!isAdminRoleRows((data ?? []) as Array<{ role?: string | null }>)) {
    throw new Error("Forbidden: Admin access required");
  }
}

async function loadTrustedInternshipBase(db: DbClient, internshipId: string) {
  const { data: intern, error: internErr } = await (db as any)
    .from("internships")
    .select(
      "id, student_id, internship_code, offer_letter_code, certificate_code, certificate_issued_at, started_at, duration, domain_id",
    )
    .eq("id", internshipId)
    .maybeSingle();
  if (internErr || !intern) {
    throw new Error("Invalid request: Internship not found");
  }

  const [{ data: profile, error: profileErr }, { data: domain, error: domainErr }] =
    await Promise.all([
      (db as any)
        .from("profiles")
        .select("id, full_name, email")
        .eq("id", intern.student_id)
        .maybeSingle(),
      intern.domain_id
        ? (db as any).from("domains").select("id, name").eq("id", intern.domain_id).maybeSingle()
        : Promise.resolve({ data: null, error: null as any }),
    ]);

  if (profileErr || !profile) {
    throw new Error("Invalid request: Internship recipient not found");
  }
  if (domainErr) {
    throw new Error("Invalid request: Internship domain could not be verified");
  }

  const email = normalizeEmail((profile as any).email);
  const fullName =
    typeof (profile as any).full_name === "string" ? (profile as any).full_name.trim() : "";
  const internshipCode = typeof intern.internship_code === "string" ? intern.internship_code : "";
  if (!email || !fullName || !internshipCode) {
    throw new Error("Invalid request: Internship recipient details are incomplete");
  }

  return {
    internshipId: intern.id as string,
    email,
    fullName,
    domain: typeof (domain as any)?.name === "string" ? (domain as any).name : "",
    duration:
      typeof intern.duration === "string" && intern.duration.trim() ? intern.duration : "1 Month",
    internshipCode,
    offerCode: typeof intern.offer_letter_code === "string" ? intern.offer_letter_code : "",
    certificateCode: typeof intern.certificate_code === "string" ? intern.certificate_code : "",
    startedAt: typeof intern.started_at === "string" ? intern.started_at : null,
    issuedAt:
      typeof intern.certificate_issued_at === "string" ? intern.certificate_issued_at : null,
  };
}

export async function loadTrustedOfferRecipient(db: DbClient, internshipId: string) {
  const base = await loadTrustedInternshipBase(db, internshipId);
  if (!base.offerCode) {
    throw new Error("Invalid request: Internship recipient or offer details are incomplete");
  }
  return {
    internshipId: base.internshipId,
    email: base.email,
    fullName: base.fullName,
    domain: base.domain,
    duration: base.duration,
    internshipCode: base.internshipCode,
    offerCode: base.offerCode,
    startedAt: base.startedAt,
  };
}

export async function loadTrustedCertificateRecipient(db: DbClient, internshipId: string) {
  const base = await loadTrustedInternshipBase(db, internshipId);
  if (!base.certificateCode) {
    throw new Error("Invalid request: Internship recipient or certificate details are incomplete");
  }
  return {
    internshipId: base.internshipId,
    email: base.email,
    fullName: base.fullName,
    domain: base.domain,
    duration: base.duration,
    internshipCode: base.internshipCode,
    certificateCode: base.certificateCode,
    issuedAt: base.issuedAt,
  };
}
