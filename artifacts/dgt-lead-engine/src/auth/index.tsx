import { createContext, useCallback, useContext, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Show as ClerkShow, useClerk, useUser } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * VITE_AUTH_PROVIDER picks the login system at build time:
 *   local - the app's own email/password accounts (portable; stored in your PostgreSQL)
 *   clerk - managed Clerk (current Replit preview)
 */
export const authMode: "local" | "clerk" = import.meta.env.VITE_AUTH_PROVIDER === "local" ? "local" : "clerk";
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

type Session = { status: "loading" } | { status: "out" } | { status: "in"; email: string };
type LocalCtx = { session: Session; refresh: () => Promise<void>; signOut: () => Promise<void> };
const LocalAuthContext = createContext<LocalCtx | null>(null);

async function api(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`/api/auth/${path}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Something went wrong. Please try again.");
  return data;
}

export function LocalAuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session>({ status: "loading" });
  const refresh = useCallback(async () => {
    try {
      const data = await api("me");
      setSession(data.signedIn ? { status: "in", email: String(data.email ?? "") } : { status: "out" });
    } catch { setSession({ status: "out" }); }
    qc.clear();
  }, [qc]);
  useEffect(() => { void refresh(); }, [refresh]);
  const signOut = useCallback(async () => { await api("sign-out", {}); await refresh(); }, [refresh]);
  const value = useMemo(() => ({ session, refresh, signOut }), [session, refresh, signOut]);
  return <LocalAuthContext.Provider value={value}>{children}</LocalAuthContext.Provider>;
}

function useLocalAuth(): LocalCtx {
  const ctx = useContext(LocalAuthContext);
  if (!ctx) throw new Error("LocalAuthProvider is missing.");
  return ctx;
}

/** Same shape as Clerk's <Show>, so pages do not care which login is active. */
export function Show({ when, children }: { when: "signed-in" | "signed-out"; children: ReactNode }) {
  if (authMode === "clerk") return <ClerkShow when={when}>{children}</ClerkShow>;
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { session } = useLocalAuth();
  if (session.status === "loading") return null;
  return (session.status === "in") === (when === "signed-in") ? <>{children}</> : null;
}

export function useCurrentUser(): { name: string } {
  if (authMode === "clerk") {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const { user } = useUser();
    return { name: user?.fullName || user?.primaryEmailAddress?.emailAddress || "Signed in" };
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { session } = useLocalAuth();
  return { name: session.status === "in" ? session.email : "Signed in" };
}

export function useSignOut(): () => void {
  if (authMode === "clerk") {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const { signOut } = useClerk();
    return () => { void signOut({ redirectUrl: basePath || "/" }); };
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { signOut } = useLocalAuth();
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [, setLocation] = useLocation();
  return () => { void signOut().then(() => setLocation("/")); };
}

export function LocalCredentialsForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const { refresh } = useLocalAuth();
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const up = mode === "sign-up";
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      await api(up ? "sign-up" : "sign-in", { email, password });
      await refresh();
      setLocation("/dashboard");
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong."); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="w-full max-w-[440px] space-y-5 rounded-2xl border border-border bg-card p-6 shadow-lg" data-testid={`form-${mode}`}>
      <div>
        <h1 className="font-display text-2xl font-extrabold">{up ? "Create your workspace" : "Back to your research"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{up ? "It starts empty — no invented data." : "Sign in to DGT Lead Engine."}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="auth-email">Email address</Label>
        <Input id="auth-email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} data-testid="input-email" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="auth-password">Password</Label>
        <Input id="auth-password" type="password" autoComplete={up ? "new-password" : "current-password"} required minLength={up ? 10 : 1} maxLength={128}
          value={password} onChange={e => setPassword(e.target.value)} data-testid="input-password" />
        {up && <p className="text-xs text-muted-foreground">At least 10 characters. A few random words is a good password.</p>}
      </div>
      {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm" data-testid="text-auth-error">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy} data-testid="button-auth-submit">{busy ? "Please wait…" : up ? "Create account" : "Sign in"}</Button>
      <p className="text-center text-sm text-muted-foreground">
        {up ? <>Already registered? <Link href="/sign-in" className="font-semibold underline">Sign in</Link></>
            : <>New here? <Link href="/sign-up" className="font-semibold underline">Create an account</Link></>}
      </p>
    </form>
  );
}
