# Shared formats

Status: proposal. Agree on it in one pull request before building the gateway and the auditor. Version 1.

Two files connect the parts of the project:

- The **event log** is written by the gateway and read by the auditor.
- The **policy file** is written by the company and read by the gateway (for what to detect) and by the auditor (for the rules).

Example files are in `samples/`:

| File | Purpose |
|---|---|
| `events.example.jsonl` | Valid events. The auditor developer builds against this. |
| `events.invalid.example.jsonl` | One valid line, one broken line, one unsupported version. Tests the "could not read" case. |
| `policy.strict.yaml` | Strict rules for the demo company. |
| `policy.relaxed.yaml` | Relaxed rules, to show the report changes without code changes. |

## 1. Event log

Format: JSON Lines. One JSON object per line, in a file such as `events.jsonl`, or one blob per day in the storage account.

```json
{"schema_version": 1, "request_id": "d4417e08", "time": "2026-11-22T15:03:46Z", "user": "staff-03", "destination": "shop-ai.openai.azure.com", "categories": ["iban"], "counts": {"iban": 1}}
```

| Field | Type | Meaning |
|---|---|---|
| `schema_version` | integer | Format version. Currently 1. |
| `request_id` | string | Random ID of the request, for tracing. Not derived from the message. |
| `time` | string | ISO 8601 in UTC, with a trailing Z. |
| `user` | string | A staff ID such as `staff-03`. Never a customer name or email. |
| `destination` | string | Host the request was forwarded to. |
| `categories` | list of strings | Data types the detectors found. Empty list if none. |
| `counts` | object | Number of matches per category. Keys match `categories`. |

Rules:

1. **There is no message text field.** The text is checked in memory and then discarded. Do not add a field for it, not even a masked or shortened copy.
2. Category names come from a shared list: `iban`, `card_number`, `email`, plus the names under `custom_detectors` in the policy (the sample uses `customer_no` and `hr_term`).
3. One event per request that passed through the gateway, including requests with no findings.
4. Fixed retention on our own log, for example 90 days. A tool that audits "kept forever" must not keep its own log forever.

What the auditor does with a bad line: it does not stop. It counts lines it could not read (broken JSON, missing field, unsupported `schema_version`) and lists the number in the report, under the checks that could not run completely.

## 2. Policy file

Format: YAML, one file per company, `policy.yaml`.

| Field | Meaning | Used by |
|---|---|---|
| `schema_version` | Format version. Currently 1. | both |
| `company` | Name, for the report header. | auditor |
| `approved_destinations` | Hosts that AI traffic may go to. | auditor |
| `allowed_deployment_types` | Allowed model deployment types: `global`, `data_zone_eu`, `regional`. | auditor |
| `never_send` | Categories that must not appear in a request. | auditor |
| `max_log_retention_days` | Longest allowed log retention. | auditor |
| `custom_detectors` | Extra detectors: a `pattern` (regular expression) or `keywords` (list). | gateway |
| `priority` | `high`, `medium` or `low` per rule. The report sorts findings by it. | auditor |

Notes:

- Built-in detectors (`iban`, `card_number`, `email`) need no entry. IBANs are checked with the mod-97 checksum and card numbers with the Luhn check.
- A category can be detected and recorded without being in `never_send`. It then appears in events but is not reported as a deviation.
- The deployment type names above are our own labels. Azure has more deployment
  types than these three (provisioned, batch and others); the three we label map
  to what Azure returns on `Microsoft.CognitiveServices/accounts/deployments`
  like this, verified on 2026-12-07 against Microsoft's [deployment types
  article](https://learn.microsoft.com/azure/ai-foundry/openai/how-to/deployment-types)
  and recorded in `docs/adr/ADR-0004-azure-demo-decisions.md`. `sku.name` comes
  from the deployment; the location in row 2 is the account's.

  | Our label | Azure |
  | --- | --- |
  | `global` | `sku.name` is `GlobalStandard` |
  | `data_zone_eu` | `sku.name` is `DataZoneStandard` **and** the account's location is an EU member nation |
  | `regional` | `sku.name` is `Standard` |

  `data_zone_eu` is two fields, not one, and the second is our rule rather than
  Microsoft's. Microsoft's EU Data Zone follows the Azure EU Data Boundary,
  which can include EFTA countries such as Norway and Switzerland, and Microsoft
  can add regions to a data zone without notice. Our label is read more
  strictly, as the line above says these labels are ours: `data_zone_eu` is true
  only for an EU member nation. No field here expresses that choice: the strict
  reading is in the code that reads the Azure settings, and widening it is a
  change there and a change to this file, under section 3.
- Every finding in the report names its rule using the exact field and value from this file, so the company recognises its own wording.

## 3. Changing the formats

1. A change needs its own pull request.
2. Increase `schema_version` for any change that could break a reader.
3. Tell the team in the chat when it merges.
4. Update the sample files in the same pull request.

## 4. Fake data only

All names, hosts, IDs and numbers in the samples and the demo are invented. The IBAN in the demo messages is the standard documentation example, and the card number is a public test number.
