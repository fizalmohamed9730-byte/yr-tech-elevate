/* eslint-disable @typescript-eslint/no-explicit-any -- The admin dashboard consumes legacy Supabase rows (including columns absent from the generated types) that are intentionally kept untyped; narrowing every access is outside the scope of this UI rewrite. */
import { useEffect, useState, useMemo, useRef, useCallback, type ReactNode } from "react";
import {
  createFileRoute,
  useNavigate,
  redirect,
  useRouteContext,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Compass,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderKanban,
  FolderOpen,
  Github,
  Globe2,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Linkedin,
  ListChecks,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  Megaphone,
  Menu,
  MessageSquare,
  MonitorSmartphone,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  RotateCw,
  Search,
  Send,
  Settings,
  Star,
  Sun,
  Trash2,
  TrendingUp,
  TriangleAlert,
  Upload,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ChartTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from "recharts";
import { getTasksForSlug } from "@/lib/tasks";
import { getInitials } from "@/lib/utils";
import { useAdminTheme } from "@/hooks/use-admin-theme";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { usePagedRows } from "@/hooks/use-paged-rows";
import { fetchAllPages } from "@/lib/supabase-pagination";
import {
  ANALYTICS_COLORS,
  UNKNOWN_ANALYTICS_LABEL,
  buildCsv,
  buildTimeSeries,
  csvExportName,
  displayValue,
  downloadCsv,
  filterByDate,
  formatDate,
  formatDateTime,
  formatRelative,
  groupAnalytics,
  resolveDateRange,
  type AnalyticsGroup,
  type DatePreset,
  type DateRange,
} from "@/lib/admin";
import {
  AccessErrorState,
  ConfirmDialog,
  DashboardSkeleton,
  DateRangeFilter,
  EmptyState,
  IntegrationState,
  Pagination,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/admin/AdminUI";
import {
  AnalyticsOverviewSection,
  CountryAnalyticsSection,
  DiscoveryAnalyticsSection,
  WebsiteAnalyticsSection,
} from "@/components/admin/AdminAnalytics";
import {
  AdminSettingsSection,
  ReportsSection,
  type ReportDefinition,
} from "@/components/admin/AdminSystem";
import { AdminCertificatePayments } from "@/components/admin/AdminCertificatePayments";
import { AdminManualUpiPayments } from "@/components/admin/AdminManualUpiPayments";
import { verifyAdminAccess } from "@/routes/-admin.serverfn";

import {
  downloadCertificate,
  downloadOfferLetterAnywhere,
  downloadIdCard,
  uploadOfferLetterToStorage,
  viewOfferLetterFromStorage,
} from "@/lib/pdf";
import { sendOfferLetterEmail, sendCertificateEmail } from "@/routes/-email.serverfn";
import { deriveInternshipStatus, internshipStatusLabel } from "@/lib/tasks";

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: ({ context }) => {
    const ctx = context as { isAdmin?: boolean };
    if (!ctx.isAdmin) throw redirect({ to: "/dashboard" });
  },
  component: AdminPage,
  errorComponent: AdminErrorBoundary,
});

type Section =
  | "dashboard"
  | "interns"
  | "applications"
  | "tasks"
  | "submissions"
  | "offers"
  | "idcards"
  | "certificates"
  | "certificatePayments"
  | "manualUpiPayments"
  | "feedback"
  | "enquiries"
  | "announcements"
  | "analytics"
  | "country"
  | "discovery"
  | "website"
  | "projects"
  | "email"
  | "reports"
  | "settings";

type SectionKey =
  | "profiles"
  | "internships"
  | "submissions"
  | "projects"
  | "projectSubmissions"
  | "domains"
  | "enquiries"
  | "announcements"
  | "feedback"
  | "discovery"
  | "emailTracking";

type SectionError = { error: string | null; ts: number };

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ id: Section; label: string; icon: LucideIcon; badgeKey?: string }>;
}> = [
  {
    label: "Workspace",
    items: [{ id: "dashboard", label: "Overview", icon: LayoutDashboard }],
  },
  {
    label: "People",
    items: [
      { id: "interns", label: "Students", icon: Users },
      { id: "applications", label: "Applications", icon: FileText, badgeKey: "applications" },
      { id: "offers", label: "Offer Letters", icon: Mail },
      { id: "idcards", label: "ID Cards", icon: CreditCard },
      { id: "certificates", label: "Certificates", icon: Award },
      { id: "certificatePayments", label: "Payments & Coupons", icon: CreditCard },
      { id: "manualUpiPayments", label: "Manual UPI Payments", icon: QrCode },
    ],
  },
  {
    label: "Delivery",
    items: [
      { id: "tasks", label: "Task Submissions", icon: ClipboardList, badgeKey: "tasks" },
      { id: "submissions", label: "Project Submissions", icon: Upload, badgeKey: "submissions" },
      { id: "projects", label: "Projects & Domains", icon: FolderKanban },
    ],
  },
  {
    label: "Insights",
    items: [
      { id: "analytics", label: "Analytics Overview", icon: BarChart3 },
      { id: "country", label: "Country Analytics", icon: Globe2 },
      { id: "discovery", label: "Discovery Analytics", icon: Compass },
      { id: "website", label: "Website Analytics", icon: MonitorSmartphone },
    ],
  },
  {
    label: "Engagement",
    items: [
      { id: "announcements", label: "Announcements", icon: Megaphone },
      { id: "feedback", label: "Feedback", icon: MessageSquare },
      { id: "enquiries", label: "Enquiries", icon: Mail, badgeKey: "enquiries" },
      { id: "email", label: "Email Management", icon: MailCheck },
    ],
  },
  {
    label: "System",
    items: [
      { id: "reports", label: "Reports & Exports", icon: FileSpreadsheet },
      { id: "settings", label: "Admin Settings", icon: Settings },
    ],
  },
];

const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

const STATUS_COLORS: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  pending_review: "bg-amber-50 text-amber-700 border-amber-200",
  completed: "bg-blue-50 text-blue-700 border-blue-200",
  cancelled: "bg-red-50 text-red-700 border-red-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
  resubmit: "bg-amber-50 text-amber-700 border-amber-200",
};

const DOMAIN_COLORS = ["#2563eb", "#0891b2", "#7c3aed", "#059669", "#d97706", "#dc2626"];

/**
 * Row avatar that fetches `profiles.avatar_url` only when the row scrolls into
 * view, and never more than once per page. `avatar_url` is a base64 data URL, so
 * eagerly rendering every intern's photo in the table was the single largest
 * source of Supabase egress.
 */
