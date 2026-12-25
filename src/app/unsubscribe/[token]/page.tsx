"use client";
import { use, useState } from "react";
import { api } from "@/lib/client";
import { Button, Notice, Card } from "@/components/ui";

export default function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [info, setInfo] = useState<{ email?: string; company?: string } | null>(null);
  const isLoading = state === "loading";

  const resolve = async () => {
    setState("loading");
    try {
      const res = await api<{ email: string; company: string | null; alreadyUnsubscribed: boolean }>(`/api/unsubscribe/${token}`);
      setInfo({ email: res.email, company: res.company || undefined });
      setState("idle");
    } catch (e) {
      setMessage((e as Error).message);
      setState("error");
    }
  };

  const confirmUnsub = async () => {
    setState("loading");
    try {
      await api(`/api/unsubscribe/${token}`, { method: "POST", body: {} });
      setState("done");
    } catch (e) {
      setMessage((e as Error).message);
      setState("error");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--color-bg)] p-4">
      <Card className="w-full max-w-md p-6 text-center">
        <div className="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-[var(--color-accent-soft)] text-lg">✉️</div>
        <h1 className="text-lg font-semibold">Unsubscribe</h1>
        <p className="mt-1 text-sm text-[var(--color-muted)]">
          Stop receiving outreach emails from this workspace.
        </p>

        {state === "idle" && !info && (
          <div className="mt-4">
            <Button variant="primary" onClick={resolve} loading={isLoading}>Check my subscription</Button>
          </div>
        )}

        {info && state === "idle" && (
          <div className="mt-4 space-y-3">
            <Notice tone="info">
              {info.company ? `${info.company} — ` : ""}{info.email}
            </Notice>
            <div className="flex justify-center gap-2">
              <Button variant="danger" onClick={confirmUnsub} loading={isLoading}>Unsubscribe me</Button>
              <Button variant="ghost" onClick={() => setInfo(null)}>Cancel</Button>
            </div>
          </div>
        )}

        {state === "done" && <div className="mt-4"><Notice tone="ok">You have been unsubscribed. You will not receive further outreach emails from this workspace.</Notice></div>}
        {state === "error" && <div className="mt-4"><Notice tone="bad">{message}</Notice></div>}

        <p className="mt-6 text-[11px] text-[var(--color-muted)]">
          This link is unique to you and does not require a login.
        </p>
      </Card>
    </div>
  );
}
