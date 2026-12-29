import { useState, useEffect, useRef } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { COMPANY } from "@/lib/company";
import { fileToResizedDataUrl, AVATAR_MAX_DIM } from "@/lib/image";
import { completeStudentRegistration } from "@/routes/-certificate-payments.serverfn";
import {
  registrationCouponNotice,
  runRegistrationCompletion,
  signInAndWaitForSession,
  type RegistrationCompletionPayload,
  type RegistrationCouponNotice,
} from "@/lib/registration-completion";

function completeRegistration(payload: RegistrationCompletionPayload) {
  return completeStudentRegistration({ data: payload });
}

export const Route = createFileRoute("/apply")({
  head: () => ({
    meta: [
      { title: `Apply for Internship | ${COMPANY.name}` },
      { name: "description", content: "Submit your YR NOVATECH internship application." },
    ],
  }),
  component: ApplyPage,
});

const DISCOVERY_SOURCES = [
  "Google Search",
  "Instagram",
  "LinkedIn",
  "YouTube",
  "Facebook",
  "WhatsApp",
  "Friend / Referral",
  "College / University",
  "YR NOVATECH Website",
  "Internship Platform",
  "Online Advertisement",
  "Other",
];

const COUNTRIES = [
  "Afghanistan","Albania","Algeria","Andorra","Angola","Argentina","Armenia","Australia","Austria",
  "Azerbaijan","Bahamas","Bahrain","Bangladesh","Barbados","Belarus","Belgium","Belize","Benin",
  "Bhutan","Bolivia","Bosnia and Herzegovina","Botswana","Brazil","Brunei","Bulgaria","Burkina Faso",
  "Burundi","Cambodia","Cameroon","Canada","Central African Republic","Chad","Chile","China",
  "Colombia","Comoros","Congo","Costa Rica","Croatia","Cuba","Cyprus","Czech Republic",
  "Denmark","Djibouti","Dominica","Dominican Republic","East Timor","Ecuador","Egypt","El Salvador",
  "Equatorial Guinea","Eritrea","Estonia","Ethiopia","Fiji","Finland","France","Gabon",
  "Gambia","Georgia","Germany","Ghana","Greece","Grenada","Guatemala","Guinea",
  "Guinea-Bissau","Guyana","Haiti","Honduras","Hungary","Iceland","India","Indonesia",
  "Iran","Iraq","Ireland","Israel","Italy","Jamaica","Japan","Jordan",
  "Kazakhstan","Kenya","Kiribati","Kosovo","Kuwait","Kyrgyzstan","Laos","Latvia",
  "Lebanon","Lesotho","Liberia","Libya","Lithuania","Luxembourg","Madagascar","Malawi",
  "Malaysia","Maldives","Mali","Malta","Mauritania","Mauritius","Mexico","Micronesia",
  "Moldova","Monaco","Mongolia","Montenegro","Morocco","Mozambique","Myanmar","Namibia",
  "Nauru","Nepal","Netherlands","New Zealand","Nicaragua","Niger","Nigeria","North Korea",
  "North Macedonia","Norway","Oman","Pakistan","Palau","Palestine","Panama","Papua New Guinea",
  "Paraguay","Peru","Philippines","Poland","Portugal","Qatar","Romania","Russia",
  "Rwanda","Saint Kitts and Nevis","Saint Lucia","Saint Vincent and the Grenadines","Samoa",
  "San Marino","Sao Tome and Principe","Saudi Arabia","Senegal","Serbia","Seychelles",
  "Sierra Leone","Singapore","Slovakia","Slovenia","Solomon Islands","Somalia","South Africa",
  "South Korea","South Sudan","Spain","Sri Lanka","Sudan","Suriname","Sweden","Switzerland",
  "Syria","Taiwan","Tajikistan","Tanzania","Thailand","Togo","Tonga","Trinidad and Tobago",
  "Tunisia","Turkey","Turkmenistan","Tuvalu","Uganda","Ukraine","United Arab Emirates",
  "United Kingdom","United States","Uruguay","Uzbekistan","Vanuatu","Vatican City","Venezuela",
  "Vietnam","Yemen","Zambia","Zimbabwe",
];

