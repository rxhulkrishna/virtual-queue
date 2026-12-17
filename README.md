# Virtual Queue

Virtual Queue puts self-service visitors and staff-assisted walk-ins in one first-in, first-out line. The local pilot supports a shared queue across two counters, private visitor and walk-in tracking, QR entry and arrival, and staff access scoped to configured queues.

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

**Call next** reserves an available counter and assigns the earliest waiting ticket in one database transaction. The request key makes retries return the original assignment. Ticket numbers restart per queue and staff actions use internal IDs.

### API contract

Use JSON POST requests. Queue-aware routes accept a `queue` slug and default to `main`. Staff counter actions accept a `counter` slug and default to `counter-1`. Staff routes other than login require a bearer session token or the local demo key. Ticket keys are 32 random bytes encoded as 64 lowercase hexadecimal characters. Keep ticket keys, arrival codes and passwords in request bodies.

| Route | Purpose |
| --- | --- |
| `/api/display`, `/api/queue` | Public queue summary, pause state and public called numbers with destinations. The legacy summary exposes one current number. |
| `/api/join`, `/api/ticket` | Join with a retry key and optional venue join code, or open an existing private ticket. |
| `/api/ticket/action` | Leave while waiting, or defer once to the end of the queue. |
| `/api/staff/login`, `/api/staff/logout`, `/api/staff/profile` | Start or end a staff session and list accessible queues. |
| `/api/staff/queue`, `/api/staff/walk-in` | Load scoped staff controls and create a walk-in that can be shared privately. |
| `/api/staff/call`, `/api/staff/visit`, `/api/staff/check-in` | Assign the next ticket, update a visit or verify an arrival code. |
| `/api/staff/pause`, `/api/staff/join-code`, `/api/staff/metrics` | Manage interruptions and short-lived entry, and read totals for a time window. |
| `/api/qr` | Generate the QR matrix for a link or code. The browser renders and scans locally. |

### Technology recommendations

The pilot uses the current stack on a single host. The following upgrades are recommendations for later milestones. None are required to run this checkout.

