"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Flame,
  Info,
  LayoutGrid,
  RotateCcw,
  Scale,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useApi } from "@/lib/client-utils";
import { qs } from "@/lib/api-client";
import { formatColomboDateTime, formatColomboShortDate } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LevelBadge,
  PageHeader,
  SectionCard,
  Select,
  Skeleton,
  StatCard,
  tdClass,
  thClass,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type { OverviewWeek, Role, WorkloadLevel, WorkloadOverviewResponse } from "@/types/api";

function weekLabel(weekStart: string): string {
  return formatColomboShortDate(`${weekStart}T00:00:00+05:30`);
}

const LEVEL_BAR: Record<WorkloadLevel, string> = {
  OK: "bg-emerald-500",
  MEDIUM: "bg-amber-500",
  HIGH: "bg-rose-500",
};

function cellClass(level: WorkloadLevel | null, hasDeadlines: boolean): string {
  if (!hasDeadlines || !level) return "bg-slate-50 text-slate-300";
  if (level === "HIGH") return "bg-rose-500 text-white";
  if (level === "MEDIUM") return "bg-amber-300 text-warning";
  return "bg-success-soft-strong text-success";
}

function StaffWeekChart({
  weeks,
  selected,
  onSelect,
}: {
  weeks: OverviewWeek[];
  selected: string | null;
  onSelect: (weekStart: string) => void;
}) {
  const max = Math.max(1, ...weeks.map((w) => w.effortHours));
  return (
    <div className="thin-scroll overflow-x-auto pb-1">
      <div className="flex min-w-max items-end gap-1.5" role="group" aria-label="Weekly workload by week">
        {weeks.map((w) => {
          const isSelected = w.weekStart === selected;
          const heightPct = w.effortHours > 0 ? Math.max(8, Math.round((w.effortHours / max) * 100)) : 3;
          return (
            <button
              key={w.weekStart}
              type="button"
              onClick={() => onSelect(w.weekStart)}
              aria-pressed={isSelected}
              title={`Week of ${weekLabel(w.weekStart)}: ${w.deadlineCount} deadline(s), ${w.effortHours} h effort, max level ${w.maxLevel}, ${w.cellCount} offering(s) flagged`}
              className={cn(
                "flex w-14 shrink-0 flex-col items-center gap-1.5 rounded-lg px-1 pt-1 pb-1.5 transition",
                isSelected ? "bg-accent-soft ring-1 ring-accent-line" : "hover:bg-slate-50",
              )}
            >
              <span className="text-[10px] leading-none font-medium text-slate-400 tabular-nums">
                {w.effortHours > 0 ? `${w.effortHours}h` : ""}
              </span>
              <span className="flex h-24 w-full items-end justify-center">
                <span
                  className={cn(
                    "w-6 rounded-t-md transition-all",
                    LEVEL_BAR[w.maxLevel],
                    w.effortHours === 0 && "bg-slate-200",
                  )}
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
                  w.isCurrent ? "bg-indigo-500" : "bg-transparent",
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

export function StaffWorkload({ role }: { role: Exclude<Role, "STUDENT"> }) {
  const isAdmin = role === "ADMIN";
  const base = isAdmin ? "/admin/offerings" : "/offerings";

  const [programmeId, setProgrammeId] = useState("");
  const [offeringId, setOfferingId] = useState("");
  const [knownOfferings, setKnownOfferings] = useState<{ id: string; label: string }[]>([]);
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null);

  const query = qs({ programmeId: programmeId || undefined, offeringId: offeringId || undefined });
  const res = useApi<WorkloadOverviewResponse>(`/workload/overview${query}`);
  const data = res.data;

  useEffect(() => {
    if (!data || offeringId) return;
    setKnownOfferings(
      data.offerings.map((o) => ({
        id: o.id,
        label: `${o.courseCode} · ${o.courseTitle} (${o.section})`,
      })),
    );
  }, [data, offeringId]);

  const week = useMemo(() => {
    if (!data) return null;
    return (
      data.weeks.find((w) => w.weekStart === selectedWeek) ??
      data.weeks.find((w) => w.isCurrent) ??
      data.weeks.find((w) => w.maxLevel !== "OK") ??
      data.weeks[0] ??
      null
    );
  }, [data, selectedWeek]);

  const cellIndex = useMemo(() => {
    const map = new Map<string, Map<string, OverviewWeek["cells"][number]>>();
    if (!data) return map;
    for (const w of data.weeks) {
      map.set(w.weekStart, new Map(w.cells.map((c) => [c.offeringId, c])));
    }
    return map;
  }, [data]);

  if (res.error && !data) return <ErrorState message={res.error.message} onRetry={res.reload} />;
  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-64" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }

  const filtersActive = Boolean(programmeId || offeringId);
  const hots = data.hotspots;
  const scopedOfferings = data.offerings;

  return (
    <div>
      <PageHeader
        title="Workload overview"
        icon={Scale}
        description="See where published deadlines cluster for students, with no student names shown. Levels use the same thresholds students see in My Workload."
        eyebrow={
          data.term ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <Badge tone="indigo">{data.term.isActive ? "Active term" : "Term"}</Badge>
              <span className="text-sm text-slate-500">
                {data.term.name} ·{" "}
                {data.scope === "all"
                  ? "All offerings"
                  : data.scope === "programmes"
                    ? "Your coordinated programmes + your offerings"
                    : "Offerings assigned to you"}
              </span>
            </span>
          ) : undefined
        }
        actions={
          isAdmin ? (
            <a
              href="/api/v1/admin/exports/workload.csv"
              download
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-surface px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="size-3.5" aria-hidden /> Export CSV
            </a>
          ) : null
        }
      />

      {!data.term ? (
        <Alert tone="warning" title="No active term">
          There is no active term yet, so there is no workload data to show.
        </Alert>
      ) : (
        <div className="space-y-5">
          {res.error ? <Alert tone="danger">Could not refresh: {res.error.message}</Alert> : null}

          {/* Filters */}
          <Card className="p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
              <Field label="Programme" htmlFor="wl-programme">
                <Select
                  id="wl-programme"
                  value={programmeId}
                  onChange={(e) => {
                    setProgrammeId(e.target.value);
                    setOfferingId("");
                    setKnownOfferings([]);
                  }}
                >
                  <option value="">All programmes in my scope</option>
                  {data.programmes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Offering" htmlFor="wl-offering">
                <Select
                  id="wl-offering"
                  value={offeringId}
                  onChange={(e) => setOfferingId(e.target.value)}
                >
                  <option value="">All offerings</option>
                  {(knownOfferings.length > 0
                    ? knownOfferings
                    : scopedOfferings.map((o) => ({
                        id: o.id,
                        label: `${o.courseCode} · ${o.courseTitle} (${o.section})`,
                      }))
                  ).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
                {filtersActive ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setProgrammeId("");
                      setOfferingId("");
                      setKnownOfferings([]);
                    }}
                  >
                    <RotateCcw className="size-3.5" aria-hidden /> Clear filters
                  </Button>
                ) : null}
                <span className="text-xs text-slate-500">
                  {data.rules
                    ? `Medium: ${data.rules.mediumDeadlineCount}+ deadlines or ${data.rules.mediumEffortHours}+ h in ${data.rules.windowDays} days · High: ${data.rules.highDeadlineCount}+ or ${data.rules.highEffortHours}+ h`
                    : ""}
                </span>
              </div>
            </div>
          </Card>

          {data.scope === "own" && scopedOfferings.length === 0 ? (
            <EmptyState
              icon={Scale}
              title="No offerings in your scope"
              description="Ask the academic office to assign you to course offerings in the active term."
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <StatCard label="Offerings" value={data.summary.offerings} icon={LayoutGrid} tone="indigo" />
                <StatCard
                  label="Students in scope"
                  value={data.summary.students}
                  hint="Distinct enrolled students"
                  icon={Users}
                  tone="sky"
                />
                <StatCard label="Published deadlines" value={data.summary.deadlines} icon={Flame} tone="amber" />
                <StatCard label="Published sessions" value={data.summary.sessions} icon={Info} tone="slate" />
                <StatCard
                  label="Hot weeks"
                  value={data.summary.hotWeeks}
                  hint="Weeks with medium or high workload"
                  icon={TriangleAlert}
                  tone={data.summary.hotWeeks > 0 ? "rose" : "emerald"}
                />
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <SectionCard
                  className="min-w-0 lg:col-span-2"
                  title="Weekly effort and workload level"
                  description="Bars show total effort hours due that week; colour shows the worst student workload level in the week. Select a week to inspect it."
                >
                  {data.weeks.length === 0 ? (
                    <p className="text-sm text-slate-500">No term weeks available.</p>
                  ) : (
                    <>
                      <StaffWeekChart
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
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-1.5 rounded-full bg-indigo-500" aria-hidden /> Current week
                        </span>
                      </div>
                    </>
                  )}
                </SectionCard>

                <SectionCard
                  title="Hot weeks"
                  description="Weeks where at least one offering pushes students to medium or high."
                >
                  {data.weeks.filter((w) => w.maxLevel !== "OK").length === 0 ? (
                    <p className="flex items-start gap-2 text-sm text-slate-500">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                      Every week is within the balanced thresholds for all offerings in scope.
                    </p>
                  ) : (
                    <ul className="thin-scroll max-h-72 space-y-2 overflow-y-auto pr-1">
                      {data.weeks
                        .filter((w) => w.maxLevel !== "OK")
                        .map((w) => (
                          <li key={w.weekStart}>
                            <button
                              type="button"
                              onClick={() => setSelectedWeek(w.weekStart)}
                              className={cn(
                                "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition",
                                week?.weekStart === w.weekStart
                                  ? "border-accent-line bg-accent-soft/60"
                                  : "border-slate-100 bg-slate-50/60 hover:bg-slate-100/70",
                              )}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-800">
                                  {weekLabel(w.weekStart)} – {weekLabel(w.weekEnd)}
                                  {w.isCurrent ? (
                                    <span className="ml-1.5 text-[11px] font-medium text-accent">now</span>
                                  ) : null}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {w.deadlineCount} deadline{w.deadlineCount === 1 ? "" : "s"} · {w.effortHours} h ·{" "}
                                  {w.cellCount} offering{w.cellCount === 1 ? "" : "s"} flagged
                                </p>
                              </div>
                              <LevelBadge level={w.maxLevel} short />
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </SectionCard>
              </div>

              {/* Selected week details */}
              {week ? (
                <SectionCard
                  title={`Week of ${weekLabel(week.weekStart)} – ${weekLabel(week.weekEnd)}`}
                  description={`${week.deadlineCount} deadline${week.deadlineCount === 1 ? "" : "s"} · ${week.effortHours} h effort · peak level shown per offering`}
                  actions={<LevelBadge level={week.maxLevel} />}
                  bodyClassName="p-0"
                >
                  {week.cells.length === 0 ? (
                    <div className="p-5">
                      <p className="text-sm text-slate-500">No offerings in scope at this time.</p>
                    </div>
                  ) : (
                    <div className="thin-scroll overflow-x-auto">
                      <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                        <thead>
                          <tr>
                            <th className={thClass}>Offering</th>
                            <th className={thClass}>Deadlines this week</th>
                            <th className={thClass}>Effort</th>
                            <th className={thClass}>Worst 7-day window per student</th>
                            <th className={thClass}>Affected students</th>
                            <th className={thClass}>Level</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...week.cells]
                            .sort((a, b) => {
                              const rank = { HIGH: 0, MEDIUM: 1, OK: 2 } as const;
                              return (
                                rank[a.maxLevel] - rank[b.maxLevel] ||
                                b.affectedStudentCount - a.affectedStudentCount ||
                                a.courseCode.localeCompare(b.courseCode)
                              );
                            })
                            .map((c) => (
                              <tr key={c.offeringId} className={cn(c.hot && "bg-danger-soft/30")}>
                                <td className={tdClass}>
                                  <div className="flex items-center gap-2">
                                    <Badge tone="indigo">{c.courseCode}</Badge>
                                    <span className="font-medium text-slate-900">{c.courseTitle}</span>
                                  </div>
                                  <p className="mt-0.5 text-xs text-slate-500">
                                    Section {c.section} · {c.programmeCode}
                                  </p>
                                </td>
                                <td className={cn(tdClass, "tabular-nums")}>{c.deadlineCount}</td>
                                <td className={cn(tdClass, "tabular-nums")}>{c.effortHours} h</td>
                                <td className={cn(tdClass, "text-xs")}>
                                  {c.maxLevel === "OK" ? (
                                    <span className="text-slate-500">Within limits</span>
                                  ) : (
                                    <span>
                                      {c.maxStudentCount} deadline{c.maxStudentCount === 1 ? "" : "s"} ·{" "}
                                      {c.maxStudentEffort} h
                                    </span>
                                  )}
                                </td>
                                <td className={cn(tdClass, "tabular-nums")}>
                                  {c.affectedStudentCount > 0 ? (
                                    <span className="font-medium text-slate-800">{c.affectedStudentCount}</span>
                                  ) : (
                                    <span className="text-slate-400">0</span>
                                  )}
                                </td>
                                <td className={tdClass}>
                                  <LevelBadge level={c.maxLevel} short />
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </SectionCard>
              ) : null}

              {/* Heatmap */}
              <SectionCard
                title="Offering × week heatmap"
                description="Each cell is one offering in one week; the number is how many deadlines fall in that week. Click a cell to inspect the week above."
              >
                {scopedOfferings.length === 0 || data.weeks.length === 0 ? (
                  <p className="text-sm text-slate-500">No data to plot.</p>
                ) : (
                  <>
                    <div className="thin-scroll overflow-x-auto pb-2">
                      <table className="border-separate border-spacing-1 text-xs">
                        <thead>
                          <tr>
                            <th className="sticky left-0 z-10 bg-surface pr-3 text-left text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                              Offering
                            </th>
                            {data.weeks.map((w) => (
                              <th
                                key={w.weekStart}
                                className={cn(
                                  "px-1 pb-1 text-center text-[10px] font-medium whitespace-nowrap",
                                  w.isCurrent ? "text-accent" : "text-slate-400",
                                )}
                                title={`Week of ${weekLabel(w.weekStart)}`}
                              >
                                {weekLabel(w.weekStart)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {scopedOfferings.map((o) => (
                            <tr key={o.id}>
                              <th
                                scope="row"
                                className="sticky left-0 z-10 max-w-56 bg-surface pr-3 text-left font-medium whitespace-nowrap text-slate-700"
                                title={`${o.courseCode} · ${o.courseTitle} (${o.section})`}
                              >
                                <span className="text-accent">{o.courseCode}</span>{" "}
                                <span className="text-slate-700">{o.courseTitle}</span>
                              </th>
                              {data.weeks.map((w) => {
                                const cell = cellIndex.get(w.weekStart)?.get(o.id);
                                const has = Boolean(cell && cell.deadlineCount > 0);
                                const level = cell?.maxLevel ?? null;
                                return (
                                  <td key={w.weekStart} className="p-0 text-center">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedWeek(w.weekStart)}
                                      title={
                                        cell
                                          ? `${o.courseCode} (${o.section}) · week of ${weekLabel(w.weekStart)}: ${cell.deadlineCount} deadline(s), ${cell.effortHours} h, max level ${cell.maxLevel}, ${cell.affectedStudentCount} affected student(s)`
                                          : `${o.courseCode} · week of ${weekLabel(w.weekStart)}: no data`
                                      }
                                      className={cn(
                                        "flex size-8 items-center justify-center rounded-md text-[11px] font-semibold tabular-nums transition focus-visible:ring-2 focus-visible:ring-indigo-500",
                                        cellClass(level, has),
                                        week?.weekStart === w.weekStart && "ring-2 ring-accent",
                                        has && "hover:brightness-95",
                                      )}
                                    >
                                      {has ? cell!.deadlineCount : ""}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded-sm bg-slate-100 ring-1 ring-slate-200" aria-hidden /> No
                        deadlines
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded-sm bg-success-soft-strong" aria-hidden /> Balanced
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded-sm bg-amber-300" aria-hidden /> Medium
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded-sm bg-rose-500" aria-hidden /> High
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded-sm ring-2 ring-accent" aria-hidden /> Selected week
                      </span>
                    </div>
                  </>
                )}
              </SectionCard>

              {/* Hotspots */}
              <SectionCard
                title="Upcoming deadline hotspots"
                description="Upcoming published deadlines that currently push enrolled students to medium or high workload."
              >
                {hots.length === 0 ? (
                  <EmptyState
                    icon={CheckCircle2}
                    title="No upcoming hotspots"
                    description="No upcoming published deadline is currently pushing students above the medium threshold in your scope."
                  />
                ) : (
                  <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {hots.map((h) => (
                      <li
                        key={h.activityId}
                        className={cn(
                          "rounded-xl border p-4",
                          h.maxLevel === "HIGH" ? "border-danger-line bg-danger-soft/40" : "border-warning-line bg-warning-soft/40",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone="indigo">{h.courseCode}</Badge>
                              <span className="text-sm font-semibold text-slate-900">{h.title}</span>
                            </div>
                            <p className="mt-1 text-xs text-slate-600">
                              {h.courseTitle} · Section {h.section} · {h.typeLabel}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              Due {formatColomboDateTime(h.dueAt)} · ≈ {h.estimatedHours} h effort
                            </p>
                          </div>
                          <LevelBadge level={h.maxLevel} short />
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-lg bg-surface/80 px-2 py-1.5 ring-1 ring-slate-200/70">
                            <p className="text-base font-semibold text-slate-900 tabular-nums">
                              {h.affectedStudentCount}
                              <span className="text-xs font-normal text-slate-400"> / {h.enrolledCount}</span>
                            </p>
                            <p className="text-[11px] text-slate-500">students affected</p>
                          </div>
                          <div className="rounded-lg bg-surface/80 px-2 py-1.5 ring-1 ring-slate-200/70">
                            <p className="text-base font-semibold text-danger tabular-nums">{h.highStudentCount}</p>
                            <p className="text-[11px] text-slate-500">pushed to high</p>
                          </div>
                          <div className="rounded-lg bg-surface/80 px-2 py-1.5 ring-1 ring-slate-200/70">
                            <p className="text-base font-semibold text-slate-900 tabular-nums">
                              {h.worstCount} <span className="text-xs font-normal text-slate-400">/</span>{" "}
                              {h.worstEffort}h
                            </p>
                            <p className="text-[11px] text-slate-500">worst window</p>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <p className="text-[11px] text-slate-500">
                            No student names are shown in aggregate workload views.
                          </p>
                          <Link
                            href={`${base}/${h.offeringId}`}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-accent hover:bg-surface/70"
                          >
                            Review offering <ArrowRight className="size-3.5" aria-hidden />
                          </Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>

              {/* Offerings summary */}
              <SectionCard
                title="Offerings in scope"
                description="Aggregated student workload per offering for the term."
                bodyClassName="p-0"
              >
                {scopedOfferings.length === 0 ? (
                  <div className="p-5">
                    <p className="text-sm text-slate-500">No offerings match the current filters.</p>
                  </div>
                ) : (
                  <div className="thin-scroll overflow-x-auto">
                    <table className="w-full min-w-[860px] border-collapse text-left text-sm">
                      <thead>
                        <tr>
                          <th className={thClass}>Offering</th>
                          <th className={thClass}>Programme</th>
                          <th className={thClass}>Students</th>
                          <th className={thClass}>Sessions</th>
                          <th className={thClass}>Deadlines</th>
                          <th className={thClass}>Effort</th>
                          <th className={thClass}>Hot weeks</th>
                          <th className={thClass}>Peak level</th>
                          <th className={thClass} />
                        </tr>
                      </thead>
                      <tbody>
                        {scopedOfferings.map((o) => (
                          <tr key={o.id} className="hover:bg-slate-50/60">
                            <td className={tdClass}>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone="indigo">{o.courseCode}</Badge>
                                <span className="font-medium text-slate-900">{o.courseTitle}</span>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500">Section {o.section}</p>
                            </td>
                            <td className={cn(tdClass, "text-xs")}>{o.programmeCode}</td>
                            <td className={cn(tdClass, "tabular-nums")}>{o.enrolledCount}</td>
                            <td className={cn(tdClass, "tabular-nums")}>{o.sessionsCount}</td>
                            <td className={cn(tdClass, "tabular-nums")}>{o.deadlineCount}</td>
                            <td className={cn(tdClass, "tabular-nums")}>{o.effortHours} h</td>
                            <td className={cn(tdClass, "tabular-nums")}>
                              {o.hotWeeks > 0 ? (
                                <span className="font-semibold text-danger">{o.hotWeeks}</span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className={tdClass}>
                              <LevelBadge level={o.peakLevel} short />
                            </td>
                            <td className={tdClass}>
                              <Link
                                href={`${base}/${o.id}`}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-accent hover:bg-accent-soft"
                              >
                                Open <ArrowRight className="size-3.5" aria-hidden />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            </>
          )}
        </div>
      )}
    </div>
  );
}
