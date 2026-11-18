import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import { DomainError } from "./model";
import { isGeneralBusinessInbox } from "./leads";
import { isPublicIp } from "./mailbox";

const USER_AGENT = "DGTLeadEngine/1.0 (public contact page reader)";
const MAX_BYTES = 500_000;
const TIMEOUT_MS = 8000;
const MAX_PAGES = 4;
const MAX_REDIRECTS = 3;

export type FetchResult = { status: number; location?: string; contentType: string; body: string };
export type PageFetcher = (url: URL) => Promise<FetchResult>;

/** Resolves the name itself and refuses non-public addresses at connect time, so a site cannot point us at the owner's own network. */
const safeLookup = ((hostname: string, options: unknown, cb: (...a: unknown[]) => void) => {
  const done = typeof options === "function" ? (options as typeof cb) : cb;
  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return done(err);
    const ok = addresses.filter(a => isPublicIp(a.address));
    if (!ok.length) return done(new Error("blocked non-public address"));
    const wantsAll = typeof options === "object" && options !== null && (options as { all?: boolean }).all;
    return wantsAll ? done(null, ok) : done(null, ok[0]!.address, ok[0]!.family);
  });
}) as unknown as net.LookupFunction;

export const defaultFetcher: PageFetcher = url => new Promise((resolve, reject) => {
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return reject(new Error("bad url"));
  if (net.isIP(url.hostname)) return reject(new Error("IP address sites are not read"));
  const lib = url.protocol === "https:" ? https : http;
  const req = lib.request(url, { method: "GET", lookup: safeLookup, timeout: TIMEOUT_MS, headers: { "user-agent": USER_AGENT, accept: "text/html,text/plain;q=0.8", "accept-encoding": "identity" } }, res => {
    const contentType = String(res.headers["content-type"] ?? "");
    const status = res.statusCode ?? 0;
    const location = typeof res.headers.location === "string" ? res.headers.location : undefined;
    if (status >= 300 && status < 400) { res.resume(); return resolve({ status, location, contentType, body: "" }); }
    if (!/text\/(html|plain)|application\/xhtml/i.test(contentType)) { res.resume(); return resolve({ status, contentType, body: "" }); }
    const chunks: Buffer[] = []; let size = 0;
    res.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BYTES) { req.destroy(); resolve({ status, contentType, body: Buffer.concat(chunks).toString("utf8") }); } else chunks.push(c); });
    res.on("end", () => resolve({ status, contentType, body: Buffer.concat(chunks).toString("utf8") }));
    res.on("error", reject);
  });
  req.on("timeout", () => req.destroy(new Error("timeout")));
  req.on("error", reject);
  req.end();
});

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");

/** Follows redirects only within the same site. */
async function get(fetcher: PageFetcher, start: URL): Promise<{ url: URL; result: FetchResult } | null> {
  let url = start;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    let result: FetchResult;
    try { result = await fetcher(url); } catch { return null; }
    if (result.status >= 300 && result.status < 400 && result.location) {
      let next: URL; try { next = new URL(result.location, url); } catch { return null; }
      if (bareHost(next.hostname) !== bareHost(start.hostname)) return null;
      url = next; continue;
    }
    return result.status === 200 ? { url, result } : null;
  }
  return null;
}

/** Minimal robots.txt reading: Disallow rules for "*" and for our own name. */
export function robotsAllows(robots: string, path: string): boolean {
  let applies = false; const disallow: string[] = []; const allow: string[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim(); const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(); const value = line.slice(i + 1).trim();
    if (key === "user-agent") applies = value === "*" || /dgtleadengine/i.test(value);
    else if (applies && key === "disallow" && value) disallow.push(value);
    else if (applies && key === "allow" && value) allow.push(value);
  }
  const longest = (rules: string[]) => rules.filter(r => path.startsWith(r.replace(/\*$/, ""))).reduce((m, r) => Math.max(m, r.length), -1);
  return longest(allow) >= longest(disallow);
}

