"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Flame,
  Info,
  Scale,
  TriangleAlert,
} from "lucide-react";
import { useApi } from "@/lib/client-utils";
import { formatColomboDateTime, formatColomboShortDate } from "@/lib/time";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LevelBadge,
  PageHeader,
  SectionCard,
  Skeleton,
  Tabs,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MyWorkloadResponse, RulesSummary, StudentWeek, WorkloadLevel } from "@/types/api";

const LEVEL_BAR: Record<WorkloadLevel, string> = {
  OK: "bg-emerald-500",
  MEDIUM: "bg-amber-500",
  HIGH: "bg-rose-500",
};

function weekLabel(weekStart: string): string {
  return formatColomboShortDate(`${weekStart}T00:00:00+05:30`);
}

function WeekChart({
  weeks,
  selected,
  onSelect,
}: {
  weeks: StudentWeek[];
  selected: string | null;
  onSelect: (weekStart: string) => void;
}) {
  const max = Math.max(1, ...weeks.map((w) => w.effortHours));
  return (
    <div className="thin-scroll overflow-x-auto pb-1">
      <div className="flex min-w-max items-end gap-1.5" role="group" aria-label="Weekly effort hours">
        {weeks.map((w) => {
          const isSelected = w.weekStart === selected;
          const heightPct = w.effortHours > 0 ? Math.max(8, Math.round((w.effortHours / max) * 100)) : 3;
          return (
            <button
              key={w.weekStart}
              type="button"
              onClick={() => onSelect(w.weekStart)}
              aria-pressed={isSelected}
              title={`${weekLabel(w.weekStart)} – ${weekLabel(w.weekEnd)}: ${w.deadlineCount} deadline(s), ${w.effortHours} h effort, ${w.contactHours} h contact — ${w.level}`}
              className={cn(
                "group flex w-12 shrink-0 flex-col items-center gap-1.5 rounded-lg px-1 pt-1 pb-1.5 transition",
                isSelected ? "bg-accent-soft ring-1 ring-accent-line" : "hover:bg-slate-50",
              )}
            >
              <span className="text-[10px] leading-none font-medium text-slate-400 tabular-nums">
                {w.effortHours > 0 ? `${w.effortHours}h` : ""}
              </span>
              <span className="flex h-24 w-full items-end justify-center">
                <span
                  className={cn("w-5 rounded-t-md transition-all", LEVEL_BAR[w.level], w.effortHours === 0 && "bg-slate-200")}
                  style={{ height: `${heightPct}%` }}
                  aria-hidden
                />
              </span>
              <span
                className={cn(
                  "text-[10px] leading-none font-medium whitespace-nowrap",
                  isSelected ? "text-accent" : "text-slate-500",
                )}
              >
                {weekLabel(w.weekStart)}
              </span>
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  w.level === "HIGH" ? "bg-rose-500" : w.level === "MEDIUM" ? "bg-amber-500" : "bg-transparent",
                )}
                aria-hidden
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Thresholds({ rules }: { rules: RulesSummary }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-xl border border-success-line bg-success-soft/60 p-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-success">
          <CheckCircle2 className="size-4" aria-hidden /> Balanced
        </p>
        <p className="mt-1 text-xs leading-relaxed text-success/80">
          Fewer than {rules.mediumDeadlineCount} deadlines and under {rules.mediumEffortHours} h of effort
          in any {rules.windowDays}-day window.
        </p>
      </div>
      <div className="rounded-xl border border-warning-line bg-warning-soft/60 p-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-warning">
          <TriangleAlert className="size-4" aria-hidden /> Medium
        </p>
        <p className="mt-1 text-xs leading-relaxed text-warning/80">
          {rules.mediumDeadlineCount}+ deadlines or {rules.mediumEffortHours}+ h of effort in any{" "}
          {rules.windowDays}-day window.
        </p>
      </div>
      <div className="rounded-xl border border-danger-line bg-danger-soft/60 p-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-danger">
          <Flame className="size-4" aria-hidden /> High
        </p>
        <p className="mt-1 text-xs leading-relaxed text-danger/80">
          {rules.highDeadlineCount}+ deadlines or {rules.highEffortHours}+ h of effort in any{" "}
          {rules.windowDays}-day window.
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <Info className="size-4" aria-hidden /> Effort estimates
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Assignments default to {rules.defaultHoursAssignment} h and other deadlines to{" "}
          {rules.defaultHoursOtherDeadline} h unless your lecturer sets a different estimate.
        </p>
      </div>
    </div>
  );
}

export function StudentWorkload() {
  const res = useApi<MyWorkloadResponse>("/workload/me");
  const data = res.data;
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null);
  const [deadlineTab, setDeadlineTab] = useState<"upcoming" | "all">("upcoming");
  const [now] = useState(() => Date.now());

  const week = useMemo(() => {
    if (!data) return null;
    return (
      data.weeks.find((w) => w.weekStart === selectedWeek) ??
      data.weeks.find((w) => data.today >= w.weekStart && data.today <= w.weekEnd) ??
      data.weeks[0] ??
      null
    );
  }, [data, selectedWeek]);

  if (res.error && !data) return <ErrorState message={res.error.message} onRetry={res.reload} />;
  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-56" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const upcoming = data.deadlines.filter((d) => new Date(d.dueAt).getTime() >= now);
  const listDeadlines = deadlineTab === "upcoming" ? upcoming : data.deadlines;
  const current = data.current;
  const rules = data.rules;

  return (
    <div>
      <PageHeader
        title="My workload"
        icon={Scale}
        description="Your published deadlines, estimated effort and how they cluster across the term. Only you can see this page — it never shows other students."
        eyebrow={
          data.term ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <Badge tone="indigo">{data.term.name}</Badge>
              <span className="text-sm text-slate-500">
                Today: {formatColomboShortDate(`${data.today}T00:00:00+05:30`)} (Colombo)
              </span>
            </span>
          ) : undefined
        }
        actions={
          <Link
            href="/calendar"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <CalendarDays className="size-3.5" aria-hidden /> Open calendar
          </Link>
        }
      />

      {!data.term ? (
        <Alert tone="warning" title="No active term">
          There is no active term yet, so there are no deadlines to analyse. Check back once the
          academic office activates a term.
        </Alert>
      ) : (
        <div className="space-y-5">
          {res.error ? <Alert tone="danger">Could not refresh: {res.error.message}</Alert> : null}

          {/* Current status */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card
              className={cn(
                "p-5 lg:col-span-2",
                current?.level === "HIGH" && "border-danger-line bg-danger-soft/40",
                current?.level === "MEDIUM" && "border-warning-line bg-warning-soft/40",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Right now
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                    {current ? (
                      <>
                        <LevelBadge level={current.level} />
                        <span className="text-sm text-slate-600">
                          {current.count} deadline{current.count === 1 ? "" : "s"} · {current.effortHours} h
                          of effort due in the {rules?.windowDays ?? 7} days up to today
                        </span>
                      </>
                    ) : (
                      <span className="text-sm text-slate-500">No published deadlines yet.</span>
                    )}
                  </div>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
                    {current?.level === "HIGH"
                      ? "This is a heavy stretch. Break work into smaller pieces, start early, and reach out to your lecturers or student support if you are struggling to keep up."
                      : current?.level === "MEDIUM"
                        ? "Several deadlines are landing close together. Planning a few focused sessions this week will keep things manageable."
                        : "Your upcoming deadlines are within the recommended limits. Keep an eye on the weekly view below as new deadlines are published."}
                  </p>
                </div>
                {current ? (
                  <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-surface shadow-sm ring-1 ring-slate-200">
                    {current.level === "HIGH" ? (
                      <Flame className="size-7 text-danger" aria-hidden />
                    ) : current.level === "MEDIUM" ? (
                      <TriangleAlert className="size-7 text-warning" aria-hidden />
                    ) : (
                      <CheckCircle2 className="size-7 text-success" aria-hidden />
                    )}
                  </div>
                ) : null}
              </div>
            </Card>

            <Card className="p-5">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Deadlines ahead
              </p>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {upcoming.length}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                across {data.enrolledOfferings?.length ?? 0} enrolled course
                {(data.enrolledOfferings?.length ?? 0) === 1 ? "" : "s"}
              </p>
              <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                {data.weeks.length > 0 ? (
                  data.weeks.map((w, i) => (
                    <span
                      key={w.weekStart}
                      className={cn("h-full flex-1", LEVEL_BAR[w.level], i > 0 && "border-l border-surface")}
                    />
                  ))
                ) : null}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                One segment per term week, coloured by that week&apos;s peak level.
              </p>
            </Card>
          </div>

          {/* Rules explained */}
          {rules ? (
            <SectionCard
              title="How workload levels are calculated"
              description="The same thresholds are used when lecturers publish deadlines and see workload warnings."
            >
              <Thresholds rules={rules} />
            </SectionCard>
          ) : null}

          {/* Weekly chart */}
          <SectionCard
            title="Weekly effort across the term"
            description="Bar height shows the effort (hours) of deadlines due in each week; colour shows the weekly level. Select a week to see its deadlines."
          >
            {data.weeks.length === 0 ? (
              <EmptyState icon={Scale} title="No weeks to show" description="The term dates could not be loaded." />
            ) : (
              <>
                <WeekChart
                  weeks={data.weeks}
                  selected={week?.weekStart ?? null}
                  onSelect={setSelectedWeek}
                />
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-sm bg-emerald-500" aria-hidden /> Balanced
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-sm bg-amber-500" aria-hidden /> Medium
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-sm bg-rose-500" aria-hidden /> High
                  </span>
                  <span className="text-slate-400">Dots under a week mark medium or high weeks.</span>
                </div>

                {week ? (
                  <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          Week of {weekLabel(week.weekStart)} – {weekLabel(week.weekEnd)}
                          {data.today >= week.weekStart && data.today <= week.weekEnd ? (
                            <span className="ml-2 rounded-full bg-accent-soft-strong px-2 py-0.5 text-[11px] font-medium text-accent">
                              This week
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {week.deadlineCount} deadline{week.deadlineCount === 1 ? "" : "s"} ·{" "}
                          {week.effortHours} h effort · {week.contactHours} h scheduled contact time
                        </p>
                      </div>
                      <LevelBadge level={week.level} />
                    </div>
                    {week.deadlines.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-500">No deadlines fall in this week.</p>
                    ) : (
                      <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {week.deadlines.map((d) => (
                          <li
                            key={d.id}
                            className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-surface px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900">
                                <span className="text-accent">{d.courseCode}</span> · {d.title}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="size-3.5" aria-hidden />
                                  {d.dueLabel ?? formatColomboDateTime(d.dueAt)}
                                </span>
                                <span>· {d.typeLabel}</span>
                              </p>
                            </div>
                            <Badge tone="slate">≈ {d.estimatedHours} h</Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </>
            )}
          </SectionCard>

          {/* Deadline table */}
          <SectionCard
            title="All my deadlines"
            description="Published deadlines from your enrolled offerings in this term."
            actions={
              <Tabs
                items={[
                  { key: "upcoming", label: "Upcoming", count: upcoming.length },
                  { key: "all", label: "All", count: data.deadlines.length },
                ]}
                value={deadlineTab}
                onChange={(k) => setDeadlineTab(k as "upcoming" | "all")}
              />
            }
            bodyClassName="p-0 sm:p-0"
          >
            {listDeadlines.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={ClipboardList}
                  title={deadlineTab === "upcoming" ? "No upcoming deadlines" : "No published deadlines yet"}
                  description="When your lecturers publish assignments or other deadlines, they will appear here with their effort estimates."
                />
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {listDeadlines.map((d) => {
                  const past = new Date(d.dueAt).getTime() < now;
                  return (
                    <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="indigo">{d.courseCode}</Badge>
                          <span className={cn("text-sm font-medium", past ? "text-slate-500" : "text-slate-900")}>
                            {d.title}
                          </span>
                          <Badge tone="outline">{d.typeLabel}</Badge>
                          {past ? <Badge tone="slate">Past</Badge> : null}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {d.courseTitle} · Due {d.dueLabel ?? formatColomboDateTime(d.dueAt)}
                        </p>
                      </div>
                      <Badge tone="slate">≈ {d.estimatedHours} h effort</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
