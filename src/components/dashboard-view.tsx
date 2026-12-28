"use client";

import Link from "next/link";
import {
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  MapPin,
  Scale,
  ShieldAlert,
  Sparkles,
  UserCog,
  Users,
} from "lucide-react";
import { useApi } from "@/lib/client-utils";
import {
  colomboDateString,
  diffDaysDateStrings,
  formatColomboDate,
  formatColomboDateTime,
  formatColomboShortDate,
} from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LevelBadge,
  PageHeader,
  ReportStatusBadge,
  SectionCard,
  Skeleton,
  StatCard,
} from "@/components/ui";
import { ClashPairCard } from "@/components/clash-list";
import type {
  ClashPair,
  DeadlineRow,
  OverviewHotspot,
  OverrideItem,
  ReportItem,
  RulesSummary,
  TermLite,
  WorkloadLevel,
} from "@/types/api";

// ---------------------------------------------------------------------------
// Response types (mirrors src/server/dashboard/service.ts)
// ---------------------------------------------------------------------------

type UpcomingItem = {
  id: string;
  offeringId: string;
  type: string;
  typeLabel: string;
  schedulingKind: "SESSION" | "DEADLINE";
  title: string;
  location: string | null;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  estimatedHours: number | null;
  status: string;
  statusLabel: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  lecturerName: string | null;
  whenLabel: string;
};

type HotWeek = {
  weekStart: string;
  weekEnd: string;
  maxLevel: WorkloadLevel;
  deadlineCount: number;
  effortHours: number;
  cellCount: number;
};

type WorkloadBlock = {
  summary: { offerings: number; students: number; deadlines: number; sessions: number; hotWeeks: number };
  hotWeeks: HotWeek[];
  hotspots: OverviewHotspot[];
};

type AdminBlock = {
  counts: {
    programmes: number;
    courses: number;
    offerings: number;
    students: number;
    lecturers: number;
    coordinators: number;
    coordinatorMappings?: number;
    publishedSessions: number;
    upcomingDeadlines: number;
    drafts: number;
    overrides: number;
    openReports: number;
    clashPairs: number;
  };
  clashSummary: { total: number; studentPairs: number; lecturerPairs: number };
  clashes: ClashPair[];
  recentOverrides: OverrideItem[];
  openReports: ReportItem[];
  workload: WorkloadBlock | null;
  recentAudit: { id: string; action: string; entityType: string; entityId: string | null; createdAt: string; userName: string | null }[];
  activeTermMissing: boolean;
};

type StaffBlock = {
  coordinatedProgrammes: { id: string; code: string; name: string }[];
  offerings: {
    id: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    programmeId: string;
    programmeCode: string;
    programmeName: string;
    isOwn: boolean;
    isCoordinatorScoped: boolean;
    counts: { draft: number; published: number; cancelled: number; students: number };
  }[];
  totals: {
    offerings: number;
    ownOfferings: number;
    published: number;
    drafts: number;
    clashPairs: number;
    studentPairs: number;
    lecturerPairs: number;
    openReports: number;
  };
  upcoming: UpcomingItem[];
  clashes: ClashPair[];
  openReports: ReportItem[];
  workload: WorkloadBlock | null;
};

type StudentBlock = {
  enrolledOfferings: {
    offeringId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    termId: string;
    termName: string;
    lecturerNames: string;
  }[];
  upcoming: UpcomingItem[];
  currentWorkload: { level: WorkloadLevel; count: number; effortHours: number; windowStart: string; windowEnd: string } | null;
  workloadRules: RulesSummary | null;
  currentWeek: {
    weekStart: string;
    weekEnd: string;
    deadlineCount: number;
    effortHours: number;
    contactHours: number;
    level: WorkloadLevel;
    deadlines: DeadlineRow[];
  } | null;
  nextDeadlines: DeadlineRow[];
  openReports: ReportItem[];
  openReportCount: number;
};

