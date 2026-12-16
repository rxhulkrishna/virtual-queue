# AGENTS.md

## Start here

- Read README.md for the current scope and docs/codex-evidence.md for the contest evidence format.
- Build and verify one complete workflow at a time. Start with visitor join, walk-in entry, call next, and private ticket recovery across separate browser sessions.
- Maintain working setup, migration, and verification instructions in README.md as they become available.

## Project structure

- Keep the browser and server in `frontend/` and `backend/`. Run both from the repository root with `npm start`. The README distinguishes installed technologies from proposed upgrades.
- In `frontend/`, select screens in `app.js`, keep visitor and staff behavior in their feature modules, put reusable UI behavior in `ui.js`, and send HTTP requests through `api.js`. Register new public assets in the server allowlist. Never expose server modules, environment files or database files.
- In `backend/`, keep startup and HTTP parsing in `server.js`. Validate input, authenticate staff and map errors in `routes.js`. Put queue rules and transaction boundaries in `queue.js`. Keep SQL and SQLite connection handling in `repository.js` and schema changes in numbered files under `migrations/`.
- Add new migrations in order and advance `PRAGMA user_version` in the same transaction. Preserve applied migrations. Test upgrade from the previous schema and fresh startup. Keep SQLite transaction callbacks synchronous.
- When changing an endpoint, update the browser client, server route, README contract and relevant tests together. Keep browser credentials out of logs and avoid adding staff keys to persistent browser storage.

## Verification

- Run `npm test` for migrations, API access and concurrent writes. Run `npm run test:browser` for changes affecting screens, the HTTP contract or end-to-end behavior. Follow README for browser installation.
- Use isolated temporary databases and generated test credentials. Preserve the separate-session recovery and failed-refresh regression checks. Test both retry and competing-request behavior for new mutations.
- Update the README for structure, setup or deployment changes. Record actual test outcomes and remaining gaps in `docs/codex-evidence.md`.

## Queue and privacy rules

- Keep the database authoritative for ticket order, status changes, and expiry. Join, call, and arrival actions must stay consistent when requests repeat or arrive together.
- Keep staff actions scoped to their venue. Public displays show public ticket numbers only. Private ticket links grant access only to the matching ticket.
- Keep an accessible staff-assisted route for people without a working phone, camera, or location reading. Location is checked only at join when the venue enables it. Avoid retaining raw coordinates.
- Test the risks introduced by the change, including duplicate joins, simultaneous calls, and ticket recovery when relevant. Record what was verified and any limitations.

## Contest evidence

- Record the actual model and reasoning effort used for meaningful work when available, why they fit, the human decision, and the commit or verification result.
- Use the official lifecycle stage names once they are available. Distinguish observed pilot results from sample data and simulations.
- Keep credentials and real visitor data out of the public repository and Evidence Pack.
