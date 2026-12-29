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

## 2026-12-20 · Approved interface integration

- **Human decision.** The project owner approved a standalone HTML concept and asked to apply it to the main project while preserving existing workflows. The production screens use the configured queues and real staff access. Demo accounts, sample totals and reset controls stayed in the standalone file.
- **Approach.** GPT-6 in Codex coordinated separate staff-interface and backend agents. The exact variant, reasoning effort and individual agent model IDs were unavailable. The agents agreed on a minimal staff API extension so the approved time columns and chart could use recorded values while the existing transactions still determine order and state. The lead integrated the four screens and reviewed them in Chromium.
- **Observed checks.** All 10 Node tests passed, including fresh startup, upgrades through version 4, scoped API access, concurrent writes and retry handling. All three Chromium workflows passed. They covered separate-session recovery, a failed refresh after saving, walk-in sharing, two counters, deferral, generated QR frames, camera denial, typed arrival, missed and cancelled tickets, pause, shift totals, search, filtering, pagination and staff assistance. The first enlarged-text run exposed a clipped action column. Stacking narrow rows fixed it, and the added browser test opens a row menu at 320 px and 200% text.
- **Limits.** The checks used isolated databases and synthetic visitors. No live venue, physical camera or phone-to-server trial was run. Pre-upgrade tickets have no recorded join time. They retain their place, display a dash for wait times and are excluded from the new walk-in count.

## 2026-12-21 · Staff menus and ticket handoff

- **Human decision.** The project owner selected the preview’s source, ticket, counter, walk-in and profile dialogs. They requested account details and sign-out only, with no reset in the live app.
- **Approach.** GPT-6 in Codex coordinated separate frontend and backend work to pair the preview controls with the existing queue transactions. The exact model variant and reasoning effort were unavailable. The staff API supplies server time and queue-scoped counter status. The staff tab retains issued walk-in links in memory and clears them on sign-out or a queue change.
- **Observed checks.** All 11 Node tests and three Chromium workflows passed with isolated databases. Checks covered separate-session recovery, a failed refresh after a saved walk-in, QR handoff and clipboard fallback, scanning and typed codes, countdown and recall, missed turns, sign-out cleanup and confirmations invalidated by a concurrent call. The dashboard test also exercised a 320 px viewport at 200% text. An additional Chromium run verified a 90-second return window, pausing an active counter, manual arrival and completion. The print preview showed the walk-in number and QR without the dashboard.
- **Limits.** The checks used synthetic tickets, simulated camera frames and browser print output. Physical devices, printed scans and live venue traffic were outside the rehearsal.

## 2026-12-21 · Transfer an active visit

- **Human decision.** After testing the dashboard, the owner requested a distinct ticket transfer action for called and in-service tickets. The counter dropdown continues to switch views.
- **Approach.** GPT-6 in Codex coordinated separate frontend and backend agents and checked the workflow across independent browser sessions. The exact variant and reasoning effort were unavailable. Inspection found no transfer endpoint. The implementation moves the assignment and arrival code together and writes one history record and one intervention in the same SQLite transaction.
- **Results.** All 14 Node tests and four Chromium workflows passed. The tests covered upgrades from v4, competing transfers and calls on two servers, paused and busy counters, scope enforcement, stale confirmations, lost responses, unchanged deadlines and service times, code verification at the destination, the visitor link and the public display. The local v5 upgrade preserved all ticket, arrival code, call request and queue event rows compared with the pre-upgrade backup.
- **Interface review.** PASS for the transfer picker and confirmation at 320 px and desktop width. Enter opened confirmation, Escape left the ticket in place, paused destinations displayed their status and the list updated when a counter resumed. Other visual elements kept the approved design.
- **Limits.** Tests used temporary queues and synthetic visitors. No actual visitor was transferred. Cross-queue moves and a staff-facing history viewer remain outside this change.

## 2026-12-21 · Waiting capacity and end of service

