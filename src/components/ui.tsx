"use client";
import Link from "next/link";
import { clsx } from "clsx";
import { X, Inbox, CheckCircle2, AlertTriangle, ChevronRight, ChevronDown } from "lucide-react";
import type { ReactNode, InputHTMLAttributes, TextareaHTMLAttributes, SelectHTMLAttributes, ButtonHTMLAttributes } from "react";
import { useToasts } from "@/lib/client";

/* ---------- Button ---------- */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  loading?: boolean;
};
export function Button({ variant = "secondary", size = "md", loading, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      disabled={disabled || loading}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
        size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-sm",
        variant === "primary" && "bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-strong)] dark:text-[#04201d]",
        variant === "secondary" && "border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-surface-2)]",
        variant === "ghost" && "text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)]",
        variant === "danger" && "border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-danger)] hover:bg-[var(--color-surface-2)]",
        className,
      )}
      {...rest}
    >
      {loading && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

/* ---------- Fields ---------- */
export function TextField({
  label, hint, error, className, ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string; error?: string }) {
  return (
    <label className={clsx("block", className)}>
      {label && <span className="mb-1 block text-xs font-medium text-[var(--color-muted)]">{label}</span>}
      <input
        className={clsx(
          "w-full rounded-lg border bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)]/60 outline-none transition focus:border-[var(--color-accent)]",
          error ? "border-[var(--color-danger)]" : "border-[var(--color-border)]",
        )}
        {...rest}
      />
      {(hint || error) && <span className={clsx("mt-1 block text-xs", error ? "text-[var(--color-danger)]" : "text-[var(--color-muted)]")}>{error || hint}</span>}
    </label>
  );
}

export function TextArea({
  label, hint, className, ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; hint?: string }) {
  return (
    <label className={clsx("block", className)}>
      {label && <span className="mb-1 block text-xs font-medium text-[var(--color-muted)]">{label}</span>}
      <textarea
        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)]/60 outline-none transition focus:border-[var(--color-accent)]"
        {...rest}
      />
      {hint && <span className="mt-1 block text-xs text-[var(--color-muted)]">{hint}</span>}
    </label>
  );
}

export function SelectField({
  label, className, children, ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className={clsx("block", className)}>
      {label && <span className="mb-1 block text-xs font-medium text-[var(--color-muted)]">{label}</span>}
      <select
        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)] outline-none transition focus:border-[var(--color-accent)]"
        {...rest}
      >
        {children}
      </select>
    </label>
  );
}

/* ---------- Surfaces ---------- */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx("rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]", className)} style={{ boxShadow: "var(--shadow-card)" }}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-[var(--color-muted)]">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "ok" | "bad"; children: ReactNode }) {
  return (
    <div
      className={clsx(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
        tone === "ok" && "border-[var(--color-accent)]/30 bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]",
        tone === "bad" && "border-[var(--color-danger)]/30 bg-[var(--color-danger)]/10 text-[var(--color-danger)]",
        tone === "info" && "border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-muted)]",
      )}
    >
      {tone === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : tone === "bad" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : null}
      <div>{children}</div>
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="grid size-11 place-items-center rounded-xl bg-[var(--color-surface-2)] text-[var(--color-muted)]">
        {icon || <Inbox className="size-5" />}
      </div>
      <h3 className="mt-3 text-sm font-semibold">{title}</h3>
      {text && <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--color-muted)]">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-md bg-[var(--color-surface-2)]", className)} />;
}

/* ---------- Badges ---------- */
const STATUS_STYLE: Record<string, string> = {
  newly_discovered: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
  pending_validation: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  pending_classification: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  qualified: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  needs_review: "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  contacted: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  replied: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  interested: "bg-green-500/10 text-green-700 dark:text-green-300",
  not_interested: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  disqualified: "bg-red-500/10 text-red-700 dark:text-red-300",
  valid: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  invalid: "bg-red-500/10 text-red-700 dark:text-red-300",
  risky: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  disposable: "bg-purple-500/10 text-purple-700 dark:text-purple-300",
  unknown: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
  not_tested: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  error: "bg-red-500/10 text-red-700 dark:text-red-300",
  pending: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
  B2B: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  INDIVIDUAL: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  POTENTIAL_BUSINESS: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  UNCERTAIN: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  draft: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
  sent: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  failed: "bg-red-500/10 text-red-700 dark:text-red-300",
  replied_msg: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  running: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  paused: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  completed: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
  connected: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  not_configured: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
  gemini: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  rules_fallback: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  approved: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  overridden: "bg-purple-500/10 text-purple-700 dark:text-purple-300",
};

