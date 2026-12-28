"use client";

import { useEffect, useState } from "react";
import {
  History,
  RotateCcw,
  SearchX,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { qs } from "@/lib/api-client";
import { useApi } from "@/lib/client-utils";
import { ROLE_LABELS } from "@/lib/constants";
import { addDays, colomboToUtc, formatColomboDateTime } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Table,
  tdClass,
  thClass,
  type BadgeTone,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AuditLogItem, AuditLogsResponse } from "@/types/api";

const PAGE_SIZE = 25;

const ENTITY_TYPES: { value: string; label: string }[] = [
  { value: "activity", label: "Activity (session / deadline)" },
  { value: "conflict_report", label: "Conflict report" },
  { value: "course", label: "Course" },
  { value: "course_offering", label: "Offering" },
  { value: "import", label: "Bulk import" },
  { value: "programme", label: "Programme" },
  { value: "term", label: "Term" },
  { value: "user", label: "User" },
  { value: "workload_settings", label: "Workload rules" },
];

const ENTITY_LABEL: Record<string, string> = Object.fromEntries(ENTITY_TYPES.map((e) => [e.value, e.label]));

function actionTone(action: string): BadgeTone {
  const a = action.toUpperCase();
  if (
    a.includes("DELETE") ||
    a.includes("DEACTIVATED") ||
    a.includes("CANCEL") ||
    a.includes("DEACTIV")
  ) {
    return "rose";
  }
  if (a.includes("CREATED") || a.includes("PUBLISHED") || a.includes("ACTIVATED") || a.includes("IMPORT")) {
    return "emerald";
  }
  if (a.includes("OVERRIDE") || a.includes("RESCHEDUL")) return "amber";
  if (a.includes("LOGIN") || a.includes("LOGOUT") || a.includes("SESSION")) return "slate";
  if (a.includes("UPDATED") || a.includes("ASSIGNED") || a.includes("REMOVED") || a.includes("ENROLL")) return "sky";
  return "indigo";
}