- **Human decision.** Restore queue limits and operational controls in the approved dashboard. Leave the eight platform and company management items for a later iteration.
- **Approach.** GPT-6 in Codex coordinated frontend and backend work and tested the integrated workflow. The exact variant and reasoning effort were unavailable. The team adapted the intake rules from the P2 branch for the current schema so the existing transfer records and queue UI could stay in place. Schema version 6 adds intake settings without replacing previous migrations.
- **Results.** All 17 Node tests and all five Chromium workflows passed. Tests covered simultaneous online and walk-in requests for the last place, conflicting staff edits, lost responses, ticket recovery while full, automatic reopening when a place opens, closing intake, completing visits at multiple counters, end-of-service checks, temporary QR invalidation, reopening and returning to unlimited capacity.
- **Interface review.** PASS for the service menu, waiting limit form, pause shortcut and confirmation controls. Checked the staff menu at 320 px, visitor feedback at 390 px and the closed public display at 1024 px. The capacity form retained an unsaved draft when another operator changed the limit and blocked the stale submission.
- **Local upgrade.** Verified the SQLite backup before applying the migration. Compared tickets, arrival codes, call requests, events, transfer history, counters, assignments and existing queue columns with the backup. All matched. Verified the running dashboard with read-only requests. Mutating tests used isolated databases and synthetic tickets.
- **Limits.** Service closure is manual. Reopening preserves the current numbering and pause settings. No live venue or physical-device trial was performed.

## 2026-12-21 · Iteration 2 live updates and recovery

- **Human decision.** Improve traffic and reliability for the current pilot. Keep company management and production hosting for later. Use descriptive branch names without a tool prefix.
- **Approach.** GPT-6 in Codex coordinated separate backend, browser transport and staff dashboard work. The exact variant and reasoning effort were unavailable. Shared revision checks let existing authenticated reads remain authoritative while screens wait for a change. Schema 7 tracks revisions in the same transaction as the underlying data.
- **Measurement.** Used a temporary SQLite file and four Chromium contexts with one waiting visitor. At commit `db8bf39`, 6.2 idle seconds generated four dashboard reads, four private ticket reads and eight public snapshot reads. The same scenario on `iteration-2-performance` produced zero new requests with four live streams already connected. Both runs made one initial dashboard read. Run `node test/traffic-browser.js` to reproduce the new measurement. This counts requests after startup. Streams still send keepalives and the server checks SQLite for changes every 350 ms while subscribers are present.
- **Verification.** All 23 Node tests and seven Chromium scripts passed locally. Coverage included upgrade from schema 6, rollback, 12 concurrent display streams, two server processes, return and join-code deadlines, private recovery, transfer, staff expiry, failed refresh after a successful write, simulated offline and hidden tabs, blocked streaming, HTTP 503 recovery and process restart. A browser assertion originally counted HTTP 304 cache revalidation as a failed resource. The updated assertion accepts 304 and continues to reject actual failures.
- **Interface review.** Checked the connection indicator in the existing staff header, narrow layouts down to 320 px and navigation from a missing page. Completed tickets retain the receipt and omit the changing now-serving number.
- **Limits.** Synthetic local traffic only. The GitHub Actions workflow has not run on a hosted runner. No production proxy, hosted deployment or physical-device test was performed.

## 2026-12-21 · Iteration 3 counter operations and QR printing

- **Human decision.** Keep the approved ticket style, make counter availability clear, fit the dashboard on laptops and carry the visitor ticket design into Print QR. Company onboarding and deployment stay out of scope.
- **Approach.** GPT-6 in Codex split work across server, staff controls and dashboard layout, then integrated the screens and checked the resulting workflows in Chromium. The exact variant and reasoning effort were unavailable. Database revisions protect conflicting edits and let time-based breaks expire across restarts. The print layout reuses the existing QR canvas so it has the same destination as the on-screen link.
- **Server checks.** All 26 Node tests passed on Node 24.15.0. These included migration from schema 7 with a paused counter, competing counter changes, replay of a timed break, preservation of existing visits, and entry rules while queues are manually paused or closed.
- **Browser checks.** All nine Chromium scripts passed. Verified queue and branch search, live counts, access after switching accounts, counter closure and timed reopening, a two-minute call and recall, private recovery and zero new idle requests over 6.2 seconds. A layout assertion initially selected the hidden visitor ticket footer. Scoping it to the dashboard verified the actual counter controls, paging and chart at 1280×720, 1024×768, 1366×768, 1440×900 and 1440×960. The multi-queue layout fit widths down to 320 px. The print and operations scripts passed again after adding mobile, recall and failed-QR checks.
- **Print review.** Inspected a rendered blue walk-in ticket and decoded all three PDF outputs after rasterization. Each was one A4 page. Walk-ins used a private ticket link, reusable cards used the join page and timed cards used a join code with its expiry shown. A failed QR request left copying available and printing disabled.
- **Limits.** Used synthetic data and temporary databases. The timed-break browser check shortened its deadline in the isolated database. No physical printer, real venue or production deployment was tested.

- **Counter menu follow-up.** The user chose the blue card shortcut for quick pause and resume. Removed the duplicate menu action and kept Counter settings. All 26 Node tests and nine Chromium scripts passed again, including menu contents, quick resume, last-counter confirmation and transfer availability.

