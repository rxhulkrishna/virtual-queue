# Virtual Queue feature roadmap

The local app serves one first-in, first-out queue with private ticket recovery, staff-assisted walk-ins and a single active visit. The remaining roadmap is based on the [release scope](../README.md#planned-release-scope) and code review. Venue procedures still need a pilot.

## P0 · Finish one counter visit

Implemented locally. Arrival, completion and missed-turn outcomes keep past tickets from directing people back to the counter.

| Workflow | UI changes | Backend changes | Acceptance check |
| --- | --- | --- | --- |
| Serve a visitor | Show one active ticket on the dashboard with **Mark arrived** and **Complete**. Show the visitor the next action and a final receipt. | Persist the active call, arrival and completion times. Enforce one active ticket per counter in a transaction. | Call A001, arrive twice, complete, then call A002. A001 reopens as complete. Retrying an old action leaves A002 untouched. |
| Handle missed turns | Show the return deadline, **Recall**, **Mark missed** and a confirmed staff cancellation. Explain the outcome on the private ticket. | Use a database deadline and enforce valid transitions. Record distinct missed and cancelled outcomes. | Race arrival against marking missed. Exactly one outcome wins, even after restart. A recall keeps the same ticket. |
| Recover without rejoining | Separate **Reopen my ticket** from **Join again**. Show invalid or expired links once, with a staff help option. Show when live information was last updated during outages. | Use read-only recovery for known tickets. Keep the original join key for uncertain submissions. Return distinct permanent and retryable errors. | Reopening an expired link creates no ticket. Dropping the join response and retrying produces one ticket. |

For local testing, the return window defaults to three minutes. One recall starts a fresh window. Staff decide whether to record a late arrival or mark the turn missed once the window ends. Confirm those settings and procedures with counter staff before a pilot.

## P1 · Prepare a supervised pilot

| Priority | UI changes | Backend changes and acceptance check |
| --- | --- | --- |
| Keep the line fair | Offer **Leave** and **Defer once** with a preview of the new position. Add staff-assisted equivalents. | Separate queue order from ticket ID. Agree where deferred visitors re-enter. Race deferral against a call and verify only one succeeds. A retry cannot defer twice. |
| Manage interruptions | Show a pause banner, a return message and staff **Pause** and **Resume** controls. | Persist pause state and define which actions remain available. Verify a stale browser cannot bypass pause and restarting preserves order. |
| Support on-site entry | Provide a high-contrast public number board and rotating join QR. Offer arrival scanning and an equivalent staff action without a phone, camera or location. | Bind short-lived codes to venue and purpose. Validate arrival against the called ticket. Reject expired or mismatched codes. Inspect display responses for private data and test the entire assisted flow by keyboard. |
| Protect live access | Give operators individual sign-in and sign-out. Explain session expiry without losing the pending action. | Before external access, enable HTTPS, check venue membership on every staff request, rate-limit joins and login attempts, and test backup restoration. Verify a different venue's operator cannot read or change the line. |
| Measure the pilot | Show aggregate missed turns, completed visits and staff interventions per shift. | Record timestamped transitions once per action without links or raw coordinates. Reconcile totals against a scripted shift. Observe standing time directly before and during the pilot because time in the virtual line includes time spent away. |

## P2 · Extend after observation

- **Optional location check.** Enable only for venues that need it, at join only. Discard raw coordinates and verify that denied permission still leads to staff assistance.
- **Wait estimates.** Once completed visits provide enough timing data, compare a predicted range with observed waits. Fall back to the number ahead when estimates are unreliable.
- **Call alerts.** If visitors miss turns with the page closed, trial opt-in notifications with a generic message and a clear opt-out. Keep the public board and verbal calls available.
- **Release readiness.** Run API and browser tests in CI, verify a clean installation and migration with synthetic fixtures, and tag a reproducible release.