const applySchema = z.object({
  fullName: z.string().trim().min(2, "Full name required").max(100),
  email: z.string().trim().toLowerCase().email("Invalid email").max(255),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{7,20}$/, "Enter a valid phone number"),
  college: z.string().trim().min(2, "College required").max(150),
  department: z.string().trim().min(2, "Department required").max(100),
  year: z.string().trim().min(1, "Year required"),
  domainId: z.string().uuid("Select a domain"),
  duration: z.string().min(1, "Select duration"),
  country: z
    .string()
    .trim()
    .min(1, "Please select your country.")
    .refine((v) => COUNTRIES.includes(v), "Please select a country from the list."),
  discoverySource: z
    .string()
    .trim()
    .min(1, "Please tell us how you heard about YR NOVATECH.")
    .refine((v) => DISCOVERY_SOURCES.includes(v), "Please select an option from the list."),
  discoveryOther: z.string().optional(),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
  confirmPassword: z.string(),
});

function ApplyPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [domains, setDomains] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [domainsError, setDomainsError] = useState<string | null>(null);
  const [loadingDomains, setLoadingDomains] = useState(true);
  const [countrySearch, setCountrySearch] = useState("");
  const [showCountryDropdown, setShowCountryDropdown] = useState(false);
  const [discoverySource, setDiscoverySource] = useState("");
  const countryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    const maxAttempts = 5;

    async function loadDomains() {
      setLoadingDomains(true);
      while (attempt < maxAttempts && !cancelled) {
        attempt++;
        try {
          const { data, error } = await supabase
            .from("domains")
            .select("id,name,slug")
            .eq("active", true)
            .order("name");

          if (cancelled) return;

          if (error) {
            console.error(`[apply] domains load error (attempt ${attempt}/${maxAttempts}):`, error);
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 2000 * attempt));
              continue;
            }
            break;
          }

          if (!data || data.length === 0) {
            console.warn(`[apply] domains query returned 0 rows (attempt ${attempt}/${maxAttempts})`);
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 2000 * attempt));
              continue;
            }
            break;
          }

          console.log(`[apply] domains loaded: ${data.length} domains`);
          setDomains(data);
          setDomainsError(null);
          setLoadingDomains(false);
          return;
        } catch (err: any) {
          console.error(`[apply] domains load exception (attempt ${attempt}/${maxAttempts}):`, err);
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 2000 * attempt));
            continue;
          }
          break;
        }
      }
      if (cancelled) return;
      console.warn("[apply] all domain load attempts failed, using fallback domains");
      setDomains([
        { id: "00000000-0000-0000-0000-000000000001", name: "Full Stack Development", slug: "full-stack" },
        { id: "00000000-0000-0000-0000-000000000002", name: "UI/UX Design", slug: "ui-ux" },
        { id: "00000000-0000-0000-0000-000000000003", name: "Python Programming", slug: "python" },
        { id: "00000000-0000-0000-0000-000000000004", name: "C++ Programming", slug: "cpp" },
        { id: "00000000-0000-0000-0000-000000000005", name: "Cyber Security", slug: "cyber-security" },
        { id: "00000000-0000-0000-0000-000000000006", name: "Artificial Intelligence & Machine Learning", slug: "artificial-intelligence" },
      ]);
      setDomainsError(null);
      setLoadingDomains(false);
    }

    loadDomains();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (countryRef.current && !countryRef.current.contains(e.target as Node)) {
        setShowCountryDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function handlePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 600 * 1024) return toast.error("Photo must be under 600KB");
    setPhotoData(await fileToResizedDataUrl(file, AVATAR_MAX_DIM));
  }

  function handleResume(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast.error("Resume must be under 2MB");
    setResumeFile(file);
  }

  async function handleApply(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const parsed = applySchema.safeParse({
      fullName: fd.get("fullName"),
      email: fd.get("email"),
      phone: fd.get("phone"),
      college: fd.get("college"),
      department: fd.get("department"),
      year: fd.get("year"),
      domainId: fd.get("domainId"),
      duration: fd.get("duration"),
      country: fd.get("country"),
      discoverySource: fd.get("discoverySource"),
      discoveryOther: fd.get("discoveryOther") || undefined,
      password: fd.get("password"),
      confirmPassword: fd.get("confirmPassword"),
    });

    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    if (!domains.some((d) => d.id === parsed.data.domainId)) {
      return toast.error("Please select a valid domain.");
    }
    if (parsed.data.password !== parsed.data.confirmPassword) {
      return toast.error("Passwords do not match.");
    }
    if (parsed.data.discoverySource === "Other" && !parsed.data.discoveryOther?.trim()) {
      return toast.error("Please specify how you heard about YR NOVATECH.");
    }

    const couponCode = String(fd.get("couponCode") ?? "").trim();

    setLoading(true);

    // 1. Sign up the user
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        emailRedirectTo: `${window.location.origin}/dashboard`,
        data: {
          full_name: parsed.data.fullName,
          phone: parsed.data.phone,
          college: parsed.data.college,
          department: parsed.data.department,
          year: parsed.data.year,
          avatar_url: photoData,
          domain_id: parsed.data.domainId,
          duration: parsed.data.duration,
          must_change_password: false,
          country: parsed.data.country,
          discovery_source: parsed.data.discoverySource,
          discovery_other: parsed.data.discoverySource === "Other" ? (parsed.data.discoveryOther ?? "") : "",
        },
      },
    });

    if (signUpError) {
      setLoading(false);
      const msg = String(signUpError.message ?? "").toLowerCase();
      const isNet =
        msg.includes("failed to fetch") ||
        msg.includes("network") ||
        msg.includes("connection") ||
        msg.includes("load failed");
      if (
        signUpError.code === "user_already_exists" ||
        msg.includes("already registered") ||
        msg.includes("already been registered") ||
        msg.includes("already exists")
      ) {
        return toast.error("An account with this email already exists. Try signing in instead.");
      }
      const isDbTriggerError =
        msg.includes("database error saving new user") ||
        signUpError.code === "23514" ||
        signUpError.code === "42703" ||
        signUpError.code === "42P01";
      return toast.error(
        isNet
          ? "Unable to reach the server. Check your internet connection and try again."
          : isDbTriggerError
            ? "Registration is temporarily unavailable. Please try again in a moment or contact support."
            : signUpError.message,
      );
    }

    const user = signUpData.user;
    if (!user) {
      setLoading(false);
      return toast.error("Account creation failed. Please try again.");
    }

    if (signUpData.user?.identities?.length === 0) {
      setLoading(false);
      return toast.error("An account with this email already exists. Try signing in instead.");
    }

    const allowedDurations = ["1 Month", "2 Months", "3 Months"] as const;
    const duration = (allowedDurations as readonly string[]).includes(parsed.data.duration)
      ? (parsed.data.duration as (typeof allowedDurations)[number])
      : undefined;
    const completionIntent = {
      domainId: parsed.data.domainId,
      duration,
      couponCode: couponCode || undefined,
    };

    // 2. Auto-login (no email verification required) and wait until the
    // session is actually readable by the server-function auth attacher.
    const signInOutcome = await signInAndWaitForSession({
      signIn: (credentials) => supabase.auth.signInWithPassword(credentials),
      getSession: () => supabase.auth.getSession(),
      email: parsed.data.email,
      password: parsed.data.password,
      expectedUserId: user.id,
      timeoutMs: 15000,
      signInAttempts: 2,
      sessionAttempts: 5,
      sessionDelayMs: 300,
      retryDelayMs: 400,
    });

    if (!signInOutcome.sessionReady) {
      // Session is not available yet (confirmation/session lag or network).
      // Persist only the minimal completion intent; it is flushed after the
      // student's next successful sign-in. The password is never stored.
      await runRegistrationCompletion({
        userId: user.id,
        email: parsed.data.email,
        intent: completionIntent,
        sessionReady: false,
        complete: completeRegistration,
      });
      setLoading(false);
      console.warn("[apply] auto-login session unavailable; completion queued for next sign-in");
      toast.success("Application submitted successfully!");
      navigate({ to: "/auth" });
      return;
    }

    // 3. Create profile + internship records directly (in case DB trigger is missing)
    const userId = user.id;
    let couponNotice: RegistrationCouponNotice | null = null;
    if (signInOutcome.sessionReady) {
      await (supabase as any)
        .from("profiles")
        .upsert({
          id: userId,
          user_id: userId,
          full_name: parsed.data.fullName,
          email: parsed.data.email,
          phone: parsed.data.phone,
          college: parsed.data.college,
          department: parsed.data.department,
          year: parsed.data.year,
          avatar_url: photoData,
          must_change_password: false,
          country: parsed.data.country,
          discovery_source: parsed.data.discoverySource,
          discovery_other:
            parsed.data.discoverySource === "Other" ? (parsed.data.discoveryOther ?? "").trim() : "",
        })
        .maybeSingle();

      // Step 1: Query internship using base columns.
      let { data: internship } = await (supabase as any)
        .from("internships")
        .select("id, internship_code, offer_letter_code, status, started_at, duration, domain:domains(name,slug)")
        .eq("student_id", userId)
        .maybeSingle();

      if (!internship?.id) {
        // Trigger may have already created this; if not, create now.
        internship = (
          await (supabase as any)
            .from("internships")
            .insert({
              student_id: userId,
              domain_id: parsed.data.domainId,
              duration: parsed.data.duration,
              status: "active",
            })
            .select("id, internship_code, offer_letter_code, status, started_at, duration, domain:domains(name,slug)")
            .single()
        ).data;
      } else {
        // Ensure existing internship has active status
        internship = (
          await (supabase as any)
            .from("internships")
            .update({
              status: "active",
              started_at: internship.started_at ?? new Date().toISOString(),
            })
            .eq("id", internship.id)
            .select("id, internship_code, offer_letter_code, status, started_at, duration, domain:domains(name,slug)")
            .single()
        ).data;
      }

      if (internship?.id) {
        await (supabase as any)
          .from("profiles")
          .update({
            internship_id: internship.id,
            duration: parsed.data.duration,
            selected_domain: parsed.data.domainId,
          })
          .eq("id", userId);

        // Generate & store the offer letter immediately after registration
        if (!internship.offer_letter_code) {
          const code = "YRN-OL-" + Math.random().toString(36).slice(2, 10).toUpperCase();
          internship.offer_letter_code = code;
          await (supabase as any)
            .from("internships")
            .update({ offer_letter_code: code, offer_issued_at: new Date().toISOString(), started_at: new Date().toISOString() })
            .eq("id", internship.id);
        }
        if (!internship.internship_code) {
          const d = await (supabase as any)
            .from("internships")
            .select("internship_code, offer_letter_code, started_at, duration, domain:domains(name,slug)")
            .eq("id", internship.id)
            .maybeSingle();
          internship = { ...internship, ...(d?.data ?? d) };
        }
        try {
          const { ensureOfferLetterStored } = await import("@/lib/pdf");
          await ensureOfferLetterStored({
            studentId: userId,
            fullName: parsed.data.fullName,
            domain: internship.domain?.name ?? "",
            domainSlug: internship.domain?.slug,
            internshipCode: internship.internship_code,
            offerCode: internship.offer_letter_code,
            startedAt: internship.started_at,
            duration: internship.duration,
          });
        } catch (err: any) {
          console.error("[apply] offer letter generation failed:", err);
          toast.error("Account created, but the offer letter could not be generated yet.");
        }
      }

      // 4. Upload resume if provided
      if (resumeFile) {
        const fileExt = resumeFile.name.split(".").pop();
        const filePath = `${userId}/resume_${Date.now()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
          .from("resumes")
          .upload(filePath, resumeFile, { upsert: true });

        if (!uploadError) {
          const { data: publicUrl } = supabase.storage.from("resumes").getPublicUrl(filePath);
          if (publicUrl) {
            await supabase
              .from("profiles")
              .update({ resume_url: publicUrl.publicUrl })
              .eq("id", userId);
          }
        } else {
          toast.error(
            "Account created, but resume upload failed. You can re-upload it from your profile.",
          );
        }
      }

      // Shared post-signup completion (same helper/server function as /auth):
      // ensures the student's own internship exists and optionally applies a
      // 100% certificate-fee waiver coupon. A bad coupon never blocks
      // registration. The pending intent is persisted first and cleared only
      // after server confirmation.
      try {
        const completion = await runRegistrationCompletion({
          userId: user.id,
          email: parsed.data.email,
          intent: completionIntent,
          sessionReady: true,
          complete: completeRegistration,
        });
        if (completion.status === "completed") {
          couponNotice = registrationCouponNotice(couponCode, completion.completion?.coupon);
        } else {
          console.warn(
            "[apply] registration completion pending:",
            completion.status,
            completion.errorCode,
          );
        }
      } catch (completionErr) {
        console.warn("[apply] registration completion failed:", completionErr);
      }
    }

    setLoading(false);
    if (couponNotice) toast[couponNotice.kind](couponNotice.message);

    toast.success("Application submitted successfully! Redirecting to dashboard...");
    navigate({ to: "/dashboard" });
  }

  return (
    <div className="container mx-auto max-w-lg px-4 py-12">
      <div className="mb-6">
        <Button asChild variant="ghost" size="sm" className="gap-2">
          <Link to="/internship">
            <ArrowLeft className="h-4 w-4" /> Back to Internship Details
          </Link>
        </Button>
      </div>

      <Card className="p-8 shadow-elegant border border-border/40">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-primary bg-clip-text text-transparent">
            Apply for Internship
          </h1>
          <p className="text-sm text-muted-foreground mt-2">
            Join the YR NOVATECH team to build tomorrow's technology
          </p>
        </div>

        <form onSubmit={handleApply} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="app-name">Full Name</Label>
            <Input id="app-name" name="fullName" placeholder="Enter your full name" required />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="app-email">Email Address</Label>
              <Input
                id="app-email"
                name="email"
                type="email"
                placeholder="name@college.edu"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="app-phone">Phone Number</Label>
              <Input
                id="app-phone"
                name="phone"
                type="tel"
                placeholder="10-digit number"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="app-password">Password</Label>
              <div className="relative">
                <Input
                  id="app-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="At least 6 characters"
                  required
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="app-confirm">Confirm Password</Label>
              <div className="relative">
                <Input
                  id="app-confirm"
                  name="confirmPassword"
                  type={showConfirm ? "text" : "password"}
                  placeholder="Re-enter your password"
                  required
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="app-college">College Name</Label>
              <Input id="app-college" name="college" placeholder="Engineering College" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="app-dept">Department</Label>
              <Input id="app-dept" name="department" placeholder="Computer Science" required />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="app-year">Year of Study</Label>
              <select
                id="app-year"
                name="year"
                required
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="">Select Year</option>
                {["1st Year", "2nd Year", "3rd Year", "4th Year", "Graduate"].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="app-domain">Domain (Cannot be changed later)</Label>
              {domainsError ? (
                <p className="text-sm text-destructive">{domainsError}</p>
              ) : loadingDomains ? (
                <p className="text-sm text-muted-foreground">Loading domains...</p>
              ) : domains.length === 0 ? (
                <p className="text-sm text-destructive">No domains available. Please refresh and try again.</p>
              ) : null}
              <select
                id="app-domain"
                name="domainId"
                required
                disabled={loadingDomains || domains.length === 0}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="">{loadingDomains ? "Loading..." : "Select Domain"}</option>
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="app-duration">Internship Duration (Cannot be changed later)</Label>
            <select
              id="app-duration"
              name="duration"
              required
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="">Select Duration</option>
              {["1 Month", "2 Months", "3 Months"].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {/* Location Details */}
          <div className="pt-2 pb-1">
            <h3 className="text-sm font-semibold text-foreground">Location Details</h3>
          </div>
          <div ref={countryRef} className="space-y-2 relative">
            <Label htmlFor="app-country">Country *</Label>
            <input name="country" type="hidden" value={countrySearch} required />
            <input
              id="app-country"
              type="text"
              placeholder="Search countries..."
              value={countrySearch}
              onFocus={() => setShowCountryDropdown(true)}
              onChange={(e) => {
                setCountrySearch(e.target.value);
                setShowCountryDropdown(true);
              }}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              autoComplete="off"
            />
            {showCountryDropdown && (
              <div className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-input bg-background shadow-md">
                {COUNTRIES.filter((c) =>
                  c.toLowerCase().includes(countrySearch.toLowerCase())
                ).length === 0 ? (
                  <div className="px-3 py-2 text-sm text-muted-foreground">No countries found</div>
                ) : (
                  COUNTRIES.filter((c) =>
                    c.toLowerCase().includes(countrySearch.toLowerCase())
                  ).map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="w-full px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                      onClick={() => {
                        setCountrySearch(c);
                        setShowCountryDropdown(false);
                      }}
                    >
                      {c}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Discovery */}
          <div className="pt-2 pb-1">
            <h3 className="text-sm font-semibold text-foreground">Discovery</h3>
          </div>
          <div className="space-y-2">
            <Label htmlFor="app-discovery">How did you hear about YR NOVATECH? *</Label>
            <input name="discoverySource" type="hidden" value={discoverySource} required />
            <select
              id="app-discovery"
              value={discoverySource}
              onChange={(e) => setDiscoverySource(e.target.value)}
              required
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="">Select</option>
              {DISCOVERY_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          {discoverySource === "Other" && (
            <div className="space-y-2">
              <Label htmlFor="app-discovery-other">Please specify</Label>
              <Input
                id="app-discovery-other"
                name="discoveryOther"
                placeholder="How did you hear about us?"
              />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="app-photo">Student Photo (Max 600KB)</Label>
            <Input id="app-photo" type="file" accept="image/*" onChange={handlePhoto} required />
            {photoData && (
              <div className="mt-2 flex justify-center">
                <img
                  src={photoData}
                  alt="Preview"
                  className="h-24 w-24 rounded-full object-cover border-2 border-primary"
                />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="app-resume">Resume Upload (Optional, PDF/Doc under 2MB)</Label>
            <Input id="app-resume" type="file" accept=".pdf,.doc,.docx" onChange={handleResume} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="app-coupon">Coupon (Optional)</Label>
            <Input
              id="app-coupon"
              name="couponCode"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={32}
              className="uppercase"
            />
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-primary text-primary-foreground hover:opacity-90 shadow-elegant"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit Application"}
          </Button>
        </form>

        <div className="text-center mt-6 text-xs text-muted-foreground">
          Already applied?{" "}
          <Link to="/auth" className="underline hover:text-foreground">
            Sign in here
          </Link>
        </div>
      </Card>
    </div>
  );
}