- **Walk-in sharing follow-up.** The footer retained the latest private link after the waiting list emptied. It now follows waiting walk-ins matching the active filters. Added checks for calling the last walk-in and clearing an empty search. All 26 Node tests and nine Chromium scripts passed on isolated data.

## 2026-12-22 · Waiting capacity field

- The user requested a clear button instead of spinner arrows. GPT-6 in Codex retained numeric validation and verified the dialog in Chromium. Exact reasoning effort was unavailable.
- All 26 Node tests and nine browser scripts passed on isolated data. Mouse and keyboard clearing restored input focus, Cancel preserved the saved limit and saving an empty field removed it.

## 2026-12-22 · Arrival verification feedback

The user asked for clearer guidance after staff entered an incorrect arrival code. GPT-6 in Codex coordinated server and browser changes because the dialog needs to distinguish recoverable errors while keeping other queues private. The exact model variant and reasoning effort were unavailable.

After correcting two missing imports in the privacy test, all 27 Node tests and nine Chromium workflows passed using isolated databases. Checks covered malformed input, selection and editing after an incorrect code, wrong counters, cross-queue privacy, expiry, manual arrival and QR verification. The arrival workflow passed again with additional offline and reconnect assertions. These were automated checks with simulated visitors.

## 2026-12-22 · Iteration 4 visitor alerts and voice announcements

- **Human decision.** Add automatic calls, manual repeats and visitor alerts on a separate branch. Keep closed-page push and production hosting for later.
- **Approach.** GPT-6 in Codex coordinated separate server and browser work because public announcements must follow the authoritative ticket assignment while visitor alerts stay private. Exact model variant and reasoning effort were unavailable. The staff browser selects one output per queue. Schema 9 records opt-in display events and retires them when a visit changes. The visitor browser follows live ticket changes in a hidden tab only after opt-in.
- **Verification.** An initial browser run found ambiguous text in the new alert dialog. After rewording it, all 29 Node tests and all 11 Chromium workflows passed on temporary databases. Checks included migration from version 8, retries, competing transfers, hidden-tab alerts, duplicate tabs, offline recovery, deadline reminders, permission failures, manual playback without a deadline change, automatic recall, speaker routing and voice preferences. The four-screen idle check recorded zero extra API reads over 6.2 seconds.
- **Review and limits.** Inspected the staff voice settings and mobile ticket and alert dialog at 320 px. Browser tests used simulated speech, system notifications and vibration. Physical audio quality, OS background delivery and separate devices in a venue still need a rehearsal. Notifications require an open ticket page.

## 2026-12-22 · Voice playback recovery

The user reported a failed test announcement. GPT-6 in Codex coordinated the browser fallback, static file registration and playback checks because the earlier speech mock could not detect an unavailable device voice. Exact variant and reasoning effort were unavailable.

All 29 Node tests and 12 Chromium workflows passed. The new workflow checks non-silent Web Audio samples and playback completion with speech synthesis absent or reporting failure. The local test phrase and ticket call differed, and manual replay matched the call. A separate check with unmodified headless Chromium selected English (offline) and completed with the chime enabled. Physical speaker output was not verified. The offline recording names numbered counters and refers visitors to the display for custom labels.

## 2026-12-23 · Heart voice and A–Z ticket prefixes

The user selected the Kokoro Heart voice and asked for separate letter, digit and counter recordings. GPT-6 in Codex coordinated the configuration, browser playback and tests. Independent clips cover A–Z, 0–9 and numbered destinations without generating every ticket combination. The queue prefix defaults to A and applies to existing labels when changed. Numeric ticket IDs and ordering are preserved.

All 31 Node tests and 12 browser workflows passed. The prefix fixture checked B001 on the staff dashboard, private ticket and public display and matched the spoken audio to the B001 recording sequence. The playback test also checked all 26 letters, longer numbers, counter variations, automatic calls and replay. The tests verified decoded playback in Chromium. Venue speakers were outside this check.

## 2026-12-27 · Staff sessions across reloads

The user approved keeping staff signed in when they reload. Codex split server and browser work and used GPT-6.2 Sol to finish the regression checks. Browser sign-in uses a server-managed HttpOnly cookie and the existing eight-hour expiry. The local demo key remains tab-scoped.

The full suite passed all 13 Chromium workflows and 34 Node checks, including cookie scope, cross-origin rejection, expiry, and revocation. The Chromium session test verified reload, sign-out across tabs, and retry after a failed sign-out request. The operations regression now checks that the selected queue and operator are restored after a refresh. Verification used temporary databases and generated staff credentials.

## 2026-12-27 · 404 recovery page

