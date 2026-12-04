# Data-Flow Auditor: project brief

### Focus

Internal AI communication.
Staff one side, the model on the other. Our tool sits in between.

### Data collection: two resources

1. The gateway log: what staff sends, where it goes and what it contains.
2. Azure settings, read only: how the model is set up.

Issue: staff using their own ChatGPT account in a browser. We can't see that, so we mention it in the report.

### The gateway log

Sees the message while it passes through, so it can check in the moment and writes down only the result.

Example (one line of `events.jsonl`, defined in `docs/formats.md`):

```
{"schema_version": 1, "request_id": "d4417e08", "time": "2026-11-22T15:03:46Z", "user": "staff-03", "destination": "shop-ai.openai.azure.com", "categories": ["iban"], "counts": {"iban": 1}}
```

The text itself is never saved. There is no field for it.
Note: the gateway handles the text in memory, so the company should run it in its own Azure tenant.

### The report

- An overview at the top, details only for findings, and a short report if nothing is wrong.
- A clean report would also list any check that couldn't run.
- The report is adjusted to company rules.

For each finding, the report notes which rule it comes from, using the name in the policy file. Example:

```
Finding 2: Data type never_send
Rule (from policy.yaml): never_send: [iban]
Seen: 3 requests from staff-03 and staff-07 contained an IBAN
Recommended: mask IBANs before they reach the AI, or tell staff not to paste them
```

### Flexibility: three levels

1. Easy, values: which destinations are approved, which deployment types are allowed, how many days of retention. Just numbers and lists in the file.
2. Easy, data types: each company lists what it must never send, and the detector looks for it. Built-in ones (IBAN, card number, email) work by name, and a company can add its own with a pattern or keyword list, for example an internal customer number format or the words "salary" and "dismissal".
3. New kind of rules: something like "no requests outside working hours" is a new check.

Start with levels 1 and 2. Level 3 is only attempted at the end of the project, if time allows.

To prove flexibility, we run the demo with two different policy files, a strict one and a relaxed one, showing how the report differs, without any code changes.

### Ranking

The company sets a priority per rule in the policy, for example `priority: high` on `never_send`.

### Timing

On demand.

- At the gateway, per request: it checks the message for data types, writes one event, and discards the text. This is quick, and it happens live.
- In the auditor, on demand: it reads all the events from a period, compares them with the policy and the Azure settings, and writes one report.

### Where the logs are stored

- Real setup: the gateway writes to a storage account (Azure Blob Storage) in the company's own subscription. The auditor gets read-only access to it, and only the report goes to the owner.
- Demo: a local file on the gateway machine is enough, with the mock company's Azure storage as the nicer version.

---

### Added for Claude Code: scope and rules

Source of truth for the formats: `docs/formats.md` and the files in `samples/`. If this brief and those files disagree, the files win.

Out of scope:

- Blocking, redaction or changing any request. The gateway forwards unchanged.
- Machine learning detection. Detection is rule based only.
- Reading the company's chat database. The auditor reads only the event log and the Azure settings.
- Handling customer privacy requests (access or deletion).
- Deciding whether something is legal. Findings say "Technical deviation confirmed. Legal assessment required." and never "compliant", "illegal" or "not approved".

Rules for everyone:

- Fake data only. No real customer, staff or patient data anywhere.
- No secrets in the repo or its history. Keys go in environment variables or Key Vault. Commit `.env.example` with names only.
- The auditor only reads. It never changes Azure settings or the event log.
- A check that cannot run is listed in the report as "could not run". It is never silently skipped.
