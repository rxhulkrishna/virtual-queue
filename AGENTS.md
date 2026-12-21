# AGENTS.md

## Start here

- Read README.md for the current scope and docs/codex-evidence.md for the contest evidence format.
- Build and verify one complete workflow at a time. Start with visitor join, walk-in entry, call next, and private ticket recovery across separate browser sessions.
- Maintain working setup, migration, and verification instructions in README.md as they become available.
- Delegate frontend and backend implementation to separate sub-agents when both areas are in scope. Give each agent ownership of its area, coordinate API changes, and verify the integrated workflow.

## Project structure

- Keep the browser and server in `frontend/` and `backend/`. Run both from the repository root with `npm start`. The README distinguishes installed technologies from proposed upgrades.
- Read `docs/roadmap.md` for proposed features and their acceptance checks. Keep verified capabilities distinct from proposals.
- Read `DESIGN.md` before changing the UI. Build on the service-counter layout, visual tokens and interaction patterns documented there.
- In `frontend/src/`, register screens in `app.js`. Keep screen state and user actions in `pages/`. Extract reusable views into `components/` and pass them data from pages. Keep HTTP requests in `api/`, public settings in `config/`, and shared UI and ticket helpers in `shared/`. Keep styles and images under `frontend/styles/` and `frontend/assets/`.
- Add each new browser module or asset to the explicit allowlist in `backend/http/assets.js`. Never serve server modules, database files or credentials. Never put secrets in browser configuration.
- In `backend/`, assemble dependencies in `server.js` and read environment variables in `config/`. Keep authentication, request validation and HTTP errors in `http/`. Put queue rules and transaction boundaries in `services/`, SQL queries and transaction implementation in `repositories/`, and migration code under `database/`.
- Add numbered SQL files to `backend/database/migrations/` and append each filename to `backend/database/migrate.js`. Advance `PRAGMA user_version` in the same transaction. Preserve applied migrations. Test upgrades and fresh startup. Keep SQLite transaction callbacks synchronous.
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

## Commits

- Use descriptive branch names such as `iteration-2-performance`. Never prefix a branch name with `codex/`.

- Use the [Conventional Commits format](CONTRIBUTING.md#commit-messages) for new commits. Use the scope for the affected area when it helps.

## Contest evidence

- Record the actual model and reasoning effort used for meaningful work when available, why they fit, the human decision, and the commit or verification result.
- Use the official lifecycle stage names once they are available. Distinguish observed pilot results from sample data and simulations.
- Keep credentials and real visitor data out of the public repository and Evidence Pack.
