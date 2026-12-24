"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Compass, MailCheck, BrainCircuit, BarChart3 } from "lucide-react";
import { api } from "@/lib/client";
import { Button, TextField, Notice } from "@/components/ui";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", email: "", password: "", workspaceName: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      await api(`/api/auth/${mode}`, { body: mode === "login" ? { email: f.email, password: f.password } : f });
      router.push("/dashboard"); router.refresh();
    } catch (err) { setError((err as Error).message); setLoading(false); }
  };
  const steps = [[Compass, "Discover", "Search sources or capture manual research"], [MailCheck, "Validate", "Syntax, DNS/MX and optional mailbox checks"], [BrainCircuit, "Classify", "Gemini AI with a labelled rules-based fallback"], [BarChart3, "Outreach & analyse", "Approved sends, tracking and reports"]] as const;
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="hidden flex-col justify-between bg-[#0b1f24] p-10 text-white lg:flex">
        <div className="flex items-center gap-2"><div className="grid size-8 place-items-center rounded-md bg-[#34c4b6] font-bold text-[#04201d]">E</div><span className="text-lg font-semibold tracking-tight">ExportLens</span></div>
        <div>
          <h1 className="max-w-md text-3xl font-semibold leading-tight tracking-tight">Find genuine international buyers, then reach them responsibly.</h1>
          <p className="mt-3 max-w-md text-sm text-white/65">A buyer-discovery and export outreach workspace for Indian exporters: discover → extract → validate → classify → organise → outreach → track → analyse.</p>
          <ul className="mt-8 space-y-4">{steps.map(([I, t, d]) => <li key={t} className="flex items-start gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-md bg-white/10"><I className="size-4 text-[#34c4b6]" /></span><span><b className="text-sm font-medium">{t}</b><br /><span className="text-xs text-white/60">{d}</span></span></li>)}</ul>
        </div>
        <p className="text-xs text-white/40">No fabricated data: every result is labelled live, imported, manual, demo or fallback.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div><h2 className="text-xl font-semibold tracking-tight">{mode === "login" ? "Sign in to your workspace" : "Create your workspace"}</h2>
            <p className="mt-1 text-sm text-muted">{mode === "login" ? "Welcome back." : "Each account gets a private, isolated workspace."}</p></div>
          {error && <Notice tone="bad">{error}</Notice>}
          {mode === "register" && <TextField label="Full name" value={f.name} onChange={set("name")} required autoComplete="name" />}
          <TextField label="Email" type="email" value={f.email} onChange={set("email")} required autoComplete="email" />
          <TextField label="Password" type="password" value={f.password} onChange={set("password")} required minLength={mode === "register" ? 8 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} hint={mode === "register" ? "At least 8 characters" : undefined} />
          {mode === "register" && <TextField label="Workspace name (optional)" value={f.workspaceName} onChange={set("workspaceName")} placeholder="e.g. Jaipur Handicrafts Exports" />}
          <Button type="submit" variant="primary" className="w-full" loading={loading}>{mode === "login" ? "Sign in" : "Create account"}</Button>
          <p className="text-center text-sm text-muted">{mode === "login" ? <>New here? <Link className="font-medium text-accent hover:underline" href="/register">Create an account</Link></> : <>Already registered? <Link className="font-medium text-accent hover:underline" href="/login">Sign in</Link></>}</p>
        </form>
      </div>
    </div>
  );
}
