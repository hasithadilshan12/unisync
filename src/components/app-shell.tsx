"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Table2,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { useApi, useInterval } from "@/lib/client-utils";
import { cn } from "@/lib/cn";
import { ROLE_LABELS } from "@/lib/constants";
import { useToast } from "@/components/toast";
import { ThemeToggle } from "@/components/theme-toggle";

export type ShellUser = {
  id: string;
  email: string;
  fullName: string;
  role: "STUDENT" | "LECTURER" | "COORDINATOR" | "ADMIN";
  registrationNo: string | null;
  programmeId: string | null;
  contactNo: string | null;
  mustChangePassword: boolean;
};

type NavItem = { href: string; label: string; icon: LucideIcon };
type NavGroup = { title?: string; items: NavItem[] };

function navGroups(role: ShellUser["role"]): NavGroup[] {
  const personal: NavItem[] = [
    { href: role === "ADMIN" ? "/admin/dashboard" : "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/calendar", label: "Calendar", icon: CalendarDays },
  ];

  if (role === "STUDENT") {
    return [
      {
        items: [
          ...personal,
          { href: "/workload", label: "My workload", icon: Scale },
          { href: "/reports", label: "My reports", icon: ShieldAlert },
          { href: "/notifications", label: "Notifications", icon: Bell },
          { href: "/profile", label: "Profile", icon: UserRound },
        ],
      },
    ];
  }

  if (role === "LECTURER" || role === "COORDINATOR") {
    const items: NavItem[] = [
      ...personal,
      { href: "/offerings", label: "Offerings", icon: BookOpen },
      { href: "/workload", label: "Workload", icon: Scale },
      { href: "/reports", label: "Conflict reports", icon: ShieldAlert },
    ];
    if (role === "COORDINATOR") {
      items.push({ href: "/overrides", label: "Overrides", icon: ClipboardList });
    }
    items.push(
      { href: "/notifications", label: "Notifications", icon: Bell },
      { href: "/profile", label: "Profile", icon: UserRound },
    );
    return [{ items }];
  }

  // ADMIN
  return [
    {
      items: [
        ...personal,
        { href: "/notifications", label: "Notifications", icon: Bell },
        { href: "/profile", label: "Profile", icon: UserRound },
      ],
    },
    {
      title: "Administration",
      items: [
        { href: "/admin/programmes", label: "Programmes", icon: GraduationCap },
        { href: "/admin/terms", label: "Terms", icon: CalendarDays },
        { href: "/admin/courses", label: "Courses", icon: Table2 },
        { href: "/admin/offerings", label: "Offerings", icon: BookOpen },
        { href: "/admin/users", label: "Users", icon: Users },
        { href: "/admin/import", label: "CSV import", icon: FileSpreadsheet },
        { href: "/admin/coordinators", label: "Coordinators", icon: UserCog },
        { href: "/admin/reports", label: "Conflict reports", icon: ShieldAlert },
        { href: "/admin/overrides", label: "Overrides", icon: ClipboardList },
        { href: "/admin/workload", label: "Workload", icon: Scale },
        { href: "/admin/settings", label: "Workload rules", icon: SlidersHorizontal },
        { href: "/admin/audit", label: "Audit log", icon: Settings },
      ],
    },
  ];
}

function isActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === "/dashboard" || href === "/admin/dashboard") return false;
  return pathname.startsWith(`${href}/`);
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/dashboard" className="group flex items-center gap-2.5 rounded-xl px-2 py-1.5">
      <span className="flex size-9.5 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 via-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/25 ring-1 ring-white/20 ring-inset transition-transform duration-200 group-hover:scale-105">
        <GraduationCap className="size-5" aria-hidden />
      </span>
      {!compact ? (
        <span className="min-w-0">
          <span className="block text-base leading-tight font-semibold tracking-tight text-slate-900">
            UniSync
          </span>
          <span className="block truncate text-[11px] leading-tight text-slate-500">
            Academic scheduling
          </span>
        </span>
      ) : null}
    </Link>
  );
}

