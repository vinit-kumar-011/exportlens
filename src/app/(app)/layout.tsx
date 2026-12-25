"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { api, getToken } from "@/lib/client";

/**
 * Client-side auth guard. Works even when preview frames block cookies,
 * because it verifies the session via a Bearer token stored in localStorage.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    api("/api/account")
      .then(() => setLoading(false))
      .catch(() => {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- plain navigation outside React
        window.location.assign("/login");
      });
  }, [router]);

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center text-[var(--color-text-muted)]">
        Loading your workspace…
      </div>
    );
  }
  return <AppShell>{children}</AppShell>;
}
