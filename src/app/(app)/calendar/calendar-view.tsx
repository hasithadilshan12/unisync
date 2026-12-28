"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarDays,
  Clock,
  Info,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import {
  ACTIVITY_TYPE_LABELS,
  DEADLINE_TYPES,
  SESSION_TYPES,
} from "@/lib/constants";
import { useApi, useMediaQuery } from "@/lib/client-utils";
import { qs } from "@/lib/api-client";
import {
  formatColomboDateRange,
  formatColomboDateTime,
  formatColomboShortDate,
  formatColomboTime,
} from "@/lib/time";
import {
  ActivityStatusBadge,
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Skeleton,
} from "@/components/ui";
import type { CalendarEvent, CalendarResponse, Role } from "@/types/api";

const CalendarBoard = dynamic(() => import("./calendar-board"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[520px] items-center justify-center rounded-2xl border border-slate-200 bg-surface">
      <div className="flex flex-col items-center gap-2 text-sm text-slate-500" role="status">
        <RefreshCw className="size-5 animate-spin text-accent" aria-hidden />
        Loading calendar…
      </div>
    </div>
  ),
});

const TYPE_FILTER_OPTIONS = [
  { value: "", label: "All types" },
  { value: "sessions", label: "All sessions" },
  { value: "deadlines", label: "All deadlines" },
  ...SESSION_TYPES.map((t) => ({ value: t, label: ACTIVITY_TYPE_LABELS[t] ?? t })),
  ...DEADLINE_TYPES.map((t) => ({ value: t, label: ACTIVITY_TYPE_LABELS[t] ?? t })),
];

function typeParams(value: string): string | undefined {
  if (!value) return undefined;
  if (value === "sessions") return SESSION_TYPES.join(",");
  if (value === "deadlines") return DEADLINE_TYPES.join(",");
  return value;
}

