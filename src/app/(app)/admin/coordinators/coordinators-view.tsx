"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  GraduationCap,
  Plus,
  UserCog,
  UserMinus,
  Users,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import { formatColomboDate } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  Select,
  Skeleton,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { AdminUser, Paged, ProgrammeItem } from "@/types/api";

type CoordinatorRow = { id: string; fullName: string; email: string; assignedAt: string };

export function CoordinatorsView() {
  const toast = useToast();
  const programmesRes = useApi<{ data: ProgrammeItem[] }>("/programmes");
  const coordinatorsRes = useApi<Paged<AdminUser>>("/users?role=COORDINATOR&isActive=true&page=1&pageSize=100");
  const programmes = useMemo(() => programmesRes.data?.data ?? [], [programmesRes.data]);
  const allCoordinators = useMemo(
    () => coordinatorsRes.data?.data ?? [],
    [coordinatorsRes.data],
  );

  const [addFor, setAddFor] = useState<ProgrammeItem | null>(null);
  const [pickedUserId, setPickedUserId] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [removeTarget, setRemoveTarget] = useState<{ programme: ProgrammeItem; coordinator: CoordinatorRow } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const [tick, setTick] = useState(0);
  const [rowsByProgramme, setRowsByProgramme] = useState<Record<string, CoordinatorRow[]>>({});
  const [loadingRows, setLoadingRows] = useState(false);

  // Load full coordinator lists (with assignedAt) for every programme so the
  // cards can show when each assignment was made.
  useEffect(() => {
    if (programmes.length === 0) return;
    let active = true;
    setLoadingRows(true);
    Promise.all(
      programmes.map((p) =>
        api<{ programmeId: string; data: CoordinatorRow[] }>(`/programmes/${p.id}/coordinators`)
          .then((res) => [p.id, res.data] as const)
          .catch(() => [p.id, [] as CoordinatorRow[]] as const),
      ),
    )
      .then((entries) => {
        if (active) setRowsByProgramme(Object.fromEntries(entries));
      })
      .finally(() => {
        if (active) setLoadingRows(false);
      });
    return () => {
      active = false;
    };
  }, [programmes, tick]);

  function refresh() {
    programmesRes.reload();
    setTick((t) => t + 1);
  }

  const availableForAdd = useMemo(() => {
    if (!addFor) return [];
    const assigned = new Set((rowsByProgramme[addFor.id] ?? addFor.coordinators).map((c) => c.id));
    return allCoordinators.filter((u) => !assigned.has(u.id));
  }, [addFor, rowsByProgramme, allCoordinators]);

  function openAdd(p: ProgrammeItem) {
    setAddFor(p);
    setPickedUserId("");
    setAddError(null);
    setAddBusy(false);
  }

  async function confirmAdd() {
    if (!addFor) return;
    if (!pickedUserId) {
      setAddError("Choose a coordinator to assign.");
      return;
    }
    setAddBusy(true);
    setAddError(null);
    try {
      const picked = allCoordinators.find((u) => u.id === pickedUserId);
      await api(`/programmes/${addFor.id}/coordinators`, {
        method: "POST",
        body: { userId: pickedUserId },
      });
      toast.success(
        "Coordinator assigned",
        `${picked?.fullName ?? "The user"} now coordinates ${addFor.code} — ${addFor.name} and sees its offerings and reports.`,
      );
      setAddFor(null);
      refresh();
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setAddBusy(false);
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await api(`/programmes/${removeTarget.programme.id}/coordinators?userId=${encodeURIComponent(removeTarget.coordinator.id)}`, {
        method: "DELETE",
      });
      toast.success(
        "Coordinator removed",
        `${removeTarget.coordinator.fullName} no longer coordinates ${removeTarget.programme.code}. Their lecturer account is unchanged.`,
      );
      setRemoveTarget(null);
      refresh();
    } catch (err) {
      setRemoveError(errorMessage(err));
    } finally {
      setRemoveBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Programme coordinators"
        icon={UserCog}
        description="Coordinators are lecturers with extra, limited powers: they see every offering and conflict report in the programmes assigned to them, and are notified about overrides there. They cannot see other programmes."
        actions={
          <Link href="/admin/users" className="inline-flex">
            <Button variant="outline">
              <Users className="size-4" aria-hidden /> Manage users
            </Button>
          </Link>
        }
      />

      <Alert tone="info" className="mb-4" title="Who can be assigned?">
        Only active users whose role is <strong>Coordinator</strong>. A lecturer who should coordinate a programme needs
        their role changed to Coordinator first on the{" "}
        <Link href="/admin/users" className="font-semibold underline">
          Users
        </Link>{" "}
        page. Coordinators keep all lecturer abilities for offerings they teach.
      </Alert>

      {programmesRes.error && !programmesRes.data ? (
        <ErrorState
          message={programmesRes.error.message}
          code={programmesRes.error.code}
          onRetry={programmesRes.reload}
        />
      ) : null}

      {!programmesRes.data && programmesRes.loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-2xl" />
          ))}
        </div>
      ) : null}

      {programmesRes.data ? (
        programmes.length === 0 ? (
          <EmptyState
            icon={GraduationCap}
            title="No programmes yet"
            description="Coordinator assignments are per programme. Create a programme first, then come back to assign coordinators."
            action={
              <Link href="/admin/programmes" className="inline-flex">
                <Button size="sm">
                  <Plus className="size-4" aria-hidden /> Go to programmes
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {programmes.map((p) => {
              const rows = rowsByProgramme[p.id] ?? p.coordinators.map((c) => ({ ...c, assignedAt: "" }));
              return (
                <Card key={p.id} className="flex flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="indigo">{p.code}</Badge>
                        {p.isActive ? <Badge tone="emerald">Active</Badge> : <Badge tone="slate">Inactive</Badge>}
                      </div>
                      <h2 className="mt-1.5 text-base leading-snug font-semibold text-slate-900">{p.name}</h2>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openAdd(p)}
                      disabled={loadingRows && !rowsByProgramme[p.id]}
                    >
                      <Plus className="size-3.5" aria-hidden /> Assign
                    </Button>
                  </div>

                  <div className="mt-3 flex-1">
                    <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                      Coordinators ({rows.length})
                    </p>
                    {rows.length === 0 ? (
                      <p className="mt-1.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-3 text-xs leading-relaxed text-slate-500">
                        Nobody coordinates this programme yet. Until someone is assigned, only administrators see its
                        conflict reports and override log.
                      </p>
                    ) : (
                      <ul className="mt-1.5 space-y-1.5">
                        {rows.map((c) => (
                          <li
                            key={c.id}
                            className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-surface px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-900">{c.fullName}</p>
                              <p className="truncate text-xs text-slate-500">{c.email}</p>
                              {c.assignedAt ? (
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                  Assigned {formatColomboDate(c.assignedAt)}
                                </p>
                              ) : null}
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="shrink-0 text-danger hover:bg-danger-soft hover:text-danger"
                              onClick={() => {
                                setRemoveError(null);
                                setRemoveTarget({ programme: p, coordinator: c });
                              }}
                              aria-label={`Remove ${c.fullName} from ${p.code}`}
                            >
                              <UserMinus className="size-3.5" aria-hidden /> Remove
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      <Modal
        open={Boolean(addFor)}
        onClose={() => !addBusy && setAddFor(null)}
        title={addFor ? `Assign a coordinator to ${addFor.code}` : "Assign coordinator"}
        description={
          addFor ? (
            <>
              They will see every offering in <strong>{addFor.name}</strong>, its conflict reports and override log, and
              will be notified when lecturers there override a warning.
            </>
          ) : undefined
        }
        size="md"
        busy={addBusy}
        footer={
          <>
            <Button variant="outline" onClick={() => setAddFor(null)} disabled={addBusy}>
              Cancel
            </Button>
            <Button onClick={() => void confirmAdd()} loading={addBusy} disabled={availableForAdd.length === 0}>
              <UserCog className="size-4" aria-hidden /> Assign coordinator
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {addError ? <Alert tone="danger">{addError}</Alert> : null}
          {coordinatorsRes.error && !coordinatorsRes.data ? (
            <Alert tone="danger">
              Could not load coordinators: {coordinatorsRes.error.message}
            </Alert>
          ) : null}
          {!coordinatorsRes.data && coordinatorsRes.loading ? (
            <Skeleton className="h-10 w-full" />
          ) : allCoordinators.length === 0 ? (
            <Alert tone="warning" title="No coordinator accounts exist yet">
              Create a user with the Coordinator role (or change a lecturer&apos;s role to Coordinator) on the Users
              page first.
            </Alert>
          ) : availableForAdd.length === 0 ? (
            <Alert tone="info" title="Everyone is already assigned">
              Every active coordinator already coordinates {addFor?.code}. Create another coordinator account on the
              Users page if needed.
            </Alert>
          ) : (
            <Field label="Coordinator" htmlFor="assign-coordinator" required>
              <Select
                id="assign-coordinator"
                value={pickedUserId}
                onChange={(e) => {
                  setPickedUserId(e.target.value);
                  setAddError(null);
                }}
              >
                <option value="">Select a coordinator…</option>
                {availableForAdd.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} — {u.email}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {availableForAdd.length > 0 ? (
            <p className="text-xs text-slate-500">
              Need someone who is not listed? They must have an active Coordinator account —{" "}
              <Link href="/admin/users" className="font-medium text-accent hover:underline">
                open Users
              </Link>
              .
            </p>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => !removeBusy && setRemoveTarget(null)}
        onConfirm={confirmRemove}
        title="Remove this coordinator?"
        message={
          <>
            <strong>{removeTarget?.coordinator.fullName}</strong> will stop coordinating{" "}
            <strong>{removeTarget?.programme.code}</strong>. They keep their Coordinator account and any other
            programmes they coordinate, and remain a lecturer on offerings they teach.
            {removeError ? (
              <span className="mt-2 block rounded-lg bg-danger-soft px-2.5 py-2 text-xs font-medium text-danger">
                {removeError}
              </span>
            ) : null}
          </>
        }
        confirmLabel="Remove coordinator"
        tone="danger"
        loading={removeBusy}
      />
    </div>
  );
}
