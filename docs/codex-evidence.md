# Codex Evidence Pack

Use the official workshop stage names. The brief supplied so far identifies eight stages, beginning with Understand and ending with Automate.

| Criterion | Points |
| --- | ---: |
| Lifecycle coverage and depth | 30 |
| Codex capability use and fit | 25 |
| Model and reasoning-effort discipline | 20 |
| Working result and engineering craft | 15 |
| Problem worth solving and originality | 10 |

## Entry template

- Date and lifecycle stage
- Problem or uncertainty
- Codex capability, model, and reasoning effort actually used
- Why the approach fit the task
- Human review or decision
- Commit, artifact, or test result that verifies the outcome

## First evidence to collect

Record how one service counter handles QR visitors, walk-ins, and missed calls today. Record which observations can be checked directly and which assumptions still need a pilot. Carry at least one discovered failure through implementation and automated regression coverage.

## 2026-12-16 · Understand

**Problem and human decision.** The user chose a single working queue across browser sessions as the first milestone. The repository brief calls for staff-assisted entry alongside self-service. No counter observation, pilot interview or human sign-off on this implementation was supplied. The current handling of QR visitors, walk-ins and missed calls remains unknown.

**Codex use.** GPT-6 via Codex read the repository instructions and brief, wrote the server, browser UI and tests, ran shell commands and inspected a mobile-width Chromium screenshot. The exact model variant and reasoning-effort setting were unavailable. A file-backed SQLite database allowed testing real write contention and restart recovery without external services. Playwright isolated visitor and staff storage. The stack choice was an implementation decision by Codex.

### Implementation and verification artifacts

The intermediate workshop stage names were unavailable, so these results are listed as artifacts pending official mapping. All numbers below are synthetic test tickets.

| Check | Observed result |
| --- | --- |
| Persistent order and retries · `npm test` | Passed on Node 24.15.0. Two processes shared one temporary SQLite file. Twelve concurrent requests per operation using the same visitor key, walk-in key or observed queue head produced one visitor, one walk-in and one call. Calling the second ticket early returned 409. After restart, A001 remained called and A002 remained waiting. |
| Access · `test/queue.test.js` | Unauthenticated staff requests returned 401. Unknown and walk-in keys returned 404 on private lookup. Supplying another ticket ID with a valid visitor key still returned only the matching ticket. The public response contained the count and current number. |
| Browser workflow · `npm run test:browser` | Passed with Playwright 1.66.0 in headless Chromium. A 390 × 844 visitor session joined and copied the link, then closed. Staff added A002. A fresh context recovered A001 with zero ahead, saw the call live and retained called status on reload. Calling A002 emptied the list and left the private number A001 unchanged. |

**Failure and regression.** Aborting the dashboard read after a successful walk-in write produced “Failed to fetch Please retry.” Retrying could create another ticket because the write had already succeeded. The browser test failed on that message. In `frontend/src/pages/staff.js` (originally `public/app.js`), a failed follow-up read now preserves the receipt, disables calling until the list refreshes and retries the read automatically. The same fault injection in `test/browser.js` passed and the waiting count returned to two.

**Limits and next observation.** These are local simulations in one browser engine. No physical phones, venue network, missed-call process or public deployment were tested. At a pilot counter, observe how staff merge arrivals and handle missed numbers. Measure standing time, missed turns and staff interventions before drawing conclusions about impact.

## 2026-12-16 · Architecture follow-up

- **Human direction.** The user requested frontend and backend structure, project guidance and technology suggestions. No framework migration was requested or approved. Official intermediate stage names remain unavailable.
- **Approach.** GPT-6 via Codex used repository inspection, code edits, official technology documentation and automated tests. The exact model variant and reasoning effort were unavailable. Separating the browser client, HTTP routes, queue service and SQLite repository preserves the single-command demo while allowing independent changes to each layer.
- **Observed verification.** Both tests in `npm test` passed. A synthetic copy of the original schema upgraded to version 1, retained the called ticket and private waiting ticket, reused the join key and issued the next ID. The two-process race, authentication and restart checks passed. `npm run test:browser` passed with isolated Chromium sessions, including the failed dashboard refresh and private recovery.
- **Limits.** Verification used local synthetic fixtures. The suggested React, TypeScript, Fastify, PostgreSQL and Supabase Auth stack has not been implemented or tested here.

