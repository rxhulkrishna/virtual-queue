# Virtual Queue

Virtual Queue puts self-service visitors and staff-assisted walk-ins in one first-in, first-out line. The local pilot supports a shared queue across two counters, private visitor and walk-in tracking, QR entry and arrival, and staff access scoped to configured queues.

## Architecture

The frontend and backend live in one repository. One Node process serves both on the same origin, so local development needs one command and no cross-origin configuration. Browser code reads and updates the queue with JSON over HTTP. A server-sent event stream tells each visible screen when to refresh.

### Where to make changes

| Path | Responsibility |
| --- | --- |
| `frontend/index.html`, `frontend/styles/`, `frontend/assets/` | Accessible page markup, CSS and illustrations |
| `frontend/src/app.js` and `frontend/src/pages/` | Map URLs to pages. Each page handles user actions and its own screen state. |
| `frontend/src/components/` | Render the waiting list, shift chart, icons, QR codes and queue statistics from page data. |
| `frontend/src/api/` and `frontend/src/config/` | Send requests and define public API, polling and timeout settings. |
| `frontend/src/shared/` | Format ticket numbers, generate keys and coordinate live reads with user actions. |
| `backend/server.js` and `backend/config/` | Load environment settings, connect dependencies and start HTTP on loopback. |
| `backend/http/` | Serve allowlisted frontend files, authenticate operators, validate requests and translate errors. |
| `backend/services/` | Apply queue rules and choose read or write transactions. |
| `backend/repositories/` | Run parameterized ticket queries and SQLite transactions. |
| `backend/database/` | Apply ordered SQL migrations and track the schema version. |
| `test/` | Test HTTP access, migrations, concurrent requests and complete browser workflows with temporary databases. |
| `docs/` | Keep the feature roadmap and contest evidence. |

**Call next** reserves an available counter and assigns the earliest waiting ticket in one database transaction. The request key makes retries return the original assignment. Ticket numbers restart per queue and staff actions use internal IDs.

### API contract

Use JSON POST requests. Queue-aware routes accept a `queue` slug and default to `main`. Staff counter actions accept a `counter` slug. Dashboard reads and calls default to the first assigned counter. Transfers require explicit queue and counter slugs. Protected staff routes accept the staff session cookie, an API bearer session token or the local demo key. Ticket keys are 32 random bytes encoded as 64 lowercase hexadecimal characters. Keep ticket keys, arrival codes and passwords in request bodies.

| Route | Purpose |
| --- | --- |
| `/api/events` | Subscribe to changes for one public display, visitor ticket or staff dashboard. |
| `/api/display`, `/api/queue` | Public queue summary, pause state and public called numbers with destinations. The legacy summary exposes one current number. |
| `/api/join`, `/api/ticket` | Join with a retry key and optional venue join code, or open an existing private ticket. |
| `/api/ticket/action` | Leave while waiting, or defer once to the end of the queue. |
| `/api/admin/bootstrap`, `/api/admin/platform` | Set up the product administrator, then manage companies and access. |
| `/api/setup`, `/api/admin/settings` | Activate an invitation or manage company settings as a company administrator. |
| `/api/staff/login`, `/api/staff/logout`, `/api/staff/profile` | Start or end a staff session and list accessible queues. |
| `/api/staff/queue`, `/api/staff/walk-in` | Load scoped staff controls and create a walk-in that can be shared privately. |
| `/api/staff/call`, `/api/staff/visit`, `/api/staff/check-in` | Assign the next ticket, update a visit or verify an arrival code. |
| `/api/staff/announce` | Request display playback for a called ticket without restarting its return window. |
| `/api/staff/intake` | Set a waiting limit, close entry, end an empty service or reopen it. |
| `/api/staff/transfer` | Move a called or in-service ticket to a free, unpaused counter in the same queue. |
| `/api/staff/pause`, `/api/staff/join-code`, `/api/staff/metrics` | Manage interruptions and short-lived entry, and read totals for a time window. |
| `/api/qr` | Generate the QR matrix for a link or code. The browser renders and scans locally. |

### Announcement delivery

Send `announce: true` on `/api/staff/call` or on a recall through `/api/staff/visit` to request public display audio. Omitting the flag keeps the display silent. The request commits with the call or recall. Repeating the same call or recall creates no additional announcement.

For manual playback, send `queue`, `counter`, the active ticket’s internal `id` and a fresh 64-character lowercase hexadecimal `requestId` to `/api/staff/announce`. Retry with the same ID after an uncertain response. The response `{"announced":true}` acknowledges the request. Playback depends on an enabled display with working audio. An assignment that is no longer called at that counter returns HTTP 409. Manual playback leaves the deadline, arrival code and shift statistics unchanged.