type DashboardResponse = {
  role: "STUDENT" | "LECTURER" | "COORDINATOR" | "ADMIN";
  term: TermLite | null;
  unreadNotifications: number;
  admin?: AdminBlock;
  staff?: StaffBlock;
  student?: StudentBlock;
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function dueHint(dueDate: string, today: string): { label: string; tone: "rose" | "amber" | "slate" | "indigo" } {
  const days = diffDaysDateStrings(dueDate, today);
  if (days < 0) return { label: "Overdue", tone: "rose" };
  if (days === 0) return { label: "Today", tone: "rose" };
  if (days === 1) return { label: "Tomorrow", tone: "amber" };
  if (days <= 3) return { label: `In ${days} days`, tone: "amber" };
  return { label: `In ${days} days`, tone: "slate" };
}

function ruleSummary(rules: RulesSummary | null): string | null {
  if (!rules) return null;
  return `Medium at ${rules.mediumDeadlineCount}+ deadlines or ${rules.mediumEffortHours}+ h in ${rules.windowDays} days · High at ${rules.highDeadlineCount}+ or ${rules.highEffortHours}+ h.`;
}

const AUDIT_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: "Signed in",
  LOGOUT: "Signed out",
  LOGIN_FAILED: "Failed sign-in",
  ACTIVITY_CREATED: "Created activity",
  ACTIVITY_UPDATED: "Updated activity",
  ACTIVITY_PUBLISHED: "Published activity",
  ACTIVITY_RESCHEDULED: "Rescheduled activity",
  ACTIVITY_CANCELLED: "Cancelled activity",
  ACTIVITY_DELETED: "Deleted draft",
  SERIES_CREATED: "Created weekly series",
  SERIES_PUBLISHED: "Published weekly series",
  SERIES_CANCELLED: "Cancelled weekly series",
  CONFLICT_OVERRIDE: "Conflict override",
  WORKLOAD_OVERRIDE: "Workload override",
  REPORT_STATUS_UPDATED: "Updated report status",
  REPORT_CONFIRMED: "Confirmed conflict report",
  CSV_IMPORT_STUDENTS: "Imported students (CSV)",
  CSV_IMPORT_ENROLMENTS: "Imported enrolments (CSV)",
  WORKLOAD_SETTINGS_UPDATED: "Updated workload rules",
  USER_CREATED: "Created user",
  USER_ACTIVATED: "Activated user",
  USER_DEACTIVATED: "Deactivated user",
  USER_PASSWORD_RESET: "Reset user password",
};

function auditLabel(action: string) {
  return (
    AUDIT_LABELS[action] ??
    action
      .toLowerCase()
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ")
  );
}

// ---------------------------------------------------------------------------
// Shared blocks
// ---------------------------------------------------------------------------

function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="space-y-2">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    </div>
  );
}

