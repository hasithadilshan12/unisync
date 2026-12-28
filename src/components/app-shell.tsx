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
    <Link href="/dashboard" className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-600/25">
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
    <nav className="space-y-5" aria-label="Main navigation">
      {groups.map((group, index) => (
        <div key={group.title ?? `group-${index}`}>
          {group.title ? (
            <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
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
                      "group flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4.5 shrink-0",
                        active ? "text-indigo-600" : "text-slate-400 group-hover:text-slate-600",
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {showUnread ? (
                      <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white tabular-nums">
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
    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
      <div className="flex items-center gap-2.5">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white"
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
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
      >
        <LogOut className="size-3.5" aria-hidden />
        {loggingOut ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );

  return (
    <div className="min-h-dvh bg-slate-50">
      <a
        href="#main-content"
        className="sr-only z-[120] rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="border-b border-slate-100 px-3 py-3.5">
          <Brand />
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto px-3 py-4">
          <NavList groups={groups} pathname={pathname} unread={unread} />
        </div>
        <div className="border-t border-slate-100 p-3">{userCard}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="presentation">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="animate-overlay-in absolute inset-0 cursor-default bg-slate-900/45"
            tabIndex={-1}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="animate-drawer-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl"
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
            <div className="thin-scroll flex-1 overflow-y-auto px-3 py-4">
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
      <div className="flex min-h-dvh flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
            >
              <Menu className="size-5" aria-hidden />
            </button>
            <span className="text-base font-semibold tracking-tight text-slate-900">UniSync</span>
          </div>

          <div className="hidden min-w-0 lg:block">
            <p className="truncate text-sm text-slate-500">
              {ROLE_LABELS[user.role] ?? user.role} workspace
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <Link
              href="/notifications"
              className="relative rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            >
              <Bell className="size-5" aria-hidden />
              {unread > 0 ? (
                <span className="absolute top-0.5 right-0.5 flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] leading-4 font-semibold text-white tabular-nums ring-2 ring-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </Link>
            <Link
              href="/profile"
              className="hidden items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700 transition hover:bg-slate-100 sm:flex"
            >
              <span className="flex size-7 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-semibold text-indigo-700">
                {initials}
              </span>
              <span className="max-w-36 truncate font-medium">{user.fullName}</span>
            </Link>
          </div>
        </header>

        <main id="main-content" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>

        <footer className="border-t border-slate-200/70 px-4 py-4 text-center text-xs text-slate-400 sm:px-6">
          UniSync · Times in Asia/Colombo (UTC+05:30) · Need a hand? Check the demo walkthrough in the README.
        </footer>
      </div>
    </div>
  );
}
