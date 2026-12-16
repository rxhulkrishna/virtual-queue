# Virtual Queue

Virtual Queue puts self-service visitors and staff-assisted walk-ins in one first-in, first-out line. The working local milestone supports one counter, live ticket tracking, private recovery and a complete staff-assisted visit across browser sessions.

## Architecture

The frontend and backend live in one repository. One Node process serves both on the same origin, so local development needs one command and no cross-origin configuration. Browser code communicates with the backend through JSON over HTTP.

### Where to make changes

| Path | Responsibility |
| --- | --- |
| `frontend/index.html`, `frontend/styles/`, `frontend/assets/` | Accessible page markup, CSS and illustrations |
| `frontend/src/app.js` and `frontend/src/pages/` | Map URLs to pages. Each page handles user actions and its own screen state. |
| `frontend/src/components/` | Render queue statistics and the waiting list from data passed by a page. |
| `frontend/src/api/` and `frontend/src/config/` | Send requests and define public API, polling and timeout settings. |
| `frontend/src/shared/` | Format ticket numbers, generate keys and coordinate polling with user actions. |
| `backend/server.js` and `backend/config/` | Load environment settings, connect dependencies and start HTTP on loopback. |
| `backend/http/` | Serve allowlisted frontend files, authenticate operators, validate requests and translate errors. |
| `backend/services/` | Apply queue rules and choose read or write transactions. |
| `backend/repositories/` | Run parameterized ticket queries and SQLite transactions. |
| `backend/database/` | Apply ordered SQL migrations and track the schema version. |
| `test/` | Test HTTP access, migrations, concurrent requests and complete browser workflows with temporary databases. |
| `docs/` | Keep the feature roadmap and contest evidence. |

For example, **Call next** sends the ticket number currently at the head of the staff list. The route verifies staff access. The queue service checks that number against the database inside a write transaction. A repeat call for the same number returns the original ID and leaves the next visitor waiting.

### API contract

All routes accept JSON POST requests with `Content-Type: application/json`. Staff routes also require `Authorization: Bearer <staff key>`. A ticket key is 32 random bytes encoded as 64 lowercase hexadecimal characters. Send it only in the request body. IDs are integers rendered as A001, A002 and so on.

| Route | Body fields | Response |
| --- | --- | --- |
| `/api/queue` | Empty object | Waiting count and active public number, or null |
| `/api/join` | `key` | New or existing visitor ticket with ID, status, number ahead and current call |
| `/api/ticket` | `key` | Matching visitor ticket without creating one. Returns 404 for an unknown key or 410 for an expired receipt. |
| `/api/staff/queue` | Empty object | Active visit details and ordered waiting IDs with entry source |
| `/api/staff/walk-in` | `key` | Walk-in ID, reusable on retry with the same key |
| `/api/staff/call` | `head` | Called ticket ID. Returns 409 if a different ticket is active or the head changed. |
| `/api/staff/visit` | `id`, `action` | Ticket ID for `arrive`, `recall`, `completed`, `missed` or `cancelled`. Invalid transitions return 409. |

### Technology recommendations

Keep the current stack for the single-counter demo. The following upgrades are recommendations for later milestones. None are required to run this checkout.

