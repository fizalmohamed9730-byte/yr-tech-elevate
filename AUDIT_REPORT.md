# YR NOVATECH Platform Audit

**Audit date:** 2026-11-12  
**Scope:** Repository review, local build/type/lint checks, available public endpoints. No deployment or production database changes were made.

## Executive Summary

The repository contains a functioning Supabase authentication flow, an existing task review workflow, and a public content/SEO foundation. Two verified code gaps were addressed: sign-in exceptions could be misreported as credential failures, and task submissions had no file-evidence upload or persistence path. A private evidence workflow and additive migration are now present, but require application and production verification.

This audit cannot establish that a specific user's production password is valid or diagnose production-only Supabase settings without an authenticated test account and production database access. It also cannot guarantee AdSense approval; Google makes that decision after its own review.

## Authentication

**Status: FIXED BUT NOT PRODUCTION VERIFIED.**

- Login and signup use Supabase `signInWithPassword` and `signUp`; the shared client persists sessions and refreshes tokens in browser local storage.
- The confirmed local defect was error handling: a thrown timeout or unexpected sign-in exception was shown as “Invalid email or password.” Returned network errors had a separate path. Login now distinguishes known invalid-credential codes, network/timeout failures, rate limits and service failures; unknown failures no longer claim the password is wrong.
- Login and signup now trim and lowercase email addresses before sending them to Supabase.
- Authentication error logs now record only a code/status or error name/code, not the full error object.
- The protected route validates the user with Supabase, falls back to the persisted session, and then loads roles. A missing profile is reported separately by the dashboard. Account-level password, confirmation, project URL, redirect allowlist, and profile-trigger behavior remain unverified against production.
- No test credentials were used. Valid/invalid login, persistence, logout, reset-email delivery and dashboard redirects need a real test account and configured Supabase project.

## Internship Submissions

**Status: FIXED BUT NOT PRODUCTION VERIFIED, pending migration.**

- The existing workflow stores GitHub, project, Drive URLs, notes and review feedback in one submission row per internship/task. The schema had no evidence-file column and the task form had no file control, so screenshots/files could not be attached to a task submission.
- Added optional JPG, PNG, WebP and PDF uploads, limited in the client and bucket to 10 MB. Files use a user-scoped path in the existing private `submissions` bucket. Intern and admin views request short-lived signed links; the bucket remains private.
- Added `submissions.evidence_path` in `supabase/migrations/20261110000000_task_submission_evidence.sql`. Existing rows are untouched. The migration reasserts the bucket's private setting and file limits and does not disable or replace table RLS.
- Existing unique `(internship_id, task_no)` submission handling, admin review statuses, revision feedback, sequential task unlocks and approved-task progress calculations were inspected. The UI only offers resubmission for rejected/revision statuses; approval remains admin-controlled by the existing policies.
- Apply the migration before deploying the client changes. Verify that the production `submissions` bucket has the existing owner-upload and owner/admin-read Storage policies. Local database lint could not run because no local Postgres was listening on port 54322.
- Upload/review/resubmit and cross-user isolation were not exercised against a live database. Database RLS policies and historical production records were not modified.

## AdSense, Content and SEO

**Status: REQUIRES MANUAL ACTION / NOT AN APPROVAL PREDICTION.**

