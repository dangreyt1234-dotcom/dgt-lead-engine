# Plan: reuse the original drafting and sending logic in the website (awaiting owner approval)

Reuses ideas from the owner's original system (read only, never modified): `local_bespoke_draft` (dgt_dashboard.py), `send_one`, `send_approved_cmd` and `sync_optouts` (dgt_outreach.py).

## What carries over
1. Drafting: choose an angle from the company's saved service keywords, build subject + body locally (no paid AI), note which angle was used. Untrusted web text is never copied into the email. Change: wording comes from each customer's own offer and sender details, not DGT's toolkits.
2. Approval: a draft is approved as an exact message (hash of subject + body). Any edit after approval cancels the approval.
3. Send safety: skip suppressed or previously contacted addresses at the moment of sending; claim a message atomically so two workers cannot send it twice; a failed or unclear attempt is marked "unknown" and is never retried automatically.
4. Limits: a daily cap and a delay between sends, per customer.
5. Opt-outs and replies: before each sending run, read the customer's inbox (IMAP) for unsubscribe replies and add them to suppression; fail closed (send nothing) if the inbox cannot be checked.
6. Every message carries sender name, postal address, privacy link and an unsubscribe route.

## What changes for a multi-customer website
- Each customer connects their own mailbox (SMTP + IMAP); passwords stored encrypted, never returned or logged.
- Customer data stays separate (no shared SQLite/files/locks).
- The sender is verified by a test email before any campaign can be approved.
- Sending runs from a background worker inside the server, not a command line.
- New: read the customer's own website to build their offer profile, and find public general inboxes on each prospect's own site (with source URL).

## Order of work (matches tasks #9, #10, #11)
A. Drafting from reviewed companies (#9)
B. Mailbox connection, sender verification, approval-by-hash (#10)
C. Website analysis, contact discovery, background sending, opt-out sync, daily caps (#11)

## Not included
Paid email/AI services, own mail server, guessing addresses, open/click tracking, guaranteed inbox placement.

## Progress 2026-11-18: step B built in Replit (not yet pushed)
Mailbox connection (Gmail chosen by owner), test-code sender verification, approval by hash. Nothing sends to leads. Needs: MAIL_ENCRYPTION_KEY in the owner's .env, migration 005_mailbox.sql, rebuilds. Step C next (website analysis, contact discovery, background sending, opt-out sync, caps).

## Progress 2026-11-18: C1 built (not yet pushed)
"Find contact email" on a lead with a website and no inbox: reads up to 4 public pages of the company's own site (robots.txt respected, same-site redirects only, public addresses only), lists general inboxes on that domain with the page seen on; owner clicks "Use this address". No database change. Owner said the PECR sole-trader rule is "guidelines not law": treat as a visible warning the owner decides on (C2), keep unsubscribe, postal address and suppression always.
Next: C2 (real sending, daily cap 20 default, needs public URL for unsubscribe), C3 (opt-outs).

## Progress 2026-11-18: Autopilot 1 built (not yet pushed)
Owner wants it hands-off. Dashboard "Autopilot" button (needs a legal-responsibility tick): confirms targeting, searches loaded data, reads each company's own site for a public inbox (max 10 ready per run), qualifies, writes one tailored draft per company. Sends nothing; owner reviews on Campaigns. Companies not obviously "Ltd/Limited/LLP/PLC" are flagged "company type unconfirmed". No DB change. Autopilot 2 = Approve all + background sending (needs migration + public URL for unsubscribe).