function LazyAvatar({
  profileId,
  name,
  src,
  size = 32,
  onReveal,
}: {
  profileId?: string | null;
  name?: string | null;
  src?: string | null;
  size?: number;
  onReveal?: (id: string) => void;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [requested, setRequested] = useState(false);
  const photo = src ?? null;

  useEffect(() => {
    if (photo || requested) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      onReveal?.(profileId as string);
      setRequested(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          onReveal?.(profileId as string);
          setRequested(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [photo, requested, profileId, onReveal]);

  return (
    <span ref={ref} className="inline-flex">
      {photo ? (
        <img
          src={photo}
          alt=""
          width={size}
          height={size}
          style={{ width: size, height: size }}
          className="rounded-full object-cover border border-(--admin-input-border)"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
      ) : (
        <Avatar style={{ width: size, height: size }} className="inline-flex">
          <AvatarFallback className="bg-blue-600/20 text-blue-500 text-xs">
            {getInitials(name)}
          </AvatarFallback>
        </Avatar>
      )}
    </span>
  );
}

function SubmissionEvidence({ path }: { path?: string | null }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!path) return;
    supabase.storage
      .from("submissions")
      .createSignedUrl(path, 300)
      .then(({ data, error }) => {
        if (!cancelled && !error) setUrl(data.signedUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (!path || !url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-blue-500 underline text-xs inline-flex items-center gap-1 mt-2"
    >
      <Upload className="h-3 w-3" />
      Evidence file
    </a>
  );
}

function AdminPage() {
  const navigate = useNavigate();
  const routeCtx = useRouteContext({ from: "/_authenticated" }) as
    | {
        user?: { id: string; email?: string } | null;
        isAdmin?: boolean;
      }
    | undefined;
  const [checking, setChecking] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [serverVerified, setServerVerified] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [internships, setInternships] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [projectSubmissions, setProjectSubmissions] = useState<any[]>([]);
  const [domains, setDomains] = useState<any[]>([]);
  const [enquiries, setEnquiries] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [feedbackList, setFeedbackList] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterDomain, setFilterDomain] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterDuration, setFilterDuration] = useState("all");
  const [sendingEmail, setSendingEmail] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<Section>("dashboard");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { toggleTheme, isDark } = useAdminTheme();
  const reloadInProgress = useRef(false);
  const [profilePhotos, setProfilePhotos] = useState<Record<string, string | null>>({});
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [globalSearch, setGlobalSearch] = useState("");
  const [globalSearchFocused, setGlobalSearchFocused] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: ReactNode;
    action: () => void | Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [lastReloadAt, setLastReloadAt] = useState<string | null>(null);
  const [emailTrackingAvailable, setEmailTrackingAvailable] = useState(false);
  const [sectionErrors, setSectionErrors] = useState<Record<SectionKey, SectionError>>({
    profiles: { error: null, ts: 0 },
    internships: { error: null, ts: 0 },
    submissions: { error: null, ts: 0 },
    projects: { error: null, ts: 0 },
    projectSubmissions: { error: null, ts: 0 },
    domains: { error: null, ts: 0 },
    enquiries: { error: null, ts: 0 },
    announcements: { error: null, ts: 0 },
    feedback: { error: null, ts: 0 },
    discovery: { error: null, ts: 0 },
    emailTracking: { error: null, ts: 0 },
  });
  const [sectionLoading, setSectionLoading] = useState<Record<SectionKey, boolean>>({
    profiles: false,
    internships: false,
    submissions: false,
    projects: false,
    projectSubmissions: false,
    domains: false,
    enquiries: false,
    announcements: false,
    feedback: false,
    discovery: false,
    emailTracking: false,
  });
  const lastReloadSucceeded = useRef(false);
  const [discoveryData, setDiscoveryData] = useState<any[]>([]);
  const [discoveryColumnsMissing, setDiscoveryColumnsMissing] = useState(false);

  const dateRange = useMemo(
    () => resolveDateRange(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  );

  async function safeQuery<T extends { id?: unknown } = any>(
    label: string,
    buildPage: (from: number, to: number) => PromiseLike<any>,
    options: { pageSize?: number } = {},
  ): Promise<{
    data: T[];
    failed: boolean;
    complete: boolean;
    supabaseError?: {
      code?: string;
      message?: string;
      details?: string;
      hint?: string;
      status?: number;
    };
  }> {
    try {
      const result = await fetchAllPages<T>(buildPage, options);
      if (result.error) {
        const errInfo = {
          code: result.error.code,
          message: result.error.message,
          details: result.error.details,
          hint: result.error.hint,
          status: result.error.status,
        };
        console.error(
          `[admin] ${label} query error (page ${result.pages}, rows ${result.rowsFetched}):`,
          errInfo,
        );
        return { data: [], failed: true, complete: false, supabaseError: errInfo };
      }
      console.info(
        `[admin] ${label}: loaded ${result.rowsFetched} rows in ${result.pages} page(s)`,
      );
      return { data: result.data, failed: false, complete: true };
    } catch (err: any) {
      console.error(`[admin] ${label} query threw:`, {
        name: err?.name,
        message: err?.message,
        stack: err?.stack,
      });
      return {
        data: [],
        failed: true,
        complete: false,
        supabaseError: { code: "THROW", message: err?.message },
      };
    }
  }
  /**
   * Loads intern photos on demand, one row at a time, and caches the result for
   * the lifetime of the page.
   *
   * `profiles.avatar_url` holds base64 data URLs. Historically this was bulk
   * fetched (in chunks of 5) inside `reload()`, which the 60s poll re-ran every
   * minute — re-downloading every intern's full photo forever. Photos are now
   * fetched only for rows the admin actually reveals, and never twice.
   */
  const photoCache = useRef<Record<string, string | null>>({});
  const photoPending = useRef<Set<string>>(new Set());

  const fetchPhoto = useCallback(async (profileId: string): Promise<string | null> => {
    if (profileId in photoCache.current) return photoCache.current[profileId];
    if (photoPending.current.has(profileId)) return null;
    photoPending.current.add(profileId);
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("avatar_url")
        .eq("id", profileId)
        .maybeSingle();
      if (error) return null;
      const url = data?.avatar_url ?? null;
      photoCache.current[profileId] = url;
      setProfilePhotos({ ...photoCache.current });
      return url;
    } catch {
      return null;
    } finally {
      photoPending.current.delete(profileId);
    }
  }, []);

  const revealPhoto = useCallback(
    (profileId: string | null | undefined) => {
      if (!profileId) return;
      if (profileId in photoCache.current) return;
      void fetchPhoto(profileId);
    },
    [fetchPhoto],
  );

  function isSchemaMismatchError(err: any): boolean {
    if (!err) return false;
    const code = err.code;
    const msg = err.message ?? "";
    return (
      code === "42703" ||
      code === "PGRST204" ||
      code === "42P01" ||
      msg.includes("does not exist") ||
      msg.includes("relation") ||
      msg.includes("column")
    );
  }

  async function reload() {
    if (reloadInProgress.current) return;
    reloadInProgress.current = true;
    setSectionLoading({
      profiles: true,
      internships: true,
      submissions: true,
      projects: true,
      projectSubmissions: true,
      domains: true,
      enquiries: true,
      announcements: true,
      feedback: true,
      discovery: true,
      emailTracking: true,
    });
    try {
      const db = supabase as any;
      const [
        pRes,
        rawInternsRes,
        rawSubsRes,
        projRes,
        rawPsRes,
        dRes,
        enqRes,
        annRes,
        rawFbRes,
        discRes,
        emailRes,
      ] = await Promise.all([
        safeQuery("profiles", (from, to) =>
          supabase
            .from("profiles")
            .select(
              "id, user_id, full_name, email, phone, college, department, year, github_url, linkedin_url, created_at",
            )
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("internships", (from, to) =>
          supabase
            .from("internships")
            .select(
              "id, student_id, domain_id, status, duration, started_at, internship_code, offer_letter_code, certificate_code, certificate_issued_at, certificate_released_by, certificate_released_at, progress_percent, completed_at, created_at, domain:domains(name,slug)",
            )
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("submissions", (from, to) =>
          db
            .from("submissions")
            .select(
              "id, internship_id, task_no, status, project_url, github_url, drive_url, evidence_path, notes, feedback, submitted_at, reviewed_at",
            )
            .order("submitted_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("projects", (from, to) =>
          db
            .from("projects")
            .select(
              "id, title, description, file_url, difficulty, deadline, created_at, active, project_domains(domain_id, domain:domains(name))",
            )
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("project_submissions", (from, to) =>
          db
            .from("project_submissions")
            .select(
              "id, project_id, student_id, github_url, notes, status, feedback, submitted_at, reviewed_at, project:projects(title)",
            )
            .order("submitted_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("domains", (from, to) =>
          supabase
            .from("domains")
            .select("id, name, slug, active")
            .eq("active", true)
            .order("name", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("enquiries", (from, to) =>
          db
            .from("enquiries")
            .select("id, name, email, message, status, created_at, read_at")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("announcements", (from, to) =>
          db
            .from("announcements")
            .select("id, title, body, created_at, active")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("feedback", (from, to) =>
          db
            .from("feedback")
            .select("id, user_id, rating, message, status, created_at")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("discovery", (from, to) =>
          supabase
            .from("profiles")
            .select("id, country, discovery_source, discovery_other, created_at")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        ),
        safeQuery("internships_email_tracking", (from, to) =>
          db
            .from("internships")
            .select(
              "id, offer_letter_email_sent, offer_letter_email_sent_at, offer_letter_email_error, offer_letter_resend_message_id, certificate_email_sent, certificate_email_sent_at, certificate_email_error, certificate_resend_message_id",
            )
            .order("id", { ascending: true })
            .range(from, to),
        ),
      ]);

      // Only commit complete datasets. If a paginated read fails partway, the
      // safeQuery returns no rows + failed=true so we never show a partial
      // dataset as if it were complete. On failure we keep the last complete
      // dataset (if any) and surface the error.
      const p = pRes.complete ? pRes.data : null;
      const rawInterns = rawInternsRes.complete ? rawInternsRes.data : null;
      const rawSubs = rawSubsRes.complete ? rawSubsRes.data : null;
      const proj = projRes.complete ? projRes.data : null;
      const rawPs = rawPsRes.complete ? rawPsRes.data : null;
      const d = dRes.complete ? dRes.data : null;
      const enq = enqRes.complete ? enqRes.data : null;
      const ann = annRes.complete ? annRes.data : null;
      const rawFb = rawFbRes.complete ? rawFbRes.data : null;

      const studentMap = new Map<string, any>();
      for (const profile of p ?? profiles) studentMap.set(profile.id, profile);

      const i = rawInterns
        ? rawInterns.map((intern: any) => ({
            ...intern,
            student: studentMap.get(intern.student_id) ?? null,
          }))
        : null;

      // Email tracking is merged only when the full tracking dataset was loaded.
      // (A failure is surfaced as "tracking unavailable" and does not fabricate.)
      if (i && emailRes.complete) {
        const emailTrackingMap = new Map<string, any>();
        for (const row of emailRes.data) emailTrackingMap.set(row.id, row);
        for (const intern of i) {
          const tracking = emailTrackingMap.get(intern.id);
          if (!tracking) continue;
          intern.offer_letter_email_sent = tracking.offer_letter_email_sent ?? false;
          intern.offer_letter_email_sent_at = tracking.offer_letter_email_sent_at ?? null;
          intern.offer_letter_email_error = tracking.offer_letter_email_error ?? null;
          intern.offer_letter_resend_message_id = tracking.offer_letter_resend_message_id ?? null;
          intern.certificate_email_sent = tracking.certificate_email_sent ?? false;
          intern.certificate_email_sent_at = tracking.certificate_email_sent_at ?? null;
          intern.certificate_email_error = tracking.certificate_email_error ?? null;
          intern.certificate_resend_message_id = tracking.certificate_resend_message_id ?? null;
        }
      }
      if (emailRes.complete) setEmailTrackingAvailable(true);
      else if (emailRes.failed) setEmailTrackingAvailable(false);

      let extResFailed: { message?: string } | null = null;
      if (i && i.length > 0) {
        const extRes = await safeQuery("internships_extended", (from, to) =>
          (supabase as any)
            .from("internships")
            .select(
              "id, certificate_status, certificate_revoked_at, certificate_revoked_by, certificate_revoke_reason",
            )
            .order("id", { ascending: true })
            .range(from, to),
        );
        // Only merge extension fields when the full dataset was loaded. A partial
        // failure must not silently leave revocation/status fields missing.
        if (extRes.complete) {
          const extMap = new Map<string, any>();
          for (const row of extRes.data) extMap.set(row.id, row);
          for (const intern of i) {
            const ext = extMap.get(intern.id);
            if (ext) {
              intern.certificate_status = ext.certificate_status ?? "none";
              intern.certificate_revoked_at = ext.certificate_revoked_at ?? null;
              intern.certificate_revoked_by = ext.certificate_revoked_by ?? null;
              intern.certificate_revoke_reason = ext.certificate_revoke_reason ?? null;
            } else {
              intern.certificate_status = "none";
            }
          }
        } else {
          // Keep base rows usable; genuine failures are surfaced to the admin.
          // Schema mismatches (e.g. optional revocation columns not deployed)
          // must not fail the whole internships section.
          for (const intern of i) {
            intern.certificate_status = intern.certificate_status ?? "none";
          }
          if (extRes.failed && !isSchemaMismatchError(extRes.supabaseError)) {
            extResFailed = { message: extRes.supabaseError?.message };
          }
        }
      }

      const resolvedInternships = i ?? internships;
      const internshipMap = new Map<string, any>();
      for (const intern of resolvedInternships) internshipMap.set(intern.id, intern);

      const ps = rawPs
        ? rawPs.map((sub: any) => ({
            ...sub,
            student: studentMap.get(sub.student_id) ?? sub.student ?? null,
          }))
        : null;
      const fb = rawFb
        ? rawFb.map((f: any) => ({ ...f, student: studentMap.get(f.user_id) ?? null }))
        : null;
      const resolvedSubs = rawSubs
        ? rawSubs.map((sub: any) => ({
            ...sub,
            internship: internshipMap.get(sub.internship_id) ?? null,
          }))
        : null;

      if (p) setProfiles(p);
      if (i) setInternships(i);
      if (proj) setProjects(proj);
      if (ps) setProjectSubmissions(ps);
      if (d) setDomains(d);
      if (enq) setEnquiries(enq);
      if (ann) setAnnouncements(ann);
      if (fb) setFeedbackList(fb);

      if (discRes.complete) {
        setDiscoveryData(discRes.data);
        setDiscoveryColumnsMissing(false);
      } else if (
        discRes.failed &&
        (discRes.supabaseError?.code === "42703" || discRes.supabaseError?.code === "PGRST204")
      ) {
        // Schema mismatch: columns not deployed. Show the integration/missing state,
        // not a partial dataset.
        setDiscoveryData([]);
        setDiscoveryColumnsMissing(true);
      }
      // On non-schema discovery failure we keep the last complete dataset and show error.

      if (resolvedSubs) setSubmissions(resolvedSubs);

      const newErrors: Record<SectionKey, SectionError> = {
        profiles: {
          error: (() => {
            if (!pRes.failed) return null;
            if (isSchemaMismatchError(pRes.supabaseError)) return null;
            return (
              "Failed to load profiles (complete dataset required). " +
              (pRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        internships: {
          error: (() => {
            if (rawInternsRes.failed) {
              if (isSchemaMismatchError(rawInternsRes.supabaseError)) return null;
              return (
                "Failed to load internships (complete dataset required). " +
                (rawInternsRes.supabaseError?.message || "")
              );
            }
            if (extResFailed) {
              return (
                "Internships loaded, but certificate status/revocation fields could not be fully loaded (complete dataset required). " +
                (extResFailed.message || "")
              );
            }
            return null;
          })(),
          ts: Date.now(),
        },
        submissions: {
          error: (() => {
            if (!rawSubsRes.failed) return null;
            if (isSchemaMismatchError(rawSubsRes.supabaseError)) return null;
            return (
              "Failed to load submissions (complete dataset required). " +
              (rawSubsRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        projects: {
          error: (() => {
            if (!projRes.failed) return null;
            if (isSchemaMismatchError(projRes.supabaseError)) return null;
            return (
              "Failed to load projects (complete dataset required). " +
              (projRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        projectSubmissions: {
          error: (() => {
            if (!rawPsRes.failed) return null;
            if (isSchemaMismatchError(rawPsRes.supabaseError)) return null;
            return (
              "Failed to load project submissions (complete dataset required). " +
              (rawPsRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        domains: {
          error: (() => {
            if (!dRes.failed) return null;
            if (isSchemaMismatchError(dRes.supabaseError)) return null;
            return (
              "Failed to load domains (complete dataset required). " +
              (dRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        enquiries: {
          error: (() => {
            if (!enqRes.failed) return null;
            if (isSchemaMismatchError(enqRes.supabaseError)) return null;
            return (
              "Failed to load enquiries (complete dataset required). " +
              (enqRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        announcements: {
          error: (() => {
            if (!annRes.failed) return null;
            if (isSchemaMismatchError(annRes.supabaseError)) return null;
            return (
              "Failed to load announcements (complete dataset required). " +
              (annRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        feedback: {
          error: (() => {
            if (!rawFbRes.failed) return null;
            if (isSchemaMismatchError(rawFbRes.supabaseError)) return null;
            return (
              "Failed to load feedback (complete dataset required). " +
              (rawFbRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        discovery: {
          error: (() => {
            if (!discRes.failed) return null;
            if (isSchemaMismatchError(discRes.supabaseError)) return null;
            return (
              "Discovery analytics unavailable (complete dataset required). " +
              (discRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
        emailTracking: {
          error: (() => {
            if (!emailRes.failed) return null;
            if (isSchemaMismatchError(emailRes.supabaseError)) return null;
            return (
              "Email delivery tracking unavailable (complete dataset required). " +
              (emailRes.supabaseError?.message || "")
            );
          })(),
          ts: Date.now(),
        },
      };
      setSectionErrors(newErrors);
      setLastReloadAt(new Date().toISOString());
      lastReloadSucceeded.current = true;
    } catch (err: any) {
      console.error("[admin] reload error:", err);
      lastReloadSucceeded.current = false;
    } finally {
      reloadInProgress.current = false;
      setSectionLoading({
        profiles: false,
        internships: false,
        submissions: false,
        projects: false,
        projectSubmissions: false,
        domains: false,
        enquiries: false,
        announcements: false,
        feedback: false,
        discovery: false,
        emailTracking: false,
      });
      setHasLoaded(true);
    }
  }

  // Client-side routing is only a convenience redirect. Before any admin data is
  // loaded, verify the admin role on the server. The server function validates
  // the bearer token and reads `user_roles`; RLS remains authoritative for rows.
  useEffect(() => {
    let cancelled = false;

    if (routeCtx?.isAdmin !== true) {
      setIsAdmin(false);
      setChecking(false);
      return;
    }

    setChecking(true);
    setAccessError(null);

    (async () => {
      try {
        const result = await verifyAdminAccess();
        if (cancelled) return;
        if (result.isAdmin !== true) {
          setAccessError("Your account is not authorised for the admin dashboard.");
          setIsAdmin(false);
          setChecking(false);
          return;
        }
        setServerVerified(true);
        setIsAdmin(true);
        await reload();
        if (!cancelled) {
          setHasLoaded(true);
          setChecking(false);
        }
      } catch (err: any) {
        console.error("[admin] server admin verification failed:", {
          name: err?.name,
          message: err?.message,
        });
        if (!cancelled) {
          setAccessError(
            "The server could not verify your admin role. Check your connection and retry. No admin data has been loaded.",
          );
          setIsAdmin(false);
          setChecking(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // `reload` is a stable data-loader built from setters and refs; including it
    // would re-trigger verification on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeCtx?.isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    // Only poll while the tab is actually visible. A backgrounded Admin tab used
    // to keep hammering the API every 60s with no one looking at it.
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      if (reloadInProgress.current) return;
      void reload();
    };
    const interval = setInterval(tick, 60000);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // Polling intentionally keeps the initial loader; `reload` calls the latest
    // Supabase client and does not read render-scoped state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  function getRequiredTaskCount(
    domainSlug: string | undefined | null,
    duration: string | undefined | null,
  ): number {
    if (domainSlug === "artificial-intelligence" || domainSlug === "full-stack") {
      if (duration === "1 Month") return 5;
      if (duration === "2 Months") return 7;
      return 10;
    }
    if (duration === "1 Month") return 3;
    if (duration === "2 Months") return 4;
    return 5;
  }

  const requiredCountByInternship = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of internships) {
      map.set(i.id, getRequiredTaskCount(i.domain?.slug, i.duration));
    }
    return map;
  }, [internships]);

  /**
   * Approved / pending counts restricted to the task numbers that are actually
   * required for that internship (1..required). Approved rows for out-of-range
   * task numbers must never inflate completion or the displayed progress.
   */
  const approvedRequiredCountByInternship = useMemo(() => {
    const tasksById = new Map<string, Set<number>>();
    for (const sub of submissions) {
      if (sub.status !== "approved") continue;
      const required = requiredCountByInternship.get(sub.internship_id) ?? 0;
      if (required > 0 && sub.task_no >= 1 && sub.task_no <= required) {
        const seen = tasksById.get(sub.internship_id) ?? new Set<number>();
        seen.add(sub.task_no);
        tasksById.set(sub.internship_id, seen);
      }
    }
    const map = new Map<string, number>();
    for (const [id, seen] of tasksById) map.set(id, seen.size);
    return map;
  }, [submissions, requiredCountByInternship]);

  const pendingRequiredCountByInternship = useMemo(() => {
    const tasksById = new Map<string, Set<number>>();
    for (const sub of submissions) {
      if (sub.status !== "pending" && sub.status !== "pending_review") continue;
      const required = requiredCountByInternship.get(sub.internship_id) ?? 0;
      if (required > 0 && sub.task_no >= 1 && sub.task_no <= required) {
        const seen = tasksById.get(sub.internship_id) ?? new Set<number>();
        seen.add(sub.task_no);
        tasksById.set(sub.internship_id, seen);
      }
    }
    const map = new Map<string, number>();
    for (const [id, seen] of tasksById) map.set(id, seen.size);
    return map;
  }, [submissions, requiredCountByInternship]);

  /** Status derived from real task completion, never from a stale stored row. */
  const displayStatusByInternship = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of internships) {
      map.set(
        i.id,
        deriveInternshipStatus(
          i.status,
          approvedRequiredCountByInternship.get(i.id) ?? 0,
          requiredCountByInternship.get(i.id) ?? 0,
          pendingRequiredCountByInternship.get(i.id) ?? 0,
        ),
      );
    }
    return map;
  }, [
    internships,
    approvedRequiredCountByInternship,
    requiredCountByInternship,
    pendingRequiredCountByInternship,
  ]);

  const internshipByStudent = useMemo(() => {
    const map = new Map<string, any>();
    for (const internship of internships) map.set(internship.student_id, internship);
    return map;
  }, [internships]);

  const debouncedSearch = useDebouncedValue(searchTerm.trim(), 250);

  const enrichedStudents = useMemo(() => {
    function resolveDomainName(internship: any): string {
      if (internship?.domain?.name) return internship.domain.name;
      if (internship?.domain_id) {
        const dom = domains.find((d) => d.id === internship.domain_id);
        if (dom) return dom.name;
      }
      return "";
    }
    const ibs = new Map<string, any>();
    for (const internship of internships) ibs.set(internship.student_id, internship);
    let list = profiles.map((profile) => {
      const internship = ibs.get(profile.id) ?? null;
      return { ...profile, internship, resolvedDomain: resolveDomainName(internship) };
    });
    if (debouncedSearch) {
      const q = debouncedSearch.toLowerCase();
      list = list.filter(
        (s) =>
          (s.full_name ?? "").toLowerCase().includes(q) ||
          (s.email ?? "").toLowerCase().includes(q) ||
          (s.college ?? "").toLowerCase().includes(q) ||
          (s.year ?? "").toLowerCase().includes(q) ||
          (s.internship?.internship_code ?? "").toLowerCase().includes(q) ||
          (s.resolvedDomain ?? "").toLowerCase().includes(q) ||
          (s.internship?.duration ?? "").toLowerCase().includes(q) ||
          (s.internship?.status ?? "").toLowerCase().includes(q) ||
          (s.internship ? displayStatusByInternship.get(s.internship.id) ?? "" : "")
            .toLowerCase()
            .includes(q),
      );
    }
    if (filterDomain !== "all") list = list.filter((s) => s.internship?.domain_id === filterDomain);
    if (filterStatus !== "all")
      list = list.filter(
        (s) =>
          (s.internship
            ? displayStatusByInternship.get(s.internship.id) ?? s.internship.status
            : "none") === filterStatus,
      );
    if (filterDuration !== "all")
      list = list.filter((s) => (s.internship?.duration ?? "") === filterDuration);
    return list;
  }, [
    profiles,
    internships,
    domains,
    debouncedSearch,
    filterDomain,
    filterStatus,
    filterDuration,
    displayStatusByInternship,
  ]);

  const profilesInRange = useMemo(
    () => filterByDate(profiles, (row) => row.created_at, dateRange),
    [profiles, dateRange],
  );
  const internshipsInRange = useMemo(
    () => filterByDate(internships, (row) => row.created_at, dateRange),
    [internships, dateRange],
  );
  // Analytics aggregate on the same derived status the tables show, so a stale
  // stored "completed" row cannot inflate the completion funnel/KPIs either.
  const internshipsInRangeWithDerivedStatus = useMemo(
    () =>
      internshipsInRange.map((i) => ({
        ...i,
        status: displayStatusByInternship.get(i.id) ?? i.status,
      })),
    [internshipsInRange, displayStatusByInternship],
  );
  const submissionsInRange = useMemo(
    () => filterByDate(submissions, (row) => row.submitted_at, dateRange),
    [submissions, dateRange],
  );
  const projectSubmissionsInRange = useMemo(
    () => filterByDate(projectSubmissions, (row) => row.submitted_at, dateRange),
    [projectSubmissions, dateRange],
  );
  const enquiriesInRange = useMemo(
    () => filterByDate(enquiries, (row) => row.created_at, dateRange),
    [enquiries, dateRange],
  );
  const feedbackInRange = useMemo(
    () => filterByDate(feedbackList, (row) => row.created_at, dateRange),
    [feedbackList, dateRange],
  );
  const discoveryInRange = useMemo(
    () => filterByDate(discoveryData, (row) => row.created_at, dateRange),
    [discoveryData, dateRange],
  );

  const pendingSubs = submissions.filter(
    (s) => s.status === "pending" || s.status === "pending_review" || s.status === "resubmit",
  );
  const pendingSubsInRange = submissionsInRange.filter(
    (s) => s.status === "pending" || s.status === "pending_review" || s.status === "resubmit",
  );
  const activeCount = internshipsInRange.filter(
    (i) => (displayStatusByInternship.get(i.id) ?? i.status) === "active",
  ).length;
  const completedCount = internshipsInRange.filter(
    (i) => (displayStatusByInternship.get(i.id) ?? i.status) === "completed",
  ).length;
  const pendingApps = internshipsInRange.filter(
    (i) => (displayStatusByInternship.get(i.id) ?? i.status) === "pending",
  ).length;
  const pendingProjectSubs = projectSubmissions.filter((s) => s.status === "pending");
  const pendingProjectSubsInRange = projectSubmissionsInRange.filter((s) => s.status === "pending");
  const certsIssued = filterByDate(
    internships.filter((i) => i.certificate_code),
    (row) => row.certificate_issued_at,
    dateRange,
  ).length;
  const totalInterns = new Set(internshipsInRange.map((i) => i.student_id)).size;

  const countryGroups = useMemo(
    () => groupAnalytics(discoveryInRange, "country", { includeUnknown: true }),
    [discoveryInRange],
  );
  const discoveryGroups = useMemo(
    () => groupAnalytics(discoveryInRange, "discovery_source", { includeUnknown: true }),
    [discoveryInRange],
  );
  const knownCountryCount = countryGroups.filter((group) => !group.isUnknown).length;
  const knownDiscoveryCount = discoveryGroups.filter((group) => !group.isUnknown).length;
  const openEnquiries = enquiriesInRange.filter((enquiry) => enquiry.status === "new").length;
  const approvedFeedback = feedbackInRange.filter((item) => item.status === "approved").length;

  const badgeCounts: Record<string, number> = {
    applications: internships.filter((i) => i.status === "pending").length,
    tasks: pendingSubs.length,
    submissions: pendingProjectSubs.length,
    enquiries: enquiries.filter((e) => e.status === "new").length,
  };

  const registrationData = useMemo(
    () => buildTimeSeries(profilesInRange, (row) => row.created_at, dateRange),
    [profilesInRange, dateRange],
  );
  const internshipTrendData = useMemo(
    () => buildTimeSeries(internshipsInRange, (row) => row.created_at, dateRange),
    [internshipsInRange, dateRange],
  );
  const submissionTrendData = useMemo(
    () => buildTimeSeries(submissionsInRange, (row) => row.submitted_at, dateRange),
    [submissionsInRange, dateRange],
  );

  const completionData = useMemo(() => {
    const statusOf = (i: any) => displayStatusByInternship.get(i.id) ?? i.status;
    const c = internshipsInRange.filter((i) => statusOf(i) === "completed").length;
    const a = internshipsInRange.filter((i) => statusOf(i) === "active").length;
    const p = internshipsInRange.filter((i) => statusOf(i) === "pending").length;
    const x = internshipsInRange.filter((i) => statusOf(i) === "cancelled").length;
    return [
      { name: "Completed", value: c, color: "#2563eb" },
      { name: "In Progress", value: a, color: "#0891b2" },
      { name: "Dropped", value: x, color: "#d97706" },
      { name: "Pending", value: p, color: "#dc2626" },
    ];
  }, [internshipsInRange, displayStatusByInternship]);

  const domainData = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const intern of internshipsInRange) {
      const n = intern.domain?.name ?? "Unknown";
      counts[n] = (counts[n] || 0) + 1;
    }
    return Object.entries(counts)
      .map(([name, count]) => ({
        name: name.length > 16 ? name.slice(0, 14) + "..." : name,
        fullName: name,
        count,
      }))
      .sort((a, b) => b.count - a.count);
  }, [internshipsInRange]);

  const recentInterns = useMemo(
    () =>
      [...internshipsInRange]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 5),
    [internshipsInRange],
  );
  const completionRate = useMemo(
    () => Math.round((completedCount / (internshipsInRange.length || 1)) * 100),
    [internshipsInRange, completedCount],
  );

  const offerRows = useMemo(
    () =>
      internships.filter((i) => {
        const status = displayStatusByInternship.get(i.id) ?? i.status;
        return status === "active" || status === "completed";
      }),
    [internships, displayStatusByInternship],
  );
  const issuedCertificates = useMemo(
    () => internships.filter((i) => i.certificate_code),
    [internships],
  );
  const offerRowsInRange = useMemo(
    () => filterByDate(offerRows, (row) => row.created_at, dateRange),
    [offerRows, dateRange],
  );
  const certificatesInRange = useMemo(
    () => filterByDate(issuedCertificates, (row) => row.created_at, dateRange),
    [issuedCertificates, dateRange],
  );

  const studentsPaged = usePagedRows(enrichedStudents, 10);
  const applicationsPaged = usePagedRows(internshipsInRange, 10);
  const tasksPaged = usePagedRows(submissionsInRange, 10);
  const projectSubsPaged = usePagedRows(projectSubmissionsInRange, 10);
  const projectsPaged = usePagedRows(projects, 10);
  const offersPaged = usePagedRows(offerRowsInRange, 10);
  const certificatesPaged = usePagedRows(certificatesInRange, 10);
  const feedbackPaged = usePagedRows(feedbackInRange, 10);
  const enquiriesPaged = usePagedRows(enquiriesInRange, 10);
  const emailPaged = usePagedRows(internshipsInRange, 10);

  const notifications = useMemo(() => {
    type NotifItem = {
      id: string;
      type: string;
      title: string;
      description: string;
      timestamp: string;
      icon: any;
      color: string;
      section?: Section;
    };
    const items: NotifItem[] = [];
    for (const sub of pendingSubs) {
      items.push({
        id: `sub-${sub.id}`,
        type: "submission",
        title: "Task Submission",
        description: `${sub.internship?.student?.full_name ?? "Intern"} submitted Task ${sub.task_no} for review`,
        timestamp: sub.submitted_at,
        icon: Upload,
        color: "text-amber-500",
        section: "tasks",
      });
    }
    for (const enquiry of enquiries.filter((e) => e.status === "new")) {
      items.push({
        id: `enq-${enquiry.id}`,
        type: "enquiry",
        title: "New Enquiry",
        description: `${enquiry.name}: ${(enquiry.message ?? "").slice(0, 60)}${(enquiry.message ?? "").length > 60 ? "..." : ""}`,
        timestamp: enquiry.created_at,
        icon: Mail,
        color: "text-blue-500",
        section: "enquiries",
      });
    }
    for (const ann of announcements.slice(0, 5)) {
      items.push({
        id: `ann-${ann.id}`,
        type: "announcement",
        title: "Announcement",
        description: ann.title,
        timestamp: ann.created_at,
        icon: Megaphone,
        color: "text-purple-500",
        section: "announcements",
      });
    }
    const recentInterns = internships
      .filter((i) => {
        const created = new Date(i.created_at).getTime();
        return Date.now() - created < 86400000;
      })
      .slice(0, 5);
    for (const intern of recentInterns) {
      items.push({
        id: `reg-${intern.id}`,
        type: "registration",
        title: "New Registration",
        description: `${intern.student?.full_name ?? "New intern"} registered for ${intern.domain?.name ?? ""}`,
        timestamp: intern.created_at,
        icon: Users,
        color: "text-emerald-500",
        section: "interns",
      });
    }
    return items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [pendingSubs, enquiries, announcements, internships]);

  const unreadCount = pendingSubs.length + enquiries.filter((e) => e.status === "new").length;

  async function issueCertificate(internshipId: string) {
    const { data: result, error } = await supabase.rpc("issue_certificate", {
      p_internship_id: internshipId,
    });
    const res = result as any;
    if (error) return toast.error("Failed to issue certificate: " + error.message);
    if (res?.error) return toast.error(res.error);
    const code = res?.certificate_code ?? "issued";
    const now = res?.issued_at ?? new Date().toISOString();
    toast.success("Certificate issued: " + code);
    reload();
    const intern = internships.find((i) => i.id === internshipId);
    if (intern?.student?.email) {
      (async () => {
        try {
          const emailResult = await sendCertificateEmail({
            data: { internshipId },
          });
          if (emailResult?.error) toast.error("Email failed: " + emailResult.error);
          else toast.success("Certificate emailed to " + intern.student.email);
        } catch (emailErr: any) {
          toast.error("Email failed: " + (emailErr?.message ?? "Unknown error"));
        }
      })();
    }
  }

  const [revokeTarget, setRevokeTarget] = useState<{
    id: string;
    name: string;
    code: string;
  } | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revoking, setRevoking] = useState(false);

  async function revokeCertificate() {
    if (!revokeTarget) return;
    if (!revokeReason.trim()) return toast.error("Reason is required to revoke a certificate.");
    setRevoking(true);
    try {
      const { data: result, error } = await supabase.rpc("revoke_certificate", {
        p_internship_id: revokeTarget.id,
        p_reason: revokeReason.trim(),
      });
      const res = result as any;
      if (error) return toast.error("Failed to revoke: " + error.message);
      if (res?.error) return toast.error(res.error);
      toast.success("Certificate revoked for " + revokeTarget.name);
      setRevokeTarget(null);
      setRevokeReason("");
      reload();
    } catch (err: any) {
      toast.error("Revoke failed: " + (err?.message ?? "Unknown error"));
    } finally {
      setRevoking(false);
    }
  }

  const [reissueTarget, setReissueTarget] = useState<{ id: string; name: string } | null>(null);
  const [reissuing, setReissuing] = useState(false);

  async function reissueCertificate() {
    if (!reissueTarget) return;
    setReissuing(true);
    try {
      const { data: result, error } = await supabase.rpc("reissue_certificate", {
        p_internship_id: reissueTarget.id,
      });
      const res = result as any;
      if (error) return toast.error("Failed to reissue: " + error.message);
      if (res?.error) return toast.error(res.error);
      const code = res?.certificate_code ?? "reissued";
      toast.success("Certificate re-issued: " + code);
      setReissueTarget(null);
      reload();
    } catch (err: any) {
      toast.error("Reissue failed: " + (err?.message ?? "Unknown error"));
    } finally {
      setReissuing(false);
    }
  }

  async function handleSendOfferLetterEmail(intern: any) {
    if (!intern.student?.email) return toast.error("No email found for this intern");
    setSendingEmail(`ol-${intern.id}`);
    try {
      const result = await sendOfferLetterEmail({
        data: { internshipId: intern.id },
      });
      if (result?.error) toast.error("Email failed: " + result.error);
      else {
        toast.success("Offer letter emailed successfully");
        reload();
      }
    } catch (err: any) {
      toast.error("Email failed: " + (err?.message ?? "Unknown error"));
    } finally {
      setSendingEmail(null);
    }
  }

  async function handleSendCertificateEmail(intern: any) {
    if (!intern.student?.email) return toast.error("No email found for this intern");
    setSendingEmail(`cert-${intern.id}`);
    try {
      const result = await sendCertificateEmail({
        data: { internshipId: intern.id },
      });
      if (result?.error) toast.error("Email failed: " + result.error);
      else {
        toast.success("Certificate emailed successfully");
        reload();
      }
    } catch (err: any) {
      toast.error("Email failed: " + (err?.message ?? "Unknown error"));
    } finally {
      setSendingEmail(null);
    }
  }

  function removeStudent(studentId: string) {
    const student = profiles.find((profile) => profile.id === studentId);
    setConfirmState({
      title: "Remove student",
      description: (
        <span>
          Permanently delete <strong>{student?.full_name ?? "this student"}</strong> and their
          internship data? This action cannot be undone. Students with certificate payment or coupon
          records are protected and cannot be removed, so financial history is always retained.
        </span>
      ),
      action: async () => {
        const { data, error } = await (supabase as any).rpc("admin_remove_student", {
          p_student_id: studentId,
        });
        const result = data as { ok?: boolean; error?: string } | null;
        if (error) {
          toast.error("Failed to remove student: " + error.message);
          return;
        }
        if (!result?.ok) {
          toast.error(result?.error ?? "Student could not be removed.");
          return;
        }
        toast.success("Student removed");
        void reload();
      },
    });
  }

  async function runConfirmedAction() {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.action();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  async function approveFeedback(id: string) {
    const { error } = await (supabase as any)
      .from("feedback")
      .update({ status: "approved" })
      .eq("id", id);
    if (error) return toast.error("Failed to approve: " + error.message);
    toast.success("Feedback approved — now visible on homepage");
    reload();
  }

  async function rejectFeedback(id: string) {
    const { error } = await (supabase as any)
      .from("feedback")
      .update({ status: "rejected" })
      .eq("id", id);
    if (error) return toast.error("Failed to reject: " + error.message);
    toast.success("Feedback rejected");
    reload();
  }

  async function updateStatus(id: string, status: string) {
    const patch: any = { status };
    if (status === "completed") {
      patch.completed_at = new Date().toISOString();
      patch.progress_percent = 100;
    }
    const { data: updatedData, error } = await (supabase as any)
      .from("internships")
      .update(patch)
      .eq("id", id)
      .select("*, domain:domains(name,slug)")
      .single();
    if (error) return toast.error("Failed to update: " + error.message);
    toast.success(status === "active" ? "Approved - offer letter issued" : "Updated");
    reload();
    if (status === "active") {
      const ud: any = updatedData;
      const sp = profiles.find((p) => p.id === ud.student_id);
      (async () => {
        try {
          await uploadOfferLetterToStorage({
            studentId: ud.student_id,
            fullName: sp?.full_name ?? "Intern",
            domain: ud.domain?.name ?? "",
            domainSlug: ud.domain?.slug,
            internshipCode: ud.internship_code,
            offerCode: ud.offer_letter_code,
            startedAt: ud.started_at,
            duration: ud.duration,
          });
          toast.success("Offer letter PDF stored");
        } catch (err: any) {
          toast.error("Failed to store PDF: " + err.message);
        }
      })();
      if (sp?.email) {
        (async () => {
          try {
            const r = await sendOfferLetterEmail({
              data: { internshipId: id },
            });
            if (r?.error) toast.error("Email failed: " + r.error);
            else toast.success("Offer letter emailed to " + sp.email);
          } catch (e: any) {
            toast.error("Email failed: " + (e?.message ?? "Unknown error"));
          }
        })();
      }
    }
  }

  async function reviewSubmission(
    id: string,
    status: "approved" | "rejected" | "resubmit",
    fb: string,
  ) {
    const { error } = await (supabase as any)
      .from("submissions")
      .update({ status, feedback: fb || null, reviewed_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return toast.error("Failed to review: " + error.message);
    toast.success("Reviewed");
    reload();
  }

  async function handleProjectSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const title = fd.get("title") as string;
    const selectedDomains = fd.getAll("domain_ids").map(String).filter(Boolean);
    if (!title?.trim()) return toast.error("Title is required");
    if (selectedDomains.length === 0) return toast.error("Select at least one domain");
    const { data: proj, error } = await (supabase as any)
      .from("projects")
      .insert({
        title: title.trim(),
        description: (fd.get("description") as string)?.trim() || "",
        difficulty: fd.get("difficulty") as string,
        deadline: (fd.get("deadline") as string) || null,
        file_url: (fd.get("file_url") as string) || null,
      })
      .select()
      .single();
    if (error) return toast.error(error.message);
    const { error: de } = await (supabase as any)
      .from("project_domains")
      .insert(selectedDomains.map((did) => ({ project_id: proj.id, domain_id: did })));
    if (de) toast.error("Domain assignment failed: " + de.message);
    else toast.success("Project created");
    reload();
    (document.getElementById("proj-form") as HTMLFormElement)?.reset();
  }

  function deleteProject(id: string) {
    const project = projects.find((item) => item.id === id);
    setConfirmState({
      title: "Delete project",
      description: (
        <span>
          Delete <strong>{project?.title ?? "this project"}</strong>? Existing student submissions
          will remain in the database and may no longer resolve their project title.
        </span>
      ),
      action: async () => {
        const { error } = await (supabase as any).from("projects").delete().eq("id", id);
        if (error) {
          toast.error(error.message);
          return;
        }
        toast.success("Project deleted");
        void reload();
      },
    });
  }

  async function reviewProjectSubmission(id: string, status: "approved" | "rejected", fb: string) {
    const { error } = await (supabase as any)
      .from("project_submissions")
      .update({ status, feedback: fb || null, reviewed_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Submission " + status);
    reload();
  }

  async function handleAnnouncementSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const title = (fd.get("title") as string)?.trim();
    const body = (fd.get("body") as string)?.trim() || "";
    if (!title) return toast.error("Title is required");
    const { error } = await supabase
      .from("announcements")
      .insert({ title, body, created_by: routeCtx?.user?.id ?? null, active: true });
    if (error) return toast.error(error.message);
    toast.success("Announcement published");
    (e.currentTarget as HTMLFormElement).reset();
    reload();
  }

  function deleteAnnouncement(id: string) {
    const announcement = announcements.find((item) => item.id === id);
    setConfirmState({
      title: "Delete announcement",
      description: (
        <span>
          Delete <strong>{announcement?.title ?? "this announcement"}</strong>? This removes it from
          the student dashboard.
        </span>
      ),
      action: async () => {
        const { error } = await supabase.from("announcements").delete().eq("id", id);
        if (error) {
          toast.error(error.message);
          return;
        }
        toast.success("Announcement deleted");
        void reload();
      },
    });
  }

  async function toggleAnnouncement(id: string, active: boolean) {
    const { error } = await supabase.from("announcements").update({ active }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success(active ? "Announcement published" : "Announcement hidden");
    void reload();
  }

  async function updateEnquiryStatus(id: string, status: string) {
    const { error } = await supabase
      .from("enquiries")
      .update({ status, read_at: status === "read" ? new Date().toISOString() : null })
      .eq("id", id);
    if (error) return toast.error(error.message);
    reload();
  }

  function exportStudentsCSV() {
    const rows = filterByDate(enrichedStudents, (row) => row.created_at, dateRange).map((s) => ({
      name: s.full_name ?? "",
      email: s.email ?? "",
      phone: s.phone ?? "",
      college: s.college ?? "",
      department: s.department ?? "",
      year: s.year ?? "",
      internship_id: s.internship?.internship_code ?? "",
      domain: s.internship?.domain?.name ?? "",
      duration: s.internship?.duration ?? "",
      status: s.internship?.status ?? "no application",
      registered: s.created_at ?? "",
      linkedin: s.linkedin_url ?? "",
      github: s.github_url ?? "",
    }));
    downloadCsv(
      csvExportName("students", dateRange),
      buildCsv(
        [
          { key: "name", label: "Name" },
          { key: "email", label: "Email" },
          { key: "phone", label: "Phone" },
          { key: "college", label: "College" },
          { key: "department", label: "Department" },
          { key: "year", label: "Year" },
          { key: "internship_id", label: "Internship ID" },
          { key: "domain", label: "Domain" },
          { key: "duration", label: "Duration" },
          { key: "status", label: "Status" },
          { key: "registered", label: "Registered" },
          { key: "linkedin", label: "LinkedIn" },
          { key: "github", label: "GitHub" },
        ],
        rows,
      ),
    );
  }

  function exportInternshipsCSV() {
    const rows = filterByDate(internships, (row) => row.created_at, dateRange).map((i) => ({
      code: i.internship_code ?? "",
      student: i.student?.full_name ?? "",
      email: i.student?.email ?? "",
      domain: i.domain?.name ?? "",
      duration: i.duration ?? "",
      status: i.status ?? "",
      offer: i.offer_letter_code ?? "",
      certificate: i.certificate_code ?? "",
      started: i.started_at ?? "",
      created: i.created_at ?? "",
    }));
    downloadCsv(
      csvExportName("internships", dateRange),
      buildCsv(
        [
          { key: "code", label: "Internship ID" },
          { key: "student", label: "Student" },
          { key: "email", label: "Email" },
          { key: "domain", label: "Domain" },
          { key: "duration", label: "Duration" },
          { key: "status", label: "Status" },
          { key: "offer", label: "Offer Code" },
          { key: "certificate", label: "Certificate Code" },
          { key: "started", label: "Started" },
          { key: "created", label: "Created" },
        ],
        rows,
      ),
    );
  }

  function exportSubmissionsCSV() {
    const rows = filterByDate(submissions, (row) => row.submitted_at, dateRange).map((s) => ({
      code: s.internship?.internship_code ?? "",
      student: s.internship?.student?.full_name ?? "",
      task: s.task_no ?? "",
      status: s.status ?? "",
      submitted: s.submitted_at ?? "",
      reviewed: s.reviewed_at ?? "",
      feedback: s.feedback ?? "",
    }));
    downloadCsv(
      csvExportName("task-submissions", dateRange),
      buildCsv(
        [
          { key: "code", label: "Internship ID" },
          { key: "student", label: "Student" },
          { key: "task", label: "Task" },
          { key: "status", label: "Status" },
          { key: "submitted", label: "Submitted" },
          { key: "reviewed", label: "Reviewed" },
          { key: "feedback", label: "Feedback" },
        ],
        rows,
      ),
    );
  }

  function exportProjectSubmissionsCSV() {
    const rows = filterByDate(projectSubmissions, (row) => row.submitted_at, dateRange).map(
      (s) => ({
        project: s.project?.title ?? "",
        student: s.student?.full_name ?? "",
        email: s.student?.email ?? "",
        status: s.status ?? "",
        submitted: s.submitted_at ?? "",
        reviewed: s.reviewed_at ?? "",
        feedback: s.feedback ?? "",
      }),
    );
    downloadCsv(
      csvExportName("project-submissions", dateRange),
      buildCsv(
        [
          { key: "project", label: "Project" },
          { key: "student", label: "Student" },
          { key: "email", label: "Email" },
          { key: "status", label: "Status" },
          { key: "submitted", label: "Submitted" },
          { key: "reviewed", label: "Reviewed" },
          { key: "feedback", label: "Feedback" },
        ],
        rows,
      ),
    );
  }

  function exportCountryCSV(groups: AnalyticsGroup[] = countryGroups) {
    downloadCsv(
      csvExportName("country-analytics", dateRange),
      buildCsv(
        [
          { key: "country", label: "Country" },
          { key: "count", label: "Registrations" },
          { key: "percent", label: "Percent" },
          { key: "note", label: "Note" },
        ],
        groups.map((group) => ({
          country: group.isUnknown ? UNKNOWN_ANALYTICS_LABEL : group.name,
          count: group.count,
          percent: group.percent,
          note: group.isUnknown ? "No stored country value; not inferred" : "Stored value",
        })),
      ),
    );
  }

  function exportDiscoveryCSV(groups: AnalyticsGroup[] = discoveryGroups) {
    downloadCsv(
      csvExportName("discovery-analytics", dateRange),
      buildCsv(
        [
          { key: "source", label: "Discovery source" },
          { key: "count", label: "Registrations" },
          { key: "percent", label: "Percent" },
          { key: "note", label: "Note" },
        ],
        groups.map((group) => ({
          source: group.isUnknown ? UNKNOWN_ANALYTICS_LABEL : group.name,
          count: group.count,
          percent: group.percent,
          note: group.isUnknown ? "No stored discovery value; not inferred" : "Stored value",
        })),
      ),
    );
  }

  function exportEnquiriesCSV() {
    const rows = filterByDate(enquiries, (row) => row.created_at, dateRange).map((enquiry) => ({
      name: enquiry.name ?? "",
      email: enquiry.email ?? "",
      message: enquiry.message ?? "",
      status: enquiry.status ?? "",
      created: enquiry.created_at ?? "",
      read: enquiry.read_at ?? "",
    }));
    downloadCsv(
      csvExportName("enquiries", dateRange),
      buildCsv(
        [
          { key: "name", label: "Name" },
          { key: "email", label: "Email" },
          { key: "message", label: "Message" },
          { key: "status", label: "Status" },
          { key: "created", label: "Created" },
          { key: "read", label: "Read" },
        ],
        rows,
      ),
    );
  }

  function exportFeedbackCSV() {
    const rows = filterByDate(feedbackList, (row) => row.created_at, dateRange).map((item) => ({
      student: item.student?.full_name ?? "",
      email: item.student?.email ?? "",
      rating: item.rating ?? "",
      message: item.message ?? "",
      status: item.status ?? "",
      created: item.created_at ?? "",
    }));
    downloadCsv(
      csvExportName("feedback", dateRange),
      buildCsv(
        [
          { key: "student", label: "Student" },
          { key: "email", label: "Email" },
          { key: "rating", label: "Rating" },
          { key: "message", label: "Message" },
          { key: "status", label: "Status" },
          { key: "created", label: "Created" },
        ],
        rows,
      ),
    );
  }

  function exportProjectsCSV() {
    // Projects export is intentionally all-time (matches the Projects module,
    // which is not date-filtered). Labelled as all-time in the report card.
    const rows = projects.map((project) => ({
      title: project.title ?? "",
      difficulty: project.difficulty ?? "",
      deadline: project.deadline ?? "",
      active: project.active ? "Yes" : "No",
      created: project.created_at ?? "",
      domains: (project.project_domains ?? [])
        .map((entry: any) => entry?.domain?.name)
        .filter(Boolean)
        .join(", "),
    }));
    downloadCsv(
      csvExportName("projects", {
        ...dateRange,
        preset: "all",
        from: null,
        to: null,
        label: "All time",
      }),
      buildCsv(
        [
          { key: "title", label: "Project" },
          { key: "difficulty", label: "Difficulty" },
          { key: "deadline", label: "Deadline" },
          { key: "active", label: "Active" },
          { key: "created", label: "Created" },
          { key: "domains", label: "Domains" },
        ],
        rows,
      ),
    );
  }

  type EmailDeliveryState = "sent" | "failed" | "unknown" | "tracking_unavailable";

  function getEmailDeliveryState(args: {
    available: boolean;
    sent: unknown;
    sentAt: unknown;
    error: unknown;
    messageId: unknown;
  }): { state: EmailDeliveryState; label: string } {
    if (!args.available) return { state: "tracking_unavailable", label: "Tracking unavailable" };
    if (args.sent === true) return { state: "sent", label: "Sent" };
    const hasError = typeof args.error === "string" && args.error.trim().length > 0;
    const hasEvidence =
      hasError ||
      (typeof args.sentAt === "string" && args.sentAt.trim().length > 0) ||
      (typeof args.messageId === "string" && args.messageId.trim().length > 0);
    // Conservative: sent=false is the schema default for legacy rows too, so
    // without recorded evidence we cannot claim "never sent".
    if (hasError) return { state: "failed", label: "Failed" };
    if (hasEvidence) return { state: "unknown", label: "Unknown / Not recorded" };
    return { state: "unknown", label: "Unknown / Not recorded" };
  }

  function exportEmailCSV() {
    // Export is intentionally all-time/all loaded internships (labelled in UI).
    const rows = internships.map((intern) => {
      const offer = getEmailDeliveryState({
        available: emailTrackingAvailable,
        sent: intern.offer_letter_email_sent,
        sentAt: intern.offer_letter_email_sent_at,
        error: intern.offer_letter_email_error,
        messageId: intern.offer_letter_resend_message_id,
      });
      const cert = getEmailDeliveryState({
        available: emailTrackingAvailable,
        sent: intern.certificate_email_sent,
        sentAt: intern.certificate_email_sent_at,
        error: intern.certificate_email_error,
        messageId: intern.certificate_resend_message_id,
      });
      return {
        code: intern.internship_code ?? "",
        student: intern.student?.full_name ?? "",
        email: intern.student?.email ?? "",
        offer_status: offer.label,
        offer_time:
          offer.state === "sent"
            ? (intern.offer_letter_email_sent_at ?? "")
            : (intern.offer_letter_email_sent_at ?? ""),
        offer_error:
          typeof intern.offer_letter_email_error === "string"
            ? intern.offer_letter_email_error
            : "",
        certificate_status: cert.label,
        certificate_time:
          cert.state === "sent"
            ? (intern.certificate_email_sent_at ?? "")
            : (intern.certificate_email_sent_at ?? ""),
        certificate_error:
          typeof intern.certificate_email_error === "string" ? intern.certificate_email_error : "",
      };
    });
    downloadCsv(
      csvExportName("email-delivery-status", dateRange),
      buildCsv(
        [
          { key: "code", label: "Internship ID" },
          { key: "student", label: "Student" },
          { key: "email", label: "Email" },
          { key: "offer_status", label: "Offer email status" },
          { key: "offer_time", label: "Offer email time" },
          { key: "offer_error", label: "Offer email error" },
          { key: "certificate_status", label: "Certificate email status" },
          { key: "certificate_time", label: "Certificate email time" },
          { key: "certificate_error", label: "Certificate email error" },
        ],
        rows,
      ),
    );
  }

  if (checking) {
    return (
      <div id="admin-root" className={isDark ? "dark" : "admin-light"}>
        <div className="min-h-screen bg-(--admin-page) p-4 lg:p-8">
          <DashboardSkeleton />
        </div>
      </div>
    );
  }

  if (accessError) {
    return (
      <div id="admin-root" className={isDark ? "dark" : "admin-light"}>
        <div className="min-h-screen bg-(--admin-page)">
          <AccessErrorState message={accessError} onRetry={() => window.location.reload()} />
        </div>
      </div>
    );
  }

  if (!isAdmin || !serverVerified) return null;

  const now = new Date();
  const dayStr = now.toLocaleDateString("en-US", { weekday: "long" });
  const timeStr = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });

  const activeItem = NAV_ITEMS.find((item) => item.id === activeSection);
  const activeGroup = NAV_GROUPS.find((group) =>
    group.items.some((item) => item.id === activeSection),
  );
  const searchQuery = globalSearch.trim().toLowerCase();
  const globalSearchResults: Array<{
    id: string;
    label: string;
    description: string;
    section: Section;
    searchValue?: string;
  }> = [];

  if (searchQuery) {
    for (const item of NAV_ITEMS) {
      if (item.label.toLowerCase().includes(searchQuery)) {
        globalSearchResults.push({
          id: `nav-${item.id}`,
          label: item.label,
          description: activeGroup?.label ?? "Admin section",
          section: item.id,
        });
      }
    }
    for (const profile of profiles) {
      if (globalSearchResults.length >= 9) break;
      const haystack =
        `${profile.full_name ?? ""} ${profile.email ?? ""} ${profile.college ?? ""}`.toLowerCase();
      if (haystack.includes(searchQuery)) {
        globalSearchResults.push({
          id: `profile-${profile.id}`,
          label: profile.full_name ?? profile.email ?? "Student",
          description: profile.email ?? "Student profile",
          section: "interns",
          searchValue: profile.full_name ?? profile.email ?? "",
        });
      }
    }
    for (const internship of internships) {
      if (globalSearchResults.length >= 12) break;
      const haystack =
        `${internship.internship_code ?? ""} ${internship.student?.full_name ?? ""} ${internship.domain?.name ?? ""}`.toLowerCase();
      if (haystack.includes(searchQuery)) {
        globalSearchResults.push({
          id: `internship-${internship.id}`,
          label: internship.internship_code ?? "Internship",
          description: `${internship.student?.full_name ?? "Student"} · ${internship.domain?.name ?? "No domain"}`,
          section: "applications",
        });
      }
    }
  }

  function SidebarContent({ collapsed = false }: { collapsed?: boolean }) {
    return (
      <div className="flex h-full flex-col">
        <div
          className={`flex h-16 shrink-0 items-center border-b border-(--admin-sidebar-border) ${collapsed ? "justify-center px-2" : "px-4"}`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white shadow-[0_6px_16px_-8px_rgba(37,99,235,0.8)]">
              YR
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-sm font-bold tracking-tight text-(--admin-text)">
                  YR NOVATECH
                </div>
                <div className="truncate text-[10px] uppercase tracking-[0.16em] text-(--admin-text-muted)">
                  Admin Console
                </div>
              </div>
            )}
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-2.5" aria-label="Admin sections">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <div className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-(--admin-text-muted)">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const count = item.badgeKey ? (badgeCounts[item.badgeKey] ?? 0) : 0;
                  const selected = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => {
                        setActiveSection(item.id);
                        setMobileSidebarOpen(false);
                      }}
                      className={`group relative flex w-full items-center rounded-lg text-[13px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                        collapsed ? "justify-center px-2 py-2.5" : "gap-2.5 px-2.5 py-2"
                      } ${
                        selected
                          ? "bg-(--admin-nav-active-bg) font-semibold text-(--admin-nav-active-text)"
                          : "font-medium text-(--admin-text-secondary) hover:bg-(--admin-nav-hover-bg) hover:text-(--admin-text)"
                      }`}
                    >
                      {selected && !collapsed && (
                        <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r-full bg-blue-600" />
                      )}
                      <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {!collapsed && (
                        <span className="flex-1 truncate text-left">{item.label}</span>
                      )}
                      {!collapsed && count > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[10px] font-semibold text-white">
                          {count > 99 ? "99+" : count}
                        </span>
                      )}
                      {collapsed && count > 0 && (
                        <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-(--admin-sidebar-border) p-2.5">
          <button
            type="button"
            onClick={() => supabase.auth.signOut().then(() => navigate({ to: "/auth" }))}
            title={collapsed ? "Sign out" : undefined}
            className={`flex w-full items-center rounded-lg text-[13px] font-medium text-(--admin-text-secondary) transition-colors hover:bg-red-50 hover:text-red-600 ${
              collapsed ? "justify-center px-2 py-2.5" : "gap-2.5 px-2.5 py-2"
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </div>
    );
  }

  const currentUserName = routeCtx?.user?.email?.split("@")[0] ?? "Admin";

  return (
    <div id="admin-root" className={isDark ? "dark" : "admin-light"}>
      <div className="flex h-screen overflow-hidden bg-(--admin-page)">
        <aside
          className={`hidden shrink-0 border-r border-(--admin-sidebar-border) bg-(--admin-sidebar) transition-[width] duration-200 lg:flex lg:flex-col ${
            sidebarCollapsed ? "w-[72px]" : "w-[248px]"
          }`}
        >
          <SidebarContent collapsed={sidebarCollapsed} />
        </aside>

        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent
            side="left"
            className="w-[280px] border-r border-(--admin-sidebar-border) bg-(--admin-sidebar) p-0"
          >
            <SheetTitle className="sr-only">Admin navigation</SheetTitle>
            <SidebarContent />
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="flex h-16 shrink-0 items-center gap-2 border-b border-(--admin-header-border) bg-(--admin-header) px-3 backdrop-blur-md sm:gap-3 sm:px-4 lg:px-6">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="rounded-lg p-2 text-(--admin-text-secondary) transition-colors hover:bg-(--admin-nav-hover-bg) lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setSidebarCollapsed((value) => !value)}
              className="hidden rounded-lg p-2 text-(--admin-text-secondary) transition-colors hover:bg-(--admin-nav-hover-bg) lg:inline-flex"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-5 w-5" />
              ) : (
                <PanelLeftClose className="h-5 w-5" />
              )}
            </button>

            <div className="relative min-w-0 max-w-lg flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-(--admin-text-muted)" />
              <input
                value={globalSearch}
                onChange={(event) => setGlobalSearch(event.target.value)}
                onFocus={() => setGlobalSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setGlobalSearchFocused(false), 150)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setGlobalSearch("");
                }}
                placeholder="Search sections, students, internships…"
                aria-label="Global admin search"
                className="h-9 w-full rounded-lg border border-(--admin-input-border) bg-(--admin-input) pl-9 pr-9 text-sm text-(--admin-text) placeholder-(--admin-input-placeholder) shadow-[0_1px_2px_rgba(15,23,42,0.03)] outline-none transition focus:border-blue-300 focus:ring-2 focus:ring-blue-500/15"
              />
              {globalSearch && (
                <button
                  type="button"
                  onClick={() => setGlobalSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-(--admin-text-muted) hover:text-(--admin-text)"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}

              {globalSearchFocused && searchQuery && (
                <div className="absolute left-0 right-0 top-11 z-50 max-h-[360px] overflow-y-auto rounded-xl border border-(--admin-card-border) bg-(--admin-card) p-1.5 shadow-[0_18px_50px_-18px_rgba(15,23,42,0.35)]">
                  {globalSearchResults.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-(--admin-text-muted)">
                      No matching sections, students, or internships.
                    </div>
                  ) : (
                    globalSearchResults.map((result) => (
                      <button
                        key={result.id}
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setActiveSection(result.section);
                          if (result.searchValue) setSearchTerm(result.searchValue);
                          setGlobalSearch("");
                          setGlobalSearchFocused(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-(--admin-nav-hover-bg)"
                      >
                        <Search className="h-3.5 w-3.5 shrink-0 text-(--admin-text-muted)" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-(--admin-text)">
                            {result.label}
                          </span>
                          <span className="block truncate text-[11px] text-(--admin-text-muted)">
                            {result.description}
                          </span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-(--admin-text-muted)" />
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="hidden xl:block">
              <DateRangeFilter
                preset={datePreset}
                customFrom={customFrom}
                customTo={customTo}
                range={dateRange}
                onPresetChange={setDatePreset}
                onCustomFromChange={setCustomFrom}
                onCustomToChange={setCustomTo}
              />
            </div>

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                className="rounded-lg p-2 text-(--admin-text-secondary) transition-colors hover:bg-(--admin-nav-hover-bg)"
                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              >
                {isDark ? (
                  <Sun className="h-5 w-5 text-amber-500" />
                ) : (
                  <Moon className="h-5 w-5 text-slate-500" />
                )}
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="relative rounded-lg p-2 text-(--admin-text-secondary) transition-colors hover:bg-(--admin-nav-hover-bg)"
                    aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ""}`}
                  >
                    <Bell className="h-5 w-5" />
                    {unreadCount > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white ring-2 ring-(--admin-header)">
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="max-h-[420px] w-[340px] overflow-y-auto border-(--admin-card-border) bg-(--admin-card) p-0"
                >
                  <DropdownMenuLabel className="flex items-center justify-between gap-3 border-b border-(--admin-card-border) px-4 py-3">
                    <span className="text-sm font-semibold text-(--admin-text)">Notifications</span>
                    <span className="text-[10px] font-medium text-(--admin-text-muted)">
                      {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
                    </span>
                  </DropdownMenuLabel>
                  {notifications.length === 0 ? (
                    <div className="px-4 py-10 text-center">
                      <Bell className="mx-auto h-6 w-6 text-(--admin-text-muted)" />
                      <p className="mt-2 text-xs text-(--admin-text-muted)">
                        No notifications yet.
                      </p>
                    </div>
                  ) : (
                    notifications.slice(0, 20).map((n) => (
                      <DropdownMenuItem
                        key={n.id}
                        className="flex cursor-pointer items-start gap-3 rounded-none border-b border-(--admin-card-border) px-4 py-3 last:border-0 focus:bg-(--admin-nav-hover-bg)"
                        onClick={() => {
                          if (n.section) setActiveSection(n.section);
                        }}
                      >
                        <n.icon
                          className={`mt-0.5 h-4 w-4 shrink-0 ${n.color}`}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold text-(--admin-text)">
                            {n.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-(--admin-text-muted)">
                            {n.description}
                          </span>
                          <span className="mt-1 block text-[10px] text-(--admin-text-muted)">
                            {formatRelative(n.timestamp)}
                          </span>
                        </span>
                      </DropdownMenuItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex items-center gap-2 rounded-lg p-1.5 pl-2.5 transition-colors hover:bg-(--admin-nav-hover-bg)"
                    aria-label="Admin profile menu"
                  >
                    <span className="hidden text-right sm:block">
                      <span className="block max-w-[140px] truncate text-xs font-semibold text-(--admin-text)">
                        {currentUserName}
                      </span>
                      <span className="block text-[10px] text-(--admin-text-muted)">
                        Administrator
                      </span>
                    </span>
                    <Avatar className="h-8 w-8 ring-2 ring-blue-100">
                      <AvatarFallback className="bg-blue-600 text-xs font-semibold text-white">
                        {getInitials(currentUserName).slice(0, 2).toUpperCase() || "AD"}
                      </AvatarFallback>
                    </Avatar>
                    <ChevronDown className="hidden h-3.5 w-3.5 text-(--admin-text-muted) sm:block" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-56 border-(--admin-card-border) bg-(--admin-card)"
                >
                  <DropdownMenuLabel>
                    <span className="block text-xs font-semibold text-(--admin-text)">
                      {currentUserName}
                    </span>
                    <span className="block text-[11px] font-normal text-(--admin-text-muted)">
                      {routeCtx?.user?.email ?? "System Administrator"}
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setActiveSection("settings")}>
                    <Settings className="mr-2 h-4 w-4" /> Admin settings
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setActiveSection("reports")}>
                    <FileSpreadsheet className="mr-2 h-4 w-4" /> Reports & exports
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-red-600 focus:bg-red-50 focus:text-red-700"
                    onClick={() => supabase.auth.signOut().then(() => navigate({ to: "/auth" }))}
                  >
                    <LogOut className="mr-2 h-4 w-4" /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1600px] px-4 py-5 lg:px-6 lg:py-6">
              <nav
                aria-label="Breadcrumb"
                className="mb-4 flex items-center gap-1.5 text-[11px] text-(--admin-text-muted)"
              >
                <span>Admin</span>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
                {activeGroup && <span>{activeGroup.label}</span>}
                {activeGroup && <ChevronRight className="h-3 w-3" aria-hidden="true" />}
                <span className="font-medium text-(--admin-text-secondary)">
                  {activeItem?.label ?? "Overview"}
                </span>
              </nav>

              {Object.values(sectionErrors).some((entry) => entry.error) && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2 text-sm text-red-700">
                    <TriangleAlert className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      Some sections could not load:{" "}
                      {Object.entries(sectionErrors)
                        .filter(([, entry]) => entry.error)
                        .map(([key]) => key)
                        .join(", ")}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 shrink-0 text-xs text-red-700 hover:bg-red-100 hover:text-red-800"
                    onClick={() => reload()}
                  >
                    <RotateCw className="mr-1 h-3 w-3" /> Retry all
                  </Button>
                </div>
              )}

              {!hasLoaded ? (
                <DashboardSkeleton />
              ) : (
                <>
                  {/* ============ DASHBOARD ============ */}
                  {activeSection === "dashboard" && (
                    <div className="space-y-5">
                      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                        <div>
                          <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
                            Overview
                          </h1>
                          <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
                            Welcome back. Every metric below is calculated from stored database
                            records for the selected date range.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <DateRangeFilter
                            preset={datePreset}
                            customFrom={customFrom}
                            customTo={customTo}
                            range={dateRange}
                            onPresetChange={setDatePreset}
                            onCustomFromChange={setCustomFrom}
                            onCustomToChange={setCustomTo}
                          />
                          <div className="hidden items-center gap-2 rounded-lg border border-(--admin-card-border) bg-(--admin-card) px-3 py-2 text-[11px] text-(--admin-text-muted) sm:flex">
                            <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                            <span>
                              {dayStr}, {timeStr}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
                        <StatCard
                          label="Students registered"
                          value={profilesInRange.length}
                          hint={dateRange.label}
                          icon={Users}
                          tone="blue"
                          onClick={() => setActiveSection("interns")}
                        />
                        <StatCard
                          label="Interns"
                          value={totalInterns}
                          hint={`${internshipsInRange.length} applications`}
                          icon={GraduationCap}
                          tone="cyan"
                          onClick={() => setActiveSection("interns")}
                        />
                        <StatCard
                          label="Active interns"
                          value={activeCount}
                          hint={`${completedCount} completed`}
                          icon={BookOpen}
                          tone="emerald"
                          onClick={() => setActiveSection("interns")}
                        />
                        <StatCard
                          label="Pending applications"
                          value={pendingApps}
                          hint="Awaiting approval"
                          icon={ClipboardList}
                          tone="amber"
                          onClick={() => setActiveSection("applications")}
                        />
                        <StatCard
                          label="Completed internships"
                          value={completedCount}
                          hint={`${completionRate}% of applications`}
                          icon={CheckCircle}
                          tone="blue"
                          onClick={() => setActiveSection("interns")}
                        />
                        <StatCard
                          label="Certificates issued"
                          value={certsIssued}
                          hint="In selected range"
                          icon={Award}
                          tone="violet"
                          onClick={() => setActiveSection("certificates")}
                        />
                        <StatCard
                          label="Task reviews pending"
                          value={pendingSubsInRange.length}
                          hint="Needs admin action"
                          icon={Upload}
                          tone="amber"
                          onClick={() => setActiveSection("tasks")}
                        />
                        <StatCard
                          label="Project reviews pending"
                          value={pendingProjectSubsInRange.length}
                          hint="Needs admin action"
                          icon={FolderKanban}
                          tone="amber"
                          onClick={() => setActiveSection("submissions")}
                        />
                        <StatCard
                          label="New enquiries"
                          value={openEnquiries}
                          hint="Unread in range"
                          icon={Inbox}
                          tone="blue"
                          onClick={() => setActiveSection("enquiries")}
                        />
                        <StatCard
                          label="Approved feedback"
                          value={approvedFeedback}
                          hint={`${feedbackInRange.length} submitted`}
                          icon={Star}
                          tone="emerald"
                          onClick={() => setActiveSection("feedback")}
                        />
                        <StatCard
                          label="Countries reported"
                          value={knownCountryCount}
                          hint={`${countryGroups.find((group) => group.isUnknown)?.count ?? 0} unknown`}
                          icon={Globe2}
                          tone="violet"
                          onClick={() => setActiveSection("country")}
                        />
                        <StatCard
                          label="Discovery sources"
                          value={knownDiscoveryCount}
                          hint={`${discoveryGroups.find((group) => group.isUnknown)?.count ?? 0} unknown`}
                          icon={Compass}
                          tone="cyan"
                          onClick={() => setActiveSection("discovery")}
                        />
                      </div>

                      <div className="grid gap-4 lg:grid-cols-3">
                        <SectionCard
                          className="lg:col-span-2"
                          title="Registration and application trend"
                          description={`Stored profiles and internships, ${dateRange.label.toLowerCase()}.`}
                          actions={
                            <span className="rounded-md bg-(--admin-badge-bg) px-2 py-1 text-[11px] text-(--admin-text-muted)">
                              {dateRange.label}
                            </span>
                          }
                        >
                          {registrationData.every((point) => point.count === 0) &&
                          internshipTrendData.every((point) => point.count === 0) ? (
                            <EmptyState
                              icon={TrendingUp}
                              title="No registrations or applications in this range"
                              description="Choose a wider date range to see trend data."
                              compact
                            />
                          ) : (
                            <div role="img" aria-label="Registration and application trend chart">
                              <ResponsiveContainer width="100%" height={280}>
                                <LineChart
                                  data={registrationData.map((point, index) => ({
                                    label: point.label,
                                    registrations: point.count,
                                    applications: internshipTrendData[index]?.count ?? 0,
                                    submissions: submissionTrendData[index]?.count ?? 0,
                                  }))}
                                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                                >
                                  <CartesianGrid
                                    strokeDasharray="3 3"
                                    stroke={
                                      isDark ? "rgba(255,255,255,0.07)" : "rgba(15,23,42,0.07)"
                                    }
                                    vertical={false}
                                  />
                                  <XAxis
                                    dataKey="label"
                                    stroke={isDark ? "rgba(255,255,255,0.45)" : "#64748b"}
                                    fontSize={11}
                                    tickLine={false}
                                    axisLine={false}
                                  />
                                  <YAxis
                                    stroke={isDark ? "rgba(255,255,255,0.45)" : "#64748b"}
                                    fontSize={11}
                                    tickLine={false}
                                    axisLine={false}
                                    allowDecimals={false}
                                  />
                                  <ChartTooltip
                                    contentStyle={{
                                      backgroundColor: isDark ? "#0f172a" : "#ffffff",
                                      border: `1px solid ${isDark ? "rgba(255,255,255,0.12)" : "#e6eaf0"}`,
                                      borderRadius: "10px",
                                      fontSize: "12px",
                                      color: isDark ? "#f8fafc" : "#111827",
                                      boxShadow: "0 12px 32px -16px rgba(15,23,42,0.28)",
                                    }}
                                  />
                                  <Line
                                    type="monotone"
                                    dataKey="registrations"
                                    name="Registrations"
                                    stroke="#2563eb"
                                    strokeWidth={2.5}
                                    dot={false}
                                    activeDot={{ r: 5 }}
                                  />
                                  <Line
                                    type="monotone"
                                    dataKey="applications"
                                    name="Applications"
                                    stroke="#0891b2"
                                    strokeWidth={2.5}
                                    dot={false}
                                    activeDot={{ r: 5 }}
                                  />
                                  <Line
                                    type="monotone"
                                    dataKey="submissions"
                                    name="Task submissions"
                                    stroke="#7c3aed"
                                    strokeWidth={2}
                                    strokeDasharray="5 4"
                                    dot={false}
                                    activeDot={{ r: 4 }}
                                  />
                                </LineChart>
                              </ResponsiveContainer>
                              <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-(--admin-text-muted)">
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 rounded-full bg-blue-600" />{" "}
                                  Registrations
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 rounded-full bg-cyan-600" /> Applications
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 rounded-full bg-violet-600" /> Task
                                  submissions
                                </span>
                              </div>
                            </div>
                          )}
                        </SectionCard>

                        <SectionCard
                          title="Internship status"
                          description="Stored lifecycle status in the selected range."
                        >
                          {internshipsInRange.length === 0 ? (
                            <EmptyState
                              icon={Activity}
                              title="No internships in this range"
                              description="Change the date range to inspect other periods."
                              compact
                            />
                          ) : (
                            <div
                              className="relative"
                              role="img"
                              aria-label="Internship status distribution chart"
                            >
                              <ResponsiveContainer width="100%" height={210}>
                                <PieChart>
                                  <Pie
                                    data={completionData}
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={58}
                                    outerRadius={82}
                                    paddingAngle={3}
                                    dataKey="value"
                                    stroke="none"
                                  >
                                    {completionData.map((entry) => (
                                      <Cell key={entry.name} fill={entry.color} />
                                    ))}
                                  </Pie>
                                  <ChartTooltip
                                    contentStyle={{
                                      backgroundColor: isDark ? "#0f172a" : "#ffffff",
                                      border: `1px solid ${isDark ? "rgba(255,255,255,0.12)" : "#e6eaf0"}`,
                                      borderRadius: "10px",
                                      fontSize: "12px",
                                      color: isDark ? "#f8fafc" : "#111827",
                                    }}
                                  />
                                </PieChart>
                              </ResponsiveContainer>
                              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center">
                                <div>
                                  <div className="text-2xl font-bold text-(--admin-text)">
                                    {completionRate}%
                                  </div>
                                  <div className="text-[10px] text-(--admin-text-muted)">
                                    completion rate
                                  </div>
                                </div>
                              </div>
                              <div className="mt-3 grid grid-cols-2 gap-2">
                                {completionData.map((entry) => (
                                  <div key={entry.name} className="flex items-center gap-2 text-xs">
                                    <span
                                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: entry.color }}
                                    />
                                    <span className="truncate text-(--admin-text-secondary)">
                                      {entry.name}
                                    </span>
                                    <span className="ml-auto font-medium text-(--admin-text)">
                                      {entry.value}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </SectionCard>
                      </div>

                      <div className="grid gap-4 lg:grid-cols-2">
                        <SectionCard
                          title="Students by domain"
                          description="Applications in the selected range."
                        >
                          {domainData.length === 0 ? (
                            <EmptyState
                              icon={BarChart3}
                              title="No domain data in this range"
                              description="Applications will appear once records exist."
                              compact
                            />
                          ) : (
                            <div role="img" aria-label="Students by domain chart">
                              <ResponsiveContainer width="100%" height={260}>
                                <BarChart
                                  data={domainData}
                                  margin={{ top: 4, right: 8, left: -18, bottom: 0 }}
                                  barCategoryGap="22%"
                                >
                                  <CartesianGrid
                                    strokeDasharray="3 3"
                                    stroke={
                                      isDark ? "rgba(255,255,255,0.07)" : "rgba(15,23,42,0.07)"
                                    }
                                    vertical={false}
                                  />
                                  <XAxis
                                    dataKey="name"
                                    stroke={isDark ? "rgba(255,255,255,0.45)" : "#64748b"}
                                    fontSize={10}
                                    tickLine={false}
                                    interval={0}
                                  />
                                  <YAxis
                                    stroke={isDark ? "rgba(255,255,255,0.45)" : "#64748b"}
                                    fontSize={11}
                                    tickLine={false}
                                    axisLine={false}
                                    allowDecimals={false}
                                  />
                                  <ChartTooltip
                                    contentStyle={{
                                      backgroundColor: isDark ? "#0f172a" : "#ffffff",
                                      border: `1px solid ${isDark ? "rgba(255,255,255,0.12)" : "#e6eaf0"}`,
                                      borderRadius: "10px",
                                      fontSize: "12px",
                                      color: isDark ? "#f8fafc" : "#111827",
                                    }}
                                  />
                                  <Bar dataKey="count" name="Students" radius={[6, 6, 0, 0]}>
                                    {domainData.map((entry, index) => (
                                      <Cell
                                        key={entry.fullName}
                                        fill={DOMAIN_COLORS[index % DOMAIN_COLORS.length]}
                                      />
                                    ))}
                                  </Bar>
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          )}
                        </SectionCard>

                        <SectionCard
                          title="Pending actions"
                          description="Work that needs an administrator decision."
                          bodyClassName="p-0"
                        >
                          <div className="divide-y divide-(--admin-card-border)">
                            {[
                              {
                                label: "Applications awaiting approval",
                                count: pendingApps,
                                section: "applications" as Section,
                                icon: ClipboardList,
                              },
                              {
                                label: "Task submissions awaiting review",
                                count: pendingSubs.length,
                                section: "tasks" as Section,
                                icon: Upload,
                              },
                              {
                                label: "Project submissions awaiting review",
                                count: pendingProjectSubs.length,
                                section: "submissions" as Section,
                                icon: FolderKanban,
                              },
                              {
                                label: "Unread enquiries",
                                count: enquiries.filter((item) => item.status === "new").length,
                                section: "enquiries" as Section,
                                icon: Inbox,
                              },
                            ].map((item) => (
                              <button
                                key={item.label}
                                type="button"
                                onClick={() => setActiveSection(item.section)}
                                className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-(--admin-table-hover)"
                              >
                                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-(--admin-badge-bg) text-(--admin-text-secondary)">
                                  <item.icon className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <span className="flex-1 text-xs font-medium text-(--admin-text-secondary)">
                                  {item.label}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${item.count > 0 ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200" : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"}`}
                                >
                                  {item.count}
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 text-(--admin-text-muted)" />
                              </button>
                            ))}
                          </div>
                        </SectionCard>
                      </div>

                      <SectionCard
                        title="Recent interns"
                        description="Latest applications in the selected range."
                        bodyClassName="p-0"
                        actions={
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            onClick={() => setActiveSection("interns")}
                          >
                            View all
                          </Button>
                        }
                      >
                        {recentInterns.length === 0 ? (
                          <div className="p-5">
                            <EmptyState
                              icon={Users}
                              title="No interns in this range"
                              description="Adjust the date range or wait for new applications."
                              compact
                            />
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[760px] text-sm">
                              <thead>
                                <tr className="border-b border-(--admin-card-border)">
                                  {[
                                    "Student",
                                    "Internship ID",
                                    "Domain",
                                    "Duration",
                                    "Status",
                                    "Progress",
                                  ].map((label) => (
                                    <th
                                      key={label}
                                      className="px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-(--admin-text-muted)"
                                    >
                                      {label}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {recentInterns.map((intern) => {
                                  const student = intern.student;
                                  const approved =
                                    approvedRequiredCountByInternship.get(intern.id) ?? 0;
                                  const required =
                                    requiredCountByInternship.get(intern.id) ??
                                    getRequiredTaskCount(intern.domain?.slug, intern.duration);
                                  const progress =
                                    required > 0
                                      ? Math.min(100, Math.round((approved / required) * 100))
                                      : 0;
                                  const displayStatus =
                                    displayStatusByInternship.get(intern.id) ?? intern.status;
                                  return (
                                    <tr
                                      key={intern.id}
                                      className="border-b border-(--admin-card-border) transition-colors last:border-0 hover:bg-(--admin-table-hover)"
                                    >
                                      <td className="px-4 py-3">
                                        <div className="flex items-center gap-2.5">
                                          <Avatar className="h-8 w-8">
                                            <AvatarFallback className="bg-blue-50 text-xs font-semibold text-blue-700">
                                              {getInitials(student?.full_name)}
                                            </AvatarFallback>
                                          </Avatar>
                                          <div className="min-w-0">
                                            <div className="truncate text-xs font-semibold text-(--admin-text)">
                                              {student?.full_name ?? "Student"}
                                            </div>
                                            <div className="truncate text-[11px] text-(--admin-text-muted)">
                                              {student?.email ?? "—"}
                                            </div>
                                          </div>
                                        </div>
                                      </td>
                                      <td className="px-4 py-3 font-mono text-[11px] text-(--admin-text-secondary)">
                                        {intern.internship_code ?? "—"}
                                      </td>
                                      <td className="px-4 py-3 text-xs text-(--admin-text-secondary)">
                                        {intern.domain?.name ?? "—"}
                                      </td>
                                      <td className="px-4 py-3 text-xs text-(--admin-text-secondary)">
                                        {intern.duration ?? "—"}
                                      </td>
                                      <td className="px-4 py-3">
                                        <StatusBadge
                                          status={displayStatus}
                                          label={internshipStatusLabel(displayStatus)}
                                        />
                                      </td>
                                      <td className="px-4 py-3">
                                        <div className="flex items-center gap-2">
                                          <Progress
                                            value={progress}
                                            className="h-1.5 w-20 bg-(--admin-progress-bg)"
                                          />
                                          <span className="text-[11px] text-(--admin-text-muted)">
                                            {approved}/{required}
                                          </span>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </SectionCard>
                    </div>
                  )}

                  {/* ============ INTERNS ============ */}
                  {activeSection === "interns" && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <h2 className="text-lg font-semibold text-(--admin-text)">
                          Student Directory ({enrichedStudents.length})
                        </h2>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => reload()}
                          className="ml-auto border-(--admin-input-border) text-(--admin-text-secondary) hover:bg-(--admin-nav-hover-bg)"
                        >
                          <RotateCw className="h-3 w-3 mr-1" /> Refresh
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={exportStudentsCSV}
                          className="border-(--admin-input-border) text-(--admin-text-secondary) hover:bg-(--admin-nav-hover-bg)"
                        >
                          <Download className="h-3 w-3 mr-1" /> Export CSV
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="relative flex-1 min-w-[200px]">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-(--admin-text-muted)" />
                          <input
                            placeholder="Search by name, email, ID, domain..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full h-9 rounded-lg border border-(--admin-input-border) bg-(--admin-select-bg) pl-9 pr-4 text-sm text-(--admin-text) placeholder-(--admin-text-muted) focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                          />
                          {searchTerm && (
                            <button
                              onClick={() => setSearchTerm("")}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-(--admin-text-muted) hover:text-(--admin-text)"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <select
                          value={filterDomain}
                          onChange={(e) => setFilterDomain(e.target.value)}
                          className="h-9 rounded-lg border border-(--admin-input-border) bg-(--admin-select-bg) px-3 text-sm text-(--admin-text)"
                        >
                          <option value="all">All Domains</option>
                          {domains.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={filterStatus}
                          onChange={(e) => setFilterStatus(e.target.value)}
                          className="h-9 rounded-lg border border-(--admin-input-border) bg-(--admin-select-bg) px-3 text-sm text-(--admin-text)"
                        >
                          <option value="all">All Status</option>
                          <option value="pending">Pending</option>
                          <option value="active">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                        <select
                          value={filterDuration}
                          onChange={(e) => setFilterDuration(e.target.value)}
                          className="h-9 rounded-lg border border-(--admin-input-border) bg-(--admin-select-bg) px-3 text-sm text-(--admin-text)"
                        >
                          <option value="all">All Durations</option>
                          <option value="1 Month">1 Month</option>
                          <option value="2 Months">2 Months</option>
                          <option value="3 Months">3 Months</option>
                        </select>
                        {(searchTerm ||
                          filterDomain !== "all" ||
                          filterStatus !== "all" ||
                          filterDuration !== "all") && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-9 px-3 text-xs text-(--admin-text-secondary) hover:bg-(--admin-nav-hover-bg)"
                            onClick={() => {
                              setSearchTerm("");
                              setFilterDomain("all");
                              setFilterStatus("all");
                              setFilterDuration("all");
                            }}
                          >
                            <X className="h-3 w-3 mr-1" /> Clear Filters
                          </Button>
                        )}
                      </div>
                      <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-(--admin-card-border)">
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Photo
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Name
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  ID
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Email
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  College
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Domain
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Duration
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Status
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Progress
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Actions
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {studentsPaged.paged.map((s) => {
                                const i = s.internship;
                                const ta = i ? approvedRequiredCountByInternship.get(i.id) ?? 0 : 0;
                                const tt = i ? requiredCountByInternship.get(i.id) ?? 0 : 0;
                                const displayStatus = i
                                  ? displayStatusByInternship.get(i.id) ?? i.status
                                  : "none";
                                const pr = tt > 0 ? Math.round((ta / tt) * 100) : 0;
                                return (
                                  <tr
                                    key={s.id}
                                    className="border-b border-(--admin-card-border) hover:bg-(--admin-table-hover)"
                                  >
                                    <td className="py-3 px-3">
                                      <LazyAvatar
                                        profileId={s.id}
                                        name={s.full_name}
                                        src={profilePhotos[s.id] ?? null}
                                        onReveal={revealPhoto}
                                      />
                                    </td>
                                    <td className="py-3 px-3 text-(--admin-text) font-medium whitespace-nowrap">
                                      {s.full_name ?? "-"}
                                    </td>
                                    <td className="py-3 px-3 font-mono text-xs text-(--admin-text-secondary)">
                                      {i?.internship_code ?? "-"}
                                    </td>
                                    <td className="py-3 px-3 text-xs text-(--admin-text-secondary) max-w-[120px] truncate">
                                      {s.email}
                                    </td>
                                    <td className="py-3 px-3 text-xs text-(--admin-text-secondary) max-w-[120px] truncate">
                                      {s.college ?? "-"}
                                    </td>
                                    <td className="py-3 px-3">
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-blue-500/10 text-blue-500 border border-blue-500/20">
                                        {s.resolvedDomain || "-"}
                                      </span>
                                    </td>
                                    <td className="py-3 px-3 text-xs text-(--admin-text-secondary)">
                                      {i?.duration ?? "-"}
                                    </td>
                                    <td className="py-3 px-3">
                                      {i ? (
                                        <span
                                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${STATUS_COLORS[displayStatus] ?? ""}`}
                                        >
                                          {internshipStatusLabel(displayStatus)}
                                        </span>
                                      ) : (
                                        <span className="text-xs text-(--admin-text-muted)">
                                          No app
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3 px-3">
                                      {i ? (
                                        <div className="flex items-center gap-2">
                                          <Progress
                                            value={pr}
                                            className="h-1.5 w-14 bg-(--admin-progress-bg)"
                                          />
                                          <span className="text-xs text-(--admin-text-secondary)">
                                            {ta}/{tt}
                                          </span>
                                        </div>
                                      ) : (
                                        <span className="text-xs text-(--admin-text-muted)">-</span>
                                      )}
                                    </td>
                                    <td className="py-3 px-3">
                                      <div className="flex items-center gap-1">
                                        <Dialog>
                                          <DialogTrigger asChild>
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              className="h-7 w-7 p-0 text-(--admin-text-secondary) hover:text-(--admin-text) hover:bg-(--admin-nav-hover-bg)"
                                            >
                                              <Eye className="h-3.5 w-3.5" />
                                            </Button>
                                          </DialogTrigger>
                                          <DialogContent className="max-w-lg bg-(--admin-dialog) border-(--admin-dialog-border)">
                                            <DialogHeader>
                                              <DialogTitle className="text-(--admin-text)">
                                                {s.full_name ?? "Student"}
                                              </DialogTitle>
                                            </DialogHeader>
                                            <div className="space-y-3 text-sm max-h-[70vh] overflow-y-auto">
                                              {profilePhotos[s.id] && (
                                                <div className="flex justify-center">
                                                  <img
                                                    src={profilePhotos[s.id] as string}
                                                    alt={s.full_name ?? ""}
                                                    className="w-20 h-20 rounded-full object-cover border-2 border-(--admin-card-border)"
                                                    onError={(e) => {
                                                      (e.target as HTMLImageElement).style.display =
                                                        "none";
                                                    }}
                                                  />
                                                </div>
                                              )}
                                              {!profilePhotos[s.id] && (
                                                <div className="flex justify-center">
                                                  <button
                                                    type="button"
                                                    onClick={() => revealPhoto(s.id)}
                                                    className="w-20 h-20 rounded-full border-2 border-dashed border-(--admin-card-border) flex items-center justify-center text-(--admin-text-muted) hover:text-blue-500 hover:border-blue-500/50"
                                                    title="Load intern photo"
                                                  >
                                                    <Avatar className="h-10 w-10">
                                                      <AvatarFallback className="bg-blue-600/20 text-blue-500 text-xs">
                                                        {getInitials(s.full_name)}
                                                      </AvatarFallback>
                                                    </Avatar>
                                                  </button>
                                                </div>
                                              )}
                                              <div className="border border-(--admin-card-border) rounded-lg p-4 space-y-2">
                                                <h4 className="font-semibold text-xs uppercase text-(--admin-text-muted)">
                                                  Personal
                                                </h4>
                                                <div className="grid grid-cols-2 gap-2">
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Name:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {s.full_name ?? "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Email:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {s.email}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Phone:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {s.phone ?? "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Year:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {s.year ?? "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      College:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {s.college ?? "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Dept:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {s.department ?? "-"}
                                                    </span>
                                                  </div>
                                                </div>
                                              </div>
                                              <div className="border border-(--admin-card-border) rounded-lg p-4 space-y-2">
                                                <h4 className="font-semibold text-xs uppercase text-(--admin-text-muted)">
                                                  Internship
                                                </h4>
                                                <div className="grid grid-cols-2 gap-2">
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      ID:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text) font-mono">
                                                      {i?.internship_code ?? "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Domain:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {s.resolvedDomain || "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Duration:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {i?.duration ?? "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Status:
                                                    </span>{" "}
                                                    <span
                                                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ml-1 ${STATUS_COLORS[displayStatus] ?? ""}`}
                                                    >
                                                      {i ? internshipStatusLabel(displayStatus) : "-"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Progress:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text)">
                                                      {ta}/{tt} tasks
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Offer:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text) font-mono text-xs">
                                                      {i?.offer_letter_code ?? "Not issued"}
                                                    </span>
                                                  </div>
                                                  <div>
                                                    <span className="text-(--admin-text-muted)">
                                                      Certificate:
                                                    </span>{" "}
                                                    <span className="text-(--admin-text) font-mono text-xs">
                                                      {i?.certificate_code ?? "Not issued"}
                                                    </span>
                                                  </div>
                                                </div>
                                              </div>
                                              {(s.github_url || s.linkedin_url) && (
                                                <div className="border border-(--admin-card-border) rounded-lg p-4 space-y-2">
                                                  <h4 className="font-semibold text-xs uppercase text-(--admin-text-muted)">
                                                    Links
                                                  </h4>
                                                  {s.github_url && (
                                                    <div>
                                                      <span className="text-(--admin-text-muted)">
                                                        GitHub:
                                                      </span>{" "}
                                                      <a
                                                        href={s.github_url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="text-blue-500 underline"
                                                      >
                                                        {s.github_url}
                                                      </a>
                                                    </div>
                                                  )}
                                                  {s.linkedin_url && (
                                                    <div>
                                                      <span className="text-(--admin-text-muted)">
                                                        LinkedIn:
                                                      </span>{" "}
                                                      <a
                                                        href={s.linkedin_url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="text-blue-500 underline"
                                                      >
                                                        {s.linkedin_url}
                                                      </a>
                                                    </div>
                                                  )}
                                                </div>
                                              )}
                                            </div>
                                          </DialogContent>
                                        </Dialog>
                                        {i?.status === "pending" && (
                                          <>
                                            <Button
                                              size="sm"
                                              className="h-7 px-2 bg-blue-600 hover:bg-blue-700 text-white text-xs"
                                              onClick={() => updateStatus(i.id, "active")}
                                            >
                                              Approve
                                            </Button>
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              className="h-7 px-2 text-xs border-(--admin-input-border) text-(--admin-text-secondary)"
                                              onClick={() => updateStatus(i.id, "cancelled")}
                                            >
                                              Reject
                                            </Button>
                                          </>
                                        )}
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          className="h-7 w-7 p-0 text-red-400 hover:text-red-300 hover:bg-red-500/10"
                                          onClick={() => removeStudent(s.id)}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                              {studentsPaged.total === 0 && (
                                <tr>
                                  <td
                                    colSpan={10}
                                    className="text-center py-8 text-(--admin-text-muted) text-sm"
                                  >
                                    {searchTerm ||
                                    filterDomain !== "all" ||
                                    filterStatus !== "all" ||
                                    filterDuration !== "all"
                                      ? "No interns found matching the selected filters."
                                      : "No students registered yet"}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <Pagination
                          page={studentsPaged.page}
                          pageCount={studentsPaged.pageCount}
                          total={studentsPaged.total}
                          pageSize={studentsPaged.pageSize}
                          onPageChange={studentsPaged.setPage}
                          onPageSizeChange={studentsPaged.setPageSize}
                          label="students"
                        />
                      </div>
                    </div>
                  )}

                  {/* ============ APPLICATIONS ============ */}
                  {activeSection === "applications" && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-semibold text-(--admin-text)">
                        Internship Applications
                      </h2>
                      <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-(--admin-card-border)">
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Code
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Student
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Domain & Duration
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Status
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Actions
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {applicationsPaged.paged.map((i) => {
                                const displayStatus =
                                  displayStatusByInternship.get(i.id) ?? i.status;
                                return (
                                <tr
                                  key={i.id}
                                  className="border-b border-(--admin-card-border) hover:bg-(--admin-table-hover)"
                                >
                                  <td className="py-3 px-3 font-mono text-xs text-(--admin-text-secondary)">
                                    {i.internship_code}
                                  </td>
                                  <td className="py-3 px-3">
                                    <div className="text-(--admin-text) font-medium">
                                      {i.student?.full_name ?? "-"}
                                    </div>
                                    <div className="text-xs text-(--admin-text-muted)">
                                      {i.student?.email}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3">
                                    <div className="text-(--admin-text)">{i.domain?.name}</div>
                                    <div className="text-xs text-(--admin-text-muted)">
                                      {i.duration}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3">
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${STATUS_COLORS[displayStatus] ?? ""}`}
                                    >
                                      {internshipStatusLabel(displayStatus)}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 space-x-1">
                                    {i.status === "pending" && (
                                      <>
                                        <Button
                                          size="sm"
                                          className="h-7 bg-blue-600 hover:bg-blue-700 text-white"
                                          onClick={() => updateStatus(i.id, "active")}
                                        >
                                          Approve
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-7 border-(--admin-input-border) text-(--admin-text-secondary)"
                                          onClick={() => updateStatus(i.id, "cancelled")}
                                        >
                                          Reject
                                        </Button>
                                      </>
                                    )}
                                    {i.status !== "pending" && (
                                      <span className="text-xs text-(--admin-text-muted)">-</span>
                                    )}
                                  </td>
                                </tr>
                                );
                              })}
                              {applicationsPaged.total === 0 && (
                                <tr>
                                  <td
                                    colSpan={5}
                                    className="text-center py-8 text-(--admin-text-muted) text-sm"
                                  >
                                    No applications yet
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <Pagination
                          page={applicationsPaged.page}
                          pageCount={applicationsPaged.pageCount}
                          total={applicationsPaged.total}
                          pageSize={applicationsPaged.pageSize}
                          onPageChange={applicationsPaged.setPage}
                          onPageSizeChange={applicationsPaged.setPageSize}
                          label="applications"
                        />
                      </div>
                    </div>
                  )}

                  {/* ============ TASKS ============ */}
                  {activeSection === "tasks" && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-semibold text-(--admin-text)">
                        Student Task Submissions
                      </h2>
                      {tasksPaged.total === 0 && (
                        <p className="text-sm text-(--admin-text-muted) text-center py-8 bg-(--admin-card) border border-(--admin-card-border) rounded-xl">
                          No submissions in the selected date range
                        </p>
                      )}
                      {tasksPaged.paged.map((s) => {
                        const tasks = getTasksForSlug(s.internship?.domain?.slug);
                        const taskMeta = tasks.find((t) => t.no === s.task_no);
                        return (
                          <div
                            key={s.id}
                            className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-4 hover:border-(--admin-card-hover) transition-colors"
                          >
                            <div className="flex items-start justify-between gap-3 flex-wrap">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono text-xs text-(--admin-text-muted)">
                                    {s.internship?.internship_code} | Task {s.task_no}
                                  </span>
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${STATUS_COLORS[s.status] ?? ""}`}
                                  >
                                    {s.status}
                                  </span>
                                </div>
                                <div className="font-semibold mt-1 text-(--admin-text)">
                                  {taskMeta?.title ?? `Task ${s.task_no}`}
                                </div>
                                <div className="text-xs text-(--admin-text-muted) mt-0.5">
                                  {s.internship?.student?.full_name ?? "Name unavailable"} |{" "}
                                  {s.internship?.domain?.name ?? "Unknown domain"}
                                </div>
                                <div className="flex gap-3 mt-2 text-xs flex-wrap">
                                  {s.task_no === 1 && s.project_url && (
                                    <a
                                      href={s.project_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-blue-500 underline inline-flex items-center gap-1"
                                    >
                                      <Linkedin className="h-3 w-3" />
                                      LinkedIn
                                    </a>
                                  )}
                                  {s.github_url && (
                                    <a
                                      href={s.github_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-blue-500 underline inline-flex items-center gap-1"
                                    >
                                      <Github className="h-3 w-3" />
                                      GitHub
                                    </a>
                                  )}
                                  {s.task_no !== 1 && s.project_url && (
                                    <a
                                      href={s.project_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-blue-500 underline inline-flex items-center gap-1"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                      Project
                                    </a>
                                  )}
                                  {s.drive_url && (
                                    <a
                                      href={s.drive_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-blue-500 underline inline-flex items-center gap-1"
                                    >
                                      <FolderOpen className="h-3 w-3" />
                                      Drive
                                    </a>
                                  )}
                                </div>
                                <SubmissionEvidence path={s.evidence_path} />
                                {s.notes && (
                                  <p className="text-xs mt-2 text-(--admin-text-muted)">
                                    {s.notes}
                                  </p>
                                )}
                                {s.feedback && (
                                  <p className="text-xs mt-2 p-2 bg-(--admin-feedback-bg) rounded-lg text-(--admin-feedback-text)">
                                    <b className="text-(--admin-text-secondary)">Feedback:</b>{" "}
                                    {s.feedback}
                                  </p>
                                )}
                              </div>
                              <ReviewDialog
                                onReview={(status, fb) => reviewSubmission(s.id, status, fb)}
                              />
                            </div>
                          </div>
                        );
                      })}
                      <Pagination
                        page={tasksPaged.page}
                        pageCount={tasksPaged.pageCount}
                        total={tasksPaged.total}
                        pageSize={tasksPaged.pageSize}
                        onPageChange={tasksPaged.setPage}
                        onPageSizeChange={tasksPaged.setPageSize}
                        label="submissions"
                      />
                    </div>
                  )}

                  {/* ============ SUBMISSIONS ============ */}
                  {activeSection === "submissions" && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-semibold text-(--admin-text)">
                        Project Submissions
                      </h2>
                      {projectSubsPaged.total === 0 && (
                        <p className="text-sm text-(--admin-text-muted) text-center py-8 bg-(--admin-card) border border-(--admin-card-border) rounded-xl">
                          No project submissions in the selected date range
                        </p>
                      )}
                      {projectSubsPaged.paged.map((ps) => (
                        <div
                          key={ps.id}
                          className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-4 hover:border-(--admin-card-hover) transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-(--admin-text)">
                                  {ps.project?.title}
                                </span>
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${STATUS_COLORS[ps.status] ?? ""}`}
                                >
                                  {ps.status}
                                </span>
                              </div>
                              <div className="text-xs text-(--admin-text-muted) mt-1">
                                {ps.student?.full_name} | {ps.student?.email}
                              </div>
                              {ps.github_url && (
                                <a
                                  href={ps.github_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-500 underline text-xs inline-flex items-center gap-1 mt-1"
                                >
                                  <Github className="h-3 w-3" />
                                  GitHub
                                </a>
                              )}
                              {ps.notes && (
                                <p className="text-xs mt-2 text-(--admin-text-muted)">{ps.notes}</p>
                              )}
                              {ps.feedback && (
                                <p className="text-xs mt-2 p-2 bg-(--admin-feedback-bg) rounded-lg text-(--admin-feedback-text)">
                                  <b className="text-(--admin-text-secondary)">Feedback:</b>{" "}
                                  {ps.feedback}
                                </p>
                              )}
                            </div>
                            {ps.status === "pending" && (
                              <ReviewDialog
                                onReview={(status, fb) =>
                                  reviewProjectSubmission(ps.id, status as any, fb)
                                }
                              />
                            )}
                          </div>
                        </div>
                      ))}
                      <Pagination
                        page={projectSubsPaged.page}
                        pageCount={projectSubsPaged.pageCount}
                        total={projectSubsPaged.total}
                        pageSize={projectSubsPaged.pageSize}
                        onPageChange={projectSubsPaged.setPage}
                        onPageSizeChange={projectSubsPaged.setPageSize}
                        label="project submissions"
                      />
                    </div>
                  )}

                  {/* ============ OFFER LETTERS ============ */}
                  {activeSection === "offers" && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-semibold text-(--admin-text)">Offer Letters</h2>
                      <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="border-b border-(--admin-card-border)">
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Intern ID
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Name
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Domain
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Offer Code
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Email Status
                                </th>
                                <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                  Actions
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {offersPaged.paged.map((i) => (
                                <tr
                                  key={i.id}
                                  className="border-b border-(--admin-card-border) hover:bg-(--admin-table-hover)"
                                >
                                  <td className="py-3 px-3 font-mono text-xs text-(--admin-text-secondary)">
                                    {i.internship_code}
                                  </td>
                                  <td className="py-3 px-3 text-(--admin-text) font-medium">
                                    {i.student?.full_name}
                                  </td>
                                  <td className="py-3 px-3 text-(--admin-text)">
                                    {i.domain?.name}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-xs text-(--admin-text-secondary)">
                                    {i.offer_letter_code ?? "-"}
                                  </td>
                                  <td className="py-3 px-3">
                                    {(() => {
                                      const offer = getEmailDeliveryState({
                                        available: emailTrackingAvailable,
                                        sent: i.offer_letter_email_sent,
                                        sentAt: i.offer_letter_email_sent_at,
                                        error: i.offer_letter_email_error,
                                        messageId: i.offer_letter_resend_message_id,
                                      });
                                      const tone =
                                        offer.state === "sent"
                                          ? "sent"
                                          : offer.state === "failed"
                                            ? "failed"
                                            : "unknown";
                                      return <StatusBadge status={tone} label={offer.label} />;
                                    })()}
                                  </td>
                                  <td className="py-3 px-3 space-x-1 whitespace-nowrap">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 text-xs text-(--admin-text-secondary) hover:text-(--admin-text)"
                                      onClick={() =>
                                        viewOfferLetterFromStorage(i.student_id).catch((err) =>
                                          toast.error(
                                            "View failed: " + (err?.message ?? "Unknown error"),
                                          ),
                                        )
                                      }
                                    >
                                      View
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 text-xs text-blue-500 hover:text-blue-600"
                                      onClick={() =>
                                        downloadOfferLetterAnywhere({
                                          studentId: i.student_id,
                                          fullName: i.student?.full_name ?? "Intern",
                                          domain: i.domain?.name ?? "",
                                          domainSlug: i.domain?.slug,
                                          internshipCode: i.internship_code,
                                          offerCode: i.offer_letter_code,
                                          startedAt: i.started_at,
                                          duration: i.duration,
                                        }).catch((err) =>
                                          toast.error(
                                            "Download failed: " + (err?.message ?? "Unknown error"),
                                          ),
                                        )
                                      }
                                    >
                                      Download
                                    </Button>
                                    <Button
                                      size="sm"
                                      className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                                      disabled={sendingEmail === `ol-${i.id}`}
                                      onClick={() => handleSendOfferLetterEmail(i)}
                                    >
                                      {sendingEmail === `ol-${i.id}` ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        "Send"
                                      )}
                                    </Button>
                                  </td>
                                </tr>
                              ))}
                              {offersPaged.total === 0 && (
                                <tr>
                                  <td
                                    colSpan={6}
                                    className="text-center py-8 text-(--admin-text-muted) text-sm"
                                  >
                                    No offer letters in the selected date range
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <Pagination
                          page={offersPaged.page}
                          pageCount={offersPaged.pageCount}
                          total={offersPaged.total}
                          pageSize={offersPaged.pageSize}
                          onPageChange={offersPaged.setPage}
                          onPageSizeChange={offersPaged.setPageSize}
                          label="offer letters"
                        />
                      </div>
                    </div>
                  )}

                  {/* ============ ID CARDS ============ */}
                  {activeSection === "idcards" && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-semibold text-(--admin-text)">ID Cards</h2>
                      <p className="text-sm text-(--admin-text-secondary)">
                        Download intern ID cards for active interns.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {internships
                          .filter((i) => i.status === "active")
                          .map((i) => (
                            <div
                              key={i.id}
                              className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-4 hover:border-(--admin-card-hover) transition-colors"
                            >
                              <div className="flex items-center gap-3 mb-3">
                                <Avatar className="h-10 w-10">
                                  <AvatarFallback className="bg-blue-600/20 text-blue-500 text-sm">
                                    {getInitials(i.student?.full_name)}
                                  </AvatarFallback>
                                </Avatar>
                                <div>
                                  <div className="text-(--admin-text) font-medium">
                                    {i.student?.full_name ?? "-"}
                                  </div>
                                  <div className="text-xs text-(--admin-text-muted) font-mono">
                                    {i.internship_code}
                                  </div>
                                </div>
                              </div>
                              <div className="text-xs text-(--admin-text-secondary) space-y-1 mb-3">
                                <div>
                                  Domain:{" "}
                                  <span className="text-(--admin-text)">
                                    {i.domain?.name ?? "-"}
                                  </span>
                                </div>
                                <div>
                                  Duration:{" "}
                                  <span className="text-(--admin-text)">{i.duration ?? "-"}</span>
                                </div>
                              </div>
                              <Button
                                size="sm"
                                className="w-full bg-blue-600 hover:bg-blue-700 text-white text-xs"
                                onClick={async () => {
                                  // Reuse the page-level photo cache first; only fall back to a single
                                  // targeted query if this intern's photo has not been loaded yet.
                                  const photoDataUrl: string | undefined =
                                    profilePhotos[i.student_id] ??
                                    (await fetchPhoto(i.student_id)) ??
                                    undefined;
                                  downloadIdCard({
                                    fullName: i.student?.full_name ?? "Intern",
                                    internshipCode: i.internship_code ?? "",
                                    domain: i.domain?.name ?? "",
                                    photoDataUrl,
                                    email: i.student?.email,
                                    duration: i.duration,
                                  }).catch((err) =>
                                    toast.error(
                                      "Download failed: " + (err?.message ?? "Unknown error"),
                                    ),
                                  );
                                }}
                              >
                                <CreditCard className="h-3 w-3 mr-1" /> Download ID Card
                              </Button>
                            </div>
                          ))}
                        {internships.filter((i) => i.status === "active").length === 0 && (
                          <div className="col-span-full text-center py-8 text-(--admin-text-muted) text-sm bg-(--admin-card) border border-(--admin-card-border) rounded-xl">
                            No active interns
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ============ CERTIFICATES ============ */}
                  {activeSection === "certificates" && (
                    <div className="space-y-6">
                      <h2 className="text-lg font-semibold text-(--admin-text)">Certificates</h2>

                      {/* Issued Certificates */}
                      {certificatesInRange.length > 0 && (
                        <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl overflow-hidden">
                          <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="border-b border-(--admin-card-border)">
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Intern ID
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Name
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Domain
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Certificate Code
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Status
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Issued
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Actions
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {certificatesPaged.paged.map((i) => (
                                  <tr
                                    key={i.id}
                                    className="border-b border-(--admin-card-border) hover:bg-(--admin-table-hover)"
                                  >
                                    <td className="py-3 px-3 font-mono text-xs text-(--admin-text-secondary)">
                                      {i.internship_code}
                                    </td>
                                    <td className="py-3 px-3 text-(--admin-text) font-medium">
                                      {i.student?.full_name}
                                    </td>
                                    <td className="py-3 px-3 text-(--admin-text)">
                                      {i.domain?.name}
                                    </td>
                                    <td className="py-3 px-3 font-mono text-xs text-(--admin-text-secondary)">
                                      {i.certificate_code}
                                    </td>
                                    <td className="py-3 px-3">
                                      <Badge className="bg-emerald-600">Issued</Badge>
                                    </td>
                                    <td className="py-3 px-3 text-xs text-(--admin-text-secondary)">
                                      {i.certificate_issued_at
                                        ? new Date(i.certificate_issued_at).toLocaleDateString()
                                        : "-"}
                                    </td>
                                    <td className="py-3 px-3 space-x-1 whitespace-nowrap">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 text-xs text-blue-500 hover:text-blue-600"
                                        onClick={() =>
                                          downloadCertificate({
                                            fullName: i.student?.full_name ?? "Intern",
                                            domain: i.domain?.name ?? "",
                                            internshipCode: i.internship_code,
                                            certificateCode: i.certificate_code,
                                            issuedAt: i.certificate_issued_at,
                                            duration: i.duration,
                                          }).catch((err) => {
                                            console.error("[certificate-download]", err);
                                            toast.error("Download failed");
                                          })
                                        }
                                      >
                                        Download
                                      </Button>
                                      <Button
                                        size="sm"
                                        className="h-7 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                                        disabled={sendingEmail === `cert-${i.id}`}
                                        onClick={() => handleSendCertificateEmail(i)}
                                      >
                                        {sendingEmail === `cert-${i.id}` ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          "Send"
                                        )}
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="destructive"
                                        className="h-7 text-xs"
                                        onClick={() =>
                                          setRevokeTarget({
                                            id: i.id,
                                            name: i.student?.full_name ?? "Intern",
                                            code: i.certificate_code ?? "",
                                          })
                                        }
                                      >
                                        Revoke
                                      </Button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <Pagination
                            page={certificatesPaged.page}
                            pageCount={certificatesPaged.pageCount}
                            total={certificatesPaged.total}
                            pageSize={certificatesPaged.pageSize}
                            onPageChange={certificatesPaged.setPage}
                            onPageSizeChange={certificatesPaged.setPageSize}
                            label="certificates"
                          />
                        </div>
                      )}

                      {/* Revoked Certificates */}
                      {internships.filter((i) => i.certificate_status === "revoked").length > 0 && (
                        <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl overflow-hidden">
                          <div className="px-5 py-3 border-b border-(--admin-card-border)">
                            <h3 className="text-sm font-semibold text-red-500">
                              Revoked Certificates (
                              {internships.filter((i) => i.certificate_status === "revoked").length}
                              )
                            </h3>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="border-b border-(--admin-card-border)">
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Intern ID
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Name
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Domain
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Revoked
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Reason
                                  </th>
                                  <th className="text-left py-3 px-3 text-[11px] font-medium text-(--admin-text-muted) uppercase">
                                    Actions
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {internships
                                  .filter((i) => i.certificate_status === "revoked")
                                  .map((i) => {
                                    const ta = approvedRequiredCountByInternship.get(i.id) ?? 0;
                                    const required = requiredCountByInternship.get(i.id) ?? 5;
                                    const canReissue = ta >= required;
                                    return (
                                      <tr
                                        key={i.id}
                                        className="border-b border-(--admin-card-border) hover:bg-(--admin-table-hover)"
                                      >
                                        <td className="py-3 px-3 font-mono text-xs text-(--admin-text-secondary)">
                                          {i.internship_code}
                                        </td>
                                        <td className="py-3 px-3 text-(--admin-text) font-medium">
                                          {i.student?.full_name}
                                        </td>
                                        <td className="py-3 px-3 text-(--admin-text)">
                                          {i.domain?.name}
                                        </td>
                                        <td className="py-3 px-3 text-xs text-red-400">
                                          {i.certificate_revoked_at
                                            ? new Date(
                                                i.certificate_revoked_at,
                                              ).toLocaleDateString()
                                            : "-"}
                                        </td>
                                        <td
                                          className="py-3 px-3 text-xs text-(--admin-text-secondary) max-w-[200px] truncate"
                                          title={i.certificate_revoke_reason ?? ""}
                                        >
                                          {i.certificate_revoke_reason || "-"}
                                        </td>
                                        <td className="py-3 px-3 space-x-1 whitespace-nowrap">
                                          <Button
                                            size="sm"
                                            className={`h-7 text-xs text-white ${canReissue ? "bg-amber-600 hover:bg-amber-700" : "bg-gray-400 cursor-not-allowed"}`}
                                            disabled={!canReissue}
                                            onClick={() =>
                                              setReissueTarget({
                                                id: i.id,
                                                name: i.student?.full_name ?? "Intern",
                                              })
                                            }
                                          >
                                            <Award className="h-3 w-3 mr-1" /> Re-Issue
                                          </Button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Eligible for Certificate */}
                      {internships.filter((i) => {
                        if (i.certificate_code) return false;
                        if (i.certificate_status === "revoked") return false;
                        const approved = approvedRequiredCountByInternship.get(i.id) ?? 0;
                        const required = requiredCountByInternship.get(i.id) ?? 5;
                        return approved >= required;
                      }).length > 0 && (
                        <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-5 space-y-3">
                          <h3 className="text-sm font-semibold text-(--admin-text)">
                            Eligible for Certificate
                          </h3>
                          {internships
                            .filter((i) => {
                              if (i.certificate_code) return false;
                              if (i.certificate_status === "revoked") return false;
                              const approved = approvedRequiredCountByInternship.get(i.id) ?? 0;
                              const required = requiredCountByInternship.get(i.id) ?? 5;
                              return approved >= required;
                            })
                            .map((i) => {
                              const ta = approvedRequiredCountByInternship.get(i.id) ?? 0;
                              const required = requiredCountByInternship.get(i.id) ?? 5;
                              return (
                                <div
                                  key={i.id}
                                  className="flex items-center justify-between gap-3 py-2 border-b border-(--admin-card-border) last:border-0"
                                >
                                  <div>
                                    <span className="text-(--admin-text) font-medium">
                                      {i.student?.full_name}
                                    </span>
                                    <span className="text-xs text-(--admin-text-muted) ml-2">
                                      {i.internship_code}
                                    </span>
                                    <span className="text-xs text-(--admin-text-muted) ml-2">
                                      {i.domain?.name}
                                    </span>
                                    <span className="text-xs text-(--admin-text-muted) ml-2">
                                      {ta}/{required} tasks
                                    </span>
                                  </div>
                                  <Button
                                    size="sm"
                                    className="text-xs text-white bg-blue-600 hover:bg-blue-700"
                                    onClick={() => issueCertificate(i.id)}
                                  >
                                    <Award className="h-3 w-3 mr-1" /> Issue Certificate
                                  </Button>
                                </div>
                              );
                            })}
                        </div>
                      )}

                      {/* Revoke Confirmation Dialog */}
                      <Dialog
                        open={!!revokeTarget}
                        onOpenChange={(open) => {
                          if (!open) {
                            setRevokeTarget(null);
                            setRevokeReason("");
                          }
                        }}
                      >
                        <DialogContent className="bg-(--admin-dialog) border border-(--admin-dialog-border) max-w-md">
                          <DialogHeader>
                            <DialogTitle className="text-(--admin-text)">
                              Revoke Certificate
                            </DialogTitle>
                          </DialogHeader>
                          <div className="space-y-4">
                            <p className="text-sm text-(--admin-text-secondary)">
                              Are you sure you want to revoke the certificate for{" "}
                              <strong>{revokeTarget?.name}</strong>?
                            </p>
                            {revokeTarget?.code && (
                              <p className="text-xs font-mono text-(--admin-text-muted)">
                                Certificate: {revokeTarget.code}
                              </p>
                            )}
                            <p className="text-xs text-amber-500">
                              This action will immediately revoke download access. The intern will
                              no longer be able to download this certificate.
                            </p>
                            <div className="space-y-2">
                              <Label className="text-(--admin-text-secondary)">
                                Reason <span className="text-red-500">*</span>
                              </Label>
                              <Textarea
                                rows={3}
                                value={revokeReason}
                                onChange={(e) => setRevokeReason(e.target.value)}
                                placeholder="Enter the reason for revocation (required)..."
                                className="bg-(--admin-input) border-(--admin-input-border) text-(--admin-text) placeholder-(--admin-input-placeholder)"
                              />
                            </div>
                            <div className="flex gap-2 justify-end">
                              <Button
                                variant="outline"
                                className="border-(--admin-input-border) text-(--admin-text-secondary)"
                                onClick={() => {
                                  setRevokeTarget(null);
                                  setRevokeReason("");
                                }}
                              >
                                Cancel
                              </Button>
                              <Button
                                variant="destructive"
                                disabled={!revokeReason.trim() || revoking}
                                onClick={revokeCertificate}
                              >
                                {revoking ? (
                                  <Loader2 className="h-4 w-4 animate-spin mr-1" />
                                ) : null}
                                Confirm Revoke
                              </Button>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>

                      {/* Re-Issue Confirmation Dialog */}
                      <Dialog
                        open={!!reissueTarget}
                        onOpenChange={(open) => {
                          if (!open) setReissueTarget(null);
                        }}
                      >
                        <DialogContent className="bg-(--admin-dialog) border border-(--admin-dialog-border) max-w-md">
                          <DialogHeader>
                            <DialogTitle className="text-(--admin-text)">
                              Re-Issue Certificate
                            </DialogTitle>
                          </DialogHeader>
                          <div className="space-y-4">
                            <p className="text-sm text-(--admin-text-secondary)">
                              Re-issue a new certificate for <strong>{reissueTarget?.name}</strong>?
                            </p>
                            <p className="text-xs text-(--admin-text-muted)">
                              A new certificate code will be generated and the intern will gain
                              download access. All required tasks must be approved.
                            </p>
                            <div className="flex gap-2 justify-end">
                              <Button
                                variant="outline"
                                className="border-(--admin-input-border) text-(--admin-text-secondary)"
                                onClick={() => setReissueTarget(null)}
                              >
                                Cancel
                              </Button>
                              <Button
                                className="bg-amber-600 hover:bg-amber-700 text-white"
                                disabled={reissuing}
                                onClick={reissueCertificate}
                              >
                                {reissuing ? (
                                  <Loader2 className="h-4 w-4 animate-spin mr-1" />
                                ) : null}
                                Re-Issue Certificate
                              </Button>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>
                    </div>
                  )}

                  {/* ============ CERTIFICATE PAYMENTS & COUPONS ============ */}
                  {activeSection === "certificatePayments" && <AdminCertificatePayments />}

                  {/* ============ MANUAL UPI PAYMENTS (2027 COHORT) ============ */}
                  {activeSection === "manualUpiPayments" && <AdminManualUpiPayments />}

                  {/* ============ FEEDBACK ============ */}
                  {activeSection === "feedback" && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-semibold text-(--admin-text) flex items-center gap-2">
                        <MessageSquare className="h-5 w-5 text-blue-500" /> Student Feedback
                      </h2>
                      {feedbackPaged.total === 0 && (
                        <p className="text-sm text-(--admin-text-muted) text-center py-8 bg-(--admin-card) border border-(--admin-card-border) rounded-xl">
                          No feedback submitted in the selected date range.
                        </p>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {feedbackPaged.paged.map((fb) => (
                          <div
                            key={fb.id}
                            className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-4 space-y-2 hover:border-(--admin-card-hover) transition-colors"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex gap-0.5">
                                {" "}
                                {Array.from({ length: 5 }).map((_, i) => (
                                  <Star
                                    key={i}
                                    className={`h-3.5 w-3.5 ${i < fb.rating ? "fill-amber-400 text-amber-400" : "text-(--admin-text-muted)"}`}
                                  />
                                ))}
                              </div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-xs px-2 py-0.5 rounded-full font-medium ${fb.status === "approved" ? "bg-emerald-500/15 text-emerald-400" : fb.status === "rejected" ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-400"}`}
                                >
                                  {fb.status === "approved"
                                    ? "Approved"
                                    : fb.status === "rejected"
                                      ? "Rejected"
                                      : "Pending"}
                                </span>
                                <span className="text-xs text-(--admin-text-muted)">
                                  {new Date(fb.created_at).toLocaleDateString("en-IN", {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  })}
                                </span>
                              </div>
                            </div>
                            <p className="text-sm text-(--admin-feedback-text)">{fb.message}</p>
                            <div className="text-xs text-(--admin-text-muted)">
                              {fb.student?.full_name ?? "Unknown"} ({fb.student?.email ?? "-"})
                            </div>
                            {fb.status !== "approved" && (
                              <div className="flex gap-2 pt-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10"
                                  onClick={() => approveFeedback(fb.id)}
                                >
                                  <CheckCircle2 className="h-3 w-3 mr-1" /> Approve
                                </Button>
                                {fb.status !== "rejected" && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs border-red-500/30 text-red-400 hover:bg-red-500/10"
                                    onClick={() => rejectFeedback(fb.id)}
                                  >
                                    <X className="h-3 w-3 mr-1" /> Reject
                                  </Button>
                                )}
                              </div>
                            )}
                            {fb.status === "approved" && (
                              <div className="pt-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs border-red-500/30 text-red-400 hover:bg-red-500/10"
                                  onClick={() => rejectFeedback(fb.id)}
                                >
                                  <X className="h-3 w-3 mr-1" /> Remove from Homepage
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                      <Pagination
                        page={feedbackPaged.page}
                        pageCount={feedbackPaged.pageCount}
                        total={feedbackPaged.total}
                        pageSize={feedbackPaged.pageSize}
                        onPageChange={feedbackPaged.setPage}
                        onPageSizeChange={feedbackPaged.setPageSize}
                        label="feedback items"
                      />
                    </div>
                  )}

                  {/* ============ ANNOUNCEMENTS ============ */}
                  {activeSection === "announcements" && (
                    <div className="space-y-6">
                      <h2 className="text-lg font-semibold text-(--admin-text)">Announcements</h2>
                      <div className="grid gap-6 lg:grid-cols-2">
                        <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-5 space-y-4 h-fit">
                          <h3 className="text-sm font-semibold text-(--admin-text) flex items-center gap-2">
                            <Megaphone className="h-4 w-4 text-blue-500" /> New Announcement
                          </h3>
                          <form onSubmit={handleAnnouncementSubmit} className="space-y-4">
                            <div>
                              <Label htmlFor="ann-title" className="text-(--admin-text-secondary)">
                                Title
                              </Label>
                              <Input
                                id="ann-title"
                                name="title"
                                placeholder="Important update..."
                                required
                                className="bg-(--admin-input) border-(--admin-input-border) text-(--admin-text) placeholder-(--admin-input-placeholder)"
                              />
                            </div>
                            <div>
                              <Label htmlFor="ann-body" className="text-(--admin-text-secondary)">
                                Message
                              </Label>
                              <Textarea
                                id="ann-body"
                                name="body"
                                rows={4}
                                placeholder="Details for students..."
                                className="bg-(--admin-input) border-(--admin-input-border) text-(--admin-text) placeholder-(--admin-input-placeholder)"
                              />
                            </div>
                            <Button
                              type="submit"
                              className="w-full bg-blue-600 hover:bg-blue-700 text-white"
                            >
                              Publish
                            </Button>
                          </form>
                        </div>
                        <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-5 space-y-3">
                          <h3 className="text-sm font-semibold text-(--admin-text)">
                            Posted Announcements
                          </h3>
                          {announcements.length === 0 && (
                            <p className="text-sm text-(--admin-text-muted) text-center py-6">
                              No announcements yet
                            </p>
                          )}
                          {announcements.map((a) => (
                            <div
                              key={a.id}
                              className="border border-(--admin-card-border) rounded-lg p-3 flex items-start justify-between gap-3"
                            >
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h5 className="text-(--admin-text) font-medium">{a.title}</h5>
                                  <StatusBadge
                                    status={a.active === false ? "pending" : "active"}
                                    label={a.active === false ? "Hidden" : "Published"}
                                  />
                                </div>
                                {a.body && (
                                  <p className="text-sm text-(--admin-text-secondary) mt-1">
                                    {a.body}
                                  </p>
                                )}
                                <p className="text-xs text-(--admin-text-muted) mt-2">
                                  {formatDateTime(a.created_at)}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 text-[11px] text-(--admin-text-secondary)"
                                  onClick={() => toggleAnnouncement(a.id, a.active === false)}
                                >
                                  {a.active === false ? "Publish" : "Hide"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 w-7 p-0 text-red-500 hover:bg-red-50 hover:text-red-600"
                                  onClick={() => deleteAnnouncement(a.id)}
                                  aria-label={`Delete ${a.title}`}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ============ ENQUIRIES ============ */}
                  {activeSection === "enquiries" && (
                    <div className="space-y-6">
                      <h2 className="text-lg font-semibold text-(--admin-text)">Enquiries</h2>
                      <div className="bg-(--admin-card) border border-(--admin-card-border) rounded-xl p-5">
                        <div className="flex items-center justify-between mb-4">
                          <h3 className="text-sm font-semibold text-(--admin-text) flex items-center gap-2">
                            <Mail className="h-4 w-4 text-blue-500" /> All Enquiries (
                            {enquiriesPaged.total})
                          </h3>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-(--admin-text-muted)">
                              {enquiriesInRange.filter((e) => e.status === "new").length} unread
                            </span>
                          </div>
                        </div>
                        {enquiriesPaged.total === 0 && (
                          <p className="text-sm text-(--admin-text-muted) text-center py-8">
                            No enquiries yet
                          </p>
                        )}
                        <div className="space-y-3">
                          {enquiriesPaged.paged.map((enq) => (
                            <div
                              key={enq.id}
                              className={`border rounded-lg p-4 transition-colors ${enq.status === "new" ? "border-blue-500/30 bg-blue-500/5" : "border-(--admin-card-border)"}`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-(--admin-text) font-medium">
                                      {enq.name}
                                    </span>
                                    <span className="text-xs text-(--admin-text-muted) font-mono">
                                      {enq.email}
                                    </span>
                                    {enq.status === "new" && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-500/15 text-blue-400 border border-blue-500/20">
                                        New
                                      </span>
                                    )}
                                    {enq.status === "read" && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
                                        Read
                                      </span>
                                    )}
                                    {enq.status === "archived" && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-500/15 text-gray-400 border border-gray-500/20">
                                        Archived
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-sm text-(--admin-text-secondary) mt-1 whitespace-pre-wrap">
                                    {enq.message}
                                  </p>
                                  <p className="text-xs text-(--admin-text-muted) mt-2">
                                    {new Date(enq.created_at).toLocaleDateString("en-US", {
                                      month: "short",
                                      day: "numeric",
                                      year: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                  {enq.status === "new" && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="text-xs h-7 border-(--admin-input-border) text-(--admin-text-secondary) hover:text-(--admin-text)"
                                      onClick={() => updateEnquiryStatus(enq.id, "read")}
                                    >
                                      Mark Read
                                    </Button>
                                  )}
                                  {enq.status !== "archived" && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="text-xs h-7 text-(--admin-text-muted) hover:text-(--admin-text)"
                                      onClick={() => updateEnquiryStatus(enq.id, "archived")}
                                    >
                                      Archive
                                    </Button>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                        <Pagination
                          page={enquiriesPaged.page}
                          pageCount={enquiriesPaged.pageCount}
                          total={enquiriesPaged.total}
                          pageSize={enquiriesPaged.pageSize}
                          onPageChange={enquiriesPaged.setPage}
                          onPageSizeChange={enquiriesPaged.setPageSize}
                          label="enquiries"
                        />
                      </div>
                    </div>
                  )}

                  {/* ============ ANALYTICS ============ */}
                  {activeSection === "analytics" && (
                    <AnalyticsOverviewSection
                      profiles={profilesInRange}
                      internships={internshipsInRangeWithDerivedStatus}
                      submissions={submissionsInRange}
                      projectSubmissions={projectSubmissionsInRange}
                      countryGroups={countryGroups}
                      discoveryGroups={discoveryGroups}
                      range={dateRange}
                      missingColumns={discoveryColumnsMissing}
                      isDark={isDark}
                      onNavigate={(section) => setActiveSection(section)}
                    />
                  )}

                  {/* ============ COUNTRY ANALYTICS ============ */}
                  {activeSection === "country" && (
                    <CountryAnalyticsSection
                      rows={discoveryInRange}
                      range={dateRange}
                      missingColumns={discoveryColumnsMissing}
                      loading={sectionLoading.discovery}
                      isDark={isDark}
                      onExport={exportCountryCSV}
                      onOpenDiscovery={() => setActiveSection("discovery")}
                    />
                  )}

                  {/* ============ DISCOVERY ANALYTICS ============ */}
                  {activeSection === "discovery" && (
                    <DiscoveryAnalyticsSection
                      rows={discoveryInRange}
                      range={dateRange}
                      missingColumns={discoveryColumnsMissing}
                      loading={sectionLoading.discovery}
                      isDark={isDark}
                      onExport={exportDiscoveryCSV}
                      onOpenCountry={() => setActiveSection("country")}
                    />
                  )}

                  {/* ============ WEBSITE ANALYTICS ============ */}
                  {activeSection === "website" && (
                    <WebsiteAnalyticsSection
                      registrations={profilesInRange.length}
                      range={dateRange}
                      isDark={isDark}
                      onOpenDiscovery={() => setActiveSection("discovery")}
                    />
                  )}

                  {/* ============ PROJECTS ============ */}
                  {activeSection === "projects" && (
                    <div className="space-y-5">
                      <div>
                        <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
                          Projects &amp; Domains
                        </h1>
                        <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
                          Create projects and assign the domains that can see them. Existing
                          submissions are never rewritten.
                        </p>
                      </div>

                      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
                        <SectionCard title="Create project" description="New project records only.">
                          <form id="proj-form" onSubmit={handleProjectSubmit} className="space-y-3">
                            <div>
                              <Label
                                htmlFor="proj-title"
                                className="text-xs text-(--admin-text-secondary)"
                              >
                                Title
                              </Label>
                              <Input
                                id="proj-title"
                                name="title"
                                required
                                className="mt-1 h-9 border-(--admin-input-border) bg-(--admin-input) text-sm text-(--admin-text)"
                              />
                            </div>
                            <div>
                              <Label
                                htmlFor="proj-description"
                                className="text-xs text-(--admin-text-secondary)"
                              >
                                Description
                              </Label>
                              <Textarea
                                id="proj-description"
                                name="description"
                                rows={3}
                                className="mt-1 border-(--admin-input-border) bg-(--admin-input) text-sm text-(--admin-text)"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <Label
                                  htmlFor="proj-difficulty"
                                  className="text-xs text-(--admin-text-secondary)"
                                >
                                  Difficulty
                                </Label>
                                <select
                                  id="proj-difficulty"
                                  name="difficulty"
                                  defaultValue="Beginner"
                                  className="mt-1 h-9 w-full rounded-md border border-(--admin-input-border) bg-(--admin-input) px-2 text-sm text-(--admin-text)"
                                >
                                  <option value="Beginner">Beginner</option>
                                  <option value="Intermediate">Intermediate</option>
                                  <option value="Advanced">Advanced</option>
                                </select>
                              </div>
                              <div>
                                <Label
                                  htmlFor="proj-deadline"
                                  className="text-xs text-(--admin-text-secondary)"
                                >
                                  Deadline
                                </Label>
                                <Input
                                  id="proj-deadline"
                                  name="deadline"
                                  type="date"
                                  className="mt-1 h-9 border-(--admin-input-border) bg-(--admin-input) text-sm text-(--admin-text)"
                                />
                              </div>
                            </div>
                            <div>
                              <Label
                                htmlFor="proj-file"
                                className="text-xs text-(--admin-text-secondary)"
                              >
                                Resource URL
                              </Label>
                              <Input
                                id="proj-file"
                                name="file_url"
                                type="url"
                                placeholder="https://"
                                className="mt-1 h-9 border-(--admin-input-border) bg-(--admin-input) text-sm text-(--admin-text)"
                              />
                            </div>
                            <div>
                              <Label className="text-xs text-(--admin-text-secondary)">
                                Domains
                              </Label>
                              {domains.length === 0 ? (
                                <p className="mt-1 text-[11px] text-(--admin-text-muted)">
                                  No active domains are available.
                                </p>
                              ) : (
                                <div className="mt-1 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-(--admin-input-border) bg-(--admin-input) p-2">
                                  {domains.map((domain) => (
                                    <label
                                      key={domain.id}
                                      className="flex items-center gap-2 text-xs text-(--admin-text-secondary)"
                                    >
                                      <input
                                        type="checkbox"
                                        name="domain_ids"
                                        value={domain.id}
                                        className="h-3.5 w-3.5 rounded border-(--admin-input-border)"
                                      />
                                      {domain.name}
                                    </label>
                                  ))}
                                </div>
                              )}
                            </div>
                            <Button
                              type="submit"
                              className="h-9 w-full bg-blue-600 text-xs text-white hover:bg-blue-700"
                            >
                              Create project
                            </Button>
                          </form>
                        </SectionCard>

                        <SectionCard
                          title={`Projects (${projects.length})`}
                          description="Stored projects and their assigned domains."
                          bodyClassName="p-0"
                        >
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[640px] text-sm">
                              <thead>
                                <tr className="border-b border-(--admin-card-border)">
                                  {[
                                    "Project",
                                    "Domains",
                                    "Difficulty",
                                    "Deadline",
                                    "State",
                                    "",
                                  ].map((label) => (
                                    <th
                                      key={label}
                                      className="px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-(--admin-text-muted)"
                                    >
                                      {label}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {projectsPaged.paged.map((project) => (
                                  <tr
                                    key={project.id}
                                    className="border-b border-(--admin-card-border) last:border-0 hover:bg-(--admin-table-hover)"
                                  >
                                    <td className="px-4 py-3">
                                      <div className="text-xs font-semibold text-(--admin-text)">
                                        {project.title}
                                      </div>
                                      <div className="max-w-[280px] truncate text-[11px] text-(--admin-text-muted)">
                                        {project.description || "No description"}
                                      </div>
                                    </td>
                                    <td className="px-4 py-3 text-[11px] text-(--admin-text-secondary)">
                                      {(project.project_domains ?? [])
                                        .map((entry: any) => entry?.domain?.name)
                                        .filter(Boolean)
                                        .join(", ") || "—"}
                                    </td>
                                    <td className="px-4 py-3 text-[11px] text-(--admin-text-secondary)">
                                      {displayValue(project.difficulty, "—")}
                                    </td>
                                    <td className="px-4 py-3 text-[11px] text-(--admin-text-secondary)">
                                      {formatDate(project.deadline)}
                                    </td>
                                    <td className="px-4 py-3">
                                      <StatusBadge
                                        status={project.active ? "active" : "cancelled"}
                                        label={project.active ? "Active" : "Inactive"}
                                      />
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 w-7 p-0 text-red-500 hover:bg-red-50 hover:text-red-600"
                                        onClick={() => deleteProject(project.id)}
                                        aria-label={`Delete ${project.title}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </td>
                                  </tr>
                                ))}
                                {projectsPaged.total === 0 && (
                                  <tr>
                                    <td
                                      colSpan={6}
                                      className="px-4 py-10 text-center text-xs text-(--admin-text-muted)"
                                    >
                                      No projects created yet.
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                          <Pagination
                            page={projectsPaged.page}
                            pageCount={projectsPaged.pageCount}
                            total={projectsPaged.total}
                            pageSize={projectsPaged.pageSize}
                            onPageChange={projectsPaged.setPage}
                            onPageSizeChange={projectsPaged.setPageSize}
                            label="projects"
                          />
                        </SectionCard>
                      </div>
                    </div>
                  )}

                  {/* ============ EMAIL MANAGEMENT ============ */}
                  {activeSection === "email" && (
                    <div className="space-y-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
                            Email Management
                          </h1>
                          <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
                            Delivery state for admin-triggered offer-letter and certificate emails.
                            Sends remain manual. No queue, automation, provider setting, OAuth
                            secret, or Gmail token is exposed or changed here.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-9 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
                          onClick={() => exportEmailCSV()}
                        >
                          <Download className="h-3.5 w-3.5" /> Export delivery status
                        </Button>
                      </div>

                      {!emailTrackingAvailable && (
                        <IntegrationState
                          icon={TriangleAlert}
                          title="Email delivery tracking columns are unavailable"
                          description="The connected database did not return the email tracking columns. Delivery state is not inferred. Sending remains available only where the existing flow supports it."
                          bullets={[
                            "No email history is fabricated.",
                            "No retry is shown when delivery state cannot be read.",
                            "Applying the documented additive migration requires approval.",
                          ]}
                        />
                      )}

                      <SectionCard
                        title={`Delivery records (${emailPaged.total})`}
                        description="Offer-letter and certificate send state per internship."
                        bodyClassName="p-0"
                      >
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[820px] text-sm">
                            <thead>
                              <tr className="border-b border-(--admin-card-border)">
                                {[
                                  "Internship",
                                  "Student",
                                  "Offer letter",
                                  "Certificate",
                                  "Actions",
                                ].map((label) => (
                                  <th
                                    key={label}
                                    className="px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-(--admin-text-muted)"
                                  >
                                    {label}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {emailPaged.paged.map((intern) => {
                                const offer = getEmailDeliveryState({
                                  available: emailTrackingAvailable,
                                  sent: intern.offer_letter_email_sent,
                                  sentAt: intern.offer_letter_email_sent_at,
                                  error: intern.offer_letter_email_error,
                                  messageId: intern.offer_letter_resend_message_id,
                                });
                                const cert = getEmailDeliveryState({
                                  available: emailTrackingAvailable,
                                  sent: intern.certificate_email_sent,
                                  sentAt: intern.certificate_email_sent_at,
                                  error: intern.certificate_email_error,
                                  messageId: intern.certificate_resend_message_id,
                                });
                                const statusToneForEmail = (s: EmailDeliveryState) =>
                                  s === "sent" ? "sent" : s === "failed" ? "failed" : "unknown";
                                return (
                                  <tr
                                    key={intern.id}
                                    className="border-b border-(--admin-card-border) last:border-0 hover:bg-(--admin-table-hover)"
                                  >
                                    <td className="px-4 py-3 font-mono text-[11px] text-(--admin-text-secondary)">
                                      {intern.internship_code ?? "—"}
                                    </td>
                                    <td className="px-4 py-3">
                                      <div className="text-xs font-semibold text-(--admin-text)">
                                        {intern.student?.full_name ?? "Student"}
                                      </div>
                                      <div className="text-[11px] text-(--admin-text-muted)">
                                        {intern.student?.email ?? "—"}
                                      </div>
                                    </td>
                                    <td className="px-4 py-3">
                                      <StatusBadge
                                        status={statusToneForEmail(offer.state)}
                                        label={offer.label}
                                      />
                                      {typeof intern.offer_letter_email_sent_at === "string" &&
                                        intern.offer_letter_email_sent_at.trim() && (
                                          <div className="mt-1 text-[10px] text-(--admin-text-muted)">
                                            {formatDateTime(intern.offer_letter_email_sent_at)}
                                          </div>
                                        )}
                                      {intern.offer_letter_email_error && (
                                        <div
                                          className="mt-1 max-w-[220px] truncate text-[10px] text-red-600"
                                          title={intern.offer_letter_email_error}
                                        >
                                          {intern.offer_letter_email_error}
                                        </div>
                                      )}
                                      {offer.state === "unknown" &&
                                        !intern.offer_letter_email_error &&
                                        emailTrackingAvailable && (
                                          <div className="mt-1 max-w-[220px] text-[10px] text-(--admin-text-muted)">
                                            No recorded delivery evidence.
                                          </div>
                                        )}
                                    </td>
                                    <td className="px-4 py-3">
                                      <StatusBadge
                                        status={statusToneForEmail(cert.state)}
                                        label={cert.label}
                                      />
                                      {typeof intern.certificate_email_sent_at === "string" &&
                                        intern.certificate_email_sent_at.trim() && (
                                          <div className="mt-1 text-[10px] text-(--admin-text-muted)">
                                            {formatDateTime(intern.certificate_email_sent_at)}
                                          </div>
                                        )}
                                      {intern.certificate_email_error && (
                                        <div
                                          className="mt-1 max-w-[220px] truncate text-[10px] text-red-600"
                                          title={intern.certificate_email_error}
                                        >
                                          {intern.certificate_email_error}
                                        </div>
                                      )}
                                      {cert.state === "unknown" &&
                                        !intern.certificate_email_error &&
                                        emailTrackingAvailable && (
                                          <div className="mt-1 max-w-[220px] text-[10px] text-(--admin-text-muted)">
                                            No recorded delivery evidence.
                                          </div>
                                        )}
                                    </td>
                                    <td className="px-4 py-3">
                                      <div className="flex flex-wrap gap-1.5">
                                        {(intern.status === "active" ||
                                          intern.status === "completed") && (
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 text-[11px] border-(--admin-input-border) text-(--admin-text-secondary)"
                                            disabled={
                                              sendingEmail === `ol-${intern.id}` ||
                                              !intern.student?.email
                                            }
                                            onClick={() => handleSendOfferLetterEmail(intern)}
                                          >
                                            {sendingEmail === `ol-${intern.id}` ? (
                                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                            ) : null}
                                            {intern.offer_letter_email_sent
                                              ? "Resend offer"
                                              : "Send offer"}
                                          </Button>
                                        )}
                                        {intern.certificate_code && (
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 text-[11px] border-(--admin-input-border) text-(--admin-text-secondary)"
                                            disabled={
                                              sendingEmail === `cert-${intern.id}` ||
                                              !intern.student?.email
                                            }
                                            onClick={() => handleSendCertificateEmail(intern)}
                                          >
                                            {sendingEmail === `cert-${intern.id}` ? (
                                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                            ) : null}
                                            {intern.certificate_email_sent
                                              ? "Resend certificate"
                                              : "Send certificate"}
                                          </Button>
                                        )}
                                        {!intern.student?.email && (
                                          <span className="text-[10px] text-amber-600">
                                            No email on profile
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                              {emailPaged.total === 0 && (
                                <tr>
                                  <td
                                    colSpan={5}
                                    className="px-4 py-10 text-center text-xs text-(--admin-text-muted)"
                                  >
                                    No internships in the selected date range.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <Pagination
                          page={emailPaged.page}
                          pageCount={emailPaged.pageCount}
                          total={emailPaged.total}
                          pageSize={emailPaged.pageSize}
                          onPageChange={emailPaged.setPage}
                          onPageSizeChange={emailPaged.setPageSize}
                          label="delivery records"
                        />
                      </SectionCard>
                    </div>
                  )}

                  {/* ============ REPORTS ============ */}
                  {activeSection === "reports" && (
                    <ReportsSection
                      range={dateRange}
                      onRefresh={() => reload()}
                      reports={[
                        {
                          id: "students",
                          title: "Students",
                          description: "Profile and internship summary for the selected range.",
                          count: filterByDate(enrichedStudents, (row) => row.created_at, dateRange)
                            .length,
                          onExport: exportStudentsCSV,
                        },
                        {
                          id: "internships",
                          title: "Internships",
                          description: "Application lifecycle, offer and certificate references.",
                          count: internshipsInRange.length,
                          onExport: exportInternshipsCSV,
                        },
                        {
                          id: "tasks",
                          title: "Task submissions",
                          description: "Task review status and feedback.",
                          count: submissionsInRange.length,
                          onExport: exportSubmissionsCSV,
                        },
                        {
                          id: "project-submissions",
                          title: "Project submissions",
                          description: "Project review status and feedback.",
                          count: projectSubmissionsInRange.length,
                          onExport: exportProjectSubmissionsCSV,
                        },
                        {
                          id: "enquiries",
                          title: "Enquiries",
                          description: "Contact enquiries with status and read time.",
                          count: enquiriesInRange.length,
                          onExport: exportEnquiriesCSV,
                        },
                        {
                          id: "feedback",
                          title: "Feedback",
                          description: "Student feedback and moderation state.",
                          count: feedbackInRange.length,
                          onExport: exportFeedbackCSV,
                        },
                        {
                          id: "country",
                          title: "Country analytics",
                          description: "Stored country values, with unknown rows labelled.",
                          count: discoveryInRange.length,
                          onExport: () => exportCountryCSV(),
                        },
                        {
                          id: "discovery",
                          title: "Discovery analytics",
                          description: "Stored discovery sources, with unknown rows labelled.",
                          count: discoveryInRange.length,
                          onExport: () => exportDiscoveryCSV(),
                        },
                        {
                          id: "projects",
                          title: "Projects (all loaded records)",
                          description:
                            "Project catalogue and assigned domains. All loaded records (not date-filtered).",
                          count: projects.length,
                          onExport: exportProjectsCSV,
                        },
                        {
                          id: "email",
                          title: "Email delivery status (all loaded internships)",
                          description:
                            "Offer and certificate send state for all loaded internship records (not date-filtered). Uses the full loaded dataset.",
                          count: internships.length,
                          onExport: exportEmailCSV,
                          disabled: !emailTrackingAvailable,
                        },
                      ]}
                    />
                  )}

                  {/* ============ SETTINGS ============ */}
                  {activeSection === "settings" && (
                    <AdminSettingsSection
                      isDark={isDark}
                      onToggleTheme={toggleTheme}
                      onReload={() => reload()}
                      serverVerified={serverVerified}
                      counts={{
                        profiles: profiles.length,
                        internships: internships.length,
                        submissions: submissions.length,
                        projectSubmissions: projectSubmissions.length,
                      }}
                      emailTrackingAvailable={emailTrackingAvailable}
                      countryColumnsAvailable={!discoveryColumnsMissing}
                      discoveryColumnsAvailable={!discoveryColumnsMissing}
                      lastReloadLabel={
                        lastReloadAt ? formatDateTime(lastReloadAt) : "Not yet refreshed"
                      }
                    />
                  )}
                </>
              )}
            </div>
          </main>
        </div>
      </div>

      <ConfirmDialog
        open={!!confirmState}
        onOpenChange={(open) => {
          if (!open) setConfirmState(null);
        }}
        title={confirmState?.title ?? "Confirm action"}
        description={confirmState?.description ?? ""}
        busy={confirmBusy}
        confirmLabel="Delete"
        onConfirm={() => void runConfirmedAction()}
      />
    </div>
  );
}

function AdminErrorBoundary({ error, reset }: ErrorComponentProps) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return (
    <div className="admin-light min-h-screen bg-(--admin-page) p-6">
      <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
          <TriangleAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-(--admin-text)">
          The admin dashboard hit an unexpected error
        </h1>
        <p className="mt-2 text-sm text-(--admin-text-secondary)">
          No data was changed. You can retry rendering this route; if it repeats, reload the page.
        </p>
        {message && (
          <p className="mt-2 max-w-md break-words text-[11px] text-(--admin-text-muted)">
            {message}
          </p>
        )}
        <Button
          type="button"
          className="mt-5 gap-2 bg-blue-600 text-white hover:bg-blue-700"
          onClick={() => reset()}
        >
          <RotateCw className="h-4 w-4" /> Retry
        </Button>
      </div>
    </div>
  );
}

function ReviewDialog({
  onReview,
}: {
  onReview: (s: "approved" | "rejected" | "resubmit", fb: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [fb, setFb] = useState("");
  function go(status: "approved" | "rejected" | "resubmit") {
    onReview(status, fb);
    setOpen(false);
    setFb("");
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white text-xs">
          Review
        </Button>
      </DialogTrigger>
      <DialogContent className="bg-(--admin-dialog) border-(--admin-dialog-border)">
        <DialogHeader>
          <DialogTitle className="text-(--admin-text)">Review submission</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-(--admin-text-secondary)">Feedback (optional)</Label>
            <Textarea
              rows={3}
              value={fb}
              onChange={(e) => setFb(e.target.value)}
              className="bg-(--admin-input) border-(--admin-input-border) text-(--admin-text) placeholder-(--admin-input-placeholder)"
            />
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() => go("approved")}
              className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Approve
            </Button>
            <Button
              onClick={() => go("resubmit")}
              variant="outline"
              className="flex-1 border-(--admin-input-border) text-(--admin-text-secondary)"
            >
              Resubmit
            </Button>
            <Button onClick={() => go("rejected")} variant="destructive" className="flex-1">
              Reject
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