function NavList({
  groups,
  pathname,
  onNavigate,
  unread,
}: {
  groups: NavGroup[];
  pathname: string;
  onNavigate?: () => void;
  unread: number;
}) {
  return (
    <nav className="space-y-6" aria-label="Main navigation">
      {groups.map((group, index) => (
        <div key={group.title ?? `group-${index}`}>
          {group.title ? (
            <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
              {group.title}
            </p>
          ) : null}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              const showUnread = item.href === "/notifications" && unread > 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150",
                      active
                        ? "bg-linear-to-r from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-600/25"
                        : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4.5 shrink-0 transition-colors",
                        active ? "text-white/90" : "text-slate-400 group-hover:text-slate-600",
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {showUnread ? (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[10px] leading-none font-semibold tabular-nums",
                          active ? "bg-surface/25 text-white" : "bg-rose-500 text-white",
                        )}
                      >
                        {unread > 99 ? "99+" : unread}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function AppShell({ user, children }: { user: ShellUser; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const unreadRes = useApi<{ unread: number }>("/notifications/unread-count");
  const unread = unreadRes.data?.unread ?? 0;
  useInterval(unreadRes.reload, 60_000);

  // Refresh badge on navigation (e.g. after reading notifications).
  useEffect(() => {
    unreadRes.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const groups = navGroups(user.role);
  const initials = user.fullName
    .replace(/^(Dr|Mr|Mrs|Ms|Prof)\.?\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "U";

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await api("/auth/logout", { method: "POST", handleAuth: false });
    } catch {
      toast.error("Could not sign out", "Please check your connection and try again.");
      setLoggingOut(false);
      return;
    }
    router.replace("/login");
    router.refresh();
  }

  const userCard = (
    <div className="rounded-2xl border border-slate-200/80 bg-surface p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-2.5">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 to-violet-600 text-xs font-semibold text-white shadow-sm shadow-indigo-600/25"
          aria-hidden
        >
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{user.fullName}</p>
          <p className="truncate text-xs text-slate-500">
            {ROLE_LABELS[user.role] ?? user.role}
            {user.registrationNo ? ` · ${user.registrationNo}` : ""}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={logout}
        disabled={loggingOut}
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-danger-line hover:bg-danger-soft hover:text-danger disabled:opacity-60"
      >
        <LogOut className="size-3.5" aria-hidden />
        {loggingOut ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );

  return (
    <div className="min-h-dvh">
      <a
        href="#main-content"
        className="sr-only z-[120] rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col border-r border-slate-200/70 bg-linear-to-b from-surface via-surface to-slate-50/90 backdrop-blur-xl lg:flex">
        <div className="border-b border-slate-100/80 px-3 py-3.5">
          <Brand />
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto px-3 py-5">
          <NavList groups={groups} pathname={pathname} unread={unread} />
        </div>
        <div className="border-t border-slate-100/80 p-3">{userCard}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="presentation">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="animate-overlay-in absolute inset-0 cursor-default bg-slate-950/50 backdrop-blur-[2px]"
            tabIndex={-1}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="animate-drawer-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-3">
              <Brand />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                aria-label="Close menu"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <div className="thin-scroll flex-1 overflow-y-auto px-3 py-5">
              <NavList
                groups={groups}
                pathname={pathname}
                unread={unread}
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
            <div className="border-t border-slate-100 p-3">{userCard}</div>
          </div>
        </div>
      ) : null}

      {/* Content column */}
      <div className="flex min-h-dvh flex-col lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/70 bg-surface/75 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
            >
              <Menu className="size-5" aria-hidden />
            </button>
            <span className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900">
              <span className="flex size-7 items-center justify-center rounded-lg bg-linear-to-br from-indigo-500 to-violet-600 text-white">
                <GraduationCap className="size-4" aria-hidden />
              </span>
              UniSync
            </span>
          </div>

          <div className="hidden min-w-0 lg:block">
            <span className="inline-flex items-center gap-2 rounded-full bg-surface/80 px-3 py-1.5 text-xs font-medium text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ring-1 ring-slate-200/80">
              <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
              {ROLE_LABELS[user.role] ?? user.role} workspace
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <Link
              href="/notifications"
              className="relative rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            >
              <Bell className="size-5" aria-hidden />
              {unread > 0 ? (
                <span className="absolute top-0.5 right-0.5 flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] leading-4 font-semibold text-white tabular-nums ring-2 ring-surface">
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </Link>
            <Link
              href="/profile"
              className="hidden items-center gap-2 rounded-xl px-2 py-1.5 text-sm text-slate-700 transition hover:bg-slate-100/80 sm:flex"
            >
              <span className="flex size-8 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 to-violet-600 text-[11px] font-semibold text-white shadow-sm shadow-indigo-600/20">
                {initials}
              </span>
              <span className="max-w-36 truncate font-medium">{user.fullName}</span>
            </Link>
          </div>
        </header>

        <main id="main-content" className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>

        <footer className="border-t border-slate-200/60 px-4 py-4 text-center text-xs text-slate-400 sm:px-6">
          UniSync · Times in Asia/Colombo (UTC+05:30) · Need a hand? Check the demo walkthrough in the README.
        </footer>
      </div>
    </div>
  );
}
