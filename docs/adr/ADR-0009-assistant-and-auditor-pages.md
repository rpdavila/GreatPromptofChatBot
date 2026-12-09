# ADR-0009: The assistant and the auditor are two pages, and the auditor is hidden, not locked

- **Status:** accepted
- **Date:** 2026-12-09
- **Decided by:** alexap120, in an interview with Claude Code

## Context

`docs/adr/ADR-0002-demo-architecture.md`, decision 1, made the front end one
web app with two tabs: the chat and the auditor. In the demo, a person playing
a member of staff was then one click away from the audit of their own
messages, and the chat looked like a form rather than a company's assistant.
The demo is shown on 2026-12-09.

## Decision

1. **Two pages, chosen by the address.** `/` is the Musterhandel Assistant,
   the page staff are given. `/auditor` is the Data-Flow Auditor. The
   assistant shows nothing of the auditor: no tab, no link, no mention.
2. **One `index.html`, and `src/main.tsx` picks the page from the path.**
   `/auditor` and `/auditor/` both show the auditor. Vite's dev and preview
   servers answer an address that is not a file with `index.html` (their
   `htmlFallbackMiddleware`, with `appType` `spa`, read in
   `node_modules/vite/dist/node/chunks/config.js`), so both spellings reach the
   page. Two HTML files were the first idea, and were turned down: that
   middleware maps `/auditor/` to `auditor/index.html` but `/auditor` to
   `auditor.html`, so one spelling would have fallen back to the assistant
   without a redirect added to the server.
3. **Hidden, not locked.** Anyone who types `/auditor` gets the auditor, and
   `/api/audit` has no access control. Under ADR-0004's tenant sign-in, every
   member of the tenant, staff included, could open it. Locking it needs a
   real identity check and is not part of this decision.
4. **The assistant tells staff it is watched**, in one line under the input:
   the gateway records who sent a message and what kind of data it contains,
   never the text.
5. **The fake model's reply is shown as it is.** The assistant does not hide
   that no model answered.

This supersedes ADR-0002 decision 1's "one web app with two tabs". ADR-0002 is
otherwise unchanged.

## Consequences

- The page's code holds both screens, so the assistant's download contains the
  auditor's code. It never shows it; this decision is about what staff see, and
  item 3 already says the auditor is not locked.
- The production process (ADR-0004), not written yet, must answer `/auditor`
  and `/auditor/` with `index.html` as Vite does, or the auditor is unreachable
  there. `tests/ui/pages.browser.test.ts` checks both spellings on the dev
  server and on the production build served by `vite preview`.
- Who may open the auditor and call `/api/audit` stays open.