| Layer | In use | Recommended next step and trigger |
| --- | --- | --- |
| Frontend | HTML, CSS, JavaScript modules | Adopt React with TypeScript and [Vite](https://vite.dev/guide/) when arrival, deferral and display screens need shared components. |
| Backend | Node.js HTTP and JavaScript | Use TypeScript and [Fastify route schemas](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) as the API grows. Keep the queue service independent of the web framework. |
| Data | SQLite on local disk | Choose managed PostgreSQL before running multiple app hosts. Use [row locks](https://www.postgresql.org/docs/current/explicit-locking.html) on a venue queue inside transactions and test simultaneous calls again. |
| Staff identity | One local staff key | Before a public pilot, add individual accounts with [Supabase Auth](https://supabase.com/docs/guides/auth). Verify identity and venue membership on the backend for every staff action. |
| Verification | Node test runner and Playwright | Keep both suites and run them in CI on pull requests. Add cross-venue access tests before enabling another venue. |

## Planned release scope

The [prioritized roadmap](docs/roadmap.md) pairs each proposal with UI changes, backend rules and acceptance checks. The following list describes the target release, including capabilities already in the local demo.

- Visitor view with live position, a private tracking link, leave and one deferral.
- Protected staff dashboard with walk-in entry, call, arrival, completion, cancellation, and pause controls.
- Public counter display with the current join QR and public ticket numbers.
- Short-lived join and arrival QR codes, optional venue-configured location verification, and staff-assisted fallbacks.
- A deployed HTTPS app and a tagged GitHub release with reproducible local setup and seed data.

## Run the app

Use Node.js 24.15 or later and a current Chromium browser. The server uses Node HTTP and built-in SQLite. Playwright is the only direct development dependency. This keeps the single-counter demo local without requiring hosted accounts, Next.js or Supabase.

In Bash, from the repository root, enter a long random staff key from your password manager (at least 16 ASCII characters). Keep it for staff sign-in.

```bash
npm ci
read -rsp 'Staff key: ' STAFF_KEY
echo
export STAFF_KEY
npm start
```

Open [the visitor page](http://127.0.0.1:3000/) and [staff access](http://127.0.0.1:3000/staff) in separate browser profiles or normal and private windows. Staff enter the same key. Reloading the dashboard signs staff out. Stop with Ctrl+C. Set `PORT` to change the loopback port.

### Database setup and migration

Startup applies the SQL migrations under `backend/database/migrations/` in a transaction. Schema version 2 preserves ticket numbers, join keys and waiting order. Calls from the old schema become **Previous ticket closed** because that schema could not show whether service took place. Back up an existing SQLite file with the server stopped before upgrading. The default file is `data/queue.sqlite`. Set `QUEUE_DB=data/demo.sqlite` to use a separate file. The server rejects databases from a newer schema.

### Counter and recovery policy

- The counter handles one active visit at a time. Staff call the first waiting ticket, mark arrival, then complete or cancel it before calling another.
- `RETURN_WINDOW_SECONDS` defaults to 180. Staff can recall once to restart the window, or mark a turn missed after the deadline. Staff can still record a late arrival while the ticket is active. Verify these local defaults with counter staff before a pilot.
- Reopening a ticket reads the existing visit. A new join uses a separate action, and a failed join response retains its retry key. A resolved ticket link shows its outcome for 24 hours, then returns 410. The database retains the row and its hashed key so retries cannot create a replacement ticket.


### Verify the workflow

1. On an empty queue, select **Join queue** and copy A001’s private link. Close the visitor window.
2. On the dashboard, add a walk-in. Give the person A002 verbally or on paper and announce their number when called. No phone, camera or location is required.
3. Open the full copied link in a fresh browser session. A001 should still be next with zero ahead. Staff should see two waiting.
4. Call A001. Reload the private link and confirm the same number and called status. Call next stays disabled. Mark A001 arrived, then complete it. A001 shows a completion receipt and staff can call A002.
5. Call A002 and confirm the cancellation prompt, or wait for the return window and mark it missed. The active ticket clears.

```bash
npm test
npx playwright install chromium --only-shell
npm run test:browser
```

Tests start temporary loopback servers with generated credentials and isolated SQLite files. The HTTP tests check that application pages are available and backend files stay private. The API suite races requests across two Node processes and reopens the database after restart. The browser suite uses isolated Chromium contexts and simulates a failed dashboard refresh. Both commands passed locally. See the [Evidence Pack](docs/codex-evidence.md) for results.

### Boundaries

- Screens poll every 1.5 seconds. The public view shows the active public ticket number and waiting count. The queue has no automatic daily reset.
- A random private link is a bearer credential. Keep the entire fragment after `#`. The browser remembers a ticket in local storage and the database stores a hash of the key. Use a personal browser. Clearing storage or using another device without the link can create a second ticket. There is no identity-based recovery.
- This is a local prototype with one shared staff key and one venue. It has no public deployment, abuse controls, individual staff accounts, or on-site QR enforcement. Use only synthetic data. The remaining release scope above is future work.

## Build with Codex

The submission includes a public repository with commit history and AGENTS.md, a [Codex Evidence Pack](docs/codex-evidence.md), and a live URL or runnable release. The goal for the pilot is to measure time spent standing at the counter, missed turns, and staff effort.