export function Badge({ value, className }: { value: string; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_STYLE[value] || "bg-slate-500/10 text-slate-600 dark:text-slate-300", className)}>
      {value.replace(/_/g, " ")}
    </span>
  );
}

export function DemoBadge() {
  return <span className="inline-flex items-center rounded-full bg-fuchsia-500/10 px-2 py-0.5 text-[10px] font-bold tracking-wide text-fuchsia-600 dark:text-fuchsia-300">DEMO</span>;
}

/* ---------- Modal ---------- */
export function Modal({ open, onClose, title, children, width = "max-w-lg" }: { open: boolean; onClose: () => void; title: string; children: ReactNode; width?: string }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className={`relative w-full ${width} max-h-[90vh] overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]`} style={{ boxShadow: "var(--shadow-card)" }}>
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded-md p-1 text-[var(--color-muted)] hover:bg-[var(--color-surface-2)]">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

/* ---------- Toasts ---------- */
export function ToastHost() {
  const items = useToasts();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className={clsx(
            "pointer-events-auto rounded-lg border px-3 py-2.5 text-sm shadow-lg",
            t.tone === "ok"
              ? "border-[var(--color-accent)]/40 bg-[var(--color-surface)] text-[var(--color-ink)]"
              : "border-[var(--color-danger)]/40 bg-[var(--color-surface)] text-[var(--color-ink)]",
          )}
        >
          <span className={clsx("mr-1.5 inline-block size-2 rounded-full", t.tone === "ok" ? "bg-[var(--color-accent)]" : "bg-[var(--color-danger)]")} />
          {t.message}
        </div>
      ))}
    </div>
  );
}

/* ---------- misc ---------- */
export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-[var(--color-muted)]">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function KpiCard({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: "good" | "bad" | "warn" }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-[var(--color-muted)]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight ${tone === "good" ? "text-[var(--color-accent)]" : tone === "bad" ? "text-[var(--color-danger)]" : tone === "warn" ? "text-[var(--color-warn)]" : ""}`}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[11px] text-[var(--color-muted)]">{sub}</p>}
    </Card>
  );
}

/* ---------- Workspace tabs, workflow stepper, progressive disclosure ---------- */
export function SegmentTabs<T extends string>({ items, value, onChange }: {
  items: { value: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="mb-4 inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-1" role="tablist">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={clsx(
            "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition",
            value === it.value
              ? "bg-[var(--color-accent)] text-white dark:text-[#04201d]"
              : "text-[var(--color-muted)] hover:text-[var(--color-ink)]",
          )}
        >
          {it.label}
          {typeof it.count === "number" && (
            <span className={clsx(
              "rounded-full px-1.5 py-px text-[10px] font-semibold",
              value === it.value ? "bg-white/25" : "bg-[var(--color-surface)] text-[var(--color-muted)]",
            )}>
              {it.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function WorkflowStepper({ steps, activeIndex }: {
  steps: { label: string; href: string; count?: number }[];
  activeIndex: number;
}) {
  return (
    <nav
      aria-label="Buyer workflow"
      className="mb-4 overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-2"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <ol className="flex min-w-max items-center">
        {steps.map((s, i) => (
          <li key={s.label} className="flex items-center">
            {i > 0 && <ChevronRight className="mx-1 size-3.5 shrink-0 text-[var(--color-muted)]/60" />}
            <Link
              href={s.href}
              aria-current={i === activeIndex ? "step" : undefined}
              className={clsx(
                "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition",
                i === activeIndex
                  ? "bg-[var(--color-accent-soft)] font-semibold text-[var(--color-accent-strong)]"
                  : "text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)]",
              )}
            >
              <span className={clsx(
                "grid size-5 place-items-center rounded-full text-[10px] font-bold",
                i === activeIndex
                  ? "bg-[var(--color-accent)] text-white dark:text-[#04201d]"
                  : "bg-[var(--color-surface-2)] text-[var(--color-muted)]",
              )}>
                {i + 1}
              </span>
              {s.label}
              {typeof s.count === "number" && (
                <span className="rounded-full bg-[var(--color-surface-2)] px-1.5 py-px text-[10px] font-semibold text-[var(--color-muted)]">
                  {s.count}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function AdvancedSection({ summary = "More options", className, children }: {
  summary?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details className={clsx("group", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-[var(--color-muted)] transition hover:text-[var(--color-ink)] [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
        {summary}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

export function LinkButton({ href, children, variant = "secondary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" }) {
  return (
    <Link
      href={href}
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition",
        variant === "primary"
          ? "bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-strong)] dark:text-[#04201d]"
          : "border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-2)]",
      )}
    >
      {children}
    </Link>
  );
}
