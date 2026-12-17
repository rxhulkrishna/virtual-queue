# Virtual Queue

Virtual Queue puts self-service visitors and staff-assisted walk-ins in first-in, first-out service queues. The local pilot supports shared counters, private tickets, QR entry and arrival, venue-scoped staff access, and company setup for designated admins.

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

Use JSON POST requests. Queue-aware routes accept a `queue` slug and default to `main`. Staff counter actions accept a `counter` slug and default to the queue's first counter where a counter is optional. Staff routes except login and invite activation require a bearer session token or the local demo key. Company setup requires a company admin's session. Ticket keys are 32 random bytes encoded as 64 lowercase hexadecimal characters. Keep ticket keys, arrival codes and passwords in request bodies.

| Route | Purpose |
| --- | --- |
| `/api/display`, `/api/queue` | Public queue summary, entry availability and public called numbers with destinations. The legacy summary exposes one current number. |
| `/api/join`, `/api/ticket` | Join with a retry key and any required venue code or browser location, or open an existing private ticket with its wait estimate when available. |
| `/api/ticket/action`, `/api/ticket/push` | Leave, defer once, or opt into call alerts for a private ticket. Send `subscription: null` to opt out. |
| `/api/staff/login`, `/api/staff/logout`, `/api/staff/profile` | Start or end a staff session and list accessible queues. |
| `/api/staff/queue`, `/api/staff/walk-in` | Load scoped staff controls and create a walk-in that can be shared privately. |
| `/api/staff/intake` | Close intake, end an empty service, reopen it, or set a waiting capacity. Supply the last `intake.revision`. |
| `/api/staff/walk-in/reissue` | Replace an open walk-in's private link using the ticket ID, last `trackingVersion`, a new key and confirmation that staff verified the visitor's claim. |
| `/api/staff/call`, `/api/staff/visit`, `/api/staff/check-in` | Assign the next ticket, update a visit or verify an arrival code. |
| `/api/staff/transfer` | Move an active visit to an available counter in the same service queue. Use a retry key for the same transfer. |
| `/api/staff/pause`, `/api/staff/join-code`, `/api/staff/metrics` | Manage interruptions and short-lived entry, and read totals for a time window. |
| `/api/staff/company`, `/api/staff/company/queue` | List the admin's company queues and provision a service queue with eligible counters. |
| `/api/staff/company/invite`, `/api/staff/activate` | Invite a scoped operator and redeem the expiring one-time invitation for a password. |
| `/api/qr` | Generate the QR matrix for a link or code. The browser renders and scans locally. |

### Technology recommendations

The pilot uses the current stack on a single host. The following upgrades are recommendations for later milestones. None are required to run this checkout.

