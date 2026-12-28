"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileUp,
  Info,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/client-utils";
import {
  Alert,
  Badge,
  Button,
  Field,
  PageHeader,
  SectionCard,
  Table,
  tdClass,
  thClass,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";
import type {
  EnrolmentImportResult,
  EnrolmentImportRow,
  StudentImportResult,
  StudentImportRow,
} from "@/types/api";

const MAX_BYTES = 1024 * 1024;

type UploadState<T> = {
  busy: boolean;
  error: string | null;
  result: T | null;
  fileName: string | null;
};

const IDLE = { busy: false, error: null, result: null, fileName: null };

export function ImportsView() {
  return (
    <div>
      <PageHeader
        title="Bulk import"
        icon={Upload}
        description="Add many student accounts or offering enrolments at once from a CSV file. Every row is checked on its own, so one bad row never stops the good rows from being imported."
      />

      <Alert tone="info" className="mb-4" title="Before you upload">
        <ul className="list-disc space-y-1 pl-4">
          <li>
            Files must be <strong>.csv</strong>, UTF-8, up to <strong>1 MB</strong>. The first row must be the header
            row exactly as shown in the template.
          </li>
          <li>
            Enrolments need the lecturer&apos;s weekly activities or the{" "}
            <Link href="/admin/offerings" className="font-semibold underline">
              offerings
            </Link>{" "}
            to exist first. Import students before enrolments.
          </li>
          <li>
            Rows that already exist (same email or registration number, or an existing enrolment) are{" "}
            <strong>skipped</strong>, not treated as errors — so re-uploading a corrected file is safe.
          </li>
        </ul>
      </Alert>

      <div className="space-y-5">
        <StudentsImportCard />
        <EnrolmentsImportCard />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

function FilePicker({
  id,
  fileName,
  onPick,
  disabled,
  hint,
}: {
  id: string;
  fileName: string | null;
  onPick: (file: File | null) => void;
  disabled?: boolean;
  hint: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          disabled={disabled}
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            onPick(file);
            // Allow picking the same file again after fixing it on disk.
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
        >
          <FileSpreadsheet className="size-4" aria-hidden /> Choose CSV file
        </Button>
        {fileName ? (
          <span className="flex min-w-0 items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800">
            <FileSpreadsheet className="size-3.5 shrink-0" aria-hidden />
            <span className="max-w-56 truncate">{fileName}</span>
            <button
              type="button"
              onClick={() => onPick(null)}
              disabled={disabled}
              className="rounded-full p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800 disabled:opacity-40"
              aria-label="Remove chosen file"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ) : (
          <span className="text-xs text-slate-500">No file chosen yet.</span>
        )}
      </div>
      <p className="text-xs text-slate-500">{hint}</p>
    </div>
  );
}

function ResultStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "indigo" | "emerald" | "slate" | "rose";
}) {
  const toneClass: Record<string, string> = {
    indigo: "border-indigo-200 bg-indigo-50/60 text-indigo-800",
    emerald: "border-emerald-200 bg-emerald-50/60 text-emerald-800",
    slate: "border-slate-200 bg-slate-50 text-slate-700",
    rose: "border-rose-200 bg-rose-50/60 text-rose-800",
  };
  return (
    <div className={cn("rounded-xl border px-3 py-2.5", toneClass[tone])}>
      <p className="text-[11px] font-semibold tracking-wide uppercase opacity-80">{label}</p>
      <p className="mt-0.5 text-xl leading-none font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function RowStatusBadge({ status }: { status: "created" | "skipped" | "error" | "enrolled" }) {
  if (status === "created" || status === "enrolled") {
    return (
      <Badge tone="emerald" icon={CheckCircle2}>
        {status === "created" ? "Created" : "Enrolled"}
      </Badge>
    );
  }
  if (status === "skipped") {
    return <Badge tone="slate">Skipped</Badge>;
  }
  return (
    <Badge tone="rose" icon={AlertTriangle}>
      Error
    </Badge>
  );
}

function ResultsHeader({
  children,
  onReset,
}: {
  children: ReactNode;
  onReset: () => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> Latest upload result
      </h3>
      <Button variant="ghost" size="sm" onClick={onReset}>
        <X className="size-3.5" aria-hidden /> Clear result
      </Button>
      {children}
    </div>
  );
}

function ColumnsList({ columns }: { columns: { name: string; detail: string; required?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
      {columns.map((c) => (
        <div key={c.name} className="flex items-start gap-2">
          <dt className="shrink-0">
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
              {c.name}
            </code>
            {c.required ? <span className="ml-1 text-rose-600">*</span> : null}
          </dt>
          <dd className="text-slate-500">{c.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

function validateFile(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".csv")) {
    return "Choose a .csv file. Other file types are not accepted.";
  }
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_BYTES) return "That file is larger than 1 MB. Split it into smaller files and upload them one by one.";
  return null;
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

function StudentsImportCard() {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<UploadState<StudentImportResult>>(IDLE);
  const [fileError, setFileError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [state.result]);

  function pick(next: File | null) {
    setFileError(null);
    if (!next) {
      setFile(null);
      return;
    }
    const problem = validateFile(next);
    if (problem) {
      setFile(null);
      setFileError(problem);
      return;
    }
    setFile(next);
  }

  async function upload() {
    if (!file) return;
    setState({ busy: true, error: null, result: null, fileName: file.name });
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await api<StudentImportResult>("/imports/students", { method: "POST", formData });
      setState({ busy: false, error: null, result, fileName: file.name });
      setFile(null);
      if (result.created > 0) {
        toast.success(
          "Students imported",
          `${result.created} student account${result.created === 1 ? "" : "s"} created${
            result.errors > 0 ? `, ${result.errors} row${result.errors === 1 ? "" : "s"} had errors` : ""
          }.`,
        );
      } else {
        toast.info(
          "No new students were created",
          result.errors > 0
            ? "Every row was skipped or had an error — check the table below."
            : "Every row already existed, so they were skipped. Nothing was duplicated.",
        );
      }
    } catch (err) {
      setState({ busy: false, error: errorMessage(err), result: null, fileName: file.name });
    }
  }

  const r = state.result;

  async function copyPassword() {
    if (!r?.batchTemporaryPassword) return;
    try {
      await navigator.clipboard.writeText(r.batchTemporaryPassword);
      setCopied(true);
      toast.success("Copied", "The batch temporary password is on your clipboard.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy automatically", "Select the password and copy it manually.");
    }
  }

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <UserPlus className="size-4 text-indigo-500" aria-hidden /> Students
        </span>
      }
      description="Creates student accounts from a CSV. Each new student gets the same one-time batch temporary password for this upload and must change it at first sign-in."
      bodyClassName="p-4 sm:p-5"
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Expected columns</h3>
            <ColumnsList
              columns={[
                { name: "full_name", detail: "Student's full name.", required: true },
                { name: "email", detail: "Sign-in email. Must be unique in the whole system.", required: true },
                { name: "registration_no", detail: "Unique registration number, e.g. IT/2026/101.", required: true },
                { name: "programme_code", detail: "Must match an existing programme code, e.g. BSIT.", required: true },
              ]}
            />
            <p className="mt-2 text-xs text-slate-500">
              Rows missing a column, with an unknown programme code, or duplicating an existing email or registration
              number are reported and not imported.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a href="/templates/students-template.csv" download className="inline-flex">
              <Button variant="outline" size="sm" type="button">
                <Download className="size-3.5" aria-hidden /> Download template
              </Button>
            </a>
            <Link
              href="/admin/users"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
            >
              <Info className="size-3.5" aria-hidden /> Prefer one at a time? Use Users
            </Link>
          </div>

          <Field label="CSV file" htmlFor="students-file" error={fileError ?? undefined}>
            <FilePicker
              id="students-file"
              fileName={file?.name ?? null}
              onPick={pick}
              disabled={state.busy}
              hint="Maximum 1 MB · UTF-8 encoded · .csv only"
            />
          </Field>

          {state.error ? <Alert tone="danger" title="Import failed">{state.error}</Alert> : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void upload()} loading={state.busy} disabled={!file || state.busy}>
              <FileUp className="size-4" aria-hidden /> {state.busy ? "Importing…" : "Upload and import students"}
            </Button>
            {file && !state.busy ? (
              <Button variant="ghost" onClick={() => pick(null)}>
                Clear file
              </Button>
            ) : null}
          </div>
        </div>

        <div className="min-w-0 lg:rounded-xl lg:bg-slate-50/70 lg:p-4">
          {!r && !state.busy ? (
            <div className="flex h-full min-h-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/60 px-5 py-8 text-center">
              <FileSpreadsheet className="size-8 text-slate-300" aria-hidden />
              <p className="text-sm font-medium text-slate-600">No upload yet</p>
              <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                Choose a CSV file and upload it. You will see how many students were created, skipped or rejected,
                row by row, right here.
              </p>
            </div>
          ) : null}

          {state.busy ? (
            <div className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/50 px-5 py-8 text-center">
              <Upload className="size-7 animate-bounce text-indigo-500" aria-hidden />
              <p className="text-sm font-medium text-indigo-900">Importing {state.fileName}…</p>
              <p className="text-xs text-indigo-700">Checking every row. This only takes a moment.</p>
            </div>
          ) : null}

          {r ? (
            <div>
              <ResultsHeader onReset={() => setState(IDLE)}>
                <span className="text-xs text-slate-500">from {state.fileName}</span>
              </ResultsHeader>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <ResultStat label="Rows" value={r.totalRows} tone="indigo" />
                <ResultStat label="Created" value={r.created} tone="emerald" />
                <ResultStat label="Skipped" value={r.skipped} tone="slate" />
                <ResultStat label="Errors" value={r.errors} tone={r.errors > 0 ? "rose" : "slate"} />
              </div>

              {r.batchTemporaryPassword ? (
                <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-amber-900 uppercase">
                    <AlertTriangle className="size-4" aria-hidden /> Batch temporary password — shown only once
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-900">
                    Every student created by this upload signs in with this password and must change it at first
                    sign-in. Copy it now and share it securely; it cannot be shown again.
                  </p>
                  <div className="mt-2.5 flex items-center gap-2">
                    <code className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 font-mono text-base font-semibold tracking-wide text-slate-900 select-all">
                      {r.batchTemporaryPassword}
                    </code>
                    <Button variant="outline" onClick={() => void copyPassword()} aria-label="Copy batch temporary password">
                      {copied ? <Check className="size-4 text-emerald-600" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>
              ) : null}

              {r.errors > 0 ? (
                <Alert tone="warning" className="mt-3" title={`${r.errors} row${r.errors === 1 ? "" : "s"} need attention`}>
                  Fix the rows marked <strong>Error</strong> in your file and upload the corrected file again. Rows
                  already created are skipped safely, so nothing is duplicated.
                </Alert>
              ) : null}

              {r.results.length > 0 ? (
                <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <Table>
                    <thead>
                      <tr>
                        <th className={thClass}>Row</th>
                        <th className={thClass}>Status</th>
                        <th className={thClass}>Name</th>
                        <th className={thClass}>Email</th>
                        <th className={thClass}>Reg. no</th>
                        <th className={thClass}>Programme</th>
                        <th className={thClass}>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.results.map((row) => (
                        <StudentResultRow key={row.row} row={row} />
                      ))}
                    </tbody>
                  </Table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </SectionCard>
  );
}

function StudentResultRow({ row }: { row: StudentImportRow }) {
  return (
    <tr className={row.status === "error" ? "bg-rose-50/40" : undefined}>
      <td className={cn(tdClass, "font-mono text-xs text-slate-500 tabular-nums")}>{row.row}</td>
      <td className={tdClass}>
        <RowStatusBadge status={row.status} />
      </td>
      <td className={cn(tdClass, "font-medium text-slate-900")}>{row.fullName || "—"}</td>
      <td className={cn(tdClass, "text-xs break-all")}>{row.email || "—"}</td>
      <td className={cn(tdClass, "text-xs whitespace-nowrap")}>{row.registrationNo || "—"}</td>
      <td className={tdClass}>
        {row.programmeCode ? <Badge tone="outline">{row.programmeCode}</Badge> : <span className="text-xs text-slate-400">—</span>}
      </td>
      <td className={cn(tdClass, "max-w-64 text-xs", row.status === "error" ? "font-medium text-rose-700" : "text-slate-500")}>
        {row.message || (row.status === "created" ? "Account created." : row.status === "skipped" ? "Already exists — skipped." : "—")}
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Enrolments
// ---------------------------------------------------------------------------

function EnrolmentsImportCard() {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<UploadState<EnrolmentImportResult>>(IDLE);
  const [fileError, setFileError] = useState<string | null>(null);

  function pick(next: File | null) {
    setFileError(null);
    if (!next) {
      setFile(null);
      return;
    }
    const problem = validateFile(next);
    if (problem) {
      setFile(null);
      setFileError(problem);
      return;
    }
    setFile(next);
  }

  async function upload() {
    if (!file) return;
    setState({ busy: true, error: null, result: null, fileName: file.name });
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await api<EnrolmentImportResult>("/imports/enrollments", { method: "POST", formData });
      setState({ busy: false, error: null, result, fileName: file.name });
      setFile(null);
      if (result.enrolled > 0) {
        toast.success(
          "Enrolments imported",
          `${result.enrolled} enrolment${result.enrolled === 1 ? "" : "s"} added${
            result.errors > 0 ? `, ${result.errors} row${result.errors === 1 ? "" : "s"} had errors` : ""
          }.`,
        );
      } else {
        toast.info(
          "No new enrolments were added",
          result.errors > 0
            ? "Every row was skipped or had an error — check the table below."
            : "Every row was already enrolled or skipped. Nothing was duplicated.",
        );
      }
    } catch (err) {
      setState({ busy: false, error: errorMessage(err), result: null, fileName: file.name });
    }
  }

  const r = state.result;

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <Upload className="size-4 text-indigo-500" aria-hidden /> Enrolments
        </span>
      }
      description="Enrols existing students into an offering (a course section in a term). Only enrolled students are considered when checking clashes, workload and notifications."
      bodyClassName="p-4 sm:p-5"
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Expected columns</h3>
            <ColumnsList
              columns={[
                { name: "term", detail: "Exact term name, e.g. 2026 Semester 1.", required: true },
                { name: "course_code", detail: "Course code of an existing offering, e.g. IT2010.", required: true },
                { name: "section", detail: "Offering section, e.g. Main.", required: true },
                { name: "student_email", detail: "Student's sign-in email.", required: true },
                { name: "registration_no", detail: "Student's registration number — used if the email is not found.", required: true },
              ]}
            />
            <p className="mt-2 text-xs text-slate-500">
              The student must already have an account and the offering must already exist in that term. Rows that
              cannot be matched, or that repeat an existing enrolment, are reported and skipped.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a href="/templates/enrollments-template.csv" download className="inline-flex">
              <Button variant="outline" size="sm" type="button">
                <Download className="size-3.5" aria-hidden /> Download template
              </Button>
            </a>
            <Link
              href="/admin/offerings"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
            >
              <Info className="size-3.5" aria-hidden /> Offerings must exist first
            </Link>
          </div>

          <Field label="CSV file" htmlFor="enrolments-file" error={fileError ?? undefined}>
            <FilePicker
              id="enrolments-file"
              fileName={file?.name ?? null}
              onPick={pick}
              disabled={state.busy}
              hint="Maximum 1 MB · UTF-8 encoded · .csv only"
            />
          </Field>

          {state.error ? <Alert tone="danger" title="Import failed">{state.error}</Alert> : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void upload()} loading={state.busy} disabled={!file || state.busy}>
              <FileUp className="size-4" aria-hidden /> {state.busy ? "Importing…" : "Upload and import enrolments"}
            </Button>
            {file && !state.busy ? (
              <Button variant="ghost" onClick={() => pick(null)}>
                Clear file
              </Button>
            ) : null}
          </div>
        </div>

        <div className="min-w-0 lg:rounded-xl lg:bg-slate-50/70 lg:p-4">
          {!r && !state.busy ? (
            <div className="flex h-full min-h-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/60 px-5 py-8 text-center">
              <FileSpreadsheet className="size-8 text-slate-300" aria-hidden />
              <p className="text-sm font-medium text-slate-600">No upload yet</p>
              <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                Upload an enrolment CSV and you will see each row as enrolled, skipped or error with a plain-language
                reason.
              </p>
            </div>
          ) : null}

          {state.busy ? (
            <div className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/50 px-5 py-8 text-center">
              <Upload className="size-7 animate-bounce text-indigo-500" aria-hidden />
              <p className="text-sm font-medium text-indigo-900">Importing {state.fileName}…</p>
              <p className="text-xs text-indigo-700">Matching students and offerings for every row.</p>
            </div>
          ) : null}

          {r ? (
            <div>
              <ResultsHeader onReset={() => setState(IDLE)}>
                <span className="text-xs text-slate-500">from {state.fileName}</span>
              </ResultsHeader>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <ResultStat label="Rows" value={r.totalRows} tone="indigo" />
                <ResultStat label="Enrolled" value={r.enrolled} tone="emerald" />
                <ResultStat label="Skipped" value={r.skipped} tone="slate" />
                <ResultStat label="Errors" value={r.errors} tone={r.errors > 0 ? "rose" : "slate"} />
              </div>

              {r.errors > 0 ? (
                <Alert tone="warning" className="mt-3" title={`${r.errors} row${r.errors === 1 ? "" : "s"} need attention`}>
                  Fix the rows marked <strong>Error</strong> and upload the corrected file again. Enrolments already
                  added are skipped safely.
                </Alert>
              ) : null}

              {r.results.length > 0 ? (
                <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <Table>
                    <thead>
                      <tr>
                        <th className={thClass}>Row</th>
                        <th className={thClass}>Status</th>
                        <th className={thClass}>Term</th>
                        <th className={thClass}>Course</th>
                        <th className={thClass}>Section</th>
                        <th className={thClass}>Student</th>
                        <th className={thClass}>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.results.map((row) => (
                        <EnrolmentResultRow key={row.row} row={row} />
                      ))}
                    </tbody>
                  </Table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </SectionCard>
  );
}

function EnrolmentResultRow({ row }: { row: EnrolmentImportRow }) {
  return (
    <tr className={row.status === "error" ? "bg-rose-50/40" : undefined}>
      <td className={cn(tdClass, "font-mono text-xs text-slate-500 tabular-nums")}>{row.row}</td>
      <td className={tdClass}>
        <RowStatusBadge status={row.status} />
      </td>
      <td className={cn(tdClass, "whitespace-nowrap")}>{row.term || "—"}</td>
      <td className={tdClass}>
        {row.courseCode ? (
          <span className="font-mono text-xs font-semibold text-indigo-700">{row.courseCode}</span>
        ) : (
          "—"
        )}
      </td>
      <td className={tdClass}>{row.section || "—"}</td>
      <td className={cn(tdClass, "max-w-52 text-xs break-words")}>{row.student || "—"}</td>
      <td className={cn(tdClass, "max-w-64 text-xs", row.status === "error" ? "font-medium text-rose-700" : "text-slate-500")}>
        {row.message || (row.status === "enrolled" ? "Enrolled." : "Already enrolled — skipped.")}
      </td>
    </tr>
  );
}
