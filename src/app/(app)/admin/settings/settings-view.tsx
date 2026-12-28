"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarRange,
  Clock,
  Gauge,
  RotateCcw,
  Save,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react";
import { api, ApiClientError, qs } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import { formatColomboDateTime, WEEKDAY_LABELS } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  ErrorState,
  Field,
  Input,
  PageHeader,
  SectionCard,
  Select,
  Skeleton,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";
import type { TermItem, WorkloadSettingsResponse } from "@/types/api";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 7];
const WEEKDAY_FULL: Record<number, string> = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday",
};

type FormState = {
  windowDays: string;
  mediumDeadlineCount: string;
  highDeadlineCount: string;
  mediumEffortHours: string;
  highEffortHours: string;
  defaultHoursAssignment: string;
  defaultHoursOtherDeadline: string;
  suggestRangeDays: string;
  dayStartTime: string;
  dayEndTime: string;
  allowedWeekdays: number[];
};

function toForm(s: WorkloadSettingsResponse["settings"] | WorkloadSettingsResponse["defaults"]): FormState {
  return {
    windowDays: String(s.windowDays),
    mediumDeadlineCount: String(s.mediumDeadlineCount),
    highDeadlineCount: String(s.highDeadlineCount),
    mediumEffortHours: String(s.mediumEffortHours),
    highEffortHours: String(s.highEffortHours),
    defaultHoursAssignment: String(s.defaultHoursAssignment),
    defaultHoursOtherDeadline: String(s.defaultHoursOtherDeadline),
    suggestRangeDays: String(s.suggestRangeDays),
    dayStartTime: s.dayStartTime,
    dayEndTime: s.dayEndTime,
    allowedWeekdays: [...s.allowedWeekdays].sort((a, b) => a - b),
  };
}

