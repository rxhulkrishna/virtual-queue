# Virtual Queue design

A visitor, a staff member and the public display share one visual reference, the blue numbered ticket. The server determines its number, position, status and destination.

## Visual system

- Use a cool background `#F5F7FB`, white surfaces, ink `#162138` and secondary text `#5E6C83`. Cobalt `#2554DC` marks the selected view and primary actions. Green marks live service, amber marks interruptions, and red marks destructive actions and errors. Pair color with text.
- Use locally served Inter, weights 400 through 700. Use tabular numerals for times and totals. Give ticket numbers the largest type on the screen.
- Use the stacked ticket mark in the header. Reserve the blue wave engraving for the ticket face. A perforated divider separates information from ticket actions. Keep a white primary button on the blue ticket.
- Keep the main content within 1216 px. Use 24 px between desktop regions, 16 px panel corners, 9 px control corners and 44 px primary actions. Put related controls together, with a separate confirmation for destructive actions.

## Layout and behavior

- Keep visitor, ticket, display and sign-in pages free of staff navigation. Signed-in staff can open the selected queue’s visitor page and display in separate tabs. Show Company settings only to administrators. In settings, group queues and counters under the selected location and show the ticket prefix beside each queue. Never put credentials into navigation or browser storage.
- Keep Product administration at its own address. Give the company directory and each company’s administrators separate full-width views. Preserve directory filters on return. Keep invitations in a temporary dialog and confirm suspension before saving.
- On desktop, put the waiting list on the left and the active counter and shift summary on the right. At 770 px or less, put the active counter first, the list second and the summary last. Allow ticket rows to stack when enlarged text needs the space.
- Show eight waiting tickets per page. Search and source filters never change who is next. Keep assisted actions in the ticket menu, and cancellation and counter pause in the counter menu. Keep arrival verification, recall and missed turns near the active visit.
- Group queue pause, waiting capacity, closing intake and ending or reopening service under **Service controls**. Put the individual pause shortcut beside the counter status. Show the waiting count against the configured limit, or just the count for unlimited entry.
- When intake is full, closing or closed, explain why entry is unavailable and hide the public join QR. Keep private ticket recovery available and display the counter for anyone still being served.
- The counter name changes the staff view. **Transfer ticket** in the active ticket menu moves the visit. Show other counters with their current status, disable unavailable choices and confirm the ticket number and destination. Keep the operator on the original counter.
- Use centered dialogs for source, queue and counter selection. Indicate the current option with a check mark and a blue highlight. Keep the focused option stable when a dashboard refresh updates its description.
- Show the remaining return time on a called ticket and elapsed service time after arrival. Keep **Mark missed** disabled until the server allows it. Close confirmations when another operator changes the relevant visit.
- Open the private QR immediately after adding a walk-in. Keep the ticket number readable for visitors without a phone. Show brief status messages without shifting the waiting list.
- Center visitor entry and private tickets. Make the current instruction visible above the fold and keep the staff-assisted route clear. Separate joining, reopening a ticket and joining again.
- On the public display pair each called number with its counter. Show the join QR only when entry is available. Keep private ticket links and arrival codes off the board.
- Preserve keyboard focus through counter actions, keep the skip link from changing the ticket fragment, respect reduced motion, and clearly report failed refreshes. Leave unknown historical times blank with a dash.

## Administration and help

- Use a side navigation column for desktop administration and a section picker on narrow screens. Keep the location and queue filters beside the work they affect. Paginate long lists and preserve scrolling on small screens and at increased text sizes.
- Keep the primary measurements together above the activity chart. Separate live occupancy from date-filtered outcomes. Include text counts for chart values and retain the filter when exporting.
- Group queue identity, ticket policy, counter selection and entry rules in a wide dialog. Page counter choices without losing previous selections.
- Keep the guide index searchable and the article printable on its own. Only display guides authorized for the current session.

- Administration filters use the same choice dialog as the staff dashboard. Show the selected option with a checkmark and include search for long lists. Keep date labels intact when the controls wrap.
- Label the overview chart with today's scope and the report chart with its selected dates. The interval picker changes the counts beneath the chart only.
