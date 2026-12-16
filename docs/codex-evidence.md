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
