import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Search, ShieldCheck, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  CERTIFICATE_CODE_MAX_LENGTH,
  CERTIFICATE_VERIFICATION_RESULT,
  invalidCertificateOutcome,
  sanitizeCertificateVerificationOutcome,
  unavailableCertificateOutcome,
  type CertificateVerificationOutcome,
} from "@/lib/certificate-verification";
import { cn } from "@/lib/utils";
import { verifyCertificate } from "@/routes/-verify-internship.serverfn";

interface CertificateVerificationProps {
  /** Certificate ID supplied by the /verify?certificate=... QR link. */
  initialCode?: string;
  /** Automatically submit the supplied QR identifier once on load. */
  autoVerify?: boolean;
  idPrefix?: string;
  className?: string;
}

function formatIssuedDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Public certificate verification tool.
 *
 * It is intentionally unaware of any internal certificate lifecycle fields:
 * the server function only ever returns the three public results and, when
 * verified, the approved public certificate details.
 */
export function CertificateVerification({
  initialCode = "",
  autoVerify = false,
  idPrefix = "certificate-verify",
  className,
}: CertificateVerificationProps) {
  const inputId = `${idPrefix}-input`;
  const [code, setCode] = useState(initialCode.trim());
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<CertificateVerificationOutcome | null>(null);
  const requestIdRef = useRef(0);
  const lastAutoCodeRef = useRef<string | null>(null);

  const runVerification = useCallback(async (rawCode: string) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    if (!rawCode.trim()) {
      setLoading(false);
      setOutcome(null);
      return;
    }

    setLoading(true);
    setOutcome(null);

    let nextOutcome: CertificateVerificationOutcome;
    try {
      const response = await verifyCertificate({ data: { certificateCode: rawCode } });
      nextOutcome = sanitizeCertificateVerificationOutcome(response);
    } catch {
      nextOutcome = unavailableCertificateOutcome();
    }

    if (requestIdRef.current !== requestId) return;
    setOutcome(nextOutcome);
    setLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!autoVerify) return;
    const initial = initialCode.trim();
    if (!initial) {
      lastAutoCodeRef.current = null;
      return;
    }
    if (lastAutoCodeRef.current === initial) return;
    lastAutoCodeRef.current = initial;
    setCode(initial.slice(0, CERTIFICATE_CODE_MAX_LENGTH * 4));
    void runVerification(initial);
  }, [autoVerify, initialCode, runVerification]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed || loading) return;
    void runVerification(trimmed);
  }

  function handleCodeChange(value: string) {
    requestIdRef.current += 1;
    setCode(value);
    setLoading(false);
    setOutcome(null);
  }

  const verifiedCertificate =
    outcome?.result === CERTIFICATE_VERIFICATION_RESULT.VERIFIED ? outcome.certificate : null;

  return (
    <Card
      className={cn(
        "max-w-xl mx-auto p-5 sm:p-6 md:p-8 border border-border bg-card shadow-sm rounded-2xl",
        className,
      )}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 text-xs text-muted-foreground leading-relaxed">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Enter the Certificate ID printed on the certificate (for example,{" "}
            <span className="font-mono text-foreground">YRNT-CERT-XXXXXXXX</span>), or scan the QR
            code on the certificate. No account or login is required.
          </span>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-3"
          data-testid="certificate-verification-form"
        >
          <label htmlFor={inputId} className="sr-only">
            Certificate ID
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id={inputId}
              name="certificate"
              placeholder="YRNT-CERT-XXXXXXXX"
              value={code}
              onChange={(event) => handleCodeChange(event.target.value)}
              maxLength={CERTIFICATE_CODE_MAX_LENGTH * 4}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              className="flex-1 font-mono uppercase h-11 rounded-xl bg-background border-border"
              data-testid="certificate-verification-input"
            />
            <Button
              type="submit"
              disabled={loading || !code.trim()}
              className="h-11 px-5 bg-gradient-primary text-primary-foreground font-semibold rounded-xl shadow-elegant w-full sm:w-auto shrink-0"
              data-testid="certificate-verification-submit"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="ml-2">Verify</span>
            </Button>
          </div>
        </form>

        <div aria-live="polite">
          {loading && (
            <div
              className="flex items-center gap-2.5 text-xs text-muted-foreground bg-muted/40 border border-border/60 rounded-xl p-3.5"
              data-testid="certificate-verification-loading"
              role="status"
            >
              <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" aria-hidden="true" />
              <span>Checking this Certificate ID…</span>
            </div>
          )}

          {!loading &&
            outcome?.result === CERTIFICATE_VERIFICATION_RESULT.VERIFIED &&
            verifiedCertificate && (
              <div
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 sm:p-5 space-y-4 animate-fade-up"
                data-testid="certificate-verification-result"
                data-result={outcome.result}
                role="status"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <h3 className="text-base font-bold">{outcome.result}</h3>
                  </div>
                  <Badge className="bg-emerald-600 text-white font-mono text-[10px]">
                    AUTHENTIC
                  </Badge>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">
                  This certificate matches an active record issued by YR NOVATECH.
                </p>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg bg-card/80 p-3 border border-border/60 min-w-0">
                    <dt className="text-muted-foreground text-[10px] uppercase font-semibold">
                      Intern Name
                    </dt>
                    <dd className="font-semibold text-sm mt-0.5 text-foreground break-words">
                      {verifiedCertificate.internName || "—"}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-card/80 p-3 border border-border/60 min-w-0">
                    <dt className="text-muted-foreground text-[10px] uppercase font-semibold">
                      Certificate ID
                    </dt>
                    <dd className="font-mono font-bold text-sm mt-0.5 text-primary break-all">
                      {verifiedCertificate.certificateId}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-card/80 p-3 border border-border/60 min-w-0">
                    <dt className="text-muted-foreground text-[10px] uppercase font-semibold">
                      Internship ID
                    </dt>
                    <dd className="font-mono font-semibold text-sm mt-0.5 text-foreground break-all">
                      {verifiedCertificate.internshipId}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-card/80 p-3 border border-border/60 min-w-0">
                    <dt className="text-muted-foreground text-[10px] uppercase font-semibold">
                      Domain
                    </dt>
                    <dd className="font-medium mt-0.5 text-foreground break-words">
                      {verifiedCertificate.domain || "—"}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-card/80 p-3 border border-border/60 min-w-0">
                    <dt className="text-muted-foreground text-[10px] uppercase font-semibold">
                      Duration
                    </dt>
                    <dd className="font-medium mt-0.5 text-foreground break-words">
                      {verifiedCertificate.duration || "—"}
                    </dd>
                  </div>

                  <div className="rounded-lg bg-card/80 p-3 border border-border/60 min-w-0">
                    <dt className="text-muted-foreground text-[10px] uppercase font-semibold">
                      Issued On
                    </dt>
                    <dd className="font-medium mt-0.5 text-foreground">
                      {formatIssuedDate(verifiedCertificate.issuedAt)}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

          {!loading && outcome?.result === CERTIFICATE_VERIFICATION_RESULT.INVALID && (
            <div
              className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 sm:p-5 space-y-2 animate-fade-up"
              data-testid="certificate-verification-result"
              data-result={outcome.result}
              role="status"
            >
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                <XCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h3 className="text-base font-bold">{outcome.result}</h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                We could not verify a valid certificate for this ID. Check that you entered the
                complete Certificate ID printed on the certificate and try again.
              </p>
            </div>
          )}

          {!loading && outcome?.result === CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE && (
            <div
              className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:p-5 space-y-2 animate-fade-up"
              data-testid="certificate-verification-result"
              data-result={outcome.result}
              role="status"
            >
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h3 className="text-base font-bold">{outcome.result}</h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                We could not complete the verification right now. Please try again in a moment.
              </p>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