function actionLabel(action: string): string {
  return action
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function shortId(id: string | null): string {
  if (!id) return "—";
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

function roleTone(role: string | null): BadgeTone {
  switch (role) {
    case "ADMIN":
      return "rose";
    case "COORDINATOR":
      return "violet";
    case "LECTURER":
      return "indigo";
    case "STUDENT":
      return "sky";
    default:
      return "slate";
  }
}

function DetailsCell({ item }: { item: AuditLogItem }) {
  const [open, setOpen] = useState(false);
  const details = item.details;
  if (!details || Object.keys(details).length === 0) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  return (
    <div className="min-w-48">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
      >
        {open ? "Hide details" : "View details"}
      </button>
      {open ? (
        <pre className="thin-scroll mt-1.5 max-h-60 max-w-md overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-700">
          {JSON.stringify(details, null, 2)}
        </pre>
      ) : (
        <p className="mt-0.5 max-w-52 truncate font-mono text-[11px] text-slate-400">
          {Object.keys(details).join(", ")}
        </p>
      )}
    </div>
  );
}

function ActionOptions({ actions }: { actions: string[] }) {
  // Prefer the complete list once loaded for nicer ordering and labels.
  return (
    <>
      {actions.map((a) => (
        <option key={a} value={a}>
          {actionLabel(a)}
        </option>
      ))}
    </>
  );
}

export function AuditView() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const fromIso = from ? colomboToUtc(from, "00:00").toISOString() : undefined;
  const toIso = to ? new Date(colomboToUtc(addDays(to, 1), "00:00").getTime() - 1).toISOString() : undefined;
  const rangeInvalid = Boolean(from && to && from > to);

  const query = qs({
    q: search || undefined,
    action: action || undefined,
    entityType: entityType || undefined,
    from: fromIso,
    to: toIso,
    page,
    pageSize: PAGE_SIZE,
  });
  const res = useApi<AuditLogsResponse>(`/admin/audit${query}`);
  const data = res.data;

  const actions = data?.actions ?? [];
  const actionChoices = action && !actions.includes(action) ? [action, ...actions] : actions;
  const hasFilters = Boolean(search || action || entityType || from || to);

  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setAction("");
    setEntityType("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  function onFilterChange() {
    setPage(1);
  }

  return (
    <div>
      <PageHeader
        title="Audit log"
        icon={History}
        description="An append-only record of the important changes staff make: accounts, programmes, terms, courses, offerings, activities, overrides, imports and workload rules. Newest first. Times are shown in Asia/Colombo."
      />

      <Card className="mb-4 p-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-12 xl:items-end">
          <Field label="Search" htmlFor="audit-q" className="xl:col-span-3">
            <SearchInput
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Action or entity id…"
              ariaLabel="Search audit log"
            />
          </Field>
          <Field label="Action" htmlFor="audit-action" className="xl:col-span-3">
            <Select
              id="audit-action"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                onFilterChange();
              }}
            >
              <option value="">All actions</option>
              <ActionOptions actions={actionChoices} />
            </Select>
          </Field>
          <Field label="Entity type" htmlFor="audit-entity" className="xl:col-span-2">
            <Select
              id="audit-entity"
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                onFilterChange();
              }}
            >
              <option value="">All types</option>
              {ENTITY_TYPES.map((e) => (
                <option key={e.value} value={e.value}>
                  {e.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From date" htmlFor="audit-from" className="xl:col-span-2">
            <Input
              id="audit-from"
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setFrom(e.target.value);
                onFilterChange();
              }}
            />
          </Field>
          <Field
            label="To date"
            htmlFor="audit-to"
            className="xl:col-span-2"
            error={rangeInvalid ? "“To” must be on or after “From”." : undefined}
          >
            <Input
              id="audit-to"
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
                onFilterChange();
              }}
              aria-invalid={rangeInvalid || undefined}
            />
          </Field>
        </div>
        {hasFilters ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-500">
              {data
                ? `${data.total} entr${data.total === 1 ? "y" : "ies"} match these filters`
                : "Filtering…"}
            </span>
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <RotateCcw className="size-3.5" aria-hidden /> Clear filters
            </Button>
          </div>
        ) : null}
      </Card>

      {res.error && !data ? (
        <ErrorState message={res.error.message} code={res.error.code} onRetry={res.reload} />
      ) : null}

      {!data && res.loading ? (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : null}

      {data ? (
        <>
          {res.error ? (
            <Alert tone="danger" className="mb-4">
              Could not refresh: {res.error.message}
            </Alert>
          ) : null}

          {data.data.length === 0 ? (
            <EmptyState
              icon={hasFilters ? SearchX : ShieldCheck}
              title={hasFilters ? "No audit entries match these filters" : "No audit entries yet"}
              description={
                hasFilters
                  ? "Try a wider date range, another action or entity type, or clear the filters."
                  : "Once staff start making changes, every important action is recorded here automatically with who did it and when."
              }
              action={
                hasFilters ? (
                  <Button variant="outline" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Card className={cn("overflow-hidden", res.loading && "opacity-60")}>
              <Table className="min-w-full">
                <thead>
                  <tr>
                    <th className={thClass}>When</th>
                    <th className={thClass}>Who</th>
                    <th className={thClass}>Action</th>
                    <th className={thClass}>Entity</th>
                    <th className={thClass}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((item) => (
                    <tr key={item.id}>
                      <td className={cn(tdClass, "text-xs whitespace-nowrap text-slate-600")}>
                        {formatColomboDateTime(item.createdAt)}
                      </td>
                      <td className={tdClass}>
                        {item.userId ? (
                          <>
                            <p className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                              <UserRound className="size-3.5 shrink-0 text-slate-400" aria-hidden />
                              {item.userName ?? "Deleted user"}
                            </p>
                            <p className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                              {item.userEmail ? <span className="break-all">{item.userEmail}</span> : null}
                              {item.userRole ? (
                                <Badge tone={roleTone(item.userRole)}>
                                  {ROLE_LABELS[item.userRole as keyof typeof ROLE_LABELS] ?? item.userRole}
                                </Badge>
                              ) : null}
                            </p>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">System</span>
                        )}
                      </td>
                      <td className={tdClass}>
                        <Badge tone={actionTone(item.action)}>{actionLabel(item.action)}</Badge>
                      </td>
                      <td className={tdClass}>
                        <p className="text-xs font-medium text-slate-700">
                          {ENTITY_LABEL[item.entityType] ?? item.entityType}
                        </p>
                        {item.entityId ? (
                          <p className="font-mono text-[11px] text-slate-400" title={item.entityId}>
                            {shortId(item.entityId)}
                          </p>
                        ) : null}
                      </td>
                      <td className={tdClass}>
                        <DetailsCell item={item} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}

          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
        </>
      ) : null}
    </div>
  );
}