| Layer | In use | Recommended next step and trigger |
| --- | --- | --- |
| Frontend | HTML, CSS, JavaScript modules | Adopt React with TypeScript and [Vite](https://vite.dev/guide/) when arrival, deferral and display screens need shared components. |
| Backend | Node.js HTTP and JavaScript | Use TypeScript and [Fastify route schemas](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) as the API grows. Keep the queue service independent of the web framework. |
| Data | SQLite on local disk | Choose managed PostgreSQL before running multiple app hosts. Use [row locks](https://www.postgresql.org/docs/current/explicit-locking.html) on a venue queue inside transactions and test simultaneous calls again. |
| Staff identity | Configured individual accounts and expiring sessions, with a local demo key | Evaluate managed identity such as [Supabase Auth](https://supabase.com/docs/guides/auth) before a broader rollout. Preserve queue-scoped authorization. |
| Verification | Node test runner and Playwright | Keep both suites and run them in CI on pull requests. Add cross-venue access tests before enabling another venue. |

## Planned release scope

The [prioritized roadmap](docs/roadmap.md) pairs each proposal with UI changes, backend rules and acceptance checks. The following list describes the target release, including capabilities already in the local demo.

- Visitor view with live position, a private tracking link, leave and one deferral.
- Protected staff dashboard with walk-in entry, call, arrival, completion, cancellation, and pause controls.
- Public counter display with the current join QR and public ticket numbers.
- Short-lived join and arrival QR codes, optional venue-configured location verification, and staff-assisted fallbacks.
- A deployed HTTPS app and a tagged GitHub release with reproducible local setup and seed data.

## Run the app

Use Node.js 24.15 or later and a current Chromium browser. The server uses Node HTTP and built-in SQLite. The QR packages encode and scan locally. Playwright is used for automated browser checks.

In Bash, from the repository root, enter a long random staff key from your password manager (at least 16 ASCII characters). Keep it for staff sign-in.

```bash
npm ci
read -rsp 'Staff key: ' STAFF_KEY
echo
export STAFF_KEY
npm start
```

Open [the visitor page](http://127.0.0.1:3000/) and [staff access](http://127.0.0.1:3000/staff) in separate browser profiles or normal and private windows. Use the local key with an empty username for the demo. Open [the public display](http://127.0.0.1:3000/display) for the join QR and called numbers. Stop with Ctrl+C. Set `PORT` to change the loopback port.

### Configure pilot accounts and locations

Set `QUEUE_PILOT_CONFIG` to JSON with `queues` and `staff` arrays. Use the local demo key for a quick rehearsal or omit it when provisioning individual accounts. Queue IDs are unique across the installation. The `main` queue belongs to the original demo location so upgrading cannot reassign old tickets to a different company. Other queue IDs can use their own company and location.

```bash
read -rsp 'Pilot operator password: ' PILOT_OPERATOR_PASSWORD
echo
export PILOT_OPERATOR_PASSWORD
QUEUE_PILOT_CONFIG="$(node --input-type=module <<'JS'
const config = {
  queues: [{
    id: 'main', company: 'demo-company', location: 'demo-location',
    locationLabel: 'Demo location', label: 'General service',
    joinCodeRequired: false,
    counters: [{id:'counter-1', label:'Counter 1'}, {id:'counter-2', label:'Counter 2'}]
  }],
  staff: [{username:'operator', password:process.env.PILOT_OPERATOR_PASSWORD, queues:['main']}]
}
console.log(JSON.stringify(config))
JS
)" npm start
unset PILOT_OPERATOR_PASSWORD
```

Use a unique operator password of at least 16 characters. Supply configuration through the deployment's secret store and keep it out of Git. Set `joinCodeRequired` for a queue that uses staff-issued short-lived links. With that setting, staff share an entry QR from **Entry & handoff**.

### Database setup and migration

Startup applies the SQL migrations under `backend/database/migrations/` in a transaction. Schema version 3 keeps existing ticket numbers, keys and order in `main`. An active visit from version 2 is assigned to Counter 1. Staff can mark its arrival manually or recall it to issue an arrival QR. Walk-ins created before the upgrade keep their staff-assisted path. Calls from the old schema become **Previous ticket closed** because that schema could not show whether service took place. Back up an existing SQLite file with the server stopped before upgrading. To rehearse recovery, copy that backup to a separate file and start with `QUEUE_DB` pointing at the copy and equivalent pilot configuration. Verify that waiting tickets, an active assignment and a completed ticket still open. The default file is `data/queue.sqlite`. Set `QUEUE_DB=data/demo.sqlite` to use a separate file. The server rejects databases from a newer schema.

### Counter and recovery policy

- Each counter handles one active visit. Staff select a counter, call the next ticket and resolve the visit. Deferral moves a waiting ticket to the tail once. Leaving removes it from the waiting line.
- Pausing a queue blocks new joins, walk-ins and calls. Pausing one counter blocks calls at that counter only. Staff can resolve a visit already in progress. Visitors can still track or leave their tickets.
- Arrival codes are separate from private ticket links. Staff scan the arrival QR or type the short code, with a staff-assisted arrival action available. The code verifies ticket possession. A venue can apply its own identity policy.
- `RETURN_WINDOW_SECONDS` defaults to 180. Staff can recall once to restart the window, or mark a turn missed after the deadline. Staff can still record a late arrival while the ticket is active. Verify these local defaults with counter staff before a pilot.
- Reopening a ticket reads the existing visit. A new join uses a separate action, and a failed join response retains its retry key. A resolved ticket link shows its outcome for 24 hours, then returns 410. The database retains the row and its hashed key so retries cannot create a replacement ticket.


### Verify the workflow

1. Open the public display and follow the entry QR to the preview page. Join explicitly.
2. Add a walk-in on the staff dashboard. Open its share link in a separate browser session and verify the same ticket number and position.
3. Call one ticket at each counter. Compare counter destinations on both private tickets and the public display.
4. Verify an arrival code at its assigned counter and complete that visit. Confirm the shift total. Try the manual entry path when the camera is unavailable.
5. Use a new waiting ticket to test deferral and leaving. Pause and resume the queue. With configured accounts, check that an operator cannot open a different company's queue.

```bash
npm test
npx playwright install chromium --only-shell
npm run test:browser
```

Tests start temporary loopback servers with generated credentials and isolated SQLite files. The HTTP tests check that application pages are available and backend files stay private. The API suite races requests across two Node processes and reopens the database after restart. The browser suite uses isolated Chromium contexts and simulates a failed dashboard refresh. Both commands passed locally. See the [Evidence Pack](docs/codex-evidence.md) for results.

### Boundaries

- Screens poll every 1.5 seconds. The public view shows called ticket numbers and counter destinations. The queue has no automatic daily reset.
- A random private link is a bearer credential. Keep the entire fragment after `#`. The browser remembers a ticket in local storage and the database stores a hash of the key. Use a personal browser. Clearing storage or using another device without the link can create a second ticket. There is no identity-based recovery.
- This milestone runs locally with SQLite on one host. The server binds to loopback. Phone-to-server QR trials need a phone-reachable HTTPS deployment, and camera scanning needs a secure browser context. Use synthetic data for the local pilot. PostgreSQL, managed identity, and a hosted deployment remain separate release work.

## Contributing

Follow the [commit message convention](CONTRIBUTING.md#commit-messages) when committing changes.

## Build with Codex

The submission includes a public repository with commit history and AGENTS.md, a [Codex Evidence Pack](docs/codex-evidence.md), and a live URL or runnable release. The goal for the pilot is to measure time spent standing at the counter, missed turns, and staff effort.
