"use client";

import { useEffect, useState } from "react";
import {
  KeyRound,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RotateCcw,
  UserRound,
  Users,
} from "lucide-react";
import { api, qs } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import { ROLE_LABELS } from "@/lib/constants";
import { formatColomboDateTime } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Table,
  tdClass,
  thClass,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";
import type { AdminUser, Paged, ProgrammeItem, Role } from "@/types/api";
import {
  ResetPasswordDialog,
  RoleBadge,
  TempPasswordDialog,
  UserDetailDrawer,
  UserFormDialog,
  type UserSavedResult,
} from "./user-dialogs";

const PAGE_SIZE = 20;

type TempState = {
  heading: string;
  target: { name: string; email: string; role: Role } | null;
  password: string | null;
};

export function UsersView() {
  const toast = useToast();
  const [now] = useState(() => Date.now());
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const programmesRes = useApi<{ data: ProgrammeItem[] }>("/programmes");
  const query = qs({
    role: role || undefined,
    q: search || undefined,
    programmeId: programmeId || undefined,
    isActive: status || undefined,
    page,
    pageSize: PAGE_SIZE,
    r: tick,
  });
  const res = useApi<Paged<AdminUser>>(`/users${query}`);
  const data = res.data;
  const programmes = programmesRes.data?.data ?? [];

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [temp, setTemp] = useState<TempState | null>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminUser | null>(null);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  function refresh() {
    setTick((t) => t + 1);
  }

  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setRole("");
    setProgrammeId("");
    setStatus("");
    setPage(1);
  }

  const hasFilters = Boolean(search || role || programmeId || status);

  async function confirmToggle() {
    if (!toggleTarget) return;
    setToggleBusy(true);
    setToggleError(null);
    try {
      const next = !toggleTarget.isActive;
      await api(`/users/${toggleTarget.id}/${next ? "activate" : "deactivate"}`, { method: "POST" });
      toast.success(
        next ? "User activated" : "User deactivated",
        next
          ? `${toggleTarget.fullName} can sign in and use their role's features again.`
          : `${toggleTarget.fullName} was signed out everywhere and can no longer sign in. Their data is kept.`,
      );
      setToggleTarget(null);
      refresh();
    } catch (err) {
      setToggleError(errorMessage(err));
    } finally {
      setToggleBusy(false);
    }
  }

  async function quickReactivate(u: AdminUser) {
    setRowBusyId(u.id);
    try {
      await api(`/users/${u.id}/activate`, { method: "POST" });
      toast.success("User activated", `${u.fullName} can sign in again.`);
      refresh();
    } catch (err) {
      toast.error("Could not activate user", errorMessage(err));
    } finally {
      setRowBusyId(null);
    }
  }

  function onSaved(result: UserSavedResult) {
    setFormOpen(false);
    setEditing(null);
    refresh();
    if (result.mode === "create") {
      if (result.temporaryPassword) {
        setTemp({
          heading: "User created — temporary password",
          target: { name: result.name, email: result.email, role: result.role },
          password: result.temporaryPassword,
        });
      } else {
        toast.success("User created", `${result.name} (${ROLE_LABELS[result.role]}) can sign in with the password you set.`);
      }
    } else {
      toast.success("User updated", `${result.name} — ${ROLE_LABELS[result.role]}`);
    }
  }

  return (
    <div>
      <PageHeader
        title="Users"
        icon={Users}
        description="Student, lecturer, coordinator and administrator accounts. New accounts must change their password at first sign-in."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden /> New user
          </Button>
        }
      />

      <Card className="mb-4 p-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end">
          <Field label="Search" htmlFor="users-search" className="lg:col-span-4">
            <SearchInput
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Name, email or registration no…"
              ariaLabel="Search users"
            />
          </Field>
          <Field label="Role" htmlFor="users-role" className="lg:col-span-2">
            <Select
              id="users-role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All roles</option>
              {(["STUDENT", "LECTURER", "COORDINATOR", "ADMIN"] as Role[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Programme" htmlFor="users-programme" className="lg:col-span-3">
            <Select
              id="users-programme"
              value={programmeId}
              onChange={(e) => {
                setProgrammeId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All programmes</option>
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="users-status" className="lg:col-span-2">
            <Select
              id="users-status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Active and inactive</option>
              <option value="true">Active only</option>
              <option value="false">Deactivated only</option>
            </Select>
          </Field>
          {hasFilters ? (
            <div className="lg:col-span-1">
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <RotateCcw className="size-3.5" aria-hidden /> Clear
              </Button>
            </div>
          ) : null}
        </div>
      </Card>

      {res.error && !data ? <ErrorState message={res.error.message} code={res.error.code} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          {Array.from({ length: 6 }).map((_, i) => (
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
              icon={UserRound}
              title={hasFilters ? "No users match these filters" : "No users yet"}
              description={
                hasFilters
                  ? "Try a different search, role, programme or status, or clear the filters."
                  : "Create the first administrator or lecturer account, or import students from a CSV file."
              }
              action={
                hasFilters ? (
                  <Button variant="outline" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    <Plus className="size-4" aria-hidden /> New user
                  </Button>
                )
              }
            />
          ) : (
            <>
              <Card className={cn("overflow-hidden", res.loading && "opacity-60")}>
                <Table>
                  <thead>
                    <tr>
                      <th className={thClass}>User</th>
                      <th className={thClass}>Role</th>
                      <th className={thClass}>Programme</th>
                      <th className={thClass}>Status</th>
                      <th className={thClass}>Last sign-in</th>
                      <th className={thClass}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.data.map((u) => {
                      const locked = Boolean(u.lockedUntil && new Date(u.lockedUntil).getTime() > now);
                      return (
                        <tr key={u.id} className={u.isActive ? undefined : "bg-slate-50/60"}>
                          <td className={tdClass}>
                            <button
                              type="button"
                              onClick={() => setDetailId(u.id)}
                              className="text-left text-sm font-semibold text-slate-900 hover:text-indigo-700 hover:underline focus-visible:underline focus-visible:outline-none"
                            >
                              {u.fullName}
                            </button>
                            <p className="text-xs break-all text-slate-500">{u.email}</p>
                            {u.registrationNo ? (
                              <p className="text-[11px] text-slate-400">Reg. {u.registrationNo}</p>
                            ) : null}
                          </td>
                          <td className={tdClass}>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <RoleBadge role={u.role} />
                              {u.mustChangePassword ? <Badge tone="amber">Must change password</Badge> : null}
                            </div>
                          </td>
                          <td className={tdClass}>
                            {u.programmeCode ? (
                              <Badge tone="outline">{u.programmeCode}</Badge>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className={tdClass}>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {u.isActive ? <Badge tone="emerald">Active</Badge> : <Badge tone="rose">Deactivated</Badge>}
                              {locked ? <Badge tone="amber">Locked</Badge> : null}
                            </div>
                          </td>
                          <td className={cn(tdClass, "text-xs whitespace-nowrap text-slate-500")}>
                            {u.lastLoginAt ? formatColomboDateTime(u.lastLoginAt) : "Never"}
                          </td>
                          <td className={cn(tdClass, "text-right whitespace-nowrap")}>
                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setEditing(u);
                                  setFormOpen(true);
                                }}
                                aria-label={`Edit ${u.fullName}`}
                              >
                                <Pencil className="size-3.5" aria-hidden /> Edit
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setResetTarget(u)}
                                aria-label={`Reset password for ${u.fullName}`}
                                title="Reset password"
                              >
                                <KeyRound className="size-3.5" aria-hidden /> Reset
                              </Button>
                              {u.isActive ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                  onClick={() => {
                                    setToggleError(null);
                                    setToggleTarget(u);
                                  }}
                                  aria-label={`Deactivate ${u.fullName}`}
                                >
                                  <PowerOff className="size-3.5" aria-hidden /> Deactivate
                                </Button>
                              ) : (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  loading={rowBusyId === u.id}
                                  onClick={() => void quickReactivate(u)}
                                  aria-label={`Activate ${u.fullName}`}
                                >
                                  <Power className="size-3.5" aria-hidden /> Activate
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </Card>
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            </>
          )}
        </>
      ) : null}

      <UserFormDialog
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        editing={editing}
        programmes={programmes}
        onSaved={onSaved}
      />

      <ResetPasswordDialog
        user={resetTarget}
        onClose={() => setResetTarget(null)}
        onDone={(result) => {
          setResetTarget(null);
          refresh();
          setTemp({
            heading: "Password reset",
            target: { name: result.name, email: result.email, role: result.role },
            password: result.temporaryPassword,
          });
        }}
      />

      <TempPasswordDialog
        open={Boolean(temp)}
        onClose={() => setTemp(null)}
        heading={temp?.heading ?? "Temporary password"}
        target={temp?.target ?? null}
        password={temp?.password ?? null}
      />

      <UserDetailDrawer
        userId={detailId}
        onClose={() => setDetailId(null)}
        onEdit={(u) => {
          setDetailId(null);
          setEditing(u);
          setFormOpen(true);
        }}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => !toggleBusy && setToggleTarget(null)}
        onConfirm={confirmToggle}
        title="Deactivate this user?"
        message={
          <>
            <strong>{toggleTarget?.fullName}</strong> ({toggleTarget ? ROLE_LABELS[toggleTarget.role] : ""}) will be
            signed out of every session and cannot sign in until reactivated. Their offerings, activities and history
            are kept.
            {toggleError ? (
              <span className="mt-2 block rounded-lg bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700">
                {toggleError}
              </span>
            ) : null}
          </>
        }
        confirmLabel="Deactivate user"
        tone="danger"
        loading={toggleBusy}
      />
    </div>
  );
}
