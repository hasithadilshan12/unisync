"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarRange, Info, Repeat } from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/client-utils";
import {
  ACTIVITY_TYPE_LABELS,
  SESSION_TYPES,
} from "@/lib/constants";
import { addMinutesToTime, minutesBetweenTimes, todayColombo } from "@/lib/datetime-input";
import { WEEKDAY_LABELS as WEEKDAY_SHORT, addDays, formatMinutes, isoWeekdayFromDateString } from "@/lib/time";
import {
  Alert,
  Button,
  Field,
  Input,
  Modal,
  Select,
  Textarea,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { OfferingLecturer } from "@/types/api";

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export function SeriesFormDialog({
  open,
  offeringId,
  termStartDate,
  termEndDate,
  lecturers,
  defaultLecturerId,
  onClose,
  onCreated,
}: {
  open: boolean;
  offeringId: string;
  termStartDate: string;
  termEndDate: string;
  lecturers: OfferingLecturer[];
  defaultLecturerId: string | null;
  onClose: () => void;
  onCreated: (seriesId: string, instanceCount: number) => void;
}) {
  const toast = useToast();
  const [type, setType] = useState<string>("LECTURE");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [lecturerId, setLecturerId] = useState("");
  const [startTime, setStartTime] = useState("10:00");
  const [duration, setDuration] = useState("60");
  const [days, setDays] = useState<number[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const today = todayColombo();
    const start = today > termStartDate && today <= termEndDate ? today : termStartDate;
    setType("LECTURE");
    setTitle("");
    setDescription("");
    setLocation("");
    setLecturerId(defaultLecturerId ?? "");
    setStartTime("10:00");
    setDuration("60");
    setDays([]);
    setStartDate(start);
    setEndDate(termEndDate);
    setErrors({});
    setFormError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const durationNumber = Number(duration);
  const endPreview =
    startTime && Number.isFinite(durationNumber) && durationNumber > 0
      ? addMinutesToTime(startTime, durationNumber)
      : "";

  const occurrencePreview = useMemo(() => {
    if (!startDate || !endDate || startDate > endDate || days.length === 0) return null;
    const sorted = [...days].sort((a, b) => a - b);
    let count = 0;
    let first: string | null = null;
    let last: string | null = null;
    let cursor = startDate;
    let guard = 0;
    while (cursor <= endDate && guard < 800) {
      if (sorted.includes(isoWeekdayFromDateString(cursor))) {
        count += 1;
        if (!first) first = cursor;
        last = cursor;
      }
      cursor = addDays(cursor, 1);
      guard += 1;
    }
    return { count, first, last };
  }, [startDate, endDate, days]);

  function toggleDay(day: number) {
    setDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)));
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = "Title is required.";
    else if (title.trim().length > 200) next.title = "Title must be at most 200 characters.";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) next.startTime = "Choose a valid start time.";
    if (!Number.isInteger(durationNumber) || durationNumber < 15) {
      next.duration = "Duration must be a whole number of at least 15 minutes.";
    } else if (durationNumber > 1440) {
      next.duration = "Duration must be at most 24 hours (1440 minutes).";
    } else if (startTime && minutesBetweenTimes("00:00", startTime) + durationNumber > 1440 && startTime >= "00:01") {
      // only flag when crossing midnight
      const [h, m] = startTime.split(":").map((n) => Number.parseInt(n, 10));
      if (h * 60 + m + durationNumber > 1440) {
        next.duration = "The session would run past midnight. Reduce the duration or start earlier.";
      }
    }
    if (days.length === 0) next.days = "Select at least one weekday.";
    if (!startDate) next.startDate = "Choose a start date.";
    else if (startDate < termStartDate || startDate > termEndDate) {
      next.startDate = `Start date must be within the term (${termStartDate} to ${termEndDate}).`;
    }
    if (!endDate) next.endDate = "Choose an end date.";
    else if (endDate > termEndDate) next.endDate = `End date must be within the term (up to ${termEndDate}).`;
    if (startDate && endDate && endDate < startDate) next.endDate = "End date must be on or after the start date.";
    if (occurrencePreview && occurrencePreview.count === 0) {
      next.days = "The selected weekdays do not fall between these dates. Widen the dates or pick other days.";
    }
    if (occurrencePreview && occurrencePreview.count > 120) {
      next.endDate = "That would create more than 120 sessions. Shorten the date range.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit() {
    setFormError(null);
    if (!validate() || !occurrencePreview) return;
    setSaving(true);
    try {
      const result = await api<{ seriesId: string; instanceCount: number; activityIds: string[] }>(
        `/offerings/${offeringId}/series`,
        {
          method: "POST",
          body: {
            type,
            title: title.trim(),
            description: description.trim() ? description.trim() : null,
            location: location.trim() ? location.trim() : null,
            startTime,
            durationMinutes: durationNumber,
            daysOfWeek: days,
            startDate,
            endDate,
            lecturerId: lecturerId || null,
          },
        },
      );
      toast.success(
        "Draft series created",
        `${result.instanceCount} draft session${result.instanceCount === 1 ? "" : "s"} created. Review them, then publish the series.`,
      );
      onCreated(result.seriesId, result.instanceCount);
    } catch (err) {
      if (err instanceof ApiClientError) {
        const mapped: Record<string, string> = {};
        const fe = err.fieldErrors ?? {};
        for (const [k, v] of Object.entries(fe)) {
          if (v?.[0]) mapped[k] = v[0];
        }
        setErrors(mapped);
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title="New weekly series"
      description="Creates a draft session for every matching weekday in the date range. Nothing is visible to students until you publish the series."
      size="xl"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            <Repeat className="size-4" aria-hidden /> Create
            {occurrencePreview ? ` ${occurrencePreview.count} draft${occurrencePreview.count === 1 ? "" : "s"}` : " draft series"}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        noValidate
      >
        {formError ? <Alert tone="danger">{formError}</Alert> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Session type" htmlFor="ser-type" error={errors.type} required>
            <Select id="ser-type" value={type} onChange={(e) => setType(e.target.value)}>
              {SESSION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACTIVITY_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Title" htmlFor="ser-title" error={errors.title} required>
            <Input
              id="ser-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder="e.g. Lecture — Web Services"
              aria-invalid={Boolean(errors.title) || undefined}
            />
          </Field>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <p className="mb-2.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Weekly pattern (Asia/Colombo time)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Starts at" htmlFor="ser-time" error={errors.startTime} required>
              <Input
                id="ser-time"
                type="time"
                value={startTime}
                step={300}
                onChange={(e) => setStartTime(e.target.value)}
                aria-invalid={Boolean(errors.startTime) || undefined}
              />
            </Field>
            <Field
              label="Duration (minutes)"
              htmlFor="ser-duration"
              error={errors.duration}
              hint={endPreview ? `Ends at ${endPreview} · ${formatMinutes(durationNumber)}` : "15 to 1440 minutes"}
              required
            >
              <Input
                id="ser-duration"
                type="number"
                inputMode="numeric"
                min={15}
                max={1440}
                step={5}
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                aria-invalid={Boolean(errors.duration) || undefined}
              />
            </Field>
            <Field label="Location" htmlFor="ser-location" error={errors.location} hint="Optional">
              <Input
                id="ser-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={200}
                placeholder="e.g. Lecture Hall 3"
              />
            </Field>
          </div>

          <div className="mt-3">
            <Field label="Repeat on" error={errors.days} required>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Weekdays">
                {DAYS.map((d) => {
                  const active = days.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleDay(d)}
                      className={
                        active
                          ? "h-9 min-w-12 rounded-lg bg-indigo-600 px-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                          : "h-9 min-w-12 rounded-lg border border-slate-300 bg-surface px-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
                      }
                    >
                      {WEEKDAY_SHORT[d]}
                    </button>
                  );
                })}
              </div>
            </Field>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="First day" htmlFor="ser-start" error={errors.startDate} required>
              <Input
                id="ser-start"
                type="date"
                value={startDate}
                min={termStartDate}
                max={termEndDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-invalid={Boolean(errors.startDate) || undefined}
              />
            </Field>
            <Field label="Last day" htmlFor="ser-end" error={errors.endDate} required>
              <Input
                id="ser-end"
                type="date"
                value={endDate}
                min={startDate || termStartDate}
                max={termEndDate}
                onChange={(e) => setEndDate(e.target.value)}
                aria-invalid={Boolean(errors.endDate) || undefined}
              />
            </Field>
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <CalendarRange className="size-3.5 text-slate-400" aria-hidden />
            {occurrencePreview
              ? occurrencePreview.count === 0
                ? "No matching weekday falls in this date range."
                : `${occurrencePreview.count} session${occurrencePreview.count === 1 ? "" : "s"} will be drafted, from ${occurrencePreview.first} to ${occurrencePreview.last}.`
              : "Pick weekdays and a date range within the term to preview how many sessions will be created."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Conducting lecturer"
            htmlFor="ser-lecturer"
            error={errors.lecturerId}
            hint="Optional — defaults to you when you are assigned to this offering."
          >
            <Select id="ser-lecturer" value={lecturerId} onChange={(e) => setLecturerId(e.target.value)}>
              <option value="">Not assigned</option>
              {lecturers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.fullName}
                  {l.role === "COORDINATOR" ? " (Coordinator)" : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Description"
            htmlFor="ser-desc"
            error={errors.description}
            hint={`${description.length}/2000 · optional`}
          >
            <Textarea
              id="ser-desc"
              rows={2}
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Topics, materials or notes for students…"
            />
          </Field>
        </div>

        <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
          <Info className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
          Drafts are private. Publishing the series checks every session for clashes and workload warnings, and
          asks for an override reason if any session clashes with an already published session. Sessions that
          fall in the past are skipped automatically when you publish.
        </p>
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          Create draft series
        </button>
      </form>
    </Modal>
  );
}