function UpcomingList({ items, emptyText }: { items: UpcomingItem[]; emptyText: string }) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={CalendarDays}
        title="Nothing scheduled in the next 7 days"
        description={emptyText}
      />
    );
  }
  return (
    <ul className="divide-y divide-slate-100">
      {items.slice(0, 8).map((item) => {
        const isSession = item.schedulingKind === "SESSION";
        return (
          <li key={item.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
            <span
              className={
                isSession
                  ? "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100"
                  : "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-100"
              }
            >
              {isSession ? <CalendarDays className="size-4.5" aria-hidden /> : <ClipboardList className="size-4.5" aria-hidden />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Badge tone="indigo">{item.courseCode}</Badge>
                <span className="text-sm font-medium text-slate-900">{item.title}</span>
                <Badge tone={isSession ? "slate" : "amber"}>{item.typeLabel}</Badge>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3.5" aria-hidden />
                  {item.whenLabel}
                </span>
                {item.location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3.5" aria-hidden />
                    {item.location}
                  </span>
                ) : null}
                {!isSession && item.estimatedHours !== null ? <span>≈ {item.estimatedHours} h effort</span> : null}
                {item.lecturerName ? <span>{item.lecturerName}</span> : null}
              </p>
            </div>
            <Link
              href={`/calendar?event=${item.id}`}
              className="mt-0.5 hidden shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 sm:inline-block"
            >
              View
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ReportCompactList({ reports }: { reports: ReportItem[] }) {
  if (reports.length === 0) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="No open conflict reports"
        description="When a student reports overlapping published sessions, it will appear here for review."
      />
    );
  }
  return (
    <ul className="divide-y divide-slate-100">
      {reports.slice(0, 5).map((r) => {
        const low = r.activities.low;
        const high = r.activities.high;
        return (
          <li key={r.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <ReportStatusBadge status={r.status} />
                  <span className="text-sm font-medium text-slate-900">
                    {low?.courseCode ?? "?"} {low?.title ?? "Session"} ↔ {high?.courseCode ?? "?"} {high?.title ?? "Session"}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-slate-500">{r.description}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-slate-400">
                  <span>Reported {formatColomboShortDate(r.createdAt)}</span>
                  <span>
                    {r.confirmationCount} confirmation{r.confirmationCount === 1 ? "" : "s"}
                  </span>
                  {r.reporter ? <span>By {r.reporter.fullName}</span> : null}
                </p>
              </div>
              <Link
                href={`/reports/${r.id}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
              >
                Open <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function HotWeeksList({ weeks }: { weeks: HotWeek[] }) {
  if (weeks.length === 0) {
    return <p className="text-sm text-slate-500">No medium or high workload weeks in this term yet.</p>;
  }
  return (
    <ul className="space-y-2">
      {weeks.map((w) => (
        <li
          key={w.weekStart}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800">
              {formatColomboShortDate(`${w.weekStart}T00:00:00+05:30`)} – {formatColomboShortDate(`${w.weekEnd}T00:00:00+05:30`)}
            </p>
            <p className="text-xs text-slate-500">
              {w.deadlineCount} deadline{w.deadlineCount === 1 ? "" : "s"} · {w.effortHours} h effort
              {w.cellCount > 0 ? ` · ${w.cellCount} offering${w.cellCount === 1 ? "" : "s"} flagged` : ""}
            </p>
          </div>
          <LevelBadge level={w.maxLevel} />
        </li>
      ))}
    </ul>
  );
}

function HotspotsList({ hotspots, offeringBase }: { hotspots: OverviewHotspot[]; offeringBase: string }) {
  if (hotspots.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <CheckCircle2 className="size-4 text-emerald-500" aria-hidden />
        No upcoming deadline is currently pushing students above the thresholds.
      </p>
    );
  }
  return (
    <ul className="space-y-2.5">
      {hotspots.map((h) => (
        <li key={h.activityId} className="rounded-xl border border-slate-100 bg-white px-3 py-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="indigo">{h.courseCode}</Badge>
                <span className="text-sm font-medium text-slate-900">{h.title}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Due {formatColomboDateTime(h.dueAt)} · {h.estimatedHours} h · {h.typeLabel}
              </p>
            </div>
            <LevelBadge level={h.maxLevel} short />
          </div>
          <p className="mt-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">{h.affectedStudentCount}</span> of {h.enrolledCount}{" "}
            enrolled students would be pushed to {h.maxLevel === "HIGH" ? "high" : "medium"} workload
            {h.highStudentCount > 0 ? ` (${h.highStudentCount} high)` : ""}. Worst 7-day window: {h.worstCount}{" "}
            deadlines / {h.worstEffort} h.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              href={`${offeringBase}/${h.offeringId}`}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
            >
              Review offering <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Student dashboard
// ---------------------------------------------------------------------------

function StudentDashboard({ data, term }: { data: StudentBlock; term: TermLite | null }) {
  const today = colomboDateString();
  const current = data.currentWorkload;
  const rules = data.workloadRules;

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Current workload"
          value={current ? <LevelBadge level={current.level} /> : "—"}
          hint={
            current
              ? `${current.count} deadline${current.count === 1 ? "" : "s"} · ${current.effortHours} h due in the last ${rules?.windowDays ?? 7} days`
              : "No published deadlines yet"
          }
          icon={Scale}
          tone={current?.level === "HIGH" ? "rose" : current?.level === "MEDIUM" ? "amber" : "emerald"}
        />
        <StatCard
          label="Next 7 days"
          value={data.upcoming.length}
          hint="Published sessions and deadlines coming up"
          icon={CalendarDays}
          tone="indigo"
        />
        <StatCard
          label="Upcoming deadlines"
          value={data.nextDeadlines.length}
          hint="Published deadlines still ahead of you"
          icon={ClipboardList}
          tone="sky"
        />
        <StatCard
          label="Open reports"
          value={data.openReportCount}
          hint="Clashes you reported or confirmed still under review"
          icon={ShieldAlert}
          tone={data.openReportCount > 0 ? "amber" : "slate"}
        />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="Coming up in the next 7 days"
          description="Sessions and deadlines across your enrolled courses this term."
          actions={
            <Link href="/calendar">
              <Button variant="outline" size="sm">
                <CalendarDays className="size-3.5" aria-hidden /> Open calendar
              </Button>
            </Link>
          }
        >
          <UpcomingList
            items={data.upcoming}
            emptyText="Once your lecturers publish sessions or deadlines, they will show up here."
          />
        </SectionCard>

        <div className="space-y-5">
          <SectionCard
            title="Workload this week"
            description={data.currentWeek ? `${formatColomboDate(data.currentWeek.weekStart + "T00:00:00+05:30")} week` : undefined}
            actions={
              <Link href="/workload" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
                My workload →
              </Link>
            }
          >
            {data.currentWeek ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-slate-600">Peak level this week</span>
                  <LevelBadge level={data.currentWeek.level} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-slate-50 px-2 py-2.5">
                    <p className="text-lg font-semibold text-slate-900 tabular-nums">{data.currentWeek.deadlineCount}</p>
                    <p className="text-[11px] text-slate-500">deadlines</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 px-2 py-2.5">
                    <p className="text-lg font-semibold text-slate-900 tabular-nums">{data.currentWeek.effortHours} h</p>
                    <p className="text-[11px] text-slate-500">effort</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 px-2 py-2.5">
                    <p className="text-lg font-semibold text-slate-900 tabular-nums">{data.currentWeek.contactHours} h</p>
                    <p className="text-[11px] text-slate-500">contact</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1" aria-hidden>
                  {(["OK", "MEDIUM", "HIGH"] as const).map((lvl) => {
                    const rank = { OK: 0, MEDIUM: 1, HIGH: 2 } as const;
                    const lit = rank[lvl] <= rank[data.currentWeek!.level];
                    const cls =
                      lvl === "OK" ? "bg-emerald-500" : lvl === "MEDIUM" ? "bg-amber-500" : "bg-rose-500";
                    return (
                      <span
                        key={lvl}
                        className={`h-1.5 rounded-full ${lit ? cls : "bg-slate-200"}`}
                      />
                    );
                  })}
                </div>
                <p className="text-xs leading-relaxed text-slate-500">
                  {data.currentWeek.level === "HIGH"
                    ? "You have a heavy stretch this week. Plan ahead and talk to your lecturers early if you need support."
                    : data.currentWeek.level === "MEDIUM"
                      ? "Several deadlines land close together. Spreading the work out will keep this manageable."
                      : "Your deadlines are spread out within the recommended limits this week."}
                </p>
                {rules ? <p className="text-[11px] leading-relaxed text-slate-400">{ruleSummary(rules)}</p> : null}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No term is active yet, so there is no workload to show.</p>
            )}
          </SectionCard>

          <SectionCard title="Next deadlines" description="The soonest due items across your courses.">
            {data.nextDeadlines.length === 0 ? (
              <p className="text-sm text-slate-500">No published deadlines ahead right now.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.nextDeadlines.map((d) => {
                  const hint = dueHint(d.dueDate, today);
                  return (
                    <li key={d.id} className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-800">
                          <span className="text-indigo-600">{d.courseCode}</span> · {d.title}
                        </p>
                        <p className="text-xs text-slate-500">
                          {d.dueLabel ?? formatColomboDateTime(d.dueAt)} · ≈ {d.estimatedHours} h
                        </p>
                      </div>
                      <Badge tone={hint.tone}>{hint.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SectionCard
          title="My courses this term"
          description={term ? term.name : undefined}
          actions={
            <Link href="/calendar" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              Timetable →
            </Link>
          }
        >
          {data.enrolledOfferings.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="You are not enrolled in any offerings yet"
              description="The academic office adds enrolments for each term. Check back after enrolment is imported."
            />
          ) : (
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {data.enrolledOfferings.map((o) => (
                <li key={o.offeringId} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                  <div className="flex items-center gap-2">
                    <Badge tone="indigo">{o.courseCode}</Badge>
                    <span className="text-xs text-slate-400">Section {o.section}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-900">{o.courseTitle}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {o.lecturerNames ? o.lecturerNames : "Lecturer to be assigned"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="My conflict reports"
          description="Reports you submitted or confirmed that are still open."
          actions={
            <Link href="/reports" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              All reports →
            </Link>
          }
        >
          <ReportCompactList reports={data.openReports} />
        </SectionCard>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Lecturer / Coordinator dashboard
// ---------------------------------------------------------------------------

function StaffDashboard({ data, role }: { data: StaffBlock; role: "LECTURER" | "COORDINATOR" }) {
  const isCoord = role === "COORDINATOR";
  return (
    <>
      {isCoord && data.coordinatedProgrammes.length > 0 ? (
        <Alert tone="info" className="mb-5" title="Coordinator access">
          You can manage offerings and review conflicts and reports for{" "}
          <span className="font-semibold">
            {data.coordinatedProgrammes.map((p) => `${p.code} — ${p.name}`).join(", ")}
          </span>
          . Actions on these offerings are recorded in the audit log.
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={isCoord ? "Visible offerings" : "My offerings"}
          value={isCoord ? data.totals.offerings : data.totals.ownOfferings}
          hint={
            isCoord
              ? `${data.totals.ownOfferings} assigned to you directly`
              : `${data.totals.published} published activit${data.totals.published === 1 ? "y" : "ies"} across them`
          }
          icon={BookOpen}
          tone="indigo"
        />
        <StatCard
          label="Pending drafts"
          value={data.totals.drafts}
          hint="Draft activities waiting to be published"
          icon={ClipboardList}
          tone={data.totals.drafts > 0 ? "amber" : "slate"}
        />
        <StatCard
          label="Timetable clashes"
          value={data.totals.clashPairs}
          hint={`${data.totals.studentPairs} student · ${data.totals.lecturerPairs} lecturer`}
          icon={ShieldAlert}
          tone={data.totals.clashPairs > 0 ? "rose" : "emerald"}
        />
        <StatCard
          label="Open reports"
          value={data.totals.openReports}
          hint="Student clash reports awaiting review"
          icon={ShieldAlert}
          tone={data.totals.openReports > 0 ? "amber" : "slate"}
        />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="Coming up in the next 7 days"
          description="Published sessions and deadlines in the offerings you can see."
          actions={
            <Link href="/calendar">
              <Button variant="outline" size="sm">
                <CalendarDays className="size-3.5" aria-hidden /> Open calendar
              </Button>
            </Link>
          }
        >
          <UpcomingList
            items={data.upcoming}
            emptyText="Publish sessions and deadlines from your offerings to see them here."
          />
        </SectionCard>

        <SectionCard
          title="My offerings"
          description={isCoord ? "Offerings you teach or coordinate." : "Offerings assigned to you this term."}
          actions={
            <Link href="/offerings" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              All offerings →
            </Link>
          }
        >
          {data.offerings.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="No offerings assigned"
              description="Ask the academic office to assign you to a course offering in the active term."
            />
          ) : (
            <ul className="space-y-2">
              {data.offerings.slice(0, 6).map((o) => (
                <li key={o.id}>
                  <Link
                    href={`/offerings/${o.id}`}
                    className="block rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5 transition hover:border-indigo-200 hover:bg-indigo-50/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge tone="indigo">{o.courseCode}</Badge>
                        <span className="truncate text-sm font-medium text-slate-900">{o.courseTitle}</span>
                      </div>
                      {o.isOwn ? null : o.isCoordinatorScoped ? (
                        <Badge tone="violet">Coordinated</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Section {o.section} · {o.counts.students} student{o.counts.students === 1 ? "" : "s"} ·{" "}
                      {o.counts.draft} draft{o.counts.draft === 1 ? "" : "s"} · {o.counts.published} published
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SectionCard
          title="Timetable clashes to review"
          description="Overlapping published sessions in your scope, with shared students or the same lecturer."
          actions={<span className="text-xs text-slate-500">{data.totals.clashPairs} total</span>}
        >
          {data.clashes.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No clashes in the published timetable"
              description="Every published session in your scope is free of overlaps with shared students or the same lecturer."
            />
          ) : (
            <div className="space-y-3">
              {data.clashes.slice(0, 3).map((p) => (
                <ClashPairCard key={p.pairKey} pair={p} linkOfferings />
              ))}
            </div>
          )}
        </SectionCard>

        <div className="space-y-5">
          <SectionCard
            title="Workload hotspots"
            description="Upcoming deadlines that push enrolled students to medium or high workload."
            actions={
              <Link href="/workload" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
                Workload overview →
              </Link>
            }
          >
            {data.workload ? (
              <div className="space-y-4">
                <HotspotsList hotspots={data.workload.hotspots.slice(0, 4)} offeringBase="/offerings" />
                <div>
                  <p className="mb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                    Hot weeks in this term
                  </p>
                  <HotWeeksList weeks={data.workload.hotWeeks.slice(0, 4)} />
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-500">No active term — workload analysis is unavailable.</p>
            )}
          </SectionCard>

          <SectionCard
            title="Open conflict reports"
            description="Student-reported clashes in the offerings you can see."
            actions={
              <Link href="/reports" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
                All reports →
              </Link>
            }
          >
            <ReportCompactList reports={data.openReports} />
          </SectionCard>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Admin dashboard
// ---------------------------------------------------------------------------

const ADMIN_LINKS = [
  { href: "/admin/programmes", label: "Programmes", icon: GraduationCap },
  { href: "/admin/terms", label: "Terms", icon: CalendarDays },
  { href: "/admin/courses", label: "Courses", icon: BookOpen },
  { href: "/admin/offerings", label: "Offerings", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/import", label: "CSV import", icon: FileSpreadsheet },
  { href: "/admin/coordinators", label: "Coordinators", icon: UserCog },
  { href: "/admin/settings", label: "Workload rules", icon: Scale },
];

function AdminDashboard({ data }: { data: AdminBlock }) {
  if (data.activeTermMissing) {
    return (
      <Alert tone="warning" title="No active term yet">
        UniSync needs an active term before offerings and timetables can be managed.{" "}
        <Link href="/admin/terms" className="font-semibold underline">
          Create or activate a term
        </Link>{" "}
        to get started.
      </Alert>
    );
  }
  const c = data.counts;
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Published sessions"
          value={c.publishedSessions}
          hint={`${c.upcomingDeadlines} upcoming deadline${c.upcomingDeadlines === 1 ? "" : "s"} · ${c.drafts} draft${c.drafts === 1 ? "" : "s"}`}
          icon={CalendarDays}
          tone="indigo"
        />
        <StatCard
          label="Timetable clashes"
          value={c.clashPairs}
          hint={`${data.clashSummary.studentPairs} shared-student · ${data.clashSummary.lecturerPairs} lecturer`}
          icon={ShieldAlert}
          tone={c.clashPairs > 0 ? "rose" : "emerald"}
        />
        <StatCard
          label="Open reports & overrides"
          value={`${c.openReports} / ${c.overrides}`}
          hint="Open conflict reports / recorded overrides"
          icon={ClipboardList}
          tone={c.openReports > 0 ? "amber" : "slate"}
        />
        <StatCard
          label="Community"
          value={`${c.students} students`}
          hint={`${c.lecturers} lecturers · ${c.coordinators} coordinator${c.coordinators === 1 ? "" : "s"} · ${c.offerings} offering${c.offerings === 1 ? "" : "s"}`}
          icon={Users}
          tone="sky"
        />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="Timetable clashes in the active term"
          description="Published sessions that overlap and share students or a lecturer."
          actions={
            <Link href="/admin/reports" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              Reports queue →
            </Link>
          }
        >
          {data.clashes.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No timetable clashes right now"
              description="Every pair of published sessions is free of shared-student and same-lecturer overlaps."
            />
          ) : (
            <div className="space-y-3">
              {data.clashes.map((p) => (
                <ClashPairCard key={p.pairKey} pair={p} linkOfferings />
              ))}
            </div>
          )}
        </SectionCard>

        <div className="space-y-5">
          <SectionCard
            title="Workload hotspots"
            description="Upcoming deadlines affecting the most students."
            actions={
              <Link href="/admin/workload" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
                Full overview →
              </Link>
            }
          >
            {data.workload ? (
              <div className="space-y-4">
                <HotspotsList hotspots={data.workload.hotspots.slice(0, 4)} offeringBase="/admin/offerings" />
                <div>
                  <p className="mb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                    Hot weeks ({data.workload.summary.hotWeeks})
                  </p>
                  <HotWeeksList weeks={data.workload.hotWeeks.slice(0, 4)} />
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-500">No workload data.</p>
            )}
          </SectionCard>

          <SectionCard title="Quick actions" description="Common admin tasks.">
            <div className="grid grid-cols-2 gap-2">
              {ADMIN_LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700"
                >
                  <l.icon className="size-4 text-slate-400" aria-hidden />
                  {l.label}
                </Link>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <SectionCard
          title="Open conflict reports"
          description="Student-submitted clashes awaiting a decision."
          actions={
            <Link href="/admin/reports" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              Queue →
            </Link>
          }
        >
          <ReportCompactList reports={data.openReports} />
        </SectionCard>

        <SectionCard
          title="Recent overrides"
          description="Conflict or workload warnings that were overridden with a reason."
          actions={
            <Link href="/admin/overrides" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              All overrides →
            </Link>
          }
        >
          {data.recentOverrides.length === 0 ? (
            <p className="text-sm text-slate-500">No overrides have been recorded in this term.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recentOverrides.map((o) => (
                <li key={o.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={o.kind === "CONFLICT" ? "rose" : "amber"}>
                      {o.kind === "CONFLICT" ? "Conflict" : "Workload"}
                    </Badge>
                    <span className="text-sm font-medium text-slate-900">
                      {o.activity?.courseCode} {o.activity?.title}
                    </span>
                  </div>
                  {o.conflictingActivity ? (
                    <p className="mt-0.5 text-xs text-slate-500">
                      Conflicts with {o.conflictingActivity.courseCode} {o.conflictingActivity.title}
                    </p>
                  ) : null}
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">“{o.reason}”</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {o.overriddenBy?.fullName ?? "Unknown"} ({o.overriddenBy?.roleLabel ?? "—"}) ·{" "}
                    {formatColomboShortDate(o.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Recent activity"
          description="Latest entries in the audit log."
          actions={
            <Link href="/admin/audit" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              Audit log →
            </Link>
          }
        >
          {data.recentAudit.length === 0 ? (
            <p className="text-sm text-slate-500">No audit entries yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.recentAudit.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800">{auditLabel(a.action)}</p>
                    <p className="text-xs text-slate-500">
                      {a.userName ?? "System"} · {a.entityType}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">{formatColomboShortDate(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Root view
// ---------------------------------------------------------------------------

export function DashboardView() {
  const res = useApi<DashboardResponse>("/admin/dashboard");
  const data = res.data;

  if (res.loading && !data) return <DashboardSkeleton />;
  if (res.error && !data) {
    return <ErrorState message={res.error.message} onRetry={res.reload} />;
  }
  if (!data) return null;

  const term = data.term;
  const eyebrow = term ? (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge tone="indigo" icon={Sparkles}>
        {term.isActive ? "Active term" : "Term"}
      </Badge>
      <span className="text-sm text-slate-500">
        {term.name} · {formatColomboDate(term.startDate + "T00:00:00+05:30")} –{" "}
        {formatColomboDate(term.endDate + "T00:00:00+05:30")}
      </span>
    </span>
  ) : undefined;

  const titles: Record<DashboardResponse["role"], { title: string; description: string }> = {
    STUDENT: {
      title: "Your week at a glance",
      description:
        "Upcoming sessions, deadlines and workload for your enrolled courses — all times in Colombo (UTC+05:30).",
    },
    LECTURER: {
      title: "Teaching dashboard",
      description: "Drafts, clashes and student workload across the offerings you teach this term.",
    },
    COORDINATOR: {
      title: "Coordinator dashboard",
      description: "Offerings, timetable clashes and workload in the programmes you coordinate.",
    },
    ADMIN: {
      title: "Admin dashboard",
      description: "A snapshot of the active term: timetable health, workload pressure and items needing a decision.",
    },
  };
  const heading = titles[data.role];

  return (
    <div>
      <PageHeader
        title={heading.title}
        description={heading.description}
        icon={LayoutDashboard}
        eyebrow={eyebrow}
        actions={
          <>
            {data.unreadNotifications > 0 ? (
              <Link href="/notifications">
                <Button variant="outline" size="sm">
                  <Bell className="size-3.5" aria-hidden /> {data.unreadNotifications} unread
                </Button>
              </Link>
            ) : null}
            <Link href="/calendar">
              <Button variant="primary" size="sm">
                <CalendarDays className="size-3.5" aria-hidden /> Calendar
              </Button>
            </Link>
          </>
        }
      />

      {data.role === "STUDENT" && data.student ? (
        <StudentDashboard data={data.student} term={term} />
      ) : null}
      {(data.role === "LECTURER" || data.role === "COORDINATOR") && data.staff ? (
        <StaffDashboard data={data.staff} role={data.role} />
      ) : null}
      {data.role === "ADMIN" && data.admin ? <AdminDashboard data={data.admin} /> : null}
    </div>
  );
}
