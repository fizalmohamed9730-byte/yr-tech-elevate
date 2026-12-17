import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AlertTriangle, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import {
  RESET_REQUEST_MESSAGE,
  classifyRecoveryError,
  mergeAuthParams,
  readAuthUrlParams,
  recoveryErrorMessage,
  requestPasswordReset,
  type RecoveryErrorKind,
} from "@/lib/password-reset";

const SESSION_CHECK_TIMEOUT_MS = 8000;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 72;

// Captured when this module is first evaluated, before Supabase's
// detectSessionInUrl consumes the recovery token from the URL fragment.
const initialAuthParams = readAuthUrlParams();

type ResetSearch = {
  error?: string;
  error_code?: string;
  error_description?: string;
};

type PageState =
  | { status: "checking" }
  | { status: "ready" }
  | { status: "error"; kind: RecoveryErrorKind };

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset Password | YR NOVATECH" },
      { name: "description", content: "Set a new password for your YR NOVATECH account." },
      // Recovery URLs must never be indexed or cached.
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): ResetSearch => ({
    error: typeof search.error === "string" ? search.error : undefined,
    error_code: typeof search.error_code === "string" ? search.error_code : undefined,
    error_description:
      typeof search.error_description === "string" ? search.error_description : undefined,
  }),
  component: ResetPasswordPage,
});

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("session-check-timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Removes recovery tokens (and error hints) from the address bar and history
 * entry once they have been consumed, so they are not left in the URL, in
 * shared screenshots, or in the browser history.
 */
function stripAuthParamsFromUrl(): void {
  if (typeof window === "undefined") return;
  if (!window.location.hash && !window.location.search) return;

  try {
    window.history.replaceState(window.history.state, "", window.location.pathname);
  } catch {
    /* non-fatal: the tokens are already consumed server-side */
  }
}

function updatePasswordErrorMessage(error: { message?: string; status?: number }): string {
  const message = String(error.message ?? "");

  if (/should be different/i.test(message)) {
    return "Choose a password that is different from your current one.";
  }
  if (/weak|strength|too guessable/i.test(message)) {
    return "That password is too weak. Choose a longer, less predictable password.";
  }
  if (/expired|invalid|jwt|token/i.test(message)) {
    return "Your recovery session has expired. Request a new reset link below.";
  }
  if (Number(error.status) === 429) {
    return "Too many attempts. Please wait a moment and try again.";
  }

  return message || "Could not update your password. Please try again.";
}

function ResetPasswordPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();

  const [state, setState] = useState<PageState>({ status: "checking" });
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resendEmail, setResendEmail] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const [resendSent, setResendSent] = useState(false);

  // Resolve the recovery session exactly once per incoming link.
  useEffect(() => {
    let cancelled = false;
    let settled = false;

    const finish = (next: PageState) => {
      if (cancelled || settled) return;
      settled = true;
      setState(next);
    };

    const params = mergeAuthParams(
      initialAuthParams,
      readAuthUrlParams(),
      new URLSearchParams(
        Object.entries(search).filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === "string" && entry[1].length > 0,
        ),
      ),
    );

    const incomingError = classifyRecoveryError(params);
    if (incomingError) {
      stripAuthParamsFromUrl();
      finish({ status: "error", kind: incomingError });
      return () => {
        cancelled = true;
      };
    }

    // Backstop for links whose fragment is parsed after this component mounts.
    // Supabase's detectSessionInUrl performs the actual token verification and
    // emits PASSWORD_RECOVERY only for a valid recovery session.
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "PASSWORD_RECOVERY" || !session) return;
      stripAuthParamsFromUrl();
      finish({ status: "ready" });
    });

    withTimeout(supabase.auth.getSession(), SESSION_CHECK_TIMEOUT_MS)
      .then(({ data }) => {
        if (cancelled) return;
        if (data.session) {
          // Covers both the first load and a refresh while recovering: the
          // recovery session is persisted by the Supabase client.
          stripAuthParamsFromUrl();
          finish({ status: "ready" });
        } else {
          stripAuthParamsFromUrl();
          finish({ status: "error", kind: "missing_session" });
        }
      })
      .catch(() => {
        finish({ status: "error", kind: "missing_session" });
      });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, [search.error, search.error_code, search.error_description]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    if (password.length < PASSWORD_MIN_LENGTH) {
      setFormError(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }
    if (password.length > PASSWORD_MAX_LENGTH) {
      setFormError(`Password must be at most ${PASSWORD_MAX_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      // Re-check the session immediately before writing: a recovery or normal
      // session is required for updateUser to be accepted.
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        setPassword("");
        setConfirmPassword("");
        setState({ status: "error", kind: "missing_session" });
        return;
      }

      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setFormError(updatePasswordErrorMessage(error));
        return;
      }

      // Best effort, mirrors the profile page: clear the "using default
      // password" flag for this user. Failure must not block the reset.
      try {
        const { error: profileError } = await supabase
          .from("profiles")
          .update({ must_change_password: false })
          .eq("id", sessionData.session.user.id);
        if (profileError) {
          console.warn("[reset-password] could not clear must_change_password:", profileError.code);
        }
      } catch {
        /* non-fatal */
      }

      setPassword("");
      setConfirmPassword("");
      toast.success("Password updated. Sign in with your new password.");

      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        console.warn("[reset-password] sign-out after reset failed:", signOutError.message);
      }

      navigate({ to: "/auth", replace: true });
    } catch {
      setFormError("Unable to update your password. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleResend(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = resendEmail.trim().toLowerCase();
    if (!email) {
      toast.error("Enter your email address first.");
      return;
    }

    setResendBusy(true);
    try {
      const result = await requestPasswordReset(email);
      if (result.ok) {
        setResendSent(true);
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
    } finally {
      setResendBusy(false);
    }
  }

  if (state.status === "checking") {
    return (
      <div className="container mx-auto max-w-md px-4 py-16">
        <Card className="p-8 text-center space-y-3">
          <Loader2 className="h-6 w-6 animate-spin mx-auto text-primary" />
          <p className="text-sm text-muted-foreground" role="status">
            Checking your reset link…
          </p>
        </Card>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="container mx-auto max-w-md px-4 py-16">
        <Card className="p-8 space-y-5">
          <div className="text-center space-y-2">
            <div className="flex justify-center">
              <AlertTriangle className="h-10 w-10 text-amber-500" />
            </div>
            <h1 className="text-2xl font-bold">This reset link can't be used</h1>
            <p className="text-sm text-muted-foreground">{recoveryErrorMessage(state.kind)}</p>
          </div>

          {resendSent ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              {RESET_REQUEST_MESSAGE}
            </div>
          ) : (
            <form onSubmit={handleResend} className="space-y-3">
              <div>
                <Label htmlFor="reset-email">Email address</Label>
                <Input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                disabled={resendBusy}
                className="w-full bg-gradient-primary text-primary-foreground"
              >
                {resendBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send a new reset link"}
              </Button>
            </form>
          )}

          <p className="text-center text-sm">
            <Link to="/auth" className="text-primary hover:underline">
              Back to sign in
            </Link>
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card className="p-8">
        <div className="text-center mb-6">
          <div className="flex justify-center mb-3">
            <KeyRound className="h-10 w-10 text-primary" />
          </div>
          <h1 className="text-2xl font-bold">Set a new password</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Choose a strong password for your YR NOVATECH account.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <Label htmlFor="rp-password">New password</Label>
            <div className="relative">
              <Input
                id="rp-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className="pr-10"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <Label htmlFor="rp-confirm">Confirm new password</Label>
            <div className="relative">
              <Input
                id="rp-confirm"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                className="pr-10"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showConfirmPassword ? "Hide password" : "Show password"}
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {formError}
            </div>
          )}

          <Button
            type="submit"
            disabled={saving}
            className="w-full bg-gradient-primary text-primary-foreground"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Update password"}
          </Button>

          <p className="text-center text-xs text-muted-foreground">
            You will be signed out and asked to sign in with your new password.
          </p>
        </form>
      </Card>
    </div>
  );
}
