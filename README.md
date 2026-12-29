# Virtual Queue

Virtual Queue puts self-service visitors and staff-assisted walk-ins in one first-in, first-out line. The local pilot supports a shared queue across two counters, private visitor and walk-in tracking, QR entry and arrival, and staff access scoped to configured queues.

## Try the local demo

You’ll need **Node.js 24.15.0 or later**, npm and a current browser. Open a terminal in the release folder, where `package.json` is located. These commands work in PowerShell, macOS Terminal and Linux shells.

```bash
npm ci
npm run demo
```

Open the links printed in the terminal. The app selects a free localhost port and prints a password for the three demo accounts. The demo starts with two sample companies, three queues, sample report history and an empty waiting list. No email account, API key or configuration file is needed.

### Five-minute walkthrough

Use separate browser profiles for staff and the two admin roles because signing in switches accounts within a profile. The visitor and display can use ordinary tabs.

| Step | Action | What you should see |
| --- | --- | --- |
| 1 | Open **Visitor** and **Public display** from the terminal. In the visitor tab, select **Join queue**. | The visitor gets a ticket and a place in line. On a fresh demo the first ticket is **A007**, after six completed sample visits. |
| 2 | Open the **Demo Staff** link, sign in as `demo.staff` and choose **Call next**. | The same ticket appears on the public display with its counter. The visitor sees an eight-digit arrival code. |
| 3 | On the staff dashboard, choose **Verify arrival** using the scan icon. Enter the visitor’s code, choose **Verify code**, then **Complete visit**. | The visitor sees **Visit complete**. Save the ticket URL if you want to reopen the receipt. |
| 4 | Open the **Demo Company Admin** link and sign in as `demo.manager` in another profile. Choose **Reports**, select **Today**, then choose **Export CSV**. | General service shows one completed visit after a fresh run of steps 1–3. The CSV contains the same result. |
| 5 | Open **Demo Product Admin** and sign in as `demo.owner` in a separate profile. Choose **Companies** and open **North Clinic**. | The directory lists North Clinic and South Clinic. North Clinic opens its company administrator list. |

Optional checks include adding a walk-in and opening its private QR link in another profile, or transferring a called ticket to the other counter. The walkthrough runs entirely in the browser on one computer. It uses typed arrival verification so a camera is unnecessary. [Additional pilot checks](docs/pilot-rehearsal.md)

### Restart or reset the demo

Stop the app with **Ctrl+C**. Run `npm run demo` again to keep your tickets and changes. Each start prints a fresh demo password and localhost URL. To restore the sample data, stop the app and run:

```bash
npm run demo:reset
npm run demo
```

Reset restores the sample data in the separate demo database. Open the new links from the terminal after a restart or reset. The demo server runs on localhost, and recovery email is disabled in demo mode.

## What you can try

- **Visitors** join a queue, track their place on a private ticket and verify arrival with a QR or code.
- **Staff** manage walk-ins, call and transfer tickets, pause counters and close or reopen intake.
- **Company admins** configure locations, queues and staff, then review reports and export CSVs.
- **Product admins** manage companies and their administrators.

Virtual Queue runs on a single host using Node.js, SQLite, HTML, CSS and JavaScript.

## Run the app

Use Node.js 24.15 or later and a current Chromium browser. The server uses Node HTTP and built-in SQLite. The QR packages encode and scan locally. Playwright is used for automated browser checks.

### First sign-in to Product administration

Start the app with `npm start` from the repository root. Run `npm ci` once if dependencies are missing. Before upgrading an existing installation, stop the old server and back up its database.

1. Open the private file `data/queue.sqlite.admin-setup.txt` on the server computer. For a custom `QUEUE_DB`, look beside that file for the same name with `.admin-setup.txt` appended.
2. Open the full link in your browser. Enter a product administrator username, a recovery email you control and a password of 16–256 characters. Save these in your password manager.
3. Sign in at [Product administration](http://127.0.0.1:3000/admin). Use this address for subsequent visits.

The initial link is available only to the local file owner. It expires after 24 hours. Restart the app to refresh an expired link before the first sign-in. Once the product administrator is created, the server invalidates the link and removes the setup file. This installation supports one product administrator. Keep the file private and never share it as a company invitation.

**Existing pilot.** When using the existing default database without an explicit staff key or environment configuration, the first start picks up `data/pilot-local.json` automatically. With a custom database, supply the original `QUEUE_PILOT_CONFIG` on the first start. Existing queue IDs, memberships, ticket order, active visits and recovery keys are preserved. Imported staff sign in again after migration. Once imported, settings and credentials come from SQLite. Remove the environment variable from normal startup and protect the original file as a secret.

For an existing database, follow the [migration and backup notes](docs/operations.md#database-setup-and-migration).

## Verify the workflow

```bash
npm test
npx playwright install chromium --only-shell
npm run test:browser
```

The suites use temporary SQLite databases and generated credentials. Run `node test/demo-browser.js` after installing Chromium to verify just the demo walkthrough, restart and reset. Use the [pilot checklist](docs/pilot-rehearsal.md) for physical devices and the display soak. Local results are recorded in the [verification log](docs/codex-evidence.md).

## Project guides

| If you need to | Open |
| --- | --- |
| Configure a company, operate a queue or upgrade SQLite | [Operations guide](docs/operations.md) |
| Understand the architecture, API or sessions | [Development and API reference](docs/development.md) |
| Prepare the release | [Draft release notes](docs/release-notes.md) |
| Contribute to the project | [Contributing](CONTRIBUTING.md) |
