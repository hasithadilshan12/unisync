"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  Clock,
  Megaphone,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import { api, ApiClientError, qs } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import { formatColomboDateTime } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  Skeleton,
  Tabs,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";

const PAGE_SIZE = 20;

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
};

type NotificationsResponse = {
  data: NotificationItem[];
  page: number;
  pageSize: number;
  total: number;
  unread: number;
};

const TYPE_META: Record<string, { label: string; icon: typeof Bell; tone: string }> = {
  CONFLICT_REPORT_SUBMITTED: {
    label: "Conflict report",
    icon: MessageSquareWarning,
    tone: "bg-danger-soft text-danger ring-danger-line",
  },
  CONFLICT_REPORT_UPDATED: {
    label: "Report update",
    icon: MessageSquareWarning,
    tone: "bg-info-soft text-info ring-info-line",
  },
  CONFLICT_OVERRIDE: {
    label: "Override",
    icon: ShieldAlert,
    tone: "bg-warning-soft text-warning ring-warning-line",
  },
  WORKLOAD_OVERRIDE: {
    label: "Override",
    icon: ShieldAlert,
    tone: "bg-warning-soft text-warning ring-warning-line",
  },
  ACTIVITY_PUBLISHED: {
    label: "Published",
    icon: Megaphone,
    tone: "bg-accent-soft text-accent ring-accent-line",
  },
  ACTIVITY_RESCHEDULED: {
    label: "Rescheduled",
    icon: Clock,
    tone: "bg-warning-soft text-warning ring-warning-line",
  },
  ACTIVITY_CANCELLED: {
    label: "Cancelled",
    icon: TriangleAlert,
    tone: "bg-slate-100 text-slate-600 ring-slate-200",
  },
  DEADLINE_REMINDER: {
    label: "Deadline reminder",
    icon: BellRing,
    tone: "bg-danger-soft text-danger ring-danger-line",
  },
};

function metaFor(type: string) {
  return (
    TYPE_META[type] ?? {
      label: "Notification",
      icon: Bell,
      tone: "bg-slate-100 text-slate-600 ring-slate-200",
    }
  );
}

export default function NotificationsPage() {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const res = useApi<NotificationsResponse>(`/notifications${qs({ page })}`);
  const data = res.data;
  const items = data ? (tab === "unread" ? data.data.filter((n) => !n.isRead) : data.data) : [];

  async function markRead(id: string, silent = false): Promise<boolean> {
    setBusyId(id);
    try {
      await api(`/notifications/${id}/read`, { method: "POST" });
      if (!silent) res.reload();
      return true;
    } catch (err) {
      if (!silent) toast.error("Could not update notification", errorMessage(err));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function openNotification(n: NotificationItem) {
    if (!n.isRead) {
      await markRead(n.id, true);
    }
    if (n.link) {
      router.push(n.link);
    } else {
      res.reload();
    }
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      const result = await api<{ updated: number }>("/notifications/read-all", { method: "POST" });
      toast.success(
        result.updated > 0 ? "All caught up" : "Nothing to mark",
        result.updated > 0
          ? `${result.updated} notification${result.updated === 1 ? "" : "s"} marked as read.`
          : "You have no unread notifications.",
      );
      res.reload();
    } catch (err) {
      if (err instanceof ApiClientError || err instanceof Error) {
        toast.error("Could not mark all as read", errorMessage(err));
      }
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Notifications"
        icon={Bell}
        description="Clash reports, overrides, timetable changes and deadline reminders that involve you."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={markAllRead}
            loading={markingAll}
            disabled={!data || data.unread === 0}
          >
            <CheckCheck className="size-3.5" aria-hidden /> Mark all as read
          </Button>
        }
      />

      <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-3.5">
        <Tabs
          items={[
            { key: "all", label: "All", count: data?.total },
            { key: "unread", label: "Unread", count: data?.unread },
          ]}
          value={tab}
          onChange={(k) => {
            setTab(k as "all" | "unread");
            setPage(1);
          }}
        />
        {res.loading ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500" role="status">
            <RefreshCw className="size-3.5 animate-spin" aria-hidden /> Updating…
          </span>
        ) : null}
      </Card>

      {res.error && !data ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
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

          {items.length === 0 ? (
            <EmptyState
              icon={tab === "unread" ? CheckCheck : Bell}
              title={tab === "unread" ? "No unread notifications" : "No notifications yet"}
              description={
                tab === "unread"
                  ? "You are all caught up. Switch to All to see older notifications."
                  : "You will be notified here when a report is submitted or updated, when an override is recorded on your activity, or when a deadline is coming up."
              }
            />
          ) : (
            <>
              <ul className="space-y-2.5">
                {items.map((n) => {
                  const meta = metaFor(n.type);
                  const Icon = meta.icon;
                  return (
                    <li key={n.id}>
                      <Card
                        className={cn(
                          "flex items-start gap-3.5 p-4 transition",
                          !n.isRead && "border-accent-line bg-accent-soft/40",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl ring-1",
                            meta.tone,
                          )}
                        >
                          <Icon className="size-5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={n.isRead ? "outline" : "indigo"}>{meta.label}</Badge>
                            {!n.isRead ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent">
                                <span className="size-1.5 rounded-full bg-indigo-500" aria-hidden />
                                Unread
                              </span>
                            ) : null}
                            <span className="ml-auto text-xs text-slate-400">
                              {formatColomboDateTime(n.createdAt)}
                            </span>
                          </div>
                          <p className={cn("mt-1.5 text-sm text-slate-900", !n.isRead ? "font-semibold" : "font-medium")}>
                            {n.title}
                          </p>
                          <p className="mt-1 text-sm leading-relaxed whitespace-pre-line text-slate-600">
                            {n.message}
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            {n.link ? (
                              <Button
                                size="sm"
                                variant={n.isRead ? "outline" : "primary"}
                                loading={busyId === n.id}
                                onClick={() => openNotification(n)}
                              >
                                Open
                              </Button>
                            ) : null}
                            {!n.isRead ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyId === n.id}
                                onClick={() => markRead(n.id)}
                              >
                                <Check className="size-3.5" aria-hidden /> Mark as read
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
