import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight, Ban, CheckCircle2, Eye, FileSearch, FileText, Fingerprint, Scale } from "lucide-react";
import { Wordmark } from "@/components/app/logo";
import { ScoreDial, StatusBadge } from "@/components/app/bits";

const DEMO = [
  { id: "d1", company: "Harrowgate Kitchen Fitters (fictional)", email: "hello@harrowgate-kitchens.example", location: "York, UK", industry: "Kitchen installation", status: "qualified", score: 82,
    evidence: "Careers page lists two open installer roles; quotes still handled by phone only.", source: "https://harrowgate-kitchens.example/careers",
    reasons: ["Industry matches confirmed target 'home improvement trades'", "Growth signal: active hiring", "Region match: Yorkshire"] },
  { id: "d2", company: "Pellucid Dental Studio (fictional)", email: "", location: "Austin, TX, US", industry: "Dental practice", status: "review", score: 64,
    evidence: "New second location announced; booking still via contact form.", source: "https://pellucid-dental.example/news",
    reasons: ["Region match: Texas", "No inbox recorded — research only", "Legal basis not yet assessed"] },
  { id: "d3", company: "Brindle & Oak Accountants (fictional)", email: "info@brindleoak.example", location: "Leeds, UK", industry: "Accountancy", status: "suppressed", score: 41,
    evidence: "Asked not to be contacted (recorded in suppression list).", source: "https://brindleoak.example",
    reasons: ["On suppression list — excluded from every draft"] },
];

function DemoPreview() {
  const [sel, setSel] = useState(DEMO[0]);
  return (
    <div className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-[0_30px_60px_-30px_hsl(176_54%_18%/0.45)]">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-accent px-4 py-2 text-accent-foreground">
        <span className="font-mono text-[10px] font-medium uppercase tracking-[0.18em]">Demonstration · fictional sample companies · read-only</span>
        <Eye className="h-4 w-4" />
      </div>
      <div className="grid md:grid-cols-[1fr_1.1fr]">
        <ul className="divide-y divide-border border-b border-border md:border-b-0 md:border-r">
          {DEMO.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => setSel(d)} data-testid={`button-demo-${d.id}`}
                className={`w-full px-4 py-3 text-left transition-colors ${sel.id === d.id ? "bg-muted" : "hover:bg-muted/50"}`}>
                 <div className="flex items-center justify-between gap-2"><p className="min-w-0 truncate text-sm font-semibold">{d.company}</p><span className="origin-right scale-90 shrink-0"><StatusBadge status={d.status} /></span></div>
                 <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground"><span className="min-w-0 truncate">{d.location}</span><span className="shrink-0"><ScoreDial score={d.score} /></span></div>
              </button>
            </li>
          ))}
        </ul>
        <div key={sel.id} className="rise space-y-3 p-5 text-sm">
          <p className="font-display text-lg font-bold">{sel.company}</p>
          <p className="font-mono text-xs text-muted-foreground">{sel.email || "No inbox recorded"}</p>
          <div><p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Evidence</p><p>{sel.evidence}</p></div>
          <div><p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Why this score</p>
            <ul className="mt-1 space-y-1">{sel.reasons.map((r) => <li key={r} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{r}</li>)}</ul></div>
          <p className="truncate rounded-md bg-muted px-2 py-1 font-mono text-[11px]">source: {sel.source}</p>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  { icon: Fingerprint, t: "Describe your business", d: "Analyse your saved description, services and ideal-client profile—even when you have no website. Review suggested industries, keywords and UK/US regions before confirming them." },
  { icon: FileSearch, t: "Search several free sources", d: "Search owner-loaded OpenStreetMap, Companies House and USASpending snapshots together. Census figures are shown separately as market context, never as leads." },
  { icon: Scale, t: "Review sources and fit", d: "See evidence, source links, snapshot dates and plain-English match reasons. Add selected companies to your private review queue or bring your own CSV." },
  { icon: FileText, t: "Draft, check, then send from your own mailbox", d: "Save and preview outreach drafts, check suppression and export your records. Tailored drafts and sending from your own company email are being added, and nothing will go out until you approve it. Sending is not switched on yet." },
];

