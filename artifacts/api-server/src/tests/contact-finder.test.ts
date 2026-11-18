import test from "node:test";
import assert from "node:assert/strict";
import { acceptContactEmail, contactLinks, extractEmails, findContactEmails, robotsAllows, type PageFetcher } from "../domain/contact-finder";
import { emptyDocument } from "../domain/model";
import { addLead, cleanLead, setLeadEmail } from "../domain/leads";

const site = (pages: Record<string, { body?: string; status?: number; location?: string }>, log: string[] = []): PageFetcher => async url => {
  log.push(url.href);
  const p = pages[url.pathname];
  if (!p) return { status: 404, contentType: "text/html", body: "" };
  return { status: p.status ?? 200, location: p.location, contentType: "text/html", body: p.body ?? "" };
};

test("finds general inboxes on the contact page, ignores personal and other-domain addresses", async () => {
  const log: string[] = [];
  const r = await findContactEmails("https://www.harbour.example/", site({
    "/": { body: '<a href="/contact-us">Contact</a><a href="https://other.example/contact">Other</a>' },
    "/contact-us": { body: 'Write to <a href="mailto:Info@harbour.example">us</a>, or jane.smith@harbour.example, or partner@elsewhere.example, logo@2x.png' },
  }, log));
  assert.deepEqual(r.candidates, [{ email: "info@harbour.example", pageUrl: "https://www.harbour.example/contact-us" }]);
  assert.equal(r.ignoredPersonal, 1);
  assert.equal(log.some(u => u.includes("other.example")), false);
});

test("respects robots.txt and reports it", async () => {
  const r = await findContactEmails("https://shut.example", site({ "/robots.txt": { body: "User-agent: *\nDisallow: /" }, "/": { body: "info@shut.example" } }));
  assert.equal(r.candidates.length, 0); assert.equal(r.pagesRead, 0); assert.match(r.note, /robots/);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /private\nAllow: /private/open", "/private/open/x"), true);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /private", "/private/x"), false);
  assert.equal(robotsAllows("User-agent: other\nDisallow: /", "/x"), true);
});

test("redirects to another site are not followed, and at most four pages are read", async () => {
  const log: string[] = [];
  const r = await findContactEmails("https://a.example", site({ "/": { status: 301, location: "https://evil.example/" } }, log));
  assert.equal(r.pagesRead, 0); assert.equal(log.some(u => u.includes("evil.example")), false);
  const many = Object.fromEntries(["/contact", "/about", "/contact-2", "/about-2", "/contact-3", "/about-3"].map(p => [p, { body: "x" }]));
  const log2: string[] = [];
  await findContactEmails("https://b.example", site({ "/": { body: Object.keys(many).map(p => `<a href="${p}">contact</a>`).join("") }, ...many }, log2));
  assert.ok(log2.filter(u => !u.endsWith("robots.txt")).length <= 4);
});

test("unreadable websites give a clear message and bad input is rejected", async () => {
  const r = await findContactEmails("https://down.example", async () => { throw new Error("boom"); });
  assert.match(r.note, /could not be read/);
  await assert.rejects(() => findContactEmails("not a url"), /valid website/);
  assert.deepEqual(extractEmails("a&#64;b.example x[at]y.example"), ["a@b.example", "x@y.example"]);
  assert.equal(contactLinks('<a href="mailto:x@y.z">contact</a><a href="/contact">hi</a>', new URL("https://s.example")).length, 1);
});

test("only a general inbox on the lead's own domain can be saved, with evidence recorded", () => {
  assert.equal(acceptContactEmail("https://www.harbour.example", "INFO@harbour.example"), "info@harbour.example");
  assert.throws(() => acceptContactEmail("https://harbour.example", "info@other.example"), /own website/);
  assert.throws(() => acceptContactEmail("https://harbour.example", "jane@harbour.example"), /general inbox/);
  const doc = emptyDocument();
  const lead = addLead(doc, cleanLead({ company: "Harbour Hotel", email: "", website: "https://harbour.example", location: "Brighton", industry: "Hospitality", sourceUrl: "https://harbour.example", serviceFit: "", evidence: "", legalBasis: "not_assessed" }), "t");
  const before = lead.score;
  const saved = setLeadEmail(doc, lead.id, "info@harbour.example", "https://harbour.example/contact");
  assert.equal(saved.email, "info@harbour.example");
  assert.match(saved.evidence, /published at https:\/\/harbour.example\/contact/);
  assert.ok(saved.score > before);
});