The public display snapshot includes `serverTime` and `announcements`. Each event has a queue-local increasing `eventId`, public ticket `number`, counter `label`, `kind` (call, recall or manual) and `at` in Unix seconds. The response contains up to 64 events from the last 30 seconds in chronological order. Transfer, recall or leaving the called state retires previous events for the ticket. Ignore the initial backlog and previously handled IDs. Private ticket responses include `serverTime` and nullable `recalledAt` in Unix seconds so clients can detect an immediate recall even when the deadline stays the same.

### Arrival verification

Send the eight digits as a string to `/api/staff/check-in` with the selected `queue` and `counter`. The server keeps leading zeroes and checks the assignment and expiry before recording arrival. Repeating a successful check-in for the same active visit is safe.

| HTTP status and code | Staff action |
| --- | --- |
| 400 `ARRIVAL_FORMAT` | Enter all eight digits. |
| 409 `ARRIVAL_INVALID` | Check the code and try again. Unknown codes and codes outside the selected queue receive the same response. |
| 409 `ARRIVAL_COUNTER` | Check the counter shown on the visitor’s ticket. The message does not identify the other visit. |
| 409 `ARRIVAL_EXPIRED` | Recall once to issue a new code if available, or verify the visitor manually. |

The verification dialog shows errors beside the field. A network failure leaves the code available for retry. Staff can still use the manual arrival option after checking the ticket.

### Live updates and recovery

POST JSON to `/api/events` using the same access rules as the corresponding read. Use `{"view":"display","queue":"main"}` for the public display or join page, `{"view":"staff","queue":"main","counter":"counter-1"}` with staff authorization for the dashboard, or `{"view":"ticket","key":"…"}` for a private ticket. The server derives the ticket’s queue from its key. The browser uses a streaming fetch so secrets stay out of URLs.

The response is `text/event-stream`. The initial `ready` event and each `change` carry only an opaque `version`. Compare it with the last snapshot’s `X-Queue-Version` header. A mismatch requires a fresh snapshot, including after reconnect or restart. An `expired` event prompts an access check. The server sends keepalive comments every 12 seconds. A single SQLite change probe runs while subscribers are present, including when another process writes to the database.

Visible screens reconnect with increasing delays up to 30 seconds. If streaming fails, they check for changes every 3 seconds, or every 30 seconds for paused or counter-blocked views with no active visit and for ended service. Hidden tabs suspend updates unless a visitor has opted into alerts on an active ticket. Returning to the tab or going online reconciles the current view. Finished tickets stop tracking other visits. Reopening a saved link checks whether the receipt is still available.

API errors return the HTTP status and JSON fields `error`, `code`, `retryable` and `requestId`. Live reads retry with backoff and honor the server’s `Retry-After` header. HTTP 429 reports the remaining rate-limit window, and temporary database contention returns HTTP 503 with a retry hint. After a lost or incomplete response, the staff browser can retry a walk-in, call or transfer once with the original request key. It skips immediate replay when offline, rate limited or asked by the server to wait. Check the refreshed dashboard before repeating an action if its outcome is still unclear. Staff access failures return the operator to sign-in. Unknown browser pages show a 404 and a link back home. If live data is unavailable, public screens hide stale calls and QR instructions. A visitor keeps their private ticket link and can use it to reconnect to the same visit. Static assets support ETag revalidation. HTML pages, streams and API data use `no-store`.

### Queue intake

`/api/staff/queue` and `/api/display` return `intake` with `state` (open, draining or ended), `capacity` (positive integer or null), `full`, `message` and `revision`. A display request with an optional `joinCode` also returns `joinCodeValid`. The server checks the code against the selected queue and its expiry.

POST `queue`, the latest `revision` and an `action` to `/api/staff/intake`. The response contains the updated `intake`. Repeating the current settings succeeds without a second update. A conflicting stale edit returns HTTP 409. Reload the settings before trying another edit.

| Action | Effect |
| --- | --- |
| `capacity` | Supply a positive integer `capacity` or null for unlimited. Counts waiting tickets only. |
| `close` | Stop online joins and walk-ins. Continue serving existing tickets. |
| `end` | Requires closed intake and no waiting, called or in-service tickets on any counter for this queue. Invalidates its temporary entry code. |
| `open` | Reopen intake or restart service. Clears the intake message and preserves the capacity, pause settings, ticket numbers and history. |

The close and end actions accept an optional public `message` of up to 160 characters. Queue pause remains independent. A paused queue cannot issue or call new tickets even after intake reopens.

### Counter availability and breaks

The display, private ticket and staff dashboard expose `availability` with `total`, `available`, `paused`, `closed`, `blocked` and `allowJoinWhilePaused`. An open counter serving a visitor counts as available for intake. It cannot take another call until free. By default, the server rejects new online and walk-in tickets when every assigned counter is paused or closed. Reopening a counter restores entry only when the queue is also open, unpaused and below capacity. Existing private links and retries keep their original tickets.

