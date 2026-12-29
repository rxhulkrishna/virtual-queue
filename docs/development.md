# Development and API reference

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
| `docs/` | Keep operating guides, release notes and verification records. |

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

## Staff sessions

Staff who sign in with a username and password stay signed in when they refresh the dashboard. The session expires eight hours after sign-in. **Sign out** revokes it for all tabs sharing the cookie. If the connection fails during sign-out, the dashboard keeps the session open and lets staff retry. The local demo key with an empty username stays in the current tab’s memory and requires sign-in again after a reload.

For browser sign-in, send `sessionCookie: true` in the JSON body to `/api/staff/login`. The response includes the username, expiry and queue access. The session credential travels in an `HttpOnly`, `SameSite=Strict` cookie scoped to `/api`. Cookie-authenticated staff requests require a matching origin. Use HTTPS for hosted access and preserve the public Host header through the reverse proxy. Local HTTP is supported on loopback. Restore the browser session using `/api/staff/profile` and clear it through `/api/staff/logout`. The dashboard sends the signed-in username in `X-Staff-Username` with subsequent staff requests. If a different operator signs in using the same browser, old dashboard tabs cannot act under the new account. API clients that omit `sessionCookie` can still use the returned bearer token.

## Setup and settings API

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
