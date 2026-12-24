"use client";
import { use, useState } from "react";
import { api } from "@/lib/client";
import { Button, Card } from "@/components/ui";

export default function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<{ status: "idle" | "loading" | "done" | "error"; msg?: string }>({ status: "idle" });
  const go = async () => {
    setState({ status: "loading" });
    try {
      const r = await api<{ email: string }>(`/api/unsubscribe/${token}`, { method: "POST", body: {} });
      setState({ status: "done", msg: r.email });
    } catch (e) { setState({ status: "error", msg: (e as Error).message }); }
  };
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold">Email preferences</h1>
        {state.status === "done" ? (
          <p className="mt-3 text-sm text-muted">{state.msg} has been unsubscribed. You will not receive further outreach emails from this sender.</p>
        ) : (
          <>
            <p className="mt-3 text-sm text-muted">Confirm that you no longer wish to receive business outreach emails from this sender.</p>
            {state.status === "error" && <p className="mt-3 text-sm text-bad">{state.msg}</p>}
            <Button variant="primary" className="mt-5" onClick={go} loading={state.status === "loading"}>Unsubscribe me</Button>
          </>
        )}
      </Card>
    </main>
  );
}