export default function Home() {
  return (
    <div className="grain min-h-[100dvh] bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Wordmark />
        <nav className="flex items-center gap-2">
          <Link href="/sign-in" className="rounded-md px-3 py-2 text-sm font-medium hover:bg-muted" data-testid="link-signin">Sign in</Link>
          <Link href="/sign-up" className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90" data-testid="link-signup">Create workspace</Link>
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-8 md:grid-cols-[1.1fr_1fr] md:pt-16">
        <div className="rise">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">DGT Destination · portable business lead research</p>
          <h1 className="font-display mt-4 text-5xl font-extrabold leading-[0.95] md:text-7xl">Find the right companies. <span className="relative inline-block">Keep every source visible.<span className="absolute inset-x-0 bottom-1 -z-10 h-4 bg-accent/70 md:h-6" /></span></h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-foreground/80">Analyse your business, search owner-loaded free public datasets, and review company evidence in a private workspace. Evidence-led prospecting for small businesses: fewer leads, each with proof and a compliant first email, no per-seat fees.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/sign-up" className="group inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground" data-testid="link-hero-signup">Start an empty workspace <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link>
            <a href="#demo" className="inline-flex items-center rounded-lg border border-input px-5 py-3 font-medium hover:bg-muted" data-testid="link-demo">See the demo</a>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">No paid lead provider. Sources stay visible. Sending from your own mailbox is coming and will always need your approval.</p>
        </div>
        <div className="rise relative self-center" style={{ animationDelay: ".15s" }}>
          <div className="absolute -inset-4 -z-10 rotate-2 rounded-3xl bg-primary" />
          <div className="rounded-2xl border border-card-border bg-card p-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Lead record anatomy</p>
            {[["Company", "What you found"], ["Source URL", "Where you found it"], ["Evidence", "What you observed"], ["Service fit", "Why it matters to you"], ["Legal basis", "Your assessment, recorded"], ["Score reasons", "Plain-English, never a black box"], ["History", "Every change, timestamped"]].map(([k, v], i) => (
              <div key={k} className="flex items-baseline justify-between gap-4 border-b border-dashed border-border py-2.5 last:border-0">
                <span className="font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                <span className="flex-1 text-sm font-semibold">{k}</span>
                <span className="text-right text-sm text-muted-foreground">{v}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-12">
        <div className="rounded-xl border border-accent/70 bg-accent/15 p-5 sm:p-6">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em]">Important · two separate systems</p>
          <h2 className="font-display mt-2 text-xl font-bold">Your original local system is not connected to this web prototype.</h2>
          <p className="mt-2 max-w-4xl text-sm leading-relaxed text-foreground/80">This web workspace supports business profiles, search across public source snapshots loaded by the owner, manual and CSV leads, evidence review, qualification, campaign previews and exports. New workspaces start empty; no customer records or Gmail credentials were copied from your local system. Website analysis, tailored drafts and sending from your own mailbox are being added; they are not switched on yet. Your Ubuntu/Termux installation has not been changed.</p>
        </div>
      </section>

      <section className="bg-sidebar py-16 text-sidebar-foreground">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="font-display max-w-xl text-3xl font-extrabold md:text-4xl">Four steps. All of them yours to check.</h2>
          <ol className="mt-10 grid gap-px overflow-hidden rounded-2xl bg-sidebar-border md:grid-cols-2">
            {STEPS.map((s, i) => (
              <li key={s.t} className="bg-sidebar p-6">
                <div className="flex items-center gap-3"><span className="font-mono text-sm text-sidebar-primary">0{i + 1}</span><s.icon className="h-5 w-5 text-sidebar-primary" /></div>
                <h3 className="font-display mt-3 text-xl font-bold">{s.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-sidebar-foreground/75">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="demo" className="mx-auto max-w-6xl scroll-mt-6 px-5 py-16">
        <div className="mb-6 max-w-2xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Optional preview</p>
          <h2 className="font-display mt-2 text-3xl font-extrabold md:text-4xl">What a review queue looks like</h2>
          <p className="mt-2 text-muted-foreground">These three companies are made up for demonstration. Addresses use the reserved <code className="font-mono">.example</code> domain and reach no one. Your own workspace starts empty.</p>
        </div>
        <DemoPreview />
      </section>

      <section className="mx-auto grid max-w-6xl gap-8 px-5 pb-16 md:grid-cols-3">
        <div className="md:col-span-1">
          <h2 className="font-display text-3xl font-extrabold">What we refuse to do</h2>
          <p className="mt-2 text-sm text-muted-foreground">The product is defined as much by its limits.</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 md:col-span-2">
          {["Sell or invent named personal contacts", "Send anything you have not approved", "Hide how a score was calculated", "Import a file you have not previewed", "Re-add an address you suppressed", "Claim to certify your compliance"].map((t) => (
            <li key={t} className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm"><Ban className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{t}</li>
          ))}
        </ul>
      </section>

      <section className="border-y border-border bg-card/60 py-16">
        <div className="mx-auto max-w-6xl px-5">
          <div className="flex flex-col justify-between gap-2 md:flex-row md:items-end">
            <h2 className="font-display text-3xl font-extrabold">Planned plans</h2>
            <p className="rounded-full border border-accent bg-accent/20 px-3 py-1 font-mono text-[11px] uppercase tracking-wider">Illustrative only · not billable · billing is not enabled</p>
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-[1fr_1.2fr_1fr]">
            {[["Solo", "£19 / mo planned", ["1 workspace", "Up to 500 leads", "1,000 emails / month", "CSV import & export"]], ["Team", "£49 / mo planned", ["Owner, editor, viewer roles", "Up to 5,000 leads", "5,000 emails / month", "Campaign drafts & audit trail"]], ["Agency", "Talk to us", ["Several client workspaces", "15,000 emails / month", "Retention controls", "Owner data portability"]]].map(([n, p, f], i) => (
              <div key={n as string} className={`rounded-2xl border p-6 ${i === 1 ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}>
                <p className="font-display text-xl font-bold">{n as string}</p>
                <p className="mt-1 font-mono text-sm opacity-80">{p as string}</p>
                <ul className="mt-4 space-y-2 text-sm">{(f as string[]).map((x) => <li key={x} className="flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0" />{x}</li>)}</ul>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Plan prices are illustrative and billing is disabled. A hosted production service can still have hosting and data-storage costs.</p>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 py-16">
        <h2 className="font-display text-3xl font-extrabold">Plain answers</h2>
        <div className="mt-6 divide-y divide-border">
          {[["Where do leads come from?", "This website searches only public data snapshots the owner has imported: OpenStreetMap regional extracts, Companies House and USASpending award records. A new workspace starts empty. Census figures are aggregate context, not leads. Manual entry and CSV import are also available."],
            ["Can it send tailored emails?", "Today the website saves and previews campaign drafts. Writing company-specific drafts from your own website and sending from your own company mailbox are being added. When they arrive, you will approve a campaign before anything is sent, every message will carry an unsubscribe link, and opted-out addresses are checked again just before sending. Sending is not switched on yet."],
            ["Are the lead sources free?", "The listed source downloads are free to obtain, but storage, hosting and data processing can cost money. Each dataset has its own coverage and reuse terms; OpenStreetMap requires attribution and ODbL review. No paid lead provider or shared Overpass endpoint is used."],
            ["Is this compliance advice?", "No. The legal basis field and campaign warnings are prompts for your own checks under UK GDPR, PECR or CAN-SPAM. They are guidance, not certification."],
            ["Can I get my data out?", "Yes. Export your leads as CSV or JSON at any time. Owners can also delete the whole workspace."],
            ["Can colleagues join?", "Owners create one-time join codes for editor or viewer roles."]].map(([q, a]) => (
            <details key={q} className="group py-4"><summary className="cursor-pointer list-none font-semibold">{q}<span className="float-right font-mono text-muted-foreground transition-transform group-open:rotate-45">+</span></summary><p className="mt-2 text-sm text-muted-foreground">{a}</p></details>
          ))}
        </div>
      </section>

      <footer className="bg-sidebar px-5 py-12 text-sidebar-foreground">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-6 md:flex-row md:items-center">
          <div><Wordmark light /><p className="mt-3 text-xs text-sidebar-foreground/60">A DGT Destination product.</p></div>
          <Link href="/sign-up" className="inline-flex items-center gap-2 self-start rounded-lg bg-sidebar-primary px-5 py-3 font-semibold text-sidebar-primary-foreground" data-testid="link-footer-signup">Create your workspace <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </footer>
    </div>
  );
}