export function CalendarView({
  role,
  initialEventId,
}: {
  role: Role;
  initialEventId?: string;
}) {
  const isStaff = role !== "STUDENT";
  const isAdmin = role === "ADMIN";
  const isMobile = useMediaQuery("(max-width: 767px)");

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [offeringId, setOfferingId] = useState("");
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [knownOfferings, setKnownOfferings] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(initialEventId ?? null);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const query = qs({
    q: search || undefined,
    types: typeParams(typeFilter),
    status: statusFilter || undefined,
    offeringId: offeringId || undefined,
    includeCancelled: includeCancelled ? "true" : undefined,
  });

  const res = useApi<CalendarResponse>(`/calendar${query}`);
  const data = res.data;
  const events = useMemo(() => data?.events ?? [], [data]);

  // Accumulate offering options from every response so filtering does not shrink the list.
  useEffect(() => {
    if (!data) return;
    setKnownOfferings((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const ev of data.events) {
        const label = `${ev.courseCode} · ${ev.courseTitle} (${ev.section})`;
        if (!next[ev.offeringId]) {
          next[ev.offeringId] = label;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [data]);

  const selected = useMemo(
    () => (selectedId ? (events.find((e) => e.id === selectedId) ?? null) : null),
    [events, selectedId],
  );

  const filtersActive = Boolean(search || typeFilter || statusFilter || offeringId || includeCancelled);
  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setTypeFilter("");
    setStatusFilter("");
    setOfferingId("");
    setIncludeCancelled(false);
  }

  const offeringOptions = Object.entries(knownOfferings).sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <div>
      <PageHeader
        title="Calendar"
        icon={CalendarDays}
        description={
          isStaff
            ? "Sessions and deadlines in the active term. Click any item to see details and jump to its offering."
            : "Your published sessions and deadlines for the active term. Spot overlaps and report a clash if two sessions collide."
        }
        eyebrow={
          data?.term ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <Badge tone="indigo">{data.term.isActive ? "Active term" : "Term"}</Badge>
              <span className="text-sm text-slate-500">
                {data.term.name} · {formatColomboShortDate(data.term.startDate + "T00:00:00+05:30")} –{" "}
                {formatColomboShortDate(data.term.endDate + "T00:00:00+05:30")}
              </span>
            </span>
          ) : undefined
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="md:hidden"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
            >
              Filters{filtersActive ? " (on)" : ""}
            </Button>
            {res.loading ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500" role="status">
                <RefreshCw className="size-3.5 animate-spin" aria-hidden /> Updating…
              </span>
            ) : null}
          </>
        }
      />

      {!data && res.loading ? (
        <div className="space-y-4">
          <Skeleton className="h-16 rounded-2xl" />
          <Skeleton className="h-[560px] rounded-2xl" />
        </div>
      ) : null}

      {!data && res.error ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {data ? (
        <>
          {!data.term ? (
            <Alert tone="warning" title="No active term">
              There is no active term yet, so the calendar is empty.{" "}
              {isAdmin ? (
                <Link href="/admin/terms" className="font-semibold underline">
                  Create or activate a term
                </Link>
              ) : (
                "Please check back once the academic office activates a term."
              )}
            </Alert>
          ) : (
            <>
              {res.error ? (
                <Alert tone="danger" className="mb-4">
                  Could not refresh the calendar: {res.error.message}
                </Alert>
              ) : null}

              <Card className={`mb-4 p-3.5 ${showFilters ? "block" : "hidden md:block"}`}>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                  <Field label="Search" htmlFor="cal-search">
                    <SearchInput
                      value={searchInput}
                      onChange={setSearchInput}
                      placeholder="Title or description…"
                      ariaLabel="Search sessions and deadlines"
                    />
                  </Field>
                  <Field label="Type" htmlFor="cal-type">
                    <Select
                      id="cal-type"
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value)}
                    >
                      {TYPE_FILTER_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Offering" htmlFor="cal-offering">
                    <Select
                      id="cal-offering"
                      value={offeringId}
                      onChange={(e) => setOfferingId(e.target.value)}
                    >
                      <option value="">All offerings</option>
                      {offeringOptions.map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {isStaff ? (
                    <Field label="Status" htmlFor="cal-status">
                      <Select
                        id="cal-status"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                      >
                        <option value="">All statuses I can see</option>
                        <option value="PUBLISHED">Published only</option>
                        <option value="DRAFT">Drafts only</option>
                        <option value="CANCELLED">Cancelled only</option>
                      </Select>
                    </Field>
                  ) : null}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    {isStaff ? (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={includeCancelled}
                          onChange={(e) => setIncludeCancelled(e.target.checked)}
                          className="size-4 rounded border-slate-300 accent-indigo-600"
                        />
                        Include cancelled sessions
                      </label>
                    ) : null}
                    {filtersActive ? (
                      <Button variant="ghost" size="sm" onClick={clearFilters}>
                        <RotateCcw className="size-3.5" aria-hidden /> Clear filters
                      </Button>
                    ) : null}
                  </div>
                  <Legend canSeeDrafts={Boolean(data.permissions.canSeeDrafts)} />
                </div>
              </Card>

              {events.length === 0 && !res.loading ? (
                <EmptyState
                  className="mb-4"
                  icon={CalendarDays}
                  title="No sessions or deadlines match this view"
                  description={
                    filtersActive
                      ? "Try clearing some filters to see more of your timetable."
                      : "Nothing is scheduled in the active term yet."
                  }
                  action={
                    filtersActive ? (
                      <Button variant="outline" size="sm" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              ) : null}

              <div className="opacity-100 transition-opacity" aria-busy={res.loading}>
                <CalendarBoard events={events} onEventClick={setSelectedId} mobile={isMobile} />
              </div>

              <p className="mt-3 text-xs text-slate-400">
                Tip: in week or day view, scroll down to see evening items. Deadlines appear as rose
                blocks at their due time. All times are Asia/Colombo (UTC+05:30).
              </p>
            </>
          )}
        </>
      ) : null}

      <EventDrawer
        event={selected}
        onClose={() => setSelectedId(null)}
        role={role}
        isStaff={isStaff}
        isAdmin={isAdmin}
      />
    </div>
  );
}

function Legend({ canSeeDrafts }: { canSeeDrafts: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600" aria-label="Legend">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-indigo-600" aria-hidden /> Published session
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-rose-600" aria-hidden /> Published deadline
      </span>
      {canSeeDrafts ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm border border-indigo-400 bg-accent-soft-strong" aria-hidden /> Draft
        </span>
      ) : null}
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm border border-slate-300 bg-slate-100" aria-hidden /> Cancelled
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="font-semibold text-accent" aria-hidden>
          ↻
        </span>{" "}
        Rescheduled
      </span>
    </div>
  );
}

function EventDrawer({
  event,
  onClose,
  role,
  isStaff,
  isAdmin,
}: {
  event: CalendarEvent | null;
  onClose: () => void;
  role: Role;
  isStaff: boolean;
  isAdmin: boolean;
}) {
  const isDeadline = event?.schedulingKind === "DEADLINE";
  const workspaceHref = event
    ? `${isAdmin ? "/admin/offerings" : "/offerings"}/${event.offeringId}?activity=${event.id}`
    : "#";

  return (
    <Modal
      open={Boolean(event)}
      onClose={onClose}
      variant="drawer"
      title={
        event ? (
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="indigo">{event.courseCode}</Badge>
            <span className="text-slate-900">{event.title}</span>
          </span>
        ) : (
          ""
        )
      }
      description={event ? `${event.courseTitle} · Section ${event.section}` : undefined}
      footer={
        event ? (
          <>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            {role === "STUDENT" && event.status === "PUBLISHED" && !isDeadline ? (
              <Link href={`/reports?activity=${event.id}`}>
                <Button variant="primary">
                  <ShieldAlert className="size-4" aria-hidden /> Report a clash
                </Button>
              </Link>
            ) : null}
            {isStaff ? (
              <Link href={workspaceHref}>
                <Button variant="primary">
                  Open in offering workspace <ArrowUpRight className="size-4" aria-hidden />
                </Button>
              </Link>
            ) : null}
          </>
        ) : undefined
      }
    >
      {event ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <ActivityStatusBadge status={event.status} />
            <Badge tone={isDeadline ? "rose" : "slate"}>
              {event.typeLabel}
              {isDeadline ? " (deadline)" : ""}
            </Badge>
            {event.isRescheduled ? <Badge tone="amber">Rescheduled</Badge> : null}
            {event.seriesId ? <Badge tone="outline">Part of a weekly series</Badge> : null}
          </div>

          {event.isRescheduled && event.rescheduledFrom ? (
            <Alert tone="warning" title="This item was rescheduled">
              <div className="space-y-1.5">
                <p>
                  <span className="font-medium">Was:</span>{" "}
                  {isDeadline && event.rescheduledFrom.oldDueAt
                    ? `Due ${formatColomboDateTime(event.rescheduledFrom.oldDueAt)}`
                    : event.rescheduledFrom.oldStartAt && event.rescheduledFrom.oldEndAt
                      ? formatColomboDateRange(
                          event.rescheduledFrom.oldStartAt,
                          event.rescheduledFrom.oldEndAt,
                        )
                      : "—"}
                </p>
                <p>
                  <span className="font-medium">Now:</span>{" "}
                  {isDeadline && event.dueAt
                    ? `Due ${formatColomboDateTime(event.dueAt)}`
                    : event.startAt && event.endAt
                      ? formatColomboDateRange(event.startAt, event.endAt)
                      : "—"}
                </p>
                {event.rescheduledFrom.reason ? (
                  <p>
                    <span className="font-medium">Reason given:</span> {event.rescheduledFrom.reason}
                  </p>
                ) : null}
                {event.rescheduledFrom.changedAt ? (
                  <p className="text-xs opacity-80">
                    Changed {formatColomboDateTime(event.rescheduledFrom.changedAt)}
                  </p>
                ) : null}
              </div>
            </Alert>
          ) : null}

          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Clock className="size-3.5" aria-hidden /> {isDeadline ? "Due" : "When"}
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {isDeadline && event.dueAt
                  ? formatColomboDateTime(event.dueAt)
                  : event.startAt && event.endAt
                    ? formatColomboDateRange(event.startAt, event.endAt)
                    : "—"}
              </dd>
              {!isDeadline && event.startAt ? (
                <dd className="mt-0.5 text-xs text-slate-500">
                  Starts at {formatColomboTime(event.startAt)} Colombo time
                </dd>
              ) : null}
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <UserRound className="size-3.5" aria-hidden /> Lecturer
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {event.lecturerName ?? "Not assigned"}
              </dd>
              {isDeadline && event.estimatedHours !== null ? (
                <dd className="mt-0.5 text-xs text-slate-500">Estimated effort ≈ {event.estimatedHours} h</dd>
              ) : null}
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <MapPin className="size-3.5" aria-hidden /> Location
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {event.location ?? (isDeadline ? "Not applicable for deadlines" : "Not specified")}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Info className="size-3.5" aria-hidden /> Offering
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {event.courseCode} — {event.courseTitle}
              </dd>
              <dd className="mt-0.5 text-xs text-slate-500">
                {event.programmeCode} · Section {event.section}
              </dd>
            </div>
          </dl>

          {event.description ? (
            <div>
              <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Description</p>
              <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line text-slate-700">
                {event.description}
              </p>
            </div>
          ) : null}

          {role === "STUDENT" && event.status === "PUBLISHED" && !isDeadline ? (
            <Alert tone="info" title="See a clash with this session?">
              If this session overlaps another published session you are enrolled in, report it so your
              lecturers and coordinator can resolve it.
            </Alert>
          ) : null}

          {isStaff && event.permissions ? (
            <p className="text-xs text-slate-500">
              {event.permissions.canPublish
                ? "This is a draft. Open the offering workspace to edit or publish it."
                : event.permissions.canReschedule || event.permissions.canCancel
                  ? "Open the offering workspace to reschedule or cancel this published item."
                  : "You can view this activity, but changes are managed by its owning offering."}
            </p>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
