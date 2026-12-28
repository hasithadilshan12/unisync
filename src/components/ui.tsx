"use client";

import {
  useEffect,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Info,
  LoaderCircle,
  RefreshCw,
  Search,
  TriangleAlert,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "danger-soft" | "success";
type ButtonSize = "sm" | "md" | "lg" | "icon";

const variantClass: Record<ButtonVariant, string> = {
  primary:
    "bg-linear-to-b from-indigo-500 to-indigo-600 text-white shadow-[0_1px_2px_rgba(15,23,42,0.1),0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-indigo-700/25 ring-inset hover:from-indigo-500 hover:to-indigo-700 active:from-indigo-600 active:to-indigo-700",
  secondary:
    "bg-slate-100 text-slate-800 ring-1 ring-slate-200 ring-inset hover:bg-slate-200/80 active:bg-slate-200",
  outline:
    "bg-surface text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-200 ring-inset hover:bg-slate-50 hover:text-slate-900 hover:ring-slate-300 active:bg-slate-100",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  danger:
    "bg-linear-to-b from-rose-500 to-rose-600 text-white shadow-[0_1px_2px_rgba(15,23,42,0.1),0_8px_18px_-8px_rgba(225,29,72,0.6)] ring-1 ring-rose-700/25 ring-inset hover:to-rose-700 active:to-rose-700",
  "danger-soft": "bg-danger-soft text-danger ring-1 ring-danger-line ring-inset hover:bg-danger-soft-strong",
  success:
    "bg-linear-to-b from-emerald-500 to-emerald-600 text-white shadow-[0_1px_2px_rgba(15,23,42,0.1),0_8px_18px_-8px_rgba(5,150,105,0.6)] ring-1 ring-emerald-700/25 ring-inset hover:to-emerald-700 active:to-emerald-700",
};

const sizeClass: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 rounded-lg px-3 text-xs",
  md: "h-9.5 gap-2 rounded-xl px-3.5 text-sm",
  lg: "h-11 gap-2 rounded-xl px-5 text-sm",
  icon: "size-9 rounded-xl",
};

export function buttonClass(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
) {
  return cn(
    "inline-flex shrink-0 items-center justify-center font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-150 select-none active:translate-y-px disabled:pointer-events-none disabled:opacity-55 disabled:active:translate-y-0",
    variantClass[variant],
    sizeClass[size],
    className,
  );
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

export function Card({
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200/80 bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(15,23,42,0.22)]",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            {title ? <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-slate-500">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      )}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

export type BadgeTone =
  | "slate"
  | "indigo"
  | "emerald"
  | "amber"
  | "rose"
  | "sky"
  | "violet"
  | "outline";

const badgeTone: Record<BadgeTone, string> = {
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
  indigo: "bg-accent-soft text-accent ring-accent-line",
  emerald: "bg-success-soft text-success ring-success-line",
  amber: "bg-warning-soft text-warning ring-warning-line",
  rose: "bg-danger-soft text-danger ring-danger-line",
  sky: "bg-info-soft text-info ring-info-line",
  violet: "bg-accent-soft text-accent ring-accent-line",
  outline: "bg-surface text-slate-600 ring-slate-200",
};

export function Badge({
  tone = "slate",
  icon: Icon,
  children,
  className,
}: {
  tone?: BadgeTone;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset",
        badgeTone[tone],
        className,
      )}
    >
      {Icon ? <Icon className="size-3.5" aria-hidden /> : null}
      {children}
    </span>
  );
}

export type WorkloadLevelKey = "OK" | "MEDIUM" | "HIGH";

export const LEVEL_META: Record<
  WorkloadLevelKey,
  { label: string; tone: BadgeTone; icon: LucideIcon; bar: string; soft: string; text: string; ring: string }
> = {
  OK: {
    label: "Balanced",
    tone: "emerald",
    icon: CheckCircle2,
    bar: "bg-emerald-500",
    soft: "bg-success-soft",
    text: "text-success",
    ring: "ring-success-line",
  },
  MEDIUM: {
    label: "Medium",
    tone: "amber",
    icon: AlertTriangle,
    bar: "bg-amber-500",
    soft: "bg-warning-soft",
    text: "text-warning",
    ring: "ring-warning-line",
  },
  HIGH: {
    label: "High",
    tone: "rose",
    icon: Flame,
    bar: "bg-rose-500",
    soft: "bg-danger-soft",
    text: "text-danger",
    ring: "ring-danger-line",
  },
};

export function LevelBadge({
  level,
  className,
  short = false,
}: {
  level: string;
  className?: string;
  short?: boolean;
}) {
  const key: WorkloadLevelKey = level === "HIGH" || level === "MEDIUM" ? level : "OK";
  const meta = LEVEL_META[key];
  const Icon = meta.icon;
  return (
    <Badge tone={meta.tone} icon={Icon} className={className}>
      {short && key !== "OK" ? (key === "HIGH" ? "High" : "Medium") : meta.label}
    </Badge>
  );
}