const emailPattern = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
export function extractEmails(html: string): string[] {
  const text = html.replace(/&#64;|&commat;|\[at\]|\(at\)/gi, "@").replace(/%40/g, "@");
  const found = new Set<string>();
  for (const m of text.matchAll(emailPattern)) {
    const e = m[0].toLowerCase().replace(/[.]+$/, "");
    if (!/\.(png|jpe?g|gif|svg|webp|css|js)$/.test(e)) found.add(e);
  }
  return [...found];
}
const contactLink = /(contact|about|enquir|inquir|get-in-touch|getintouch|find-us|reach|hello)/i;
export function contactLinks(html: string, base: URL): URL[] {
  const out: URL[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    try {
      const u = new URL(m[1]!, base);
      if (!["http:", "https:"].includes(u.protocol) || bareHost(u.hostname) !== bareHost(base.hostname)) continue;
      if (contactLink.test(u.pathname) || contactLink.test(m[2]!.replace(/<[^>]+>/g, " "))) { u.hash = ""; if (!out.some(o => o.href === u.href)) out.push(u); }
    } catch { /* ignore bad links */ }
  }
  return out;
}

export type ContactCandidate = { email: string; pageUrl: string };
export type ContactSearch = { candidates: ContactCandidate[]; pagesRead: number; ignoredPersonal: number; note: string };

/** Reads at most four public pages of the company's own site. Never guesses an address. */
export async function findContactEmails(website: string, fetcher: PageFetcher = defaultFetcher): Promise<ContactSearch> {
  let site: URL;
  try { site = new URL(website); } catch { throw new DomainError("This lead has no valid website to read. Add one first."); }
  if (!["http:", "https:"].includes(site.protocol)) throw new DomainError("This lead has no valid website to read. Add one first.");
  const home = new URL("/", site);
  const robotsFetch = await get(fetcher, new URL("/robots.txt", home));
  const robots = robotsFetch?.result.body ?? "";
  const allowed = (u: URL) => robotsAllows(robots, u.pathname || "/");
  if (!allowed(home)) return { candidates: [], pagesRead: 0, ignoredPersonal: 0, note: "The site's robots.txt asks automated tools not to read it, so nothing was read." };

  const queue: URL[] = [home]; const seen = new Set<string>(); const candidates: ContactCandidate[] = []; let pagesRead = 0; let ignoredPersonal = 0;
  const domainOk = (email: string) => { const d = email.split("@")[1]!; const h = bareHost(site.hostname); return d === h || d.endsWith(`.${h}`) || h.endsWith(`.${d}`); };
  while (queue.length && pagesRead < MAX_PAGES) {
    const url = queue.shift()!;
    if (seen.has(url.href) || !allowed(url)) continue;
    seen.add(url.href);
    const page = await get(fetcher, url);
    if (!page) continue;
    pagesRead++;
    for (const email of extractEmails(page.result.body)) {
      if (!domainOk(email)) continue;
      if (!isGeneralBusinessInbox(email)) { ignoredPersonal++; continue; }
      if (!candidates.some(c => c.email === email)) candidates.push({ email, pageUrl: page.url.href });
    }
    if (url.href === home.href || pagesRead === 1) for (const l of contactLinks(page.result.body, page.url).slice(0, 6)) queue.push(l);
  }
  const note = candidates.length ? `Found ${candidates.length} public general inbox${candidates.length === 1 ? "" : "es"} on the company's own site.`
    : pagesRead ? "No public general inbox (such as info@ or hello@) was published on the pages read." : "The site could not be read (it may be offline or blocking visitors).";
  return { candidates: candidates.slice(0, 5), pagesRead, ignoredPersonal, note };
}

/** Saves a chosen address, but only if it is a general inbox on the lead's own domain. */
export function acceptContactEmail(site: string, email: string): string {
  const e = email.trim().toLowerCase();
  let host: string; try { host = bareHost(new URL(site).hostname); } catch { throw new DomainError("This lead has no valid website."); }
  const d = e.split("@")[1] ?? "";
  if (!isGeneralBusinessInbox(e) || !(d === host || d.endsWith(`.${host}`) || host.endsWith(`.${d}`))) throw new DomainError("Only a general inbox (such as info@) on the company's own website domain can be saved.");
  return e;
}
