"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageSquareWarning,
  ShieldAlert,
  TriangleAlert,
  Users,
} from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import {
  formatColomboDateRange,
  formatColomboDateTime,
  formatMinutes,
  overlapMinutes,
} from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  ReportStatusBadge,
  SectionCard,
  Skeleton,
  Textarea,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { ReportActivitySummary, ReportDetail, Role } from "@/types/api";

function SessionCard({
  label,
  activity,
  href,
}: {
  label: string;
  activity: ReportActivitySummary;
  href: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">{label}</p>
        <Badge tone={activity.status === "PUBLISHED" ? "emerald" : activity.status === "CANCELLED" ? "slate" : "amber"}>
          {activity.status}
        </Badge>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Badge tone="indigo">{activity.courseCode}</Badge>
        <h3 className="text-base font-semibold text-slate-900">{activity.title}</h3>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {activity.courseTitle} · Section {activity.section}
      </p>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex items-start gap-2 text-slate-700">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />
          <div>
            <dt className="sr-only">When</dt>
            <dd>
              {activity.startAt && activity.endAt
                ? formatColomboDateRange(activity.startAt, activity.endAt)
                : "Not scheduled"}
            </dd>
          </div>
        </div>
        <div className="flex items-start gap-2 text-slate-600">
          <Users className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />
          <div>
            <dt className="sr-only">Programme</dt>
            <dd>
              {activity.termName} · offering <span className="text-slate-500">{activity.offeringId.slice(0, 8)}…</span>
            </dd>
          </div>
        </div>
      </dl>
      <div className="mt-3 border-t border-slate-100 pt-3">
        <Link
          href={href}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
        >
          Open offering workspace <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </div>
  );
}