export function ActivityStatusBadge({ status }: { status: string }) {
  if (status === "PUBLISHED") return <Badge tone="emerald">Published</Badge>;
  if (status === "DRAFT") return <Badge tone="amber">Draft</Badge>;
  if (status === "CANCELLED") return <Badge tone="slate">Cancelled</Badge>;
  return <Badge tone="slate">{status}</Badge>;
}

export function ReportStatusBadge({ status }: { status: string }) {
  if (status === "OPEN") return <Badge tone="rose">Open</Badge>;
  if (status === "UNDER_REVIEW") return <Badge tone="amber">Under review</Badge>;
  if (status === "RESOLVED") return <Badge tone="emerald">Resolved</Badge>;
  if (status === "DISMISSED") return <Badge tone="slate">Dismissed</Badge>;
  return <Badge tone="slate">{status}</Badge>;
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------

const controlClass =
  "w-full rounded-xl border border-slate-200 bg-surface px-3 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-4 aria-[invalid=true]:ring-rose-500/15";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(controlClass, "h-9.5", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(controlClass, "min-h-20 py-2 leading-relaxed", className)} {...rest} />;
}

export function Select({
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(controlClass, "select-chevron h-9.5 appearance-none pr-9", className)} {...rest}>
      {children}
    </select>
  );
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-700">
        {label}
        {required ? <span className="ml-0.5 text-danger" aria-hidden> *</span> : null}
      </label>
      {children}
      {error ? (
        <p className="text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function Checkbox({
  label,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700", className)}>
      <input
        type="checkbox"
        className="size-4 rounded border-slate-300 accent-indigo-600"
        {...rest}
      />
      <span>{label}</span>
    </label>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
        aria-hidden
      />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="pl-9"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal / Drawer
// ---------------------------------------------------------------------------

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  variant = "dialog",
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  variant?: "dialog" | "drawer";
  busy?: boolean;
}) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose, busy]);

  if (!open) return null;

  const widths = {
    sm: "max-w-md",
    md: "max-w-lg",
    lg: "max-w-2xl",
    xl: "max-w-4xl",
    "2xl": "max-w-6xl",
  } as const;

  if (variant === "drawer") {
    return (
      <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
        <button
          type="button"
          aria-label="Close panel"
          onClick={() => !busy && onClose()}
          className="animate-overlay-in absolute inset-0 cursor-default bg-slate-950/40 backdrop-blur-[1px]"
          tabIndex={-1}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="animate-drawer-in relative flex h-full w-full max-w-xl flex-col bg-surface shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-900">
                {title}
              </h2>
              {description ? <div className="mt-0.5 text-sm text-slate-500">{description}</div> : null}
            </div>
            <button
              type="button"
              onClick={() => !busy && onClose()}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <div className="thin-scroll flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              {footer}
            </div>
          ) : null}
        </aside>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:items-center sm:p-6" role="presentation">
      <button
        type="button"
        aria-label="Close dialog"
        onClick={() => !busy && onClose()}
        className="animate-overlay-in fixed inset-0 cursor-default bg-slate-950/50 backdrop-blur-[2px]"
        tabIndex={-1}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "animate-pop-in relative my-auto flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-3xl bg-surface shadow-[0_24px_70px_-20px_rgba(15,23,42,0.45)] ring-1 ring-slate-900/5",
          widths[size],
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-900">
              {title}
            </h2>
            {description ? <div className="mt-0.5 text-sm text-slate-500">{description}</div> : null}
          </div>
          <button
            type="button"
            onClick={() => !busy && onClose()}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto px-5 py-4 sm:px-6">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 rounded-b-3xl border-t border-slate-100 bg-slate-50/80 px-5 py-3.5 sm:px-6">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirm",
  tone = "primary",
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  message: ReactNode;
  confirmLabel?: string;
  tone?: "primary" | "danger" | "success";
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      busy={loading}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : tone === "success" ? "success" : "primary"}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-slate-600">{message}</div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Feedback / states
// ---------------------------------------------------------------------------

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn("size-5 animate-spin text-accent", className)} aria-hidden />;
}