- The available public fetch returned the homepage, `robots.txt`, `sitemap.xml` and `ads.txt`. `ads.txt` reports `google.com, pub-7591764247912152, DIRECT, f08c47fec0942fa0`, matching the publisher ID in the application. The sitemap lists the public routes and resource articles; robots excludes portal routes.
- The site has route-level titles/descriptions and canonicals on the inspected public routes. Manual browser/crawler checks of all routes, mobile rendering, HTTP status codes and broken links were not completed. A subsequent public fetch for project/resource subpages failed with DNS resolution, so those page responses were not verified.
- Local browser verification found and fixed a duplicate canonical emitted by the root route. Checked public routes now expose one route-specific canonical; checked resource and project pages expose one matching Open Graph URL. The Resources index now has one H1. Local mobile checks at 390 px found no horizontal overflow on the routes tested.
- The homepage and technical library contain substantive explanatory copy. The project route intentionally renders only actual active database projects and has no invented fallback portfolio. This is honest, but if the production projects query is empty or denied, the public portfolio may provide little case-study value. Production project rows and authorization were not inspected.
- Manual AdSense slots are only configured on the homepage; other content slots are empty. The loader is now inserted only for a configured, allowed manual slot. A root route guard removes AdSense-injected nodes on restricted routes during SPA navigation, including auth, dashboard, admin, apply and the internship verification anchor. Browser checks confirmed homepage ads load and auth/verification routes show no ad elements after SPA navigation. AdSense dashboard exclusions remain recommended because Google may independently change placement behavior.
- The brief says the certificate fee is ₹100, but the latest payment-removal migration and current FAQ, internship, refund and terms pages explicitly say certificate issuance is free. The application behavior and published policy agree with each other and conflict with the brief. No fee or legal copy was changed; the owner must confirm the actual policy before changing either.
- AdSense low-value-content rejection cannot be fully diagnosed from source or guaranteed away. Google must reassess the live site. The current case-study publication policy is transparent but does not substitute for published, authorized project evidence.

## Security and Production Reliability

**Status: PARTIALLY VERIFIED.**

- The client uses the Supabase publishable key, with session persistence and refresh enabled. Local environment variable names were inspected without reading or printing secret values. No service-role key exposure was established by this limited review.
- Existing private Storage policies are present for user-scoped submission paths and admin reads. The new upload path is compatible with that structure. The production bucket and policies were not queried.
- The last successful online production audit reported 11 vulnerabilities: 1 low, 2 moderate, 7 high and 1 critical. Current lockfile versions include DOMPurify 3.4.11, Browserslist 4.28.2, Vite 7.3.5, PostCSS 8.5.15, js-yaml 4.2.0, nanoid 3.3.12, source-map-js 1.2.1, root Zod 3.25.76 and nested TanStack Zod 4.6.5. The requested current audit failed because the npm registry TLS connection was interrupted; cached offline audit said zero and is not authoritative. No dependency or lockfile changes were made. Treat all 11 last-reported issues as unresolved until a successful online audit confirms otherwise.
- No broad security scan, production log review, database permission audit or live cross-account test was possible.

## Files Changed

- `src/routes/auth.tsx`: email normalization and safe, differentiated sign-in errors/logging.
- `src/routes/_authenticated/dashboard.tsx`: evidence upload validation, storage, retrieval and signed links.
- `src/routes/_authenticated/admin.tsx`: reviewer evidence links and query field.
- `src/components/AdSlot.tsx`, `src/lib/ads.ts`, `src/routes/__root.tsx`: slot-scoped AdSense loader, route-specific canonical behavior, and SPA restrictions for ads.
- `src/lib/articles.ts`, `src/routes/resources.tsx`: original database design tutorial and a semantic H1 for the Resources index.
- `supabase/migrations/20261110000000_task_submission_evidence.sql`: additive evidence column and private bucket limits.
- `AUDIT_REPORT.md`: this audit and verification record.

No existing users, submissions, tasks or other production data were changed. No deployment was performed.

## Verification Results

