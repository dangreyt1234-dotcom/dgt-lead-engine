import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useClerk, useUser } from "@clerk/react";
import { Building2, ClipboardCheck, Database, FileStack, LayoutGrid, LogOut, Mail, Menu, Settings as SettingsIcon } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Wordmark } from "./logo";
import { useWorkspace } from "@/lib/api";
import { cn } from "@/lib/utils";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutGrid },
  { href: "/business", label: "Business profile", icon: Building2 },
  { href: "/leads", label: "Find leads", icon: Database },
  { href: "/review", label: "Review queue", icon: ClipboardCheck, countKey: "review" as const },
  { href: "/campaigns", label: "Campaign drafts", icon: Mail },
  { href: "/migration", label: "Legacy migration", icon: FileStack },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const [loc] = useLocation();
  const { ws } = useWorkspace();
  return (
    <nav className="space-y-0.5">
      {NAV.map((n) => {
        const active = loc === n.href;
        const count = n.countKey ? ws?.summary[n.countKey] : undefined;
        return (
          <Link key={n.href} href={n.href} onClick={onNavigate} data-testid={`link-nav-${n.href.slice(1)}`}
            className={cn("group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              active ? "bg-sidebar-primary text-sidebar-primary-foreground font-semibold" : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground")}>
            <n.icon className="h-4 w-4 transition-transform group-hover:scale-110" />
            <span className="flex-1">{n.label}</span>
            {!!count && <span className={cn("rounded-full px-1.5 font-mono text-[10px]", active ? "bg-sidebar/20" : "bg-sidebar-primary text-sidebar-primary-foreground")}>{count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function UserBlock() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const { ws, role } = useWorkspace();
  const name = user?.fullName || user?.primaryEmailAddress?.emailAddress || "Signed in";
  const initials = name.split(/[\s@]/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("");
  return (
    <div className="border-t border-sidebar-border pt-3">
      <p className="mb-2 truncate px-1 font-mono text-[10px] uppercase tracking-widest text-sidebar-foreground/50" data-testid="text-workspace-name">{ws?.name ?? "Workspace"} · {role}</p>
      <div className="flex items-center gap-2 px-1">
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground">{initials || "U"}</div>
        <p className="flex-1 truncate text-xs text-sidebar-foreground/90" data-testid="text-user">{name}</p>
        <button type="button" aria-label="Sign out" data-testid="button-signout" onClick={() => signOut({ redirectUrl: basePath || "/" })}
          className="rounded-md p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"><LogOut className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grain min-h-[100dvh] bg-background md:flex">
      <aside className="sticky top-0 hidden h-[100dvh] w-64 shrink-0 flex-col gap-6 bg-sidebar p-4 md:flex">
        <Link href="/dashboard" className="px-1 pt-1"><Wordmark light /></Link>
        <div className="flex-1 overflow-y-auto"><NavList /></div>
        <p className="px-1 text-[11px] leading-snug text-sidebar-foreground/50">Research workspace. No email is ever sent from here.</p>
        <UserBlock />
      </aside>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-sidebar-border bg-sidebar px-4 py-3 md:hidden">
        <Link href="/dashboard"><Wordmark light /></Link>
        <button type="button" aria-label="Open menu" data-testid="button-menu" onClick={() => setOpen(true)} className="rounded-md p-2 text-sidebar-foreground hover:bg-sidebar-accent"><Menu className="h-5 w-5" /></button>
      </header>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="flex w-72 flex-col gap-6 border-sidebar-border bg-sidebar p-4">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Wordmark light />
          <div className="flex-1"><NavList onNavigate={() => setOpen(false)} /></div>
          <UserBlock />
        </SheetContent>
      </Sheet>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-10"><div className="mx-auto max-w-6xl">{children}</div></main>
    </div>
  );
}
