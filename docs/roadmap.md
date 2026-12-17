# Virtual Queue feature roadmap

The local pilot supports scoped queues with multiple counters, self-service and walk-in tickets, and one active visit per counter. The remaining roadmap is based on the [release scope](../README.md#planned-release-scope) and code review. Venue procedures still need a pilot.

## P0 · Finish one counter visit

Implemented locally. Arrival, completion and missed-turn outcomes keep past tickets from directing people back to the counter.

| Workflow | UI changes | Backend changes | Acceptance check |
| --- | --- | --- | --- |
| Serve a visitor | Show one active ticket on the dashboard with **Mark arrived** and **Complete**. Show the visitor the next action and a final receipt. | Persist the active call, arrival and completion times. Enforce one active ticket per counter in a transaction. | Call A001, arrive twice, complete, then call A002. A001 reopens as complete. Retrying an old action leaves A002 untouched. |
| Handle missed turns | Show the return deadline, **Recall**, **Mark missed** and a confirmed staff cancellation. Explain the outcome on the private ticket. | Use a database deadline and enforce valid transitions. Record distinct missed and cancelled outcomes. | Race arrival against marking missed. Exactly one outcome wins, even after restart. A recall keeps the same ticket. |
| Recover without rejoining | Separate **Reopen my ticket** from **Join again**. Show invalid or expired links with staff-assisted guidance. Put the last successful check above the private ticket during outages. | Use read-only recovery for known tickets. Keep the original join key for uncertain submissions. Honor private receipts until expiry even when the queue is retired. | Reopening an expired link creates no ticket. Dropping the join response and retrying produces one ticket. Retiring a queue preserves private receipt recovery until expiry. |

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

## Product model for multiple companies

The local pilot supports company, location, queue and counter configuration. Designated company admins can create queues and invite scoped operators. Staff can transfer an active visit between counters that serve the same queue. Cross-company access checks run against local fixtures.

- **Company → location → service queue.** Each company owns its locations, staff memberships and operating settings. Each location owns the queues and counters used on site. A ticket joins a named queue before it is assigned to any counter.
- **Queues and counters are separate.** A service queue can feed more than one eligible counter. **Transfer ticket** moves an active visit directly to an available counter that serves the same queue and records the transfer. It preserves the public ticket number and private link.
- **Enforce company and location scope.** Give company admins and counter staff separate permissions. Check membership and location access on the server for every staff read and write. Keep internal IDs globally unique and scope short public numbers to a location or queue. Test that Company A cannot read or mutate Company B's tickets, even with known IDs.
- **Deploy for multiple customers.** Before shared hosting, move to PostgreSQL with tenant-scoped constraints, transactions and authorization. Shared hosting, public company registration, admin lifecycle and management of existing staff accounts require additional work.

## P2 · Extend after observation

| Workflow | Local implementation | Remaining verification |
| --- | --- | --- |
| Entry capacity and service hours | Set a waiting limit, close intake, serve existing tickets, end service and reopen. Concurrent joins and retries use the database state. | Rehearse closing and reopening with operators. |
| Walk-in recovery and paper handoff | Replace an open walk-in link after checking the visitor's claim. Print separate ticket slips and entry signs. | Confirm the venue's claim procedure and scan physical printouts. |
| Navigation and counter screens | Use an understated header with a visible current view. Align staff selectors, clarify Recall and temporary entry, and give the lobby board larger calls and a stable QR area. | Review lobby legibility from the intended viewing distance. |
| Service counters and company setup | Transfer an active ticket to an eligible counter. A configured company admin can provision service queues and invite an operator to selected queues. | Rehearse with a second company before considering managed hosting. |
| Optional location check | Ask for location only on a fresh join to a configured queue. Keep walk-in and recovery paths available. | Test actual phones, reported accuracy and permission choices at the venue. |
| Wait estimates | Show an approximate range when recent completed visits and available counters support it. Otherwise show how many people are ahead. | Compare the range against observed venue waits. |
| Call alerts | Offer opt-in browser alerts and Web Push with configured credentials. Verified the subscription flow and encrypted provider requests with simulated components. | Verify a real provider delivers to closed tabs on supported devices. |
| Release readiness | Configure GitHub Actions to run migrations, API tests and Chromium workflows. | Run the workflow on GitHub and rehearse phone-reachable HTTPS. |
