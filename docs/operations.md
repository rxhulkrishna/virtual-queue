# Operations guide

## Ticket alerts and voice announcements

On a private ticket, open **Ticket alerts** and enable browser notifications, sound or vibration. Alerts cover reaching the front of the line, a call, recall and a change of counter. The optional reminder checks the current ticket once 30 seconds before the return deadline. With a shorter window the call itself is the alert. The browser stores preferences for that ticket and clears them when it sees a final outcome. Only the public number and instructions appear in notifications.

Keep the ticket tab open. Browser permissions, background suspension and device audio settings can affect alerts. Closing the page stops them. If notifications are blocked, follow the live ticket or public display. Staff can still call a number aloud.

In **Service controls → Voice announcements**, select the playback device and whether to announce calls and recalls automatically. Supported staff browsers default to automatic playback on this device. Voice, volume, speed and the chime are local to the selected queue and browser. Use **Test announcement** to check audio. The default **Heart · English (offline)** uses audio generated with the [Kokoro Heart voice](https://huggingface.co/hexgrad/Kokoro-82M). The app plays separate letter, digit and counter clips locally through Web Audio. It also uses Heart if a selected browser voice fails. Counters 1–20 have complete destination recordings. Higher counter numbers are read digit by digit, and custom names prompt visitors to check the display. The server needs no speech model or external API. The speaker on the called ticket repeats its number and counter without extending the deadline. **Recall** restarts the return window.

For a shared speaker, choose **Public display** on each staff device. Open the same queue on one visible public display, select **Voice off**, enable playback and save. Repeat after reloading the display. Use its settings to test and adjust its speakers. Multiple enabled tabs in one browser profile coordinate playback. Separate devices do not share a browser lock, so enable only one display per room. The display skips the initial backlog and ignores events older than 15 seconds. Sending an announcement does not confirm that it was heard.

## Manage companies and accounts in the browser

| Sign in | What you can manage |
| --- | --- |
| [Product administrator](http://127.0.0.1:3000/admin) | Create a company with its first administrator, invite additional administrators, rename or suspend a company, review platform activity and compare company totals. |
| [Company administrator](http://127.0.0.1:3000/staff) | Use the setup guide, manage locations, queues, counters and staff, operate the company's queues and review reports and activity for this company. |
| [Staff](http://127.0.0.1:3000/staff) | Serve visitors on assigned queues and open the matching public pages. |

**Find a company.** Open **Companies** and search by name or ID, or filter by status. Select a row to manage its administrators. Use **Company actions** next to **Add admin** to rename, suspend or resume the company. **All companies** returns to the filtered directory.

**Manage access.** The product administrator manages company administrators. Each company manages its own staff under **Staff**. The browser requires a full name and recovery email when adding or editing an account. Staff also need an employee ID and at least one assigned queue. Existing logins continue to work before these details are added. Edit contact details and queue access, revoke sessions, disable access temporarily, archive an account or restore access. Archiving preserves account history and reserves the username. Changing queue assignments ends current sessions. Suspension requires all waiting and active visits to be resolved. It signs out affected accounts and disables public intake and displays while existing private receipts retain their normal expiry.

**Recover access.** Reissue an invitation for an unactivated account. For an active account, issue a single-use password reset link valid for 30 minutes. Deliver manual links privately to the intended recipient after verifying their identity. Account holders choose their own passwords. Changing or resetting a password ends existing sessions. The profile also supports editing contact details with the current password and signing out on all devices.

**Email delivery is optional.** To enable invitations and self-service recovery via Resend, configure server-only `QUEUE_MAIL_KEY`, `QUEUE_MAIL_FROM` (a verified sender) and `QUEUE_ORIGIN` (the exact externally reachable HTTPS origin without a trailing slash). Restart the server and add a unique recovery email to each profile, including the product administrator. Without mail, administrators can hand off private links. The sole product administrator has no higher administrator to issue a reset, so store that password securely. Never put provider keys or setup links in source control.

**Activate an invitation.** The recipient opens the private link, sets a password and signs in at [Staff access](http://127.0.0.1:3000/staff). Links work once and expire after 24 hours. A loopback link only works on the server computer. Browser invitations use the current origin. Keep accounts separate by using different browser profiles when testing multiple roles. Setup secrets are stored as hashes in SQLite. Passwords use salted scrypt verifiers.

**Configure a company.** A company without active queues opens the **Setup guide**. An established company opens **Overview** on sign-in without a specific queue. Add a location, add its counters, then add a queue. Confirm the permanent queue ID before saving. Queue IDs are unique across the installation. Location IDs belong to a company and counter IDs belong to a location. Use up to 64 lowercase letters, digits and single separating hyphens. Selecting the same counter for two queues shares its occupancy and breaks. Select separate counters for independent service.

Use **Join QR** to print or copy the public link and **Public display** to open the board. For restricted entry, issue a temporary QR from the queue's staff dashboard. The public pages have no staff navigation. Visitors can still open a specific public queue or board without signing in. Private tickets require their full link. Staff can open only their assigned dashboards and company administrators can manage only their own company. New installations have no public demo queue. Use the links from settings for each queue.

Archive a queue to take it out of service and restore it to reuse its links. The server blocks archiving and prefix changes while visits are waiting, called or in service. Complete or transfer visits before detaching their counter. Locations and counters can be renamed and counters can be unassigned. These actions preserve historical records.

## Dashboards, reports and guides

- **Overview** charts tickets issued and completed today in the browser’s local time. It refreshes every minute while visible and supports manual refresh. Shared counters count once. Staff totals count distinct active staff assigned to enabled queues. Waiting, called and in-service counts are current, even for a historical report.
- **Reports** starts with the last seven days, including today. Select a date range or use **Custom dates** to set inclusive start and end dates. The picker under the chart shows a single interval without changing report totals. Filter by company at product level or by location and queue at company level. Export the filtered rows as CSV. Its time bounds are UTC and duration fields use seconds. Issued, called, deferred and resolved events use their own timestamps. Average wait runs from joining to the recorded call and average service from arrival to completion. Cancelled totals include visitors who left. Missing durations are excluded.
- **Activity log** lists the latest 500 events for the signed-in administrative scope, including access changes. Platform actions and company activity have separate histories.
- **Rename company** is available from the company administrator’s account menu in company settings. The name appears on visitor pages and printed QR tickets. All companies use the standard Virtual Queue design.
- **Wait estimates** use the latest 30 positive service durations in the past seven days, with at least five required. The range uses the lower and upper quartiles, tickets ahead and occupied open desks. A free desk with no wait shows under one minute. No estimate appears when paused, ended or without open desks. The join page also suppresses estimates when intake is closed or full.
- **[Help center](http://127.0.0.1:3000/help)** contains searchable, printable operating guides for signed-in named staff. Company administrators also receive setup, account and reporting guides. Anonymous visitors, local-key sessions and product administrators cannot fetch the guides.

## Optional operator commands

The browser handles normal account administration. The existing local operator commands remain available for automation using the same database. Run them from the repository root and use the same `QUEUE_DB` as the server. The default is `data/queue.sqlite`. Set `QUEUE_ORIGIN` to override the local origin for links printed by these commands. The examples below assume the listed queues already exist. Usernames are globally unique, start with a lowercase letter or digit and can also contain dots, hyphens and underscores, up to 64 characters.

| Command after `node backend/operator.js` | Effect |
| --- | --- |
| `company north "North Clinic" north.admin` | Create North Clinic and its first administrator. |
| `import` | Import the original `QUEUE_PILOT_CONFIG` once before configuring a database. |
| `admin north second.admin` | Add an administrator for all current and future queues in North Clinic. |
| `staff north alex north-general` | Create a staff account with one or more space-separated queue IDs and print its setup link. |
| `reissue alex` | Replace a pending setup link. The old link immediately stops working. |
| `assign alex north-general north-billing` | Replace the staff member's queue list and revoke existing sessions. |
| `disable alex` | Disable the account, cancel pending setup and revoke its sessions. |

New staff accounts belong to one company. Imported staff with explicit assignments across multiple companies retain those assignments. Replace those accounts with separate per-company accounts before changing access. Disable the old account after checking the replacements. Reissue applies only to pending accounts. Use the browser to issue a password reset for an activated account.

## Local demo with a staff key

For an isolated demo database with the original main queue, enter a long random staff key from your password manager (at least 16 ASCII characters). Keep it for staff sign-in.

```bash
npm ci
export QUEUE_DB=data/demo.sqlite
read -rsp 'Staff key: ' STAFF_KEY
echo
export STAFF_KEY
npm start
```

Open [the visitor page](http://127.0.0.1:3000/) and [staff access](http://127.0.0.1:3000/staff) in separate browser profiles or normal and private windows. Use the local key with an empty username for the demo. Open [the public display](http://127.0.0.1:3000/display) for the join QR and called numbers. Stop with Ctrl+C. Set `PORT` to change the loopback port.

## Using the staff dashboard

- Select a branch or search by branch or queue name. The picker shows live waiting counts and entry status. The browser remembers the queue ID and checks it against the next sign-in’s authorized queues. An authorized `?q=` link takes priority. A single-queue account shows its location directly.
- Select the counter name on the blue ticket to see current visits, closures and breaks. Use its pause shortcut for a manual break. Open **Counter actions → Counter settings** for a reason, timed break, closure or reopening. Changes affect every queue sharing that physical counter. The dashboard asks before taking the last open counter offline.
- The desktop list adjusts its page size to the available height. Smaller devices and enlarged text can scroll to keep controls accessible.
- Under **Service controls**, open **Waiting capacity** and set the maximum number of people waiting. Leave the field blank for unlimited entry. At capacity, new online joins and walk-ins stop until a waiting place opens. Reducing the limit keeps all existing tickets.
- Use **Pause queue** for a temporary break. The pause button on the blue ticket affects just that counter. **Stop accepting visitors** lets staff finish the line. Once all visits are resolved, select **End service**. Select **Reopen service** when ready, or **Reopen intake** to resume entry before ending service.
- **Add walk-in** opens the private ticket immediately. Copy the link, print the QR or give the visitor the ticket number. Reopen a waiting walk-in from its row menu or use the link for the most recent waiting walk-in matching the current filters at the foot of the list. These sharing links stay in memory in the staff tab. They clear on sign-out, reload or a queue change. Staff cannot retrieve another session’s private links.
- Choose **Print QR** after adding a walk-in to print a numbered ticket with its private tracking QR. **Join QR → Print QR** prints a public joining card instead. Short-lived joining cards include the expiry time. The button becomes available when the QR has loaded.
- Filter the list by source or search by ticket number. The row menu shows the position in the full queue and offers **Defer once** and **Remove ticket**. Both require confirmation.
- For a called ticket, use the scan button or open **Counter actions** and choose **Verify arrival**. Scan the QR and confirm the code, enter the eight digits, or mark arrival manually. The menu also offers recall, missed turns, transfer, counter settings and cancellation. Once service starts, the card shows elapsed service time and **Complete visit**.
- To move a called or in-service ticket, open the blue ticket’s three-dot menu, select **Transfer ticket**, choose an available counter and confirm. The visitor ticket and public display update on their next refresh. Your dashboard stays at the original counter, which is now free. The counter name dropdown only changes your view.
- Open the profile for account details and **Sign out**. Visitor and public display links open in separate tabs so the staff session stays open. **Fullscreen** on the public display hides navigation.

## Legacy pilot import format

For a one-time import, set `QUEUE_PILOT_CONFIG` to JSON with `queues` and `staff` arrays. Use the local demo key for a quick rehearsal or omit it when provisioning individual accounts. Queue IDs are unique across the installation. The `main` queue belongs to the original demo location so upgrading cannot reassign old tickets to a different company. Other queue IDs can use their own company and location.

```bash
read -rsp 'Pilot operator password: ' PILOT_OPERATOR_PASSWORD
echo
export PILOT_OPERATOR_PASSWORD
QUEUE_PILOT_CONFIG="$(node --input-type=module <<'JS'
const config = {
  queues: [{
    id: 'main', company: 'demo-company', location: 'demo-location',
    locationLabel: 'Demo location', label: 'General service',
    ticketPrefix: 'A', joinCodeRequired: false, allowJoinWhilePaused: false, returnSeconds: 180,
    counters: [{id:'counter-1', label:'Counter 1'}, {id:'counter-2', label:'Counter 2'}]
  }],
  staff: [{username:'operator', password:process.env.PILOT_OPERATOR_PASSWORD, queues:['main']}]
}
console.log(JSON.stringify(config))
JS
)" npm start
unset PILOT_OPERATOR_PASSWORD
```

Set `ticketPrefix` to one uppercase letter from `A` to `Z` for each queue. The default is `A`. Change the prefix in Company settings between service periods. New tickets use the new prefix immediately. Existing receipts retain the issued prefix. Queue snapshots and staff queue profiles expose `ticketPrefix`. Compact responses may omit the default `A`. Numeric ticket fields, links and ordering remain the same.

Use a unique operator password of at least 16 characters. Supply configuration through the deployment's secret store and keep it out of Git. Set `joinCodeRequired` for a queue that uses staff-issued short-lived links. With that setting, staff select **Create join QR** on the dashboard. Issuing a code replaces the previous one for the queue. For unrestricted queues, **Join QR** shows the reusable link and offers **Create short-lived join QR**.

Each queue can set `allowJoinWhilePaused: true` to keep accepting visitors during counter breaks. This requires at least one paused counter and never overrides a manual queue pause, closure or capacity limit. Set `returnSeconds` from 1 to 86400 to override `RETURN_WINDOW_SECONDS` for new calls and recalls in that queue. Supplying neither option keeps the default break policy and global return window.

## Database setup and migration

Startup applies the SQL migrations under `backend/database/migrations/` in a transaction. Version 14 adds reporting indexes and live update triggers. Version 13 adds account profiles, suspension, reset tokens and audit history. Version 12 adds the product administrator role and one-time initial setup while retaining company accounts and assignments. Versions 10 and 11 add database-backed accounts, setup links, queue prefixes, company settings revisions and ticket prefix history. See [first sign-in](../README.md#first-sign-in-to-product-administration) and the legacy pilot import section above. Schema version 9 adds display announcements and a queue-local revision for live playback. Existing visits retain their state and do not generate announcements on upgrade. Schema version 8 adds queue policies, counter closures, break details and revisions. It preserves existing tickets, pauses and queue limits. Schema version 7 adds queue revision counters and triggers for live updates. It preserves existing ticket numbers, links, counters and intake settings. Version 6 adds queue intake settings to version 5. Existing queues default to open intake with unlimited waiting capacity. Pause settings are unchanged. The separate P2 branch uses different migrations with overlapping version numbers. Keep its database separate.

Schema version 5 adds the `ticket_transfers` history table. It stores each move’s ticket, queue, source, destination, time, hashed request ID and operator username (null for local-key access). Existing ticket rows are unchanged.

Schema version 4 adds a nullable ticket join time and an index for walk-in totals. Tickets from older versions retain their numbers, order, status and recovery links. Older rows show a dash for unknown join and wait times and do not count toward the new walk-in total. No timestamps are estimated.

The version 3 migration keeps the original tickets in `main`. An active visit from version 2 is assigned to Counter 1. Staff can mark its arrival manually or recall it to issue an arrival QR. Walk-ins created before the upgrade keep their staff-assisted path. Calls from the old schema become **Previous ticket closed** because that schema could not show whether service took place. Back up an existing SQLite file with the server stopped before upgrading. To rehearse recovery, copy that backup to a separate file and start with `QUEUE_DB` pointing at the copy and equivalent pilot configuration. Verify that waiting tickets, an active assignment and a completed ticket still open. The default file is `data/queue.sqlite`. Set `QUEUE_DB=data/demo.sqlite` to use a separate file. The server rejects databases from a newer schema.

## Counter and recovery policy

- Each counter handles one active visit. Staff select a counter, call the next ticket and resolve the visit. Deferral moves a waiting ticket to the tail once. Leaving removes it from the waiting line.
- Pausing a queue blocks new joins, walk-ins and calls. Pausing one counter blocks calls and incoming transfers there. Staff may transfer an existing visit out of a paused counter or move it during a queue pause. Staff can resolve a visit already in progress. Visitors can still track or leave their tickets.
- Arrival codes are separate from private ticket links. Staff scan the arrival QR or type the short code, with a staff-assisted arrival action available. The code verifies ticket possession. A venue can apply its own identity policy.
- `RETURN_WINDOW_SECONDS` defaults to 180. Staff can recall once to restart the window, or mark a turn missed after the deadline. Staff can still record a late arrival while the ticket is active. Verify these local defaults with counter staff before a pilot.
- Reopening a ticket reads the existing visit. A new join uses a separate action, and a failed join response retains its retry key. A resolved ticket link shows its outcome for 24 hours, then returns 410. The database retains the row and its hashed key so retries cannot create a replacement ticket.

## Boundaries

- The public view shows called ticket numbers and counter destinations. The queue has no automatic daily reset.
- A random private link is a bearer credential. Keep the entire fragment after `#`. The browser remembers a ticket in local storage and the database stores a hash of the key. Use a personal browser. Clearing storage or using another device without the link can create a second ticket. There is no identity-based recovery.
- This milestone runs locally with SQLite on one host. The server binds to loopback. Phone-to-server QR trials need a phone-reachable HTTPS deployment, and camera scanning needs a secure browser context. Use synthetic data for the local pilot. PostgreSQL, managed identity, and a hosted deployment remain separate release work.