## 2026-12-16 · Project structure and roadmap review

- **Human direction.** The user assigned separate agents to review feature gaps, refactor the frontend and refactor the backend.
- **Approach.** GPT-6 via Codex used parallel code review, implementation and integration testing. Exact variants and reasoning effort were unavailable. Separate file ownership allowed the frontend and backend agents to agree on browser module paths while preserving the existing HTTP contract. The lead updated the integration tests and verified the assembled app.
- **Finding.** An earlier ticket can still tell its holder to approach the counter after another call. The [roadmap](roadmap.md) proposes resolving each active visit first. Arrival, completion and missed-turn handling remain proposals. No venue procedure has been confirmed.
- **Observed results.** All four Node tests passed. They covered public and private file boundaries, invalid JSON and byte limits, schema upgrade, concurrency, authentication and restart recovery. Chromium passed the separate-session workflow with same-browser reopening, copied-link recovery, failed-refresh handling, live calls, empty queue and staff sign-out. The frontend agent also checked keyboard interaction and layout at 360 px. These tests used synthetic tickets and local servers. No live pilot was run.

## 2026-12-16 · P0 counter workflow

- **Human direction.** The user approved all three P0 items and asked for separate frontend and backend sub-agents. Codex integrated their changes and ran the final tests. The lead used GPT-6.2 Sol. The backend agent reported GPT-6.2 Sol. Configured reasoning effort was unavailable.
- **Local policy.** Staff handle one active visit at a time. The return window defaults to three minutes, with one recall. Once it ends, staff can record late arrival or mark the turn missed. Resolved links expire after 24 hours. These are local defaults awaiting venue feedback.
- **Observed results.** Five Node tests passed, including upgrades from schema versions 0 and 1, concurrent calls, arrival versus missed-turn handling, restart and receipt expiry. Chromium passed the staff and visitor workflow, including a lost join response, read-only reopening, a stale receipt tab, recall, cancellation, missed turn, expiry and recovery after a failed refresh. Tests used synthetic tickets.

## 2026-12-16 · Service-counter interface

- **Human direction.** The user approved the service-counter visual direction and asked for a responsive redesign that preserved the queue workflow. The decisions are recorded in [DESIGN.md](../DESIGN.md).
- **Approach.** The lead used GPT-6.2 Sol with Anthropic's Frontend Design skill. Sub-agents handled shared UI components and local font serving. Exact sub-agent variants and configured reasoning effort were unavailable. The desktop layout places the active visit beside the waiting list. The mobile layout gives the active visit priority and stacks the list below.
- **Observed results.** Five Node tests and the complete Chromium workflow passed. Staff layout checks covered 320, 390, 768, 1024 and 1440 px. Keyboard checks covered sign-in, focus transfer and activation. A separate browser check verified reduced motion and both local font files. Axe returned zero WCAG 2.1 A and AA violations on the scanned visitor entry, private ticket, invalid-link, staff sign-in and dashboard states at 320, 390 and 1440 px. These were automated checks with synthetic data. No assistive-technology user study or venue pilot was run.

## 2026-12-16 · Frontend audit and fixes

- **Human direction.** Audit the full frontend with Impeccable, fix the findings, and preserve queue behavior. GPT-6.2 Sol used Impeccable's audit and craft checklists. Configured reasoning effort was unavailable. The installed launcher returned a permission error, so Chromium and axe supplied the rendered checks.
- **Findings and fixes.** The keyboard skip link could replace the private ticket key. The staff heading overflowed at 320 px with 200% text. Calling the next person could drop keyboard focus. The staff view repeated the active ticket number and gave no reason when it blocked the next call. The fixes preserve the URL, reflow large text, hand focus to the next action, clarify disabled controls and empty states, and keep status messages available to assistive technology.
- **Observed results.** All five Node tests and the Chromium queue workflow passed. Fourteen rendered screen and state combinations passed axe checks tagged WCAG 2.1 A and AA at desktop and mobile widths. Layout checks also covered tablet, 320 px, and 200% text at 320 px. Checks used synthetic data. Manual screen-reader testing and a venue pilot were outside this verification.

## 2026-12-16 · P1 pilot workflows

