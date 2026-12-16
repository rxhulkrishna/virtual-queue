# AGENTS.md

## Start here

- Read README.md for the current scope and docs/codex-evidence.md for the contest evidence format.
- Build and verify one complete workflow at a time. Start with visitor join, walk-in entry, call next, and private ticket recovery across separate browser sessions.
- Maintain working setup, migration, and verification instructions in README.md as they become available.

## Queue and privacy rules

- Keep the database authoritative for ticket order, status changes, and expiry. Join, call, and arrival actions must stay consistent when requests repeat or arrive together.
- Keep staff actions scoped to their venue. Public displays show public ticket numbers only. Private ticket links grant access only to the matching ticket.
- Keep an accessible staff-assisted route for people without a working phone, camera, or location reading. Location is checked only at join when the venue enables it. Avoid retaining raw coordinates.
- Test the risks introduced by the change, including duplicate joins, simultaneous calls, and ticket recovery when relevant. Record what was verified and any limitations.

## Contest evidence

- Record the actual model and reasoning effort used for meaningful work when available, why they fit, the human decision, and the commit or verification result.
- Use the official lifecycle stage names once they are available. Distinguish observed pilot results from sample data and simulations.
- Keep credentials and real visitor data out of the public repository and Evidence Pack.
