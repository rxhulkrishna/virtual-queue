import { fail } from '../http/errors.js'

function guide(id, category, title, intro, ...steps) {
  return { id, category, title, intro, steps }
}

const operations = [
  guide('start', 'At the counter', 'Start serving visitors',
    'Check the location and queue above the waiting list before you call anyone.',
    'Select the queue name to switch between your assigned services. Ask your company administrator if a queue is missing.',
    'Select the counter name on the blue card. Choose the desk where you are working. A shared desk can serve only one ticket at a time.',
    'Check the queue status and resume your counter if needed. Choose Call next when you are ready to see the visitor.'),
  guide('walk-ins', 'At the counter', 'Issue a walk-in ticket',
    'A visitor without a phone can use just their ticket number.',
    'Choose Add walk-in once. Check the new number and give it to the visitor.',
    'Choose Print QR for a paper ticket. A visitor with a phone can scan the private link to follow their place in line.',
    'Keep the private QR with that visitor. Use Join QR for a shared sign or a new visitor who wants to join independently.'),
  guide('arrival', 'At the counter', 'Verify an arrival',
    'The timer on the blue card shows how long the visitor has to return.',
    'Check that the ticket number matches the one you called. Select the scan icon to verify the visitor’s QR or enter the eight digits from their ticket.',
    'If verification fails, check the counter and the latest ticket before retrying. If the visitor has no phone, confirm their ticket in person and select Mark arrived.',
    'When service ends, choose Complete visit. Check that the counter is free before calling again.'),
  guide('missed', 'At the counter', 'Handle a missed call',
    'Recall gives the same visitor another return window.',
    'Open the three-dot menu on the blue card and choose Recall to restart the timer.',
    'If the visitor has not returned when the window expires, choose Mark missed. Use Cancel only when the visit should end.',
    'Check the waiting list before calling the next visitor. Deferring a waiting ticket moves it to the back once.'),
  guide('transfer', 'At the counter', 'Move a ticket to another counter',
    'Changing the counter you are viewing leaves the ticket at its current desk.',
    'Open the active ticket’s three-dot menu and choose Transfer ticket.',
    'Choose an available counter assigned to this queue. A paused, closed or occupied counter cannot receive a visit.',
    'Confirm the number at the destination and direct the visitor there.'),
  guide('intake', 'Queue controls', 'Pause service or close for the day',
    'Use the pause icon on the blue card for a break at one desk. Other open counters can continue serving.',
    'To stop new joins across the queue, use Service controls and pause the queue. Check the public status before leaving the desk.',
    'At closing time, choose Stop accepting visitors, finish outstanding visits and select End service. Check each queue before signing out.',
    'When service resumes, reopen intake and check that an assigned desk is available.'),
  guide('capacity', 'Queue controls', 'Set a waiting limit',
    'Capacity counts waiting tickets. A visitor called to a counter no longer occupies a waiting place.',
    'Open Service controls and select Waiting capacity.',
    'Enter the maximum number of waiting tickets, or clear the field for no limit. Save the change.',
    'When the queue fills, online and walk-in joins stop. An open queue accepts joins again when a space becomes available.'),
  guide('voice', 'Queue controls', 'Test voice announcements',
    'Use the computer connected to the waiting room speakers.',
    'Open announcement settings and check the volume, speaking speed and chime. Choose Test announcement.',
    'Save the settings for automatic calls. To repeat the number without restarting the return timer, use the speaker icon on the called ticket.',
    'If you hear nothing, check the browser tab and audio output. Call the number aloud while you resolve the issue.'),
  guide('access', 'Account', 'Recover access and sign out',
    'Use your own account on shared computers. Refreshing the page can keep you signed in.',
    'Use your profile to update your details or change your password. Sign out before handing the computer to someone else.',
    'If you forget your password, use the recovery option on the sign-in page. Open only the latest recovery link.',
    'If email delivery is unavailable, ask your administrator for a private reset link. Never share a setup or reset link with another person.')
]
const administration = [
  guide('setup', 'Company administration', 'Set up your first location',
    'A location groups its physical counters and the queues that use them.',
    'In company settings, add a location. Give it a name visitors will recognize.',
    'Add each physical counter once at that location. Assign the same counter to several queues only if they share a desk.',
    'Create the queue and assign its counters. Open the staff dashboard, verify the visitor page and public display, then share the join QR.'),
  guide('queues', 'Company administration', 'Configure queues and prefixes',
    'The queue ID identifies its links. The ticket prefix is the letter visitors see before their number.',
    'Choose Queues and add or edit the service. Select a location and its counters. Use distinct prefixes for services in the same waiting room.',
    'Review the return window, waiting capacity and join requirements. Keep walk-in assistance available for visitors who cannot join online.',
    'Finish outstanding visits before changing the prefix or archiving the queue. Confirm the public link after saving.'),
  guide('staff', 'Company administration', 'Invite staff and manage access',
    'Company administrators manage staff at their own company. Contact the product administrator for company administrator access.',
    'Open Staff and enter the person’s username, full name, recovery email and employee ID. Select only the queues they need. Share their one-time setup link privately.',
    'Edit queue assignments when duties change. If someone cannot sign in, check their account status before issuing a new link.',
    'Disable access when someone leaves. Check the activity history to confirm the change.'),
  guide('reports', 'Company administration', 'Read and export reports',
    'Overview shows today’s ticket activity and live counter counts. Reports starts with the last seven days, including today. The date filter applies to tickets issued and completed during that period.',
    'Open Reports and select the date range. Narrow the results to a location or queue when comparing services.',
    'Wait time runs from joining to the recorded call. Service time runs from arrival to completion. A visit can join and finish in different reporting periods.',
    'Visitors see a wait range after five timed completions in the past week. Available counters and tickets ahead also affect that estimate.',
    'Export the filtered results as CSV. Use Activity log to review administrative changes separately.')
]

export function helpArticles(session) {
  if (!['admin','staff'].includes(session.role) || session.legacy) fail(403, 'Sign in with a staff or company administrator account.')
  return { articles: session.role === 'admin' ? [...administration, ...operations] : operations }
}
