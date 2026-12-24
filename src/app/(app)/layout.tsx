import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getCurrentAuth } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const auth = await getCurrentAuth();
  if (!auth) redirect("/login");
  return (
    <AppShell user={{ name: auth.user.name, email: auth.user.email }} workspace={auth.workspace.name}>
      {children}
    </AppShell>
  );
}
