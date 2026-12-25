"use client";
import { useCallback, useEffect, useState } from "react";

export class ApiClientError extends Error {
  constructor(message: string, public code?: string, public status?: number) {
    super(message);
  }
}

const TOKEN_KEY = "el_token";

// In-memory token. Critical for cross-site preview frames that block BOTH cookies
// and localStorage: a module-level variable is immune to both. Persisted to
// localStorage only as a best-effort refresh-survival fallback.
let memoryToken: string | null = null;
try {
  memoryToken = localStorage.getItem(TOKEN_KEY);
} catch {
  /* storage blocked */
}

/** Session token stored client-side so auth survives preview frames that block cookies. */
export function getToken(): string | null {
  if (memoryToken) return memoryToken;
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(t: string | null) {
  memoryToken = t;
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage may be unavailable */
  }
}

export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(url, {
    method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"),
    headers: {
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      // Send via both standard and custom headers: some preview proxies strip Authorization.
      ...(token ? { Authorization: `Bearer ${token}`, "x-session-token": token } : {}),
    },
    body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
  });
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("json")) {
    if (!res.ok) throw new ApiClientError(`Request failed (${res.status})`, "http_error", res.status);
    return (await res.text()) as T;
  }
  const json = await res.json().catch(() => null);
  // Capture the token returned by login/register so subsequent calls are authenticated.
  if (json?.data?.token) setToken(json.data.token as string);
  if (res.status === 401) {
    if (token) setToken(null);
    if (!url.startsWith("/api/auth")) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- plain navigation outside React
      window.location.href = "/login";
    }
  }
  if (!res.ok) throw new ApiClientError(json?.error?.message ?? `Request failed (${res.status})`, json?.error?.code, res.status);
  return json.data as T;
}

export function useApi<T>(url: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: !!url });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    api<T>(url)
      .then((data) => !cancelled && setState({ data, loading: false }))
      .catch((e: Error) => !cancelled && setState((s) => ({ ...s, error: e.message, loading: false })));
    return () => {
      cancelled = true;
    };
  }, [url, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export const fmtDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—");
export const fmtDateTime = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
export const fmtPct = (n: number | null | undefined) => (n == null ? "n/a" : `${n}%`);
export const timeAgo = (d: Date | string) => {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export function download(filename: string, content: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Tiny toast bus. */
type Toast = { id: number; tone: "ok" | "bad"; message: string };
let toastListeners: ((t: Toast) => void)[] = [];
let toastId = 0;
export function toast(tone: "ok" | "bad", message: string) {
  const t = { id: ++toastId, tone, message };
  toastListeners.forEach((l) => l(t));
}
export function useToasts() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const l = (t: Toast) => {
      setItems((prev) => [...prev, t]);
      setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== t.id)), 4500);
    };
    toastListeners.push(l);
    return () => {
      toastListeners = toastListeners.filter((x) => x !== l);
    };
  }, []);
  return items;
}
