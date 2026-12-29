# Supervised pilot rehearsal

Use a test queue with the same counter names and service settings planned for the venue. Use synthetic tickets and test staff accounts. Open each role in a separate browser session. For the device checks, use the intended phone, printer and display hardware. Use a phone-reachable HTTPS address for the camera workflow.

## Automated rehearsal

From the repository root, run `npm test` and `npm run test:browser`. The browser suite includes keyboard navigation, responsive layout, separate visitor and walk-in sessions, concurrent staff calls, an active-visit outage and a server restart.

Run a sustained display check on its own with `PILOT_SOAK_SECONDS=180 node test/pilot-browser.js`. It keeps two visits active while watching the public display for extra API requests, then tests recovery. The fixture uses a temporary database and extends its return window for the duration of the check. A passing result covers the local browser and server. The venue checks below cover its network and equipment.

## Venue checks

| Check | How to rehearse | Pass condition |
| --- | --- | --- |
| Join and recover on a phone | Scan the board’s join QR. Join, save the private link and reopen it after closing the tab. Use a different device to open the same link. | Both show the same ticket. Reopening creates no new ticket. |
| Staff-assisted and printed tickets | Add a walk-in, print its QR and scan the printout. Rehearse giving a ticket number to someone without a phone. | The printout is readable and opens the matching private ticket. Staff can complete the visit manually. |
| Calls and arrival | Call a visitor, verify their QR with the staff camera and complete the visit. Repeat with the short arrival code and with manual arrival. | The public number and counter agree on staff, visitor and display screens. All three check-in methods can reach completion. |
| Keyboard and screen reader | Complete a visit with the keyboard. Open a visitor ticket with the phone’s screen reader enabled and call the ticket while it is open. | Focus stays visible and returns after dialogs. The visitor hears the new status and counter once per update. |
| Waiting-room speakers | Test Heart on the display, call the next number and use the manual announcement button. Try nearly simultaneous calls from two desks. | The ticket digits and counter are intelligible from the waiting area. Announcements play in sequence. Manual replay leaves the deadline unchanged. |
| Visitor alerts | Enable the available alerts on an intended phone and keep the ticket tab open. Call the ticket with the tab in front and in the background. Check what happens with notification permission denied. | Supported alerts arrive once per event. The ticket page and public display still give the instructions if the device suppresses alerts. |
| Interrupted service | Disconnect and reconnect the display during an active visit. Pause a counter, then stop intake and finish the remaining tickets. Leave the display running for at least one representative service period. | The display catches up without reopening the view. Existing tickets can finish and join QR instructions match intake state. |

## Additional queue checks

- Call a visitor at each of two counters and compare the public and private destinations. With one counter free, transfer an active ticket and check that its arrival code works at the new counter. Complete the visit and check the shift total.
- Set waiting capacity to one. Check that new joins stop while the line is full and resume when staff call the waiting ticket. Stop intake, finish existing visits, end service and reopen it. Reopen the original private link to check its receipt.
- Use a new ticket to verify deferral and leaving. Pause and resume the queue. Confirm that a staff account cannot open another company's queue.

Record the date, browser and equipment, queue settings, observed result and any fallback used for each row. Keep private links and credentials out of the notes. If a device check fails, record the failure and use the verified staff-assisted option during the rehearsal.
