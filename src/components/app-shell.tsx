"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { clsx } from "clsx";
import {
  LayoutDashboard, Search, Database, MailCheck, BrainCircuit, Package,
  Send, Megaphone, BarChart3, Plug, Settings, Bell, Sun, Moon, LogOut, Menu, X, Globe,
} from "lucide-react";
import { api, useApi, timeAgo, setToken } from "@/lib/client";
import { Button, Badge, ToastHost } from "@/components/ui";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/discover", label: "Discover Buyers", icon: Search },
  { href: "/leads", label: "Lead Database", icon: Database },
  { href: "/verification", label: "Email Verification", icon: MailCheck },
  { href: "/classification", label: "AI Classification", icon: BrainCircuit },
  { href: "/products", label: "Products & Catalogues", icon: Package },
  { href: "/outreach", label: "Outreach Studio", icon: Send },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/reports", label: "Reports & Analytics", icon: BarChart3 },
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [search, setSearch] = useState("");

  const account = useApi<{ user: { name: string; email: string }; workspace: { name: string } }>("/api/account");
  const notifs = useApi<{ activity: { id: string; message: string; createdAt: string }[]; counts: { needsAttention: number } }>("/api/notifications");

  // Theme state lives on <html class="dark"> (set by the head script) — no React state needed.
  const toggleTheme = () => {
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");
  };

  const logout = async () => {
    try {
      // Server clears the httpOnly cookie first (token still in memory so the
      // request is authenticated), then the in-memory copy is dropped.
      await api("/api/auth/logout", { method: "POST", body: {} });
    } catch {
      /*Even if the call fails, local session state is cleared below. */
    } finally {
      setToken(null);
    }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full navigation after logout
    window.location.assign("/login");
  };

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (search.trim()) router.push(`/leads?q=${encodeURIComponent(search.trim())}`);
  };

  const sidebar = (
    <nav className="flex h-full flex-col gap-0.5 p-3">
      <div className="mb-4 flex items-center gap-2 px-2">
        <div className="grid size-7 place-items-center rounded-md bg-[var(--color-accent)] text-xs font-bold text-white dark:text-[#04201d]">E</div>
        <span className="text-sm font-semibold tracking-tight">ExportLens</span>
      </div>
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={clsx(
              "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition",
              active
                ? "bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent-strong)]"
                : "text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)]",
            )}
          >
            <item.icon className="size-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
      <div className="mt-auto border-t border-[var(--color-border)] pt-3">
        <button
          onClick={logout}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-danger)]"
        >
          <LogOut className="size-4" />
          Log out
        </button>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-[var(--color-border)] bg-[var(--color-surface)] lg:block">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-60 border-r border-[var(--color-border)] bg-[var(--color-surface)]">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        {/* Top bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 backdrop-blur sm:px-5">
          <button className="rounded-md p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] lg:hidden" onClick={() => setMobileOpen(true)}>
            <Menu className="size-5" />
          </button>

          <div className="hidden items-center gap-2 text-xs text-[var(--color-muted)] sm:flex">
            <Globe className="size-3.5" />
            <span className="max-w-40 truncate font-medium text-[var(--color-ink)]">{account.data?.workspace.name || "Workspace"}</span>
          </div>

          <form onSubmit={submitSearch} className="ml-auto min-w-0 max-w-xs flex-1 sm:ml-4">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search leads…"
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-1.5 text-sm outline-none placeholder:text-[var(--color-muted)]/70 focus:border-[var(--color-accent)]"
            />
          </form>

          <div className="relative">
            <button
              onClick={() => { setNotifOpen(!notifOpen); setProfileOpen(false); }}
              className="relative rounded-md p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-surface-2)]"
            >
              <Bell className="size-4.5" />
              {!!notifs.data?.counts.needsAttention && (
                <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-[var(--color-danger)] px-1 text-[9px] font-bold text-white">
                  {notifs.data.counts.needsAttention > 99 ? "99+" : notifs.data.counts.needsAttention}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-9 w-80 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl">
                <div className="border-b border-[var(--color-border)] px-3 py-2 text-xs font-semibold">Notifications</div>
                <div className="max-h-72 overflow-y-auto">
                  {!notifs.data?.activity?.length && <p className="px-3 py-4 text-xs text-[var(--color-muted)]">No activity yet.</p>}
                  {notifs.data?.activity?.map((a) => (
                    <div key={a.id} className="border-b border-[var(--color-border)] px-3 py-2 last:border-0">
                      <p className="text-xs">{a.message}</p>
                      <p className="mt-0.5 text-[10px] text-[var(--color-muted)]">{timeAgo(a.createdAt)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button onClick={toggleTheme} className="rounded-md p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-surface-2)]" aria-label="Toggle theme">
            <Sun className="hidden size-4.5 dark:block" />
            <Moon className="size-4.5 dark:hidden" />
          </button>

          <div className="relative">
            <button
              onClick={() => { setProfileOpen(!profileOpen); setNotifOpen(false); }}
              className="grid size-8 place-items-center rounded-full bg-[var(--color-accent-soft)] text-xs font-semibold text-[var(--color-accent-strong)]"
            >
              {(account.data?.user.name || "?").slice(0, 1).toUpperCase()}
            </button>
            {profileOpen && (
              <div className="absolute right-0 top-9 w-56 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl">
                <div className="border-b border-[var(--color-border)] px-3 py-2.5">
                  <p className="truncate text-sm font-medium">{account.data?.user.name}</p>
                  <p className="truncate text-xs text-[var(--color-muted)]">{account.data?.user.email}</p>
                </div>
                <Link href="/settings" onClick={() => setProfileOpen(false)} className="block px-3 py-2 text-sm hover:bg-[var(--color-surface-2)]">
                  Account settings
                </Link>
                <button onClick={logout} className="block w-full px-3 py-2 text-left text-sm text-[var(--color-danger)] hover:bg-[var(--color-surface-2)]">
                  Log out
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="min-w-0 flex-1 px-3 py-5 sm:px-5 lg:px-7">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
      <ToastHost />
    </div>
  );
}
