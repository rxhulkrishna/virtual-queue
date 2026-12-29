# Virtual Queue feature roadmap

The local pilot supports scoped queues with multiple counters, self-service and walk-in tickets, and one active visit per counter. The remaining roadmap is based on the [current capabilities](../README.md#what-you-can-try) and code review. Venue procedures still need a pilot.

## P0 · Finish one counter visit

Implemented locally. Arrival, completion and missed-turn outcomes keep past tickets from directing people back to the counter.

| Workflow | UI changes | Backend changes | Acceptance check |
| --- | --- | --- | --- |
| Serve a visitor | Show one active ticket on the dashboard with **Mark arrived** and **Complete**. Show the visitor the next action and a final receipt. | Persist the active call, arrival and completion times. Enforce one active ticket per counter in a transaction. | Call A001, arrive twice, complete, then call A002. A001 reopens as complete. Retrying an old action leaves A002 untouched. |
| Handle missed turns | Show the return deadline, **Recall**, **Mark missed** and a confirmed staff cancellation. Explain the outcome on the private ticket. | Use a database deadline and enforce valid transitions. Record distinct missed and cancelled outcomes. | Race arrival against marking missed. Exactly one outcome wins, even after restart. A recall keeps the same ticket. |
| Recover without rejoining | Separate **Reopen my ticket** from **Join again**. Show invalid or expired links once, with a staff help option. Show when live information was last updated during outages. | Use read-only recovery for known tickets. Keep the original join key for uncertain submissions. Return distinct permanent and retryable errors. | Reopening an expired link creates no ticket. Dropping the join response and retrying produces one ticket. |

For local testing, the return window defaults to three minutes. One recall starts a fresh window. Staff decide whether to record a late arrival or mark the turn missed once the window ends. Confirm those settings and procedures with counter staff before a pilot.

## P1 · Prepare a supervised pilot

Implemented for a single local host. Browser checks used a simulated camera feed. A phone-reachable HTTPS deployment and a live venue rehearsal are still required for a physical pilot. Confirm the deferral and pause policies with operators.

| Priority | UI changes | Backend changes and acceptance check |
| --- | --- | --- |
| Keep the line fair | Offer **Leave** and **Defer once** with a preview of the new position. Add staff-assisted equivalents. | Separate queue order from ticket ID. Agree where deferred visitors re-enter. Race deferral against a call and verify only one succeeds. A retry cannot defer twice. |
| Manage interruptions | Show a pause banner, a return message and staff **Pause** and **Resume** controls. | Persist pause state and define which actions remain available. Verify a stale browser cannot bypass pause and restarting preserves order. |
| Share walk-in tickets | After **Add walk-in**, offer a private link and show a scannable handoff QR on a customer-facing screen or printed slip. Keep verbal or paper numbering available. | Issue a tracking credential for the existing walk-in. Scanning twice opens the same ticket and leaves its order intact. A public ticket number alone cannot open the private view. |
| Publish a join QR and public display | Use a printed or on-screen join QR for the correct location and queue. Show only called numbers and their destinations on the public board. | Resolve location and service on the server. A scan opens a join page with a confirmation step. Offer short-lived join codes where a venue needs a narrower joining window. A forwarded QR is still shareable. Verify location routing and absence of private links on the display. |
| Verify arrival at the counter | Show a separate check-in QR and short code on the called ticket. Staff scan or enter the code from their dashboard. Keep staff-assisted arrival available. | Use an expiring, single-use arrival credential bound to the ticket, venue and assigned counter. Require authorized staff, validate the state and consume the code atomically. Test duplicate scans, wrong counters, expired codes and camera denial. This proves possession of the ticket, and identity checks remain a separate venue policy. |
| Support a shared queue across counters | Let staff select an authorized counter, call the next eligible ticket and direct the visitor to that counter by name or number. Pilot two counters serving one queue. | Model counters independently from queues. Assign the ticket and reserve the counter in one transaction. Enforce one active visit per counter and one assignment per ticket. Verify simultaneous calls allocate distinct tickets in order, retries preserve assignments, and an unavailable counter can pause new calls while staff resolve its active visit. |
| Protect live access | Give operators individual sign-in and sign-out. Explain session expiry without losing the pending action. | Before external access, enable HTTPS, check venue membership on every staff request, rate-limit joins and login attempts, and test backup restoration. Verify a different venue's operator cannot read or change the line. |
| Measure the pilot | Show aggregate missed turns, completed visits and staff interventions per shift. | Record timestamped transitions once per action without links or raw coordinates. Reconcile totals against a scripted shift. Observe standing time directly before and during the pilot because time in the virtual line includes time spent away. |

## Queue intake and service closure

The local pilot supports per-queue waiting limits, automatic entry when space opens, closing intake, finishing existing tickets and manually ending and reopening service. The server enforces these settings across online joins and walk-ins. Scheduled business hours and daily numbering remain future work.

## Product model for multiple companies

The local pilot uses company, location, queue and counter configuration. Cross-company access checks run against local fixtures. Managed PostgreSQL hosting, cross-queue transfers and self-service company onboarding are future release work.

- **Company → location → service queue.** Each company owns its locations, staff memberships and operating settings. Each location owns the queues and counters used on site. A ticket joins a named queue before it is assigned to any counter.
- **Queues and counters are separate.** Start with a shared FIFO queue feeding two equivalent counters. Add separate queues when services differ, and map each counter to the services it can handle. Choose the first eligible ticket in queue order. Staff can transfer called and in-service tickets between available counters in one queue. Each move is recorded and leaves waiting order unchanged.
- **Enforce company and location scope.** Give company admins and counter staff separate permissions. Check membership and location access on the server for every staff read and write. Keep internal IDs globally unique and scope short public numbers to a location or queue. Test that Company A cannot read or mutate Company B's tickets, even with known IDs.
- **Deploy for multiple customers.** Before shared hosting, move to PostgreSQL, with tenant-scoped constraints, transactions and authorization. Consider row-level security as an additional safeguard. Give company admins self-service setup for locations, queues, counters, staff invitations and printable QR signage after validating the internal setup workflow.
- **Order of delivery.** Ship one-location walk-in sharing and join QR first. Add the arrival scan and second counter next. Complete tenant isolation and staff authorization before hosting more than one company. Keep service routing, cross-queue transfers and self-service setup behind those milestones.

## P2 · Extend after observation

- **Optional location check.** Enable only for venues that need it, at join only. Discard raw coordinates and verify that denied permission still leads to staff assistance.
- **Wait estimates.** Once completed visits provide enough timing data, compare a predicted range with observed waits. Fall back to the number ahead when estimates are unreliable.
- **Call alerts.** If visitors miss turns with the page closed, trial opt-in notifications with a generic message and a clear opt-out. Keep the public board and verbal calls available.
- **Release readiness.** Run API and browser tests in CI, verify a clean installation and migration with synthetic fixtures, and tag a reproducible release.

## Iteration 5 · Pilot hardening

| Priority | Check | Acceptance |
| --- | --- | --- |
| 5A · Error recovery | Exercise lost responses, rate limits, offline screens and invalid links. | One walk-in or call per request key. The browser honors retry hints. Reconnected visitors recover the same ticket. |
| 5B · Usability and accessibility | Review desktop, tablet and phone layouts, keyboard focus, error announcements and loading states. | Staff can complete an active visit by keyboard. Visitors can recover and present their ticket at narrow widths and enlarged text. |
| 5C · Reliability and pilot rehearsal | Review idle traffic, reconnects, concurrent operators and a long-running display. Rehearse visitor and walk-in flows on separate devices. | A pause, closure or reconnect keeps the correct ticket state. Physical QR scanning, printed tickets, notifications and waiting-room speech are checked at the venue. |

Local automation covers keyboard-only visits, enlarged text, display idle traffic, paused and closed service, concurrent calls and transfers, and recovery of active visits after outages and server restarts. Use the [pilot rehearsal checklist](pilot-rehearsal.md) for the configurable display soak and pending physical-device checks.
