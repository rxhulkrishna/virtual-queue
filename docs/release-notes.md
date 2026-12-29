# Virtual Queue release notes

Virtual Queue combines online visitors and staff-assisted walk-ins in one queue. Staff can call, verify, transfer and complete visits while visitors follow their private ticket and the public display updates.

- **Try it locally** with the sample data. The launcher prints login details and URLs for the visitor, public display, staff and administrator views. [Quick start](../README.md#try-the-local-demo)
- **Manage service** with per-queue capacity, counter breaks, walk-in QR printing and voice announcements.
- **Manage companies and staff** with scoped access, queue assignments, invitations, audit history, reports and CSV export.
- **Verify behavior** using the walkthrough and automated checks. Demo records and report history are synthetic. [Verification instructions](../README.md#verify-the-workflow)

The local release uses Node.js and SQLite. Email recovery requires an email provider and an HTTPS origin. Test the venue’s phone, printer and audio setup before a physical pilot.

## Before tagging

1. From a fresh checkout of the commit to be tagged, run `npm ci` and follow the demo walkthrough with the printed links.
2. Confirm CI passes for that commit, including the Windows and macOS demo jobs. Run the reset and check that a fresh visit works again.
3. Ask someone unfamiliar with the project to complete the walkthrough using the README. Capture any setup gaps and confirm the corrected steps.
4. Attach these notes to the release and link to the quick start at the tagged version.