- Production build: **passed** before the final AdSense/SEO edits. A final rerun was inconclusive because the shared terminal returned interleaved output from the long-running dev/build processes. The local Vite dev server did compile and render the final edits, but this is not a substitute for a clean production build result. Earlier Vite output included large client chunks and unused external imports in TanStack packages.
- `tsc --noEmit`: **passed** earlier in the session; final rerun output was interleaved by the shared terminal. Editor diagnostics show no TypeScript errors in the changed files.
- Focused ESLint: **passed** for the individual auth, dashboard/admin, AdSlot, ad utility, article and Resources checks before the final combined invocation. The combined final invocation was inconclusive due to terminal output interleaving. Editor Tailwind suggestions remain in the existing dashboard/admin styles; no unrelated formatting was applied.
- Repository-wide ESLint: **failed** with approximately 14,302 existing Prettier findings across the repository. This audit did not reformat unrelated files.
- Supabase `db lint --local`: **not run successfully**, because local Postgres at `127.0.0.1:54322` was unavailable.
- Production dependency audit: **not completed on 2026-11-12** because the npm registry TLS connection failed. Last successful online result: **11 vulnerabilities**; no dependency changes occurred. Offline cache reported zero but is not a valid replacement.
- Local browser public-route checks: **passed** for homepage, about, services, projects, resources, FAQ, contact, privacy, terms, refund, robots, sitemap and ads.txt responses at HTTP 200; mobile checks at 390 px showed no horizontal overflow. Auth/apply/dashboard/admin routes also loaded or redirected locally and had no ad elements on fresh loads.
- Local browser SPA ad test: **passed** for homepage -> auth and homepage -> internship verification; AdSense-injected elements were removed from the restricted route. The homepage ad loader and slot were observed.
- Local browser login, logout, session refresh, password reset, task upload, admin review, revision, resubmission and progress tests: **not performed**, because no test accounts or live Supabase session were available.
- Production AdSense review/reapproval: **not verified**.

## Required Before Deployment

1. Apply `20261110000000_task_submission_evidence.sql` to the intended Supabase project and verify bucket policies and file-size/MIME restrictions.
2. Test an intern upload, dashboard signed link, admin signed link, revision and resubmission using two separate test accounts; confirm one account cannot read another's evidence.
3. Test production login, password reset and redirects with known test accounts, checking Supabase Auth URL allowlists and profile/role records if any failure persists.
4. Confirm whether certificate issuance is free or costs ₹100, then update implementation and all public policies consistently only after that decision.
5. Re-run `npm audit --omit=dev` with a working registry connection, review advisories and apply compatible dependency updates, then rerun lint, typecheck and production build. Do not use `--force` without a compatibility review.
6. Review live public projects/resources, restricted-route ad rendering, mobile layout, and all public HTTP/link responses; request AdSense reassessment only after the actual published content is ready.

## Final Assessment

**Authentication:** corrected local error classification and normalization; production login remains **FIXED BUT NOT PRODUCTION VERIFIED**.  
**Task evidence:** implementation is present; database migration and live RLS checks are **REQUIRES MANUAL ACTION**.  
**AdSense readiness:** **NOT VERIFIED**; available source and endpoint checks are insufficient to promise approval.  
**Deployment:** not performed; explicit owner approval remains required.

## November 12 Update

- Resolved the local duplicate-canonical issue and added the missing Resources H1; added practical original material on database constraints, RLS policy testing, EXPLAIN plans and migration safety.
- Removed global AdSense loading and made it conditional on a configured public slot. Added a restricted-path cleanup guard for late AdSense DOM injection during SPA navigation. The existing publisher ID and slot ID were preserved.
- Recreated the existing named Storage upload/read policies idempotently in the evidence migration. This does not prove that no additional permissive production Storage policies exist; inspect all policies before applying.
- Public routes and ad restrictions received local browser smoke tests only. No live Supabase auth/database/storage, production deployment, AdSense review, or cross-user isolation test was performed.
- **Deployment recommendation: NOT READY FOR DEPLOYMENT.** Resolve the 11 last-confirmed dependency advisories (or obtain a fresh online audit), get a clean final build/type/lint run, apply and validate the migration in a non-production Supabase environment, and run intern/admin plus cross-account tests before requesting deployment approval. Confirm the certificate fee policy separately; the current code and public terms remain free, as previously instructed.