POST to `/api/staff/pause` with a queue, counter and boolean `paused`. To close a counter send `paused: false` and `closed: true`. Send both as false to reopen it. A pause can include a staff-only `reason` of up to 160 characters and a whole-number `durationMinutes` from 1 to 1440. Omit the duration for a manual break. Staff reads include `resumeAt` in Unix seconds for timed breaks. The server checks time on every read and write, including after a restart.

Use the counter’s `revision` (zero if absent) for edits. Timed breaks require it. Identical retries keep the original deadline. Send `confirmLast: false` until the operator confirms taking the last open counter offline. An unconfirmed transition or conflicting revision returns HTTP 409. A request without a counter still pauses or resumes the entire queue. An active visit can finish or transfer out of a closed counter.

The staff dashboard also returns `returnSeconds` and an authorized `queues` list with branch details, counts, intake and availability. Changes to other authorized queues refresh the selector through the existing staff stream. Public screens receive no staff pause reasons.

### Ticket transfers

Send `queue`, `counter` (source slug), `destination` (target slug), `id` (internal ticket ID) and `requestId` (32 random bytes as 64 lowercase hex characters) to `/api/staff/transfer`. The server returns `{id, number}`. Retry an uncertain result with the same account and identical request. The server returns the original receipt without moving the ticket again. Use a fresh request ID for each new transfer.

The server checks both counters and the active ticket in one write transaction. A stale assignment, paused or occupied destination, identical counters or conflicting request ID returns HTTP 409. Only counters serving the selected queue qualify. A transfer preserves the waiting order, ticket number, status, return deadline, recall history and service start. An existing arrival code keeps its expiry and works only at the new counter. Each successful move counts as one staff intervention.

### Staff dashboard data

- The response includes `waitingVersion` and `metricsVersion`. Send the previous `waitingVersion` on a subsequent read for the same queue. If it matches, the server omits `waiting` and the client reuses the last rows. Omitting the version always requests the full list. The dashboard refreshes totals on a metrics change, a manual request or when the visible eight-hour window needs updating.

- `/api/staff/queue` includes `serverTime` in Unix seconds. The countdown and service timer use this clock. The server determines `active.canMarkMissed`. Each item in `counters` includes `status` (`called`, `arrived` or null). When a shared counter serves another queue, the response reports it as busy and withholds the number and status.
- Each waiting row in `/api/staff/queue` includes `joinedAt` (Unix seconds or null) and `canDefer` (boolean). A retry or deferral preserves the original join time. Wait time measures elapsed time since joining.
- `/api/staff/metrics` accepts a start time (inclusive) and end time (exclusive) in Unix seconds. It returns the original `completed`, `missed` and `interventions` totals plus `walkIns` and `completedByHour`. The array starts at the requested start time, includes zeroes for empty hours and includes a final partial hour if necessary. Walk-ins also count as staff interventions.
- The dashboard shows the last eight hours. Open **Details** for the intervention total and manual refresh. Search, source filters and pagination affect only the visible list. **Call next** always uses the first eligible ticket in the full queue.

### Technology recommendations

The pilot uses the current stack on a single host. The following upgrades are recommendations for later milestones. None are required to run this checkout.

