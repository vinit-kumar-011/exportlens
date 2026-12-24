"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell, BarChart3, Boxes, BrainCircuit, ChevronsLeft, ChevronsRight, Compass, LayoutDashboard, LogOut, Mail, MailCheck, Menu, Moon, Plug, Search, Send, Settings, Sun, Users, X,
} from "lucide-react";
import { api, useApi } from "@/lib/client";
import { cn, useUi } from "@/components/ui";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/discover", label: "Discover Buyers", icon: Compass },
  { href: "/leads", label: "Lead Database", icon: Users },
  { href: "/verification", label: "Email Verification", icon: MailCheck },
  { href: "/classification", label: "AI Classification", icon: BrainCircuit },
  { href: "/products", label: "Products & Catalogues", icon: Boxes },
  { href: "/outreach", label: "Outreach Studio", icon: Mail },
  { href: "/campaigns", label: "Campaigns", icon: Send },
  { href: "/reports", label: "Reports & Analytics", icon: BarChart3 },
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/settings", label: "Settings", icon: Settings },
];

function useClickOutside(onOut: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  });
  return ref;
}

function GlobalSearch() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useClickOutside(() => setOpen(false));
  const { data } = useApi<{ leads: { id: string; name: string; sub: string | null }[]; products: { id: string; name: string; sub: string }[] }>(q.trim().length >= 2 ? `/api/notifications?q=${encodeURIComponent(q.trim())}` : null);
  const show = open && q.trim().length >= 2;
  return (
    <div ref={ref} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" />
      <input aria-label="Global search" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) { router.push(`/leads?q=${encodeURIComponent(q.trim())}`); setOpen(false); } }}
        placeholder="Search leads, companies, products…" className="input !pl-8" />
      {show && (
        <div className="fade-in absolute left-0 right-0 top-11 z-40 max-h-80 overflow-y-auto rounded-lg border bg-surface p-1 shadow-xl">
          {!data ? <p className="p-3 text-xs text-muted">Searching…</p> : data.leads.length + data.products.length === 0 ? <p className="p-3 text-xs text-muted">No matches</p> : (
            <>
              {data.leads.map((l) => <Link key={l.id} href={`/leads/${l.id}`} onClick={() => { setOpen(false); setQ(""); }} className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2"><span className="font-medium">{l.name}</span> <span className="text-xs text-muted">Lead{l.sub ? ` · ${l.sub}` : ""}</span></Link>)}
              {data.products.map((p) => <Link key={p.id} href="/products" onClick={() => { setOpen(false); setQ(""); }} className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2"><span className="font-medium">{p.name}</span> <span className="text-xs text-muted">Product · {p.sub}</span></Link>)}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  const { data } = useApi<{ items: { text: string; href: string }[] }>("/api/notifications");
  const n = data?.items.length ?? 0;
  return (
    <div ref={ref} className="relative">
      <button aria-label="Notifications" onClick={() => setOpen((o) => !o)} className="relative rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-fg">
        <Bell className="size-[18px]" />
        {n > 0 && <span className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-accent text-[10px] font-semibold text-accent-fg">{n}</span>}
      </button>
      {open && (
        <div className="fade-in absolute right-0 top-11 z-40 w-80 rounded-lg border bg-surface p-1 shadow-xl">
          <p className="px-3 py-2 text-xs font-semibold text-muted">Notifications</p>
          {n === 0 ? <p className="px-3 pb-3 text-sm text-muted">You&apos;re all caught up.</p> : data!.items.map((i) => <Link key={i.text} href={i.href} onClick={() => setOpen(false)} className="block rounded-md px-3 py-2 text-sm hover:bg-surface-2">{i.text}</Link>)}
        </div>
      )}
    </div>
  );
}

export function AppShell({ user, workspace, children }: { user: { name: string; email: string }; workspace: string; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useUi();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [dark, setDark] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useClickOutside(() => setMenu(false));
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark")); // eslint-disable-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem("sidebar") === "1");
  }, []);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  };
  const logout = async () => {
    try { await api("/api/auth/logout", { method: "POST", body: {} }); router.push("/login"); router.refresh(); } catch { toast("error", "Could not log out"); }
  };
  const nav = (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3" aria-label="Main">
      {NAV.map((n) => {
        const active = pathname === n.href || pathname.startsWith(n.href + "/");
        return (
          <Link key={n.href} href={n.href} onClick={() => setMobile(false)} title={collapsed ? n.label : undefined} aria-current={active ? "page" : undefined}
            className={cn("group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition", active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-fg", collapsed && "lg:justify-center")}>
            <n.icon className="size-[17px] shrink-0" />
            <span className={cn(collapsed && "lg:hidden")}>{n.label}</span>
          </Link>
        );
      })}
    </nav>
  );
  const brand = (
    <div className="flex h-14 items-center gap-2 border-b px-4">
      <div className="grid size-7 place-items-center rounded-md bg-accent text-[13px] font-bold text-accent-fg">E</div>
      <span className={cn("text-[15px] font-semibold tracking-tight", collapsed && "lg:hidden")}>ExportLens</span>
    </div>
  );
  return (
    <div className="min-h-screen">
      <aside className={cn("no-print fixed inset-y-0 left-0 z-30 hidden flex-col border-r bg-surface transition-[width] lg:flex", collapsed ? "w-[60px]" : "w-60")}>
        {brand}{nav}
        <button onClick={() => { setCollapsed(!collapsed); localStorage.setItem("sidebar", collapsed ? "0" : "1"); }} aria-label="Toggle sidebar" className="m-2 flex items-center justify-center rounded-lg p-2 text-muted hover:bg-surface-2">
          {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
        </button>
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobile(false)} />
          <aside className="fade-in relative flex h-full w-64 flex-col bg-surface">
            <button aria-label="Close menu" onClick={() => setMobile(false)} className="absolute right-2 top-3 rounded p-1 text-muted"><X className="size-5" /></button>
            {brand}{nav}
          </aside>
        </div>
      )}
      <div className={cn("transition-[padding]", collapsed ? "lg:pl-[60px]" : "lg:pl-60")}>
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-surface/90 px-4 backdrop-blur">
          <button aria-label="Open menu" onClick={() => setMobile(true)} className="rounded-lg p-2 text-muted hover:bg-surface-2 lg:hidden"><Menu className="size-5" /></button>
          <span className="hidden whitespace-nowrap rounded-md border bg-surface-2 px-2 py-1 text-xs font-medium sm:block" title="Current workspace">{workspace}</span>
          <div className="flex flex-1 justify-center"><GlobalSearch /></div>
          <Notifications />
          <button aria-label="Toggle theme" onClick={toggleTheme} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-fg">{dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}</button>
          <div ref={menuRef} className="relative">
            <button aria-label="Account menu" onClick={() => setMenu((m) => !m)} className="grid size-8 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{user.name.slice(0, 1).toUpperCase()}</button>
            {menu && (
              <div className="fade-in absolute right-0 top-10 z-40 w-56 rounded-lg border bg-surface p-1 shadow-xl">
                <div className="border-b px-3 py-2"><p className="truncate text-sm font-medium">{user.name}</p><p className="truncate text-xs text-muted">{user.email}</p></div>
                <Link href="/settings" onClick={() => setMenu(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-surface-2"><Settings className="size-4" />Account settings</Link>
                <button onClick={logout} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-bad hover:bg-surface-2"><LogOut className="size-4" />Log out</button>
              </div>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