| Layer | In use | Recommended next step and trigger |
| --- | --- | --- |
| Frontend | HTML, CSS, JavaScript modules | Adopt React with TypeScript and [Vite](https://vite.dev/guide/) when arrival, deferral and display screens need shared components. |
| Backend | Node.js HTTP and JavaScript | Use TypeScript and [Fastify route schemas](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) as the API grows. Keep the queue service independent of the web framework. |
| Data | SQLite on local disk | Choose managed PostgreSQL before running multiple app hosts. Use [row locks](https://www.postgresql.org/docs/current/explicit-locking.html) on a venue queue inside transactions and test simultaneous calls again. |
| Staff identity | Configured administrators, invited operators and expiring sessions, with a local demo key | Evaluate managed identity such as [Supabase Auth](https://supabase.com/docs/guides/auth) before a broader rollout. Preserve queue-scoped authorization. |
| Verification | Node test runner, Playwright and a GitHub Actions workflow | Run the workflow in GitHub and rehearse a phone-reachable HTTPS deployment before a venue pilot. |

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

Use **Visitor**, **Public display**, and **Staff** in the header to switch views for the selected queue. After signing in, **Sign out** appears beside the staff dashboard heading.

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

Use a unique operator password of at least 16 characters. Supply configuration through the deployment's secret store and keep it out of Git. Set `joinCodeRequired` for a queue that uses staff-issued short-lived links. With that setting, select **Create temporary join QR** on the staff dashboard. Creating a new code replaces the old one. Use **Preview entry sign** for a reusable QR where the queue permits it.

To bootstrap a company admin, add `adminCompany: 'demo-company'` to a configured staff entry whose assigned queues all belong to that company. Sign in with that account and open **Company setup**. The admin can create a service queue, choose which counters serve it, and copy a 24-hour invitation for an operator assigned to selected queues. Share the link privately so the operator can choose a password. These additions survive server restarts. Bootstrap admin roles from trusted configuration. Queue edits, account management and hosted tenant onboarding are outside this setup flow.

To require a browser location for self-service entry, optionally set `geofence: { latitude, longitude, radiusMeters }` on a configured queue. The radius must be greater than zero and at most 10,000 metres. Visitors choose whether to share location when they join. The server checks the reading and its reported accuracy without storing coordinates. Staff-assisted walk-ins and private ticket recovery remain available.

### Call alerts

Visitors can opt in on their private ticket and turn alerts off there. Configure `VAPID_SUBJECT` with an HTTPS contact or `mailto:` address, and set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` from the same generated pair to enable Web Push on supported browsers. Keep the private key in the deployment's secret store. For local verification use generated keys and synthetic tickets. Without Web Push, supported desktop browsers can show an alert while the ticket tab remains open. Keep the public display and verbal calls available during a pilot.

### Database setup and migration

Startup applies the SQL migrations under `backend/database/migrations/` in a transaction. Schema version 6 adds intake, waiting capacity, temporary alert subscriptions and company setup. It keeps existing ticket numbers, keys and order. An active visit from version 2 is assigned to Counter 1, where staff can record arrival manually or recall it to issue an arrival QR. Earlier calls from a schema that could not track outcomes appear as **Previous ticket closed**. Back up an existing SQLite file with the server stopped before upgrading. To rehearse recovery, start with `QUEUE_DB` pointing at a copy and use equivalent pilot configuration. The default file is `data/queue.sqlite`. Set `QUEUE_DB=data/demo.sqlite` to use a separate file. The server rejects databases from a newer schema.

### Counter and recovery policy

- Each counter handles one active visit. Staff select a counter, call the next ticket and resolve the visit. Deferral moves a waiting ticket to the tail once. Leaving removes it from the waiting line.
- Use **Waiting capacity** under **Queue intake** to set a limit or leave it unlimited. Closing intake stops new joins and walk-ins while allowing staff to serve existing tickets. End service after all visits finish. Reopening restores intake without changing pause settings.
- **Transfer ticket** moves the existing visit to a free counter that serves the same queue. A called ticket gets a new return window and arrival code. **Replace tracking link** is available for open walk-ins after staff verify the visitor's claim under the venue's procedure. The old private link stops working and the ticket keeps its number and place.
- Pausing a queue blocks new joins, walk-ins and calls. Pausing one counter blocks calls at that counter only. Staff can resolve a visit already in progress. Visitors can still track or leave their tickets.
- Arrival codes are separate from private ticket links. Staff scan the arrival QR or type the short code, with a staff-assisted arrival action available. The code verifies ticket possession. A venue can apply its own identity policy.
- `RETURN_WINDOW_SECONDS` defaults to 180. Staff can recall once to restart the window, or mark a turn missed after the deadline. Staff can still record a late arrival while the ticket is active. Verify these local defaults with counter staff before a pilot.
- **Reopen my ticket** reads the existing visit. **Join again** returns to the queue entry screen so the visitor can confirm a new join. An unconfirmed join keeps its retry key. When a previously loaded queue or ticket loses its connection, the screen shows when it was last checked.
- A resolved ticket link shows its outcome for 24 hours, including after the venue retires its queue, then returns 410. Retired queues are unavailable for public display and new joins. The database retains the row and its hashed key so retries cannot create a replacement ticket.
- Wait estimates use recent completed visits and current counter availability. When the sample is too small or conditions are uncertain, the ticket shows how many people are ahead.


### Verify the workflow

1. Open the public display and follow the entry QR to the preview page. Join explicitly.
2. Add a walk-in on the staff dashboard. Open its share link in a separate browser session and verify the same ticket number and position.
3. Call one ticket at each counter. Compare counter destinations on both private tickets and the public display.
4. Verify an arrival code at its assigned counter and complete that visit. Confirm the shift total. Try the manual entry path when the camera is unavailable.
5. Use a new waiting ticket to test deferral and leaving. Pause and resume the queue. With configured accounts, check that an operator cannot open a different company's queue.
6. Set a waiting capacity, drain and end service, then reopen. Print a walk-in slip and an entry sign separately. Try replacing a walk-in's private link and transferring a called visitor to another available counter.
7. Sign in as a configured company admin. Create a queue, copy an invitation and redeem it in another browser session. Check that the invited operator can serve their assigned queue.

```bash
npm test
npx playwright install chromium --only-shell
npm run test:browser
```

Tests start temporary loopback servers with generated credentials and isolated SQLite files. The API suite races requests across two Node processes and reopens the database after restart. The browser suite uses isolated Chromium contexts. GitHub Actions is configured to run a clean install and both suites on pull requests, pushes to `main`, and version tags. See the [Evidence Pack](docs/codex-evidence.md) for results.

### Boundaries

- Screens poll every 1.5 seconds. The public view shows called ticket numbers and counter destinations. The queue has no automatic daily reset.
- A random private link is a bearer credential. Keep the entire fragment after `#`. The browser remembers a ticket in local storage and the database stores a hash of the key. Use a personal browser. Clearing storage or using another device without the link can create a second ticket. There is no identity-based recovery.
- This milestone runs locally with SQLite on one host. The server binds to loopback. Phone-to-server QR trials need a phone-reachable HTTPS deployment, and camera scanning needs a secure browser context. Use synthetic data for the local pilot. PostgreSQL, managed identity, and a hosted deployment remain separate release work.

## Contributing

Follow the [commit message convention](CONTRIBUTING.md#commit-messages) when committing changes.

## Build with Codex

The submission includes a public repository with commit history and AGENTS.md, a [Codex Evidence Pack](docs/codex-evidence.md), and a live URL or runnable release. The goal for the pilot is to measure time spent standing at the counter, missed turns, and staff effort.
