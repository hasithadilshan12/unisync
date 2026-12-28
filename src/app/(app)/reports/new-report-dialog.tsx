"use client";

import { useEffect, useMemo, useState } from "react";
import { ShieldAlert, TriangleAlert } from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import {
  formatColomboDateRange,
  formatMinutes,
  overlapMinutes,
} from "@/lib/time";
import { Alert, Button, Field, Modal, Select, Textarea } from "@/components/ui";
import type { CalendarEvent, CalendarResponse, SubmitReportResponse } from "@/types/api";

type SessionOption = CalendarEvent & { startAt: string; endAt: string };

function sessionLabel(s: SessionOption): string {
  return `${s.courseCode} · ${s.title} — ${formatColomboDateRange(s.startAt, s.endAt)}`;
}

export function NewReportDialog({
  open,
  onClose,
  initialActivityId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  initialActivityId?: string;
  onCreated: (result: SubmitReportResponse) => void;
}) {
  const cal = useApi<CalendarResponse>(open ? "/calendar" : null);
  const [activityAId, setActivityAId] = useState("");
  const [activityBId, setActivityBId] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset the form each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setActivityAId(initialActivityId ?? "");
    setActivityBId("");
    setDescription("");
    setErrors({});
    setFormError(null);
    setSubmitting(false);
  }, [open, initialActivityId]);

  const sessions = useMemo<SessionOption[]>(() => {
    const events = cal.data?.events ?? [];
    return events
      .filter(
        (e): e is SessionOption =>
          e.schedulingKind === "SESSION" &&
          e.status === "PUBLISHED" &&
          typeof e.startAt === "string" &&
          typeof e.endAt === "string",
      )
      .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());
  }, [cal.data]);

  const selectedA = sessions.find((s) => s.id === activityAId) ?? null;

  const overlapping = useMemo(() => {
    if (!selectedA) return [];
    const aStart = new Date(selectedA.startAt);
    const aEnd = new Date(selectedA.endAt);
    return sessions
      .filter((s) => s.id !== selectedA.id)
      .filter((s) => overlapMinutes(aStart, aEnd, new Date(s.startAt), new Date(s.endAt)) > 0)
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  }, [sessions, selectedA]);

  const selectedB = overlapping.find((s) => s.id === activityBId) ?? null;
  const overlap = useMemo(() => {
    if (!selectedA || !selectedB) return 0;
    return overlapMinutes(
      new Date(selectedA.startAt),
      new Date(selectedA.endAt),
      new Date(selectedB.startAt),
      new Date(selectedB.endAt),
    );
  }, [selectedA, selectedB]);

  const trimmed = description.trim();
  const descTooShort = description.length > 0 && trimmed.length < 5;

  async function submit() {
    setFormError(null);
    const next: Record<string, string[]> = {};
    if (!activityAId) next.activityAId = ["Choose the first session."];
    if (!activityBId) next.activityBId = ["Choose the second, overlapping session."];
    if (trimmed.length < 5) next.description = ["Please describe the clash in at least 5 characters."];
    if (trimmed.length > 500) next.description = ["Description must be at most 500 characters."];
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const result = await api<SubmitReportResponse>("/conflict-reports", {
        method: "POST",
        body: { activityAId, activityBId, description: trimmed },
      });
      onCreated(result);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrors(err.fieldErrors ?? {});
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Report a session clash"
      description="Pick two published sessions that overlap in time. Your lecturers, coordinator and admin will be notified."
      size="lg"
      busy={submitting}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} loading={submitting} disabled={cal.loading || sessions.length === 0}>
            <ShieldAlert className="size-4" aria-hidden /> Submit report
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {formError ? <Alert tone="danger">{formError}</Alert> : null}

        {cal.loading ? (
          <p className="text-sm text-slate-500">Loading your published sessions…</p>
        ) : cal.error ? (
          <Alert tone="danger" title="Could not load your sessions">
            {cal.error.message}
          </Alert>
        ) : sessions.length < 2 ? (
          <Alert tone="info" title="Not enough published sessions to report">
            You need at least two published sessions in your enrolled courses for the active term before
            you can report an overlap.
          </Alert>
        ) : (
          <>
            <Field
              label="First session"
              htmlFor="report-a"
              error={errors.activityAId?.[0]}
              hint="Overlapping published sessions in your enrolled courses, newest first."
              required
            >
              <Select
                id="report-a"
                value={activityAId}
                onChange={(e) => {
                  setActivityAId(e.target.value);
                  setActivityBId("");
                }}
                aria-invalid={Boolean(errors.activityAId) || undefined}
              >
                <option value="">Select a session…</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {sessionLabel(s)}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label="Second session (must overlap)"
              htmlFor="report-b"
              error={errors.activityBId?.[0]}
              hint={
                selectedA
                  ? overlapping.length === 0
                    ? "No published session overlaps this one — there is nothing to report."
                    : `${overlapping.length} published session${overlapping.length === 1 ? "" : "s"} overlap${overlapping.length === 1 ? "s" : ""} this one.`
                  : "Choose the first session to see overlapping sessions."
              }
              required
            >
              <Select
                id="report-b"
                value={activityBId}
                onChange={(e) => setActivityBId(e.target.value)}
                disabled={!selectedA || overlapping.length === 0}
                aria-invalid={Boolean(errors.activityBId) || undefined}
              >
                <option value="">Select the overlapping session…</option>
                {overlapping.map((s) => (
                  <option key={s.id} value={s.id}>
                    {sessionLabel(s)}
                  </option>
                ))}
              </Select>
            </Field>

            {selectedA && selectedB && overlap > 0 ? (
              <div className="rounded-xl border border-warning-line bg-warning-soft p-3.5 text-sm text-warning">
                <p className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                  <span>
                    <span className="font-semibold">{selectedA.courseCode}</span> “{selectedA.title}” and{" "}
                    <span className="font-semibold">{selectedB.courseCode}</span> “{selectedB.title}”
                    overlap by <span className="font-semibold">{formatMinutes(overlap)}</span>.
                  </span>
                </p>
              </div>
            ) : null}

            <Field
              label="What is the problem?"
              htmlFor="report-desc"
              error={errors.description?.[0] ?? (descTooShort ? "Please describe the clash in at least 5 characters." : undefined)}
              hint={`${trimmed.length}/500 characters · e.g. “Both lectures are scheduled at the same time and I am enrolled in both courses.”`}
              required
            >
              <Textarea
                id="report-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
                rows={4}
                placeholder="Describe how this clash affects you…"
                aria-invalid={Boolean(errors.description) || descTooShort || undefined}
              />
            </Field>

            <p className="text-xs leading-relaxed text-slate-500">
              If another student has already reported the same pair, your submission is added as a
              confirmation on the existing report instead of creating a duplicate.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