export function ReportDetailView({ reportId, role }: { reportId: string; role: Role }) {
  const toast = useToast();
  const isAdmin = role === "ADMIN";
  const isStudent = role === "STUDENT";
  const backHref = isAdmin ? "/admin/reports" : "/reports";

  const res = useApi<ReportDetail>(`/conflict-reports/${reportId}`);
  const data = res.data;

  const [confirming, setConfirming] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusModal, setStatusModal] = useState<null | "RESOLVED" | "DISMISSED">(null);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  if (res.error && !data) {
    return (
      <div>
        <BackLink href={backHref} />
        <ErrorState message={res.error.message} onRetry={res.reload} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  const { report, activities, viewer } = data;
  const low = activities.low;
  const high = activities.high;
  const active = report.status === "OPEN" || report.status === "UNDER_REVIEW";
  const overlap =
    low?.startAt && low?.endAt && high?.startAt && high?.endAt
      ? overlapMinutes(
          new Date(low.startAt),
          new Date(low.endAt),
          new Date(high.startAt),
          new Date(high.endAt),
        )
      : 0;
  const baseOfferingPath = isAdmin ? "/admin/offerings" : "/offerings";

  async function confirmReport() {
    setConfirming(true);
    try {
      await api(`/conflict-reports/${reportId}/confirm`, { method: "POST" });
      toast.success("Confirmation added", "Thank you — your lecturers and coordinator can see you are affected.");
      res.reload();
    } catch (err) {
      if (err instanceof ApiClientError && (err.code === "ALREADY_CONFIRMED" || err.code === "REPORT_CLOSED")) {
        toast.info("Already recorded", err.message);
        res.reload();
      } else {
        toast.error("Could not confirm the report", errorMessage(err));
      }
    } finally {
      setConfirming(false);
    }
  }

  async function changeStatus(next: "UNDER_REVIEW" | "RESOLVED" | "DISMISSED", resolutionNote: string | null) {
    setStatusBusy(true);
    try {
      await api(`/conflict-reports/${reportId}/status`, {
        method: "PATCH",
        body: { status: next, resolutionNote },
      });
      toast.success(
        next === "UNDER_REVIEW"
          ? "Report marked as under review"
          : next === "RESOLVED"
            ? "Report resolved"
            : "Report dismissed",
        "The reporter and everyone who confirmed the report have been notified.",
      );
      setStatusModal(null);
      setNote("");
      setNoteError(null);
      setModalError(null);
      res.reload();
    } catch (err) {
      const message = errorMessage(err);
      if (statusModal) {
        setModalError(message);
        if (err instanceof ApiClientError) setNoteError(err.fieldErrors?.resolutionNote?.[0] ?? null);
      } else {
        toast.error("Could not update the report", message);
      }
    } finally {
      setStatusBusy(false);
    }
  }

  function submitTerminal() {
    const trimmed = note.trim();
    if (trimmed.length < 3) {
      setNoteError("Please add a short note (at least 3 characters) explaining your decision.");
      return;
    }
    if (trimmed.length > 500) {
      setNoteError("Keep the note under 500 characters.");
      return;
    }
    if (statusModal) void changeStatus(statusModal, trimmed);
  }

  return (
    <div>
      <BackLink href={backHref} />

      <PageHeader
        title="Conflict report"
        icon={MessageSquareWarning}
        eyebrow={
          <div className="flex flex-wrap items-center gap-2">
            <ReportStatusBadge status={report.status} />
            <span className="text-sm text-slate-500">
              Reported {formatColomboDateTime(report.createdAt)}
            </span>
          </div>
        }
        description="What the student reported, the two overlapping sessions, and the decision history."
      />

      {res.error ? (
        <Alert tone="danger" className="mb-4">
          Could not refresh: {res.error.message}
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {/* Sessions */}
          <div>
            {overlap > 0 ? (
              <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-900">
                <TriangleAlert className="mt-0.5 size-4.5 shrink-0 text-rose-600" aria-hidden />
                <p>
                  According to the current timetable these sessions still overlap by{" "}
                  <span className="font-semibold">{formatMinutes(overlap)}</span>.
                </p>
              </div>
            ) : (
              <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900">
                <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-emerald-600" aria-hidden />
                <p>
                  In the current timetable these sessions no longer overlap. If they were rescheduled after
                  the report, you can mark the report resolved.
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {low ? (
                <SessionCard
                  label="Session A"
                  activity={low}
                  href={`${baseOfferingPath}/${low.offeringId}?activity=${low.id}`}
                />
              ) : null}
              {high ? (
                <SessionCard
                  label="Session B"
                  activity={high}
                  href={`${baseOfferingPath}/${high.offeringId}?activity=${high.id}`}
                />
              ) : null}
            </div>
          </div>

          {/* Student report */}
          <SectionCard title="What was reported">
            <p className="text-sm leading-relaxed whitespace-pre-line text-slate-700">{report.description}</p>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-3.5" aria-hidden /> Submitted {formatColomboDateTime(report.createdAt)}
              </span>
              {report.updatedAt !== report.createdAt ? (
                <span>Last updated {formatColomboDateTime(report.updatedAt)}</span>
              ) : null}
            </div>
          </SectionCard>

          {/* Resolution */}
          {!active ? (
            <SectionCard
              title={report.status === "RESOLVED" ? "Resolution" : "Dismissal"}
              description={report.resolvedAt ? `Decided ${formatColomboDateTime(report.resolvedAt)}` : undefined}
            >
              <p className="text-sm leading-relaxed whitespace-pre-line text-slate-700">
                {report.resolutionNote ?? "No note was recorded."}
              </p>
            </SectionCard>
          ) : null}

          {/* Admin-only details */}
          {isAdmin ? (
            <>
              <SectionCard title="Reporter" description="Only administrators can see who submitted a report from the list view.">
                {data.reporter ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-medium text-slate-900">{data.reporter.fullName}</span>
                    {data.reporter.registrationNo ? (
                      <Badge tone="outline">{data.reporter.registrationNo}</Badge>
                    ) : null}
                    <span className="text-slate-500">{data.reporter.email}</span>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Reporter details unavailable.</p>
                )}
              </SectionCard>

              <SectionCard
                title="Confirmations"
                description="Other students who confirmed they are affected by this clash."
                actions={<Badge tone="sky">{data.confirmations?.length ?? 0} confirmed</Badge>}
                bodyClassName="p-0"
              >
                {!data.confirmations || data.confirmations.length === 0 ? (
                  <div className="p-5">
                    <p className="text-sm text-slate-500">No other student has confirmed this report yet.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.confirmations.map((c) => (
                      <li key={c.studentId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900">
                            {c.fullName}
                            {c.registrationNo ? (
                              <span className="ml-2 text-xs font-normal text-slate-500">{c.registrationNo}</span>
                            ) : null}
                          </p>
                          <p className="text-xs text-slate-500">{c.email}</p>
                        </div>
                        <span className="text-xs text-slate-400">Confirmed {formatColomboDateTime(c.confirmedAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            </>
          ) : null}
        </div>

        {/* Side panel */}
        <div className="space-y-5">
          <Card className="p-5">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Status</p>
            <div className="mt-2 flex items-center gap-2">
              <ReportStatusBadge status={report.status} />
              <span className="text-sm text-slate-500">
                {report.status === "OPEN"
                  ? "Waiting to be reviewed"
                  : report.status === "UNDER_REVIEW"
                    ? "Someone is looking into it"
                    : report.status === "RESOLVED"
                      ? "Fixed or accepted"
                      : "Closed without action"}
              </span>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-sm text-slate-600">
              <Users className="size-4 text-slate-400" aria-hidden />
              {report.confirmationCount} student confirmation{report.confirmationCount === 1 ? "" : "s"}
            </p>

            {/* Student actions */}
            {isStudent ? (
              <div className="mt-4 border-t border-slate-100 pt-4">
                {viewer.canConfirm ? (
                  <>
                    <p className="text-sm text-slate-600">
                      Are you also affected by this clash? Confirming adds your voice without creating a
                      duplicate report.
                    </p>
                    <Button className="mt-3 w-full" loading={confirming} onClick={confirmReport}>
                      <CheckCircle2 className="size-4" aria-hidden /> I am affected too — confirm
                    </Button>
                  </>
                ) : viewer.reportedByMe ? (
                  <Alert tone="info">You reported this clash. Your lecturers, coordinator and admin have been notified.</Alert>
                ) : viewer.confirmedByMe ? (
                  <Alert tone="success" title="You confirmed this report">
                    You will be notified when its status changes.
                  </Alert>
                ) : active ? (
                  <p className="text-sm text-slate-500">No action is needed from you.</p>
                ) : (
                  <p className="text-sm text-slate-500">
                    This report is closed. You can still view what was decided above.
                  </p>
                )}
              </div>
            ) : null}

            {/* Staff actions */}
            {!isStudent ? (
              <div className="mt-4 border-t border-slate-100 pt-4">
                {viewer.canResolve ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
                      Decide what happens next
                    </p>
                    {report.status === "OPEN" ? (
                      <Button
                        variant="outline"
                        className="w-full"
                        loading={statusBusy && !statusModal}
                        onClick={() => changeStatus("UNDER_REVIEW", null)}
                      >
                        <ShieldAlert className="size-4" aria-hidden /> Start review
                      </Button>
                    ) : null}
                    {report.status === "UNDER_REVIEW" ? (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
                        <ShieldAlert className="size-3.5" aria-hidden /> This report is under review.
                      </p>
                    ) : null}
                    <Button
                      variant="success"
                      className="w-full"
                      onClick={() => {
                        setNote("");
                        setNoteError(null);
                        setModalError(null);
                        setStatusModal("RESOLVED");
                      }}
                    >
                      <CheckCircle2 className="size-4" aria-hidden /> Resolve report
                    </Button>
                    <Button
                      variant="danger-soft"
                      className="w-full"
                      onClick={() => {
                        setNote("");
                        setNoteError(null);
                        setModalError(null);
                        setStatusModal("DISMISSED");
                      }}
                    >
                      Dismiss report
                    </Button>
                    <p className="text-xs leading-relaxed text-slate-500">
                      The reporter and confirming students are notified with your note. Resolved and
                      dismissed reports cannot be reopened.
                    </p>
                  </div>
                ) : (
                  <p className="text-sm leading-relaxed text-slate-500">
                    {active
                      ? "Only administrators and coordinators responsible for the affected programmes can change this report's status."
                      : "This report is closed and can no longer be changed."}
                  </p>
                )}
              </div>
            ) : null}
          </Card>

          <Card className="p-5">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">What happens next?</p>
            <ul className="mt-2 space-y-2 text-sm leading-relaxed text-slate-600">
              <li>• Lecturers, the programme coordinator and admins were notified when this was reported.</li>
              <li>• A coordinator or admin reviews the sessions and either resolves or dismisses the report with a note.</li>
              <li>• Everyone who reported or confirmed it is notified when the status changes.</li>
            </ul>
          </Card>
        </div>
      </div>

      {/* Resolution note dialog */}
      <Modal
        open={statusModal !== null}
        onClose={() => {
          if (!statusBusy) setStatusModal(null);
        }}
        title={statusModal === "RESOLVED" ? "Resolve conflict report" : "Dismiss conflict report"}
        description={
          statusModal === "RESOLVED"
            ? "Explain how the clash was resolved (for example, one session was moved). This note is shown to the students."
            : "Explain why no timetable change is needed. This note is shown to the students."
        }
        size="md"
        busy={statusBusy}
        footer={
          <>
            <Button variant="outline" onClick={() => setStatusModal(null)} disabled={statusBusy}>
              Cancel
            </Button>
            <Button
              variant={statusModal === "RESOLVED" ? "success" : "danger"}
              loading={statusBusy}
              onClick={submitTerminal}
            >
              {statusModal === "RESOLVED" ? "Resolve and notify students" : "Dismiss and notify students"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {modalError ? <Alert tone="danger">{modalError}</Alert> : null}
          {low && high ? (
            <div className="rounded-xl bg-slate-50 px-3.5 py-3 text-sm text-slate-700">
              <span className="font-medium">{low.courseCode}</span> “{low.title}” ↔{" "}
              <span className="font-medium">{high.courseCode}</span> “{high.title}”
            </div>
          ) : null}
          <Field
            label={statusModal === "RESOLVED" ? "Resolution note" : "Reason for dismissing"}
            htmlFor="resolution-note"
            error={noteError ?? undefined}
            hint={`${note.trim().length}/500 characters · required, shown to students`}
            required
          >
            <Textarea
              id="resolution-note"
              autoFocus
              rows={4}
              maxLength={500}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (noteError) setNoteError(null);
              }}
              placeholder={
                statusModal === "RESOLVED"
                  ? "e.g. The IT2020 lecture was moved to 14:00, so the overlap is gone."
                  : "e.g. Both sessions are for different student batches; no shared students are affected."
              }
              aria-invalid={Boolean(noteError) || undefined}
            />
          </Field>
          <p className="text-xs text-slate-500">
            <ExternalLink className="mr-1 inline size-3" aria-hidden />
            This decision is recorded in the audit log and cannot be undone.
          </p>
        </div>
      </Modal>
    </div>
  );
}

function BackLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-indigo-700"
    >
      <ArrowLeft className="size-4" aria-hidden /> Back to conflict reports
    </Link>
  );
}
