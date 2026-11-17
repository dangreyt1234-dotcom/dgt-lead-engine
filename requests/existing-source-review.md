# Existing source inspection

Inspected the supplied DGT_EXISTING_SOURCE_FOR_REPLIT ZIP in place. No archive code was executed, no network research or email sending was triggered, and neither application was modified.

## Findings

The archive contains 24 Python source modules and a handoff note. All 24 parse as Python syntax; this is not runtime or integration verification.

| Capability | Existing source evidence | Replit prototype difference |
| --- | --- | --- |
| Public business discovery | `dgt_customer_research.py`: OpenStreetMap/Overpass queries, curated UK/US markets, general-inbox filtering, query budgets and research runs. Additional discovery/triage modules are included. | Current prototype accepts manual/CSV leads; it does not perform live discovery. |
| Company-targeted local composition | `dgt_dashboard.py`, `local_bespoke_draft`: company name and saved service keywords choose the email angle without an API call. Dashboard and batch paths call it. | Current campaign body is entered by the user. |
| Optional AI composition | `dgt_outreach.py`, `ai_draft`: OpenRouter call. | Not necessary to retain the existing local drafting path; do not introduce a paid dependency. |
| Actual mail sending | `dgt_outreach.py`, `send_one` / `send_approved_cmd`: Gmail SMTP, sender identity/footer, suppression recheck, exact approved-message hash, atomic sending claim, and unknown outcomes not automatically retried. Dashboard calls the sender. | Prototype outbound gate always refuses sending. |
| Replies/opt-outs | `sync_optouts`: Gmail IMAP checks, suppression and reply status updates before approved sending. | Prototype suppression is manual; no mailbox connection. |
| Corporate verification and unattended dispatch | `dgt_auto_corporate_uk_us.py`: verification, approval checks, lock and explicit send mode. | No corresponding live dispatch workflow. |

## Missing source

The handoff explicitly lists these modules as excluded for possible embedded credentials:

- `dgt_customer_intelligence.py`
- `dgt_lead_engine.py`

Included modules reference both. Obtain manually sanitized copies, preserving code and replacing secret values with placeholders. Do not request or upload real passwords, API keys, environment files or customer records.

## Reuse constraints

- Existing source is real implementation, not merely a product description. Reuse it rather than assuming these capabilities need to be invented.
- The local drafting content is tailored to DGT Destination's own offering. Multi-customer use must substitute each authenticated business's identity, offering and sender details.
- Legacy local SQLite/files, mailbox credentials and process locks must not simply become shared state across SaaS tenants.
- The source itself warns that its configured regional Overpass services are for limited manual queries, not a multi-tenant commercial SaaS. Preserve rate limits and attribution; verify usage terms before enabling research. Free data does not mean unlimited free hosted query capacity.
- Standard SMTP/IMAP avoids adding a paid email-delivery API, but still uses the customer's mailbox provider and its limits. Do not promise unlimited free delivery or guaranteed inbox placement.
- No source modules were imported into the running prototype. No credential or customer-data transfer occurred. No Apollo connection was made.

Next dependency: obtain the two missing sanitized core modules before deciding how to connect the original workflow to the customer app.