- **Human direction.** Build the P1 backlog using Anthropic's Frontend Design skill and separate frontend and backend sub-agents. Leave the Impeccable review for a later pass. The lead used GPT-6.2 Sol. Configured reasoning effort and the exact sub-agent variants were unavailable.
- **Implementation.** Added a public display and join QR, private walk-in sharing, an expiring arrival QR and code, two-counter assignment, leave and one deferral, queue and counter pause, scoped staff sessions and shift totals. SQLite keeps queue ordering, counter assignments and expiry authoritative. The server keeps one host and uses configuration to provision company and location scopes. QR decoding stays in the browser.
- **Observed results.** Eight Node tests passed, covering older schema versions, concurrent calls, queue-local numbering, tenant and location access checks, code expiry, rate limiting, durable sessions and backup restoration. Both Chromium workflows passed. The P1 test ran two staff accounts, a walk-in handoff, deferral, a generated QR fed through simulated camera frames, manual entry after denied camera access, pause, short-lived join QR and totals. The frontend agent checked 320–1440 px with enlarged text and reported zero automated axe findings in the scanned states. npm reported zero known runtime dependency vulnerabilities in the advisory check.
- **Limits.** These results used local synthetic data. A physical phone and camera, a live venue and phone-reachable HTTPS were outside this rehearsal. The local server is single-host SQLite. A managed deployment and the Impeccable review remain future work.

## 2026-12-17 · P0 recovery and navigation

- **Human direction.** Revisit the P0 workflows and redesign the navigation using the Frontend Design skill. Codex used GPT-6 with separate frontend and backend agents to review recovery behavior across the browser and API. Exact model variants and reasoning settings were unavailable.
- **P0 verification.** All nine Node tests passed. A new restart check retired a queue and verified that a private completed receipt and its original join retry remained available until expiry. New joins, unknown keys and the public display remained unavailable. Chromium exercised a lost join response during a display outage, a read-only reopen of an expired ticket, and a successful walk-in whose confirmation stayed visible across failed dashboard reads. The existing lifecycle checks passed for separate visitor and staff sessions, arrival, recall, completion, cancellation and missed turns.
- **Navigation verification.** Chromium followed the Visitor, Public display and Staff links on a secondary queue, checked the selected section and preserved a temporary join QR on its display. Opening a private ticket without a queue parameter resolved the navigation scope from that ticket without putting its key in header links. The directory fit at 320 px with 200% text, showed keyboard focus, and underlined the current section in forced colors. The active label measures 8.1:1 against green. Staff sign-out was exercised in a signed-in session.
- **Limits.** Test tickets and credentials were generated locally. No physical venue or hosted deployment was used. The Impeccable launcher returned a permission error, so rendered review used Playwright screenshots.

## 2026-12-18 · P2 queue workflows and lobby design

- **Human direction.** The user corrected the requested milestone from P0 to P2, asked to replace the navigation, and specified the Frontend Design skill. The Codex chat used GPT-6.2 Sol at medium reasoning. Separate agents owned staff frontend and backend changes. The lead integrated the visitor, lobby and company setup workflows. Separate browser contexts, a file-backed SQLite fixture and parallel server processes test the same boundaries as day-to-day queue operation.
- **Observed API results.** All 17 tests passed, including four legacy schema start points, simultaneous joins at capacity, intake reopening after restart, walk-in link replacement and revocation, competing transfers, and scoped invitations with competing activation. A synthetic six-minute wait was within the estimated four-to-eight-minute range. Join-only location tests covered absent, far and imprecise readings and confirmed that the private ticket and saved database records omit coordinates.
- **Observed browser results.** All five Chromium workflows passed, including separate-session recovery, navigation at 320 px and 200% text, denied location and lost join response recovery, closed intake and reopening, print styles, transfer, and an invited operator calling a real test ticket. Playwright previews covered empty, one-ticket and eight-ticket staff views at phone and desktop widths. Both QR codes decoded from rendered print PDFs. The configured push subscription and opt-out were simulated in Chromium. Server tests checked encryption and delivery retries against a mocked push provider.
- **Release and limits.** The source includes pull request, main-branch, and version-tag CI checks. The local rehearsal used synthetic tickets, generated accounts, and SQLite on one host. Hosted CI, real provider closed-tab delivery, physical printing and phone scanning, and venue wait calibration remain unverified.
