import { useState, useEffect, useRef } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Eye, EyeOff, Mail, AlertTriangle } from "lucide-react";
import { COMPANY } from "@/lib/company";
import { fileToResizedDataUrl, AVATAR_MAX_DIM } from "@/lib/image";
import {
  classifyRecoveryError,
  mergeAuthParams,
  readAuthUrlParams,
  requestPasswordReset,
} from "@/lib/password-reset";
import { completeStudentRegistration } from "@/routes/-certificate-payments.serverfn";
import {
  flushPendingRegistrationCompletion,
  registrationCouponNotice,
  runRegistrationCompletion,
  signInAndWaitForSession,
  type RegistrationCompletionPayload,
  type RegistrationCouponNotice,
} from "@/lib/registration-completion";

const SIGN_IN_TIMEOUT = 15000;

function completeRegistration(payload: RegistrationCompletionPayload) {
  return completeStudentRegistration({ data: payload });
}

// Captured at module evaluation, before Supabase's detectSessionInUrl consumes
// a recovery fragment. Used only to decide where to route the browser.
const initialAuthParams = readAuthUrlParams();

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign In | YR NOVATECH" },
      { name: "description", content: "Sign in or create your YR NOVATECH internship account." },
    ],
  }),
  component: AuthPage,
});

const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(6).max(128),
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

const signUpSchema = z.object({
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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}

function isNetworkError(err: any): boolean {
  const msg = String(err?.message ?? err ?? "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request") ||
    msg.includes("load failed") ||
    msg.includes("connection") ||
    msg.includes("socket") ||
    msg.includes("temporarily unavailable") ||
    msg.includes("timed out") ||
    err?.code === "NETWORK_ERROR"
  );
}