| Layer | In use | Recommended next step and trigger |
| --- | --- | --- |
| Frontend | HTML, CSS, JavaScript modules | Adopt React with TypeScript and [Vite](https://vite.dev/guide/) when arrival, deferral and display screens need shared components. |
| Backend | Node.js HTTP and JavaScript | Use TypeScript and [Fastify route schemas](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) as the API grows. Keep the queue service independent of the web framework. |
| Data | SQLite on local disk | Choose managed PostgreSQL before running multiple app hosts. Use [row locks](https://www.postgresql.org/docs/current/explicit-locking.html) on a venue queue inside transactions and test simultaneous calls again. |
| Staff identity | Database-backed accounts, one-time setup links and expiring sessions, with an optional local demo key | Evaluate managed identity such as [Supabase Auth](https://supabase.com/docs/guides/auth) before a broader rollout. Preserve queue-scoped authorization. |
| Verification | Node test runner and Playwright | Keep both suites and run them in CI on pull requests. Add cross-venue access tests before enabling another venue. |

## Staff sessions

Staff who sign in with a username and password stay signed in when they refresh the dashboard. The session expires eight hours after sign-in. **Sign out** revokes it for all tabs sharing the cookie. If the connection fails during sign-out, the dashboard keeps the session open and lets staff retry. The local demo key with an empty username stays in the current tab’s memory and requires sign-in again after a reload.

For browser sign-in, send `sessionCookie: true` in the JSON body to `/api/staff/login`. The response includes the username, expiry and queue access. The session credential travels in an `HttpOnly`, `SameSite=Strict` cookie scoped to `/api`. Cookie-authenticated staff requests require a matching origin. Use HTTPS for hosted access and preserve the public Host header through the reverse proxy. Local HTTP is supported on loopback. Restore the browser session using `/api/staff/profile` and clear it through `/api/staff/logout`. The dashboard sends the signed-in username in `X-Staff-Username` with subsequent staff requests. If a different operator signs in using the same browser, old dashboard tabs cannot act under the new account. API clients that omit `sessionCookie` can still use the returned bearer token.

## Ticket alerts and voice announcements

On a private ticket, open **Ticket alerts** and enable browser notifications, sound or vibration. Alerts cover reaching the front of the line, a call, recall and a change of counter. The optional reminder checks the current ticket once 30 seconds before the return deadline. With a shorter window the call itself is the alert. The browser stores preferences for that ticket and clears them when it sees a final outcome. Only the public number and instructions appear in notifications.

Keep the ticket tab open. Browser permissions, background suspension and device audio settings can affect alerts. Closing the page stops them. If notifications are blocked, follow the live ticket or public display. Staff can still call a number aloud.

In **Service controls → Voice announcements**, select the playback device and whether to announce calls and recalls automatically. Supported staff browsers default to automatic playback on this device. Voice, volume, speed and the chime are local to the selected queue and browser. Use **Test announcement** to check audio. The default **Heart · English (offline)** uses audio generated with the [Kokoro Heart voice](https://huggingface.co/hexgrad/Kokoro-82M). The app plays separate letter, digit and counter clips locally through Web Audio. It also uses Heart if a selected browser voice fails. Counters 1–20 have complete destination recordings. Higher counter numbers are read digit by digit, and custom names prompt visitors to check the display. The server needs no speech model or external API. The speaker on the called ticket repeats its number and counter without extending the deadline. **Recall** restarts the return window.

For a shared speaker, choose **Public display** on each staff device. Open the same queue on one visible public display, select **Voice off**, enable playback and save. Repeat after reloading the display. Use its settings to test and adjust its speakers. Multiple enabled tabs in one browser profile coordinate playback. Separate devices do not share a browser lock, so enable only one display per room. The display skips the initial backlog and ignores events older than 15 seconds. Sending an announcement does not confirm that it was heard.

## Planned release scope

The [prioritized roadmap](docs/roadmap.md) pairs each proposal with UI changes, backend rules and acceptance checks. The following list describes the target release, including capabilities already in the local demo.

- Visitor view with live position, a private tracking link, leave and one deferral.
- Protected staff dashboard with walk-in entry, call, arrival, completion, cancellation, and pause controls.
- Public counter display with the current join QR and public ticket numbers.
- Short-lived join and arrival QR codes, optional venue-configured location verification, and staff-assisted fallbacks.
- A deployed HTTPS app and a tagged GitHub release with reproducible local setup and seed data.

Use the [pilot rehearsal checklist](docs/pilot-rehearsal.md) to verify the visitor, walk-in and counter workflows on the venue’s devices. It also includes the local display soak command.

## Run the app

Use Node.js 24.15 or later and a current Chromium browser. The server uses Node HTTP and built-in SQLite. The QR packages encode and scan locally. Playwright is used for automated browser checks.

### First sign-in to Product administration

Start the app with `npm start` from the repository root. Run `npm ci` once if dependencies are missing. Before upgrading an existing installation, stop the old server and back up its database.

1. Open the private file `data/queue.sqlite.admin-setup.txt` on the server computer. For a custom `QUEUE_DB`, look beside that file for the same name with `.admin-setup.txt` appended.
2. Open the full link in your browser. Enter a product administrator username, a recovery email you control and a password of 16–256 characters. Save these in your password manager.
3. Sign in at [Product administration](http://127.0.0.1:3000/admin). Use this address for subsequent visits.

The initial link is available only to the local file owner. It expires after 24 hours. Restart the app to refresh an expired link before the first sign-in. Once the product administrator is created, the server invalidates the link and removes the setup file. This installation supports one product administrator. Keep the file private and never share it as a company invitation.

**Existing pilot.** When using the existing default database without an explicit staff key or environment configuration, the first start picks up `data/pilot-local.json` automatically. With a custom database, supply the original `QUEUE_PILOT_CONFIG` on the first start. Existing queue IDs, memberships, ticket order, active visits and recovery keys are preserved. Imported staff sign in again after migration. Once imported, settings and credentials come from SQLite. Remove the environment variable from normal startup and protect the original file as a secret.

### Manage companies and accounts in the browser

| Sign in | What you can manage |
| --- | --- |
| [Product administrator](http://127.0.0.1:3000/admin) | Create a company with its first administrator, invite additional administrators, rename or suspend a company, review platform activity and compare company totals. |
| [Company administrator](http://127.0.0.1:3000/staff) | Use the setup guide, manage locations, queues, counters and staff, operate the company's queues and review reports and activity for this company. |
| [Staff](http://127.0.0.1:3000/staff) | Serve visitors on assigned queues and open the matching public pages. |

**Find a company.** Open **Companies** and search by name or ID, or filter by status. Select a row to manage its administrators. Use **Company actions** next to **Add admin** to rename, suspend or resume the company. **All companies** returns to the filtered directory.

**Manage access.** The product administrator manages company administrators. Each company manages its own staff under **Staff**. The browser requires a full name and recovery email when adding or editing an account. Staff also need an employee ID and at least one assigned queue. Existing logins continue to work before these details are added. Edit contact details and queue access, revoke sessions, disable access temporarily, archive an account or restore access. Archiving preserves account history and reserves the username. Changing queue assignments ends current sessions. Suspension requires all waiting and active visits to be resolved. It signs out affected accounts and disables public intake and displays while existing private receipts retain their normal expiry.

**Recover access.** Reissue an invitation for an unactivated account. For an active account, issue a single-use password reset link valid for 30 minutes. Deliver manual links privately to the intended recipient after verifying their identity. Account holders choose their own passwords. Changing or resetting a password ends existing sessions. The profile also supports editing contact details with the current password and signing out on all devices.

**Email delivery is optional.** To enable invitations and self-service recovery via Resend, configure server-only `QUEUE_MAIL_KEY`, `QUEUE_MAIL_FROM` (a verified sender) and `QUEUE_ORIGIN` (the exact externally reachable HTTPS origin without a trailing slash). Restart the server and add a unique recovery email to each profile, including the product administrator. Without mail, administrators can hand off private links. The sole product administrator has no higher administrator to issue a reset, so store that password securely. Never put provider keys or setup links in source control.

**Activate an invitation.** The recipient opens the private link, sets a password and signs in at [Staff access](http://127.0.0.1:3000/staff). Links work once and expire after 24 hours. A loopback link only works on the server computer. Browser invitations use the current origin. Keep accounts separate by using different browser profiles when testing multiple roles. Setup secrets are stored as hashes in SQLite. Passwords use salted scrypt verifiers.

**Configure a company.** A company without active queues opens the **Setup guide**. An established company opens **Overview** on sign-in without a specific queue. Add a location, add its counters, then add a queue. Confirm the permanent queue ID before saving. Queue IDs are unique across the installation. Location IDs belong to a company and counter IDs belong to a location. Use up to 64 lowercase letters, digits and single separating hyphens. Selecting the same counter for two queues shares its occupancy and breaks. Select separate counters for independent service.

Use **Join QR** to print or copy the public link and **Public display** to open the board. For restricted entry, issue a temporary QR from the queue's staff dashboard. The public pages have no staff navigation. Visitors can still open a specific public queue or board without signing in. Private tickets require their full link. Staff can open only their assigned dashboards and company administrators can manage only their own company. New installations have no public demo queue. Use the links from settings for each queue.

Archive a queue to take it out of service and restore it to reuse its links. The server blocks archiving and prefix changes while visits are waiting, called or in service. Complete or transfer visits before detaching their counter. Locations and counters can be renamed and counters can be unassigned. These actions preserve historical records.

### Dashboards, reports and guides

- **Overview** charts tickets issued and completed today in the browser’s local time. It refreshes every minute while visible and supports manual refresh. Shared counters count once. Staff totals count distinct active staff assigned to enabled queues. Waiting, called and in-service counts are current, even for a historical report.
- **Reports** starts with the last seven days, including today. Select a date range or use **Custom dates** to set inclusive start and end dates. The picker under the chart shows a single interval without changing report totals. Filter by company at product level or by location and queue at company level. Export the filtered rows as CSV. Its time bounds are UTC and duration fields use seconds. Issued, called, deferred and resolved events use their own timestamps. Average wait runs from joining to the recorded call and average service from arrival to completion. Cancelled totals include visitors who left. Missing durations are excluded.
- **Activity log** lists the latest 500 events for the signed-in administrative scope, including access changes. Platform actions and company activity have separate histories.
- **Rename company** is available from the company administrator’s account menu in company settings. The name appears on visitor pages and printed QR tickets. All companies use the standard Virtual Queue design.
- **Wait estimates** use the latest 30 positive service durations in the past seven days, with at least five required. The range uses the lower and upper quartiles, tickets ahead and occupied open desks. A free desk with no wait shows under one minute. No estimate appears when paused, ended or without open desks. The join page also suppresses estimates when intake is closed or full.
- **[Help center](http://127.0.0.1:3000/help)** contains searchable, printable operating guides for signed-in named staff. Company administrators also receive setup, account and reporting guides. Anonymous visitors, local-key sessions and product administrators cannot fetch the guides.

### Optional operator commands

The browser handles normal account administration. The existing local operator commands remain available for automation using the same database. Run them from the repository root and use the same `QUEUE_DB` as the server. The default is `data/queue.sqlite`. Set `QUEUE_ORIGIN` to override the local origin for links printed by these commands. The examples below assume the listed queues already exist. Usernames are globally unique, start with a lowercase letter or digit and can also contain dots, hyphens and underscores, up to 64 characters.

| Command after `node backend/operator.js` | Effect |
| --- | --- |
| `company north "North Clinic" north.admin` | Create North Clinic and its first administrator. |
| `import` | Import the original `QUEUE_PILOT_CONFIG` once before configuring a database. |
| `admin north second.admin` | Add an administrator for all current and future queues in North Clinic. |
| `staff north alex north-general` | Create a staff account with one or more space-separated queue IDs and print its setup link. |
| `reissue alex` | Replace a pending setup link. The old link immediately stops working. |
| `assign alex north-general north-billing` | Replace the staff member's queue list and revoke existing sessions. |
| `disable alex` | Disable the account, cancel pending setup and revoke its sessions. |

New staff accounts belong to one company. Imported staff with explicit assignments across multiple companies retain those assignments. Replace those accounts with separate per-company accounts before changing access. Disable the old account after checking the replacements. Reissue applies only to pending accounts. Use the browser to issue a password reset for an activated account.

### Setup and settings API

- POST `/api/admin/bootstrap` with `{token,username,email,password}` to create the first product administrator. The browser requires the recovery email. Older API clients can omit it. The one-use token comes from the private local file. Sign in separately.
- POST `{}` to `/api/admin/platform` for the role-scoped revision, companies, accounts and mail availability. Send the current revision with changes. Product actions include `company`, `admin`, `rename`, `suspend` and `resume` with a company ID. Company administrators use `staff` and `assign` with queue IDs. Both manage their permitted accounts by username with `edit`, `disable`, `enable`, `archive`, `revoke`, `reissue` and `reset`. Refresh after a 409 conflict.
- POST `/api/staff/account` with an empty object for personal details, `profile` or `password` as the action with the current password to make changes, or `logoutAll` to revoke sessions. POST `/api/forgot` with an email for recovery. The response indicates mail availability without confirming account existence. The server only sends a reset link to the active account’s stored address. The endpoint limits requests to three per email in 15 minutes and twelve per client address per minute.
- POST `/api/admin/insights` with optional Unix seconds `start` (inclusive) and `end` (exclusive), up to 366 days, and applicable filters (`companyId` for product or `location`, `queue` for company). Returns totals, hourly or daily series and scoped rows.
- POST `{}` to `/api/admin/audit` for scoped activity or `/api/staff/help` for permitted guides.
- POST `/api/setup` with `{token,password}` from the setup link fragment. It returns `{username,role,companyId}`. Expired, replaced and consumed links return 410. Sign in separately.
- Login and profile responses include the role (`product`, `admin` or `staff`), company ID and accessible queue profiles. The server resolves permissions from the session on each protected request. Send the current username as `X-Staff-Username` with browser session requests.
- POST `{}` to `/api/admin/settings` to read `{company,revision,locations,counters,queues}`. Only company administrators can access it. The authenticated account determines the company.
- To save, POST `{action,revision,create,value}` to that endpoint with the last revision and the full item. Use `create: true` for new locations, counters or queues. The action is `company`, `location`, `counter` or `queue`. Each item contains `id` and `label`. Counters and queues include the location ID in `location`. Queues also carry `ticketPrefix`, `counters` (counter IDs), `capacity` and `returnSeconds` (nullable positive integers), and boolean `joinCodeRequired`, `allowJoinWhilePaused` and `enabled`.
- Saves return the updated snapshot. A conflicting revision returns 409. Reload and check current settings before resubmitting. The same edit retried at the immediately preceding revision succeeds if the item already matches. Changes to capacity on the staff dashboard also advance the company revision.

### Local demo with a staff key

For an isolated demo database with the original main queue, enter a long random staff key from your password manager (at least 16 ASCII characters). Keep it for staff sign-in.

```bash
npm ci
export QUEUE_DB=data/demo.sqlite
read -rsp 'Staff key: ' STAFF_KEY
echo
export STAFF_KEY
npm start
```

Open [the visitor page](http://127.0.0.1:3000/) and [staff access](http://127.0.0.1:3000/staff) in separate browser profiles or normal and private windows. Use the local key with an empty username for the demo. Open [the public display](http://127.0.0.1:3000/display) for the join QR and called numbers. Stop with Ctrl+C. Set `PORT` to change the loopback port.

### Using the staff dashboard

- Select a branch or search by branch or queue name. The picker shows live waiting counts and entry status. The browser remembers the queue ID and checks it against the next sign-in’s authorized queues. An authorized `?q=` link takes priority. A single-queue account shows its location directly.
- Select the counter name on the blue ticket to see current visits, closures and breaks. Use its pause shortcut for a manual break. Open **Counter actions → Counter settings** for a reason, timed break, closure or reopening. Changes affect every queue sharing that physical counter. The dashboard asks before taking the last open counter offline.
- The desktop list adjusts its page size to the available height. Smaller devices and enlarged text can scroll to keep controls accessible.
- Under **Service controls**, open **Waiting capacity** and set the maximum number of people waiting. Leave the field blank for unlimited entry. At capacity, new online joins and walk-ins stop until a waiting place opens. Reducing the limit keeps all existing tickets.
- Use **Pause queue** for a temporary break. The pause button on the blue ticket affects just that counter. **Stop accepting visitors** lets staff finish the line. Once all visits are resolved, select **End service**. Select **Reopen service** when ready, or **Reopen intake** to resume entry before ending service.
- **Add walk-in** opens the private ticket immediately. Copy the link, print the QR or give the visitor the ticket number. Reopen a waiting walk-in from its row menu or use the link for the most recent waiting walk-in matching the current filters at the foot of the list. These sharing links stay in memory in the staff tab. They clear on sign-out, reload or a queue change. Staff cannot retrieve another session’s private links.
- Choose **Print QR** after adding a walk-in to print a numbered ticket with its private tracking QR. **Join QR → Print QR** prints a public joining card instead. Short-lived joining cards include the expiry time. The button becomes available when the QR has loaded.
- Filter the list by source or search by ticket number. The row menu shows the position in the full queue and offers **Defer once** and **Remove ticket**. Both require confirmation.
- For a called ticket, use the scan button or open **Counter actions** and choose **Verify arrival**. Scan the QR and confirm the code, enter the eight digits, or mark arrival manually. The menu also offers recall, missed turns, transfer, counter settings and cancellation. Once service starts, the card shows elapsed service time and **Complete visit**.
- To move a called or in-service ticket, open the blue ticket’s three-dot menu, select **Transfer ticket**, choose an available counter and confirm. The visitor ticket and public display update on their next refresh. Your dashboard stays at the original counter, which is now free. The counter name dropdown only changes your view.
- Open the profile for account details and **Sign out**. Visitor and public display links open in separate tabs so the staff session stays open. **Fullscreen** on the public display hides navigation.

### Legacy pilot import format

For a one-time import, set `QUEUE_PILOT_CONFIG` to JSON with `queues` and `staff` arrays. Use the local demo key for a quick rehearsal or omit it when provisioning individual accounts. Queue IDs are unique across the installation. The `main` queue belongs to the original demo location so upgrading cannot reassign old tickets to a different company. Other queue IDs can use their own company and location.

```bash
read -rsp 'Pilot operator password: ' PILOT_OPERATOR_PASSWORD
echo
export PILOT_OPERATOR_PASSWORD
QUEUE_PILOT_CONFIG="$(node --input-type=module <<'JS'
const config = {
  queues: [{
    id: 'main', company: 'demo-company', location: 'demo-location',
    locationLabel: 'Demo location', label: 'General service',
    ticketPrefix: 'A', joinCodeRequired: false, allowJoinWhilePaused: false, returnSeconds: 180,
    counters: [{id:'counter-1', label:'Counter 1'}, {id:'counter-2', label:'Counter 2'}]
  }],
  staff: [{username:'operator', password:process.env.PILOT_OPERATOR_PASSWORD, queues:['main']}]
}
console.log(JSON.stringify(config))
JS
)" npm start
unset PILOT_OPERATOR_PASSWORD
```

Set `ticketPrefix` to one uppercase letter from `A` to `Z` for each queue. The default is `A`. Change the prefix in Company settings between service periods. New tickets use the new prefix immediately. Existing receipts retain the issued prefix. Queue snapshots and staff queue profiles expose `ticketPrefix`. Compact responses may omit the default `A`. Numeric ticket fields, links and ordering remain the same.

Use a unique operator password of at least 16 characters. Supply configuration through the deployment's secret store and keep it out of Git. Set `joinCodeRequired` for a queue that uses staff-issued short-lived links. With that setting, staff select **Create join QR** on the dashboard. Issuing a code replaces the previous one for the queue. For unrestricted queues, **Join QR** shows the reusable link and offers **Create short-lived join QR**.

Each queue can set `allowJoinWhilePaused: true` to keep accepting visitors during counter breaks. This requires at least one paused counter and never overrides a manual queue pause, closure or capacity limit. Set `returnSeconds` from 1 to 86400 to override `RETURN_WINDOW_SECONDS` for new calls and recalls in that queue. Supplying neither option keeps the default break policy and global return window.

### Database setup and migration

Startup applies the SQL migrations under `backend/database/migrations/` in a transaction. Version 14 adds reporting indexes and live update triggers. Version 13 adds account profiles, suspension, reset tokens and audit history. Version 12 adds the product administrator role and one-time initial setup while retaining company accounts and assignments. Versions 10 and 11 add database-backed accounts, setup links, queue prefixes, company settings revisions and ticket prefix history. Follow the existing pilot instructions above to import the original configuration. Schema version 9 adds display announcements and a queue-local revision for live playback. Existing visits retain their state and do not generate announcements on upgrade. Schema version 8 adds queue policies, counter closures, break details and revisions. It preserves existing tickets, pauses and queue limits. Schema version 7 adds queue revision counters and triggers for live updates. It preserves existing ticket numbers, links, counters and intake settings. Version 6 adds queue intake settings to version 5. Existing queues default to open intake with unlimited waiting capacity. Pause settings are unchanged. The separate P2 branch uses different migrations with overlapping version numbers. Keep its database separate.

Schema version 5 adds the `ticket_transfers` history table. It stores each move’s ticket, queue, source, destination, time, hashed request ID and operator username (null for local-key access). Existing ticket rows are unchanged.

Schema version 4 adds a nullable ticket join time and an index for walk-in totals. Tickets from older versions retain their numbers, order, status and recovery links. Older rows show a dash for unknown join and wait times and do not count toward the new walk-in total. No timestamps are estimated.

The version 3 migration keeps the original tickets in `main`. An active visit from version 2 is assigned to Counter 1. Staff can mark its arrival manually or recall it to issue an arrival QR. Walk-ins created before the upgrade keep their staff-assisted path. Calls from the old schema become **Previous ticket closed** because that schema could not show whether service took place. Back up an existing SQLite file with the server stopped before upgrading. To rehearse recovery, copy that backup to a separate file and start with `QUEUE_DB` pointing at the copy and equivalent pilot configuration. Verify that waiting tickets, an active assignment and a completed ticket still open. The default file is `data/queue.sqlite`. Set `QUEUE_DB=data/demo.sqlite` to use a separate file. The server rejects databases from a newer schema.

### Counter and recovery policy

- Each counter handles one active visit. Staff select a counter, call the next ticket and resolve the visit. Deferral moves a waiting ticket to the tail once. Leaving removes it from the waiting line.
- Pausing a queue blocks new joins, walk-ins and calls. Pausing one counter blocks calls and incoming transfers there. Staff may transfer an existing visit out of a paused counter or move it during a queue pause. Staff can resolve a visit already in progress. Visitors can still track or leave their tickets.
- Arrival codes are separate from private ticket links. Staff scan the arrival QR or type the short code, with a staff-assisted arrival action available. The code verifies ticket possession. A venue can apply its own identity policy.
- `RETURN_WINDOW_SECONDS` defaults to 180. Staff can recall once to restart the window, or mark a turn missed after the deadline. Staff can still record a late arrival while the ticket is active. Verify these local defaults with counter staff before a pilot.
- Reopening a ticket reads the existing visit. A new join uses a separate action, and a failed join response retains its retry key. A resolved ticket link shows its outcome for 24 hours, then returns 410. The database retains the row and its hashed key so retries cannot create a replacement ticket.


### Verify the workflow

1. Open the public display and follow the entry QR to the visitor page. Join explicitly.
2. Add a walk-in on the staff dashboard. Open its share link in a separate browser session and verify the same ticket number and position.
3. Call one ticket at each counter. Compare counter destinations on both private tickets and the public display.
4. Verify an arrival code at its assigned counter and complete that visit. Confirm the shift total. Try the manual entry path when the camera is unavailable.
5. With one counter free, transfer a called ticket there. Check the new destination on the public display and visitor ticket. Verify the original code at the new counter, transfer back during service and complete the visit.
6. Set the waiting limit to one. Verify that a second visitor cannot join until the first is called. Stop accepting visitors and finish the remaining visits. End service, reopen and clear the limit. Check that the original ticket link still works.
7. Use a new waiting ticket to test deferral and leaving. Pause and resume the queue. With configured accounts, check that an operator cannot open a different company's queue.

```bash
npm test
npx playwright install chromium --only-shell
npm run test:browser
```

Tests start temporary loopback servers with generated credentials and isolated SQLite files. The HTTP tests check that application pages are available and backend files stay private. The API suite races requests across two Node processes and reopens the database after restart. The browser suite uses isolated Chromium contexts and exercises failed refreshes, session expiry, offline recovery, restart and fallback polling. Run `node test/traffic-browser.js` for just the four-screen idle request check. GitHub Actions runs both suites on pull requests, pushes to main and version tags. Both commands passed locally. See the [Evidence Pack](docs/codex-evidence.md) for results.

### Boundaries

- The public view shows called ticket numbers and counter destinations. The queue has no automatic daily reset.
- A random private link is a bearer credential. Keep the entire fragment after `#`. The browser remembers a ticket in local storage and the database stores a hash of the key. Use a personal browser. Clearing storage or using another device without the link can create a second ticket. There is no identity-based recovery.
- This milestone runs locally with SQLite on one host. The server binds to loopback. Phone-to-server QR trials need a phone-reachable HTTPS deployment, and camera scanning needs a secure browser context. Use synthetic data for the local pilot. PostgreSQL, managed identity, and a hosted deployment remain separate release work.

## Contributing

Follow the [commit message convention](CONTRIBUTING.md#commit-messages) when committing changes.

## Build with Codex

The submission includes a public repository with commit history and AGENTS.md, a [Codex Evidence Pack](docs/codex-evidence.md), and a live URL or runnable release. The goal for the pilot is to measure time spent standing at the counter, missed turns, and staff effort.