export function LoadingBlock({ label = "Loading…", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 py-12 text-sm text-slate-500", className)} role="status">
      <Spinner className="size-6" />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse-soft rounded-lg bg-slate-200/80", className)} aria-hidden />;
}

export function ErrorState({
  message,
  onRetry,
  className,
  code,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
  code?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 rounded-xl border border-danger-line bg-danger-soft/60 px-5 py-10 text-center", className)} role="alert">
      <XCircle className="size-8 text-danger" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-danger">
          {code === "FORBIDDEN" ? "You do not have access to this view" : "Could not load this content"}
        </p>
        <p className="mt-1 max-w-md text-sm text-danger/90">{message}</p>
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="size-3.5" aria-hidden /> Try again
        </Button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-linear-to-b from-slate-50/80 to-surface px-6 py-12 text-center", className)}>
      {Icon ? (
        <span className="flex size-12 items-center justify-center rounded-2xl bg-surface text-accent shadow-sm ring-1 ring-slate-200/80">
          <Icon className="size-5.5" aria-hidden />
        </span>
      ) : null}
      <p className="mt-1 text-sm font-semibold text-slate-800">{title}</p>
      {description ? <p className="max-w-md text-sm leading-relaxed text-slate-500">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Alert({
  tone = "info",
  title,
  children,
  className,
  action,
}: {
  tone?: "info" | "success" | "warning" | "danger";
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const meta = {
    info: { wrap: "border-info-line bg-info-soft text-info", Icon: Info, iconClass: "text-info" },
    success: { wrap: "border-success-line bg-success-soft text-success", Icon: CheckCircle2, iconClass: "text-success" },
    warning: { wrap: "border-warning-line bg-warning-soft text-warning", Icon: TriangleAlert, iconClass: "text-warning" },
    danger: { wrap: "border-danger-line bg-danger-soft text-danger", Icon: AlertTriangle, iconClass: "text-danger" },
  }[tone];
  const Icon = meta.Icon;
  return (
    <div className={cn("flex items-start gap-3 rounded-2xl border px-3.5 py-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.03)]", meta.wrap, className)} role={tone === "danger" ? "alert" : undefined}>
      <Icon className={cn("mt-0.5 size-4.5 shrink-0", meta.iconClass)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn(title && "mt-0.5", "leading-relaxed opacity-95")}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  icon: Icon,
  eyebrow,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <div className="mb-2">{eyebrow}</div> : null}
        <div className="flex items-center gap-3">
          {Icon ? (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/25">
              <Icon className="size-5" aria-hidden />
            </span>
          ) : null}
          <h1 className="text-[1.6rem] leading-tight font-semibold tracking-tight text-slate-900 sm:text-[1.75rem]">{title}</h1>
        </div>
        {description ? <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "indigo",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: "indigo" | "emerald" | "amber" | "rose" | "slate" | "sky" | "violet";
  className?: string;
}) {
  const tones: Record<string, string> = {
    indigo: "bg-accent-soft text-accent ring-accent-line",
    emerald: "bg-success-soft text-success ring-success-line",
    amber: "bg-warning-soft text-warning ring-warning-line",
    rose: "bg-danger-soft text-danger ring-danger-line",
    slate: "bg-slate-100 text-slate-600 ring-slate-200",
    sky: "bg-info-soft text-info ring-info-line",
    violet: "bg-accent-soft text-accent ring-accent-line",
  };
  return (
    <Card className={cn("relative overflow-hidden p-5 transition-shadow duration-200 hover:shadow-[0_2px_4px_rgba(15,23,42,0.05),0_18px_40px_-20px_rgba(15,23,42,0.28)]", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">{label}</p>
          <p className="mt-2 text-[1.7rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">{value}</p>
          {hint ? <p className="mt-2 text-xs leading-relaxed text-slate-500">{hint}</p> : null}
        </div>
        {Icon ? (
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl ring-1", tones[tone])}>
            <Icon className="size-5" aria-hidden />
          </span>
        ) : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tabs / pagination / tables
// ---------------------------------------------------------------------------

export type TabItem = { key: string; label: ReactNode; count?: number };

export function Tabs({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("thin-scroll flex gap-1 overflow-x-auto rounded-xl bg-slate-100/80 p-1 ring-1 ring-slate-200/60 ring-inset", className)} role="tablist">
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-all duration-150",
              active ? "bg-surface text-accent shadow-[0_1px_2px_rgba(15,23,42,0.06),0_4px_10px_-4px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70" : "text-slate-600 hover:bg-surface/60 hover:text-slate-900",
            )}
          >
            {item.label}
            {item.count !== undefined ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] leading-none font-semibold tabular-nums",
                  active ? "bg-accent-soft text-accent" : "bg-slate-200/80 text-slate-600",
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  className?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize && page <= 1) return null;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 pt-3 text-sm text-slate-500", className)}>
      <span className="tabular-nums">
        Showing <span className="font-medium text-slate-700">{from}–{to}</span> of{" "}
        <span className="font-medium text-slate-700">{total}</span>
      </span>
      <div className="flex items-center gap-1.5">
        <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <ChevronLeft className="size-4" aria-hidden /> Prev
        </Button>
        <span className="px-2 text-xs tabular-nums text-slate-500">
          Page {page} / {totalPages}
        </span>
        <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={page >= totalPages} aria-label="Next page">
          Next <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("thin-scroll overflow-x-auto", className)}>
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">{children}</table>
    </div>
  );
}

export const thClass =
  "relative border-b border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-[11px] font-semibold tracking-wider whitespace-nowrap text-slate-500 uppercase first:rounded-tl-lg first:pl-4 last:rounded-tr-lg last:pr-4";
export const tdClass =
  "relative border-b border-slate-100 px-3.5 py-3 align-middle text-slate-700 first:pl-4 last:pr-4";