function signInErrorMessage(error: any): string {
  if (isNetworkError(error)) {
    return "Unable to reach the server. Check your internet connection and try again.";
  }

  const code = String(error?.code ?? "").toLowerCase();
  const rawMessage = String(error?.message ?? "").toLowerCase();
  if (
    code === "email_not_confirmed" ||
    rawMessage.includes("email not confirmed") ||
    rawMessage.includes("not confirmed")
  ) {
    return "Your email address has not been confirmed yet. Check your inbox or resend the confirmation email.";
  }
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit") {
    return "Too many attempts. Please wait a minute and try again.";
  }
  if (["invalid_credentials", "invalid_grant", "user_not_found"].includes(code)) {
    return "Invalid email or password.";
  }
  if (Number(error?.status) >= 500 || Number(error?.status) === 429) {
    return "The sign-in service is temporarily unavailable. Please try again shortly.";
  }

  return "Sign-in could not be completed. Please try again.";
}

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [domains, setDomains] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);
  const [showSignUpConfirm, setShowSignUpConfirm] = useState(false);
  const [emailUnconfirmed, setEmailUnconfirmed] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [signUpSuccess, setSignUpSuccess] = useState(false);
  const [signUpEmail, setSignUpEmail] = useState("");
  const [domainsError, setDomainsError] = useState<string | null>(null);
  const [loadingDomains, setLoadingDomains] = useState(true);
  const [countrySearch, setCountrySearch] = useState("");
  const [showCountryDropdown, setShowCountryDropdown] = useState(false);
  const [discoverySource, setDiscoverySource] = useState("");
  const countryRef = useRef<HTMLDivElement>(null);
  const recoveryModeActive = useRef(false);
  const navigating = useRef(false);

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
            console.error(`[auth] domains load error (attempt ${attempt}/${maxAttempts}):`, error);
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 2000 * attempt));
              continue;
            }
            break;
          }

          if (!data || data.length === 0) {
            console.warn(`[auth] domains query returned 0 rows (attempt ${attempt}/${maxAttempts})`);
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 2000 * attempt));
              continue;
            }
            break;
          }

          console.log(`[auth] domains loaded: ${data.length} domains`);
          setDomains(data);
          setDomainsError(null);
          setLoadingDomains(false);
          return;
        } catch (err: any) {
          console.error(`[auth] domains load exception (attempt ${attempt}/${maxAttempts}):`, err);
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 2000 * attempt));
            continue;
          }
          break;
        }
      }
      if (cancelled) return;
      console.warn("[auth] all domain load attempts failed, using fallback domains");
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

  // Password-recovery links from older emails land on /auth. Hand them (and
  // any GoTrue error parameters) to the dedicated /reset-password route, which
  // owns all recovery-token handling. Tokens are never parsed or stored here.
  useEffect(() => {
    let cancelled = false;

    const params = mergeAuthParams(initialAuthParams, readAuthUrlParams());
    const incomingError = classifyRecoveryError(params);
    const looksLikeRecovery = params.get("type") === "recovery";

    const goToResetPassword = (search: {
      error?: string;
      error_code?: string;
      error_description?: string;
    }) => {
      if (cancelled) return;
      recoveryModeActive.current = true;
      navigate({ to: "/reset-password", search, replace: true });
    };

    if (incomingError) {
      const search: { error?: string; error_code?: string; error_description?: string } = {};
      const error = params.get("error");
      const errorCode = params.get("error_code");
      const errorDescription = params.get("error_description");
      if (error) search.error = error;
      if (errorCode) search.error_code = errorCode;
      if (errorDescription) search.error_description = errorDescription;
      goToResetPassword(search);
      return () => {
        cancelled = true;
      };
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") goToResetPassword({});
    });

    if (looksLikeRecovery) {
      // Let detectSessionInUrl finish before the URL is replaced, otherwise the
      // fragment token would be discarded before Supabase can verify it.
      recoveryModeActive.current = true;
      supabase.auth
        .getSession()
        .catch(() => null)
        .then(() => goToResetPassword({}));
    }

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user && !recoveryModeActive.current) {
        navigate({ to: "/dashboard" });
      }
    }).catch(() => {});
  }, []);

  async function handlePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 600 * 1024) return toast.error("Photo must be under 600KB");
    setPhotoData(await fileToResizedDataUrl(file, AVATAR_MAX_DIM));
  }

  async function handleRedirect() {
    if (navigating.current) return;
    navigating.current = true;
    console.log("[auth] navigating to /dashboard");
    try {
      await navigate({ to: "/dashboard" });
    } catch (err) {
      console.error("[auth] navigation failed:", err);
      navigating.current = false;
      setLoading(false);
    } finally {
      navigating.current = false;
    }
  }

  async function handleResendConfirmation() {
    const email = unconfirmedEmail;
    if (!email) return;
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth` },
      });
      if (error) {
        toast.error(error.message);
        console.error("[auth] resend error:", error);
      } else {
        toast.success("Confirmation email resent. Please check your inbox.");
      }
    } catch (err: any) {
      toast.error("Failed to resend confirmation.");
      console.error("[auth] resend exception:", err);
    }
    setResending(false);
  }

  // Always-available recovery path for students whose account is unconfirmed.
  // We intentionally show a generic message so the form cannot be used to
  // enumerate which email addresses exist.
  async function handleResendForEnteredEmail() {
    const raw = (document.getElementById("si-email") as HTMLInputElement)?.value;
    const email = raw?.trim().toLowerCase();
    if (!email) return toast.error("Enter your email address first.");
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth` },
      });
      if (error) {
        console.error("[auth] resend-by-email error:", error.code, error.message);
        if (String(error.code ?? "").includes("rate") || Number(error.status) === 429) {
          toast.error("Too many attempts. Please wait a minute and try again.");
        } else {
          toast.success("If this email needs confirmation, a new link has been sent.");
        }
      } else {
        toast.success("If this email needs confirmation, a new link has been sent.");
      }
    } catch (err: any) {
      console.error("[auth] resend-by-email exception:", err?.message);
      toast.error("Unable to reach the server. Check your connection and try again.");
    }
    setResending(false);
  }

  async function handleForgotPassword() {
    const rawEmail = (document.getElementById("si-email") as HTMLInputElement)?.value;
    const email = rawEmail?.trim().toLowerCase();
    if (!email) return toast.error("Enter your email first.");

    // Canonical redirect target + generic copy (no account enumeration).
    const result = await requestPasswordReset(email);
    if (result.ok) toast.success(result.message);
    else toast.error(result.message);
  }

  async function handleSignIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEmailUnconfirmed(false);
    setUnconfirmedEmail("");
    const fd = new FormData(e.currentTarget);
    const parsed = signInSchema.safeParse({ email: fd.get("email"), password: fd.get("password") });
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);

    setLoading(true);

    try {
      const outcome = await signInAndWaitForSession({
        signIn: (credentials) => supabase.auth.signInWithPassword(credentials),
        getSession: () => supabase.auth.getSession(),
        email: parsed.data.email,
        password: parsed.data.password,
        timeoutMs: SIGN_IN_TIMEOUT,
        signInAttempts: 1,
        sessionAttempts: 5,
        sessionDelayMs: 300,
      });

      const error = outcome.error as any;
      console.log("[auth] signInWithPassword result:", {
        code: error?.code,
        message: error?.message,
        hasUser: Boolean(outcome.userId),
        hasSession: outcome.sessionReady,
      });

      const unconfirmed =
        error?.code === "email_not_confirmed" ||
        /email.*not.*confirmed|not confirmed/i.test(String(error?.message ?? ""));
      if (unconfirmed) {
        setEmailUnconfirmed(true);
        setUnconfirmedEmail(parsed.data.email);
        setLoading(false);
        return toast.error("Email not confirmed. Check your inbox or resend the confirmation.");
      }

      if (error) {
        setLoading(false);
        navigating.current = false;
        console.error("[auth] signIn error:", { code: error.code, status: error.status });
        return toast.error(
          outcome.timedOut
            ? "Unable to connect to server. Check your internet connection."
            : signInErrorMessage(error),
        );
      }

      if (!outcome.userId) {
        setLoading(false);
        navigating.current = false;
        return toast.error("Login succeeded but no user data returned. Please try again.");
      }

      if (!outcome.sessionReady) {
        console.warn("[auth] session not confirmed after signInWithPassword, navigating anyway");
      } else {
        // Flush any registration completion queued when signup auto-login had
        // no usable session. The server remains the authority on entitlement.
        const flush = await flushPendingRegistrationCompletion({
          userId: outcome.userId,
          complete: completeRegistration,
          completionAttempts: 2,
          retryDelayMs: 250,
        });
        if (flush.couponNotice) toast[flush.couponNotice.kind](flush.couponNotice.message);
      }

      toast.success("Welcome back!");
      await handleRedirect();
    } catch (err: any) {
      setLoading(false);
      navigating.current = false;
      console.error("[auth] signIn exception:", { name: err?.name, code: err?.code });
      toast.error(err?.message === "timeout"
        ? "Unable to connect to server. Check your internet connection."
        : signInErrorMessage(err));
    }
  }

  async function handleSignUp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSignUpSuccess(false);
    setSignUpEmail("");

    const fd = new FormData(e.currentTarget);
    const raw = Object.fromEntries(fd);
    const parsed = signUpSchema.safeParse({
      ...raw,
      discoveryOther: raw.discoveryOther || undefined,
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

    setLoading(true);

    try {
      const { data: signUpData, error } = await withTimeout(
        supabase.auth.signUp({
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
        }),
        SIGN_IN_TIMEOUT,
      );

      if (error) {
        console.error("[auth] signUp error:", error);
        setLoading(false);
        const msg = String(error.message ?? "").toLowerCase();
        if (
          error.code === "user_already_exists" ||
          msg.includes("already registered") ||
          msg.includes("already been registered") ||
          msg.includes("already exists")
        ) {
          return toast.error("An account with this email already exists. Try signing in instead.");
        }
        if (
          msg.includes("database error saving new user") ||
          msg.includes("trigger") ||
          error.code === "23514" ||
          error.code === "42703" ||
          error.code === "42P01"
        ) {
          return toast.error("Registration is temporarily unavailable. Please try again in a moment or contact support.");
        }
        return toast.error(error.message);
      }

      const user = signUpData?.user;
      if (!user) {
        setLoading(false);
        return toast.error("Account creation failed. Please try again.");
      }

      if (signUpData?.user?.identities?.length === 0) {
        setLoading(false);
        return toast.error("An account with this email already exists. Try signing in instead.");
      }

      const allowedDurations = ["1 Month", "2 Months", "3 Months"] as const;
      const duration = (allowedDurations as readonly string[]).includes(parsed.data.duration)
        ? (parsed.data.duration as (typeof allowedDurations)[number])
        : undefined;
      const couponCode = String(raw.couponCode ?? "").trim();
      const completionIntent = {
        domainId: parsed.data.domainId,
        duration,
        couponCode: couponCode || undefined,
      };

      // Auto-login: establish a session immediately and wait until the
      // session is actually readable by the server-function auth attacher.
      const signInOutcome = await signInAndWaitForSession({
        signIn: (credentials) => supabase.auth.signInWithPassword(credentials),
        getSession: () => supabase.auth.getSession(),
        email: parsed.data.email,
        password: parsed.data.password,
        expectedUserId: user.id,
        timeoutMs: SIGN_IN_TIMEOUT,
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
        navigating.current = false;
        console.warn(
          "[auth] auto-login session unavailable; completion queued for next sign-in",
        );
        setSignUpSuccess(true);
        setSignUpEmail(parsed.data.email);
        return toast.error("Account created. Auto-login is pending - please sign in manually.");
      }

      // Fallback: ensure profile row exists with registration data
      // (in case the handle_new_user trigger is missing or didn't fire).
      // Only include columns confirmed to exist in production to avoid 400 errors.
      await (supabase as any)
        .from("profiles")
        .upsert(
          {
            id: user.id,
            user_id: user.id,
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
          },
          { onConflict: "id" },
        )
        .select()
        .maybeSingle()
        .then(({ error }: any) => {
          if (error) console.warn("[auth] profile fallback upsert error:", error.message);
        });

      // Shared post-signup completion: ensures the student's own internship
      // exists and optionally applies a 100% certificate-fee waiver coupon for
      // 2027 registrations. A bad coupon never blocks registration. The pending
      // intent is persisted first and cleared only after server confirmation.
      let couponNotice: RegistrationCouponNotice | null = null;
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
            "[auth] registration completion pending:",
            completion.status,
            completion.errorCode,
          );
        }
      } catch (completionErr) {
        console.warn("[auth] registration completion failed:", completionErr);
      }
      if (couponNotice) toast[couponNotice.kind](couponNotice.message);

      toast.success("Account created! Redirecting to your dashboard...");
      await handleRedirect();
    } catch (err: any) {
      setLoading(false);
      console.error("[auth] signUp exception:", err);
      toast.error("Unable to connect to server. Check your internet connection.");
    }
  }

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card className="p-8">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold">Welcome to {COMPANY.name}</h1>
          <p className="text-sm text-muted-foreground mt-1">Internship portal access</p>
        </div>

        {signUpSuccess ? (
          <div className="space-y-4 text-center">
            <div className="flex justify-center">
              <Mail className="h-12 w-12 text-primary" />
            </div>
            <h2 className="text-lg font-semibold">Account created</h2>
            <p className="text-sm text-muted-foreground">
              We could not sign you in automatically. Please sign in with the credentials you just
              created.
            </p>
            <div className="flex gap-2 justify-center pt-2">
              <Button
                onClick={() => {
                  setSignUpSuccess(false);
                }}
              >
                Go to Sign in
              </Button>
            </div>
          </div>
        ) : (
          <Tabs defaultValue="signin">
            <TabsList className="grid grid-cols-2 w-full mb-6">
              <TabsTrigger value="signin">Sign in</TabsTrigger>
              <TabsTrigger value="signup">Register</TabsTrigger>
            </TabsList>

            <TabsContent value="signin">
              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <Label htmlFor="si-email">Email</Label>
                  <Input id="si-email" name="email" type="email" required autoComplete="email" />
                </div>
                <div>
                  <Label htmlFor="si-pw">Password</Label>
                  <div className="relative">
                    <Input
                      id="si-pw"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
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

                {emailUnconfirmed && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-medium">Email not confirmed</p>
                        <p className="text-xs mt-0.5">
                          Check <strong>{unconfirmedEmail}</strong> inbox for the confirmation link.
                          If you don't see it, check spam or resend below.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full text-xs"
                      onClick={handleResendConfirmation}
                      disabled={resending}
                    >
                      {resending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Resend confirmation email
                    </Button>
                  </div>
                )}

                <div className="flex items-center justify-between text-sm">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" name="remember" defaultChecked className="rounded" />
                    Remember me
                  </label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-gradient-primary text-primary-foreground"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sign in"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs text-muted-foreground"
                  onClick={handleResendForEnteredEmail}
                  disabled={resending}
                >
                  {resending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Didn't get the confirmation email? Resend
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="signup">
              <form onSubmit={handleSignUp} className="space-y-4">
                <div>
                  <Label htmlFor="su-name">Full name</Label>
                  <Input id="su-name" name="fullName" required />
                </div>
                <div>
                  <Label htmlFor="su-email">Email</Label>
                  <Input id="su-email" name="email" type="email" required />
                </div>
                <div>
                  <Label htmlFor="su-phone">Phone number</Label>
                  <Input id="su-phone" name="phone" type="tel" required autoComplete="tel" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="su-college">College</Label>
                    <Input id="su-college" name="college" required />
                  </div>
                  <div>
                    <Label htmlFor="su-dept">Department</Label>
                    <Input id="su-dept" name="department" required />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="su-year">Year</Label>
                    <select
                      id="su-year"
                      name="year"
                      required
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">Select</option>
                      {["1st Year", "2nd Year", "3rd Year", "4th Year", "Graduate"].map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="su-domain">Domain (locked after registration)</Label>
                    {domainsError ? (
                      <p className="text-sm text-destructive mt-1">{domainsError}</p>
                    ) : loadingDomains ? (
                      <p className="text-sm text-muted-foreground mt-1">Loading domains...</p>
                    ) : domains.length === 0 ? (
                      <p className="text-sm text-destructive mt-1">No domains available. Please refresh and try again.</p>
                    ) : null}
                    <select
                      id="su-domain"
                      name="domainId"
                      required
                      disabled={loadingDomains || domains.length === 0}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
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
                <div>
                  <Label htmlFor="su-duration">
                    Internship Duration (locked after registration)
                  </Label>
                  <select
                    id="su-duration"
                    name="duration"
                    required
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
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
                <div ref={countryRef} className="relative">
                  <Label htmlFor="su-country">Country *</Label>
                  <input
                    id="su-country"
                    name="country"
                    type="hidden"
                    value={countrySearch}
                    required
                  />
                  <input
                    type="text"
                    placeholder="Search countries..."
                    value={countrySearch}
                    onFocus={() => setShowCountryDropdown(true)}
                    onChange={(e) => {
                      setCountrySearch(e.target.value);
                      setShowCountryDropdown(true);
                    }}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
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
                <div>
                  <Label htmlFor="su-discovery">How did you hear about YR NOVATECH? *</Label>
                  <input name="discoverySource" type="hidden" value={discoverySource} required />
                  <select
                    id="su-discovery"
                    value={discoverySource}
                    onChange={(e) => setDiscoverySource(e.target.value)}
                    required
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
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
                  <div>
                    <Label htmlFor="su-discovery-other">Please specify</Label>
                    <Input
                      id="su-discovery-other"
                      name="discoveryOther"
                      placeholder="How did you hear about us?"
                      className="mt-1"
                    />
                  </div>
                )}

                <div>
                  <Label htmlFor="su-password">Password</Label>
                  <div className="relative">
                    <Input
                      id="su-password"
                      name="password"
                      type={showSignUpPassword ? "text" : "password"}
                      required
                      className="pr-10"
                      placeholder="At least 6 characters"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignUpPassword(!showSignUpPassword)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showSignUpPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <Label htmlFor="su-confirm">Confirm password</Label>
                  <div className="relative">
                    <Input
                      id="su-confirm"
                      name="confirmPassword"
                      type={showSignUpConfirm ? "text" : "password"}
                      required
                      className="pr-10"
                      placeholder="Re-enter your password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignUpConfirm(!showSignUpConfirm)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showSignUpConfirm ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <Label htmlFor="su-coupon">Coupon (Optional)</Label>
                  <Input
                    id="su-coupon"
                    name="couponCode"
                    autoComplete="off"
                    autoCapitalize="characters"
                    maxLength={32}
                    className="uppercase"
                  />
                </div>
                <div>
                  <Label htmlFor="su-photo">Student photo (optional, max 600KB)</Label>
                  <Input id="su-photo" type="file" accept="image/*" onChange={handlePhoto} />
                  {photoData && (
                    <img
                      src={photoData}
                      alt="preview"
                      className="mt-2 h-20 w-20 rounded object-cover border"
                    />
                  )}
                </div>
                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-gradient-primary text-primary-foreground"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Register & enroll"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        )}

        <p className="text-xs text-muted-foreground text-center mt-6">
          By continuing you agree to our terms.{" "}
          <Link to="/" className="underline">
            Home
          </Link>
        </p>
      </Card>
    </div>
  );
}