The user requested a simpler page without the row of navigation tabs. Codex replaced that row and its surrounding card with a centered error message, a short reminder about saved ticket links and one action back to the home page.

Chromium verified the HTTP 404 response, one recovery link, no horizontal overflow at 320 and 1280 pixels, and keyboard activation back to the home page. The desktop and mobile renders were reviewed with the existing color and focus tokens.

All 34 Node tests and 13 Chromium workflows passed.

## Iteration 5A · Error handling and recovery

The user approved starting Iteration 5. Codex split server and public-screen work, then checked the integrated staff recovery workflow. Rate-limited responses carry the remaining wait in `Retry-After`. A busy database returns a short retry hint. The browser respects retry hints on live reads and streams and replays only writes that have a server-enforced request key.

Connection failures hide outdated public calls and QR instructions. A visitor can still copy the last known private link. Chromium checks the same ticket and arrival code after reconnecting and verifies that missing queues are not polled. The live fixture also drops successful staff responses after the server commits. It checks that retries reuse the original key and preserve capacity and queue order.

The first regression run caught a change to the existing ability to add a walk-in while the staff list refreshes. That ability was restored. The intake test still covers manual recovery by dropping both the first response and the automatic retry. Desktop and mobile error states were reviewed at 1280 and 320 pixels. Venue hardware and long-running display checks remain for the pilot rehearsal.

All 37 Node tests and 15 Chromium workflows passed on isolated queues. The idle check recorded zero extra API requests.

## 2026-12-27 · Iteration 5B and 5C

The user asked to implement accessibility and reliability work on the existing Iteration 5 branch. Codex retained the existing ticket and dashboard layouts. Confirmation dialogs now focus Cancel first and describe the action. Dialog focus returns to the invoking control or a nearby fallback, and the visitor ticket publishes one announcement per live update.

The Chromium accessibility workflow completes a visit using the keyboard. It checks loading and empty states, cancels a potentially destructive action, and verifies that focus moves back to the private-link control if staff call the ticket while the confirmation is open. It also checks reflow at 1280, 768 and 390 pixels and at 320 pixels with 200% text. The visual review used synthetic tickets. Real screen readers and the venue’s devices are covered by the pending rehearsal.

The pilot workflow uses separate visitor, walk-in, staff and display sessions. It races two staff requests against the same counter, finishes one visit during an outage and restarts the server during the other. It checks that the display and private tickets converge, a paused or ended service suppresses joining, and an ended display stays idle.

All 37 Node tests and 17 Chromium workflows passed. The separate 180-second run had zero API reads or stream reopens during the stable display period. Its active visits also recovered after the simulated outage and server restart.

## 2026-12-28 · Company setup, settings and staff access

The user chose operator commands for initial provisioning and staff assignments, a company-scoped web settings page and separate navigation for each audience. Deployment and release verification were excluded. Codex split account and browser work across agents and integrated the settings API, migrations and workflow tests in the shared checkout. The model and reasoning effort were not exposed for this work.

The operator issues single-use setup links. The server imports pilot configuration once, checks account access on protected requests, and saves company changes in synchronous SQLite transactions. A settings revision prevents one administrator from overwriting another's change or a newer capacity setting on the dashboard.

All 41 Node tests and 18 Chromium workflows passed with temporary databases and generated credentials. Tests covered the version 9 upgrade and ticket recovery, concurrent link redemption and settings edits, cross-company access, assignment and disablement, archive guards, and a recovered receipt with its original prefix. The browser workflow activated an administrator, created a location, counter and queue, archived and restored that queue, decoded its QR and called a visitor from a separate staff session. The public display and private ticket showed the call. The settings page fit widths of 1280, 390 and 320 CSS pixels. These were local simulations. The user's pilot database was not migrated during testing.

## 2026-12-28 · Product administration in the browser

The user wanted to manage companies and accounts through a page. Codex coordinated the browser and server implementations against a common API, then exercised them with isolated Playwright sessions. The model and reasoning effort were unavailable. The server uses the same provisioning rules for the page and the optional local commands. It checks the product role separately from queue and company permissions.

The first product administrator uses a private, expiring link held on the server computer. A two-server test verified that one setup request succeeds and a simultaneous request cannot create a second administrator. The tests also check stale revisions, invitation replacement, role boundaries, cookie origin checks and revocation of signed-in staff sessions. The version 11 upgrade preserved an existing staff assignment and a pending invitation. A separate startup test imported a temporary pilot file and verified that later starts retained database edits.

All 46 Node tests passed. The browser check for Product administration activated the first administrator, created a company, copied an invitation, reissued it, activated a company administrator, searched accounts, changed a staff member's assignments, cancelled and confirmed account deactivation, and signed out. Layout checks covered widths of 1280, 390 and 320 CSS pixels. No real accounts or pilot data were used.

