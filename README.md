# Virtual Queue

A mobile-friendly web app for walk-in service counters. Visitors join from an on-site QR code or through staff, follow a private ticket link, and return when called. Staff run both kinds of check-in from the same line.

## First working milestone

Build one queue for one venue with a persistent database. A visitor can join from their phone, an operator can add a walk-in and call the next ticket, and both screens show the same result. The visitor can reopen their ticket without starting over. Test the complete workflow in separate browser sessions.

## Release scope

- Visitor view with live position, a private tracking link, leave and one deferral.
- Protected staff dashboard with walk-in entry, call, arrival, completion, cancellation, and pause controls.
- Public counter display with the current join QR and public ticket numbers.
- Short-lived join and arrival QR codes, optional venue-configured location verification, and staff-assisted fallbacks.
- A deployed HTTPS app and a tagged GitHub release with reproducible local setup and seed data.

Proposed stack: Next.js and TypeScript, Supabase PostgreSQL and Auth, and Playwright for cross-device flows. Validate those choices against the first milestone before introducing infrastructure beyond what it needs.

## Status

Project setup. App code, run commands, and release links will be added as they become available.

## Build with Codex

The submission includes a public repository with commit history and AGENTS.md, a [Codex Evidence Pack](docs/codex-evidence.md), and a live URL or runnable release. The goal for the pilot is to measure time spent standing at the counter, missed turns, and staff effort.