function parseIntField(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

function parseIntStrict(raw: string): number {
  if (!/^-?\d+$/.test(raw.trim())) return NaN;
  return Number(raw.trim());
}

export function SettingsView() {
  const toast = useToast();
  const [termId, setTermId] = useState("");
  const termsRes = useApi<{ data: TermItem[] }>("/terms");
  const terms = termsRes.data?.data ?? [];

  const res = useApi<WorkloadSettingsResponse>(
    `/admin/settings/workload${qs({ termId: termId || undefined })}`,
  );
  const data = res.data;

  const [form, setForm] = useState<FormState | null>(null);
  const [baseline, setBaseline] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset the form whenever a different settings payload arrives (initial load,
  // term switch, save refresh or restore defaults on the server).
  useEffect(() => {
    if (!data) return;
    const next = toForm(data.settings);
    setForm(next);
    setBaseline(next);
    setErrors({});
    setFormError(null);
  }, [data]);

  const dirty = useMemo(() => {
    if (!form || !baseline) return false;
    return JSON.stringify(form) !== JSON.stringify(baseline);
  }, [form, baseline]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setErrors((p) => ({ ...p, [key]: "" }));
    setFormError(null);
  }

  function toggleWeekday(day: number) {
    if (!form) return;
    const has = form.allowedWeekdays.includes(day);
    set(
      "allowedWeekdays",
      has ? form.allowedWeekdays.filter((d) => d !== day) : [...form.allowedWeekdays, day].sort((a, b) => a - b),
    );
  }

  function restoreDefaults() {
    if (!data || !form) return;
    const defaults = toForm(data.defaults);
    setForm(defaults);
    setErrors({});
    setFormError(null);
    toast.info(
      "Defaults loaded into the form",
      "Nothing is saved yet. Review the values and choose “Save rules” to apply them to this term.",
    );
  }

  function validate(f: FormState): { next: Record<string, string>; payload: Record<string, unknown> | null } {
    const next: Record<string, string> = {};
    const int = (raw: string, label: string, min: number, max: number, key: string): number | null => {
      const n = parseIntStrict(raw);
      if (Number.isNaN(n)) {
        next[key] = `${label} must be a whole number.`;
        return null;
      }
      if (n < min || n > max) {
        next[key] = `${label} must be between ${min} and ${max}.`;
        return null;
      }
      return n;
    };
    const dec = (raw: string, label: string, min: number, max: number, key: string): number | null => {
      const n = parseIntField(raw.trim() === "" ? "NaN" : raw);
      if (Number.isNaN(n)) {
        next[key] = `${label} must be a number.`;
        return null;
      }
      if (n < min || n > max) {
        next[key] = `${label} must be between ${min} and ${max}.`;
        return null;
      }
      return n;
    };

    const windowDays = int(f.windowDays, "Window", 1, 60, "windowDays");
    const mediumDeadlineCount = int(f.mediumDeadlineCount, "Medium deadline count", 1, 50, "mediumDeadlineCount");
    const highDeadlineCount = int(f.highDeadlineCount, "High deadline count", 1, 50, "highDeadlineCount");
    const mediumEffortHours = dec(f.mediumEffortHours, "Medium effort", 0.5, 500, "mediumEffortHours");
    const highEffortHours = dec(f.highEffortHours, "High effort", 0.5, 500, "highEffortHours");
    const defaultHoursAssignment = dec(f.defaultHoursAssignment, "Default assignment hours", 0.5, 200, "defaultHoursAssignment");
    const defaultHoursOtherDeadline = dec(
      f.defaultHoursOtherDeadline,
      "Default other-deadline hours",
      0.5,
      200,
      "defaultHoursOtherDeadline",
    );
    const suggestRangeDays = int(f.suggestRangeDays, "Suggestion range", 1, 30, "suggestRangeDays");

    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!timePattern.test(f.dayStartTime)) next.dayStartTime = "Use 24-hour time like 08:00.";
    if (!timePattern.test(f.dayEndTime)) next.dayEndTime = "Use 24-hour time like 18:00.";
    else if (timePattern.test(f.dayStartTime) && f.dayEndTime <= f.dayStartTime) {
      next.dayEndTime = "The day end time must be after the day start time.";
    }
    if (f.allowedWeekdays.length === 0) next.allowedWeekdays = "Select at least one day of the week for suggested slots.";

    if (mediumDeadlineCount !== null && highDeadlineCount !== null && highDeadlineCount < mediumDeadlineCount) {
      next.highDeadlineCount = "High threshold must be the same as or higher than the Medium threshold.";
    }
    if (mediumEffortHours !== null && highEffortHours !== null && highEffortHours < mediumEffortHours) {
      next.highEffortHours = "High threshold must be the same as or higher than the Medium threshold.";
    }

    if (Object.keys(next).length > 0) return { next, payload: null };
    return {
      next,
      payload: {
        windowDays,
        mediumDeadlineCount,
        highDeadlineCount,
        mediumEffortHours,
        highEffortHours,
        defaultHoursAssignment,
        defaultHoursOtherDeadline,
        suggestRangeDays,
        dayStartTime: f.dayStartTime,
        dayEndTime: f.dayEndTime,
        allowedWeekdays: f.allowedWeekdays,
      },
    };
  }

  async function save() {
    if (!form) return;
    setFormError(null);
    const { next, payload } = validate(form);
    setErrors(next);
    if (!payload) {
      setFormError("Some fields need attention before the rules can be saved.");
      return;
    }
    setSaving(true);
    try {
      await api<WorkloadSettingsResponse>(
        `/admin/settings/workload${qs({ termId: data?.term.id ?? (termId || undefined) })}`,
        { method: "PUT", body: payload },
      );
      toast.success(
        "Workload rules saved",
        `Future warnings and suggestions for ${data?.term.name ?? "this term"} use the new rules. Existing activities are not changed.`,
      );
      res.reload();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors ?? {})) {
          if (v?.[0]) mapped[k] = v[0];
        }
        setErrors(mapped);
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    if (!baseline) return;
    setForm(baseline);
    setErrors({});
    setFormError(null);
  }

  return (
    <div>
      <PageHeader
        title="Workload rules & suggestions"
        icon={SlidersHorizontal}
        description="Tune when UniSync warns about deadline concentration and where it suggests alternative sessions and deadline dates. Rules apply per term — the active term's rules are used for new checks and suggestions."
      />

      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:flex-row sm:items-end sm:justify-between">
        <Field label="Term" htmlFor="settings-term" className="sm:max-w-xs" hint="Each term keeps its own rules.">
          <Select
            id="settings-term"
            value={termId}
            onChange={(e) => {
              setTermId(e.target.value);
              setErrors({});
              setFormError(null);
            }}
          >
            <option value="">Active term (default)</option>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.isActive ? " (active)" : " (archived)"}
              </option>
            ))}
          </Select>
        </Field>
        {data ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone={data.term.isActive ? "emerald" : "slate"}>
              {data.term.isActive ? "Active term" : "Archived term"}
            </Badge>
            <span className="inline-flex items-center gap-1">
              <CalendarRange className="size-3.5 text-slate-400" aria-hidden />
              {data.settings.termName ?? data.term.name}
            </span>
            <span aria-hidden>·</span>
            <span>
              Last updated {formatColomboDateTime(data.settings.updatedAt)}
              {data.settings.updatedBy ? ` by ${data.settings.updatedBy.fullName}` : " (system defaults)"}
            </span>
          </div>
        ) : null}
      </div>

      {res.error && !data ? <ErrorState message={res.error.message} code={res.error.code} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="space-y-4">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      ) : null}

      {data && form ? (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          noValidate
        >
          {!data.term.isActive ? (
            <Alert tone="info" title="You are viewing an archived term's rules">
              Changes here are saved for {data.term.name} only. They will be used again if this term is ever
              reactivated; the active term&apos;s rules are not affected.
            </Alert>
          ) : null}

          {res.error ? (
            <Alert tone="danger" title="Could not refresh the latest rules">
              {res.error.message}
            </Alert>
          ) : null}

          {formError ? (
            <Alert tone="danger" title="Rules were not saved">
              {formError}
            </Alert>
          ) : null}

          <SectionCard
            title={
              <span className="inline-flex items-center gap-2">
                <Gauge className="size-4 text-indigo-500" aria-hidden /> Deadline workload thresholds
              </span>
            }
            description="For every student, UniSync adds up the estimated effort of published deadlines and counts how many fall in the window from any given day. When publishing or moving a deadline would reach a threshold, the lecturer sees a plain-language warning and must either pick a clearer date or give an override reason."
            bodyClassName="space-y-4 p-4 sm:p-5"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Field
                label="Look-ahead window (days)"
                htmlFor="set-window"
                error={errors.windowDays ?? undefined}
                hint="Count deadlines due in the next N days from the deadline being checked (1–60). Default 7."
                required
              >
                <Input
                  id="set-window"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={60}
                  step={1}
                  value={form.windowDays}
                  onChange={(e) => set("windowDays", e.target.value)}
                  aria-invalid={Boolean(errors.windowDays) || undefined}
                />
              </Field>
              <div className="hidden xl:block" aria-hidden />
              <div className="hidden xl:block" aria-hidden />
              <Field
                label="Medium warning: deadlines"
                htmlFor="set-med-count"
                error={errors.mediumDeadlineCount ?? undefined}
                hint="Warn when the window holds at least this many deadlines (default 3)."
                required
              >
                <Input
                  id="set-med-count"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={50}
                  step={1}
                  value={form.mediumDeadlineCount}
                  onChange={(e) => set("mediumDeadlineCount", e.target.value)}
                  aria-invalid={Boolean(errors.mediumDeadlineCount) || undefined}
                />
              </Field>
              <Field
                label="High warning: deadlines"
                htmlFor="set-high-count"
                error={errors.highDeadlineCount ?? undefined}
                hint="Warn more strongly at this many deadlines (default 4). Must be ≥ Medium."
                required
              >
                <Input
                  id="set-high-count"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={50}
                  step={1}
                  value={form.highDeadlineCount}
                  onChange={(e) => set("highDeadlineCount", e.target.value)}
                  aria-invalid={Boolean(errors.highDeadlineCount) || undefined}
                />
              </Field>
              <Field
                label="Medium warning: effort (hours)"
                htmlFor="set-med-hours"
                error={errors.mediumEffortHours ?? undefined}
                hint="Warn when combined effort reaches this many hours (default 20)."
                required
              >
                <Input
                  id="set-med-hours"
                  type="number"
                  inputMode="decimal"
                  min={0.5}
                  max={500}
                  step={0.5}
                  value={form.mediumEffortHours}
                  onChange={(e) => set("mediumEffortHours", e.target.value)}
                  aria-invalid={Boolean(errors.mediumEffortHours) || undefined}
                />
              </Field>
              <Field
                label="High warning: effort (hours)"
                htmlFor="set-high-hours"
                error={errors.highEffortHours ?? undefined}
                hint="Warn more strongly at this many combined hours (default 30). Must be ≥ Medium."
                required
              >
                <Input
                  id="set-high-hours"
                  type="number"
                  inputMode="decimal"
                  min={0.5}
                  max={500}
                  step={0.5}
                  value={form.highEffortHours}
                  onChange={(e) => set("highEffortHours", e.target.value)}
                  aria-invalid={Boolean(errors.highEffortHours) || undefined}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2">
              <Field
                label="Default effort: Assignments (hours)"
                htmlFor="set-def-assign"
                error={errors.defaultHoursAssignment ?? undefined}
                hint="Used when a lecturer creates an assignment deadline without entering estimated hours (default 4)."
                required
              >
                <Input
                  id="set-def-assign"
                  type="number"
                  inputMode="decimal"
                  min={0.5}
                  max={200}
                  step={0.5}
                  value={form.defaultHoursAssignment}
                  onChange={(e) => set("defaultHoursAssignment", e.target.value)}
                  aria-invalid={Boolean(errors.defaultHoursAssignment) || undefined}
                />
              </Field>
              <Field
                label="Default effort: Other deadlines (hours)"
                htmlFor="set-def-other"
                error={errors.defaultHoursOtherDeadline ?? undefined}
                hint="Used for quizzes, presentations and other deadlines without estimated hours (default 2)."
                required
              >
                <Input
                  id="set-def-other"
                  type="number"
                  inputMode="decimal"
                  min={0.5}
                  max={200}
                  step={0.5}
                  value={form.defaultHoursOtherDeadline}
                  onChange={(e) => set("defaultHoursOtherDeadline", e.target.value)}
                  aria-invalid={Boolean(errors.defaultHoursOtherDeadline) || undefined}
                />
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            title={
              <span className="inline-flex items-center gap-2">
                <Clock className="size-4 text-indigo-500" aria-hidden /> Alternative slot suggestions
              </span>
            }
            description="When a session clashes or workload is too high, UniSync proposes the clearest nearby slots. These settings control the search: how many days ahead it looks, and which times of day and weekdays are acceptable."
            bodyClassName="space-y-4 p-4 sm:p-5"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field
                label="Search range (days)"
                htmlFor="set-range"
                error={errors.suggestRangeDays ?? undefined}
                hint="How many days after the original time to search (1–30, default 14)."
                required
              >
                <Input
                  id="set-range"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={30}
                  step={1}
                  value={form.suggestRangeDays}
                  onChange={(e) => set("suggestRangeDays", e.target.value)}
                  aria-invalid={Boolean(errors.suggestRangeDays) || undefined}
                />
              </Field>
              <Field
                label="Earliest start time"
                htmlFor="set-day-start"
                error={errors.dayStartTime ?? undefined}
                hint="24-hour time, e.g. 08:00."
                required
              >
                <Input
                  id="set-day-start"
                  type="time"
                  value={form.dayStartTime}
                  onChange={(e) => set("dayStartTime", e.target.value)}
                  aria-invalid={Boolean(errors.dayStartTime) || undefined}
                />
              </Field>
              <Field
                label="Latest end time"
                htmlFor="set-day-end"
                error={errors.dayEndTime ?? undefined}
                hint="24-hour time, e.g. 18:00. Must be after the start time."
                required
              >
                <Input
                  id="set-day-end"
                  type="time"
                  value={form.dayEndTime}
                  onChange={(e) => set("dayEndTime", e.target.value)}
                  aria-invalid={Boolean(errors.dayEndTime) || undefined}
                />
              </Field>
            </div>

            <Field
              label="Allowed weekdays for suggested sessions"
              error={errors.allowedWeekdays ?? undefined}
              hint="Suggested times only fall on the days you select. Suggested deadline dates still use all days inside the term."
              required
            >
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Allowed weekdays">
                {WEEKDAY_ORDER.map((d) => {
                  const on = form.allowedWeekdays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      aria-label={WEEKDAY_FULL[d]}
                      onClick={() => toggleWeekday(d)}
                      className={cn(
                        "inline-flex h-9 min-w-14 items-center justify-center gap-1 rounded-lg border px-3 text-sm font-medium transition-colors",
                        on
                          ? "border-indigo-600 bg-indigo-600 text-white shadow-sm"
                          : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50",
                      )}
                    >
                      {on ? <span aria-hidden>✓</span> : null}
                      {WEEKDAY_LABELS[d]}
                    </button>
                  );
                })}
              </div>
            </Field>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-600">
              <p className="font-semibold text-slate-800">How suggestions are chosen</p>
              <p className="mt-1">
                UniSync searches in 15-minute steps inside {form.dayStartTime || "08:00"}–
                {form.dayEndTime || "18:00"} on the selected weekdays within the term dates. It ranks slots with no
                clash for the lecturer or enrolled students first, then the fewest affected students, then the
                closest to the original time. Deadline suggestions look for days that keep every enrolled
                student&apos;s workload below the Medium thresholds.
              </p>
            </div>
          </SectionCard>

          <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg shadow-slate-900/5 backdrop-blur">
            <div className="flex items-center gap-2 text-xs">
              {dirty ? (
                <Badge tone="amber" icon={TriangleAlert}>
                  Unsaved changes
                </Badge>
              ) : (
                <Badge tone="emerald">Saved</Badge>
              )}
              <span className="text-slate-500">
                {dirty ? "Save to apply them to this term." : "The rules below match what is stored."}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={restoreDefaults} disabled={saving}>
                <RotateCcw className="size-4" aria-hidden /> Restore defaults
              </Button>
              <Button type="button" variant="ghost" onClick={discard} disabled={!dirty || saving}>
                Discard changes
              </Button>
              <Button type="submit" loading={saving} disabled={!dirty || saving}>
                <Save className="size-4" aria-hidden /> Save rules
              </Button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}