## 2026-12-29 · Company operations and reporting

- The owner requested the required and recommended administration improvements before release, with optional features and deployment deferred. The product administrator provisions companies and their administrators. Company administrators manage staff. Account removal uses reversible archival to preserve audit history.
- Codex (GPT-6, reasoning effort unavailable) split browser and server implementation to coordinate role boundaries, then exercised integrated workflows with generated credentials and isolated SQLite databases. Populated report tests caught fractional chart buckets, and suspension testing caught an unavailable live snapshot for a completed receipt. Both have regression coverage.
- On branch `company-workflows-and-reporting`, `npm test` passed 53 tests. All 21 scripts in `npm run test:browser` passed, including onboarding, access, account recovery, alerts, QR printing, ticket restoration, administration and reporting. The expanded reporting browser check also passed with a PNG upload and eight counters. The desktop queue dialog, overview, reports and activity were checked at 1366 × 768. These were synthetic local tests.
- Email delivery used a simulated transport. No real email, hosted deployment, field measurements of wait accuracy or release verification were performed.

## 2026-12-29 · Standard company appearance

- The owner removed custom logos, colors and welcome messages from scope. Codex (GPT-6, reasoning effort unavailable) separated server and browser work, kept company names and preserved the existing schema. The previous PNG upload check describes the earlier build only.
- All 53 Node tests passed. The first 16 browser workflows passed before the pilot test timed out waiting for Complete visit after pausing and marking arrival. The pilot and remaining four browser workflows passed on rerun with isolated databases. The checks included company renaming, standard ticket printing, visitor wait estimates and absence of customization controls.

## 2026-12-29 · Dashboard filters and recovery forms

- The owner requested the staff choice dialog pattern across administration, readable custom date labels, distinct chart periods, required account details and a staff password reveal control. Codex (GPT-6, reasoning effort unavailable) reused the existing dialog and coordinated browser and server checks of recovery recipients.
- Local verification on `company-workflows-and-reporting` passed all 54 Node tests and all 21 browser workflows. Tests used temporary SQLite databases and generated credentials. Checks covered scoped filters, CSV, date labels, popup focus, mobile navigation, required fields, password masking, stored recipient selection, rate limits and single-use resets. The email transport was simulated. No messages were sent externally.

## 2026-12-29 · Companies directory

- The owner found the combined company and administrator panels crowded. Codex (GPT-6, reasoning effort unavailable) separated the directory from account management using the existing scoped data. A browser test checks selection, status filtering, history navigation, company actions and return to page two with seven synthetic companies.
- All 54 Node tests passed. The browser suite stopped with SIGTERM after 15 successful workflows. The remaining six passed when run separately. Reviewed local screenshots at 320, 390, 1077 and 1280 pixels wide and confirmed the paginated directory fits at 1366 × 768. No production data was used.

## 2026-12-30 · Judge-ready local demo

- The owner approved an isolated sample installation and a guided local evaluation before release. Codex (GPT-6.2 Sol, reasoning effort unavailable) reused the existing server and account and queue repositories. The launcher generates local demo credentials at startup and tests use synthetic ticket history.
- From a clean Linux copy, `npm ci`, `npm run demo` and `npm run demo:reset` worked. All 54 backend tests and all 22 browser workflows passed across local runs. The new walkthrough checked all three roles, the visitor call and arrival through completion, the report and CSV, receipt recovery after restart, and resetting without modifying a regular database.
- Windows and macOS checks are configured in GitHub Actions. Hosted results and an independent judge rehearsal are pending before tagging.

## 2026-12-30 · Password visibility controls

- The owner wanted a compact icon in password fields. Codex (GPT-6.2 Sol, reasoning effort unavailable) reused the shared icon renderer and kept distinct screen-reader labels for showing and hiding passwords. The control retains keyboard focus and passwords mask again on submit or form reset.
- All 54 Node tests and 22 Chromium workflows passed across local runs. The staff sign-in regression checks both icon states, Space and Enter activation, focus and masking on submit.

## 2026-12-29 · Release documentation and asset cleanup

- The owner requested a README review and removal of obsolete project material. Codex (GPT-6.2 Sol, reasoning effort unavailable) kept the judge walkthrough up front, moved API and operations detail into linked guides and removed unused assets and their allowlist entries.
- All relative links in the project documentation and all registered browser files resolved. All 54 Node tests and 22 Chromium workflows passed across local runs. The HTTP regression check verifies that the retired asset URLs return 404.
