# Virtual Queue design

Virtual Queue is a digital service counter. Visitors need their ticket and next instruction. Staff need the active visit, the next person in line, and the controls to handle both. Walk-ins and self-service tickets share the same queue.

## Visual system

- Use warm paper `#F7F5EE` and dark ink `#182621` for the workspace. Deep green `#005A49` marks a primary action or active ticket. Reserve ochre `#884B00` for timing warnings and brick `#9E352B` for errors and destructive actions. Label all states in text.
- Use Atkinson Hyperlegible Next for interface text and IBM Plex Mono for ticket numbers. The ticket number and its next instruction form the display hierarchy. Both fonts are served locally.
- Use the spacing scale `4 / 8 / 12 / 16 / 24 / 32 / 48` px for most controls and groups. Use fluid outer gutters and wider gaps between desktop regions. Borders divide queue rows. A dashed rule separates ticket information from its actions.
- Use one solid primary action per task state. Use outlined buttons for alternatives and a separate destructive control for cancellation.

## Layout and behavior

- Set Visitor, Public display and Staff as plain links beside the ticket mark and name. Let the links flow below the mark at narrow widths. Underline the current view so it remains recognizable in forced colors. Put Sign out beside the staff heading.
- On the public display, give the called ticket number and its destination the widest area. Use cream text on a deep green board with solid horizontal rules separating calls. Put the join QR on a white square of fixed proportions that can also show entry availability. At narrow widths the board leads and the join area follows.
- A printed walk-in slip leads with the ticket number, followed by the location, service and private tracking QR. A lobby sign leads with the joining instruction, service and entry QR. Show an expiry on temporary entry signs.
- Staff desktop places the active visit alongside the waiting list. Staff mobile stacks the two in that order. Keep walk-in entry near the list and label the first waiting row.
- Visitor entry puts the join or recovery action near live counter information and staff-assisted guidance. The private ticket shows its status and immediate instruction above link and rejoin actions.
- Keep touch controls at least 44 px high. Provide a skip link, visible keyboard focus, status feedback, and reduced-motion support. Brief motion can acknowledge a ticket transition. Keep inactive and unavailable states understandable in plain text.
